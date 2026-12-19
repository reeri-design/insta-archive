/**
 * One Google sign-in attempt, kept in a short-lived cookie between leaving for
 * Google and coming back: the state (so a forged callback is refused), the
 * PKCE verifier, and the invite and page to return to.
 */
export const GOOGLE_ATTEMPT_COOKIE = "ia_google";
export const GOOGLE_ATTEMPT_MAX_AGE_S = 10 * 60;

export type GoogleAttempt = { state: string; verifier: string; invite?: string; next?: string };

export function encodeAttempt(attempt: GoogleAttempt): string {
  return Buffer.from(JSON.stringify(attempt)).toString("base64url");
}

export function decodeAttempt(value: string | undefined): GoogleAttempt | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<GoogleAttempt>;
    if (typeof parsed.state !== "string" || typeof parsed.verifier !== "string") return undefined;
    return {
      state: parsed.state,
      verifier: parsed.verifier,
      ...(typeof parsed.invite === "string" && { invite: parsed.invite }),
      ...(typeof parsed.next === "string" && { next: parsed.next }),
    };
  } catch {
    return undefined;
  }
}

/** A redirect whose headers stay open, so the cookies set with cookies() are added to it. */
export function redirectTo(url: string): Response {
  return new Response(null, { status: 302, headers: { Location: url } });
}
