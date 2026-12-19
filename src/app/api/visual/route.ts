import { handle, json, num } from "@/lib/api";
import { db, jparse } from "@/lib/db";
import { latestJobId } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const websiteId = num(sp.get("websiteId"));
  const jobId = num(sp.get("jobId")) ?? (websiteId ? latestJobId(websiteId) : null);
  if (!jobId) return json({ jobId: null, rows: [] });
  const where = ["job_id=?"], args: unknown[] = [jobId];
  if (sp.get("refUrl")) { where.push("ref_url=?"); args.push(sp.get("refUrl")); }
  if (sp.get("lang")) { where.push("lang=?"); args.push(sp.get("lang")); }
  if (sp.get("status")) { where.push("status=?"); args.push(sp.get("status")); }
  const rows = db().prepare(`SELECT * FROM visual_comparison_results WHERE ${where.join(" AND ")} ORDER BY ref_url, block_idx, lang LIMIT 400`).all(...args) as Record<string, string>[];
  return json({ jobId, rows: rows.map((r) => ({ ...r, issues: jparse(r.issues, []), ref_metrics: jparse(r.ref_metrics, null), target_metrics: jparse(r.target_metrics, null) })) });
});
