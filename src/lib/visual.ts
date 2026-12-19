import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import type { Page } from "playwright";
import { dataDir, db, jparse, nowIso } from "./db";
import { getBrowser } from "./crawler/render";
import { USER_AGENT } from "./crawler/http";
import type { Website } from "./types";
import { EFF } from "./stats";

export interface Metrics { x: number; y: number; w: number; h: number; cols: number; imgPos: string; textLen: number; imgs: number; buttons: number; buttonAlign: string; overflowX: boolean; blank: boolean }

/** Runs inside the browser. Measures layout facts that are independent of text length. */
const MEASURE = (el: Element) => {
  const r = el.getBoundingClientRect();
  const doc = el.ownerDocument.defaultView!;
  const sx = doc.scrollX, sy = doc.scrollY;
  const leaves = Array.from(el.querySelectorAll("p,h1,h2,h3,h4,h5,h6,img,picture,a,button,li,input")).filter((n) => {
    const b = n.getBoundingClientRect();
    return b.width > 4 && b.height > 4;
  });
  const lefts: number[] = [];
  for (const n of leaves) {
    const b = n.getBoundingClientRect();
    if (b.width < r.width * 0.65) {
      const l = Math.round((b.left - r.left) / 24);
      if (!lefts.includes(l)) lefts.push(l);
    }
  }
  const cols = Math.max(1, Math.min(6, lefts.length ? new Set(lefts.map((l) => Math.round(l / 3))).size : 1));
  const img = el.querySelector("img,picture");
  const firstText = el.querySelector("h1,h2,h3,h4,h5,h6,p");
  let imgPos = "none";
  if (img) {
    const ib = img.getBoundingClientRect();
    const mid = r.left + r.width / 2;
    const cx = ib.left + ib.width / 2;
    imgPos = ib.width > r.width * 0.8 ? "full-width" : cx < mid - r.width * 0.1 ? "left" : cx > mid + r.width * 0.1 ? "right" : "center";
    if (firstText) {
      const tb = firstText.getBoundingClientRect();
      if (ib.bottom <= tb.top + 4 && imgPos !== "left" && imgPos !== "right") imgPos = "top";
    }
  }
  const btn = el.querySelector("button,a[class*=btn i],a[class*=button i],a[class*=cta i]");
  let buttonAlign = "none";
  if (btn) {
    const bb = btn.getBoundingClientRect();
    const c = bb.left + bb.width / 2 - r.left;
    buttonAlign = c < r.width * 0.38 ? "left" : c > r.width * 0.62 ? "right" : "center";
  }
  const text = (el.textContent || "").replace(/\s+/g, " ").trim();
  const imgs = el.querySelectorAll("img").length;
  const he = el as HTMLElement;
  return {
    x: Math.round(r.left + sx), y: Math.round(r.top + sy), w: Math.round(r.width), h: Math.round(r.height), cols, imgPos, textLen: text.length, imgs,
    buttons: el.querySelectorAll("button,a[class*=btn i],a[class*=button i],a[class*=cta i]").length, buttonAlign,
    overflowX: he.scrollWidth > he.clientWidth + 4 && getComputedStyle(he).overflowX !== "visible",
    blank: r.height > 160 && text.length === 0 && imgs === 0,
  };
};

export function compareMetrics(a: Metrics | null, b: Metrics | null): string[] {
  if (!a) return [];
  if (!b) return ["Block could not be located in the translated page"];
  const issues: string[] = [];
  if (b.blank && !a.blank) issues.push("Unexpected blank section in translated page");
  if (a.w > 0 && Math.abs(a.w - b.w) / a.w > 0.15) issues.push(`Block width differs (${a.w}px → ${b.w}px)`);
  if (a.cols !== b.cols) issues.push(`Column layout differs (${a.cols} → ${b.cols} columns)`);
  if (a.imgPos !== b.imgPos && a.imgPos !== "none" && b.imgPos !== "none") issues.push(`Image position differs (${a.imgPos} → ${b.imgPos})`);
  if (a.imgs > 0 && b.imgs === 0) issues.push("Images missing visually in translated block");
  if (a.buttonAlign !== b.buttonAlign && a.buttonAlign !== "none" && b.buttonAlign !== "none") issues.push(`Button alignment differs (${a.buttonAlign} → ${b.buttonAlign})`);
  if (b.overflowX && !a.overflowX) issues.push("Content overflows horizontally in translated block");
  // Heights legitimately vary with text length; only flag extreme differences.
  if (a.h > 80 && (b.h > a.h * 3 || b.h < a.h / 3)) issues.push(`Block height is very different (${a.h}px → ${b.h}px)`);
  return issues;
}

async function open(url: string): Promise<{ page: Page; close: () => Promise<void> }> {
  const browser = await getBrowser();
  const ctx = await browser.newContext({ userAgent: USER_AGENT, viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await page.route("**/*", (r) => (r.request().resourceType() === "font" || r.request().resourceType() === "media" ? r.abort() : r.continue()));
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    window.scrollTo(0, 0);
  }).catch(() => undefined);
  await page.waitForTimeout(250);
  return { page, close: () => ctx.close() };
}

