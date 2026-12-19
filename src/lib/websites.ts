import { db, jparse, nowIso, getSetting, setSetting } from "./db";
import { resolvePrefix, normalizeUrl } from "./url";
import type { Website, WebsiteLanguage, RenderMode, StaticMapping } from "./types";

export const DEFAULT_BLOCK_ID_ATTRS = ["bundle-id", "data-bundle", "data-component", "data-block", "data-module", "data-widget", "data-section"];

interface WebsiteRow {
  id: number; name: string; base_url: string; sitemap_url: string | null; default_lang: string;
  crawl_depth: number; max_pages: number; concurrency: number; delay_ms: number; render_mode: RenderMode;
  include_patterns: string; exclude_patterns: string; brand_terms: string; block_id_attrs: string; static_mappings: string;
  check_images: number; created_at: string; updated_at: string;
}

function hydrate(r: WebsiteRow): Website {
  const languages = (db().prepare("SELECT * FROM website_languages WHERE website_id=? ORDER BY is_default DESC, code").all(r.id) as
    (Omit<WebsiteLanguage, "is_default"> & { is_default: number })[]).map((l) => ({ ...l, is_default: !!l.is_default }));
  return {
    ...r,
    check_images: !!r.check_images,
    include_patterns: jparse(r.include_patterns, []),
    exclude_patterns: jparse(r.exclude_patterns, []),
    brand_terms: jparse(r.brand_terms, []),
    block_id_attrs: jparse(r.block_id_attrs, DEFAULT_BLOCK_ID_ATTRS),
    static_mappings: jparse(r.static_mappings, []),
    languages,
  };
}

export function listWebsites(): Website[] {
  seedDemo();
  return (db().prepare("SELECT * FROM websites ORDER BY name").all() as WebsiteRow[]).map(hydrate);
}

export function getWebsite(id: number): Website | null {
  const r = db().prepare("SELECT * FROM websites WHERE id=?").get(id) as WebsiteRow | undefined;
  return r ? hydrate(r) : null;
}

export interface WebsiteInput {
  name: string; base_url: string; sitemap_url?: string | null; default_lang: string;
  crawl_depth?: number; max_pages?: number; concurrency?: number; delay_ms?: number; render_mode?: RenderMode;
  include_patterns?: string[]; exclude_patterns?: string[]; brand_terms?: string[]; block_id_attrs?: string[]; static_mappings?: StaticMapping[];
  check_images?: boolean;
  languages: { code: string; name: string; url_prefix: string }[];
}

export function validateWebsite(i: WebsiteInput): string | null {
  if (!i.name?.trim()) return "Website name is required";
  const base = normalizeUrl(i.base_url || "");
  if (!base) return "Base URL must be a valid http(s) URL";
  if (i.sitemap_url && !normalizeUrl(i.sitemap_url)) return "Sitemap URL is not a valid URL";
  if (!i.languages?.length) return "At least one language is required";
  const codes = new Set<string>();
  for (const l of i.languages) {
    if (!/^[a-z]{2,3}(-[a-zA-Z0-9]+)?$/.test(l.code || "")) return `Invalid language code "${l.code}"`;
    if (codes.has(l.code)) return `Duplicate language code "${l.code}"`;
    codes.add(l.code);
  }
  if (!codes.has(i.default_lang)) return "Default language must be one of the supported languages";
  const range = (v: number | undefined, lo: number, hi: number) => v === undefined || (Number.isFinite(v) && v >= lo && v <= hi);
  if (!range(i.crawl_depth, 0, 10)) return "Crawl depth must be between 0 and 10";
  if (!range(i.max_pages, 1, 20000)) return "Max pages must be between 1 and 20000";
  if (!range(i.concurrency, 1, 16)) return "Concurrency must be between 1 and 16";
  if (!range(i.delay_ms, 0, 30000)) return "Delay must be between 0 and 30000 ms";
  for (const m of i.static_mappings ?? []) {
    if (!m.ref?.trim()) return "Static page mapping: the reference URL is empty";
    for (const [c, u] of Object.entries(m.targets ?? {})) {
      if (!codes.has(c) || c === i.default_lang) return `Static page mapping ${m.ref}: "${c}" is not a translated language of this website`;
      if (!u?.trim()) return `Static page mapping ${m.ref}: the ${c} URL is empty`;
    }
  }
  for (const p of [...(i.include_patterns ?? []), ...(i.exclude_patterns ?? [])]) {
    if (p.startsWith("regex:")) {
      try { new RegExp(p.slice(6)); } catch { return `Invalid regular expression: ${p}`; }
    }
  }
  return null;
}

