import { handle, json } from "@/lib/api";
import { createWebsite, listWebsites } from "@/lib/websites";
import { db } from "@/lib/db";
import { latestJobId } from "@/lib/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => {
  const sites = listWebsites().map((w) => {
    const c = (sql: string) => (db().prepare(sql).get(w.id) as { c: number }).c;
    const last = db().prepare("SELECT id,status,finished_at,created_at FROM audit_jobs WHERE website_id=? ORDER BY id DESC LIMIT 1").get(w.id) as Record<string, unknown> | undefined;
    return { ...w, pages: c("SELECT COUNT(*) c FROM pages WHERE website_id=?"), audits: c("SELECT COUNT(*) c FROM audit_jobs WHERE website_id=? AND mode<>'discover'"), lastAudit: last ?? null, latestJobId: latestJobId(w.id) };
  });
  return json(sites);
});

export const POST = handle(async (req: Request) => json(createWebsite(await req.json()), 201));
