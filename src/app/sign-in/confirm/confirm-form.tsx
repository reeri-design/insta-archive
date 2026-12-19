"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmSignIn, type ConfirmState } from "../actions.ts";

export function ConfirmForm({ token, email, next }: { token: string; email: string; next?: string }) {
  const [state, action, pending] = useActionState<ConfirmState, FormData>(confirmSignIn, {});
  if (state.error) {
    return (
      <div className="auth-result">
        <p className="auth-note" data-error role="alert">
          {state.error}
        </p>
        <Link href="/sign-in" className="auth-button">
          Get a new link
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="token" value={token} />
      {next && <input type="hidden" name="next" value={next} />}
      <button type="submit" className="auth-button auth-primary" disabled={pending}>
        {pending ? "Signing in…" : `Continue as ${email}`}
      </button>
    </form>
  );
}
