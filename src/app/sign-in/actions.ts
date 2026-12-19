"use server";

import { redirect } from "next/navigation";
import { accounts, showSignInLinks, startSession } from "../auth.ts";
import { emailSettingsFromEnv, sendSignInEmail } from "../../accounts/sign-in-email.ts";
import { safeNext } from "./next-path.ts";

export type SignInFormState = {
  /** What was typed, so an error doesn't clear it. */
  email?: string;
  /** Shown above the form in red. */
  error?: string;
  /** Shown once a link is on its way. */
  message?: string;
  /** Only on your own computer (see on-page-links.ts): the link itself, to click right here. */
  link?: string;
  /** Elsewhere: the address a link was emailed to, if it may sign in (the form doesn't say which). */
  sentTo?: string;
};

/** Step 1: an email (and, for someone new, their invite) asks for a sign-in link. */
export async function requestSignIn(_previous: SignInFormState, form: FormData): Promise<SignInFormState> {
  const email = String(form.get("email") ?? "");
  const invite = String(form.get("invite") ?? "") || undefined;
  const next = safeNext(String(form.get("next") ?? ""));
  const result = await accounts().requestSignInLink(email, invite ? { inviteCode: invite } : {});

  if (result.status === "invalid_email") return { email, error: "That doesn’t look like an email address." };
  if (result.status === "too_many") return { email, error: "That’s a lot of sign-in links for one email. Try again in an hour." };

  if (await showSignInLinks()) {
    // Shown on the page only on your own computer (see on-page-links.ts), so saying why is fine here.
    if (result.status === "no_access") {
      return { email, error: "There’s no account for this email yet. Insta Archive is invite-only: ask for an invite link." };
    }
    const params = new URLSearchParams({ token: result.token, ...(next !== "/" && { next }) });
    return {
      message: result.newAccount ? `Welcome! Here’s the link to create your account as ${result.email}.` : `Here’s your sign-in link for ${result.email}.`,
      link: `/sign-in/confirm?${params}`,
    };
  }

  // Everywhere else the link is emailed (see sign-in-email.ts).
  const emailing = emailSettingsFromEnv();
  if ("missing" in emailing) {
    console.error(`Sign-in emails are off: ${emailing.missing.join(", ")} not set.`);
    return { email, error: "Sign-in emails aren’t set up on this server yet." };
  }
  if (result.status === "link") {
    const sent = await sendSignInEmail(emailing.settings, { to: result.email, token: result.token, newAccount: result.newAccount, next });
    if (!sent.ok) {
      console.error(`A sign-in email failed: ${sent.error}`);
      return { email, error: "The email couldn’t be sent just now. Try again in a minute." };
    }
  }
  // The same answer whether or not the email may sign in, so the form never reveals who has an account.
  return { sentTo: result.email };
}

export type ConfirmState = { error?: string };

const CONFIRM_ERRORS = {
  invalid: "This sign-in link isn’t valid.",
  used: "This sign-in link has already been used.",
  expired: "This sign-in link has expired. Links last 15 minutes.",
  no_access: "The invite for this link has been used or has expired. Ask for a new invite.",
} as const;

/** Step 2: the link is opened and confirmed with a click (so link previews can't use it up). */
export async function confirmSignIn(_previous: ConfirmState, form: FormData): Promise<ConfirmState> {
  const result = await accounts().completeSignIn(String(form.get("token") ?? ""));
  if (!result.ok) return { error: CONFIRM_ERRORS[result.reason] };
  await startSession(result.sessionToken, result.expiresAt);
  redirect(safeNext(String(form.get("next") ?? "")));
}
