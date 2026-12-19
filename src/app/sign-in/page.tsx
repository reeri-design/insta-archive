import { redirect } from "next/navigation";
import { accountsEnabled, currentUser, googleSignInEnabled } from "../auth.ts";
import { safeNext } from "./next-path.ts";
import { SignInForm } from "./sign-in-form.tsx";

/** Sign in with an email link. New people arrive through an invite link instead (invite/[code]). */
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const next = safeNext(first(params.next));
  const error = first(params.error);
  if (!accountsEnabled() || (await currentUser())) redirect(next);
  return (
    <main className="auth">
      <h1>Sign in</h1>
      <p className="auth-lede">
        {googleSignInEnabled() ? "Continue with Google, or enter" : "Enter"} your email and we’ll give you a link to sign in. No password needed.
      </p>
      <SignInForm google={googleSignInEnabled()} {...(next !== "/" && { next })} {...(error && { error })} />
    </main>
  );
}

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
