/**
 * Accounts: invite-only sign-in by email link or Google.
 *
 *   email (+ invite for a new person) → one-time sign-in link → session
 *   Google account (+ invite for a new person) → session
 *
 * - Anyone with an account can ask for a link. A new person needs a valid
 *   invite, except the admin email (ADMIN_EMAIL), which can always sign up.
 * - The first admin takes the id LEGACY_OWNER_ID ("local"), so the archive
 *   imported before accounts existed, and the CLIs' default owner, are theirs.
 *   Everyone else gets a random id; their items are owned by that id.
 * - Links, sessions and invites are random tokens; only their SHA-256 is
 *   stored, so a copy of the database can't be used to sign in.
 * - Asking for a link never says whether an account exists: the caller shows
 *   the same message either way (see SignInRequest).
 *
 * No Next.js here: the app wires this to cookies and pages (src/app/auth.ts).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IsoDateTime, UserId } from "../domain/archive-item.ts";
import type { AccountRepository, User } from "./account-repository.ts";

/** The owner id of the archive from before accounts; the first admin takes it. */
export const LEGACY_OWNER_ID = "local" as UserId;

export const SIGN_IN_LINK_TTL_MS = 15 * 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
/** At most this many links per email per hour. */
export const SIGN_IN_LINKS_PER_HOUR = 5;

export type AccountsOptions = {
  /** Who may always sign up, and becomes an admin. Lower-cased on use. */
  adminEmail?: string;
  now?: () => Date;
  /** A new random token (tests may fix it). */
  token?: () => string;
};

export type SignInRequest =
  /** A link was made: send it (or, locally, show it). */
  | { status: "link"; email: string; token: string; newAccount: boolean }
  /** No account and no usable invite. Show the same "check your email" message as for "link". */
  | { status: "no_access"; email: string }
  | { status: "invalid_email" }
  | { status: "too_many"; email: string };

export type InviteStatus = "valid" | "used" | "expired" | "unknown";

export type SignInResult =
  | { ok: true; user: User; sessionToken: string; expiresAt: IsoDateTime }
  | { ok: false; reason: "invalid" | "expired" | "used" | "no_access" };

export class Accounts {
  private readonly repo: AccountRepository;
  private readonly adminEmail: string | undefined;
  private readonly now: () => Date;
  private readonly token: () => string;

  constructor(repo: AccountRepository, options: AccountsOptions = {}) {
    this.repo = repo;
    this.adminEmail = options.adminEmail ? normalizeEmail(options.adminEmail) : undefined;
    this.now = options.now ?? (() => new Date());
    this.token = options.token ?? (() => randomBytes(32).toString("base64url"));
  }

  /** Step 1: someone enters their email (and, if new, came through an invite). */
  async requestSignInLink(rawEmail: string, options: { inviteCode?: string } = {}): Promise<SignInRequest> {
    const email = normalizeEmail(rawEmail);
    if (!isEmail(email)) return { status: "invalid_email" };
    const now = this.now();
    const recent = await this.repo.countSignInLinksSince(email, iso(now.getTime() - 60 * 60 * 1000));
    if (recent >= SIGN_IN_LINKS_PER_HOUR) return { status: "too_many", email };

    const existing = await this.repo.findUserByEmail(email);
    const inviteHash = options.inviteCode ? hash(options.inviteCode) : undefined;
    if (!existing && email !== this.adminEmail) {
      if (!inviteHash || (await this.inviteStatusByHash(inviteHash)) !== "valid") return { status: "no_access", email };
    }

    const token = this.token();
    await this.repo.insertSignInLink({
      tokenHash: hash(token),
      email,
      ...(!existing && inviteHash && email !== this.adminEmail && { inviteHash }),
      createdAt: iso(now.getTime()),
      expiresAt: iso(now.getTime() + SIGN_IN_LINK_TTL_MS),
    });
    return { status: "link", email, token, newAccount: !existing };
  }

  /** Who a link is for, without using it (the confirm page shows this). */
  async describeSignInLink(token: string): Promise<{ email: string; usable: boolean } | undefined> {
    const link = await this.repo.findSignInLink(hash(token));
    if (!link) return undefined;
    return { email: link.email, usable: !link.usedAt && link.expiresAt > iso(this.now().getTime()) };
  }

