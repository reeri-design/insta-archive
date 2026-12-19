import { cookies } from "next/headers";
import { googleClientFromEnv, googleVerifiedEmail } from "../../../../accounts/google.ts";
import { accounts, appOrigin, googleSignInEnabled, startSession } from "../../../auth.ts";
import { safeNext } from "../../next-path.ts";
import { decodeAttempt, redirectTo, GOOGLE_ATTEMPT_COOKIE } from "../attempt-cookie.ts";

/**
 * Where Google sends people back. Checks the attempt, gets the verified email
 * and applies the usual account rules: an existing account or the admin gets
 * in; someone new needs the invite they started from.
 */
export async function GET(request: Request): Promise<Response> {
  const client = googleClientFromEnv();
  if (!client || !googleSignInEnabled()) return new Response("Google sign-in isn’t set up", { status: 404 });
  const origin = await appOrigin();
  const store = await cookies();
  const attempt = decodeAttempt(store.get(GOOGLE_ATTEMPT_COOKIE)?.value);
  store.delete({ name: GOOGLE_ATTEMPT_COOKIE, path: "/sign-in/google" });

  const url = new URL(request.url);
  // Back to where they started (their invite, or sign-in), with a reason the page explains.
  const back = (reason: string) =>
    redirectTo(`${origin}${attempt?.invite ? `/invite/${encodeURIComponent(attempt.invite)}` : "/sign-in"}?error=${reason}`);

  if (url.searchParams.get("error")) return back("google_cancelled"); // e.g. they pressed Cancel at Google
  const code = url.searchParams.get("code");
  if (!attempt || !code || url.searchParams.get("state") !== attempt.state) return back("google_failed");

  const verified = await googleVerifiedEmail(client, { code, verifier: attempt.verifier, redirectUri: `${origin}/sign-in/google/callback` });
  if (!verified.ok) return back(verified.reason === "unverified_email" ? "google_unverified" : "google_failed");

  const result = await accounts().signInWithVerifiedEmail(verified.email, attempt.invite ? { inviteCode: attempt.invite } : {});
  if (!result.ok) return back(result.reason === "no_access" ? "no_access" : "google_failed");
  await startSession(result.sessionToken, result.expiresAt);
  return redirectTo(`${origin}${safeNext(attempt.next)}`);
}
