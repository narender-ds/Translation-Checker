import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const SCHEMA_VERSION = 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS websites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  sitemap_url TEXT,
  default_lang TEXT NOT NULL DEFAULT 'en',
  crawl_depth INTEGER NOT NULL DEFAULT 2,
  max_pages INTEGER NOT NULL DEFAULT 100,
  concurrency INTEGER NOT NULL DEFAULT 4,
  delay_ms INTEGER NOT NULL DEFAULT 250,
  render_mode TEXT NOT NULL DEFAULT 'auto',
  include_patterns TEXT NOT NULL DEFAULT '[]',
  exclude_patterns TEXT NOT NULL DEFAULT '[]',
  brand_terms TEXT NOT NULL DEFAULT '[]',
  block_id_attrs TEXT NOT NULL DEFAULT '[]',
  check_images INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS website_languages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  url_prefix TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  UNIQUE(website_id, code)
);

CREATE TABLE IF NOT EXISTS audit_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'full',
  status TEXT NOT NULL DEFAULT 'queued',
  phase TEXT,
  config TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  discovered INTEGER NOT NULL DEFAULT 0,
  crawled INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  pending INTEGER NOT NULL DEFAULT 0,
  blocks INTEGER NOT NULL DEFAULT 0,
  current_url TEXT,
  current_lang TEXT,
  error TEXT,
  summary TEXT,
  cancel_requested INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  lang TEXT,
  depth INTEGER NOT NULL DEFAULT 0,
  source TEXT,
  state TEXT NOT NULL DEFAULT 'pending',
  status_code INTEGER,
  final_url TEXT,
  canonical TEXT,
  alias_of TEXT,
  html_lang TEXT,
  title TEXT,
  meta_description TEXT,
  h1 TEXT,
  headings TEXT,
  links TEXT,
  alternates TEXT,
  word_count INTEGER,
  image_count INTEGER,
  block_count INTEGER,
  etag TEXT,
  last_modified TEXT,
  content_hash TEXT,
  rendered INTEGER NOT NULL DEFAULT 0,
  fetched_at TEXT,
  crawl_job_id INTEGER,
  error TEXT,
  UNIQUE(website_id, url)
);
CREATE INDEX IF NOT EXISTS idx_pages_site_lang ON pages(website_id, lang);

CREATE TABLE IF NOT EXISTS content_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  block_key TEXT,
  name TEXT,
  type TEXT,
  selector TEXT,
  text_count INTEGER NOT NULL DEFAULT 0,
  image_count INTEGER NOT NULL DEFAULT 0,
  button_count INTEGER NOT NULL DEFAULT 0,
  link_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_blocks_page ON content_blocks(page_id);

CREATE TABLE IF NOT EXISTS block_elements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  block_id INTEGER NOT NULL REFERENCES content_blocks(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL,
  kind TEXT NOT NULL,
  tag TEXT,
  text TEXT,
  selector TEXT,
  attrs TEXT
);
CREATE INDEX IF NOT EXISTS idx_elements_block ON block_elements(block_id);

CREATE TABLE IF NOT EXISTS page_language_mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  job_id INTEGER NOT NULL REFERENCES audit_jobs(id) ON DELETE CASCADE,
  ref_url TEXT,
  ref_page_id INTEGER,
  lang TEXT NOT NULL,
  target_url TEXT,
  target_page_id INTEGER,
  method TEXT,
  confidence REAL,
  is_manual INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_map_job ON page_language_mappings(job_id, lang);

CREATE TABLE IF NOT EXISTS manual_mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  ref_url TEXT NOT NULL,
  lang TEXT NOT NULL,
  target_url TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(website_id, ref_url, lang)
);

CREATE TABLE IF NOT EXISTS manual_overrides (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  result_key TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(website_id, result_key)
);

CREATE TABLE IF NOT EXISTS translation_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES audit_jobs(id) ON DELETE CASCADE,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  ref_page_id INTEGER,
  target_page_id INTEGER,
  ref_url TEXT NOT NULL,
  target_url TEXT,
  level TEXT NOT NULL,
  result_key TEXT NOT NULL,
  block_ref_id INTEGER,
  block_target_id INTEGER,
  block_idx INTEGER,
  block_key TEXT,
  block_name TEXT,
  block_type TEXT,
  element_idx INTEGER,
  element_kind TEXT,
  element_name TEXT,
  ref_text TEXT,
  target_text TEXT,
  ref_attrs TEXT,
  target_attrs TEXT,
  status TEXT NOT NULL,
  manual_status TEXT,
  manual_note TEXT,
  confidence REAL,
  detected_lang TEXT,
  reason TEXT,
  structure TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tr_job ON translation_results(job_id, lang, level);
