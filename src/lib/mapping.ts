import { db, jparse } from "./db";
import { normalizeUrl, baseLang, langOfUrl, remainderAfterPrefix, slugOf, withPrefix } from "./url";
import { similarity } from "./analysis/lang";
import type { PageAlternate, Website } from "./types";

/**
 * URL mapping engine: associates the same logical page across languages.
 * Evidence, strongest first:
 *   manual > hreflang (html / sitemap) > reverse hreflang > language-switcher link > URL pattern > content similarity
 * URL patterns are only a low-confidence fallback and never the sole basis for a "confident" mapping.
 */
export interface MapPage {
  id: number;
  url: string;
  finalUrl: string | null;
  canonical: string | null;
  lang: string | null;
  state: string;
  statusCode: number | null;
  alternates: PageAlternate[];
  title: string;
  depth: number;
  images: string[]; // normalised file stems
  blockCount: number;
  elementCount: number;
  imageCount: number;
}

export interface MappingRow {
  refUrl: string | null;
  refPageId: number | null;
  lang: string;
  targetUrl: string | null;
  targetPageId: number | null;
  method: string;
  confidence: number;
  isManual: boolean;
  status: "mapped" | "uncertain" | "missing" | "orphan" | "broken";
  notes: string | null;
}

export interface ManualMapping { ref_url: string; lang: string; target_url: string | null; method?: string }

const stem = (u: string) => {
  try {
    return decodeURIComponent(new URL(u).pathname.split("/").pop() || "")
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, "")
      .replace(/[-_]?\d{2,4}x\d{2,4}$/, "");
  } catch {
    return "";
  }
};

/** The website's configured static page mappings as mapping evidence (relative URLs resolve against the base URL). */
export function staticMappingEvidence(w: Website): ManualMapping[] {
  const out: ManualMapping[] = [];
  for (const s of w.static_mappings ?? []) {
    const ref = normalizeUrl(s.ref, w.base_url);
    if (!ref) continue;
    for (const [lang, u] of Object.entries(s.targets ?? {})) {
      const target = normalizeUrl(u, w.base_url);
      if (target) out.push({ ref_url: ref, lang, target_url: target, method: "configured" });
    }
  }
  return out;
}

export function loadMapPages(websiteId: number, w: Website): MapPage[] {
  const rows = db().prepare("SELECT id,url,final_url,canonical,lang,state,status_code,alternates,title,depth,block_count FROM pages WHERE website_id=?").all(websiteId) as {
    id: number; url: string; final_url: string | null; canonical: string | null; lang: string | null; state: string; status_code: number | null; alternates: string | null; title: string | null; depth: number; block_count: number | null;
  }[];
  const imgs = new Map<number, string[]>();
  const counts = new Map<number, number>();
  for (const r of db().prepare(
    `SELECT b.page_id pid, e.kind kind, e.attrs attrs FROM block_elements e JOIN content_blocks b ON b.id=e.block_id JOIN pages p ON p.id=b.page_id WHERE p.website_id=?`,
  ).iterate(websiteId) as Iterable<{ pid: number; kind: string; attrs: string | null }>) {
    counts.set(r.pid, (counts.get(r.pid) || 0) + 1);
    if (r.kind === "image") {
      const src = jparse<{ src?: string }>(r.attrs, {}).src;
      if (src) {
        const a = imgs.get(r.pid) || [];
        a.push(stem(src));
        imgs.set(r.pid, a);
      }
    }
  }
  void w;
  return rows.map((r) => ({
    id: r.id, url: r.url, finalUrl: r.final_url, canonical: r.canonical, lang: r.lang, state: r.state, statusCode: r.status_code,
    alternates: jparse<PageAlternate[]>(r.alternates, []), title: r.title || "", depth: r.depth,
    images: imgs.get(r.id) || [], blockCount: r.block_count || 0, elementCount: counts.get(r.id) || 0, imageCount: (imgs.get(r.id) || []).length,
  }));
}

interface Edge { ref: MapPage; target: MapPage | null; targetUrl: string; method: string; conf: number; notes?: string }

