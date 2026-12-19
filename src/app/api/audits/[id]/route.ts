import { handle, json } from "@/lib/api";
import { db, jparse } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) => {
  const id = Number((await params).id);
  const j = db().prepare("SELECT j.*, w.name website FROM audit_jobs j JOIN websites w ON w.id=j.website_id WHERE j.id=?").get(id) as (Record<string, unknown> & { summary: string | null; config: string }) | undefined;
  if (!j) throw new Error("Audit not found");
  return json({ ...j, summary: jparse(j.summary, null), config: jparse(j.config, {}) });
});
