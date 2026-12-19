/**
 * "Continue with Google": OpenID Connect sign-in with Google, by hand (no
 * library). Only the email Google has verified is used; the account rules are
 * the same as for email links (Accounts.signInWithVerifiedEmail).
 *
 *   /sign-in/google → Google's consent screen → /sign-in/google/callback?code
 *   → exchange the code (with the PKCE verifier) for an ID token → its email
 *
 * The ID token comes straight from Google's token endpoint over TLS, so its
 * claims are trusted without checking its signature (OpenID Connect Core
 * §3.1.3.7); the issuer, audience, expiry and email_verified are still checked.
 *
 * Settings: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, from an OAuth client
 * ("Web application") in Google Cloud Console, whose authorised redirect URI
 * is <app>/sign-in/google/callback.
 */
import { createHash, randomBytes } from "node:crypto";

export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

export type GoogleClient = { clientId: string; clientSecret: string };

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The configured client, or undefined when Google sign-in is off. */
export function googleClientFromEnv(env: Readonly<Record<string, string | undefined>> = process.env): GoogleClient | undefined {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

/** A fresh state value and PKCE pair for one sign-in attempt. */
export function newGoogleAttempt(): { state: string; verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { state: randomBytes(16).toString("base64url"), verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

export function googleAuthUrl(client: GoogleClient, options: { redirectUri: string; state: string; challenge: string }): string {
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: options.redirectUri,
    response_type: "code",
    scope: "openid email",
    state: options.state,
    code_challenge: options.challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `${GOOGLE_AUTH_URL}?${params}`;
}

export type GoogleEmailResult = { ok: true; email: string } | { ok: false; reason: "exchange_failed" | "bad_token" | "unverified_email" };

/** Exchanges the callback's code for an ID token and returns its verified email. */
export async function googleVerifiedEmail(
  client: GoogleClient,
  options: { code: string; verifier: string; redirectUri: string; now?: Date; fetch?: Fetch },
): Promise<GoogleEmailResult> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  let idToken: unknown;
  try {
    const response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code: options.code,
        client_id: client.clientId,
        client_secret: client.clientSecret,
        redirect_uri: options.redirectUri,
        grant_type: "authorization_code",
        code_verifier: options.verifier,
      }),
    });
    if (!response.ok) return { ok: false, reason: "exchange_failed" };
    idToken = ((await response.json()) as { id_token?: unknown }).id_token;
  } catch {
    return { ok: false, reason: "exchange_failed" };
  }
  if (typeof idToken !== "string") return { ok: false, reason: "bad_token" };
  return emailFromIdToken(idToken, client.clientId, options.now ?? new Date());
}

/** The checks on the ID token's claims (see the module comment). */
export function emailFromIdToken(idToken: string, clientId: string, now: Date): GoogleEmailResult {
  let claims: Record<string, unknown>;
  try {
    const payload = idToken.split(".")[1];
    if (!payload) return { ok: false, reason: "bad_token" };
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "bad_token" };
  }
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (typeof claims.iss !== "string" || !ISSUERS.has(claims.iss)) return { ok: false, reason: "bad_token" };
  if (!audience.includes(clientId)) return { ok: false, reason: "bad_token" };
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= now.getTime()) return { ok: false, reason: "bad_token" };
  if (typeof claims.email !== "string") return { ok: false, reason: "bad_token" };
  if (claims.email_verified !== true && claims.email_verified !== "true") return { ok: false, reason: "unverified_email" };
  return { ok: true, email: claims.email };
}
