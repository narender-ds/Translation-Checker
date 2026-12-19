import { imageSize } from "image-size";
import { db, nowIso } from "../db";
import { USER_AGENT, type HostThrottle } from "./http";

export interface ImageInfo { url: string; status: number | null; width: number | null; height: number | null; contentType: string | null; bytes: number | null; error: string | null }

const TTL_MS = 7 * 24 * 3600 * 1000;

export function cachedImage(url: string): ImageInfo | null {
  const r = db().prepare("SELECT * FROM image_cache WHERE url=?").get(url) as (Omit<ImageInfo, "contentType"> & { content_type: string | null; checked_at: string }) | undefined;
  if (!r || Date.now() - Date.parse(r.checked_at) > TTL_MS) return null;
  return { url, status: r.status, width: r.width, height: r.height, contentType: r.content_type, bytes: r.bytes, error: r.error };
}

/** Fetch only the first 64 KB of an image: enough to verify it loads and to read its intrinsic size. */
export async function probeImage(url: string, o: { throttle?: HostThrottle; delayMs?: number; signal?: AbortSignal } = {}): Promise<ImageInfo> {
  const hit = cachedImage(url);
  if (hit) return hit;
  const info: ImageInfo = { url, status: null, width: null, height: null, contentType: null, bytes: null, error: null };
  try {
    await o.throttle?.wait(new URL(url).host, o.delayMs ?? 0);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    o.signal?.addEventListener("abort", () => ctrl.abort(), { once: true });
    try {
      const res = await fetch(url, { headers: { "user-agent": USER_AGENT, range: "bytes=0-65535", accept: "image/*,*/*;q=0.5" }, signal: ctrl.signal, redirect: "follow" });
      info.status = res.status;
      info.contentType = res.headers.get("content-type");
      const cl = res.headers.get("content-range")?.match(/\/(\d+)$/)?.[1] || res.headers.get("content-length");
      info.bytes = cl ? Number(cl) : null;
      if (res.status >= 400) info.error = `HTTP ${res.status}`;
      else if (info.contentType && !/^image\//i.test(info.contentType) && !/octet-stream/i.test(info.contentType)) info.error = `Not an image (${info.contentType})`;
      else if (res.body) {
        const chunks: Buffer[] = [];
        let n = 0;
        const reader = res.body.getReader();
        while (n < 65536) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Buffer.from(value));
          n += value.length;
        }
        ctrl.abort();
        try {
          const d = imageSize(Buffer.concat(chunks));
          info.width = d.width ?? null;
          info.height = d.height ?? null;
        } catch {
          /* dimensions unavailable (e.g. truncated svg) */
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    if (info.status === null) info.error = e instanceof Error ? e.message : String(e);
  }
  db()
    .prepare("INSERT OR REPLACE INTO image_cache(url,status,width,height,content_type,bytes,error,checked_at) VALUES(?,?,?,?,?,?,?,?)")
    .run(url, info.status, info.width, info.height, info.contentType, info.bytes, info.error, nowIso());
  return info;
}
