import Link from "next/link";
import { accounts } from "../../auth.ts";
import { safeNext } from "../next-path.ts";
import { ConfirmForm } from "./confirm-form.tsx";

/**
 * Where a sign-in link lands. Signing in takes a click here, not just opening
 * the link: email apps and chat previews open links on their own, and that
 * must not use one up.
 */
export default async function ConfirmSignInPage({ searchParams }: PageProps<"/sign-in/confirm">) {
  const params = await searchParams;
  const token = first(params.token) ?? "";
  const next = safeNext(first(params.next));
  const link = token ? await accounts().describeSignInLink(token) : undefined;
  return (
    <main className="auth">
      <h1>Sign in</h1>
      {link?.usable ? (
        <>
          <p className="auth-lede">One click and you’re in.</p>
          <ConfirmForm token={token} email={link.email} {...(next !== "/" && { next })} />
        </>
      ) : (
        <div className="auth-result">
          <p className="auth-note" data-error role="alert">
            {link ? "This sign-in link has expired or has already been used." : "This sign-in link isn’t valid."}
          </p>
          <Link href="/sign-in" className="auth-button">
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
