import Link from "next/link";
import { accounts } from "../auth.ts";
import { NewPasswordForm } from "../sign-in/sign-in-form.tsx";

/**
 * Where a reset link lands. Opening it only shows a form: the password is set
 * when the form is sent, so email apps that open links to preview them can't
 * use the link up.
 */
export default async function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  const token = first((await searchParams).token) ?? "";
  const link = token ? await accounts().describeSignInLink(token) : undefined;
  return (
    <main className="auth">
      <h1>Choose a new password</h1>
      {link?.usable ? (
        <>
          <p className="auth-lede">
            For <b>{link.email}</b>. You’ll be signed in, and signed out everywhere else.
          </p>
          <NewPasswordForm token={token} />
        </>
      ) : (
        <div className="auth-result">
          <p className="auth-note" data-error role="alert">
            {link ? "This link has expired or has already been used." : "This link isn’t valid."}
          </p>
          <Link href="/forgot-password" className="auth-button">
            Get a new link
          </Link>
        </div>
      )}
    </main>
  );
}

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
