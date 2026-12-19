/**
 * Accounts in the web app (see src/accounts/accounts.ts): the session cookie,
 * and who is signed in. Import only from server code (pages, route handlers,
 * server actions).
 *
 * Every page, action and route that touches an archive gets its owner from
 * requireOwner() (or ownerForRequest() in route handlers): the signed-in
 * person's id, so each person only ever sees their own items. The proxy
 * (src/proxy.ts) only sends visitors without a session cookie to sign-in
 * early; the real check is here, against the database.
 *
 * The demo archive has no accounts: it is a local preview owned by "local".
 *
 * Settings (.env.example): ADMIN_EMAIL, who can always sign up and becomes the
 * admin; SIGN_IN_LINK_DELIVERY=show, to show sign-in links on the page
 * instead of emailing them (honoured only for requests from your own computer;
 * see on-page-links.ts; there is no email sending yet); GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET for "Continue with
 * Google"; APP_URL, the public address when hosted.
 */
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { Accounts, LEGACY_OWNER_ID } from "../accounts/accounts.ts";
import type { User } from "../accounts/account-repository.ts";
import { googleClientFromEnv } from "../accounts/google.ts";
import { allowsOnPageSignInLinks } from "../accounts/on-page-links.ts";
import { dataSourceFromEnv } from "../config/data-source.ts";
import type { UserId } from "../domain/archive-item.ts";
import { accountRepository } from "./archive-server.ts";

/** The session cookie. Also read (only for presence) by src/proxy.ts. */
export const SESSION_COOKIE = "ia_session";

let accountsInstance: Accounts | undefined;

export function accountsEnabled(): boolean {
  return dataSourceFromEnv() !== "demo";
}

export function accounts(): Accounts {
  accountsInstance ??= new Accounts(accountRepository(), {
    ...(process.env.ADMIN_EMAIL && { adminEmail: process.env.ADMIN_EMAIL }),
  });
  return accountsInstance;
}

/** The signed-in user, if any (once per request). */
export const currentUser = cache(async (): Promise<User | undefined> => {
  if (!accountsEnabled()) return undefined;
  // The cookie first: reading it marks the page as per-request, so nothing touches the database at build time.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return accounts().userForSession(token);
});

/** The signed-in user; otherwise off to sign-in. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  return user;
}

/** Whose archive this request may see: the signed-in user's (or the demo's). Otherwise off to sign-in. */
export async function requireOwner(): Promise<UserId> {
  if (!accountsEnabled()) return LEGACY_OWNER_ID;
  return (await requireUser()).id;
}

/** For route handlers, which answer 401 instead of redirecting. */
export async function ownerForRequest(): Promise<UserId | undefined> {
  if (!accountsEnabled()) return LEGACY_OWNER_ID;
  return (await currentUser())?.id;
}

export async function startSession(sessionToken: string, expiresAt: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, sessionToken, {
    httpOnly: true,
    // Browsers accept secure cookies on http://localhost too, but not every one does; stay plain there.
    secure: !(await isLocalRequest()),
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt),
  });
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  await accounts().signOut(store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
}

/** Whether this request may see its sign-in link on the page rather than by email (see on-page-links.ts). */
export async function showSignInLinks(): Promise<boolean> {
  return allowsOnPageSignInLinks(process.env, await headers());
}

/** Google sign-in is on when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set. */
export function googleSignInEnabled(): boolean {
  return accountsEnabled() && googleClientFromEnv() !== undefined;
}

/** The app's public address: APP_URL when set (hosted), else this request's origin. */
export async function appOrigin(): Promise<string> {
  return process.env.APP_URL?.replace(/\/+$/, "") || (await requestOrigin());
}

/** This request's origin, for links people copy (invites). */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? ((await isLocalRequest()) ? "http" : "https");
  return `${proto}://${host}`;
}

async function isLocalRequest(): Promise<boolean> {
  const host = (await headers()).get("host") ?? "";
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
}
