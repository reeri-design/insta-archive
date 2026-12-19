/**
 * Sends visitors without a session cookie to sign-in before any page renders.
 * Only an early, optimistic check: it reads whether the cookie is there, not
 * whether it is valid. Every page and route still checks the session against
 * the database (src/app/auth.ts), so a stale or forged cookie gets nothing.
 *
 * The demo archive has no accounts, so nothing is redirected there.
 */
import { NextResponse, type NextRequest } from "next/server";

/** Must match SESSION_COOKIE in src/app/auth.ts (not imported: the proxy stays free of database code). */
const SESSION_COOKIE = "ia_session";

/** Pages anyone may open: signing in, accepting an invite, and resetting a password. */
const PUBLIC = [/^\/sign-in(\/|$)/, /^\/invite\//, /^\/forgot-password$/, /^\/reset-password$/];

export function proxy(request: NextRequest) {
  if (process.env.ARCHIVE_DATA_SOURCE?.trim() === "demo") return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  if (PUBLIC.some((pattern) => pattern.test(pathname))) return NextResponse.next();
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  // Media and API requests get a plain 401; pages go to sign-in and come back afterwards.
  if (pathname.startsWith("/api/") || pathname.includes("/media/")) return new NextResponse("Sign in first", { status: 401 });
  const signIn = new URL("/sign-in", request.url);
  if (pathname !== "/") signIn.searchParams.set("next", pathname + search);
  return NextResponse.redirect(signIn);
}

export const config = {
  // Everything except Next's own files and static files in public/ (anything with a file extension).
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.[a-zA-Z0-9]+$).*)"],
};
