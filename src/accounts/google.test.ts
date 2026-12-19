import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import { emailFromIdToken, GOOGLE_TOKEN_URL, googleAuthUrl, googleClientFromEnv, googleVerifiedEmail, newGoogleAttempt } from "./google.ts";

const CLIENT = { clientId: "client-123.apps.googleusercontent.com", clientSecret: "test-secret" };
const NOW = new Date("2026-12-19T10:00:00Z");

/** An ID token as Google's token endpoint returns it (the signature isn't checked, so a placeholder). */
function idToken(claims: Record<string, unknown>): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part(claims)}.signature`;
}
const good = { iss: "https://accounts.google.com", aud: CLIENT.clientId, exp: NOW.getTime() / 1000 + 3600, email: "Friend@Gmail.com", email_verified: true };

describe("Google sign-in", () => {
  test("is on only when both settings are present", () => {
    assert.equal(googleClientFromEnv({}), undefined);
    assert.equal(googleClientFromEnv({ GOOGLE_CLIENT_ID: "x" }), undefined);
    assert.deepEqual(googleClientFromEnv({ GOOGLE_CLIENT_ID: " x ", GOOGLE_CLIENT_SECRET: "y" }), { clientId: "x", clientSecret: "y" });
  });

  test("sends people to Google with state, PKCE and only the email scope", () => {
    const attempt = newGoogleAttempt();
    assert.equal(attempt.challenge, createHash("sha256").update(attempt.verifier).digest("base64url"));
    const url = new URL(googleAuthUrl(CLIENT, { redirectUri: "http://localhost:3000/sign-in/google/callback", state: attempt.state, challenge: attempt.challenge }));
    assert.equal(url.searchParams.get("scope"), "openid email");
    assert.equal(url.searchParams.get("state"), attempt.state);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("client_id"), CLIENT.clientId);
    assert.ok(!url.toString().includes(CLIENT.clientSecret));
  });

  test("accepts only a current token for this app with a verified email", () => {
    assert.deepEqual(emailFromIdToken(idToken(good), CLIENT.clientId, NOW), { ok: true, email: "Friend@Gmail.com" });
    assert.deepEqual(emailFromIdToken(idToken({ ...good, iss: "accounts.google.com" }), CLIENT.clientId, NOW).ok, true);
    const bad = (claims: Record<string, unknown>) => emailFromIdToken(idToken(claims), CLIENT.clientId, NOW);
    assert.deepEqual(bad({ ...good, aud: "another-app" }), { ok: false, reason: "bad_token" });
    assert.deepEqual(bad({ ...good, iss: "https://evil.test" }), { ok: false, reason: "bad_token" });
    assert.deepEqual(bad({ ...good, exp: NOW.getTime() / 1000 - 1 }), { ok: false, reason: "bad_token" });
    assert.deepEqual(bad({ ...good, email_verified: false }), { ok: false, reason: "unverified_email" });
    assert.deepEqual(bad({ ...good, email: undefined }), { ok: false, reason: "bad_token" });
    assert.deepEqual(emailFromIdToken("not-a-token", CLIENT.clientId, NOW), { ok: false, reason: "bad_token" });
  });

  test("exchanges the code with the verifier, and fails closed when Google says no", async () => {
    let sent: URLSearchParams | undefined;
    const ok = await googleVerifiedEmail(CLIENT, {
      code: "the-code",
      verifier: "the-verifier",
      redirectUri: "http://localhost:3000/sign-in/google/callback",
      now: NOW,
      fetch: async (url, init) => {
        assert.equal(url, GOOGLE_TOKEN_URL);
        sent = init?.body as URLSearchParams;
        return Response.json({ id_token: idToken(good) });
      },
    });
    assert.deepEqual(ok, { ok: true, email: "Friend@Gmail.com" });
    assert.equal(sent?.get("code_verifier"), "the-verifier");
    assert.equal(sent?.get("grant_type"), "authorization_code");

    const refused = await googleVerifiedEmail(CLIENT, { code: "x", verifier: "y", redirectUri: "z", fetch: async () => new Response("{}", { status: 400 }) });
    assert.deepEqual(refused, { ok: false, reason: "exchange_failed" });
    const offline = await googleVerifiedEmail(CLIENT, { code: "x", verifier: "y", redirectUri: "z", fetch: async () => { throw new Error("offline"); } });
    assert.deepEqual(offline, { ok: false, reason: "exchange_failed" });
  });
});
