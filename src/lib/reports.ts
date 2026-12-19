import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { db, jparse, nowIso } from "./db";
import { getWebsite } from "./websites";
import { computeSummary, EFF } from "./stats";

export type ReportType = "website" | "language" | "page" | "block" | "missing" | "issues" | "visual" | "diff";
export type ReportFormat = "csv" | "xlsx" | "pdf";
export const REPORT_TYPES: { type: ReportType; title: string; description: string }[] = [
  { type: "website", title: "Website translation report", description: "Per-language pages, blocks and completion for the website, with a plain-language summary." },
  { type: "language", title: "Language-wise completion report", description: "Completion per language and block type (hero, form, footer, …)." },
  { type: "page", title: "Page-wise translation report", description: "One row per page and language: mapped URL, mapping method, block status counts." },
  { type: "block", title: "Block-wise translation report", description: "Every analysed block with status, structure issues and the reference/translated text." },
  { type: "missing", title: "Missing translation report", description: "Pages, blocks and elements that are entirely absent in a language." },
  { type: "issues", title: "Untranslated content report", description: "Every element that is Not Translated, Partially Translated or Missing, with the exact page URL, block and content." },
  { type: "visual", title: "Visual difference report", description: "Layout differences found by the visual comparison (columns, image position, blank sections…)." },
  { type: "diff", title: "Audit history comparison", description: "Issues fixed / introduced / unchanged between two audits (pass compare job)." },
];

export interface ReportData { title: string; filename: string; summary: string[]; columns: string[]; rows: (string | number | null)[][]; statusCol?: number }

const short = (s: string | null | undefined, n = 400) => (s ? (s.length > n ? s.slice(0, n - 1) + "…" : s) : "");
const issueIn = `${EFF} IN ('Not Translated','Partially Translated','Missing')`;

