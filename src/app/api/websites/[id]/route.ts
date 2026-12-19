import { handle, json } from "@/lib/api";
import { deleteWebsite, getWebsite, updateWebsite } from "@/lib/websites";
import { db, jparse } from "@/lib/db";
import { latestJobId } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export const GET = handle(async (_r: Request, { params }: Ctx) => {
  const id = Number((await params).id);
  const w = getWebsite(id);
  if (!w) throw new Error("Website not found");
  const d = db();
  const byLang = d.prepare("SELECT lang, state, COUNT(*) c FROM pages WHERE website_id=? GROUP BY lang, state").all(id);
  const jobs = d.prepare("SELECT id,mode,status,phase,created_at,started_at,finished_at,discovered,crawled,failed,blocks,summary,error FROM audit_jobs WHERE website_id=? ORDER BY id DESC LIMIT 50").all(id) as { summary: string | null }[];
  const disc = d.prepare("SELECT summary FROM audit_jobs WHERE website_id=? AND summary LIKE '%\"sitemaps\"%' ORDER BY id DESC LIMIT 1").get(id) as { summary: string } | undefined;
  const sitemaps = jparse<{ sitemaps?: unknown[] }>(disc?.summary, {}).sitemaps ?? [];
  const pages = d.prepare("SELECT id,url,lang,state,status_code,title,source,block_count,fetched_at FROM pages WHERE website_id=? ORDER BY lang,url LIMIT 500").all(id);
  const errors = d.prepare("SELECT stage,COUNT(*) c FROM crawl_errors WHERE website_id=? AND job_id=(SELECT MAX(id) FROM audit_jobs WHERE website_id=?) GROUP BY stage").all(id, id);
  return json({ website: w, byLang, sitemaps, pages, errors, latestJobId: latestJobId(id), jobs: jobs.map((j) => ({ ...j, summary: jparse(j.summary, null) })) });
});

export const PUT = handle(async (req: Request, { params }: Ctx) => json(updateWebsite(Number((await params).id), await req.json())));
export const DELETE = handle(async (_r: Request, { params }: Ctx) => {
  deleteWebsite(Number((await params).id));
  return json({ ok: true });
});
