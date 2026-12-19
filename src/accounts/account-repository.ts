/**
 * Storage for accounts: users, one-time sign-in links, sessions and invites.
 * Tokens and codes are stored only as hashes (see accounts.ts). Kept apart
 * from ArchiveRepository: accounts are not archive data, and a hosted
 * database can implement this interface on its own.
 */
import type { IsoDateTime, UserId } from "../domain/archive-item.ts";

export type User = {
  id: UserId;
  /** Lower-cased. */
  email: string;
  isAdmin: boolean;
  createdAt: IsoDateTime;
  /** Salted scrypt hash (passwords.ts); absent until a password is set. */
  passwordHash?: string;
};

export type SignInLink = {
  tokenHash: string;
  email: string;
  inviteHash?: string;
  createdAt: IsoDateTime;
  expiresAt: IsoDateTime;
  usedAt?: IsoDateTime;
};

export type Session = {
  tokenHash: string;
  userId: UserId;
  createdAt: IsoDateTime;
  expiresAt: IsoDateTime;
};

export type Invite = {
  codeHash: string;
  createdBy: UserId;
  createdAt: IsoDateTime;
  expiresAt: IsoDateTime;
  usedBy?: UserId;
  usedAt?: IsoDateTime;
};

export interface AccountRepository {
  /** Runs `work` as one transaction: all its writes land together or not at all. Not nestable. */
  withTransaction<T>(work: (repo: AccountRepository) => Promise<T>): Promise<T>;

  findUserById(id: UserId): Promise<User | undefined>;
  findUserByEmail(email: string): Promise<User | undefined>;
  insertUser(user: User): Promise<void>;
  setPasswordHash(userId: UserId, passwordHash: string): Promise<void>;
  recordPasswordFailure(email: string, at: IsoDateTime): Promise<void>;
  countPasswordFailuresSince(email: string, since: IsoDateTime): Promise<number>;

  insertSignInLink(link: SignInLink): Promise<void>;
  findSignInLink(tokenHash: string): Promise<SignInLink | undefined>;
  /** Marks an unused link used; false if it was already used. */
  useSignInLink(tokenHash: string, at: IsoDateTime): Promise<boolean>;
  /** Links created for `email` at or after `since`. */
  countSignInLinksSince(email: string, since: IsoDateTime): Promise<number>;

  insertSession(session: Session): Promise<void>;
  findSession(tokenHash: string): Promise<Session | undefined>;
  deleteSession(tokenHash: string): Promise<void>;
  /** Signs the user out everywhere (after a password reset). */
  deleteSessionsOf(userId: UserId): Promise<void>;

  insertInvite(invite: Invite): Promise<void>;
  findInvite(codeHash: string): Promise<Invite | undefined>;
  /** Marks an unused invite used by `userId`; false if it was already used. */
  useInvite(codeHash: string, userId: UserId, at: IsoDateTime): Promise<boolean>;
  /** Invites `createdBy` made, newest first, with the email of whoever used each. */
  listInvites(createdBy: UserId): Promise<(Invite & { usedByEmail?: string })[]>;
}
