"use client";

import { useActionState, useState } from "react";
import { createInvite, type InviteState } from "./actions.ts";

/** Makes an invite link and shows it once, with a copy button. */
export function InviteButton() {
  const [state, action, pending] = useActionState<InviteState>(createInvite, {});
  const [copied, setCopied] = useState<string>();
  return (
    <div className="auth-invite">
      <form action={action}>
        <button type="submit" className="auth-button auth-primary" disabled={pending}>
          {pending ? "Making a link…" : "New invite link"}
        </button>
      </form>
      {state.error && (
        <p className="auth-note" data-error role="alert">
          {state.error}
        </p>
      )}
      {state.link && (
        <div className="auth-invite-link">
          <input readOnly value={state.link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
          <button
            type="button"
            className="auth-button"
            onClick={() => void navigator.clipboard.writeText(state.link!).then(() => setCopied(state.link))}
          >
            {copied === state.link ? "Copied" : "Copy"}
          </button>
          <p className="auth-faint">Works once, for one person, for 14 days. It’s only shown now, so copy it before you leave.</p>
        </div>
      )}
    </div>
  );
}
