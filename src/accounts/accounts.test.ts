import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { openTestDatabase, type TestDatabase } from "../persistence/test-database.ts";
import {
  Accounts,
  INVITE_TTL_MS,
  LEGACY_OWNER_ID,
  PASSWORD_FAILURE_WINDOW_MS,
  PASSWORD_FAILURES_LIMIT,
  SESSION_TTL_MS,
  SIGN_IN_LINK_TTL_MS,
  SIGN_IN_LINKS_PER_HOUR,
  type SignInResult,
} from "./accounts.ts";

const ADMIN = "owner@example.test";
const PASSWORD = "correct horse battery";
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

function ok(result: SignInResult) {
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}

async function admin() {
  return ok(await accounts.signUpWithPassword(ADMIN, PASSWORD)).user;
}

async function resetToken(email: string): Promise<string> {
  const request = await accounts.requestPasswordReset(email);
  assert.equal(request.status, "link", JSON.stringify(request));
  return request.status === "link" ? request.token : "";
}

describe("sign-up", () => {
  test("the admin email can sign up without an invite, takes the pre-accounts archive and is an admin", async () => {
    const { user, sessionToken } = ok(await accounts.signUpWithPassword("  Owner@Example.TEST ", PASSWORD));
    assert.deepEqual([user.id, user.email, user.isAdmin], [LEGACY_OWNER_ID, ADMIN, true]);
    assert.equal((await accounts.userForSession(sessionToken))?.id, LEGACY_OWNER_ID);
  });

  test("someone new needs a valid invite; it gives them their own archive and works once", async () => {
    assert.deepEqual(await accounts.signUpWithPassword("stranger@example.test", PASSWORD), { ok: false, reason: "no_access" });
    assert.deepEqual(await accounts.signUpWithPassword("stranger@example.test", PASSWORD, { inviteCode: "made-up" }), { ok: false, reason: "no_access" });
    const { code } = await accounts.createInvite(await admin());
    const { user } = ok(await accounts.signUpWithPassword("friend@example.test", PASSWORD, { inviteCode: code }));
    assert.notEqual(user.id, LEGACY_OWNER_ID);
    assert.equal(user.isAdmin, false);
    assert.equal(await accounts.inviteStatus(code), "used");
    assert.deepEqual(await accounts.signUpWithPassword("another@example.test", PASSWORD, { inviteCode: code }), { ok: false, reason: "no_access" });
  });

  test("an email that already has an account can't sign up again", async () => {
    await admin();
    assert.deepEqual(await accounts.signUpWithPassword(ADMIN, "another password!"), { ok: false, reason: "exists" });
  });

  test("passwords must be long enough, and the email must look like one", async () => {
    assert.deepEqual(await accounts.signUpWithPassword(ADMIN, "short"), { ok: false, reason: "weak_password", problem: "Use at least 10 characters." });
    assert.deepEqual(await accounts.signUpWithPassword("not an email", PASSWORD), { ok: false, reason: "invalid" });
  });

  test("only admins invite, and invites expire", async () => {
    const owner = await admin();
    const { code } = await accounts.createInvite(owner);
    const { user: friend } = ok(await accounts.signUpWithPassword("friend@example.test", PASSWORD, { inviteCode: code }));
    await assert.rejects(accounts.createInvite(friend), /Only an admin/);
    clock += 1000;
    const { code: late } = await accounts.createInvite(owner);
    clock += INVITE_TTL_MS + 1;
    assert.equal(await accounts.inviteStatus(late), "expired");
    assert.deepEqual(await accounts.signUpWithPassword("late@example.test", PASSWORD, { inviteCode: late }), { ok: false, reason: "no_access" });
    assert.equal((await accounts.listInvites(owner))[1]?.usedByEmail, "friend@example.test");
  });
});

