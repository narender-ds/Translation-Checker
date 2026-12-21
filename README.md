# Translation Audit – multilingual website QA (POC)

Crawls real websites, maps every page to its translated counterpart (hreflang / sitemap / language switcher first – never URL guessing alone), extracts **content blocks**, and checks each heading, description, button, label, caption, image alt text and image in every language. Results land in a SQLite database and a dashboard; reports export to Excel, CSV and PDF.

Stack: Next.js 16 (App Router) · React 19 · TypeScript · Tailwind v4 · Recharts · Lucide · better-sqlite3 · Cheerio · fast-xml-parser · Playwright (optional) · ExcelJS · PDFKit. No Redis/Postgres needed: audits run as in-process background jobs, state lives in SQLite.

## Prerequisites
- Node.js 22+ (developed on 24), npm. `better-sqlite3` requires Node 22 or newer.
- Docker, only if you run the Compose setup below.
- For JS-rendered pages and screenshots: Playwright Chromium (`npm run browsers`), **or** an installed Google Chrome / Microsoft Edge (auto-detected), **or** `BROWSER_EXECUTABLE_PATH`. The Docker image already includes Chromium.

## Install & run
```bash
npm ci
cp .env.example .env.local      # optional
npm run browsers                # Chromium for rendering and screenshots
npm run dev                     # http://localhost:3000
# production: npm run build && npm start
```
`.npmrc` sets `ignore-scripts=true`. `better-sqlite3` ships a prebuilt binary, and npm would otherwise try to compile it with node-gyp. No Visual Studio C++ tools are required.

The database (`data/audit.db`) and its schema are created automatically on first request. Delete the file to reset.

## Docker
```bash
cp .env.example .env            # optional; Compose reads this file for API keys
docker compose up --build       # http://localhost:3000
```
The image is Node 24 with production dependencies and Playwright Chromium. Compose publishes port 3000, stores the database in `./data` on the host (`/app/data/audit.db` in the container), and gives Chromium extra shared memory. `PLAYWRIGHT_CHROMIUM_ARGS` is set in the container so Chromium can start without its sandbox. Leave that variable unset for a normal local run.

Stop with `docker compose down`. The `./data` directory is kept. Delete `data/audit.db` to reset.

