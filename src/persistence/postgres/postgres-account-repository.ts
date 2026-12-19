/** AccountRepository on Postgres (see the SQLite one; the account tests run against both). */
import type { AccountRepository, Invite, Session, SignInLink, User } from "../../accounts/account-repository.ts";
import type { IsoDateTime, UserId } from "../../domain/archive-item.ts";
import type { PgDatabase, PgQueryable } from "./database.ts";

type UserRow = { id: string; email: string; is_admin: boolean; created_at: string; password_hash: string | null };
type LinkRow = { token_hash: string; email: string; invite_hash: string | null; created_at: string; expires_at: string; used_at: string | null };
type SessionRow = { token_hash: string; user_id: string; created_at: string; expires_at: string };
type InviteRow = {
  code_hash: string; created_by: string; created_at: string; expires_at: string; used_by: string | null; used_at: string | null;
  used_by_email?: string | null;
};

export class PostgresAccountRepository implements AccountRepository {
  private readonly root: PgDatabase;
  private readonly tx: PgQueryable | undefined;

  constructor(db: PgDatabase, tx?: PgQueryable) {
    this.root = db;
    this.tx = tx;
  }

  private get q(): PgQueryable {
    return this.tx ?? this.root;
  }

  async withTransaction<T>(work: (repo: AccountRepository) => Promise<T>): Promise<T> {
    if (this.tx) throw new Error("withTransaction cannot be nested");
    return this.root.transaction((tx) => work(new PostgresAccountRepository(this.root, tx)));
  }

  async findUserById(id: UserId): Promise<User | undefined> {
    const row = (await this.q.query<UserRow>("SELECT * FROM users WHERE id = $1", [id])).rows[0];
    return row && toUser(row);
  }

  async findUserByEmail(email: string): Promise<User | undefined> {
    const row = (await this.q.query<UserRow>("SELECT * FROM users WHERE email = $1", [email])).rows[0];
    return row && toUser(row);
  }

  async insertUser(user: User): Promise<void> {
    await this.q.query("INSERT INTO users (id, email, is_admin, created_at, password_hash) VALUES ($1, $2, $3, $4, $5)", [
      user.id,
      user.email,
      user.isAdmin,
      user.createdAt,
      user.passwordHash ?? null,
    ]);
  }

  async setPasswordHash(userId: UserId, passwordHash: string): Promise<void> {
    await this.q.query("UPDATE users SET password_hash = $1 WHERE id = $2", [passwordHash, userId]);
  }

  async recordPasswordFailure(email: string, at: IsoDateTime): Promise<void> {
    await this.q.query("INSERT INTO password_failures (email, failed_at) VALUES ($1, $2)", [email, at]);
  }

  async countPasswordFailuresSince(email: string, since: IsoDateTime): Promise<number> {
    const { rows } = await this.q.query<{ n: number }>("SELECT count(*)::int AS n FROM password_failures WHERE email = $1 AND failed_at >= $2", [email, since]);
    return rows[0]?.n ?? 0;
  }

  async insertSignInLink(link: SignInLink): Promise<void> {
    await this.q.query(
      "INSERT INTO sign_in_links (token_hash, email, invite_hash, created_at, expires_at, used_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [link.tokenHash, link.email, link.inviteHash ?? null, link.createdAt, link.expiresAt, link.usedAt ?? null],
    );
  }

  async findSignInLink(tokenHash: string): Promise<SignInLink | undefined> {
    const row = (await this.q.query<LinkRow>("SELECT * FROM sign_in_links WHERE token_hash = $1", [tokenHash])).rows[0];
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
    const { rowCount } = await this.q.query("UPDATE sign_in_links SET used_at = $1 WHERE token_hash = $2 AND used_at IS NULL", [at, tokenHash]);
    return rowCount === 1;
  }

  async countSignInLinksSince(email: string, since: IsoDateTime): Promise<number> {
    const { rows } = await this.q.query<{ n: number }>("SELECT count(*)::int AS n FROM sign_in_links WHERE email = $1 AND created_at >= $2", [email, since]);
    return rows[0]?.n ?? 0;
  }

  async insertSession(session: Session): Promise<void> {
    await this.q.query("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4)", [
      session.tokenHash,
      session.userId,
      session.createdAt,
      session.expiresAt,
    ]);
  }

  async findSession(tokenHash: string): Promise<Session | undefined> {
    const row = (await this.q.query<SessionRow>("SELECT * FROM sessions WHERE token_hash = $1", [tokenHash])).rows[0];
    return row && { tokenHash: row.token_hash, userId: row.user_id as UserId, createdAt: row.created_at, expiresAt: row.expires_at };
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.q.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
  }

  async deleteSessionsOf(userId: UserId): Promise<void> {
    await this.q.query("DELETE FROM sessions WHERE user_id = $1", [userId]);
  }

  async insertInvite(invite: Invite): Promise<void> {
    await this.q.query(
      "INSERT INTO invites (code_hash, created_by, created_at, expires_at, used_by, used_at) VALUES ($1, $2, $3, $4, $5, $6)",
      [invite.codeHash, invite.createdBy, invite.createdAt, invite.expiresAt, invite.usedBy ?? null, invite.usedAt ?? null],
    );
  }

  async findInvite(codeHash: string): Promise<Invite | undefined> {
    const row = (await this.q.query<InviteRow>("SELECT * FROM invites WHERE code_hash = $1", [codeHash])).rows[0];
    return row && toInvite(row);
  }

  async useInvite(codeHash: string, userId: UserId, at: IsoDateTime): Promise<boolean> {
    const { rowCount } = await this.q.query("UPDATE invites SET used_by = $1, used_at = $2 WHERE code_hash = $3 AND used_by IS NULL", [userId, at, codeHash]);
    return rowCount === 1;
  }

  async listInvites(createdBy: UserId): Promise<(Invite & { usedByEmail?: string })[]> {
    const { rows } = await this.q.query<InviteRow>(
      `SELECT i.*, u.email AS used_by_email FROM invites i LEFT JOIN users u ON u.id = i.used_by
       WHERE i.created_by = $1 ORDER BY i.created_at DESC`,
      [createdBy],
    );
    return rows.map((row) => ({ ...toInvite(row), ...(row.used_by_email && { usedByEmail: row.used_by_email }) }));
  }
}

function toUser(row: UserRow): User {
  return {
    id: row.id as UserId,
    email: row.email,
    isAdmin: row.is_admin,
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
