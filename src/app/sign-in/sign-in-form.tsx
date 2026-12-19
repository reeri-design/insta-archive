"use client";

import Link from "next/link";
import { useActionState } from "react";
import { MIN_PASSWORD_LENGTH } from "../../accounts/passwords.ts";
import { requestReset, setNewPassword, signIn, signUp, type FormState, type ResetRequestState } from "./actions.ts";

/** Why a Google sign-in came back without signing in (see sign-in/google/callback). */
export const GOOGLE_ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in didn’t work. Try again, or use your email and password.",
  google_unverified: "Google hasn’t verified that account’s email address, so it can’t be used to sign in.",
  no_access: "There’s no account for that Google email yet. Insta Archive is invite-only: ask for an invite link.",
};

/** "Continue with Google", and the "or" before the email form (only when Google sign-in is set up). */
export function GoogleOption({ enabled, invite, next, error }: { enabled: boolean; invite?: string; next?: string; error?: string }) {
  const message = error ? GOOGLE_ERRORS[error] : undefined;
  const query = new URLSearchParams({ ...(invite && { invite }), ...(next && { next }) }).toString();
  return (
    <>
      {message && (
        <p className="auth-note" data-error role="alert">
          {message}
        </p>
      )}
      {enabled && (
        <>
          <a href={`/sign-in/google${query && `?${query}`}`} className="auth-button auth-google">
            <GoogleMark />
            Continue with Google
          </a>
          <p className="auth-or">or</p>
        </>
      )}
    </>
  );
}

/** Email and password. */
export function SignInForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signIn, {});
  return (
    <form action={action} className="auth-form">
      {next && <input type="hidden" name="next" value={next} />}
      <EmailField state={state} />
      <label>
        <span>Password</span>
        <input type="password" name="password" autoComplete="current-password" required />
      </label>
      <Problem state={state} />
      <div className="auth-row">
        <button type="submit" className="auth-button auth-primary" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"}
        </button>
        <Link href="/forgot-password" className="auth-link">
          Forgot password?
        </Link>
      </div>
    </form>
  );
}

/** A new account: email and a new password (from an invite, or the admin's first time). */
export function SignUpForm({ invite }: { invite?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signUp, {});
  return (
    <form action={action} className="auth-form">
      {invite && <input type="hidden" name="invite" value={invite} />}
      <EmailField state={state} />
      <NewPasswordField />
      <Problem state={state} />
      <button type="submit" className="auth-button auth-primary" disabled={pending}>
        {pending ? "Creating your account…" : "Create account"}
      </button>
    </form>
  );
}

/** Forgot password: ask for a reset link. */
export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState<ResetRequestState, FormData>(requestReset, {});
  if (state.link) {
    return (
      <div className="auth-result">
        <p>Here’s the link to choose a new password.</p>
        <Link href={state.link} className="auth-button auth-primary">
          Choose a new password →
        </Link>
        <p className="auth-faint">It works once, for 15 minutes. It’s shown here because you’re on the computer that runs this archive; anywhere else it’s emailed.</p>
      </div>
    );
  }
  if (state.sentTo) {
    return (
      <div className="auth-result" role="status">
        <p>
          Check your email. If <b>{state.sentTo}</b> has an account here, a link to choose a new password is on its way.
        </p>
        <p className="auth-faint">The link works once, for 15 minutes. Nothing after a few minutes? Look in spam, or check the address and try again.</p>
      </div>
    );
  }
  return (
    <form action={action} className="auth-form">
      <EmailField state={state} />
      <Problem state={state} />
      <button type="submit" className="auth-button auth-primary" disabled={pending}>
        {pending ? "One moment…" : "Send me a reset link"}
      </button>
    </form>
  );
}

/** The reset link's form: a new password. */
export function NewPasswordForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setNewPassword, {});
  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="token" value={token} />
      <NewPasswordField />
      <Problem state={state} />
      <button type="submit" className="auth-button auth-primary" disabled={pending}>
        {pending ? "Saving…" : "Save and sign in"}
      </button>
    </form>
  );
}

function EmailField({ state }: { state: FormState }) {
  return (
    <label>
      <span>Email</span>
      <input type="email" name="email" autoComplete="email" required autoFocus defaultValue={state.email} key={state.email} />
    </label>
  );
}

function NewPasswordField() {
  return (
    <label>
      <span>Password</span>
      <input type="password" name="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} aria-describedby="password-hint" />
      <small id="password-hint" className="auth-faint">
        At least {MIN_PASSWORD_LENGTH} characters. A few words together work well.
      </small>
    </label>
  );
}

function Problem({ state }: { state: FormState }) {
  return state.error ? (
    <p className="auth-note" data-error role="alert">
      {state.error}
    </p>
  ) : null;
}

/** Google's "G", in its four colours (as Google's sign-in guidelines ask). */
function GoogleMark() {
  return (
    <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.33-1.58-5.04-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.96 10.72A5.4 5.4 0 0 1 3.68 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.83.96 4.05l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3 2.33C4.67 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}
