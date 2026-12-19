import { redirect } from "next/navigation";
import { accountsEnabled, currentUser, googleSignInEnabled } from "../auth.ts";
import { safeNext } from "./next-path.ts";
import { GoogleOption, SignInForm } from "./sign-in-form.tsx";

/** Sign in with Google, or an email and password. New people arrive through an invite link instead (invite/[code]). */
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const params = await searchParams;
  const next = safeNext(first(params.next));
  const error = first(params.error);
  if (!accountsEnabled() || (await currentUser())) redirect(next);
  return (
    <main className="auth">
      <h1>Sign in</h1>
      <GoogleOption enabled={googleSignInEnabled()} {...(next !== "/" && { next })} {...(error && { error })} />
      <SignInForm {...(next !== "/" && { next })} />
      <p className="auth-faint auth-footer">New here? Insta Archive is invite-only: open the invite link you were sent.</p>
    </main>
  );
}

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}
