import { redirect } from "next/navigation";
import { accounts, accountsEnabled, requireUser } from "../auth.ts";
import { signOut } from "./actions.ts";
import { InviteButton } from "./invite-button.tsx";

const STATUS_LABELS = { valid: "Not used yet", used: "Used", expired: "Expired", unknown: "" } as const;

/** Who you're signed in as, sign out, and (for the admin) invites. */
export default async function AccountPage() {
  if (!accountsEnabled()) redirect("/");
  const user = await requireUser();
  const invites = user.isAdmin ? await accounts().listInvites(user) : [];
  return (
    <main className="auth auth-account">
      <h1>Account</h1>
      <p className="auth-lede">
        Signed in as <b>{user.email}</b>
        {user.isAdmin && " · admin"}
      </p>
      <form action={signOut}>
        <button type="submit" className="auth-button">
          Sign out
        </button>
      </form>

      {user.isAdmin && (
        <section className="auth-section" aria-labelledby="invites">
          <h2 id="invites">Invites</h2>
          <p className="auth-lede">Insta Archive is invite-only. Each link lets one person create their own, separate archive.</p>
          <InviteButton />
          {invites.length > 0 && (
            <ul className="auth-invites">
              {invites.map((invite) => (
                <li key={invite.codeHash}>
                  <span>Made {formatDate(invite.createdAt)}</span>
                  <span className="auth-faint">
                    {invite.usedByEmail ? `Used by ${invite.usedByEmail}` : STATUS_LABELS[invite.status]}
                    {invite.status === "valid" && ` · until ${formatDate(invite.expiresAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
