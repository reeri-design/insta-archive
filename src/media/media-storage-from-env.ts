/**
 * The selected archive's media storage, for the app and every CLI:
 *
 *   MEDIA_STORAGE=r2 → Cloudflare R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
 *                      R2_SECRET_ACCESS_KEY, R2_BUCKET; optional R2_ENDPOINT, R2_PREFIX)
 *   otherwise        → the local folder (MEDIA_STORAGE_DIR, see local-media-storage.ts)
 *
 * The demo archive is a local preview and always uses its local folder.
 */
import { dataSourceFromEnv } from "../config/data-source.ts";
import { LocalMediaStorage, mediaStorageDirFromEnv } from "./local-media-storage.ts";
import type { MediaStorage } from "./media-storage.ts";
import { R2MediaStorage } from "./r2-media-storage.ts";

type Env = Readonly<Record<string, string | undefined>>;

export function mediaStorageFromEnv(env: Env = process.env): MediaStorage {
  if (env.MEDIA_STORAGE?.trim() === "r2" && dataSourceFromEnv(env) !== "demo") return r2StorageFromEnv(env);
  return new LocalMediaStorage(mediaStorageDirFromEnv(env));
}

export function r2StorageFromEnv(env: Env = process.env): R2MediaStorage {
  const value = (name: string) => {
    const v = env[name]?.trim();
    if (!v) throw new Error(`${name} is not set (MEDIA_STORAGE=r2 needs it; see .env.example)`);
    return v;
  };
  const endpoint = env.R2_ENDPOINT?.trim() || `https://${value("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`;
  const prefix = env.R2_PREFIX?.trim();
  return new R2MediaStorage({
    endpoint,
    bucket: value("R2_BUCKET"),
    credentials: { accessKeyId: value("R2_ACCESS_KEY_ID"), secretAccessKey: value("R2_SECRET_ACCESS_KEY") },
    ...(prefix && { prefix: prefix.endsWith("/") ? prefix : `${prefix}/` }),
  });
}
