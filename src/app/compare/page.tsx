"use client";
import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { Camera, ChevronLeft, ChevronRight, Columns3, ImageOff } from "lucide-react";
import { Badge, Button, Card, CardBody, EmptyState, ErrorNote, LangChip, PageHeader, Select, Skeleton, StatusBadge, Tabs, UrlText, STATUS_STYLE } from "@/components/ui";
import { ResultSheet, type ResultRow } from "@/components/result-sheet";
import { VisualGroup, type VisualRow } from "@/components/visual-card";
import { api, qs, useToast } from "@/lib/client";
import { cn, pathOnly } from "@/lib/utils";
import type { TranslationStatus, WebsiteLanguage } from "@/lib/types";

interface Cmp {
  jobId: number; languages: WebsiteLanguage[]; defaultLang: string;
  ref: { url: string; title: string; meta_description: string; headings: { level: number; text: string }[] } | null;
  targets: Record<string, { mapping: { method: string; confidence: number; status: string; target_url: string | null; notes: string | null }; page: { url: string; title: string; meta_description: string; headings: { level: number; text: string }[]; status_code: number | null } | null }>;
  rows: ResultRow[]; visual: VisualRow[]; pages: string[];
}
type FilterKey = "all" | TranslationStatus;
const FILTERS: { v: FilterKey; l: string }[] = [{ v: "all", l: "All blocks" }, { v: "Translated", l: "Translated" }, { v: "Not Translated", l: "Not translated" }, { v: "Partially Translated", l: "Partially translated" }, { v: "Missing", l: "Missing" }, { v: "Needs Review", l: "Needs review" }];
const cellTone: Record<string, string> = { "Not Translated": "compare__cell--red", Missing: "compare__cell--pink", "Partially Translated": "compare__cell--amber", "Needs Review": "compare__cell--blue", Translated: "compare__cell--ok", "Not Applicable": "compare__cell--na" };
const KIND_ORDER: Record<string, number> = { image: 5, image_alt: 6 };

interface BlockView { idx: number; name: string; type: string; key: string; elements: { k: string; idx: number; kind: string; name: string; ref: string | null; refAttrs: { src?: string } | null }[]; perLang: Record<string, { block?: ResultRow; els: Map<string, ResultRow> }> }

function buildBlocks(rows: ResultRow[], langs: string[]): { blocks: BlockView[]; extras: BlockView[]; pageRows: Record<string, ResultRow> } {
  const m = new Map<number, BlockView>();
  const pageRows: Record<string, ResultRow> = {};
  for (const r of rows) {
    if (r.level === "page") { pageRows[r.lang] = r; continue; }
    const idx = r.block_idx ?? 0;
    let b = m.get(idx);
    if (!b) { b = { idx, name: r.block_name || "", type: r.block_type || "", key: r.block_key || "", elements: [], perLang: Object.fromEntries(langs.map((l) => [l, { els: new Map() }])) }; m.set(idx, b); }
    if (idx >= 1000 && r.block_name) b.name = r.block_name;
    const pl = (b.perLang[r.lang] ??= { els: new Map() });
    if (r.level === "block") { pl.block = r; if (r.ref_text !== null && !b.name) b.name = r.block_name || ""; }
    else {
      const k = `${r.element_kind}:${r.element_idx}`;
      pl.els.set(k, r);
      if (!b.elements.some((e) => e.k === k)) b.elements.push({ k, idx: r.element_idx ?? 0, kind: r.element_kind || "", name: r.element_name || "", ref: r.ref_text, refAttrs: r.ref_attrs ? JSON.parse(r.ref_attrs) : null });
    }
  }
  const all = [...m.values()].sort((a, b) => a.idx - b.idx);
  for (const b of all) b.elements.sort((x, y) => x.idx - y.idx || (KIND_ORDER[x.kind] ?? 0) - (KIND_ORDER[y.kind] ?? 0));
  return { blocks: all.filter((b) => b.idx < 1000), extras: all.filter((b) => b.idx >= 1000), pageRows };
}

function Thumb({ src }: { src: string | null | undefined }) {
  const [bad, setBad] = useState(false);
  if (!src) return <span className="compare__missing">no image</span>;
  if (bad) return <span className="compare__thumb-broken"><ImageOff className="icon-sm" />{src.split("/").pop()}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" onError={() => setBad(true)} loading="lazy" className="compare__thumb" />;
}