export function buildReport(type: ReportType, websiteId: number, jobId: number, compareJobId?: number): ReportData {
  const d = db();
  const w = getWebsite(websiteId)!;
  const job = d.prepare("SELECT * FROM audit_jobs WHERE id=?").get(jobId) as { id: number; finished_at: string | null; created_at: string };
  const when = (job.finished_at || job.created_at).slice(0, 19).replace("T", " ");
  const sum = computeSummary(websiteId, jobId);
  const targets = sum.languages.filter((l) => !l.isDefault);
  const base = `${w.name.replace(/\W+/g, "_")}_${type}_audit${jobId}`;
  const head = `Website: ${w.name} (${w.base_url}) — Audit #${jobId}, ${when}`;

  switch (type) {
    case "website": {
      const lines = [head, `Total pages: ${sum.referencePages}`, `Overall translation completion: ${sum.completion}%`, ""];
      for (const l of targets) {
        lines.push(`${l.name}: ${l.pageCoverage}% of pages available, ${l.completion}% of blocks fully translated`);
        if (l.missingPages) lines.push(`  • ${l.missingPages} pages missing in ${l.name}`);
        if (l.notTranslated) lines.push(`  • ${l.notTranslated} untranslated blocks in ${l.name}`);
        if (l.partial) lines.push(`  • ${l.partial} partially translated blocks in ${l.name}`);
        if (l.missingBlocks) lines.push(`  • ${l.missingBlocks} missing blocks in ${l.name}`);
        if (l.review) lines.push(`  • ${l.review} blocks need manual review in ${l.name}`);
      }
      return {
        title: "Website translation report", filename: base, summary: lines,
        columns: ["Website", "Language", "Pages", "Pages available", "Pages missing", "Page coverage %", "Blocks analysed", "Translated", "Partially translated", "Not translated", "Missing", "Needs review", "Completion %"],
        rows: sum.languages.map((l) => [w.name, `${l.name} (${l.lang})`, l.pages, l.available, l.missingPages, l.pageCoverage, l.blocks, l.translated, l.partial, l.notTranslated, l.missingBlocks, l.review, l.completion]),
      };
    }
    case "language": {
      const rows = d.prepare(
        `SELECT lang, COALESCE(block_type,'') bt, ${EFF} s, COUNT(*) c FROM translation_results WHERE job_id=? AND level='block' AND block_idx>=0 AND block_idx<1000 GROUP BY lang,bt,s ORDER BY lang,bt`).all(jobId) as { lang: string; bt: string; s: string; c: number }[];
      const m = new Map<string, Record<string, number>>();
      for (const r of rows) { const k = `${r.lang}|${r.bt}`; const o = m.get(k) || {}; o[r.s] = r.c; m.set(k, o); }
      const out: (string | number)[][] = [];
      for (const [k, o] of m) {
        const [lang, bt] = k.split("|");
        const g = (s: string) => o[s] || 0;
        const app = g("Translated") + g("Partially Translated") + g("Not Translated") + g("Missing") + g("Needs Review");
        out.push([lang, bt, app, g("Translated"), g("Partially Translated"), g("Not Translated"), g("Missing"), g("Needs Review"), app ? Math.round((g("Translated") / app) * 1000) / 10 : 100]);
      }
      return { title: "Language-wise completion report", filename: base, summary: [head, ...targets.map((l) => `${l.name}: ${l.completion}% block completion, ${l.elementCompletion}% element completion`)], columns: ["Language", "Block type", "Blocks", "Translated", "Partially translated", "Not translated", "Missing", "Needs review", "Completion %"], rows: out };
    }
    case "page": {
      const rows = d.prepare(
        `SELECT m.ref_url, m.lang, m.target_url, m.method, m.confidence, m.status mstatus,
           (SELECT COUNT(*) FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.level='block' AND t.block_idx>=0 AND t.block_idx<1000) blocks,
           (SELECT COUNT(*) FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.level='block' AND t.block_idx>=0 AND t.block_idx<1000 AND COALESCE(t.manual_status,t.status)='Translated') tr,
           (SELECT COUNT(*) FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.level='block' AND t.block_idx>=0 AND t.block_idx<1000 AND COALESCE(t.manual_status,t.status)='Partially Translated') pt,
           (SELECT COUNT(*) FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.level='block' AND t.block_idx>=0 AND t.block_idx<1000 AND COALESCE(t.manual_status,t.status)='Not Translated') nt,
           (SELECT COUNT(*) FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.level='block' AND t.block_idx>=0 AND t.block_idx<1000 AND COALESCE(t.manual_status,t.status)='Missing') ms,
           (SELECT COUNT(*) FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.level='block' AND t.block_idx>=0 AND t.block_idx<1000 AND COALESCE(t.manual_status,t.status)='Needs Review') rv,
           (SELECT GROUP_CONCAT(t.bundle_id,', ') FROM translation_results t WHERE t.job_id=m.job_id AND t.ref_url=m.ref_url AND t.lang=m.lang AND t.bundle_id IS NOT NULL AND (t.level='page' OR (t.level='block' AND t.block_idx>=0 AND t.block_idx<1000)) AND COALESCE(t.manual_status,t.status) IN ('Not Translated','Partially Translated','Missing')) bundles
         FROM page_language_mappings m WHERE m.job_id=? AND m.ref_url IS NOT NULL ORDER BY m.ref_url, m.lang`).all(jobId) as Record<string, string | number | null>[];
      const out = rows.map((r) => {
        const pageStatus = r.mstatus === "missing" ? "Missing" : Number(r.nt) + Number(r.pt) + Number(r.ms) > 0 ? "Has issues" : Number(r.rv) > 0 ? "Needs Review" : "OK";
        const bundles = [...new Set(String(r.bundles ?? "").split(/,\s*/).filter(Boolean))].join(", ");
        return [r.ref_url, r.lang, r.target_url, r.method, r.confidence === null ? null : Math.round(Number(r.confidence) * 100) / 100, r.mstatus, r.blocks, r.tr, r.pt, r.nt, r.ms, r.rv, pageStatus, bundles];
      });
      return { title: "Page-wise translation report", filename: base, summary: [head, `${sum.referencePages} reference pages`, `${sum.pagesMissingLanguage} pages missing at least one language version`], columns: ["Reference page URL", "Language", "Translated page URL", "Mapping method", "Mapping confidence", "Mapping status", "Blocks", "Translated", "Partially translated", "Not translated", "Missing", "Needs review", "Page status", "Untranslated bundle IDs"], rows: out as (string | number | null)[][], statusCol: 12 };
    }
    case "block": {
      const rows = d.prepare(`SELECT ref_url,target_url,lang,block_idx,bundle_id,block_name,block_type,${EFF} s,confidence,reason,structure,ref_text,target_text FROM translation_results WHERE job_id=? AND level='block' AND block_idx<1000 ORDER BY ref_url,lang,block_idx`).all(jobId) as Record<string, string | number | null>[];
      return { title: "Block-wise translation report", filename: base, summary: [head, `${rows.length} blocks analysed`], columns: ["Page URL", "Translated page URL", "Language", "Block #", "Bundle ID", "Block name", "Block type", "Status", "Confidence", "Structure issues", "Reason", "Reference text", "Translated text"],
        rows: rows.map((r) => [r.ref_url, r.target_url, r.lang, r.block_idx, r.bundle_id, r.block_name, r.block_type, r.s, r.confidence === null ? null : Math.round(Number(r.confidence) * 100) / 100, (jparse<{ issues?: string[] }>(r.structure as string, {}).issues || []).join("; "), short(r.reason as string), short(r.ref_text as string), short(r.target_text as string)]), statusCol: 7 };
    }
    case "missing":
    case "issues": {
      const cond = type === "missing" ? `${EFF}='Missing'` : issueIn;
      const rows = d.prepare(`SELECT ref_url,target_url,lang,level,block_idx,block_key,bundle_id,block_name,block_type,element_kind,element_name,ref_text,target_text,${EFF} s,confidence,reason FROM translation_results WHERE job_id=? AND ${cond} AND (level<>'block' OR block_idx<1000) ORDER BY ref_url,lang,block_idx,level DESC,element_idx`).all(jobId) as Record<string, string | number | null>[];
      const lvl = (r: Record<string, string | number | null>) => (r.level === "page" ? "Page" : r.level === "block" ? "Block" : "Element");
      return { title: type === "missing" ? "Missing translation report" : "Untranslated content report", filename: base,
        summary: [head, `${rows.length} ${type === "missing" ? "missing items" : "problem items"}`, ...targets.map((l) => `${l.name}: ${l.missingPages} pages missing, ${l.notTranslated} untranslated blocks, ${l.partial} partially translated, ${l.missingBlocks} missing blocks`)],
        columns: ["Page URL", "Translated page URL", "Language", "Level", "Block #", "Bundle ID", "Block identifier", "Block name", "Block type", "Element", "Status", "Confidence", "Reference content", "Translated content", "Detection reason"],
        rows: rows.map((r) => [r.ref_url, r.target_url, r.lang, lvl(r), r.block_idx, r.bundle_id, r.block_key, r.block_name, r.block_type, r.element_name, r.s, r.confidence === null ? null : Math.round(Number(r.confidence) * 100) / 100, short(r.ref_text as string), short(r.target_text as string), short(r.reason as string)]), statusCol: 10 };
    }
    case "visual": {
      const rows = d.prepare("SELECT ref_url,target_url,lang,block_idx,block_name,status,issues,ref_screenshot,target_screenshot FROM visual_comparison_results WHERE job_id=? ORDER BY ref_url,lang,block_idx").all(jobId) as Record<string, string | number | null>[];
      return { title: "Visual difference report", filename: base, summary: [head, `${rows.length} blocks compared visually, ${rows.filter((r) => r.status === "issue").length} with layout differences`, "Note: different text length / line count is not treated as a difference."],
        columns: ["Page URL", "Translated page URL", "Language", "Block #", "Block name", "Result", "Differences", "Reference screenshot", "Translated screenshot"],
        rows: rows.map((r) => [r.ref_url, r.target_url, r.lang, r.block_idx, r.block_name, r.status === "issue" ? "Difference" : "OK", jparse<string[]>(r.issues as string, []).join("; "), r.ref_screenshot, r.target_screenshot]) };
    }
    case "diff": {
      if (!compareJobId) throw new Error("Pick an earlier audit to compare against");
      const d2 = diffJobs(websiteId, compareJobId, jobId);
      return { title: "Audit history comparison", filename: `${w.name.replace(/\W+/g, "_")}_diff_${compareJobId}_vs_${jobId}`,
        summary: [`Website: ${w.name}`, `Comparing audit #${compareJobId} (older) with audit #${jobId} (newer)`, `${d2.fixed.length} issues fixed, ${d2.introduced.length} introduced, ${d2.persisting} unchanged`],
        columns: ["Change", "Page URL", "Language", "Block", "Element", "Previous status", "Current status", "Reference content", "Translated content"],
        rows: [...d2.introduced.map((r) => ["Introduced", ...r]), ...d2.fixed.map((r) => ["Fixed", ...r])], statusCol: 6 };
    }
  }
}

