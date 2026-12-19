// Headless audit: npx tsx scripts/run-audit.ts [websiteId] [maxPages]
import { db } from "../src/lib/db";
import { listWebsites } from "../src/lib/websites";
import { startAudit } from "../src/lib/runner";
import { computeSummary } from "../src/lib/stats";

const sites = listWebsites();
const id = Number(process.argv[2]) || sites[0].id;
const maxPages = Number(process.argv[3]) || 6;
const jobId = startAudit(id, { mode: (process.argv[4] as "full"|"analyze") || "full", maxPages, crawlDepth: 0, concurrency: 4, delayMs: 100 });
const t0 = Date.now();
const iv = setInterval(() => {
  const j = db().prepare("SELECT * FROM audit_jobs WHERE id=?").get(jobId) as Record<string, unknown>;
  console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s`, j.status, j.phase, `disc=${j.discovered} crawled=${j.crawled} failed=${j.failed} blocks=${j.blocks}`, j.current_url ?? "");
  if (["completed", "failed", "cancelled", "interrupted"].includes(j.status as string)) {
    clearInterval(iv);
    if (j.error) console.log("ERROR", j.error);
    console.log(JSON.stringify(computeSummary(id, jobId), null, 1).slice(0, 3000));
    process.exit(0);
  }
}, 2000);
