/**
 * Whether a sign-in link may be shown on the page instead of emailed.
 *
 * Showing the link hands a sign-in to whoever typed the email, so it is only
 * safe when the person at the keyboard is the one who runs the server. All of
 * these must hold:
 *
 * - SIGN_IN_LINK_DELIVERY=show is set;
 * - not on Vercel (VERCEL is set there), whatever the settings say;
 * - the request names this computer (localhost, 127.0.0.1 or [::1]) as its host;
 * - nothing outside this computer is in the forwarding headers: Next.js
 *   fills X-Forwarded-Host with the host and X-Forwarded-For with the address
 *   the request came from, and proxies, hosting platforms and tunnels add
 *   the real visitor's address, so every address there must be this machine's.
 *
 * The servers also listen on 127.0.0.1 only (package.json), so other devices
 * can't reach them in the first place.
 */
type Env = Readonly<Record<string, string | undefined>>;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const LOOPBACK = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/i;

export function allowsOnPageSignInLinks(env: Env, headers: { get(name: string): string | null }): boolean {
  if (env.SIGN_IN_LINK_DELIVERY?.trim() !== "show") return false;
  if (env.VERCEL) return false;
  if (!LOCAL_HOST.test(headers.get("host") ?? "")) return false;
  const forwardedHost = headers.get("x-forwarded-host");
  if (forwardedHost && !forwardedHost.split(",").every((h) => LOCAL_HOST.test(h.trim()))) return false;
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor && !forwardedFor.split(",").every((a) => LOOPBACK.test(a.trim()))) return false;
  return true;
}