export function buildMappings(w: Website, pages: MapPage[], manual: ManualMapping[], langs: string[]): MappingRow[] {
  const def = w.default_lang;
  const defPrefix = w.languages.find((l) => l.code === def)?.url_prefix || w.base_url;
  const byUrl = new Map<string, MapPage>();
  for (const p of pages) {
    byUrl.set(p.url, p);
    if (p.finalUrl && !byUrl.has(p.finalUrl)) byUrl.set(p.finalUrl, p);
  }

  // --- alias resolution (canonical / same-language hreflang) ---------------------------------
  const aliasOf = new Map<string, string>();
  for (const p of pages) {
    if (p.canonical && p.canonical !== p.url) {
      const c = byUrl.get(p.canonical);
      if (c && c.id !== p.id && c.lang === p.lang) aliasOf.set(p.url, c.url);
    }
  }
  for (const p of pages) {
    if (aliasOf.has(p.url) || !p.lang) continue;
    for (const a of p.alternates) {
      if (baseLang(a.lang) !== baseLang(p.lang) || a.via === "switcher") continue;
      const o = byUrl.get(a.url);
      if (o && o.id !== p.id && o.lang === p.lang && !aliasOf.has(o.url)) {
        const mutual = o.alternates.some((x) => baseLang(x.lang) === baseLang(o.lang) && byUrl.get(x.url)?.id === p.id && x.url !== o.url);
        if (!mutual) aliasOf.set(p.url, o.url);
      }
    }
  }
  const primary = (p: MapPage): MapPage => {
    let cur = p;
    for (let i = 0; i < 5; i++) {
      const n = aliasOf.get(cur.url);
      const np = n ? byUrl.get(n) : undefined;
      if (!np || np.id === cur.id) break;
      cur = np;
    }
    return cur;
  };
  const resolve = (url: string): MapPage | null => {
    const p = byUrl.get(url);
    return p ? primary(p) : null;
  };

  const live = pages.filter((p) => !aliasOf.has(p.url));
  const refs = live.filter((p) => p.lang === def);
  const rows: MappingRow[] = [];
  const manualBy = new Map<string, ManualMapping>();
  for (const m of manual) manualBy.set(`${m.ref_url}|${m.lang}`, m);

  for (const L of langs.filter((l) => l !== def)) {
    const targets = live.filter((p) => p.lang === L);
    const claimedT = new Set<number>();
    const assigned = new Map<number, Edge>(); // ref.id -> edge
    const edges: Edge[] = [];

    // manual
    const noTranslation = new Set<number>();
    for (const r of refs) {
      const m = manualBy.get(`${r.url}|${L}`);
      if (!m) continue;
      if (!m.target_url) { noTranslation.add(r.id); continue; }
      const t = resolve(m.target_url);
      assigned.set(r.id, { ref: r, target: t, targetUrl: t?.url ?? m.target_url, method: m.method ?? "manual", conf: 1, notes: m.method === "configured" ? "Configured static page mapping" : "Manually mapped" });
      if (t) claimedT.add(t.id);
    }

    // hreflang (html + sitemap) from the reference page
    for (const r of refs) {
      if (assigned.has(r.id) || noTranslation.has(r.id)) continue;
      const cands = r.alternates.filter((a) => a.via !== "switcher" && baseLang(a.lang) === L);
      cands.sort((a, b) => Number(b.lang === L) - Number(a.lang === L));
      for (const a of cands) {
        const t = resolve(a.url);
        edges.push({ ref: r, target: t, targetUrl: t?.url ?? a.url, method: a.via === "sitemap" ? "sitemap-hreflang" : "hreflang", conf: a.via === "sitemap" ? 0.97 : 0.98, notes: t ? undefined : "Target page was not crawled" });
        break;
      }
    }
    // reverse hreflang: the translated page points back to the reference page
    const refByPrimaryUrl = new Map(refs.map((r) => [r.url, r]));
    for (const t of targets) {
      for (const a of [...t.alternates, ...(byUrl.get(t.url)?.alternates ?? [])]) {
        if (a.via === "switcher" || baseLang(a.lang) !== def) continue;
        const r = resolve(a.url);
        const rr = r ? refByPrimaryUrl.get(r.url) : undefined;
        if (rr && !assigned.has(rr.id) && !noTranslation.has(rr.id)) edges.push({ ref: rr, target: t, targetUrl: t.url, method: "hreflang-reverse", conf: 0.95 });
      }
    }
    // language switcher links
    for (const r of refs) {
      for (const a of r.alternates) {
        if (a.via !== "switcher") continue;
        const t = resolve(a.url);
        if (t && (baseLang(a.lang) === L || (!a.lang && t.lang === L))) edges.push({ ref: r, target: t, targetUrl: t.url, method: "language-switcher", conf: 0.9 });
      }
    }
    for (const t of targets) {
      for (const a of t.alternates) {
        if (a.via !== "switcher") continue;
        const r = resolve(a.url);
        const rr = r ? refByPrimaryUrl.get(r.url) : undefined;
        if (rr && (baseLang(a.lang) === def || (!a.lang && rr.lang === def))) edges.push({ ref: rr, target: t, targetUrl: t.url, method: "language-switcher", conf: 0.88 });
      }
    }

    edges.sort((a, b) => b.conf - a.conf);
    for (const e of edges) {
      if (assigned.has(e.ref.id) || noTranslation.has(e.ref.id)) continue;
      if (e.target && claimedT.has(e.target.id)) continue;
      assigned.set(e.ref.id, e);
      if (e.target) claimedT.add(e.target.id);
    }

    // URL pattern fallback (validated: the guessed URL must exist)
    const lPrefix = w.languages.find((l) => l.code === L)?.url_prefix;
    if (lPrefix) {
      for (const r of refs) {
        if (assigned.has(r.id) || noTranslation.has(r.id)) continue;
        const rem = remainderAfterPrefix(r.url, defPrefix);
        if (rem === null) continue;
        const guess = withPrefix(lPrefix, rem);
        const t = guess ? resolve(guess) : null;
        if (t && t.lang === L && !claimedT.has(t.id)) {
          assigned.set(r.id, { ref: r, target: t, targetUrl: t.url, method: "url-pattern", conf: 0.6, notes: "Matched by URL structure only – verify" });
          claimedT.add(t.id);
        }
      }
    }

    // content-similarity fallback for what is left
    const restR = refs.filter((r) => !assigned.has(r.id) && !noTranslation.has(r.id) && r.state === "crawled");
    const restT = targets.filter((t) => !claimedT.has(t.id) && t.state === "crawled");
    if (restR.length && restT.length && restR.length * restT.length <= 250000) {
      const mappedParent = new Map<string, string>(); // ref parent url -> target parent url
      for (const e of assigned.values()) if (e.target) mappedParent.set(e.ref.url, e.target.url);
      const parentOf = (u: string) => {
        try {
          const x = new URL(u);
          const segs = x.pathname.split("/").filter(Boolean);
          segs.pop();
          return x.origin + (segs.length ? "/" + segs.join("/") : "");
        } catch {
          return "";
        }
      };
      const scored: Edge[] = [];
      for (const r of restR) {
        const rSegs = (() => { const rem = remainderAfterPrefix(r.url, defPrefix); return rem ? rem.split("/").length : 0; })();
        for (const t of restT) {
          const tRem = lPrefix ? remainderAfterPrefix(t.url, lPrefix) : null;
          const tSegs = tRem ? tRem.split("/").length : 0;
          const depthEq = rSegs === tSegs ? 1 : Math.abs(rSegs - tSegs) === 1 ? 0.3 : 0;
          const ri = new Set(r.images), ti = new Set(t.images);
          let inter = 0;
          for (const s of ri) if (s && ti.has(s)) inter++;
          const imgJ = ri.size + ti.size - inter > 0 ? inter / (ri.size + ti.size - inter) : 0;
          const ratio = (a: number, b: number) => (Math.max(a, b) ? Math.min(a, b) / Math.max(a, b) : 1);
          const structure = (ratio(r.blockCount, t.blockCount) + ratio(r.elementCount, t.elementCount) + ratio(r.imageCount, t.imageCount)) / 3;
          if (depthEq === 0 && imgJ === 0 && structure < 0.8) continue;
          const slugSim = similarity(slugOf(r.url), slugOf(t.url));
          const titleSim = similarity(r.title, t.title);
          const pm = mappedParent.get(parentOf(r.url));
          const parentOk = pm && pm === parentOf(t.url) ? 1 : 0;
          const score = 0.3 * imgJ + 0.12 * slugSim + 0.13 * depthEq + 0.2 * structure + 0.08 * titleSim + 0.17 * parentOk;
          if (score >= 0.5) scored.push({ ref: r, target: t, targetUrl: t.url, method: "content-similarity", conf: Math.min(0.85, score * 0.95), notes: `Content/structure similarity ${(score * 100).toFixed(0)}% – verify` });
        }
      }
      scored.sort((a, b) => b.conf - a.conf);
      for (const e of scored) {
        if (assigned.has(e.ref.id) || !e.target || claimedT.has(e.target.id)) continue;
        assigned.set(e.ref.id, e);
        claimedT.add(e.target.id);
      }
    }

    for (const r of refs) {
      const e = assigned.get(r.id);
      if (e) {
        rows.push({
          refUrl: r.url, refPageId: r.id, lang: L, targetUrl: e.targetUrl, targetPageId: e.target?.id ?? null, method: e.method,
          confidence: e.conf, isManual: e.method === "manual" || e.method === "configured", status: e.conf >= 0.8 ? "mapped" : "uncertain", notes: e.notes ?? null,
        });
      } else {
        rows.push({
          refUrl: r.url, refPageId: r.id, lang: L, targetUrl: null, targetPageId: null, method: noTranslation.has(r.id) ? "manual" : "none",
          confidence: 0, isManual: noTranslation.has(r.id), status: "missing",
          notes: noTranslation.has(r.id) ? "Manually marked as having no translation" : "No hreflang, switcher, URL or content match found",
        });
      }
    }
    for (const t of targets) {
      if (claimedT.has(t.id)) continue;
      // a translated-language URL that does not load is a broken link, not a page that "exists only in one language"
      if (t.state === "failed" || (t.statusCode !== null && t.statusCode >= 400)) {
        rows.push({ refUrl: null, refPageId: null, lang: L, targetUrl: t.url, targetPageId: t.id, method: "none", confidence: 0, isManual: false, status: "broken", notes: `Broken link: returns HTTP ${t.statusCode ?? "error"}` });
        continue;
      }
      rows.push({ refUrl: null, refPageId: null, lang: L, targetUrl: t.url, targetPageId: t.id, method: "none", confidence: 0, isManual: false, status: "orphan", notes: `Exists only in ${L.toUpperCase()}; no ${def.toUpperCase()} counterpart found` });
    }
  }
  void langOfUrl;
  return rows;
}
