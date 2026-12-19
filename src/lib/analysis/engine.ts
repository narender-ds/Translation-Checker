import { db, jparse, nowIso } from "../db";
import { cachedImage } from "../crawler/images";
import { alignSequences, lengthRatio, neutralOverlap } from "./align";
import { evaluateText } from "./translate";
import { createAiProvider, getAiSettings, type AiProvider } from "./ai";
import { normalizeText } from "./lang";
import type { TranslationStatus, Website } from "../types";

export interface LEl { id: number; idx: number; kind: string; tag: string; text: string; attrs: Record<string, string | number | null> }
export interface LBlock { id: number; idx: number; key: string; bundleId: string | null; name: string; type: string; selector: string; els: LEl[] }
export interface LPage { id: number; url: string; state: string; status_code: number | null; title: string; metaDescription: string; blocks: LBlock[] }

export function loadPage(pageId: number): LPage | null {
  const p = db().prepare("SELECT id,url,state,status_code,title,meta_description FROM pages WHERE id=?").get(pageId) as
    { id: number; url: string; state: string; status_code: number | null; title: string | null; meta_description: string | null } | undefined;
  if (!p) return null;
  const blocks = (db().prepare("SELECT id,idx,block_key,bundle_id,name,type,selector FROM content_blocks WHERE page_id=? ORDER BY idx").all(pageId) as
    { id: number; idx: number; block_key: string; bundle_id: string | null; name: string; type: string; selector: string }[]).map((b) => ({ id: b.id, idx: b.idx, key: b.block_key, bundleId: b.bundle_id, name: b.name, type: b.type, selector: b.selector, els: [] as LEl[] }));
  const byId = new Map(blocks.map((b) => [b.id, b]));
  for (const e of db().prepare("SELECT e.id,e.block_id,e.idx,e.kind,e.tag,e.text,e.attrs FROM block_elements e JOIN content_blocks b ON b.id=e.block_id WHERE b.page_id=? ORDER BY e.block_id,e.idx").iterate(pageId) as Iterable<
    { id: number; block_id: number; idx: number; kind: string; tag: string; text: string; attrs: string }>) {
    byId.get(e.block_id)?.els.push({ id: e.id, idx: e.idx, kind: e.kind, tag: e.tag, text: e.text || "", attrs: jparse(e.attrs, {}) });
  }
  return { id: p.id, url: p.url, state: p.state, status_code: p.status_code, title: p.title || "", metaDescription: p.meta_description || "", blocks };
}

/** Block status derived from the (effective) statuses of its elements. */
export function aggregateStatus(statuses: TranslationStatus[]): TranslationStatus {
  const c = (s: TranslationStatus) => statuses.filter((x) => x === s).length;
  const T = c("Translated"), N = c("Not Translated"), P = c("Partially Translated"), M = c("Missing"), R = c("Needs Review");
  if (T + N + P + M + R === 0) return "Not Applicable";
  if (N + P + M + R === 0) return "Translated";
  if (P > 0) return "Partially Translated";
  if (T === 0 && R === 0 && M > 0 && N === 0) return "Missing";
  if (T === 0 && N > 0 && M === 0 && R === 0) return "Not Translated";
  if (T === 0 && R > 0 && N === 0 && M === 0) return "Needs Review";
  if (N + M > 0) return "Partially Translated";
  return "Needs Review";
}

const KIND_LABEL: Record<string, string> = {
  heading: "Heading", paragraph: "Description", list_item: "List item", button: "Button label", link: "Link text",
  label: "Form label / placeholder", caption: "Caption", image: "Image", image_alt: "Image alt text", meta: "Meta",
};

interface Row {
  level: "page" | "block" | "element";
  key: string; blockRefId?: number | null; blockTargetId?: number | null; blockIdx: number | null; blockKey: string | null; bundleId?: string | null; blockName: string | null; blockType: string | null;
  elementIdx?: number | null; elementKind: string | null; elementName: string | null; refText: string | null; targetText: string | null;
  refAttrs?: unknown; targetAttrs?: unknown; status: TranslationStatus; confidence: number; detectedLang?: string | null; reason: string; structure?: unknown;
}

interface Ctx {
  jobId: number; w: Website; lang: string; refPage: LPage; targetPage: LPage | null; overrides: Map<string, { status: string; note: string | null }>;
  ai: AiProvider | null; aiBudget: { left: number }; useAi: boolean; sharedTerms: string[];
}

