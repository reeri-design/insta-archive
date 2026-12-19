/**
 * Copies stored media from one MediaStorage to another under the same keys
 * (the local folder → R2, when moving to the cloud). Safe to run again:
 * anything already at the destination is skipped, and put() refuses to
 * replace different bytes, so originals are never overwritten. One failure
 * doesn't stop the rest; failures are reported for a later run.
 */
import type { MediaStorage } from "./media-storage.ts";

export type CopyMediaResult = {
  copied: number;
  copiedBytes: number;
  alreadyThere: number;
  failed: { key: string; error: string }[];
};

export async function copyMedia(options: {
  keys: readonly string[];
  from: MediaStorage;
  to: MediaStorage;
  /** Copies in flight at once. */
  concurrency?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<CopyMediaResult> {
  const result: CopyMediaResult = { copied: 0, copiedBytes: 0, alreadyThere: 0, failed: [] };
  const keys = [...new Set(options.keys)];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < keys.length) {
      const key = keys[next++]!;
      try {
        if (await options.to.has(key)) {
          result.alreadyThere++;
        } else {
          const stored = await options.to.put(key, await options.from.read(key));
          result.copied++;
          result.copiedBytes += stored.byteLength;
        }
      } catch (error) {
        result.failed.push({ key, error: error instanceof Error ? error.message : String(error) });
      }
      options.onProgress?.(++done, keys.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, options.concurrency ?? 4) }, worker));
  return result;
}
