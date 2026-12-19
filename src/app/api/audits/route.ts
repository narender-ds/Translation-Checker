import { handle, json, num } from "@/lib/api";
import { db, jparse } from "@/lib/db";
import { startAudit } from "@/lib/runner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  const wid = num(sp.get("websiteId"));
  const rows = db().prepare(
    `SELECT j.id,j.website_id,w.name website,j.mode,j.status,j.phase,j.created_at,j.started_at,j.finished_at,j.discovered,j.crawled,j.failed,j.pending,j.blocks,j.current_url,j.current_lang,j.error,j.summary,j.config
     FROM audit_jobs j JOIN websites w ON w.id=j.website_id ${wid ? "WHERE j.website_id=?" : ""} ORDER BY j.id DESC LIMIT 100`).all(...(wid ? [wid] : [])) as { summary: string | null; config: string }[];
  return json(rows.map((r) => ({ ...r, summary: jparse(r.summary, null), config: jparse(r.config, {}) })));
});

export const POST = handle(async (req: Request) => {
  const b = await req.json();
  if (!b.websiteId) throw new Error("websiteId is required");
  const id = startAudit(Number(b.websiteId), b.config ?? {});
  return json({ id }, 201);
});
