import { handle, json, num } from "@/lib/api";
import { db } from "@/lib/db";
import { getWebsite } from "@/lib/websites";
import { latestJobId, EFF } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const websiteId = num(sp.get("websiteId"));
  if (!websiteId) throw new Error("websiteId is required");
  const w = getWebsite(websiteId);
  if (!w) throw new Error("Website not found");
  const jobId = num(sp.get("jobId")) ?? latestJobId(websiteId);
  const q = (sp.get("q") || "").toLowerCase();
  const missingLang = sp.get("missingLang") || "";
  const mstatus = sp.get("mappingStatus") || "";
  const page = num(sp.get("page"), 1)!;
  const pageSize = Math.min(200, num(sp.get("pageSize"), 25)!);
  const sort = sp.get("sort") || "url";
  const order = sp.get("order") === "desc" ? -1 : 1;
  const d = db();

  if (!jobId) {
    // no audit yet – plain list of discovered pages
    const rows = d.prepare("SELECT id,url,lang,state,title,status_code FROM pages WHERE website_id=? AND (?='' OR lower(url) LIKE ?) ORDER BY url LIMIT ? OFFSET ?").all(websiteId, q, `%${q}%`, pageSize, (page - 1) * pageSize);
    const total = (d.prepare("SELECT COUNT(*) c FROM pages WHERE website_id=? AND (?='' OR lower(url) LIKE ?)").get(websiteId, q, `%${q}%`) as { c: number }).c;
    return json({ jobId: null, languages: w.languages, rows: [], discovered: rows, total, page, pageSize });
  }

  const maps = d.prepare(
    `SELECT m.*, p.title ref_title, p.state ref_state, t.title target_title, t.status_code target_status FROM page_language_mappings m
     LEFT JOIN pages p ON p.id=m.ref_page_id LEFT JOIN pages t ON t.id=m.target_page_id WHERE m.job_id=?`).all(jobId) as Record<string, string | number | null>[];
  const counts = new Map<string, Record<string, number>>();
  for (const r of d.prepare(`SELECT ref_url,lang,${EFF} s,COUNT(*) c FROM translation_results WHERE job_id=? AND level='block' AND block_idx>=0 AND block_idx<1000 GROUP BY ref_url,lang,s`).all(jobId) as { ref_url: string; lang: string; s: string; c: number }[]) {
    const k = `${r.ref_url}|${r.lang}`;
    const o = counts.get(k) || {};
    o[r.s] = r.c;
    counts.set(k, o);
  }
  const bundlesOf = (pageId: number) => (d.prepare("SELECT DISTINCT bundle_id b FROM content_blocks WHERE page_id=? AND bundle_id IS NOT NULL ORDER BY idx").all(pageId) as { b: string }[]).map((x) => x.b);
  interface Row { refUrl: string | null; refPageId: number | null; title: string; orphan?: boolean; broken?: boolean; langs: Record<string, unknown>; issues: number; missing: number; uncertain: number }
  const byRef = new Map<string, Row>();
  const rows: Row[] = [];
  for (const m of maps) {
    if (!m.ref_url) {
      const broken = m.status === "broken";
      // for a broken link, say which crawled pages link to it
      const linkedFrom = broken ? (d.prepare("SELECT url FROM pages WHERE website_id=? AND state='crawled' AND links LIKE ? LIMIT 5").all(websiteId, `%"href":${JSON.stringify(String(m.target_url))}%`) as { url: string }[]).map((x) => x.url) : undefined;
      rows.push({ refUrl: null, refPageId: null, title: String(m.target_title || ""), orphan: true, broken, issues: 0, missing: 0, uncertain: 0, langs: { [String(m.lang)]: { url: m.target_url, method: m.method, status: broken ? "broken" : "orphan", notes: m.notes, targetPageId: m.target_page_id, targetHttp: m.target_status, linkedFrom } } });
      continue;
    }
    let row = byRef.get(String(m.ref_url));
    if (!row) { row = { refUrl: String(m.ref_url), refPageId: Number(m.ref_page_id), title: String(m.ref_title || ""), langs: {}, issues: 0, missing: 0, uncertain: 0 }; byRef.set(String(m.ref_url), row); rows.push(row); }
    const c = counts.get(`${m.ref_url}|${m.lang}`) || {};
    const bad = (c["Not Translated"] || 0) + (c["Partially Translated"] || 0) + (c["Missing"] || 0);
    row.langs[String(m.lang)] = { url: m.target_url, targetPageId: m.target_page_id, method: m.method, confidence: m.confidence, status: m.status, manual: !!m.is_manual, notes: m.notes, targetHttp: m.target_status, counts: c, issues: bad, bundles: m.status === "missing" ? bundlesOf(Number(m.ref_page_id)) : undefined };
    row.issues += bad;
    if (m.status === "missing") row.missing++;
    if (m.status === "uncertain") row.uncertain++;
  }
  let list = rows.filter((r) => {
    if (q && !`${r.refUrl} ${r.title} ${Object.values(r.langs).map((l) => (l as { url?: string }).url).join(" ")}`.toLowerCase().includes(q)) return false;
    if (missingLang && !(r.langs[missingLang] as { status?: string } | undefined)?.status?.match(/missing/)) return false;
    if (mstatus === "missing" && !r.missing) return false;
    if (mstatus === "uncertain" && !r.uncertain) return false;
    if (mstatus === "orphan" && (!r.orphan || r.broken)) return false;
    if (mstatus === "broken" && !r.broken) return false;
    if (mstatus === "issues" && !r.issues) return false;
    return true;
  });
  const key = (r: Row) => (sort === "issues" ? r.issues : sort === "title" ? r.title.toLowerCase() : (r.refUrl || String((Object.values(r.langs)[0] as { url?: string })?.url || "")).toLowerCase());
  list = list.sort((a, b) => (key(a) > key(b) ? order : key(a) < key(b) ? -order : 0));
  return json({ jobId, languages: w.languages, total: list.length, page, pageSize, rows: list.slice((page - 1) * pageSize, page * pageSize) });
});
