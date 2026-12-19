import { handle, json, num } from "@/lib/api";
import { db, jparse } from "@/lib/db";
import { getWebsite } from "@/lib/websites";
import { RESULT_COLS } from "@/lib/results";
import { latestJobId } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const websiteId = num(sp.get("websiteId"));
  let refUrl = sp.get("refUrl");
  const d = db();
  if (!refUrl && sp.get("pageId")) refUrl = (d.prepare("SELECT url,website_id FROM pages WHERE id=?").get(Number(sp.get("pageId"))) as { url: string } | undefined)?.url ?? null;
  if (!websiteId || !refUrl) throw new Error("websiteId and refUrl (or pageId) are required");
  const w = getWebsite(websiteId);
  if (!w) throw new Error("Website not found");
  const jobId = num(sp.get("jobId")) ?? latestJobId(websiteId);
  if (!jobId) throw new Error("No completed audit for this website yet");
  const ref = d.prepare("SELECT id,url,title,meta_description,h1,headings,state FROM pages WHERE website_id=? AND url=?").get(websiteId, refUrl) as Record<string, unknown> | undefined;
  const maps = d.prepare("SELECT lang,target_url,target_page_id,method,confidence,status,is_manual,notes FROM page_language_mappings WHERE job_id=? AND ref_url=?").all(jobId, refUrl) as Record<string, unknown>[];
  const targets: Record<string, unknown> = {};
  for (const m of maps) {
    const p = m.target_page_id ? (d.prepare("SELECT id,url,title,meta_description,h1,headings,state,status_code FROM pages WHERE id=?").get(m.target_page_id) as Record<string, unknown>) : null;
    targets[String(m.lang)] = { mapping: m, page: p ? { ...p, headings: jparse(p.headings as string, []) } : null };
  }
  const rows = d.prepare(`SELECT ${RESULT_COLS} FROM translation_results WHERE job_id=? AND ref_url=? ORDER BY lang, block_idx, level DESC, element_idx`).all(jobId, refUrl);
  const visual = d.prepare("SELECT * FROM visual_comparison_results WHERE job_id=? AND ref_url=? ORDER BY lang, block_idx").all(jobId, refUrl) as { issues: string }[];
  const siblings = d.prepare("SELECT DISTINCT ref_url FROM translation_results WHERE job_id=? ORDER BY ref_url").all(jobId) as { ref_url: string }[];
  return json({ jobId, languages: w.languages, defaultLang: w.default_lang, ref: ref ? { ...ref, headings: jparse(ref.headings as string, []) } : null, targets, rows, visual: visual.map((v) => ({ ...v, issues: jparse(v.issues, []) })), pages: siblings.map((s) => s.ref_url) });
});
