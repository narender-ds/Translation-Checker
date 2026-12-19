import { db, jparse, nowIso } from "./db";
import { getWebsite } from "./websites";
import { HostThrottle, fetchBuffer, sleep } from "./crawler/http";
import { loadRobots, type Robots } from "./crawler/robots";
import { loadSitemaps } from "./crawler/sitemap";
import { contentHash, extractPage } from "./crawler/extract";
import { probeImage } from "./crawler/images";
import { browserAvailable, closeBrowser, renderPage } from "./crawler/render";
import { baseLang, isInternal, langOfUrl, looksLikeAsset, normalizeUrl, passesFilters } from "./url";
import { buildMappings, loadMapPages, staticMappingEvidence } from "./mapping";
import { analyzeJob } from "./analysis/engine";
import { runVisual } from "./visual";
import { computeSummary } from "./stats";
import type { JobConfig, PageAlternate, Website } from "./types";

declare global {
  // eslint-disable-next-line no-var
  var __auditRunner: { controllers: Map<number, AbortController> } | undefined;
}
const state = (globalThis.__auditRunner ??= { controllers: new Map() });

const LOCALES = new Set("af ar bg bn ca cs da de el es et fa fi fr he hi hr hu id is it ja ko lt lv ms nl no pl pt ro ru sk sl sr sv th tr uk vi zh".split(" "));

export function defaultConfig(w: Website): JobConfig {
  return {
    languages: w.languages.map((l) => l.code), mode: "full", crawlDepth: w.crawl_depth, maxPages: w.max_pages, concurrency: w.concurrency,
    delayMs: w.delay_ms, renderMode: w.render_mode, incremental: true, checkImages: w.check_images, visual: false, visualMaxPages: 5, useAi: false,
  };
}

export function startAudit(websiteId: number, partial: Partial<JobConfig> = {}): number {
  const w = getWebsite(websiteId);
  if (!w) throw new Error("Website not found");
  const active = db().prepare("SELECT id FROM audit_jobs WHERE website_id=? AND status IN ('queued','running')").get(websiteId);
  if (active) throw new Error("An audit is already running for this website");
  const cfg: JobConfig = { ...defaultConfig(w), ...partial };
  const valid = new Set(w.languages.map((l) => l.code));
  cfg.languages = Array.from(new Set([w.default_lang, ...cfg.languages.filter((l) => valid.has(l))]));
  cfg.concurrency = Math.max(1, Math.min(16, cfg.concurrency));
  const r = db().prepare("INSERT INTO audit_jobs(website_id,mode,status,config,created_at) VALUES(?,?,?,?,?)").run(websiteId, cfg.mode, "queued", JSON.stringify(cfg), nowIso());
  const id = Number(r.lastInsertRowid);
  const ctrl = new AbortController();
  state.controllers.set(id, ctrl);
  // fire and forget – the HTTP request returns immediately, progress is polled from the DB
  setTimeout(() => {
    runJob(id, w, cfg, ctrl).finally(() => state.controllers.delete(id));
  }, 0);
  return id;
}

export function cancelAudit(jobId: number): boolean {
  const c = state.controllers.get(jobId);
  db().prepare("UPDATE audit_jobs SET cancel_requested=1 WHERE id=? AND status IN ('queued','running')").run(jobId);
  if (c) { c.abort(); return true; }
  return false;
}

function patch(jobId: number, p: Record<string, string | number | null>) {
  const keys = Object.keys(p);
  db().prepare(`UPDATE audit_jobs SET ${keys.map((k) => `${k}=@${k}`).join(",")} WHERE id=@id`).run({ ...p, id: jobId });
}
function logErr(jobId: number, websiteId: number, url: string | null, stage: string, message: string, status?: number | null) {
  db().prepare("INSERT INTO crawl_errors(job_id,website_id,url,stage,message,status_code,created_at) VALUES(?,?,?,?,?,?,?)").run(jobId, websiteId, url, stage, message.slice(0, 500), status ?? null, nowIso());
  console.warn(`[audit ${jobId}] ${stage}: ${url ?? ""} ${message}`);
}
const log = (jobId: number, m: string) => console.log(`[audit ${jobId}] ${m}`);

