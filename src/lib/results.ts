import { db } from "./db";
import { EFF } from "./stats";

export interface ResultFilters {
  websiteId?: number | null; jobId: number; lang?: string; status?: string[]; level?: "element" | "block" | "page" | "all"; kind?: string;
  q?: string; refUrl?: string; issuesOnly?: boolean; structureIssues?: boolean; blockType?: string;
  sort?: string; order?: "asc" | "desc"; page?: number; pageSize?: number;
}

const SORTABLE: Record<string, string> = {
  url: "ref_url", lang: "lang", block: "block_name", element: "element_name", status: EFF, confidence: "confidence", created: "created_at", type: "block_type", bundle: "bundle_id", kind: "element_kind", idx: "block_idx",
};

export const RESULT_COLS = `id,job_id,website_id,lang,ref_page_id,target_page_id,ref_url,target_url,level,result_key,block_idx,block_key,bundle_id,block_name,block_type,element_idx,element_kind,element_name,
  ref_text,target_text,ref_attrs,target_attrs,status,manual_status,manual_note,${EFF} AS effective_status,confidence,detected_lang,reason,structure,created_at`;

export function whereFor(f: ResultFilters): { sql: string; args: unknown[] } {
  const w: string[] = ["job_id=?"];
  const a: unknown[] = [f.jobId];
  if (f.websiteId) { w.push("website_id=?"); a.push(f.websiteId); }
  if (f.lang) { w.push("lang=?"); a.push(f.lang); }
  const level = f.level ?? "element";
  if (level !== "all") { w.push("level=?"); a.push(level); }
  if (level === "block") w.push("block_idx<1000");
  if (f.status?.length) { w.push(`${EFF} IN (${f.status.map(() => "?").join(",")})`); a.push(...f.status); }
  if (f.issuesOnly) w.push(`${EFF} IN ('Not Translated','Partially Translated','Missing')`);
  if (f.kind) { w.push("element_kind=?"); a.push(f.kind); }
  if (f.blockType) { w.push("block_type=?"); a.push(f.blockType); }
  if (f.refUrl) { w.push("ref_url=?"); a.push(f.refUrl); }
  if (f.structureIssues) w.push(`structure LIKE '%"issues":["%'`);
  if (f.q?.trim()) {
    const like = `%${f.q.trim().replace(/[%_]/g, "")}%`;
    w.push("(ref_url LIKE ? OR target_url LIKE ? OR block_name LIKE ? OR bundle_id LIKE ? OR ref_text LIKE ? OR target_text LIKE ? OR element_name LIKE ?)");
    a.push(like, like, like, like, like, like, like);
  }
  return { sql: w.join(" AND "), args: a };
}

export function queryResults(f: ResultFilters) {
  const { sql, args } = whereFor(f);
  const pageSize = Math.min(500, Math.max(1, f.pageSize ?? 25));
  const page = Math.max(1, f.page ?? 1);
  const col = SORTABLE[f.sort ?? ""] ?? "ref_url";
  const order = f.order === "desc" ? "DESC" : "ASC";
  const total = (db().prepare(`SELECT COUNT(*) c FROM translation_results WHERE ${sql}`).get(...args) as { c: number }).c;
  const rows = db().prepare(`SELECT ${RESULT_COLS} FROM translation_results WHERE ${sql} ORDER BY ${col} ${order}, ref_url, lang, block_idx, element_idx LIMIT ? OFFSET ?`).all(...args, pageSize, (page - 1) * pageSize);
  return { rows, total, page, pageSize };
}

export function statusCounts(f: ResultFilters) {
  const { sql, args } = whereFor({ ...f, status: undefined });
  return db().prepare(`SELECT ${EFF} s, COUNT(*) c FROM translation_results WHERE ${sql} GROUP BY s`).all(...args) as { s: string; c: number }[];
}
