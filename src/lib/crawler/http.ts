export const USER_AGENT = "TranslationAuditBot/0.1 (multilingual content audit; respects robots.txt)";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Serialises request start times per host so concurrent workers still honour the crawl delay. */
export class HostThrottle {
  private next = new Map<string, number>();
  async wait(host: string, delayMs: number) {
    if (delayMs <= 0) return;
    const now = Date.now();
    const at = Math.max(now, this.next.get(host) ?? 0);
    this.next.set(host, at + delayMs);
    if (at > now) await sleep(at - now);
  }
}

export interface FetchOptions {
  timeoutMs?: number;
  retries?: number;
  headers?: Record<string, string>;
  throttle?: HostThrottle;
  delayMs?: number;
  signal?: AbortSignal;
  maxBytes?: number;
}

export interface FetchResult {
  status: number;
  finalUrl: string;
  headers: Headers;
  body: Buffer;
  notModified: boolean;
  attempts: number;
}

export class FetchError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export async function fetchBuffer(url: string, o: FetchOptions = {}): Promise<FetchResult> {
  const { timeoutMs = 20000, retries = 2, throttle, delayMs = 0, signal, maxBytes = 12 * 1024 * 1024 } = o;
  const host = new URL(url).host;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= retries + 1; attempt++) {
    if (signal?.aborted) throw new FetchError("Cancelled");
    try {
      await throttle?.wait(host, delayMs);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(new Error("timeout")), timeoutMs);
      const onAbort = () => ctrl.abort(new Error("cancelled"));
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
        const res = await fetch(url, {
          redirect: "follow",
          signal: ctrl.signal,
          headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", "accept-language": "en", ...o.headers },
        });
        const len = Number(res.headers.get("content-length") || 0);
        if (len > maxBytes) throw new FetchError(`Response too large (${len} bytes)`, res.status);
        if ((res.status === 429 || res.status >= 500) && attempt <= retries) {
          const ra = Number(res.headers.get("retry-after"));
          await res.arrayBuffer().catch(() => undefined);
          await sleep(Math.min(10000, ra > 0 ? ra * 1000 : 800 * 2 ** (attempt - 1)));
          continue;
        }
        const body = res.status === 304 ? Buffer.alloc(0) : Buffer.from(await res.arrayBuffer());
        if (body.length > maxBytes) throw new FetchError("Response too large", res.status);
        return { status: res.status, finalUrl: res.url || url, headers: res.headers, body, notModified: res.status === 304, attempts: attempt };
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    } catch (e) {
      lastErr = e;
      if (signal?.aborted) throw new FetchError("Cancelled");
      if (e instanceof FetchError && /too large/.test(e.message)) throw e;
      if (attempt <= retries) await sleep(600 * 2 ** (attempt - 1));
    }
  }
  const msg = lastErr instanceof Error ? (lastErr.cause instanceof Error ? `${lastErr.message}: ${lastErr.cause.message}` : lastErr.message) : String(lastErr);
  throw new FetchError(`Request failed after ${retries + 1} attempts: ${msg}`);
}

export async function fetchText(url: string, o: FetchOptions = {}) {
  const r = await fetchBuffer(url, o);
  const ct = r.headers.get("content-type") || "";
  const m = /charset=([\w-]+)/i.exec(ct);
  let text: string;
  try {
    text = new TextDecoder(m ? m[1] : "utf-8").decode(r.body);
  } catch {
    text = r.body.toString("utf8");
  }
  return { ...r, text, contentType: ct };
}