type DiffRow = (string | null)[];
export function diffJobs(websiteId: number, oldJob: number, newJob: number) {
  const d = db();
  const load = (j: number) => {
    const m = new Map<string, { url: string; lang: string; block: string; el: string; s: string; r: string; t: string }>();
    for (const r of d.prepare(`SELECT result_key,ref_url,lang,block_name,element_name,level,${EFF} s,ref_text,target_text FROM translation_results WHERE job_id=? AND website_id=? AND (level='element' OR level='page')`).all(j, websiteId) as
      { result_key: string; ref_url: string; lang: string; block_name: string; element_name: string; s: string; ref_text: string; target_text: string }[])
      m.set(r.result_key, { url: r.ref_url, lang: r.lang, block: r.block_name, el: r.element_name, s: r.s, r: short(r.ref_text, 200), t: short(r.target_text, 200) });
    return m;
  };
  const a = load(oldJob), b = load(newJob);
  const bad = (s: string) => ["Not Translated", "Partially Translated", "Missing"].includes(s);
  const fixed: DiffRow[] = [], introduced: DiffRow[] = [];
  let persisting = 0;
  for (const [k, o] of a) {
    const n = b.get(k);
    if (bad(o.s) && (!n || !bad(n.s))) fixed.push([o.url, o.lang, o.block, o.el, o.s, n?.s ?? "(no longer present)", o.r, n?.t ?? ""]);
    else if (bad(o.s) && n && bad(n.s)) persisting++;
  }
  for (const [k, n] of b) {
    const o = a.get(k);
    if (bad(n.s) && (!o || !bad(o.s))) introduced.push([n.url, n.lang, n.block, n.el, o?.s ?? "(new)", n.s, n.r, n.t]);
  }
  return { fixed, introduced, persisting };
}

