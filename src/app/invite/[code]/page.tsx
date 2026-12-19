import Link from "next/link";
import { redirect } from "next/navigation";
import { accounts, accountsEnabled, currentUser, googleSignInEnabled } from "../../auth.ts";
import { SignInForm } from "../../sign-in/sign-in-form.tsx";

const NOT_USABLE = {
  used: "This invite has already been used.",
  expired: "This invite has expired. Ask for a new one.",
  unknown: "This invite link isn’t valid. Check that you copied all of it.",
} as const;

/** An invite link: a new person enters their email to create their account. */
export default async function InvitePage({ params, searchParams }: PageProps<"/invite/[code]">) {
  if (!accountsEnabled() || (await currentUser())) redirect("/");
  const { code } = await params;
  const status = await accounts().inviteStatus(code);
  const error = (await searchParams).error;
  return (
    <main className="auth">
      <h1>You’re invited</h1>
      {status === "valid" ? (
        <>
          <p className="auth-lede">
            Insta Archive turns what you save on Instagram into an archive you can search, with your reasons kept beside each post.{" "}
            {googleSignInEnabled() ? "Continue with Google or enter your email" : "Enter your email"} to create your account.
          </p>
          <SignInForm invite={code} google={googleSignInEnabled()} {...(typeof error === "string" && { error })} />
        </>
      ) : (
        <div className="auth-result">
          <p className="auth-note" data-error role="alert">
            {NOT_USABLE[status]}
          </p>
          <Link href="/sign-in" className="auth-button">
            I already have an account
          </Link>
        </div>
      )}
    </main>
  );
}
