import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { openTestDatabase, type TestDatabase } from "../persistence/test-database.ts";
import { Accounts, INVITE_TTL_MS, LEGACY_OWNER_ID, SESSION_TTL_MS, SIGN_IN_LINK_TTL_MS, SIGN_IN_LINKS_PER_HOUR, type SignInRequest } from "./accounts.ts";

const ADMIN = "owner@example.test";
let db: TestDatabase;
let clock: number;
let counter: number;
let accounts: Accounts;

beforeEach(async () => {
  db = await openTestDatabase();
  clock = Date.parse("2026-12-19T10:00:00Z");
  counter = 0;
  accounts = new Accounts(db.accounts, {
    adminEmail: ADMIN,
    now: () => new Date(clock),
    token: () => `token-${++counter}`,
  });
});

function linkToken(request: SignInRequest): string {
  assert.equal(request.status, "link");
  return request.status === "link" ? request.token : "";
}

async function signIn(email: string, inviteCode?: string) {
  const result = await accounts.completeSignIn(linkToken(await accounts.requestSignInLink(email, inviteCode ? { inviteCode } : {})));
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}

describe("accounts", () => {
  test("the admin email can sign up without an invite, takes the pre-accounts archive and is an admin", async () => {
    const { user, sessionToken } = await signIn("  Owner@Example.TEST ");
    assert.equal(user.id, LEGACY_OWNER_ID);
    assert.equal(user.email, ADMIN);
    assert.ok(user.isAdmin);
    assert.equal((await accounts.userForSession(sessionToken))?.id, LEGACY_OWNER_ID);
  });

  test("a stranger without an invite gets no link, and the answer doesn't reveal whether accounts exist", async () => {
    assert.deepEqual(await accounts.requestSignInLink("stranger@example.test"), { status: "no_access", email: "stranger@example.test" });
    assert.deepEqual(await accounts.requestSignInLink("stranger@example.test", { inviteCode: "made-up" }), {
      status: "no_access",
      email: "stranger@example.test",
    });
    assert.deepEqual(await accounts.requestSignInLink("not an email"), { status: "invalid_email" });
  });

  test("an invite lets one new person join, with an archive of their own; it can't be used twice", async () => {
    const { user: admin } = await signIn(ADMIN);
    const { code } = await accounts.createInvite(admin);
    assert.equal(await accounts.inviteStatus(code), "valid");

    const { user: friend } = await signIn("friend@example.test", code);
    assert.notEqual(friend.id, LEGACY_OWNER_ID);
    assert.equal(friend.isAdmin, false);
    assert.equal(await accounts.inviteStatus(code), "used");
    assert.equal((await accounts.listInvites(admin))[0]?.usedByEmail, "friend@example.test");

    assert.equal((await accounts.requestSignInLink("another@example.test", { inviteCode: code })).status, "no_access");
    // The friend signs in again later without the invite.
    assert.equal((await signIn("friend@example.test")).user.id, friend.id);
  });

  test("only admins invite, and invites expire", async () => {
    const { user: admin } = await signIn(ADMIN);
    const { code } = await accounts.createInvite(admin);
    const { user: friend } = await signIn("friend@example.test", code);
    await assert.rejects(accounts.createInvite(friend), /Only an admin/);

    const { code: late } = await accounts.createInvite(admin);
    clock += INVITE_TTL_MS + 1;
    assert.equal(await accounts.inviteStatus(late), "expired");
    assert.equal((await accounts.requestSignInLink("late@example.test", { inviteCode: late })).status, "no_access");
  });

  test("two people asking with the same invite: only the first to open their link joins", async () => {
    const { user: admin } = await signIn(ADMIN);
    const { code } = await accounts.createInvite(admin);
    const first = linkToken(await accounts.requestSignInLink("first@example.test", { inviteCode: code }));
    const second = linkToken(await accounts.requestSignInLink("second@example.test", { inviteCode: code }));
    assert.ok((await accounts.completeSignIn(first)).ok);
    assert.deepEqual(await accounts.completeSignIn(second), { ok: false, reason: "no_access" });
    assert.equal((await db.rows<{ n: number }>("SELECT CAST(count(*) AS INTEGER) AS n FROM users"))[0]?.n, 2); // the admin and the first friend
  });

  test("Google sign-in follows the same rules: existing accounts and the admin get in, someone new needs an invite", async () => {
    const admin = await accounts.signInWithVerifiedEmail("Owner@Example.test");
    assert.ok(admin.ok && admin.user.id === LEGACY_OWNER_ID && admin.user.isAdmin);
    assert.deepEqual(await accounts.signInWithVerifiedEmail("stranger@gmail.com"), { ok: false, reason: "no_access" });
    if (!admin.ok) return;
    const { code } = await accounts.createInvite(admin.user);
    const friend = await accounts.signInWithVerifiedEmail("friend@gmail.com", { inviteCode: code });
    assert.ok(friend.ok && !friend.user.isAdmin);
    assert.equal(await accounts.inviteStatus(code), "used");
    // Later the friend signs in with Google or an email link: the same account either way.
    const again = await accounts.signInWithVerifiedEmail("friend@gmail.com");
    const byLink = await accounts.completeSignIn(linkToken(await accounts.requestSignInLink("friend@gmail.com")));
    assert.ok(again.ok && byLink.ok && friend.ok);
    if (again.ok && byLink.ok && friend.ok) assert.deepEqual([again.user.id, byLink.user.id], [friend.user.id, friend.user.id]);
  });

  test("a sign-in link works once, and only for a while", async () => {
    const token = linkToken(await accounts.requestSignInLink(ADMIN));
    assert.deepEqual(await accounts.describeSignInLink(token), { email: ADMIN, usable: true });
    assert.ok((await accounts.completeSignIn(token)).ok);
    assert.deepEqual(await accounts.completeSignIn(token), { ok: false, reason: "used" });
    assert.deepEqual(await accounts.completeSignIn("nonsense"), { ok: false, reason: "invalid" });

    const stale = linkToken(await accounts.requestSignInLink(ADMIN));
    clock += SIGN_IN_LINK_TTL_MS;
    assert.deepEqual(await accounts.completeSignIn(stale), { ok: false, reason: "expired" });
  });

  test("sessions end at sign-out or after their lifetime", async () => {
    const { sessionToken } = await signIn(ADMIN);
    const { sessionToken: other } = await signIn(ADMIN); // a second device
    await accounts.signOut(sessionToken);
    assert.equal(await accounts.userForSession(sessionToken), undefined);
    assert.ok(await accounts.userForSession(other));
    clock += SESSION_TTL_MS;
    assert.equal(await accounts.userForSession(other), undefined);
    assert.equal(await accounts.userForSession(undefined), undefined);
  });

  test("asking for links is limited per email", async () => {
    for (let i = 0; i < SIGN_IN_LINKS_PER_HOUR; i++) assert.equal((await accounts.requestSignInLink(ADMIN)).status, "link");
    assert.equal((await accounts.requestSignInLink(ADMIN)).status, "too_many");
    clock += 60 * 60 * 1000 + 1;
    assert.equal((await accounts.requestSignInLink(ADMIN)).status, "link");
  });

  test("only hashes of tokens and codes are stored", async () => {
    const { user, sessionToken } = await signIn(ADMIN);
    const { code } = await accounts.createInvite(user);
    const stored = JSON.stringify([
      await db.rows("SELECT * FROM sign_in_links"),
      await db.rows("SELECT * FROM sessions"),
      await db.rows("SELECT * FROM invites"),
    ]);
    for (const secret of ["token-1", sessionToken, code]) assert.ok(!stored.includes(`"${secret}"`), secret);
  });
});
