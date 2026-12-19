/**
 * Emails a password reset link ("Forgot password"), through Resend's HTTP API (no SDK).
 *
 * Settings: RESEND_API_KEY, and SIGN_IN_EMAIL_FROM, the sender, e.g.
 * "Insta Archive <signin@your-domain.com>" for a domain verified in Resend,
 * or Resend's test sender "onboarding@resend.dev" (which only delivers to the
 * Resend account's own address). Emailed links always start with APP_URL,
 * never with the address a request claims to come from, so nobody can get
 * the site to email someone a link that leads elsewhere.
 */
export const RESEND_EMAILS_URL = "https://api.resend.com/emails";

type Env = Readonly<Record<string, string | undefined>>;
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export type EmailSettings = { apiKey: string; from: string; appUrl: string };

/** The settings, or undefined (with what's missing) when sign-in emails are off. */
export function emailSettingsFromEnv(env: Env = process.env): { settings: EmailSettings } | { missing: string[] } {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.SIGN_IN_EMAIL_FROM?.trim();
  const appUrl = env.APP_URL?.trim().replace(/\/+$/, "");
  const missing = [!apiKey && "RESEND_API_KEY", !from && "SIGN_IN_EMAIL_FROM", !appUrl && "APP_URL"].filter((m): m is string => Boolean(m));
  if (!apiKey || !from || !appUrl) return { missing };
  return { settings: { apiKey, from, appUrl } };
}

/** Subject and bodies of the email; the link is the only thing in it that lets anyone set a password. */
export function resetEmail(link: string, firstPassword: boolean): { subject: string; text: string; html: string } {
  const subject = firstPassword ? "Set your Insta Archive password" : "Reset your Insta Archive password";
  const action = firstPassword ? "Set my password" : "Choose a new password";
  const lead = firstPassword
    ? "Open this link to set a password for Insta Archive:"
    : "Someone (hopefully you) asked to reset your Insta Archive password. Open this link to choose a new one:";
  const footnote = "It works once, for 15 minutes. If you didn’t ask for it, ignore this email: your password stays as it is.";
  const text = `${lead}\n\n${link}\n\n${footnote}\n`;
  const safeLink = escapeHtml(link);
  const html = `<div style="font-family: -apple-system, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.5; color: #1f1b16; max-width: 480px">
<p>${escapeHtml(lead)}</p>
<p><a href="${safeLink}" style="display: inline-block; padding: 10px 18px; border-radius: 999px; background: #1f1b16; color: #ffffff; text-decoration: none">${action}</a></p>
<p style="color: #6b655b; font-size: 13px">${escapeHtml(footnote)}</p>
<p style="color: #6b655b; font-size: 13px; word-break: break-all">${safeLink}</p>
</div>`;
  return { subject, text, html };
}

export type SendResult = { ok: true } | { ok: false; error: string };

export async function sendResetEmail(
  settings: EmailSettings,
  message: { to: string; token: string; firstPassword: boolean },
  fetchImpl: Fetch = globalThis.fetch,
): Promise<SendResult> {
  const link = `${settings.appUrl}/reset-password?${new URLSearchParams({ token: message.token })}`;
  const { subject, text, html } = resetEmail(link, message.firstPassword);
  try {
    const response = await fetchImpl(RESEND_EMAILS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: settings.from, to: [message.to], subject, text, html }),
    });
    if (response.ok) return { ok: true };
    const detail = ((await response.json().catch(() => ({}))) as { message?: unknown }).message;
    return { ok: false, error: `Resend answered ${response.status}${typeof detail === "string" ? `: ${detail}` : ""}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
