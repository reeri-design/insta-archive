import { cookies } from "next/headers";
import { googleAuthUrl, googleClientFromEnv, newGoogleAttempt } from "../../../accounts/google.ts";
import { appOrigin, googleSignInEnabled } from "../../auth.ts";
import { safeNext } from "../next-path.ts";
import { encodeAttempt, redirectTo, GOOGLE_ATTEMPT_COOKIE, GOOGLE_ATTEMPT_MAX_AGE_S } from "./attempt-cookie.ts";

/** "Continue with Google": off to Google's sign-in, remembering this attempt in a cookie. */
export async function GET(request: Request): Promise<Response> {
  const client = googleClientFromEnv();
  if (!client || !googleSignInEnabled()) return new Response("Google sign-in isn’t set up", { status: 404 });
  const url = new URL(request.url);
  const invite = url.searchParams.get("invite") || undefined;
  const next = safeNext(url.searchParams.get("next") ?? undefined);
  const origin = await appOrigin();
  const { state, verifier, challenge } = newGoogleAttempt();

  (await cookies()).set(GOOGLE_ATTEMPT_COOKIE, encodeAttempt({ state, verifier, ...(invite && { invite }), ...(next !== "/" && { next }) }), {
    httpOnly: true,
    secure: origin.startsWith("https:"),
    sameSite: "lax", // sent on the top-level redirect back from Google
    path: "/sign-in/google",
    maxAge: GOOGLE_ATTEMPT_MAX_AGE_S,
  });
  return redirectTo(googleAuthUrl(client, { redirectUri: `${origin}/sign-in/google/callback`, state, challenge }));
}
