import { handle, json } from "@/lib/api";
import { db } from "@/lib/db";
import { getWebsite } from "@/lib/websites";
import { runVisual } from "@/lib/visual";
import { browserAvailable, closeBrowser } from "@/lib/crawler/render";

export const runtime = "nodejs";
export const maxDuration = 300;

/** On-demand screenshots + layout comparison for ONE page (avoids unnecessary screenshots). */
export const POST = handle(async (req: Request) => {
  const b = await req.json();
  const job = db().prepare("SELECT id,website_id FROM audit_jobs WHERE id=?").get(Number(b.jobId)) as { id: number; website_id: number } | undefined;
  if (!job || !b.refUrl) throw new Error("jobId and refUrl are required");
  if (!(await browserAvailable())) throw new Error("Playwright Chromium is not installed. Run: npx playwright install chromium");
  const w = getWebsite(job.website_id)!;
  try {
    await runVisual({ jobId: job.id, w, langs: w.languages.filter((l) => !l.is_default).map((l) => l.code), maxPages: 1, onlyRefUrl: String(b.refUrl) });
  } finally {
    await closeBrowser().catch(() => undefined);
  }
  const n = (db().prepare("SELECT COUNT(*) c FROM visual_comparison_results WHERE job_id=? AND ref_url=?").get(job.id, b.refUrl) as { c: number }).c;
  return json({ ok: true, blocks: n });
});