function Compare() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const websiteId = Number(sp.get("websiteId"));
  const refUrl = sp.get("refUrl");
  const jobId = sp.get("jobId");
  const { data, error, isLoading, mutate } = useSWR<Cmp>(websiteId && refUrl ? `/api/compare?${qs({ websiteId, refUrl, jobId })}` : null);
  const [view, setView] = useState<"side" | "detail" | "visual">("side");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [open, setOpen] = useState<number | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [capturing, setCapturing] = useState(false);

  const langs = useMemo(() => (data ? data.languages.map((l) => l.code).sort((a, b) => (a === data.defaultLang ? -1 : b === data.defaultLang ? 1 : a.localeCompare(b))) : []), [data]);
  const targets = langs.filter((l) => l !== data?.defaultLang);
  const { blocks, extras, pageRows } = useMemo(() => (data ? buildBlocks(data.rows, targets) : { blocks: [], extras: [], pageRows: {} }), [data, targets.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const bStatus = (b: BlockView, l: string) => (b.perLang[l]?.block?.effective_status ?? (b.perLang[l]?.block ? b.perLang[l].block!.status : null)) as TranslationStatus | null;
  const shown = blocks.filter((b) => filter === "all" || targets.some((l) => bStatus(b, l) === filter));
  const go = (u: string) => router.push(`/compare?${qs({ websiteId, refUrl: u, jobId })}`);

  if (!websiteId || !refUrl) return <Card><EmptyState icon={Columns3} title="Choose a page to compare" description="Open a page from the Pages or Translation Audits list." /></Card>;
  if (error) return <ErrorNote error={error} />;
  if (isLoading || !data) return <Skeleton className="compare__skeleton" />;
  const i = data.pages.indexOf(refUrl);
  const n = Math.min(Math.max(langs.length, 1), 8);
  const langName = (c: string) => data.languages.find((l) => l.code === c)?.name ?? c;
  const selBlock = blocks.find((b) => b.idx === (sel ?? shown[0]?.idx)) ?? shown[0];
  const visualGroups = (() => { const g = new Map<number, VisualRow[]>(); for (const v of data.visual) g.set(v.block_idx, [...(g.get(v.block_idx) ?? []), v]); return [...g.entries()].sort((a, b) => a[0] - b[0]); })();

  async function capture() {
    setCapturing(true);
    try { const r = await api<{ blocks: number }>("/api/visual/capture", { method: "POST", json: { jobId: data!.jobId, refUrl } }); toast({ title: "Screenshots captured", description: `${r.blocks} block comparisons stored.`, variant: "success" }); await mutate(); }
    catch (e) { toast({ title: "Capture failed", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setCapturing(false); }
  }

  const ElementCell = ({ r, kind }: { r: ResultRow | undefined; kind: string }) => {
    if (!r) return <p className="compare__missing">— missing —</p>;
    const isImg = kind === "image";
    return (
      <button onClick={() => setOpen(r.id)} className={cn("compare__cell", cellTone[r.effective_status] ?? "compare__cell--default")} title={r.reason ?? ""}>
        {isImg ? <Thumb src={r.target_text} /> : <p className="compare__cell-text">{r.target_text || <span className="compare__missing-text">— missing —</span>}</p>}
        {r.effective_status !== "Translated" && r.effective_status !== "Not Applicable" && <span className={cn("compare__cell-status")}><span className={cn("compare__cell-status-dot", STATUS_STYLE[r.effective_status as TranslationStatus]?.dot)} />{r.effective_status}</span>}
      </button>
    );
  };

  return (
    <>
      <PageHeader title="Page comparison" description="The same page in every language, block by block. Missing and untranslated elements are highlighted; different text lengths are expected and ignored."
        actions={<>
          <Button variant="secondary" size="icon" disabled={i <= 0} onClick={() => go(data.pages[i - 1])} aria-label="Previous page"><ChevronLeft className="icon" /></Button>
          <Select value={refUrl} onChange={(e) => go(e.target.value)} className="compare__page-select" aria-label="Page">{data.pages.map((p) => <option key={p} value={p}>{pathOnly(p)}</option>)}</Select>
          <Button variant="secondary" size="icon" disabled={i < 0 || i >= data.pages.length - 1} onClick={() => go(data.pages[i + 1])} aria-label="Next page"><ChevronRight className="icon" /></Button>
        </>} />

      <Card className="compare__scroll">
        <div className={`compare__languages compare__languages--cols-${n}`}>
          {langs.map((l) => {
            const isRef = l === data.defaultLang;
            const t = isRef ? null : data.targets[l];
            const pg = isRef ? data.ref : t?.page;
            return (
              <div key={l} className="compare__language">
                <div className="compare__language-header"><LangChip lang={l} /><span className="compare__language-name">{langName(l)}</span>{isRef && <Badge tone="indigo">reference</Badge>}
                  {t && <Badge tone={t.mapping.status === "mapped" ? "green" : t.mapping.status === "uncertain" ? "blue" : "pink"}>{t.mapping.status === "missing" ? "page missing" : `${t.mapping.method} · ${Math.round((t.mapping.confidence || 0) * 100)}%`}</Badge>}</div>
                {pg ? <><UrlText url={pg.url} /><p className="compare__label">Title</p><p className="compare__page-title">{pg.title || "—"}</p><p className="compare__label">Meta description</p><p className="compare__meta-description">{pg.meta_description || <span className="compare__empty-text">empty</span>}</p>
                  <p className="compare__label">Headings ({pg.headings.length})</p><ul className="compare__headings">{pg.headings.slice(0, 8).map((h, k) => <li key={k} className={`compare__heading compare__heading--level-${Math.min(Math.max(h.level, 1), 6)}`}><span className="compare__heading-level">h{h.level}</span> {h.text}</li>)}</ul></>
                  : <p className="compare__page-missing">{t?.mapping.notes || "No page found in this language."}</p>}
                {!isRef && pageRows[l] && <div className="compare__page-status"><StatusBadge status={pageRows[l].effective_status} /></div>}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="compare__toolbar">
        <Tabs className="compare__tabs" value={view} onChange={setView} tabs={[{ value: "side", label: "Side-by-side" }, { value: "detail", label: "Block detail" }, { value: "visual", label: "Visual", count: visualGroups.length }]} />
        <div className="compare__chips" role="group" aria-label="Block filter">
          {FILTERS.map((f) => <button key={f.v} onClick={() => setFilter(f.v)} aria-pressed={filter === f.v} className={cn("compare__filter", filter === f.v ? "compare__filter--active" : "compare__filter--idle")}>{f.l}</button>)}
        </div>
      </div>

      {blocks.length === 0 && Object.keys(pageRows).length === targets.length ? (
        <Card className="compare__empty-card"><EmptyState title="Translated pages could not be compared" description="The translated page is missing or was not crawled. Check the mapping on the Pages screen." /></Card>
      ) : view === "side" ? (
        <div className="compare__blocks">
          {shown.length === 0 && <Card><EmptyState title="No blocks match this filter" /></Card>}
          {shown.map((b) => (
            <Card key={b.idx} className="compare__block">
              <div className="compare__block-header">
                <div className="compare__block-heading"><span className="compare__block-index">{b.idx >= 0 ? b.idx + 1 : "M"}</span><h3 className="compare__block-title">{b.name}</h3><Badge>{b.type}</Badge></div>
                <div className="compare__chips">{targets.map((l) => { const s = bStatus(b, l); return <span key={l} className="compare__block-lang"><LangChip lang={l} />{s ? <StatusBadge status={s} manual={!!b.perLang[l]?.block?.manual_status} /> : <Badge tone="pink">Missing</Badge>}</span>; })}</div>
              </div>
              {targets.map((l) => { const st = b.perLang[l]?.block?.structure ? JSON.parse(b.perLang[l].block!.structure!).issues as string[] : []; return st?.length ? <p key={l} className="compare__structure-note"><LangChip lang={l} /> {st.join(" · ")}</p> : null; })}
              <div className="compare__scroll">
                {b.elements.map((e) => (
                  <div key={e.k} className={`compare__row compare__row--cols-${n}`}>
                    <div className="compare__reference-cell"><p className="compare__element-name">{e.name}</p>
                      {e.kind === "image" ? <Thumb src={e.ref} /> : <p className="compare__reference-text">{e.ref || "—"}</p>}</div>
                    {targets.map((l) => <div key={l} className="compare__target-cell"><ElementCell r={b.perLang[l]?.els.get(e.k)} kind={e.kind} /></div>)}
                  </div>
                ))}
                {b.elements.length === 0 && <p className="compare__block-missing">The whole block is missing from {targets.filter((l) => bStatus(b, l) === "Missing").map(langName).join(", ") || "the translated page"}.</p>}
              </div>
            </Card>
          ))}
          {extras.length > 0 && (filter === "all") && <Card><CardBody><h3 className="compare__extras-title">Unexpected extra blocks in translated pages</h3><ul className="compare__extras-list">{extras.map((b) => <li key={b.idx}>{targets.filter((l) => b.perLang[l]?.block).map((l) => <LangChip key={l} lang={l} />)} {b.name}</li>)}</ul></CardBody></Card>}
        </div>
      ) : view === "detail" ? (
        <div className="compare__detail">
          <Card className="compare__sidebar"><ul className="compare__block-list">
            {shown.map((b) => <li key={b.idx}><button onClick={() => setSel(b.idx)} className={cn("compare__block-item", selBlock?.idx === b.idx && "compare__block-item--active")}><p className="compare__block-item-name">{b.name}</p><div className="compare__block-item-status">{targets.map((l) => <span key={l} className={cn("compare__block-item-pill", STATUS_STYLE[(bStatus(b, l) ?? "Missing") as TranslationStatus].dot)} title={`${l}: ${bStatus(b, l) ?? "Missing"}`} />)}</div></button></li>)}
          </ul></Card>
          {selBlock ? (
            <Card className="compare__block">
              <div className="compare__detail-header"><h3 className="compare__detail-title">{selBlock.name}</h3><p className="compare__detail-meta">{selBlock.type} · {selBlock.key}</p></div>
              <div className="compare__scroll"><table className="compare__detail-table"><thead><tr className="compare__detail-head-row"><th className="compare__detail-cell">Element</th><th className="compare__detail-cell">{langName(data.defaultLang)}</th>{targets.map((l) => <th key={l} className="compare__detail-cell">{langName(l)}</th>)}</tr></thead>
                <tbody>{selBlock.elements.map((e) => <tr key={e.k} className="compare__detail-row"><td className="compare__detail-element">{e.name}</td><td className="compare__detail-cell">{e.kind === "image" ? <Thumb src={e.ref} /> : e.ref}</td>{targets.map((l) => { const r = selBlock.perLang[l]?.els.get(e.k); return <td key={l} className="compare__detail-cell">{r ? <button onClick={() => setOpen(r.id)} className="compare__detail-button"><div className="compare__detail-status"><StatusBadge status={r.effective_status} manual={!!r.manual_status} /></div>{e.kind === "image" ? <Thumb src={r.target_text} /> : <p className="compare__detail-text">{r.target_text || <span className="compare__missing-text">missing</span>}</p>}</button> : <Badge tone="pink">Missing</Badge>}</td>; })}</tr>)}</tbody></table></div>
            </Card>
          ) : <Card><EmptyState title="No block selected" /></Card>}
        </div>
      ) : (
        <div className="compare__blocks">
          <div className="compare__visual-actions"><Button variant="secondary" className="compare__capture" onClick={capture} loading={capturing}><Camera className="icon" />{visualGroups.length ? "Re-capture screenshots" : "Capture screenshots for this page"}</Button></div>
          {visualGroups.length === 0 ? <Card><EmptyState icon={Camera} title="No screenshots for this page yet" description="Screenshots are only captured on demand or for the most problematic pages (to keep audits fast). Needs Playwright Chromium." /></Card>
            : visualGroups.map(([idx, items]) => <VisualGroup key={idx} name={items[0].block_name} items={items.sort((a, b) => a.lang.localeCompare(b.lang))} defaultLang={data.defaultLang} />)}
        </div>
      )}
      <ResultSheet id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} />
    </>
  );
}

export default function ComparePage() { return <Suspense><Compare /></Suspense>; }
