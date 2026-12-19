/**
 * Where to go after signing in: a path on this site only ("/search?q=x"),
 * never another site ("//evil.test", "https://…"). Anything else is "/".
 */
export function safeNext(next: string | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
