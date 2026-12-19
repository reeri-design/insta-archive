import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { accountsEnabled } from "../auth.ts";
import { ForgotPasswordForm } from "../sign-in/sign-in-form.tsx";

/** Forgot password: ask for a one-time link to choose a new one. Also how the admin sets their first password. */
export default async function ForgotPasswordPage() {
  await connection(); // decided per request: the demo archive has no accounts
  if (!accountsEnabled()) redirect("/");
  return (
    <main className="auth">
      <h1>Forgot your password?</h1>
      <p className="auth-lede">Enter your email and we’ll send you a link to choose a new one.</p>
      <ForgotPasswordForm />
      <p className="auth-faint auth-footer">
        <Link href="/sign-in">Back to sign in</Link>
      </p>
    </main>
  );
}