const ins = () =>
  db().prepare(`INSERT INTO translation_results(job_id,website_id,lang,ref_page_id,target_page_id,ref_url,target_url,level,result_key,block_ref_id,block_target_id,block_idx,block_key,bundle_id,block_name,block_type,
    element_idx,element_kind,element_name,ref_text,target_text,ref_attrs,target_attrs,status,manual_status,manual_note,confidence,detected_lang,reason,structure,created_at)
    VALUES(@job_id,@website_id,@lang,@ref_page_id,@target_page_id,@ref_url,@target_url,@level,@result_key,@block_ref_id,@block_target_id,@block_idx,@block_key,@bundle_id,@block_name,@block_type,
    @element_idx,@element_kind,@element_name,@ref_text,@target_text,@ref_attrs,@target_attrs,@status,@manual_status,@manual_note,@confidence,@detected_lang,@reason,@structure,@created_at)`);

function save(ctx: Ctx, rows: Row[]) {
  const stmt = ins();
  const t = nowIso();
  db().transaction(() => {
    for (const r of rows) {
      const key = `${ctx.refPage.url}|${ctx.lang}|${r.key}`;
      const ov = ctx.overrides.get(key);
      stmt.run({
        job_id: ctx.jobId, website_id: ctx.w.id, lang: ctx.lang, ref_page_id: ctx.refPage.id, target_page_id: ctx.targetPage?.id ?? null,
        ref_url: ctx.refPage.url, target_url: ctx.targetPage?.url ?? null, level: r.level, result_key: key,
        block_ref_id: r.blockRefId ?? null, block_target_id: r.blockTargetId ?? null, block_idx: r.blockIdx, block_key: r.blockKey, bundle_id: r.bundleId ?? null, block_name: r.blockName, block_type: r.blockType,
        element_idx: r.elementIdx ?? null, element_kind: r.elementKind, element_name: r.elementName, ref_text: r.refText, target_text: r.targetText,
        ref_attrs: r.refAttrs ? JSON.stringify(r.refAttrs) : null, target_attrs: r.targetAttrs ? JSON.stringify(r.targetAttrs) : null,
        status: r.status, manual_status: ov?.status ?? null, manual_note: ov?.note ?? null, confidence: r.confidence, detected_lang: r.detectedLang ?? null,
        reason: r.reason, structure: r.structure ? JSON.stringify(r.structure) : null, created_at: t,
      });
    }
  })();
}

const TEXT_KINDS = new Set(["heading", "paragraph", "list_item", "button", "link", "label", "caption"]);
const TEXTLIKE = new Set(["heading", "paragraph", "list_item", "caption"]);

