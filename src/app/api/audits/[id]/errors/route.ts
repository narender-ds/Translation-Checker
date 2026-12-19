import { handle, json } from "@/lib/api";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = handle(async (_r: Request, { params }: { params: Promise<{ id: string }> }) =>
  json(db().prepare("SELECT id,url,stage,message,status_code,created_at FROM crawl_errors WHERE job_id=? ORDER BY id DESC LIMIT 300").all(Number((await params).id))));
