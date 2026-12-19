import { db } from "../src/lib/db";
const lang = process.argv[2] || "fr";
const rows = db().prepare(`SELECT ref_url,block_name,element_kind,status,confidence,reason,substr(ref_text,1,60) r,substr(target_text,1,60) t FROM translation_results WHERE job_id=(SELECT MAX(id) FROM audit_jobs) AND level='element' AND lang=? AND status NOT IN ('Translated','Not Applicable') LIMIT ?`).all(lang, Number(process.argv[3]) || 40) as Record<string, string>[];
for (const r of rows) console.log(`${r.status.padEnd(20)} ${r.element_kind.padEnd(9)} ${(r.r || "").padEnd(60)} | ${(r.t || "").padEnd(60)} | ${r.reason}`);
console.log(db().prepare("SELECT method,status,COUNT(*) c FROM page_language_mappings GROUP BY method,status").all());