CREATE INDEX IF NOT EXISTS idx_tr_key ON translation_results(website_id, result_key);
CREATE INDEX IF NOT EXISTS idx_tr_page ON translation_results(job_id, ref_url);

CREATE TABLE IF NOT EXISTS visual_comparison_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES audit_jobs(id) ON DELETE CASCADE,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  lang TEXT NOT NULL,
  ref_url TEXT NOT NULL,
  target_url TEXT,
  block_idx INTEGER,
  block_name TEXT,
  ref_screenshot TEXT,
  target_screenshot TEXT,
  ref_metrics TEXT,
  target_metrics TEXT,
  status TEXT NOT NULL,
  issues TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_vis_job ON visual_comparison_results(job_id, ref_url);

CREATE TABLE IF NOT EXISTS crawl_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES audit_jobs(id) ON DELETE CASCADE,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  url TEXT,
  stage TEXT,
  message TEXT,
  status_code INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_err_job ON crawl_errors(job_id);

CREATE TABLE IF NOT EXISTS audit_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  website_id INTEGER NOT NULL REFERENCES websites(id) ON DELETE CASCADE,
  job_id INTEGER REFERENCES audit_jobs(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  format TEXT NOT NULL,
  filename TEXT,
  rows INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS image_cache (
  url TEXT PRIMARY KEY,
  status INTEGER,
  width INTEGER,
  height INTEGER,
  content_type TEXT,
  bytes INTEGER,
  error TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

declare global {
  // eslint-disable-next-line no-var
  var __auditDb: Database.Database | undefined;
}

export function dataDir(): string {
  const dir = path.resolve(process.cwd(), "data");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const BLOCK_TYPE_KEYS = "'text','media-text','cta','grid','hero','header','footer','navigation','form','carousel','accordion','testimonial','gallery','cookie','breadcrumb','meta'";

/** Incremental schema migrations for databases created by an older version. */
function migrate(d: Database.Database, from: number) {
  const hasCol = (t: string, c: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).some((x) => x.name === c);
  if (from < 2) {
    // v2: CMS bundle id (e.g. bundle-id="about_v1") stored on each block and on each result row
    if (!hasCol("content_blocks", "bundle_id")) d.exec("ALTER TABLE content_blocks ADD COLUMN bundle_id TEXT");
    if (!hasCol("translation_results", "bundle_id")) d.exec("ALTER TABLE translation_results ADD COLUMN bundle_id TEXT");
    // Best-effort backfill for audits made before v2: block_key is "<bundle-id | block-type>#n",
    // so anything that is not a plain block type is a bundle id.
    for (const t of ["content_blocks", "translation_results"]) {
      d.exec(`UPDATE ${t} SET bundle_id=CASE WHEN instr(block_key,'#')>0 THEN substr(block_key,1,instr(block_key,'#')-1) ELSE block_key END
        WHERE bundle_id IS NULL AND block_key IS NOT NULL AND block_key NOT LIKE 'extra:%' AND
        (CASE WHEN instr(block_key,'#')>0 THEN substr(block_key,1,instr(block_key,'#')-1) ELSE block_key END) NOT IN (${BLOCK_TYPE_KEYS})`);
    }
  }
  if (from < 3 && !hasCol("websites", "static_mappings")) {
    // v3: per-website list of translated URLs that no sitemap / hreflang / switcher links together
    d.exec("ALTER TABLE websites ADD COLUMN static_mappings TEXT NOT NULL DEFAULT '[]'");
  }
}

export function db(): Database.Database {
  if (globalThis.__auditDb) return globalThis.__auditDb;
  const file = path.resolve(process.cwd(), process.env.DATABASE_PATH || "./data/audit.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new Database(file);
  d.pragma("journal_mode = WAL");
  d.pragma("foreign_keys = ON");
  d.pragma("busy_timeout = 5000");
  const v = d.pragma("user_version", { simple: true }) as number;
  if (v < SCHEMA_VERSION) {
    d.exec(SCHEMA);
    migrate(d, v);
    d.pragma(`user_version = ${SCHEMA_VERSION}`);
  }
  // Jobs that were running when the process died can never finish.
  d.prepare(
    "UPDATE audit_jobs SET status='interrupted', finished_at=?, error='Server restarted while the audit was running' WHERE status IN ('running','queued')",
  ).run(new Date().toISOString());
  globalThis.__auditDb = d;
  return d;
}

export const nowIso = () => new Date().toISOString();

export function jparse<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function getSetting<T>(key: string, fallback: T): T {
  const r = db().prepare("SELECT value FROM settings WHERE key=?").get(key) as { value: string } | undefined;
  return r ? jparse<T>(r.value, fallback) : fallback;
}
export function setSetting(key: string, value: unknown) {
  db()
    .prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(key, JSON.stringify(value));
}
