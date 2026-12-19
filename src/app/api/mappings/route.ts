import { handle, json } from "@/lib/api";
import { db, nowIso } from "@/lib/db";
import { normalizeUrl } from "@/lib/url";

export const runtime = "nodejs";

export const POST = handle(async (req: Request) => {
  const b = await req.json();
  const ref = normalizeUrl(b.refUrl || "");
  if (!b.websiteId || !ref || !b.lang) throw new Error("websiteId, refUrl and lang are required");
  const target = b.targetUrl ? normalizeUrl(b.targetUrl) : null;
  if (b.targetUrl && !target) throw new Error("Target URL is not valid");
  db().prepare("INSERT INTO manual_mappings(website_id,ref_url,lang,target_url,created_at) VALUES(?,?,?,?,?) ON CONFLICT(website_id,ref_url,lang) DO UPDATE SET target_url=excluded.target_url, created_at=excluded.created_at").run(b.websiteId, ref, b.lang, target, nowIso());
  return json({ ok: true });
});

export const DELETE = handle(async (req: Request) => {
  const sp = new URL(req.url).searchParams;
  db().prepare("DELETE FROM manual_mappings WHERE website_id=? AND ref_url=? AND lang=?").run(Number(sp.get("websiteId")), sp.get("refUrl"), sp.get("lang"));
  return json({ ok: true });
});