## Environment variables
| Variable | Purpose |
|---|---|
| `DATABASE_PATH` | SQLite file (default `./data/audit.db`; `/app/data/audit.db` in Docker) |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` / `OPENAI_BASE_URL` | Optional AI evaluation of uncertain items (any OpenAI-compatible endpoint works). Keys are read only from the environment. |
| `BROWSER_EXECUTABLE_PATH` | Browser binary for rendering/screenshots |
| `PLAYWRIGHT_CHROMIUM_ARGS` | Extra Chromium launch flags, comma-separated. Docker sets `--no-sandbox,--disable-dev-shm-usage`. |

## Using it
1. **Add a website** (Websites → Add). *Samuel* is pre-configured as the example (`www.samuel.com`, `/`, `/fr/`, `/es/`). Set base URL, optional sitemap, languages with URL prefixes (the reference language's prefix is a catch-all, longer prefixes win), depth, max pages (per language), concurrency, delay, include/exclude patterns (globs or `regex:…`), brand terms, and CMS block-id attributes.
2. **Start an audit** (Translation Audits → New audit): *Full* (discover → crawl → map → analyse), *Re-analyse only* (re-uses crawled pages; seconds), or *Discover URLs only*. Live progress, current URL/language and Cancel are on the audit page.
3. **Review**: Dashboard (all figures computed from audit data), Pages (mapping method + confidence, manual override), Block Analysis (page · block · language · element · status; click for English vs translated content, reason, confidence, structure diff, screenshots, manual correction), page Comparison (EN | FR | ES side by side, status filters), Visual, Reports.
4. **Reports** (Excel / CSV / PDF): website, language, page, block, missing, untranslated content (exact URL + block id + content), visual differences, and an *audit comparison* showing issues fixed/introduced between two audits.

Headless alternative: `npm run audit -- <websiteId> <maxPages> [full|analyze]`.

## How it works
**Discovery** – robots.txt (rules + crawl-delay + sitemaps) → sitemap.xml / sitemap_index.xml / nested / .gz, including `xhtml:link` alternates → seeds → link crawl up to the configured depth. Conditional GET (ETag/Last-Modified) makes re-crawls incremental; image probes are cached 7 days.

**Page mapping** (`src/lib/mapping.ts`) – evidence in order: manual > hreflang (HTML) / sitemap alternates > reverse hreflang > language-switcher links > URL pattern (validated, 0.6 confidence) > content similarity (images, structure, slug, parent mapping). Canonical / same-language hreflang aliases are folded together. Matches < 0.8 confidence are shown as *uncertain*; pages that exist in only one language are listed.

**Block extraction** (`src/lib/crawler/extract.ts`) – CMS markers (`bundle-id`, `data-component`, … configurable) when present, otherwise semantic tags and a repeated-sibling heuristic. Each block gets a type (hero, form, footer, grid, media-text, …) and elements with kinds (heading, paragraph, list item, button, link, label/placeholder, caption, image + alt).

**Block matching** – ordered alignment (Needleman–Wunsch) on block type, CMS key, element/image counts, shared image file names, language-neutral tokens and position; elements are aligned the same way inside a block, so different text lengths never break matching.

**Translation detection** (`src/lib/analysis/`) – 1) language-independent content (numbers, codes, URLs, emails, units, acronyms, brand terms, proper names) → *Not Applicable*; 2) empty/absent → *Missing*; 3) identical text → *Not Translated* only if it is recognisably reference-language, else *Needs Review*; 4) language identification (lexicon + `franc` trigram model, names/brands masked) with per-sentence mixed-language detection → *Translated / Partially / Not Translated*; 5) trigram similarity as supporting evidence. Each result stores a confidence score and a human-readable reason. Only *Needs Review* items can go to the optional AI provider (`analysis/ai.ts`, capped per audit). Manual corrections persist across audits (keyed by page + block + element).

**Structure & visual** – counts of text/images/buttons/links/headings, heading hierarchy, order, missing/extra elements. Images: presence, URL, intrinsic size, aspect ratio, alt, HTTP status; different URLs are *not* errors. Visual: Playwright measures columns, image position, button alignment, blank sections, overflow and screenshots blocks – text length/line count is never flagged. Screenshots are taken only for the worst pages (configurable) or on demand per page.

## Database
`websites`, `website_languages`, `audit_jobs`, `pages`, `page_language_mappings` (per audit), `content_blocks`, `block_elements`, `translation_results` (per audit, with text snapshots → history), `visual_comparison_results`, `crawl_errors`, `audit_reports`, plus `manual_mappings`, `manual_overrides`, `image_cache`, `settings`. Schema: `src/lib/db.ts`.

## Current limitations
- Language detection is heuristic; very short strings (1–3 words) are inherently ambiguous and may be *Needs Review* or a low-confidence *Translated*. Use AI mode and manual corrections for those. Lexicons are tuned for en/fr/es (basic de/it/pt/nl).
- Block detection is heuristic; unusual DOMs may merge/split blocks. Configure CMS block-id attributes to improve it.
- Jobs run inside the Next.js server process (no Redis/BullMQ); a restart marks running jobs *interrupted*. One audit per website at a time.
- Screenshots use selectors from the crawled DOM; heavily client-mutated pages may not match. Image *content* similarity is not implemented (only metadata).
- Header/footer rendered purely client-side need JS rendering (`auto` handles blank pages, `always` forces it).
- PDF export shows the first 400 rows (use Excel/CSV for everything) and Latin text only. No authentication/multi-user support.

## Future improvements
BullMQ worker + Postgres for scale, perceptual image hashing, pixel-diff overlays, more detection languages, sitemap-lastmod-driven incremental audits, scheduled audits, per-user roles, webhook/Slack alerts.
