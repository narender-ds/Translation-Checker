import { handle, json } from "@/lib/api";
import { db, jparse, nowIso } from "@/lib/db";
import { RESULT_COLS } from "@/lib/results";
import { recomputeBlock } from "@/lib/analysis/engine";
import { ALL_STATUSES } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_r: Request, { params }: Ctx) => {
  const id = Number((await params).id);
  const d = db();
  const row = d.prepare(`SELECT ${RESULT_COLS} FROM translation_results WHERE id=?`).get(id) as Record<string, unknown> | undefined;
  if (!row) throw new Error("Result not found");
  const siblings = row.block_key
    ? d.prepare(`SELECT ${RESULT_COLS} FROM translation_results WHERE job_id=? AND ref_url=? AND lang=? AND block_key=? AND id<>? ORDER BY level DESC, element_idx`).all(row.job_id, row.ref_url, row.lang, row.block_key, id)
    : [];
  const visual = d.prepare("SELECT * FROM visual_comparison_results WHERE job_id=? AND ref_url=? AND lang=? AND block_idx=?").get(row.job_id, row.ref_url, row.lang, row.block_idx ?? -99) as Record<string, unknown> | undefined;
  const other = d.prepare(`SELECT lang, ${"COALESCE(manual_status,status)"} s, target_text FROM translation_results WHERE job_id=? AND ref_url=? AND result_key LIKE ? AND lang<>?`).all(row.job_id, row.ref_url, `%|${String(row.result_key).split("|").slice(2).join("|")}`, row.lang);
  const job = d.prepare("SELECT id,created_at,finished_at FROM audit_jobs WHERE id=?").get(row.job_id);
  return json({ result: row, siblings, visual: visual ? { ...visual, issues: jparse(visual.issues as string, []) } : null, otherLanguages: other, job });
});

export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const id = Number((await params).id);
  const b = await req.json();
  const d = db();
  const row = d.prepare("SELECT id,job_id,website_id,ref_url,lang,block_key,result_key,level FROM translation_results WHERE id=?").get(id) as { id: number; job_id: number; website_id: number; ref_url: string; lang: string; block_key: string | null; result_key: string; level: string } | undefined;
  if (!row) throw new Error("Result not found");
  const status: string | null = b.status ?? null;
  if (status !== null && !ALL_STATUSES.includes(status as never)) throw new Error("Invalid status");
  d.transaction(() => {
    d.prepare("UPDATE translation_results SET manual_status=?, manual_note=? WHERE id=?").run(status, b.note ?? null, id);
    if (status) d.prepare("INSERT INTO manual_overrides(website_id,result_key,status,note,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(website_id,result_key) DO UPDATE SET status=excluded.status,note=excluded.note,updated_at=excluded.updated_at").run(row.website_id, row.result_key, status, b.note ?? null, nowIso());
    else d.prepare("DELETE FROM manual_overrides WHERE website_id=? AND result_key=?").run(row.website_id, row.result_key);
    if (row.level === "element" && row.block_key) recomputeBlock(row.job_id, row.ref_url, row.lang, row.block_key);
  })();
  return json({ ok: true });
});
