/**
 * AccountRepository on node:sqlite, in the same database as the archive
 * (tables from migration 8). Every method runs synchronously to completion
 * before its promise resolves.
 */
import type { DatabaseSync } from "node:sqlite";
import type { AccountRepository, Invite, Session, SignInLink, User } from "../../accounts/account-repository.ts";
import type { IsoDateTime, UserId } from "../../domain/archive-item.ts";

type UserRow = { id: string; email: string; is_admin: number; created_at: string; password_hash: string | null };
type LinkRow = { token_hash: string; email: string; invite_hash: string | null; created_at: string; expires_at: string; used_at: string | null };
type SessionRow = { token_hash: string; user_id: string; created_at: string; expires_at: string };
type InviteRow = {
  code_hash: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  used_by: string | null;
  used_at: string | null;
  used_by_email?: string | null;
};

export class SqliteAccountRepository implements AccountRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  async withTransaction<T>(work: (repo: AccountRepository) => Promise<T>): Promise<T> {
    if (this.db.isTransaction) throw new Error("withTransaction cannot be nested");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = await work(this);
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  async findUserById(id: UserId): Promise<User | undefined> {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
    return row && toUser(row);
  }

  async findUserByEmail(email: string): Promise<User | undefined> {
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email) as UserRow | undefined;
    return row && toUser(row);
  }

  async insertUser(user: User): Promise<void> {
    this.db
      .prepare("INSERT INTO users (id, email, is_admin, created_at, password_hash) VALUES (?, ?, ?, ?, ?)")
      .run(user.id, user.email, user.isAdmin ? 1 : 0, user.createdAt, user.passwordHash ?? null);
  }

  async setPasswordHash(userId: UserId, passwordHash: string): Promise<void> {
    this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
  }

  async recordPasswordFailure(email: string, at: IsoDateTime): Promise<void> {
    this.db.prepare("INSERT INTO password_failures (email, failed_at) VALUES (?, ?)").run(email, at);
  }

  async countPasswordFailuresSince(email: string, since: IsoDateTime): Promise<number> {
    return (this.db.prepare("SELECT count(*) AS n FROM password_failures WHERE email = ? AND failed_at >= ?").get(email, since) as { n: number }).n;
  }

  async insertSignInLink(link: SignInLink): Promise<void> {
    this.db
      .prepare("INSERT INTO sign_in_links (token_hash, email, invite_hash, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(link.tokenHash, link.email, link.inviteHash ?? null, link.createdAt, link.expiresAt, link.usedAt ?? null);
  }

  async findSignInLink(tokenHash: string): Promise<SignInLink | undefined> {
    const row = this.db.prepare("SELECT * FROM sign_in_links WHERE token_hash = ?").get(tokenHash) as LinkRow | undefined;
    if (!row) return undefined;
    return {
      tokenHash: row.token_hash,
      email: row.email,
      ...(row.invite_hash !== null && { inviteHash: row.invite_hash }),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      ...(row.used_at !== null && { usedAt: row.used_at }),
    };
  }

  async useSignInLink(tokenHash: string, at: IsoDateTime): Promise<boolean> {
    const result = this.db.prepare("UPDATE sign_in_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").run(at, tokenHash);
    return Number(result.changes) === 1;
  }

  async countSignInLinksSince(email: string, since: IsoDateTime): Promise<number> {
    const row = this.db.prepare("SELECT count(*) AS n FROM sign_in_links WHERE email = ? AND created_at >= ?").get(email, since) as { n: number };
    return row.n;
  }

  async insertSession(session: Session): Promise<void> {
    this.db
      .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)")
      .run(session.tokenHash, session.userId, session.createdAt, session.expiresAt);
  }

  async findSession(tokenHash: string): Promise<Session | undefined> {
    const row = this.db.prepare("SELECT * FROM sessions WHERE token_hash = ?").get(tokenHash) as SessionRow | undefined;
    return row && { tokenHash: row.token_hash, userId: row.user_id as UserId, createdAt: row.created_at, expiresAt: row.expires_at };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    this.db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
  }

  async deleteSessionsOf(userId: UserId): Promise<void> {
    this.db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  }

  async insertInvite(invite: Invite): Promise<void> {
    this.db
      .prepare("INSERT INTO invites (code_hash, created_by, created_at, expires_at, used_by, used_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(invite.codeHash, invite.createdBy, invite.createdAt, invite.expiresAt, invite.usedBy ?? null, invite.usedAt ?? null);
  }

  async findInvite(codeHash: string): Promise<Invite | undefined> {
    const row = this.db.prepare("SELECT * FROM invites WHERE code_hash = ?").get(codeHash) as InviteRow | undefined;
    return row && toInvite(row);
  }

  async useInvite(codeHash: string, userId: UserId, at: IsoDateTime): Promise<boolean> {
    const result = this.db.prepare("UPDATE invites SET used_by = ?, used_at = ? WHERE code_hash = ? AND used_by IS NULL").run(userId, at, codeHash);
    return Number(result.changes) === 1;
  }

  async listInvites(createdBy: UserId): Promise<(Invite & { usedByEmail?: string })[]> {
    const rows = this.db
      .prepare(
        `SELECT i.*, u.email AS used_by_email FROM invites i LEFT JOIN users u ON u.id = i.used_by
         WHERE i.created_by = ? ORDER BY i.created_at DESC`,
      )
      .all(createdBy) as InviteRow[];
    return rows.map((row) => ({ ...toInvite(row), ...(row.used_by_email && { usedByEmail: row.used_by_email }) }));
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id as UserId,
    email: row.email,
    isAdmin: row.is_admin === 1,
    createdAt: row.created_at,
    ...(row.password_hash !== null && { passwordHash: row.password_hash }),
  };
}

function toInvite(row: InviteRow): Invite {
  return {
    codeHash: row.code_hash,
    createdBy: row.created_by as UserId,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    ...(row.used_by !== null && { usedBy: row.used_by as UserId }),
    ...(row.used_at !== null && { usedAt: row.used_at }),
  };
}