async function shoot(page: Page, selector: string, file: string): Promise<Metrics | null> {
  const loc = page.locator(selector).first();
  if ((await loc.count()) === 0) return null;
  const metrics = (await loc.evaluate(MEASURE)) as Metrics;
  if (metrics.h < 4 || metrics.w < 4) return metrics;
  try {
    await loc.scrollIntoViewIfNeeded({ timeout: 3000 });
    await page.waitForTimeout(120);
    if (metrics.h > 1600) await page.screenshot({ path: file, clip: { x: metrics.x, y: metrics.y, width: Math.min(metrics.w, 1366), height: 1600 }, fullPage: true });
    else await loc.screenshot({ path: file, timeout: 8000 });
  } catch {
    /* screenshot failed – metrics are still useful */
  }
  return metrics;
}

export interface VisualOptions { onlyRefUrl?: string; jobId: number; w: Website; langs: string[]; maxPages: number; isCancelled?: () => boolean; onProgress?: (url: string, lang: string) => void }

export async function runVisual(o: VisualOptions) {
  const d = db();
  const rel = `job-${o.jobId}`;
  const dir = path.join(dataDir(), "screenshots", rel);
  fs.mkdirSync(dir, { recursive: true });
  if (o.onlyRefUrl) d.prepare("DELETE FROM visual_comparison_results WHERE job_id=? AND ref_url=?").run(o.jobId, o.onlyRefUrl);
  else d.prepare("DELETE FROM visual_comparison_results WHERE job_id=?").run(o.jobId);

  // pages with the most problems first (screenshots only where they are useful)
  const pages = d.prepare(
    `SELECT ref_url, MAX(ref_page_id) ref_page_id,
       SUM(CASE WHEN level='block' AND (${EFF} IN ('Not Translated','Partially Translated','Missing') OR structure LIKE '%"issues":["%') THEN 1 ELSE 0 END) score
     FROM translation_results WHERE job_id=? AND target_page_id IS NOT NULL ${o.onlyRefUrl ? "AND ref_url=?" : ""} GROUP BY ref_url ORDER BY score DESC, ref_url LIMIT ?`).all(...(o.onlyRefUrl ? [o.jobId, o.onlyRefUrl, 1] : [o.jobId, o.maxPages])) as { ref_url: string; ref_page_id: number }[];

  const ins = d.prepare(`INSERT INTO visual_comparison_results(job_id,website_id,lang,ref_url,target_url,block_idx,block_name,ref_screenshot,target_screenshot,ref_metrics,target_metrics,status,issues,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const fileFor = (url: string, sel: string) => `${createHash("sha1").update(url + sel).digest("hex").slice(0, 16)}.png`;

  for (const p of pages) {
    if (o.isCancelled?.()) return;
    const blocks = d.prepare(
      `SELECT lang, target_url, block_idx, block_name, ${EFF} s, structure FROM translation_results WHERE job_id=? AND ref_url=? AND level='block' AND block_idx>=0 AND block_idx<1000 ORDER BY lang, block_idx`).all(o.jobId, p.ref_url) as
      { lang: string; target_url: string | null; block_idx: number; block_name: string; s: string; structure: string | null }[];
    if (!blocks.length) continue;
    const ref = await open(p.ref_url);
    try {
      const refShots = new Map<number, { file: string; m: Metrics | null }>();
      for (const lang of o.langs) {
        const rows = blocks.filter((b) => b.lang === lang && b.target_url);
        if (!rows.length) continue;
        o.onProgress?.(p.ref_url, lang);
        const tgt = await open(rows[0].target_url!);
        try {
          // prioritise blocks with problems, cap per page/language
          const picked = rows.filter((b) => b.s !== "Translated" || jparse<{ issues?: string[] }>(b.structure, {}).issues?.length).slice(0, 10);
          const extra = rows.filter((b) => !picked.includes(b)).slice(0, Math.max(0, 4 - picked.length));
          for (const b of [...picked, ...extra].sort((x, y) => x.block_idx - y.block_idx)) {
            if (o.isCancelled?.()) return;
            const st = jparse<{ refSelector?: string; targetSelector?: string }>(b.structure, {});
            if (!st.refSelector) continue;
            if (!refShots.has(b.block_idx)) {
              const f = fileFor(p.ref_url, st.refSelector);
              refShots.set(b.block_idx, { file: f, m: await shoot(ref.page, st.refSelector, path.join(dir, f)) });
            }
            const rs = refShots.get(b.block_idx)!;
            let tf: string | null = null, tm: Metrics | null = null;
            if (st.targetSelector) {
              tf = fileFor(rows[0].target_url!, st.targetSelector);
              tm = await shoot(tgt.page, st.targetSelector, path.join(dir, tf));
            }
            const issues = st.targetSelector ? compareMetrics(rs.m, tm) : ["Block missing in translated page"];
            ins.run(o.jobId, o.w.id, lang, p.ref_url, rows[0].target_url, b.block_idx, b.block_name, fs.existsSync(path.join(dir, rs.file)) ? `${rel}/${rs.file}` : null,
              tf && fs.existsSync(path.join(dir, tf)) ? `${rel}/${tf}` : null, JSON.stringify(rs.m), JSON.stringify(tm), issues.length ? "issue" : "ok", JSON.stringify(issues), nowIso());
          }
        } finally {
          await tgt.close();
        }
      }
    } finally {
      await ref.close();
    }
  }
}