function blockScore(a: LBlock, b: LBlock, i: number, n: number, j: number, m: number): number {
  let s = 0;
  const baseKey = (k: string) => k.replace(/#\d+$/, "");
  if (a.type === b.type) s += 0.3;
  else if (new Set(["text", "media-text", "cta"]).has(a.type) && new Set(["text", "media-text", "cta"]).has(b.type)) s += 0.15;
  if (baseKey(a.key) === baseKey(b.key) && !/^(text|media-text|cta|grid|hero)$/.test(baseKey(a.key))) s += 0.35;
  const ae = a.els.length, be = b.els.length;
  s += 0.15 * (Math.max(ae, be) ? Math.min(ae, be) / Math.max(ae, be) : 1);
  const ai = a.els.filter((e) => e.kind === "image"), bi = b.els.filter((e) => e.kind === "image");
  s += 0.1 * (Math.max(ai.length, bi.length) ? Math.min(ai.length, bi.length) / Math.max(ai.length, bi.length) : 1);
  const stems = (els: LEl[]) => new Set(els.map((e) => String(e.attrs.src || "").split("/").pop()?.toLowerCase().replace(/\.\w+$/, "") || "").filter(Boolean));
  const sa = stems(ai), sb = stems(bi);
  if (sa.size && sb.size) { let k = 0; for (const x of sa) if (sb.has(x)) k++; s += 0.25 * (k / Math.max(sa.size, sb.size)); }
  s += 0.1 * (1 - Math.abs(i / Math.max(1, n) - j / Math.max(1, m)));
  s += 0.2 * neutralOverlap(a.els.map((e) => e.text).join(" "), b.els.map((e) => e.text).join(" "));
  return s;
}

function elScore(a: LEl, b: LEl): number {
  if (a.kind !== b.kind) {
    if (TEXTLIKE.has(a.kind) && TEXTLIKE.has(b.kind)) return 0.2 + 0.3 * lengthRatio(a.text, b.text) + 0.4 * neutralOverlap(a.text, b.text) - 0.1;
    return -1;
  }
  return 0.5 + 0.3 * lengthRatio(a.text, b.text) + 0.4 * neutralOverlap(a.text, b.text) + (a.tag === b.tag ? 0.1 : 0);
}

function dims(e: LEl) {
  const c = cachedImage(String(e.attrs.src || ""));
  const w = c?.width ?? (e.attrs.width as number | null) ?? null;
  const h = c?.height ?? (e.attrs.height as number | null) ?? null;
  return { w, h, status: c?.status ?? null, error: c?.error ?? null, ratio: w && h ? w / h : null };
}

async function judge(ctx: Ctx, ref: string, target: string, kind: string) {
  const res = evaluateText(ref, target, { refLang: ctx.w.default_lang, targetLang: ctx.lang, brandTerms: [...ctx.w.brand_terms, ctx.w.name], kind, sharedTerms: ctx.sharedTerms });
  if (res.status === "Needs Review" && ctx.ai && ctx.useAi && ctx.aiBudget.left > 0) {
    ctx.aiBudget.left--;
    try {
      const v = await ctx.ai.evaluate({ ref, target, refLang: ctx.w.default_lang, targetLang: ctx.lang, kind });
      return { ...res, status: v.status, confidence: v.confidence, reason: v.reason };
    } catch (e) {
      return { ...res, reason: res.reason + ` (AI check failed: ${e instanceof Error ? e.message : e})` };
    }
  }
  return res;
}

const effective = (ctx: Ctx, key: string, status: TranslationStatus): TranslationStatus => (ctx.overrides.get(`${ctx.refPage.url}|${ctx.lang}|${key}`)?.status as TranslationStatus) || status;

async function compareBlock(ctx: Ctx, rb: LBlock, tb: LBlock, extra: { reordered: boolean }): Promise<Row[]> {
  const rows: Row[] = [];
  const common = { blockRefId: rb.id, blockTargetId: tb.id, blockIdx: rb.idx, blockKey: rb.key, bundleId: rb.bundleId, blockName: rb.name, blockType: rb.type };
  const refText = rb.els.filter((e) => TEXT_KINDS.has(e.kind));
  const tgtText = tb.els.filter((e) => TEXT_KINDS.has(e.kind));
  const pairs = alignSequences(refText.length, tgtText.length, (i, j) => elScore(refText[i], tgtText[j]), -0.35, 0.3);
  const ordinals = new Map<string, number>();
  const kindTotals = new Map<string, number>();
  for (const e of refText) kindTotals.set(e.kind, (kindTotals.get(e.kind) || 0) + 1);
  const statuses: TranslationStatus[] = [];
  let missing = 0, extras = 0;
  for (const [i, j] of pairs) {
    if (i === null) { extras++; continue; }
    const r = refText[i];
    const n = (ordinals.get(r.kind) || 0) + 1;
    ordinals.set(r.kind, n);
    const key = `${rb.key}|${r.kind}#${n - 1}`;
    const label = (KIND_LABEL[r.kind] || r.kind) + ((kindTotals.get(r.kind) || 0) > 1 ? ` ${n}` : "");
    const t = j === null ? null : tgtText[j];
    let res: { status: TranslationStatus; confidence: number; reason: string; detectedLang?: string | null };
    if (!t) { res = { status: "Missing", confidence: 0.85, reason: "No corresponding element found in the translated block" }; missing++; }
    else res = await judge(ctx, r.text, t.text, r.kind);
    rows.push({ level: "element", key, ...common, elementIdx: r.idx, elementKind: r.kind, elementName: label, refText: r.text, targetText: t?.text ?? null, refAttrs: r.kind === "link" || r.kind === "button" ? { href: r.attrs.href } : undefined, targetAttrs: t && (r.kind === "link" || r.kind === "button") ? { href: t.attrs.href } : undefined, ...res });
    statuses.push(effective(ctx, key, res.status));
  }

  // images: pairwise by order
  const ri = rb.els.filter((e) => e.kind === "image");
  const ti = tb.els.filter((e) => e.kind === "image");
  const imgIssues: string[] = [];
  for (const [k, r] of ri.entries()) {
    const t = ti[k] ?? null;
    const key = `${rb.key}|image#${k}`;
    const rd = dims(r);
    const refAttrs = { src: r.attrs.src, alt: r.attrs.alt, width: rd.w, height: rd.h };
    if (!t) {
      rows.push({ level: "element", key, ...common, elementIdx: r.idx, elementKind: "image", elementName: `Image ${k + 1}`, refText: String(r.attrs.src), targetText: null, refAttrs, status: "Missing", confidence: 0.85, reason: "Image is present in the reference block but absent in the translated block" });
      statuses.push(effective(ctx, key, "Missing"));
      imgIssues.push(`Image ${k + 1} missing`);
      continue;
    }
    const td = dims(t);
    const targetAttrs = { src: t.attrs.src, alt: t.attrs.alt, width: td.w, height: td.h, httpStatus: td.status };
    let status: TranslationStatus = "Not Applicable";
    let reason = r.attrs.src === t.attrs.src ? "Same image asset used in both languages" : "Different (possibly localised) image asset – not treated as an error";
    let conf = 0.8;
    if (td.status && td.status >= 400) { status = "Missing"; reason = `Translated image URL is broken (HTTP ${td.status})`; conf = 0.95; imgIssues.push(`Image ${k + 1} broken`); }
    else if (td.error && !td.status) { reason += ` (could not verify: ${td.error})`; }
    else if (rd.ratio && td.ratio && Math.abs(rd.ratio - td.ratio) / rd.ratio > 0.2) {
      status = "Needs Review"; conf = 0.6; reason = `Aspect ratio differs (${rd.w}×${rd.h} vs ${td.w}×${td.h}); the image may be a different crop or the wrong asset`; imgIssues.push(`Image ${k + 1} aspect ratio differs`);
    }
    rows.push({ level: "element", key, ...common, elementIdx: r.idx, elementKind: "image", elementName: `Image ${k + 1}`, refText: String(r.attrs.src), targetText: String(t.attrs.src), refAttrs, targetAttrs, status, confidence: conf, reason });
    statuses.push(effective(ctx, key, status === "Not Applicable" ? "Not Applicable" : status));

    // alt text
    const refAlt = String(r.attrs.alt || "");
    if (refAlt.trim() && !r.attrs.decorative) {
      const akey = `${rb.key}|image_alt#${k}`;
      const tAlt = String(t.attrs.alt || "");
      const res = tAlt.trim() ? await judge(ctx, refAlt, tAlt, "image") : { status: "Missing" as TranslationStatus, confidence: 0.85, reason: "Translated image has no alt text", detectedLang: null };
      rows.push({ level: "element", key: akey, ...common, elementIdx: r.idx, elementKind: "image_alt", elementName: `Image ${k + 1} alt text`, refText: refAlt, targetText: tAlt || null, ...res });
      statuses.push(effective(ctx, akey, res.status));
    }
  }

  // structure comparison (never flags text length differences)
  const cnt = (els: LEl[], k: string) => els.filter((e) => e.kind === k).length;
  const rc = { text: refText.length, images: ri.length, buttons: cnt(rb.els, "button"), links: cnt(rb.els, "link"), headings: cnt(rb.els, "heading") };
  const tc = { text: tgtText.length, images: ti.length, buttons: cnt(tb.els, "button"), links: cnt(tb.els, "link"), headings: cnt(tb.els, "heading") };
  const issues: string[] = [...imgIssues];
  if (rb.type !== tb.type) issues.push(`Block type differs (${rb.type} → ${tb.type})`);
  if (rc.images !== tc.images) issues.push(`Image count differs (${rc.images} → ${tc.images})`);
  if (rc.buttons !== tc.buttons) issues.push(`Button count differs (${rc.buttons} → ${tc.buttons})`);
  if (Math.abs(rc.links - tc.links) >= 3 && Math.abs(rc.links - tc.links) / Math.max(rc.links, tc.links) > 0.3) issues.push(`Link count differs (${rc.links} → ${tc.links})`);
  if (rc.headings !== tc.headings) issues.push(`Heading count differs (${rc.headings} → ${tc.headings})`);
  if (Math.abs(rc.text - tc.text) >= 2 && Math.abs(rc.text - tc.text) / Math.max(rc.text, tc.text) > 0.3) issues.push(`Text element count differs (${rc.text} → ${tc.text})`);
  if (missing) issues.push(`${missing} element(s) missing in translation`);
  if (extras) issues.push(`${extras} unexpected additional element(s) in translation`);
  const hl = (b: LBlock) => b.els.filter((e) => e.kind === "heading").map((e) => e.attrs.level ?? e.tag).join(",");
  if (hl(rb) !== hl(tb) && rc.headings === tc.headings && rc.headings > 0) issues.push("Heading hierarchy differs");
  if (extra.reordered) issues.push("Block order differs from the reference page");

  const status = aggregateStatus(statuses);
  const head = rb.els.find((e) => e.kind === "heading")?.text || rb.els.find((e) => TEXT_KINDS.has(e.kind))?.text || "";
  const theadT = tb.els.find((e) => e.kind === "heading")?.text || tb.els.find((e) => TEXT_KINDS.has(e.kind))?.text || "";
  const counts = (s: TranslationStatus) => statuses.filter((x) => x === s).length;
  rows.unshift({
    level: "block", key: `${rb.key}|block`, ...common, elementKind: "block", elementName: "Whole block", refText: head, targetText: theadT,
    status, confidence: 0.8, reason: `${statuses.length} elements checked: ${counts("Translated")} translated, ${counts("Not Translated")} not translated, ${counts("Partially Translated")} partial, ${counts("Missing")} missing, ${counts("Needs Review")} need review`,
    structure: { ref: rc, target: tc, issues, reordered: extra.reordered, targetBlockName: tb.name, targetSelector: tb.selector, refSelector: rb.selector },
  });
  return rows;
}

export interface AnalyzeOptions { jobId: number; w: Website; langs: string[]; useAi: boolean; onProgress?: (blocksDone: number, info: { url: string; lang: string }) => void; isCancelled?: () => boolean }

export async function analyzeJob(o: AnalyzeOptions) {
  const d = db();
  const { w, jobId } = o;
  const overrides = new Map<string, { status: string; note: string | null }>();
  for (const r of d.prepare("SELECT result_key,status,note FROM manual_overrides WHERE website_id=?").all(w.id) as { result_key: string; status: string; note: string | null }[]) overrides.set(r.result_key, r);
  const aiSettings = getAiSettings();
  const ai = o.useAi ? createAiProvider(aiSettings) : null;
  const aiBudget = { left: aiSettings.maxCalls };
  const sharedTerms: string[] = [];
  d.prepare("DELETE FROM translation_results WHERE job_id=?").run(jobId);

  const maps = d.prepare("SELECT * FROM page_language_mappings WHERE job_id=? AND ref_page_id IS NOT NULL ORDER BY ref_url, lang").all(jobId) as
    { ref_url: string; ref_page_id: number; lang: string; target_url: string | null; target_page_id: number | null; status: string; method: string; notes: string | null }[];
  const refCache = new Map<number, LPage | null>();
  let blocksDone = 0;

  for (const m of maps) {
    if (o.isCancelled?.()) return;
    if (!o.langs.includes(m.lang)) continue;
    if (!refCache.has(m.ref_page_id)) { refCache.clear(); refCache.set(m.ref_page_id, loadPage(m.ref_page_id)); }
    const refPage = refCache.get(m.ref_page_id);
    if (!refPage || refPage.state !== "crawled") continue;
    o.onProgress?.(blocksDone, { url: refPage.url, lang: m.lang });

    const base: Ctx = { jobId, w, lang: m.lang, refPage, targetPage: null, overrides, ai, aiBudget, useAi: o.useAi, sharedTerms };
    const pageRow = (status: TranslationStatus, reason: string, conf = 0.9): Row => ({ level: "page", key: "page", blockIdx: null, blockKey: null, bundleId: [...new Set(refPage.blocks.map((b) => b.bundleId).filter(Boolean))].join(", ") || null, blockName: "(Entire page)", blockType: "page", elementKind: "page", elementName: "Page", refText: refPage.title || refPage.url, targetText: m.target_url, status, confidence: conf, reason });

    if (m.status === "missing") { save(base, [pageRow("Missing", m.notes || "No translated version of this page was found")]); continue; }
    const targetPage = m.target_page_id ? loadPage(m.target_page_id) : null;
    base.targetPage = targetPage;
    if (!targetPage || targetPage.state !== "crawled") {
      const code = targetPage?.status_code;
      save(base, [pageRow(code && code >= 400 ? "Missing" : "Needs Review", code && code >= 400 ? `Translated page returns HTTP ${code}` : "Translated page could not be crawled (not fetched or failed) – re-run the audit", 0.7)]);
      continue;
    }

    const rows: Row[] = [];
    // page metadata
    const metas: [string, string, string, string][] = [["Page title", "title", refPage.title, targetPage.title], ["Meta description", "meta", refPage.metaDescription, targetPage.metaDescription]];
    for (const [name, k, rt, tt] of metas) {
      if (!rt.trim()) continue;
      const res = tt.trim() ? await judge(base, rt, tt, "meta") : { status: "Missing" as TranslationStatus, confidence: 0.9, reason: `${name} is empty on the translated page`, detectedLang: null };
      rows.push({ level: "element", key: `meta|${k}`, blockIdx: -1, blockKey: "meta", blockName: "Page Metadata", blockType: "meta", elementIdx: k === "title" ? 0 : 1, elementKind: "meta", elementName: name, refText: rt, targetText: tt || null, ...res });
    }
    const metaStatuses = rows.map((r) => effective(base, r.key, r.status));
    rows.unshift({ level: "block", key: "meta|block", blockIdx: -1, blockKey: "meta", blockName: "Page Metadata", blockType: "meta", elementKind: "block", elementName: "Whole block", refText: refPage.title, targetText: targetPage.title, status: aggregateStatus(metaStatuses), confidence: 0.8, reason: "Page title and meta description", structure: { issues: [] } });
    save(base, rows);

    // blocks
    const R = refPage.blocks, T = targetPage.blocks;
    const pairs = alignSequences(R.length, T.length, (i, j) => blockScore(R[i], T[j], i, R.length, j, T.length), -0.3, 0.55);
    const usedT = new Set<number>();
    const matched = new Map<number, { t: number; reordered: boolean }>();
    for (const [i, j] of pairs) if (i !== null && j !== null) { matched.set(i, { t: j, reordered: false }); usedT.add(j); }
    for (let i = 0; i < R.length; i++) {
      if (matched.has(i)) continue;
      let best = -1, bj = -1;
      for (let j = 0; j < T.length; j++) {
        if (usedT.has(j)) continue;
        const s = blockScore(R[i], T[j], i, R.length, j, T.length);
        if (s > best) { best = s; bj = j; }
      }
      if (best >= 0.75 && bj >= 0) { matched.set(i, { t: bj, reordered: true }); usedT.add(bj); }
    }
    for (let i = 0; i < R.length; i++) {
      if (o.isCancelled?.()) return;
      const rb = R[i];
      const mt = matched.get(i);
      if (!mt) {
        save(base, [{ level: "block", key: `${rb.key}|block`, blockRefId: rb.id, blockIdx: rb.idx, blockKey: rb.key, bundleId: rb.bundleId, blockName: rb.name, blockType: rb.type, elementKind: "block", elementName: "Whole block", refText: rb.els.find((e) => e.kind === "heading")?.text || rb.els[0]?.text || "", targetText: null, status: "Missing", confidence: 0.75, reason: "No corresponding block was found in the translated page", structure: { ref: { elements: rb.els.length }, issues: ["Block missing in translated page"], refSelector: rb.selector } }]);
      } else {
        save(base, await compareBlock(base, rb, T[mt.t], { reordered: mt.reordered }));
      }
      blocksDone++;
      o.onProgress?.(blocksDone, { url: refPage.url, lang: m.lang });
    }
    // extra blocks (informational)
    const extraRows: Row[] = [];
    T.forEach((tb, j) => {
      if (usedT.has(j)) return;
      extraRows.push({ level: "block", key: `extra:${tb.key}|block`, blockTargetId: tb.id, blockIdx: 1000 + tb.idx, blockKey: `extra:${tb.key}`, bundleId: tb.bundleId, blockName: tb.name, blockType: tb.type, elementKind: "block", elementName: "Unexpected block", refText: null, targetText: tb.els.find((e) => e.kind === "heading")?.text || tb.els[0]?.text || "", status: "Not Applicable", confidence: 0.5, reason: "Block exists only in the translated page (not in the reference)", structure: { extra: true, issues: ["Unexpected additional block in translated page"], targetSelector: tb.selector } });
    });
    if (extraRows.length) save(base, extraRows.slice(0, 30));
  }
}

/** Recompute a block's aggregate status after a manual correction to one of its elements. */
export function recomputeBlock(jobId: number, refUrl: string, lang: string, blockKey: string) {
  const d = db();
  const els = d.prepare("SELECT COALESCE(manual_status,status) s FROM translation_results WHERE job_id=? AND ref_url=? AND lang=? AND block_key=? AND level='element'").all(jobId, refUrl, lang, blockKey) as { s: TranslationStatus }[];
  if (!els.length) return;
  d.prepare("UPDATE translation_results SET status=? WHERE job_id=? AND ref_url=? AND lang=? AND block_key=? AND level='block'").run(aggregateStatus(els.map((e) => e.s)), jobId, refUrl, lang, blockKey);
}
export { normalizeText };
