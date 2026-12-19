import { XMLParser } from "fast-xml-parser";
import zlib from "node:zlib";
import { fetchBuffer, type HostThrottle } from "./http";
import { baseLang, normalizeUrl } from "../url";

export interface SitemapEntry {
  loc: string;
  lastmod?: string;
  alternates: { lang: string; url: string }[];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  isArray: (name) => ["url", "sitemap", "xhtml:link", "link"].includes(name),
  parseTagValue: false,
  trimValues: true,
});

function asArray<T>(v: T | T[] | undefined): T[] {
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
}

export interface SitemapResult {
  entries: SitemapEntry[];
  fetched: { url: string; kind: "urlset" | "index" | "error"; count: number; error?: string }[];
}

export async function loadSitemaps(
  seeds: string[],
  opts: { throttle?: HostThrottle; delayMs?: number; signal?: AbortSignal; maxSitemaps?: number; log?: (m: string) => void },
): Promise<SitemapResult> {
  const seen = new Set<string>();
  const queue = [...new Set(seeds)].map((u) => ({ url: u, depth: 0 }));
  const res: SitemapResult = { entries: [], fetched: [] };
  const byLoc = new Map<string, SitemapEntry>();
  const max = opts.maxSitemaps ?? 100;

  while (queue.length && res.fetched.length < max) {
    if (opts.signal?.aborted) break;
    const { url, depth } = queue.shift()!;
    const key = normalizeUrl(url) || url;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const r = await fetchBuffer(url, { throttle: opts.throttle, delayMs: opts.delayMs, signal: opts.signal, retries: 1, timeoutMs: 30000, maxBytes: 60 * 1024 * 1024 });
      if (r.status >= 400) {
        res.fetched.push({ url, kind: "error", count: 0, error: `HTTP ${r.status}` });
        continue;
      }
      let buf = r.body;
      if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
      const xml = buf.toString("utf8");
      if (!/<(urlset|sitemapindex)[\s>]/i.test(xml)) {
        res.fetched.push({ url, kind: "error", count: 0, error: "Not a sitemap (no <urlset>/<sitemapindex>)" });
        continue;
      }
      const doc = parser.parse(xml);
      if (doc.sitemapindex) {
        const subs = asArray<{ loc?: string }>(doc.sitemapindex.sitemap).map((s) => s.loc).filter(Boolean) as string[];
        res.fetched.push({ url, kind: "index", count: subs.length });
        if (depth < 4) for (const s of subs) queue.push({ url: s, depth: depth + 1 });
      } else {
        const urls = asArray<Record<string, unknown>>(doc.urlset?.url);
        let n = 0;
        for (const u of urls) {
          const loc = normalizeUrl(String(u.loc || ""));
          if (!loc) continue;
          const alts: { lang: string; url: string }[] = [];
          for (const l of asArray<Record<string, string>>(u["xhtml:link"] as never)) {
            if (String(l["@_rel"] || "").toLowerCase() !== "alternate" || !l["@_hreflang"] || !l["@_href"]) continue;
            const hu = normalizeUrl(l["@_href"], loc);
            if (hu) alts.push({ lang: String(l["@_hreflang"]).toLowerCase(), url: hu });
          }
          const ex = byLoc.get(loc);
          if (ex) {
            for (const a of alts) if (!ex.alternates.some((x) => x.url === a.url && x.lang === a.lang)) ex.alternates.push(a);
          } else {
            const e: SitemapEntry = { loc, lastmod: u.lastmod ? String(u.lastmod) : undefined, alternates: alts };
            byLoc.set(loc, e);
            res.entries.push(e);
          }
          n++;
        }
        res.fetched.push({ url, kind: "urlset", count: n });
      }
    } catch (e) {
      res.fetched.push({ url, kind: "error", count: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return res;
}

export { baseLang };
