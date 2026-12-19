import { handle, json, num } from "@/lib/api";
import { queryResults, statusCounts, type ResultFilters } from "@/lib/results";
import { latestJobId } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const websiteId = num(sp.get("websiteId"));
  const jobId = num(sp.get("jobId")) ?? (websiteId ? latestJobId(websiteId) : null);
  if (!jobId) return json({ rows: [], total: 0, page: 1, pageSize: 25, counts: [], jobId: null });
  const f: ResultFilters = {
    websiteId, jobId, lang: sp.get("lang") || undefined, status: sp.get("status")?.split(",").filter(Boolean), level: (sp.get("level") as ResultFilters["level"]) || "element",
    kind: sp.get("kind") || undefined, q: sp.get("q") || undefined, refUrl: sp.get("refUrl") || undefined, issuesOnly: sp.get("issuesOnly") === "1",
    structureIssues: sp.get("structureIssues") === "1", blockType: sp.get("blockType") || undefined, sort: sp.get("sort") || undefined, order: sp.get("order") === "desc" ? "desc" : "asc",
    page: num(sp.get("page"), 1), pageSize: num(sp.get("pageSize"), 25),
  };
  const r = queryResults(f);
  return json({ ...r, counts: statusCounts(f), jobId });
});
