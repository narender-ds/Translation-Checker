import { db, jparse } from "./db";
import { getWebsite, listWebsites } from "./websites";

export interface LangStat {
  lang: string; name: string; isDefault: boolean;
  pages: number; available: number; missingPages: number; pageCoverage: number;
  blocks: number; translated: number; partial: number; notTranslated: number; missingBlocks: number; review: number;
  completion: number; // % of applicable blocks fully translated
  elements: number; elementsTranslated: number; elementCompletion: number;
  pagesWithIssues: number; uncertainMappings: number; orphanPages: number;
}

export interface Summary {
  jobId: number; websiteId: number;
  referencePages: number; blocksAnalyzed: number;
  languages: LangStat[];
  completion: number; missingTranslations: number; partialBlocks: number; notTranslatedBlocks: number; pagesMissingLanguage: number;
  structureIssues: number; brokenImages: number;
}

export function latestJobId(websiteId: number, onlyWithResults = true): number | null {
  const r = db().prepare(
    `SELECT j.id FROM audit_jobs j WHERE j.website_id=? AND j.status IN ('completed','cancelled') AND j.mode<>'discover'
     ${onlyWithResults ? "AND EXISTS (SELECT 1 FROM page_language_mappings m WHERE m.job_id=j.id)" : ""} ORDER BY j.id DESC LIMIT 1`).get(websiteId) as { id: number } | undefined;
  return r?.id ?? null;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
export const EFF = "COALESCE(manual_status,status)";

export function computeSummary(websiteId: number, jobId: number): Summary {
  const d = db();
  const w = getWebsite(websiteId)!;
  const refPages = (d.prepare("SELECT COUNT(DISTINCT ref_url) c FROM page_language_mappings WHERE job_id=? AND ref_url IS NOT NULL").get(jobId) as { c: number }).c;
  const cfg = jparse<{ languages?: string[] }>((d.prepare("SELECT config FROM audit_jobs WHERE id=?").get(jobId) as { config: string }).config, {});
  const langs = w.languages.filter((l) => !cfg.languages || cfg.languages.includes(l.code));

  const cnt = new Map<string, number>();
  for (const r of d.prepare(
    `SELECT lang, level, ${EFF} s, COUNT(*) c FROM translation_results WHERE job_id=? AND (level<>'block' OR (block_idx>=0 AND block_idx<1000)) GROUP BY lang, level, s`,
  ).all(jobId) as { lang: string; level: string; s: string; c: number }[]) cnt.set(`${r.lang}|${r.level}|${r.s}`, r.c);
  const g = (l: string, lv: string, s: string) => cnt.get(`${l}|${lv}|${s}`) || 0;

  const mapCounts = new Map<string, number>();
  for (const r of d.prepare("SELECT lang,status,COUNT(*) c FROM page_language_mappings WHERE job_id=? GROUP BY lang,status").all(jobId) as { lang: string; status: string; c: number }[]) mapCounts.set(`${r.lang}|${r.status}`, r.c);

  const out: LangStat[] = [];
  for (const l of langs) {
    if (l.is_default) {
      const blocks = (d.prepare("SELECT COUNT(*) c FROM content_blocks b JOIN pages p ON p.id=b.page_id WHERE p.website_id=? AND p.lang=? AND p.state='crawled'").get(websiteId, l.code) as { c: number }).c;
      out.push({ lang: l.code, name: l.name, isDefault: true, pages: refPages, available: refPages, missingPages: 0, pageCoverage: 100, blocks, translated: blocks, partial: 0, notTranslated: 0, missingBlocks: 0, review: 0, completion: 100, elements: 0, elementsTranslated: 0, elementCompletion: 100, pagesWithIssues: 0, uncertainMappings: 0, orphanPages: 0 });
      continue;
    }
    const m = (s: string) => mapCounts.get(`${l.code}|${s}`) || 0;
    const available = m("mapped") + m("uncertain");
    const missingPages = Math.max(0, refPages - available);
    const blocksInMissing = (d.prepare(
      `SELECT COALESCE(SUM(p.block_count),0) c FROM translation_results t JOIN pages p ON p.id=t.ref_page_id WHERE t.job_id=? AND t.lang=? AND t.level='page' AND COALESCE(t.manual_status,t.status)='Missing'`).get(jobId, l.code) as { c: number }).c;
    const translated = g(l.code, "block", "Translated"), partial = g(l.code, "block", "Partially Translated"), notT = g(l.code, "block", "Not Translated"), miss = g(l.code, "block", "Missing") + blocksInMissing, review = g(l.code, "block", "Needs Review");
    const applicable = translated + partial + notT + miss + review;
    const elT = g(l.code, "element", "Translated");
    const elApp = elT + g(l.code, "element", "Partially Translated") + g(l.code, "element", "Not Translated") + g(l.code, "element", "Missing") + g(l.code, "element", "Needs Review");
    const withIssues = (d.prepare(`SELECT COUNT(DISTINCT ref_url) c FROM translation_results WHERE job_id=? AND lang=? AND ${EFF} IN ('Not Translated','Partially Translated','Missing')`).get(jobId, l.code) as { c: number }).c;
    out.push({
      lang: l.code, name: l.name, isDefault: false, pages: refPages, available, missingPages, pageCoverage: pct(available, refPages),
      blocks: applicable, translated, partial, notTranslated: notT, missingBlocks: miss, review, completion: pct(translated, applicable),
      elements: elApp, elementsTranslated: elT, elementCompletion: pct(elT, elApp), pagesWithIssues: withIssues, uncertainMappings: m("uncertain"), orphanPages: m("orphan"),
    });
  }
  const targets = out.filter((x) => !x.isDefault);
  const tApplicable = targets.reduce((n, x) => n + x.blocks, 0);
  const tTranslated = targets.reduce((n, x) => n + x.translated, 0);
  const pagesMissingLanguage = (d.prepare(`SELECT COUNT(DISTINCT ref_url) c FROM translation_results WHERE job_id=? AND level='page' AND ${EFF}='Missing'`).get(jobId) as { c: number }).c;
  const structureIssues = (d.prepare(`SELECT COUNT(*) c FROM translation_results WHERE job_id=? AND level='block' AND structure LIKE '%"issues":["%'`).get(jobId) as { c: number }).c;
  const brokenImages = (d.prepare("SELECT COUNT(*) c FROM crawl_errors WHERE job_id=? AND stage='image'").get(jobId) as { c: number }).c;
  return {
    jobId, websiteId, referencePages: refPages, blocksAnalyzed: (d.prepare("SELECT COUNT(*) c FROM translation_results WHERE job_id=? AND level='block' AND block_idx>=0 AND block_idx<1000").get(jobId) as { c: number }).c,
    languages: out, completion: pct(tTranslated, tApplicable),
    missingTranslations: targets.reduce((n, x) => n + x.missingBlocks, 0), partialBlocks: targets.reduce((n, x) => n + x.partial, 0), notTranslatedBlocks: targets.reduce((n, x) => n + x.notTranslated, 0),
    pagesMissingLanguage, structureIssues, brokenImages,
  };
}

export function dashboardStats(websiteId: number | null) {
  const d = db();
  const sites = listWebsites().filter((w) => websiteId === null || w.id === websiteId);
  const ids = sites.map((s) => s.id);
  const inIds = ids.length ? ids.join(",") : "0";
  const one = (sql: string) => (d.prepare(sql).get() as { c: number }).c;
  const totals = {
    websites: sites.length,
    pagesDiscovered: one(`SELECT COUNT(*) c FROM pages WHERE website_id IN (${inIds})`),
    pagesAudited: one(`SELECT COUNT(*) c FROM pages WHERE website_id IN (${inIds}) AND state='crawled'`),
    blocksAnalyzed: one(`SELECT COUNT(*) c FROM content_blocks b JOIN pages p ON p.id=b.page_id WHERE p.website_id IN (${inIds})`),
    audits: one(`SELECT COUNT(*) c FROM audit_jobs WHERE website_id IN (${inIds}) AND mode<>'discover'`),
    lastAudit: (d.prepare(`SELECT MAX(finished_at) m FROM audit_jobs WHERE website_id IN (${inIds}) AND status='completed' AND mode<>'discover'`).get() as { m: string | null }).m,
  };
  const merged = new Map<string, LangStat>();
  const agg = { completion: 0, missingTranslations: 0, partialBlocks: 0, notTranslatedBlocks: 0, pagesMissingLanguage: 0, structureIssues: 0, brokenImages: 0 };
  let applicable = 0, translated = 0;
  const perSite: { websiteId: number; name: string; jobId: number | null; completion: number; summary: Summary | null }[] = [];
  for (const s of sites) {
    const jid = latestJobId(s.id);
    if (!jid) { perSite.push({ websiteId: s.id, name: s.name, jobId: null, completion: 0, summary: null }); continue; }
    const sm = computeSummary(s.id, jid);
    perSite.push({ websiteId: s.id, name: s.name, jobId: jid, completion: sm.completion, summary: sm });
    agg.missingTranslations += sm.missingTranslations; agg.partialBlocks += sm.partialBlocks; agg.notTranslatedBlocks += sm.notTranslatedBlocks;
    agg.pagesMissingLanguage += sm.pagesMissingLanguage; agg.structureIssues += sm.structureIssues; agg.brokenImages += sm.brokenImages;
    for (const l of sm.languages) {
      const e = merged.get(l.lang);
      if (!e) merged.set(l.lang, { ...l });
      else for (const k of ["pages", "available", "missingPages", "blocks", "translated", "partial", "notTranslated", "missingBlocks", "review", "elements", "elementsTranslated", "pagesWithIssues", "uncertainMappings", "orphanPages"] as const) e[k] += l[k];
      if (!l.isDefault) { applicable += l.blocks; translated += l.translated; }
    }
  }
  const languages = [...merged.values()].map((l) => ({ ...l, pageCoverage: pct(l.available, l.pages), completion: l.isDefault ? 100 : pct(l.translated, l.blocks), elementCompletion: l.isDefault ? 100 : pct(l.elementsTranslated, l.elements) }));
  agg.completion = pct(translated, applicable);

  const recent = d.prepare(
    `SELECT j.id,j.website_id,w.name website,j.mode,j.status,j.phase,j.created_at,j.finished_at,j.crawled,j.failed,j.blocks,j.summary FROM audit_jobs j JOIN websites w ON w.id=j.website_id WHERE j.website_id IN (${inIds}) ORDER BY j.id DESC LIMIT 8`).all() as Record<string, unknown>[];
  const critical = d.prepare(
    `SELECT t.ref_url, t.lang, w.name website, t.website_id, t.ref_page_id,
        SUM(CASE WHEN t.level='page' AND ${EFF}='Missing' THEN 5 ELSE 0 END) + SUM(CASE WHEN t.level='block' AND ${EFF} IN ('Not Translated','Partially Translated','Missing') THEN 1 ELSE 0 END) score,
        SUM(CASE WHEN t.level='block' AND ${EFF}='Not Translated' THEN 1 ELSE 0 END) nt,
        SUM(CASE WHEN t.level='block' AND ${EFF}='Partially Translated' THEN 1 ELSE 0 END) pt,
        SUM(CASE WHEN (t.level='block' OR t.level='page') AND ${EFF}='Missing' THEN 1 ELSE 0 END) ms
     FROM translation_results t JOIN websites w ON w.id=t.website_id
     WHERE t.job_id IN (${perSite.map((p) => p.jobId).filter(Boolean).join(",") || "0"}) GROUP BY t.ref_url, t.lang HAVING score>0 ORDER BY score DESC LIMIT 8`).all();
  const history = d.prepare(
    `SELECT j.id, j.website_id, w.name website, j.finished_at, j.summary FROM audit_jobs j JOIN websites w ON w.id=j.website_id WHERE j.website_id IN (${inIds}) AND j.status='completed' AND j.summary IS NOT NULL AND j.mode<>'discover' ORDER BY j.id DESC LIMIT 30`).all() as { id: number; website_id: number; website: string; finished_at: string; summary: string }[];
  return {
    totals, ...agg, languages, perSite: perSite.map(({ summary: _s, ...p }) => p), recent, critical,
    history: history.reverse().map((h) => ({ id: h.id, websiteId: h.website_id, website: h.website, date: h.finished_at, completion: jparse<{ completion?: number }>(h.summary, {}).completion ?? 0 })),
  };
}