function mergeAlternates(a: PageAlternate[], b: PageAlternate[]): PageAlternate[] {
  const out = [...a];
  for (const x of b) if (!out.some((y) => y.url === x.url && y.lang === x.lang)) out.push(x);
  return out;
}

function upsertPage(w: Website, url: string, o: { depth: number; source: string; alternates?: PageAlternate[] }) {
  const d = db();
  const lang = langOfUrl(url, w.languages);
  d.prepare("INSERT OR IGNORE INTO pages(website_id,url,lang,depth,source,state) VALUES(?,?,?,?,?,'pending')").run(w.id, url, lang, o.depth, o.source);
  if (o.alternates?.length) {
    const row = d.prepare("SELECT id,alternates FROM pages WHERE website_id=? AND url=?").get(w.id, url) as { id: number; alternates: string | null };
    d.prepare("UPDATE pages SET alternates=? WHERE id=?").run(JSON.stringify(mergeAlternates(jparse(row.alternates, []), o.alternates)), row.id);
  }
}

async function runJob(jobId: number, w: Website, cfg: JobConfig, ctrl: AbortController) {
  const signal = ctrl.signal;
  const cancelled = () => signal.aborted;
  patch(jobId, { status: "running", started_at: nowIso(), phase: cfg.mode === "analyze" ? "mapping" : "discovering" });
  const throttle = new HostThrottle();
  try {
    let robots: Robots = (await loadRobots(w.base_url, signal));
    const delayMs = Math.max(cfg.delayMs, Math.min(10, robots.crawlDelaySec) * 1000);
    const limit = cfg.maxPages * cfg.languages.length;
    const langSet = new Set(cfg.languages);
    const defaultPrefix = w.languages.find((l) => l.code === w.default_lang)!.url_prefix;
    const defaultIsRoot = new URL(defaultPrefix).pathname.replace(/\/$/, "") === "";

    const accept = (url: string | null): url is string => {
      if (!url || !isInternal(url, w.base_url) || looksLikeAsset(url)) return false;
      if (!passesFilters(url, w.include_patterns, w.exclude_patterns)) return false;
      const l = langOfUrl(url, w.languages);
      if (!l || !langSet.has(l)) return false;
      if (defaultIsRoot && l === w.default_lang) {
        const seg = new URL(url).pathname.split("/").filter(Boolean)[0]?.toLowerCase().split("-")[0];
        if (seg && seg.length === 2 && LOCALES.has(seg) && !w.languages.some((x) => x.code === seg)) return false; // some other, unconfigured locale
      }
      return true;
    };

    // ---------------------------------------------------------------- discovery
    const queue: { url: string; depth: number }[] = [];
    const seen = new Set<string>();
    const enqueue = (url: string, depth: number, source: string, force = false, alternates?: PageAlternate[]) => {
      if (!accept(url)) return false;
      if (alternates?.length) upsertPage(w, url, { depth, source, alternates });
      if (seen.has(url)) return false;
      if (!force && seen.size >= limit) return false;
      seen.add(url);
      upsertPage(w, url, { depth, source });
      queue.push({ url, depth });
      return true;
    };

    let sitemapInfo: { url: string; kind: string; count: number; error?: string }[] = [];
    if (cfg.mode !== "analyze") {
      log(jobId, `discovering sitemaps for ${w.base_url}`);
      const origin = new URL(w.base_url).origin;
      const primary = [w.sitemap_url, ...robots.sitemaps].filter(Boolean) as string[];
      const guesses = [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`, ...w.languages.map((l) => new URL("sitemap.xml", l.url_prefix.endsWith("/") ? l.url_prefix : l.url_prefix + "/").toString())];
      let sm = await loadSitemaps(primary.length ? primary : guesses, { throttle, delayMs, signal });
      if (!sm.entries.length && primary.length) sm = await loadSitemaps(guesses, { throttle, delayMs, signal });
      sitemapInfo = sm.fetched;
      for (const f of sm.fetched) if (f.kind === "error") logErr(jobId, w.id, f.url, "sitemap", f.error || "failed");
      let n = 0;
      for (const e of sm.entries) {
        if (seen.size >= limit) break;
        const alts: PageAlternate[] = e.alternates.filter((a) => langSet.has(baseLang(a.lang)) || a.lang === "x-default").filter((a) => a.lang !== "x-default").map((a) => ({ lang: a.lang, url: a.url, via: "sitemap" as const }));
        if (enqueue(e.loc, 0, "sitemap", true, alts)) n++;
        // hreflang sets are symmetric by spec: every member also carries the full set
        for (const a of alts) enqueue(a.url, 0, "hreflang", true, alts);
      }
      // seeds: base URL and language roots
      enqueue(normalizeUrl(w.base_url)!, 0, "seed", true);
      for (const l of w.languages) if (langSet.has(l.code)) enqueue(normalizeUrl(l.url_prefix)!, 0, "seed", true);
      // configured static pages that no sitemap lists (their translated URLs differ from the English slug)
      for (const s of staticMappingEvidence(w)) { enqueue(s.ref_url, 0, "configured", true); if (s.target_url) enqueue(s.target_url, 0, "configured", true); }
      log(jobId, `sitemap: ${sm.entries.length} entries (${n} accepted), ${queue.length} URLs queued`);
    }
    if (cancelled()) return finish(jobId, "cancelled");

    if (cfg.mode === "discover") {
      const sum = { sitemaps: sitemapInfo, discovered: queue.length, byLang: Object.fromEntries(cfg.languages.map((c) => [c, queue.filter((q) => langOfUrl(q.url, w.languages) === c).length])) };
      patch(jobId, { discovered: queue.length, pending: queue.length, summary: JSON.stringify(sum) });
      return finish(jobId, "completed", { sitemaps: sitemapInfo });
    }

    // -------------------------------------------------------------------- crawl
    const counters = { discovered: queue.length, crawled: 0, failed: 0, blocks: 0 };
    let browserOk: boolean | null = null;
    const crawlLoop = async (opts: { followLinks: boolean }) => {
      let active = 0;
      const sync = (cur?: { url: string; lang: string | null }) =>
        patch(jobId, { discovered: counters.discovered, crawled: counters.crawled, failed: counters.failed, pending: queue.length + active, blocks: counters.blocks, ...(cur ? { current_url: cur.url, current_lang: cur.lang } : {}) });
      const worker = async () => {
        while (!cancelled()) {
          const item = queue.shift();
          if (!item) { if (active === 0) return; await sleep(40); continue; }
          active++;
          try {
            await crawlOne(item);
          } catch (e) {
            counters.failed++;
            logErr(jobId, w.id, item.url, "crawl", e instanceof Error ? e.message : String(e));
            db().prepare("UPDATE pages SET state='failed', error=?, fetched_at=? WHERE website_id=? AND url=?").run(String(e instanceof Error ? e.message : e).slice(0, 300), nowIso(), w.id, item.url);
          } finally {
            active--;
            counters.discovered = seen.size;
            sync();
          }
        }
      };
      const crawlOne = async (item: { url: string; depth: number }) => {
        const pageLang = langOfUrl(item.url, w.languages);
        sync({ url: item.url, lang: pageLang });
        const row = db().prepare("SELECT * FROM pages WHERE website_id=? AND url=?").get(w.id, item.url) as { id: number; state: string; etag: string | null; last_modified: string | null; block_count: number | null; alternates: string | null };
        if (!robots.allowed(item.url)) {
          db().prepare("UPDATE pages SET state='robots_blocked', error='Disallowed by robots.txt' WHERE id=?").run(row.id);
          logErr(jobId, w.id, item.url, "robots", "Disallowed by robots.txt");
          counters.failed++;
          return;
        }
        const cond: Record<string, string> = {};
        const canReuse = cfg.incremental && row.state === "crawled" && row.block_count !== null;
        if (canReuse && row.etag) cond["if-none-match"] = row.etag;
        if (canReuse && row.last_modified) cond["if-modified-since"] = row.last_modified;
        const res = await fetchBuffer(item.url, { throttle, delayMs, signal, headers: cond });
        if (res.notModified) {
          db().prepare("UPDATE pages SET fetched_at=?, crawl_job_id=? WHERE id=?").run(nowIso(), jobId, row.id);
          counters.crawled++;
          if (opts.followLinks) followStored(row.id, item.depth);
          return;
        }
        const ct = res.headers.get("content-type") || "";
        if (res.status >= 400) {
          db().prepare("UPDATE pages SET state='failed', status_code=?, error=?, fetched_at=?, crawl_job_id=? WHERE id=?").run(res.status, `HTTP ${res.status}`, nowIso(), jobId, row.id);
          logErr(jobId, w.id, item.url, "http", `HTTP ${res.status}`, res.status);
          counters.failed++;
          return;
        }
        if (!/html|xml/i.test(ct) && ct) {
          db().prepare("UPDATE pages SET state='skipped', status_code=?, error=? WHERE id=?").run(res.status, `Not HTML (${ct})`, row.id);
          return;
        }
        let html = res.body.toString("utf8");
        const m = /charset=([\w-]+)/i.exec(ct);
        if (m && !/utf-?8/i.test(m[1])) { try { html = new TextDecoder(m[1]).decode(res.body); } catch { /* keep utf8 */ } }
        let finalUrl = normalizeUrl(res.finalUrl) || item.url;
        const exOpts = { baseUrl: w.base_url, blockIdAttrs: w.block_id_attrs };
        let page = extractPage(html, finalUrl, exOpts);
        let rendered = 0;
        const thin = page.blocks.length < 2 && page.wordCount < 60;
        if (cfg.renderMode === "always" || (cfg.renderMode === "auto" && thin)) {
          if (browserOk === null) browserOk = await browserAvailable();
          if (browserOk) {
            try {
              const r = await renderPage(item.url);
              html = r.html;
              finalUrl = normalizeUrl(r.finalUrl) || finalUrl;
              page = extractPage(html, finalUrl, exOpts);
              rendered = 1;
            } catch (e) {
              logErr(jobId, w.id, item.url, "render", e instanceof Error ? e.message : String(e));
            }
          } else if (cfg.renderMode === "always" || thin) {
            logErr(jobId, w.id, item.url, "render", "Page looks JavaScript-rendered but Playwright Chromium is not installed (run: npx playwright install chromium)");
          }
        }
        const lang = pageLang || (w.languages.find((l) => baseLang(l.code) === baseLang(page.htmlLang))?.code ?? null);
        if (page.htmlLang && lang && baseLang(page.htmlLang) !== baseLang(lang))
          logErr(jobId, w.id, item.url, "lang-mismatch", `Page is under the ${lang.toUpperCase()} URL but declares <html lang="${page.htmlLang}">`);
        const hash = contentHash(page);
        const alts = mergeAlternates(jparse(row.alternates, []), page.alternates);
        db().transaction(() => {
          const d = db();
          d.prepare("DELETE FROM content_blocks WHERE page_id=?").run(row.id);
          d.prepare(`UPDATE pages SET lang=?,state='crawled',status_code=?,final_url=?,canonical=?,html_lang=?,title=?,meta_description=?,h1=?,headings=?,links=?,alternates=?,
            word_count=?,image_count=?,block_count=?,etag=?,last_modified=?,content_hash=?,rendered=?,fetched_at=?,crawl_job_id=?,error=NULL WHERE id=?`).run(
            lang, res.status, finalUrl, page.canonical, page.htmlLang, page.title, page.metaDescription, page.h1, JSON.stringify(page.headings), JSON.stringify(page.links.slice(0, 300)),
            JSON.stringify(alts), page.wordCount, page.imageCount, page.blocks.length, res.headers.get("etag"), res.headers.get("last-modified"), hash, rendered, nowIso(), jobId, row.id);
          const bi = d.prepare("INSERT INTO content_blocks(page_id,idx,block_key,bundle_id,name,type,selector,text_count,image_count,button_count,link_count) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
          const ei = d.prepare("INSERT INTO block_elements(block_id,idx,kind,tag,text,selector,attrs) VALUES(?,?,?,?,?,?,?)");
          for (const b of page.blocks) {
            const c = (k: string) => b.elements.filter((e) => e.kind === k).length;
            const id = Number(bi.run(row.id, b.idx, b.key, b.bundleId, b.name, b.type, b.selector, b.elements.length - c("image"), c("image"), c("button"), c("link")).lastInsertRowid);
            for (const e of b.elements) ei.run(id, e.idx, e.kind, e.tag, e.text, e.selector, JSON.stringify(e.attrs));
          }
        })();
        counters.crawled++;
        counters.blocks += page.blocks.length;

        // enqueue translated versions + internal links
        for (const a of page.alternates) if (langSet.has(baseLang(a.lang)) || !a.lang) enqueue(a.url, item.depth, "hreflang", true);
        if (opts.followLinks && item.depth < cfg.crawlDepth) for (const l of page.links) if (l.internal) enqueue(l.href, item.depth + 1, "link");

        // image checks (status + intrinsic size), cached across pages
        if (cfg.checkImages) {
          const urls = Array.from(new Set(page.blocks.flatMap((b) => b.elements.filter((e) => e.kind === "image").map((e) => String(e.attrs.src))))).slice(0, 40);
          let i = 0;
          const imgWorker = async () => {
            while (i < urls.length && !cancelled()) {
              const u = urls[i++];
              const r = await probeImage(u, { throttle, delayMs: 30, signal });
              if ((r.status && r.status >= 400) || (!r.status && r.error)) logErr(jobId, w.id, item.url, "image", `Broken image ${u} (${r.error})`, r.status);
            }
          };
          await Promise.all([imgWorker(), imgWorker(), imgWorker()]);
        }
      };
      const followStored = (pageId: number, depth: number) => {
        const r = db().prepare("SELECT links, alternates FROM pages WHERE id=?").get(pageId) as { links: string | null; alternates: string | null };
        for (const a of jparse<PageAlternate[]>(r.alternates, [])) if (langSet.has(baseLang(a.lang)) || !a.lang) enqueue(a.url, depth, "hreflang", true);
        if (depth < cfg.crawlDepth) for (const l of jparse<{ href: string; internal: boolean }[]>(r.links, [])) if (l.internal) enqueue(l.href, depth + 1, "link");
      };
      await Promise.all(Array.from({ length: cfg.concurrency }, () => worker()));
      sync();
    };

    if (cfg.mode === "full") {
      patch(jobId, { phase: "crawling", discovered: counters.discovered, pending: queue.length });
      log(jobId, `crawling ${queue.length} URLs, concurrency ${cfg.concurrency}, delay ${delayMs}ms`);
      await crawlLoop({ followLinks: true });
      if (cancelled()) return finish(jobId, "cancelled");
    }

    // ------------------------------------------------------------------ mapping
    const doMapping = () => {
      patch(jobId, { phase: "mapping", current_url: null });
      const manual = db().prepare("SELECT ref_url,lang,target_url FROM manual_mappings WHERE website_id=?").all(w.id) as { ref_url: string; lang: string; target_url: string | null }[];
      // manual (UI) mappings win over the website's configured static mappings
      const manualKeys = new Set(manual.map((x) => `${x.ref_url}|${x.lang}`));
      const evidence = [...manual, ...staticMappingEvidence(w).filter((x) => !manualKeys.has(`${x.ref_url}|${x.lang}`))];
      const rows = buildMappings(w, loadMapPages(w.id, w), evidence, cfg.languages);
      const d = db();
      d.transaction(() => {
        d.prepare("DELETE FROM page_language_mappings WHERE job_id=?").run(jobId);
        const ins = d.prepare("INSERT INTO page_language_mappings(website_id,job_id,ref_url,ref_page_id,lang,target_url,target_page_id,method,confidence,is_manual,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)");
        for (const r of rows) ins.run(w.id, jobId, r.refUrl, r.refPageId, r.lang, r.targetUrl, r.targetPageId, r.method, r.confidence, r.isManual ? 1 : 0, r.status, r.notes);
      })();
      return rows;
    };
    let mappings = doMapping();
    // targets chosen by hreflang / manual mapping that were never crawled (e.g. analysis-only re-runs)
    const uncrawled = mappings.filter((m) => m.targetUrl && !m.targetPageId).map((m) => m.targetUrl!).concat(
      mappings.filter((m) => m.targetPageId).map((m) => m.targetUrl!).filter((u) => (db().prepare("SELECT state FROM pages WHERE website_id=? AND url=?").get(w.id, u) as { state: string } | undefined)?.state === "pending"));
    if (uncrawled.length && !cancelled()) {
      patch(jobId, { phase: "crawling" });
      for (const u of uncrawled) { seen.delete(u); enqueue(u, 0, "mapping", true); }
      await crawlLoop({ followLinks: false });
      mappings = doMapping();
    }
    if (cancelled()) return finish(jobId, "cancelled");

    // ----------------------------------------------------------------- analysis
    patch(jobId, { phase: "analyzing", current_url: null });
    log(jobId, `analysing ${mappings.filter((m) => m.refPageId).length} page/language pairs`);
    await analyzeJob({ jobId, w, langs: cfg.languages.filter((l) => l !== w.default_lang), useAi: cfg.useAi, isCancelled: cancelled,
      onProgress: (blocks, info) => patch(jobId, { blocks, current_url: info.url, current_lang: info.lang }) });
    if (cancelled()) return finish(jobId, "cancelled");

    // ------------------------------------------------------------------- visual
    if (cfg.visual) {
      patch(jobId, { phase: "visual", current_url: null });
      try {
        await runVisual({ jobId, w, langs: cfg.languages.filter((l) => l !== w.default_lang), maxPages: cfg.visualMaxPages, isCancelled: cancelled,
          onProgress: (url, lang) => patch(jobId, { current_url: url, current_lang: lang }) });
      } catch (e) {
        logErr(jobId, w.id, null, "visual", e instanceof Error ? e.message : String(e));
      }
    }
    finish(jobId, cancelled() ? "cancelled" : "completed", { sitemaps: sitemapInfo });
  } catch (e) {
    if (signal.aborted) return finish(jobId, "cancelled");
    console.error(e);
    patch(jobId, { status: "failed", finished_at: nowIso(), error: e instanceof Error ? e.message : String(e), pending: 0 });
  } finally {
    await closeBrowser().catch(() => undefined);
  }
}

function finish(jobId: number, status: "completed" | "cancelled", extra: Record<string, unknown> = {}) {
  const job = db().prepare("SELECT website_id FROM audit_jobs WHERE id=?").get(jobId) as { website_id: number };
  let summary: unknown = null;
  try {
    summary = { ...computeSummary(job.website_id, jobId), ...extra };
  } catch (e) {
    console.error(e);
  }
  patch(jobId, { status, finished_at: nowIso(), phase: status === "completed" ? "done" : "cancelled", pending: 0, current_url: null, summary: summary ? JSON.stringify(summary) : null });
}