describe("sign-in", () => {
  test("the right password signs in; a wrong one or an unknown email gets the same answer", async () => {
    await admin();
    const { user } = ok(await accounts.signInWithPassword("OWNER@example.test", PASSWORD));
    assert.equal(user.id, LEGACY_OWNER_ID);
    assert.deepEqual(await accounts.signInWithPassword(ADMIN, "wrong password!"), { ok: false, reason: "wrong_password" });
    assert.deepEqual(await accounts.signInWithPassword("nobody@example.test", PASSWORD), { ok: false, reason: "wrong_password" });
  });

  test("after too many wrong passwords the email has to wait, even with the right one", async () => {
    await admin();
    for (let i = 0; i < PASSWORD_FAILURES_LIMIT; i++) await accounts.signInWithPassword(ADMIN, `wrong ${i} password`);
    assert.deepEqual(await accounts.signInWithPassword(ADMIN, PASSWORD), { ok: false, reason: "too_many" });
    clock += PASSWORD_FAILURE_WINDOW_MS + 1;
    ok(await accounts.signInWithPassword(ADMIN, PASSWORD));
  });

  test("Google sign-in follows the same invite rules and reaches the same account", async () => {
    const google = ok(await accounts.signInWithVerifiedEmail("Owner@Example.test"));
    assert.ok(google.user.id === LEGACY_OWNER_ID && google.user.isAdmin);
    assert.deepEqual(await accounts.signInWithVerifiedEmail("stranger@gmail.com"), { ok: false, reason: "no_access" });
    const { code } = await accounts.createInvite(google.user);
    const friend = ok(await accounts.signInWithVerifiedEmail("friend@gmail.com", { inviteCode: code }));
    // The friend has no password yet; they can set one with "forgot password", then use either.
    assert.deepEqual(await accounts.signInWithPassword("friend@gmail.com", PASSWORD), { ok: false, reason: "wrong_password" });
    ok(await accounts.resetPassword(await resetToken("friend@gmail.com"), PASSWORD));
    assert.equal(ok(await accounts.signInWithPassword("friend@gmail.com", PASSWORD)).user.id, friend.user.id);
    assert.equal(ok(await accounts.signInWithVerifiedEmail("friend@gmail.com")).user.id, friend.user.id);
  });

  test("sessions end at sign-out or after their lifetime", async () => {
    const { sessionToken } = ok(await accounts.signUpWithPassword(ADMIN, PASSWORD));
    const { sessionToken: other } = ok(await accounts.signInWithPassword(ADMIN, PASSWORD)); // a second device
    await accounts.signOut(sessionToken);
    assert.equal(await accounts.userForSession(sessionToken), undefined);
    assert.ok(await accounts.userForSession(other));
    clock += SESSION_TTL_MS;
    assert.equal(await accounts.userForSession(other), undefined);
    assert.equal(await accounts.userForSession(undefined), undefined);
  });
});

describe("forgot password", () => {
  test("a reset link sets a new password, works once, and signs out every other device", async () => {
    const { sessionToken: before } = ok(await accounts.signUpWithPassword(ADMIN, PASSWORD));
    const token = await resetToken(ADMIN);
    assert.deepEqual(await accounts.describeSignInLink(token), { email: ADMIN, usable: true });
    assert.deepEqual(await accounts.resetPassword(token, "short"), { ok: false, reason: "weak_password", problem: "Use at least 10 characters." });
    ok(await accounts.resetPassword(token, "a brand new password"));
    assert.deepEqual(await accounts.resetPassword(token, "yet another password"), { ok: false, reason: "used" });
    assert.equal(await accounts.userForSession(before), undefined);
    assert.deepEqual(await accounts.signInWithPassword(ADMIN, PASSWORD), { ok: false, reason: "wrong_password" });
    ok(await accounts.signInWithPassword(ADMIN, "a brand new password"));
    assert.deepEqual(await accounts.resetPassword("nonsense", PASSWORD), { ok: false, reason: "invalid" });
  });

  test("links expire, are limited per email, and aren't made for unknown emails", async () => {
    await admin();
    const stale = await resetToken(ADMIN);
    clock += SIGN_IN_LINK_TTL_MS;
    assert.deepEqual(await accounts.resetPassword(stale, PASSWORD), { ok: false, reason: "expired" });
    assert.deepEqual(await accounts.requestPasswordReset("nobody@example.test"), { status: "no_access", email: "nobody@example.test" });
    assert.deepEqual(await accounts.requestPasswordReset("not an email"), { status: "invalid_email" });
    for (let i = 1; i < SIGN_IN_LINKS_PER_HOUR; i++) await resetToken(ADMIN);
    assert.equal((await accounts.requestPasswordReset(ADMIN)).status, "too_many");
  });

  test("the admin's first time can be a reset link too (the account from before passwords)", async () => {
    const token = await resetToken(ADMIN);
    const { user } = ok(await accounts.resetPassword(token, PASSWORD));
    assert.deepEqual([user.id, user.isAdmin], [LEGACY_OWNER_ID, true]);
    ok(await accounts.signInWithPassword(ADMIN, PASSWORD));
  });
});

test("only hashes of passwords, tokens and codes are stored", async () => {
  const { user, sessionToken } = ok(await accounts.signUpWithPassword(ADMIN, PASSWORD));
  const { code } = await accounts.createInvite(user);
  const reset = await resetToken(ADMIN);
  const stored = JSON.stringify([
    await db.rows("SELECT * FROM users"),
    await db.rows("SELECT * FROM sign_in_links"),
    await db.rows("SELECT * FROM sessions"),
    await db.rows("SELECT * FROM invites"),
  ]);
  for (const secret of [PASSWORD, reset, sessionToken, code]) assert.ok(!stored.includes(secret), secret);
  assert.match(String((await db.rows<{ password_hash: string }>("SELECT password_hash FROM users"))[0]?.password_hash), /^scrypt\$32768\$8\$1\$/);
});
