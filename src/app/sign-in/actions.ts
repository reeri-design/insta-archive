"use server";

import { redirect } from "next/navigation";
import type { SignInResult } from "../../accounts/accounts.ts";
import { emailSettingsFromEnv, sendResetEmail } from "../../accounts/reset-email.ts";
import { accounts, showSignInLinks, startSession } from "../auth.ts";
import { safeNext } from "./next-path.ts";

export type FormState = {
  /** What was typed, so an error doesn't clear it. */
  email?: string;
  /** Shown above the button in red. */
  error?: string;
};

const FAILURES: Record<Exclude<SignInResult, { ok: true }>["reason"], string> = {
  wrong_password: "That email and password don’t match.",
  too_many: "Too many tries for this email. Wait 15 minutes, or reset your password.",
  exists: "There’s already an account for this email. Sign in instead.",
  no_access: "This invite has been used or has expired. Ask for a new one.",
  invalid: "That doesn’t look like an email address.",
  expired: "This link has expired. Links last 15 minutes: ask for a new one.",
  used: "This link has already been used. Ask for a new one.",
  weak_password: "That password won’t do.",
};

function failure(result: Exclude<SignInResult, { ok: true }>): string {
  return result.reason === "weak_password" ? result.problem : FAILURES[result.reason];
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "");

/** Sign in with an email and password. */
export async function signIn(_previous: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  const result = await accounts().signInWithPassword(email, field(form, "password"));
  if (!result.ok) return { email, error: failure(result) };
  await startSession(result.sessionToken, result.expiresAt);
  redirect(safeNext(field(form, "next")));
}

/** Create an account from an invite (or, for the admin email, without one). */
export async function signUp(_previous: FormState, form: FormData): Promise<FormState> {
  const email = field(form, "email");
  const invite = field(form, "invite") || undefined;
  const result = await accounts().signUpWithPassword(email, field(form, "password"), invite ? { inviteCode: invite } : {});
  if (!result.ok) return { email, error: failure(result) };
  await startSession(result.sessionToken, result.expiresAt);
  redirect("/");
}

export type ResetRequestState = FormState & {
  /** Only on your own computer (see on-page-links.ts): the reset link itself. */
  link?: string;
  /** Elsewhere: the address a link was emailed to, if it has an account (the page doesn't say which). */
  sentTo?: string;
};

/** Forgot password: a one-time link to set a new one, shown here on your own computer, emailed anywhere else. */
export async function requestReset(_previous: ResetRequestState, form: FormData): Promise<ResetRequestState> {
  const email = field(form, "email");
  const result = await accounts().requestPasswordReset(email);
  if (result.status === "invalid_email") return { email, error: "That doesn’t look like an email address." };
  if (result.status === "too_many") return { email, error: "That’s a lot of reset links for one email. Try again in an hour." };

  if (await showSignInLinks()) {
    // On your own computer only, so saying why is fine here.
    if (result.status === "no_access") return { email, error: "There’s no account for this email." };
    return { link: `/reset-password?${new URLSearchParams({ token: result.token })}` };
  }

  const emailing = emailSettingsFromEnv();
  if ("missing" in emailing) {
    console.error(`Reset emails are off: ${emailing.missing.join(", ")} not set.`);
    return { email, error: "Password reset emails aren’t set up on this server yet." };
  }
  if (result.status === "link") {
    const sent = await sendResetEmail(emailing.settings, { to: result.email, token: result.token, firstPassword: result.newAccount });
    if (!sent.ok) {
      console.error(`A reset email failed: ${sent.error}`);
      return { email, error: "The email couldn’t be sent just now. Try again in a minute." };
    }
  }
  // The same answer whether or not the email has an account.
  return { sentTo: result.email };
}

/** The reset link's page: set the new password and sign in. */
export async function setNewPassword(_previous: FormState, form: FormData): Promise<FormState> {
  const result = await accounts().resetPassword(field(form, "token"), field(form, "password"));
  if (!result.ok) return { error: failure(result) };
  await startSession(result.sessionToken, result.expiresAt);
  redirect("/");
}
