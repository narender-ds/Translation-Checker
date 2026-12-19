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
const cellTone: Record<string, string> = { "Not Translated": "bg-red-50 ring-red-200", Missing: "bg-pink-50 ring-pink-200", "Partially Translated": "bg-amber-50 ring-amber-200", "Needs Review": "bg-blue-50 ring-blue-200", Translated: "bg-white ring-transparent", "Not Applicable": "bg-slate-50 ring-transparent" };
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
  if (!src) return <span className="text-xs italic text-pink-600">no image</span>;
  if (bad) return <span className="inline-flex items-center gap-1 text-xs text-slate-400"><ImageOff className="h-3.5 w-3.5" />{src.split("/").pop()}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" onError={() => setBad(true)} loading="lazy" className="h-16 max-w-full rounded border border-border bg-white object-contain" />;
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
  if (isLoading || !data) return <Skeleton className="h-96 w-full rounded-xl" />;
  const i = data.pages.indexOf(refUrl);
  const cols = `repeat(${langs.length}, minmax(0, 1fr))`;
  const langName = (c: string) => data.languages.find((l) => l.code === c)?.name ?? c;
  const selBlock = blocks.find((b) => b.idx === (sel ?? shown[0]?.idx)) ?? shown[0];
  const visualGroups = (() => { const g = new Map<number, VisualRow[]>(); for (const v of data.visual) g.set(v.block_idx, [...(g.get(v.block_idx) ?? []), v]); return [...g.entries()].sort((a, b) => a[0] - b[0]); })();

  async function capture() {
    setCapturing(true);
    try { const r = await api<{ blocks: number }>("/api/visual/capture", { method: "POST", json: { jobId: data!.jobId, refUrl } }); toast({ title: "Screenshots captured", description: `${r.blocks} block comparisons stored.`, variant: "success" }); await mutate(); }
    catch (e) { toast({ title: "Capture failed", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setCapturing(false); }
  }

  const ElementCell = ({ r, kind }: { r: ResultRow | undefined; kind: string }) => {
    if (!r) return <p className="text-xs italic text-pink-600">— missing —</p>;
    const isImg = kind === "image";
    return (
      <button onClick={() => setOpen(r.id)} className={cn("block w-full cursor-pointer rounded-md p-2 text-left ring-1 transition hover:ring-indigo-300", cellTone[r.effective_status] ?? "ring-transparent")} title={r.reason ?? ""}>
        {isImg ? <Thumb src={r.target_text} /> : <p className="whitespace-pre-wrap break-words text-[13px] text-slate-800">{r.target_text || <span className="italic text-pink-600">— missing —</span>}</p>}
        {r.effective_status !== "Translated" && r.effective_status !== "Not Applicable" && <span className={cn("mt-1 inline-flex items-center gap-1 text-[11px] font-medium")}><span className={cn("h-1.5 w-1.5 rounded-full", STATUS_STYLE[r.effective_status as TranslationStatus]?.dot)} />{r.effective_status}</span>}
      </button>
    );
  };

  return (
    <>
      <PageHeader title="Page comparison" description="The same page in every language, block by block. Missing and untranslated elements are highlighted; different text lengths are expected and ignored."
        actions={<>
          <Button variant="secondary" size="icon" disabled={i <= 0} onClick={() => go(data.pages[i - 1])} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
          <Select value={refUrl} onChange={(e) => go(e.target.value)} className="w-80" aria-label="Page">{data.pages.map((p) => <option key={p} value={p}>{pathOnly(p)}</option>)}</Select>
          <Button variant="secondary" size="icon" disabled={i < 0 || i >= data.pages.length - 1} onClick={() => go(data.pages[i + 1])} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
        </>} />

      <Card>
        <div className="grid divide-x divide-border" style={{ gridTemplateColumns: cols }}>
          {langs.map((l) => {
            const isRef = l === data.defaultLang;
            const t = isRef ? null : data.targets[l];
            const pg = isRef ? data.ref : t?.page;
            return (
              <div key={l} className="min-w-0 p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2"><LangChip lang={l} /><span className="text-sm font-semibold text-slate-900">{langName(l)}</span>{isRef && <Badge tone="indigo">reference</Badge>}
                  {t && <Badge tone={t.mapping.status === "mapped" ? "green" : t.mapping.status === "uncertain" ? "blue" : "pink"}>{t.mapping.status === "missing" ? "page missing" : `${t.mapping.method} · ${Math.round((t.mapping.confidence || 0) * 100)}%`}</Badge>}</div>
                {pg ? <><UrlText url={pg.url} /><p className="mt-2 text-xs text-slate-500">Title</p><p className="text-sm text-slate-900">{pg.title || "—"}</p><p className="mt-2 text-xs text-slate-500">Meta description</p><p className="line-clamp-3 text-xs text-slate-700">{pg.meta_description || <span className="text-pink-600">empty</span>}</p>
                  <p className="mt-2 text-xs text-slate-500">Headings ({pg.headings.length})</p><ul className="max-h-24 overflow-y-auto text-xs text-slate-700">{pg.headings.slice(0, 8).map((h, k) => <li key={k} className="truncate" style={{ paddingLeft: (h.level - 1) * 8 }}><span className="text-slate-400">h{h.level}</span> {h.text}</li>)}</ul></>
                  : <p className="mt-2 rounded-md bg-pink-50 p-3 text-sm text-pink-800">{t?.mapping.notes || "No page found in this language."}</p>}
                {!isRef && pageRows[l] && <div className="mt-2"><StatusBadge status={pageRows[l].effective_status} /></div>}
              </div>
            );
          })}
        </div>
      </Card>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onChange={setView} tabs={[{ value: "side", label: "Side-by-side" }, { value: "detail", label: "Block detail" }, { value: "visual", label: "Visual", count: visualGroups.length }]} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Block filter">
          {FILTERS.map((f) => <button key={f.v} onClick={() => setFilter(f.v)} aria-pressed={filter === f.v} className={cn("cursor-pointer rounded-full border px-3 py-1 text-xs font-medium", filter === f.v ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-border bg-white text-slate-600 hover:bg-slate-50")}>{f.l}</button>)}
        </div>
      </div>

      {blocks.length === 0 && Object.keys(pageRows).length === targets.length ? (
        <Card className="mt-4"><EmptyState title="Translated pages could not be compared" description="The translated page is missing or was not crawled. Check the mapping on the Pages screen." /></Card>
      ) : view === "side" ? (
        <div className="mt-4 space-y-4">
          {shown.length === 0 && <Card><EmptyState title="No blocks match this filter" /></Card>}
          {shown.map((b) => (
            <Card key={b.idx} className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50/70 px-4 py-2.5">
                <div className="flex items-center gap-2"><span className="flex h-6 w-6 items-center justify-center rounded bg-white text-xs font-semibold text-slate-500 ring-1 ring-border">{b.idx >= 0 ? b.idx + 1 : "M"}</span><h3 className="text-sm font-semibold text-slate-900">{b.name}</h3><Badge>{b.type}</Badge></div>
                <div className="flex flex-wrap gap-1.5">{targets.map((l) => { const s = bStatus(b, l); return <span key={l} className="flex items-center gap-1"><LangChip lang={l} />{s ? <StatusBadge status={s} manual={!!b.perLang[l]?.block?.manual_status} /> : <Badge tone="pink">Missing</Badge>}</span>; })}</div>
              </div>
              {targets.map((l) => { const st = b.perLang[l]?.block?.structure ? JSON.parse(b.perLang[l].block!.structure!).issues as string[] : []; return st?.length ? <p key={l} className="border-b border-amber-100 bg-amber-50/60 px-4 py-1.5 text-xs text-amber-800"><LangChip lang={l} /> {st.join(" · ")}</p> : null; })}
              <div>
                {b.elements.map((e) => (
                  <div key={e.k} className="grid gap-px border-b border-border/60 last:border-0" style={{ gridTemplateColumns: cols }}>
                    <div className="min-w-0 p-2"><p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{e.name}</p>
                      {e.kind === "image" ? <Thumb src={e.ref} /> : <p className="whitespace-pre-wrap break-words text-[13px] text-slate-900">{e.ref || "—"}</p>}</div>
                    {targets.map((l) => <div key={l} className="min-w-0 p-1.5"><ElementCell r={b.perLang[l]?.els.get(e.k)} kind={e.kind} /></div>)}
                  </div>
                ))}
                {b.elements.length === 0 && <p className="p-4 text-sm text-pink-700">The whole block is missing from {targets.filter((l) => bStatus(b, l) === "Missing").map(langName).join(", ") || "the translated page"}.</p>}
              </div>
            </Card>
          ))}
          {extras.length > 0 && (filter === "all") && <Card><CardBody><h3 className="mb-2 text-sm font-semibold text-slate-900">Unexpected extra blocks in translated pages</h3><ul className="space-y-1 text-sm text-slate-600">{extras.map((b) => <li key={b.idx}>{targets.filter((l) => b.perLang[l]?.block).map((l) => <LangChip key={l} lang={l} />)} {b.name}</li>)}</ul></CardBody></Card>}
        </div>
      ) : view === "detail" ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-[260px_1fr]">
          <Card className="h-fit overflow-hidden"><ul className="max-h-[70vh] divide-y divide-border overflow-y-auto">
            {shown.map((b) => <li key={b.idx}><button onClick={() => setSel(b.idx)} className={cn("w-full cursor-pointer px-3 py-2.5 text-left hover:bg-slate-50", selBlock?.idx === b.idx && "bg-primary-soft")}><p className="line-clamp-1 text-sm font-medium text-slate-900">{b.name}</p><div className="mt-1 flex gap-1">{targets.map((l) => <span key={l} className={cn("h-2 w-6 rounded-full", STATUS_STYLE[(bStatus(b, l) ?? "Missing") as TranslationStatus].dot)} title={`${l}: ${bStatus(b, l) ?? "Missing"}`} />)}</div></button></li>)}
          </ul></Card>
          {selBlock ? (
            <Card className="overflow-hidden">
              <div className="border-b border-border px-5 py-3"><h3 className="font-semibold text-slate-900">{selBlock.name}</h3><p className="text-xs text-slate-500">{selBlock.type} · {selBlock.key}</p></div>
              <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm"><thead><tr className="border-b border-border bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><th className="px-4 py-2">Element</th><th className="px-4 py-2">{langName(data.defaultLang)}</th>{targets.map((l) => <th key={l} className="px-4 py-2">{langName(l)}</th>)}</tr></thead>
                <tbody>{selBlock.elements.map((e) => <tr key={e.k} className="border-b border-border/60 align-top"><td className="px-4 py-2 text-xs font-medium text-slate-500">{e.name}</td><td className="px-4 py-2">{e.kind === "image" ? <Thumb src={e.ref} /> : e.ref}</td>{targets.map((l) => { const r = selBlock.perLang[l]?.els.get(e.k); return <td key={l} className="px-4 py-2">{r ? <button onClick={() => setOpen(r.id)} className="cursor-pointer text-left"><div className="mb-1"><StatusBadge status={r.effective_status} manual={!!r.manual_status} /></div>{e.kind === "image" ? <Thumb src={r.target_text} /> : <p className="text-[13px]">{r.target_text || <span className="italic text-pink-600">missing</span>}</p>}</button> : <Badge tone="pink">Missing</Badge>}</td>; })}</tr>)}</tbody></table></div>
            </Card>
          ) : <Card><EmptyState title="No block selected" /></Card>}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="flex justify-end"><Button variant="secondary" onClick={capture} loading={capturing}><Camera className="h-4 w-4" />{visualGroups.length ? "Re-capture screenshots" : "Capture screenshots for this page"}</Button></div>
          {visualGroups.length === 0 ? <Card><EmptyState icon={Camera} title="No screenshots for this page yet" description="Screenshots are only captured on demand or for the most problematic pages (to keep audits fast). Needs Playwright Chromium." /></Card>
            : visualGroups.map(([idx, items]) => <VisualGroup key={idx} name={items[0].block_name} items={items.sort((a, b) => a.lang.localeCompare(b.lang))} defaultLang={data.defaultLang} />)}
        </div>
      )}
      <ResultSheet id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} />
    </>
  );
}

export default function ComparePage() { return <Suspense><Compare /></Suspense>; }
