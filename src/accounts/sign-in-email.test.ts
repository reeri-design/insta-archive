import assert from "node:assert/strict";
import { test } from "node:test";
import { emailSettingsFromEnv, RESEND_EMAILS_URL, sendSignInEmail, signInEmail } from "./sign-in-email.ts";

const SETTINGS = { apiKey: "test-key", from: "Insta Archive <signin@example.test>", appUrl: "https://archive.example.test" };

test("sign-in emails are on only with a key, a sender and the app's address", () => {
  assert.deepEqual(emailSettingsFromEnv({}), { missing: ["RESEND_API_KEY", "SIGN_IN_EMAIL_FROM", "APP_URL"] });
  assert.deepEqual(emailSettingsFromEnv({ RESEND_API_KEY: "k", SIGN_IN_EMAIL_FROM: "f" }), { missing: ["APP_URL"] });
  assert.deepEqual(emailSettingsFromEnv({ RESEND_API_KEY: "k", SIGN_IN_EMAIL_FROM: "f", APP_URL: "https://a.test/" }), {
    settings: { apiKey: "k", from: "f", appUrl: "https://a.test" },
  });
});

test("sends one email through Resend, with the link on the app's own address", async () => {
  let sent: { url: string; init: RequestInit | undefined } | undefined;
  const result = await sendSignInEmail(SETTINGS, { to: "friend@example.test", token: "tok-123", newAccount: true, next: "/search?q=x" }, async (url, init) => {
    sent = { url, init };
    return Response.json({ id: "email-1" });
  });
  assert.deepEqual(result, { ok: true });
  assert.equal(sent?.url, RESEND_EMAILS_URL);
  assert.equal(new Headers(sent?.init?.headers).get("authorization"), "Bearer test-key");
  const body = JSON.parse(String(sent?.init?.body)) as { from: string; to: string[]; subject: string; text: string; html: string };
  assert.deepEqual([body.from, body.to, body.subject], [SETTINGS.from, ["friend@example.test"], "Create your Insta Archive account"]);
  const link = "https://archive.example.test/sign-in/confirm?token=tok-123&next=%2Fsearch%3Fq%3Dx";
  assert.ok(body.text.includes(link));
  assert.ok(body.html.includes(link.replace(/&/g, "&amp;")));
});

test("says why an email couldn't be sent", async () => {
  const refused = await sendSignInEmail(SETTINGS, { to: "a@example.test", token: "t", newAccount: false }, async () =>
    Response.json({ message: "The domain is not verified" }, { status: 403 }));
  assert.deepEqual(refused, { ok: false, error: "Resend answered 403: The domain is not verified" });
  const offline = await sendSignInEmail(SETTINGS, { to: "a@example.test", token: "t", newAccount: false }, async () => {
    throw new Error("offline");
  });
  assert.deepEqual(offline, { ok: false, error: "offline" });
});

test("the email text differs for a new account and a returning one", () => {
  assert.match(signInEmail("https://x.test/l", false).subject, /sign-in link/);
  assert.match(signInEmail("https://x.test/l", true).text, /invited/);
});
