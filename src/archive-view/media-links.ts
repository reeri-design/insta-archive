/**
 * Media links as the browser gets them. Cards and item details carry, next
 * to each media `url` (the app's own /items/…/media/… route), the stored
 * file's `storageKey`. Before they reach the browser:
 *
 * - with cloud storage (a `sign` function), `url` becomes a signed link
 *   straight to the file, so pictures and videos load from storage without
 *   one request per file through the app;
 * - otherwise `url` stays the app's route (local files);
 *
 * and `storageKey` is removed either way. Pure: walks plain objects and arrays.
 */
export function resolveMediaLinks<T>(value: T, sign: ((storageKey: string) => string) | undefined): T {
  if (Array.isArray(value)) return value.map((entry: unknown) => resolveMediaLinks(entry, sign)) as T;
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const { storageKey, ...rest } = value as Record<string, unknown>;
  const resolved: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(rest)) resolved[key] = resolveMediaLinks(entry, sign);
  if (typeof storageKey === "string" && typeof resolved.url === "string" && sign) resolved.url = sign(storageKey);
  return resolved as T;
}
