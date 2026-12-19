"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestSignIn, type SignInFormState } from "./actions.ts";

/** Email in, sign-in link out. With an invite, the same form creates the account. */
/** Why a Google sign-in came back without signing in (see sign-in/google/callback). */
export const GOOGLE_ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in didn’t work. Try again, or use your email.",
  google_unverified: "Google hasn’t verified that account’s email address, so it can’t be used to sign in.",
  no_access: "There’s no account for that Google email yet. Insta Archive is invite-only: ask for an invite link.",
};

export function SignInForm({ invite, next, google, error }: { invite?: string; next?: string; google?: boolean; error?: string }) {
  const [state, action, pending] = useActionState<SignInFormState, FormData>(requestSignIn, {});
  if (state.link) {
    return (
      <div className="auth-result">
        <p>{state.message}</p>
        <Link href={state.link} className="auth-button auth-primary">
          Continue →
        </Link>
        <p className="auth-faint">This link works once, for 15 minutes. It’s shown here because you’re on the computer that runs this archive; anywhere else it’s emailed.</p>
      </div>
    );
  }
  if (state.sentTo) {
    return (
      <div className="auth-result" role="status">
        <p>
          Check your email. If <b>{state.sentTo}</b> can sign in here, a link is on its way to it.
        </p>
        <p className="auth-faint">
          The link works once, for 15 minutes. Nothing after a few minutes? Look in spam, or check the address and try again.
        </p>
        <button type="button" className="auth-button" onClick={() => window.location.reload()}>
          Use another email
        </button>
      </div>
    );
  }
  const googleQuery = new URLSearchParams({ ...(invite && { invite }), ...(next && { next }) }).toString();
  const googleHref = `/sign-in/google${googleQuery && `?${googleQuery}`}`;
  const googleError = error && !state.error ? GOOGLE_ERRORS[error] : undefined;
  return (
    <>
    {googleError && (
      <p className="auth-note" data-error role="alert">
        {googleError}
      </p>
    )}
    {google && (
      <>
        <a href={googleHref} className="auth-button auth-google">
          <GoogleMark />
          Continue with Google
        </a>
        <p className="auth-or">or</p>
      </>
    )}
    <form action={action} className="auth-form">
      {invite && <input type="hidden" name="invite" value={invite} />}
      {next && <input type="hidden" name="next" value={next} />}
      <label>
        <span>Email</span>
        <input type="email" name="email" autoComplete="email" required autoFocus defaultValue={state.email} key={state.email} />
      </label>
      {state.error && (
        <p className="auth-note" data-error role="alert">
          {state.error}
        </p>
      )}
      <button type="submit" className="auth-button auth-primary" disabled={pending}>
        {pending ? "One moment…" : invite ? (google ? "Create my account with email" : "Create my account") : google ? "Sign in with email" : "Sign in"}
      </button>
    </form>
    </>
  );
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