export function toCsv(r: ReportData): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "\ufeff" + [r.columns, ...r.rows].map((row) => row.map(esc).join(",")).join("\r\n");
}

const STATUS_FILL: Record<string, string> = { Translated: "FFD1FAE5", "Not Translated": "FFFECACA", "Partially Translated": "FFFEF3C7", Missing: "FFFBCFE8", "Needs Review": "FFDBEAFE", "Not Applicable": "FFE5E7EB", Fixed: "FFD1FAE5", Introduced: "FFFECACA", "Has issues": "FFFECACA", OK: "FFD1FAE5" };

export async function toXlsx(r: ReportData): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Translation Audit";
  wb.created = new Date();
  const s = wb.addWorksheet("Summary");
  s.getColumn(1).width = 110;
  s.addRow([r.title]).font = { bold: true, size: 16, color: { argb: "FF4338CA" } };
  s.addRow([]);
  for (const line of r.summary) s.addRow([line]);
  const ws = wb.addWorksheet("Data", { views: [{ state: "frozen", ySplit: 1 }] });
  ws.addRow(r.columns);
  const hr = ws.getRow(1);
  hr.font = { bold: true, color: { argb: "FFFFFFFF" } };
  hr.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF4F46E5" } };
  for (const row of r.rows) ws.addRow(row.map((v) => (typeof v === "string" && v.length > 32000 ? v.slice(0, 32000) : v)));
  ws.columns.forEach((c, i) => {
    let max = r.columns[i].length;
    for (const row of r.rows.slice(0, 200)) max = Math.max(max, String(row[i] ?? "").length);
    c.width = Math.min(60, Math.max(10, max + 2));
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: r.columns.length } };
  if (r.statusCol !== undefined) {
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const cell = row.getCell(r.statusCol! + 1);
      const f = STATUS_FILL[String(cell.value)];
      if (f) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: f } };
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toPdf(r: ReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const safe = (v: unknown) => String(v ?? "").replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\u00ff€–—‘’“”•…]/g, "?");
    doc.fontSize(20).fillColor("#4338ca").text(safe(r.title));
    doc.moveDown(0.5).fontSize(10).fillColor("#111827");
    for (const l of r.summary) doc.text(safe(l));
    doc.moveDown();
    const MAX = 400;
    const cols = r.columns.map((c, i) => ({ c, i }));
    // choose the most informative columns that fit on a landscape page
    const keep = cols.length > 8 ? cols.filter(({ c }) => !/confidence|Block identifier|Block type|Translated page URL|screenshot|Level|Mapping/i.test(c)).slice(0, 8) : cols;
    const width = doc.page.width - 72;
    const weights = keep.map(({ c }) => (/url|content|text|reason|differences/i.test(c) ? 3 : /name|element|block/i.test(c) ? 1.6 : 1));
    const tw = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((x) => (x / tw) * width);
    const drawRow = (cells: string[], header = false) => {
      doc.fontSize(7.5);
      const h = Math.max(...cells.map((t, i) => doc.heightOfString(t, { width: widths[i] - 6 }))) + 6;
      if (doc.y + h > doc.page.height - 50) { doc.addPage(); drawRow(keep.map(({ c }) => c), true); }
      const y = doc.y;
      let x = 36;
      if (header) doc.rect(36, y, width, h).fill("#4f46e5");
      cells.forEach((t, i) => {
        doc.fillColor(header ? "#ffffff" : "#111827").text(t, x + 3, y + 3, { width: widths[i] - 6, lineBreak: true });
        x += widths[i];
      });
      doc.y = y + h;
      if (!header) doc.moveTo(36, doc.y).lineTo(36 + width, doc.y).strokeColor("#e5e7eb").stroke();
    };
    drawRow(keep.map(({ c }) => c), true);
    for (const row of r.rows.slice(0, MAX)) drawRow(keep.map(({ i }) => safe(String(row[i] ?? "").slice(0, 160))));
    if (r.rows.length > MAX) doc.moveDown().fontSize(9).fillColor("#b45309").text(`Showing first ${MAX} of ${r.rows.length} rows. Export CSV or Excel for the complete data.`);
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      doc.fontSize(8).fillColor("#6b7280").text(`Page ${i + 1} of ${range.count}  •  Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, 36, doc.page.height - 28, { align: "center", width });
    }
    doc.end();
  });
}

export async function renderReport(type: ReportType, format: ReportFormat, websiteId: number, jobId: number, compareJobId?: number) {
  const data = buildReport(type, websiteId, jobId, compareJobId);
  let body: Buffer | string;
  let mime: string;
  if (format === "csv") { body = toCsv(data); mime = "text/csv; charset=utf-8"; }
  else if (format === "xlsx") { body = await toXlsx(data); mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"; }
  else { body = await toPdf(data); mime = "application/pdf"; }
  db().prepare("INSERT INTO audit_reports(website_id,job_id,type,format,filename,rows,created_at) VALUES(?,?,?,?,?,?,?)").run(websiteId, jobId, type, format, `${data.filename}.${format}`, data.rows.length, nowIso());
  return { body, mime, filename: `${data.filename}.${format}`, rows: data.rows.length };
}
