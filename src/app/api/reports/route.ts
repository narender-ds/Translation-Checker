import { handle, json, num } from "@/lib/api";
import { db } from "@/lib/db";
import { REPORT_TYPES, diffJobs, renderReport, type ReportFormat, type ReportType } from "@/lib/reports";
import { latestJobId } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const websiteId = num(sp.get("websiteId"));
  if (sp.get("diff")) {
    const from = num(sp.get("from")), to = num(sp.get("to"));
    if (!websiteId || !from || !to) throw new Error("websiteId, from and to are required");
    const r = diffJobs(websiteId, from, to);
    return json({ fixed: r.fixed.slice(0, 300), introduced: r.introduced.slice(0, 300), fixedCount: r.fixed.length, introducedCount: r.introduced.length, persisting: r.persisting });
  }
  if (sp.get("download")) {
    const type = sp.get("type") as ReportType;
    const format = (sp.get("format") || "csv") as ReportFormat;
    if (!REPORT_TYPES.some((t) => t.type === type) || !["csv", "xlsx", "pdf"].includes(format)) throw new Error("Invalid report type or format");
    if (!websiteId) throw new Error("websiteId is required");
    const jobId = num(sp.get("jobId")) ?? latestJobId(websiteId);
    if (!jobId) throw new Error("No completed audit for this website yet – run an audit first");
    const r = await renderReport(type, format, websiteId, jobId, num(sp.get("compareJobId")));
    return new Response(typeof r.body === "string" ? r.body : new Uint8Array(r.body), { headers: { "content-type": r.mime, "content-disposition": `attachment; filename="${r.filename}"` } });
  }
  const history = db().prepare(`SELECT r.*, w.name website FROM audit_reports r JOIN websites w ON w.id=r.website_id ${websiteId ? "WHERE r.website_id=?" : ""} ORDER BY r.id DESC LIMIT 30`).all(...(websiteId ? [websiteId] : []));
  const jobs = websiteId ? db().prepare("SELECT id,mode,status,created_at,finished_at FROM audit_jobs WHERE website_id=? AND status IN ('completed','cancelled') AND mode<>'discover' ORDER BY id DESC LIMIT 50").all(websiteId) : [];
  return json({ types: REPORT_TYPES, history, jobs });
});
