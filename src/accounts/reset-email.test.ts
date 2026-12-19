import assert from "node:assert/strict";
import { test } from "node:test";
import { emailSettingsFromEnv, RESEND_EMAILS_URL, resetEmail, sendResetEmail } from "./reset-email.ts";

const SETTINGS = { apiKey: "test-key", from: "Insta Archive <signin@example.test>", appUrl: "https://archive.example.test" };

test("reset emails are on only with a key, a sender and the app's address", () => {
  assert.deepEqual(emailSettingsFromEnv({}), { missing: ["RESEND_API_KEY", "SIGN_IN_EMAIL_FROM", "APP_URL"] });
  assert.deepEqual(emailSettingsFromEnv({ RESEND_API_KEY: "k", SIGN_IN_EMAIL_FROM: "f" }), { missing: ["APP_URL"] });
  assert.deepEqual(emailSettingsFromEnv({ RESEND_API_KEY: "k", SIGN_IN_EMAIL_FROM: "f", APP_URL: "https://a.test/" }), {
    settings: { apiKey: "k", from: "f", appUrl: "https://a.test" },
  });
});

test("sends one email through Resend, with the link on the app's own address", async () => {
  let sent: { url: string; init: RequestInit | undefined } | undefined;
  const result = await sendResetEmail(SETTINGS, { to: "friend@example.test", token: "tok-123", firstPassword: false }, async (url, init) => {
    sent = { url, init };
    return Response.json({ id: "email-1" });
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(sent?.url, RESEND_EMAILS_URL);
  assert.equal(new Headers(sent?.init?.headers).get("authorization"), "Bearer test-key");
  const body = JSON.parse(String(sent?.init?.body)) as { from: string; to: string[]; subject: string; text: string; html: string };
  assert.deepEqual([body.from, body.to, body.subject], [SETTINGS.from, ["friend@example.test"], "Reset your Insta Archive password"]);
  const link = "https://archive.example.test/reset-password?token=tok-123";
  assert.ok(body.text.includes(link));
  assert.ok(body.html.includes(link.replace(/&/g, "&amp;")));
});

test("says why an email couldn't be sent", async () => {
  const refused = await sendResetEmail(SETTINGS, { to: "a@example.test", token: "t", firstPassword: false }, async () =>
    Response.json({ message: "The domain is not verified" }, { status: 403 }));
  assert.deepEqual(refused, { ok: false, error: "Resend answered 403: The domain is not verified" });
  const offline = await sendResetEmail(SETTINGS, { to: "a@example.test", token: "t", firstPassword: false }, async () => {
    throw new Error("offline");
  });
  assert.deepEqual(offline, { ok: false, error: "offline" });
});

test("the email text differs for a first password and a reset", () => {
  assert.match(resetEmail("https://x.test/l", false).subject, /Reset/);
  assert.match(resetEmail("https://x.test/l", true).subject, /Set your/);
});
