"use client";
import { useState } from "react";
import useSWR from "swr";
import { Boxes, Download } from "lucide-react";
import { Badge, Button, Card, EmptyState, Input, LangChip, PageHeader, Select, StatusBadge, Tabs, UrlText, DataTable, STATUS_STYLE, useDebounced, type Column } from "@/components/ui";
import { ResultSheet, type ResultRow } from "@/components/result-sheet";
import { qs, useWebsite } from "@/lib/client";
import { ALL_STATUSES } from "@/lib/types";
import { cn } from "@/lib/utils";
import Link from "next/link";

interface Resp { rows: ResultRow[]; total: number; page: number; pageSize: number; counts: { s: string; c: number }[]; jobId: number | null }

export default function BlockAnalysis() {
  const { current } = useWebsite();
  const [level, setLevel] = useState<"element" | "block">("element");
  const [lang, setLang] = useState("");
  const [status, setStatus] = useState<string[]>(["Not Translated", "Partially Translated", "Missing"]);
  const [kind, setKind] = useState("");
  const [blockType, setBlockType] = useState("");
  const [structure, setStructure] = useState(false);
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState("url");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [open, setOpen] = useState<number | null>(null);

  const params = { websiteId: current?.id, level, lang, status: status.join(","), kind, blockType, structureIssues: structure, q: dq, page, pageSize, sort, order };
  const { data, isLoading, mutate } = useSWR<Resp>(current ? `/api/results?${qs(params)}` : null, { keepPreviousData: true });
  const toggle = (s: string) => { setStatus((x) => (x.includes(s) ? x.filter((y) => y !== s) : [...x, s])); setPage(1); };
  const onSort = (k: string) => { if (sort === k) setOrder(order === "asc" ? "desc" : "asc"); else { setSort(k); setOrder("asc"); } };
  const counts = new Map((data?.counts ?? []).map((c) => [c.s, c.c]));
  const targets = current?.languages.filter((l) => !l.is_default) ?? [];

  const cols: Column<ResultRow>[] = [
    { key: "url", header: "Page URL", sortKey: "url", className: "min-w-56", cell: (r) => <UrlText url={r.ref_url} /> },
    { key: "block", header: "Block name", sortKey: "block", className: "min-w-44", cell: (r) => <div><p className="font-medium text-slate-900">{r.block_name}</p><p className="text-xs text-slate-500">{r.block_type} · #{r.block_idx}</p></div> },
    { key: "bundle", header: "Bundle ID", sortKey: "bundle", className: "min-w-32", cell: (r) => r.bundle_id ? <div className="flex max-w-56 flex-wrap gap-1">{r.bundle_id.split(/,\s*/).map((b) => <code key={b} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-800">{b}</code>)}</div> : <span className="text-xs text-slate-400">—</span> },
    { key: "lang", header: "Lang", sortKey: "lang", cell: (r) => <LangChip lang={r.lang} /> },
    ...(level === "element" ? [{ key: "el", header: "Element", sortKey: "element", cell: (r: ResultRow) => r.element_name } as Column<ResultRow>] : []),
    { key: "status", header: "Status", sortKey: "status", cell: (r) => <StatusBadge status={r.effective_status} manual={!!r.manual_status} /> },
    { key: "en", header: "English content", className: "max-w-64", cell: (r) => <p className="line-clamp-2 max-w-64 text-xs text-slate-700">{r.element_kind === "image" ? <span className="font-mono">{(r.ref_text || "").split("/").pop()}</span> : r.ref_text || "—"}</p> },
    { key: "tr", header: "Translated content", className: "max-w-64", cell: (r) => <p className="line-clamp-2 max-w-64 text-xs text-slate-700">{r.element_kind === "image" ? <span className="font-mono">{(r.target_text || "").split("/").pop() || "—"}</span> : r.target_text || <span className="text-pink-600">missing</span>}</p> },
    { key: "conf", header: "Conf.", sortKey: "confidence", cell: (r) => <span className="text-xs tabular-nums text-slate-500">{r.confidence === null ? "—" : `${Math.round(r.confidence * 100)}%`}</span> },
  ];

  return (
    <>
      <PageHeader title="Block Analysis" description="Every content block of each reference page, checked element by element (headings, descriptions, buttons, labels, captions, image alt text and images) in every language. Click a row for the full analysis."
        actions={current && <a href={`/api/reports?download=1&type=issues&format=xlsx&websiteId=${current.id}`}><Button variant="secondary"><Download className="h-4 w-4" />Export issues (Excel)</Button></a>} />
      <Card>
        <div className="space-y-3 border-b border-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={level} onChange={(v) => { setLevel(v); setPage(1); }} tabs={[{ value: "element", label: "Elements" }, { value: "block", label: "Whole blocks" }]} />
            <Input placeholder="Search URL, bundle ID, block or content…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="w-72" aria-label="Search" />
            <Select value={lang} onChange={(e) => { setLang(e.target.value); setPage(1); }} className="w-40" aria-label="Language"><option value="">All languages</option>{targets.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select>
            {level === "element" && <Select value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} className="w-44" aria-label="Element type"><option value="">All element types</option>{[["heading", "Headings"], ["paragraph", "Descriptions"], ["list_item", "List items"], ["button", "Buttons"], ["link", "Links"], ["label", "Labels / placeholders"], ["caption", "Captions"], ["image_alt", "Image alt text"], ["image", "Images"], ["meta", "Page title / meta"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>}
            <Select value={blockType} onChange={(e) => { setBlockType(e.target.value); setPage(1); }} className="w-40" aria-label="Block type"><option value="">All block types</option>{["hero", "header", "footer", "navigation", "form", "carousel", "accordion", "cta", "testimonial", "grid", "gallery", "media-text", "text", "meta", "cookie"].map((t) => <option key={t} value={t}>{t}</option>)}</Select>
            <label className="flex cursor-pointer items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" checked={structure} onChange={(e) => { setStructure(e.target.checked); if (e.target.checked) setLevel("block"); setPage(1); }} className="accent-indigo-600" />Structure differences</label>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status filter">
            {ALL_STATUSES.filter((s) => s !== "Translated" || true).map((s) => (
              <button key={s} onClick={() => toggle(s)} aria-pressed={status.includes(s)}
                className={cn("flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors", status.includes(s) ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-border bg-white text-slate-500 hover:bg-slate-50")}>
                <span className={cn("h-2 w-2 rounded-full", STATUS_STYLE[s].dot)} />{s}<span className="tabular-nums text-slate-400">{counts.get(s) ?? 0}</span>
              </button>
            ))}
            {status.length > 0 && <button onClick={() => setStatus([])} className="cursor-pointer px-2 text-xs text-indigo-600 hover:underline">Show all</button>}
          </div>
        </div>
        {data && !data.jobId ? <EmptyState icon={Boxes} title="No audit results yet" description="Run an audit to analyse content blocks." action={<Link href="/audits/new"><Button>Start audit</Button></Link>} /> : (
          <DataTable columns={cols} rows={data?.rows} loading={isLoading} rowKey={(r) => r.id} sort={sort} order={order} onSort={onSort} onRowClick={(r) => setOpen(r.id)}
            empty={<EmptyState title="No matching results" description="Try clearing a filter — or great news, nothing is flagged." />}
            page={page} pageSize={pageSize} total={data?.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">{data?.jobId && <>Results from audit <Badge>#{data.jobId}</Badge> · </>}Brand names, codes, numbers and URLs are never flagged. Short ambiguous text is marked <StatusBadge status="Needs Review" /> instead of guessing.</p>
      <ResultSheet id={open} onClose={() => setOpen(null)} onChanged={() => void mutate()} />
    </>
  );
}