  /** Step 2: the link is opened and confirmed. Uses it up and starts a session. */
  async completeSignIn(token: string): Promise<SignInResult> {
    const tokenHash = hash(token);
    const now = iso(this.now().getTime());
    return this.repo.withTransaction(async (repo) => {
      const link = await repo.findSignInLink(tokenHash);
      if (!link) return { ok: false, reason: "invalid" };
      if (link.usedAt) return { ok: false, reason: "used" };
      if (link.expiresAt <= now) return { ok: false, reason: "expired" };
      if (!(await repo.useSignInLink(tokenHash, now))) return { ok: false, reason: "used" };

      return this.joinAndStartSession(repo, link.email, link.inviteHash, now);
    });
  }

  /**
   * Sign-in with an email someone else has verified (Google): the same rules as
   * a link. An existing account or the admin gets straight in; someone new
   * needs a valid invite, which this uses up.
   */
  async signInWithVerifiedEmail(rawEmail: string, options: { inviteCode?: string } = {}): Promise<SignInResult> {
    const email = normalizeEmail(rawEmail);
    if (!isEmail(email)) return { ok: false, reason: "invalid" };
    const now = iso(this.now().getTime());
    const inviteHash = options.inviteCode ? hash(options.inviteCode) : undefined;
    return this.repo.withTransaction((repo) => this.joinAndStartSession(repo, email, inviteHash, now));
  }

  /** The account for `email` (created now for the admin or with a valid invite), and a new session for it. */
  private async joinAndStartSession(repo: AccountRepository, email: string, inviteHash: string | undefined, now: IsoDateTime): Promise<SignInResult> {
    let user = await repo.findUserByEmail(email);
    if (!user) {
      const isAdmin = email === this.adminEmail;
      const id = isAdmin && !(await repo.findUserById(LEGACY_OWNER_ID)) ? LEGACY_OWNER_ID : (randomUUID() as UserId);
      user = { id, email, isAdmin, createdAt: now };
      if (!isAdmin) {
        // The invite must still be good now, and is used up by this sign-up.
        if (!inviteHash || statusOf(await repo.findInvite(inviteHash), now) !== "valid") return { ok: false, reason: "no_access" };
        await repo.insertUser(user);
        if (!(await repo.useInvite(inviteHash, user.id, now))) throw new Error("Invite was used concurrently");
      } else {
        await repo.insertUser(user);
      }
    }
    const sessionToken = this.token();
    const expiresAt = iso(this.now().getTime() + SESSION_TTL_MS);
    await repo.insertSession({ tokenHash: hash(sessionToken), userId: user.id, createdAt: now, expiresAt });
    return { ok: true, user, sessionToken, expiresAt };
  }

  /** The signed-in user for a session cookie's token, if the session is current. */
  async userForSession(sessionToken: string | undefined): Promise<User | undefined> {
    if (!sessionToken) return undefined;
    const session = await this.repo.findSession(hash(sessionToken));
    if (!session || session.expiresAt <= iso(this.now().getTime())) return undefined;
    return this.repo.findUserById(session.userId);
  }

  async signOut(sessionToken: string | undefined): Promise<void> {
    if (sessionToken) await this.repo.deleteSession(hash(sessionToken));
  }

  /** A new single-use invite from an admin. The code is returned once and only its hash kept. */
  async createInvite(by: User): Promise<{ code: string; expiresAt: IsoDateTime }> {
    if (!by.isAdmin) throw new Error("Only an admin can invite");
    const code = this.token();
    const now = this.now().getTime();
    const expiresAt = iso(now + INVITE_TTL_MS);
    await this.repo.insertInvite({ codeHash: hash(code), createdBy: by.id, createdAt: iso(now), expiresAt });
    return { code, expiresAt };
  }

  async inviteStatus(code: string): Promise<InviteStatus> {
    return this.inviteStatusByHash(hash(code));
  }

  /** An admin's invites, newest first, each with its status. */
  async listInvites(by: User) {
    const now = iso(this.now().getTime());
    return (await this.repo.listInvites(by.id)).map((invite) => ({ ...invite, status: statusOf(invite, now) }));
  }

  private async inviteStatusByHash(codeHash: string): Promise<InviteStatus> {
    return statusOf(await this.repo.findInvite(codeHash), iso(this.now().getTime()));
  }
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** A plain check (something@something.tld, no spaces); the link proves the address works. */
export function isEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function statusOf(invite: { usedBy?: unknown; expiresAt: IsoDateTime } | undefined, now: IsoDateTime): InviteStatus {
  if (!invite) return "unknown";
  if (invite.usedBy) return "used";
  return invite.expiresAt <= now ? "expired" : "valid";
}

function hash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function iso(ms: number): IsoDateTime {
  return new Date(ms).toISOString();
}