function writeLanguages(id: number, i: WebsiteInput, base: string) {
  const d = db();
  d.prepare("DELETE FROM website_languages WHERE website_id=?").run(id);
  const ins = d.prepare("INSERT INTO website_languages(website_id,code,name,url_prefix,is_default) VALUES(?,?,?,?,?)");
  for (const l of i.languages) ins.run(id, l.code, l.name || l.code, resolvePrefix(l.url_prefix || "/", base), l.code === i.default_lang ? 1 : 0);
}

export function createWebsite(i: WebsiteInput): Website {
  const err = validateWebsite(i);
  if (err) throw new Error(err);
  const base = normalizeUrl(i.base_url)!;
  const t = nowIso();
  const tx = db().transaction(() => {
    const r = db().prepare(
      `INSERT INTO websites(name,base_url,sitemap_url,default_lang,crawl_depth,max_pages,concurrency,delay_ms,render_mode,
        include_patterns,exclude_patterns,brand_terms,block_id_attrs,static_mappings,check_images,created_at,updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      i.name.trim(), base, i.sitemap_url ? normalizeUrl(i.sitemap_url) : null, i.default_lang,
      i.crawl_depth ?? 2, i.max_pages ?? 100, i.concurrency ?? 4, i.delay_ms ?? 250, i.render_mode ?? "auto",
      JSON.stringify(i.include_patterns ?? []), JSON.stringify(i.exclude_patterns ?? []),
      JSON.stringify(i.brand_terms ?? []), JSON.stringify(i.block_id_attrs?.length ? i.block_id_attrs : DEFAULT_BLOCK_ID_ATTRS),
      JSON.stringify(i.static_mappings ?? []), i.check_images === false ? 0 : 1, t, t);
    const id = Number(r.lastInsertRowid);
    writeLanguages(id, i, base + "/");
    return id;
  });
  return getWebsite(tx())!;
}

export function updateWebsite(id: number, i: WebsiteInput): Website {
  const err = validateWebsite(i);
  if (err) throw new Error(err);
  if (!getWebsite(id)) throw new Error("Website not found");
  const base = normalizeUrl(i.base_url)!;
  db().transaction(() => {
    db().prepare(
      `UPDATE websites SET name=?,base_url=?,sitemap_url=?,default_lang=?,crawl_depth=?,max_pages=?,concurrency=?,delay_ms=?,
        render_mode=?,include_patterns=?,exclude_patterns=?,brand_terms=?,block_id_attrs=?,static_mappings=?,check_images=?,updated_at=? WHERE id=?`).run(
      i.name.trim(), base, i.sitemap_url ? normalizeUrl(i.sitemap_url) : null, i.default_lang,
      i.crawl_depth ?? 2, i.max_pages ?? 100, i.concurrency ?? 4, i.delay_ms ?? 250, i.render_mode ?? "auto",
      JSON.stringify(i.include_patterns ?? []), JSON.stringify(i.exclude_patterns ?? []),
      JSON.stringify(i.brand_terms ?? []), JSON.stringify(i.block_id_attrs?.length ? i.block_id_attrs : DEFAULT_BLOCK_ID_ATTRS),
      JSON.stringify(i.static_mappings ?? []), i.check_images === false ? 0 : 1, nowIso(), id);
    writeLanguages(id, i, base + "/");
  })();
  return getWebsite(id)!;
}

export function deleteWebsite(id: number) {
  db().prepare("DELETE FROM websites WHERE id=?").run(id);
}

/** The brief asks for Samuel as the initial example configuration (config only – no audit data). */
function seedDemo() {
  if (getSetting("seeded", false)) return;
  setSetting("seeded", true);
  const n = (db().prepare("SELECT COUNT(*) c FROM websites").get() as { c: number }).c;
  if (n > 0) return;
  createWebsite({
    name: "Samuel",
    base_url: "https://www.samuel.com/",
    sitemap_url: "https://www.samuel.com/sitemap.xml",
    default_lang: "en",
    max_pages: 60,
    crawl_depth: 1,
    brand_terms: ["Samuel, Son & Co."],
    languages: [
      { code: "en", name: "English", url_prefix: "/" },
      { code: "fr", name: "French", url_prefix: "/fr/" },
      { code: "es", name: "Spanish", url_prefix: "/es/" },
    ],
  });
}
