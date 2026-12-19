"use client";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { useRouter } from "next/navigation";
import { Link2, Pencil, Columns3 } from "lucide-react";
import { Badge, Button, Card, Checkbox, DataTable, Dialog, EmptyState, ErrorNote, Input, Label, LangChip, Select, UrlText, useDebounced, type Column } from "@/components/ui";
import { api, qs, useToast } from "@/lib/client";
import { STATUS_STYLE, pct } from "@/components/ui";
import type { Website } from "@/lib/types";

export interface LangCell {
  url: string | null; targetPageId: number | null; method: string; confidence?: number; status: string; manual?: boolean; notes?: string; targetHttp?: number | null; linkedFrom?: string[];
  counts?: Record<string, number>; issues?: number; bundles?: string[];
}
export interface PageRow { refUrl: string | null; refPageId: number | null; title: string; orphan?: boolean; broken?: boolean; langs: Record<string, LangCell>; issues: number; missing: number; uncertain: number }
export interface PagesResp { jobId: number | null; languages: Website["languages"]; total: number; page: number; pageSize: number; rows: PageRow[]; discovered?: { id: number; url: string; lang: string | null; state: string; title: string | null }[] }

export function CountsBar({ counts }: { counts?: Record<string, number> }) {
  const order = ["Translated", "Partially Translated", "Not Translated", "Missing", "Needs Review", "Not Applicable"] as const;
  const total = order.reduce((n, k) => n + (counts?.[k] || 0), 0);
  if (!total) return <span className="counts-bar__empty">no blocks</span>;
  return (
    <div className="counts-bar">
      <div className="counts-bar__track" title={order.filter((k) => counts?.[k]).map((k) => `${k}: ${counts?.[k]}`).join("\n")}>
        {order.map((k) => counts?.[k] ? <div key={k} className={`${pct((counts[k] / total) * 100)} ${STATUS_STYLE[k].seg}`} /> : null)}
      </div>
      <p className="counts-bar__caption">{counts?.Translated || 0}/{total} translated{(counts?.["Needs Review"] || 0) > 0 ? ` · ${counts?.["Needs Review"]} review` : ""}</p>
    </div>
  );
}

const methodLabel: Record<string, string> = { "sitemap-hreflang": "sitemap hreflang", hreflang: "hreflang", "hreflang-reverse": "reverse hreflang", "language-switcher": "lang switcher", "url-pattern": "URL pattern", "content-similarity": "content similarity", manual: "manual", configured: "configured", none: "—" };

export function PageTable({ website, variant, jobId }: { website: Website; variant: "audit" | "mapping"; jobId?: number | null }) {
  const router = useRouter();
  const toast = useToast();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [missingLang, setMissingLang] = useState("");
  const [mappingStatus, setMappingStatus] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState("url");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [editing, setEditing] = useState<{ row: PageRow; lang: string } | null>(null);
  const key = `/api/pages?${qs({ websiteId: website.id, jobId, q: dq, missingLang, mappingStatus, page, pageSize, sort, order })}`;
  const { data, isLoading, mutate } = useSWR<PagesResp>(key);
  const targets = website.languages.filter((l) => !l.is_default);

  const onSort = (k: string) => { if (sort === k) setOrder(order === "asc" ? "desc" : "asc"); else { setSort(k); setOrder("asc"); } setPage(1); };
  const compareHref = (r: PageRow) => `/compare?websiteId=${website.id}&refUrl=${encodeURIComponent(r.refUrl!)}${data?.jobId ? `&jobId=${data.jobId}` : ""}`;

  const cols: Column<PageRow>[] = [
    { key: "url", header: "Page (reference)", sortKey: "url", className: "page-table__col--page", cell: (r) => r.refUrl ? (
      <div><UrlText url={r.refUrl} /><p className="page-table__title">{r.title}</p></div>
    ) : <div>{r.broken ? <Badge tone="red">broken link · {Object.keys(r.langs)[0]?.toUpperCase()}</Badge> : <Badge tone="amber">only in {Object.keys(r.langs)[0]?.toUpperCase()}</Badge>}<p className="page-table__orphan-url"><UrlText url={Object.values(r.langs)[0]?.url} /></p></div> },
    ...targets.map<Column<PageRow>>((l) => ({
      key: l.code, header: <span className="page-table__lang-heading"><LangChip lang={l.code} />{l.name}</span>, className: "page-table__col--lang",
      cell: (r) => {
        const c = r.langs[l.code];
        if (!c) return <span className="page-table__empty-cell">—</span>;
        if (r.orphan) return <div><span className="page-table__note">{c.notes}</span>{!!c.linkedFrom?.length && <div className="page-table__linked-from">Linked from: {c.linkedFrom.map((u) => <p key={u} className="page-table__linked-path">{u.replace(/^https?:\/\/[^/]+/, "") || "/"}</p>)}</div>}</div>;
        if (c.status === "missing") return <div><Badge tone="pink">Page missing</Badge><p className="page-table__missing-note">{c.manual ? "marked: no translation" : c.notes}</p>{!!c.bundles?.length && <div className="page-table__bundles"><p className="page-table__bundles-label">Untranslated bundles:</p><div className="page-table__bundle-list">{c.bundles.map((b) => <code key={b} className="page-table__bundle">{b}</code>)}</div></div>}</div>;
        if (variant === "audit") return <div className="page-table__audit-cell"><CountsBar counts={c.counts} />{c.status === "uncertain" && <Badge tone="blue">mapping uncertain</Badge>}</div>;
        return (
          <div>
            <UrlText url={c.url} />
            <div className="page-table__mapping-meta">
              <Badge tone={c.status === "uncertain" ? "blue" : c.method === "manual" ? "indigo" : "green"}>{methodLabel[c.method] || c.method}</Badge>
              {c.confidence !== undefined && <span className="page-table__confidence">{Math.round(c.confidence * 100)}%</span>}
              {c.targetHttp && c.targetHttp >= 400 && <Badge tone="red">HTTP {c.targetHttp}</Badge>}
            </div>
          </div>
        );
      },
    })),
    { key: "issues", header: "Issues", sortKey: "issues", cell: (r) => (r.refUrl ? (r.issues + r.missing > 0 ? <Badge tone="red">{r.issues + r.missing}</Badge> : <Badge tone="green">none</Badge>) : "—") },
    { key: "act", header: "", cell: (r) => r.refUrl && (
      <div className="page-table__actions" onClick={(e) => e.stopPropagation()}>
        <Link href={compareHref(r)} title="Compare languages"><Button size="sm" variant="soft" aria-label="Compare languages"><Columns3 className="icon-sm" /><span className="sr-only">Compare</span></Button></Link>
        {variant === "mapping" && targets.length > 0 && <Button size="sm" variant="ghost" onClick={() => setEditing({ row: r, lang: targets.find((t) => r.langs[t.code]?.status !== "mapped")?.code ?? targets[0].code })} aria-label="Edit mapping"><Pencil className="icon-sm" /></Button>}
      </div>) },
  ];

  return (
    <Card>
      <div className="page-table__toolbar">
        <Input placeholder="Search URL or title…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="page-table__search" aria-label="Search pages" />
        <Select value={missingLang} onChange={(e) => { setMissingLang(e.target.value); setPage(1); }} className="page-table__filter--language" aria-label="Missing in language">
          <option value="">Any language</option>{targets.map((l) => <option key={l.code} value={l.code}>Missing in {l.name}</option>)}
        </Select>
        <Select value={mappingStatus} onChange={(e) => { setMappingStatus(e.target.value); setPage(1); }} className="page-table__filter--status" aria-label="Filter">
          <option value="">All pages</option><option value="issues">With translation issues</option><option value="missing">With a missing language</option><option value="uncertain">Uncertain mapping</option><option value="orphan">Exist in one language only</option><option value="broken">Broken links (404)</option>
        </Select>
        {data && <span className="page-table__summary">{data.total} page{data.total === 1 ? "" : "s"}{data.jobId ? ` · audit #${data.jobId}` : ""}</span>}
      </div>
      {data && !data.jobId ? (
        <EmptyState icon={Link2} title="No audit has been run yet" description="Run an audit to discover pages, map them across languages and analyse translations." action={<Link href={`/audits/new?websiteId=${website.id}`}><Button>Start audit</Button></Link>} />
      ) : (
        <DataTable columns={cols} rows={data?.rows} loading={isLoading} rowKey={(r) => `${r.refUrl}|${r.orphan ? Object.values(r.langs)[0]?.url : ""}`} sort={sort} order={order} onSort={onSort}
          onRowClick={(r) => r.refUrl && router.push(compareHref(r))}
          page={page} pageSize={pageSize} total={data?.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
      )}
      {editing && <MappingDialog website={website} row={editing.row} lang={editing.lang} onClose={() => setEditing(null)} onSaved={() => { void mutate(); toast({ title: "Mapping saved", description: "Run “Re-analyse only” to apply it to the audit results.", variant: "success" }); }} />}
    </Card>
  );
}

function MappingDialog({ website, row, lang: initial, onClose, onSaved }: { website: Website; row: PageRow; lang: string; onClose: () => void; onSaved: () => void }) {
  const [lang, setLang] = useState(initial);
  const [target, setTarget] = useState(row.langs[initial]?.url ?? "");
  const [none, setNone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rerun, setRerun] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { data: cands } = useSWR<{ discovered: { url: string; lang: string }[] }>(`/api/pages?${qs({ websiteId: website.id, pageSize: 1, jobId: 0 })}`);
  void cands;
  async function save() {
    setBusy(true); setError(null);
    try {
      await api("/api/mappings", { method: "POST", json: { websiteId: website.id, refUrl: row.refUrl, lang, targetUrl: none ? null : target } });
      if (rerun) {
        const r = await api<{ id: number }>("/api/audits", { method: "POST", json: { websiteId: website.id, config: { mode: "analyze" } } });
        onSaved(); onClose(); router.push(`/audits/${r.id}`); return;
      }
      onSaved(); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }
  const cur = row.langs[lang];
  return (
    <Dialog open onClose={onClose} title="Manual page mapping" description="Override the automatic match when it is wrong or uncertain."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy} disabled={!none && !target.trim()}>Save mapping</Button></>}>
      <div className="mapping-dialog">
        <ErrorNote error={error} />
        <div><Label>Reference page</Label><UrlText url={row.refUrl} /></div>
        <div><Label>Language</Label><Select value={lang} onChange={(e) => { setLang(e.target.value); setTarget(row.langs[e.target.value]?.url ?? ""); }}>{website.languages.filter((l) => !l.is_default).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select></div>
        {cur && <p className="mapping-dialog__current">Current: {cur.url ? <UrlText url={cur.url} /> : "no page"} ({methodLabel[cur.method] || cur.method}{cur.confidence ? `, ${Math.round(cur.confidence * 100)}%` : ""})</p>}
        <div><Label>Translated page URL</Label><Input value={target} disabled={none} onChange={(e) => setTarget(e.target.value)} placeholder={`${website.languages.find((l) => l.code === lang)?.url_prefix}…`} className="mapping-dialog__url-input" /></div>
        <Checkbox checked={none} onChange={(e) => setNone(e.target.checked)} label="This page intentionally has no translation" hint="It will be reported as a missing page." />
        <Checkbox checked={rerun} onChange={(e) => setRerun(e.target.checked)} label="Re-analyse now" hint="Crawls the new target if needed and re-runs the translation analysis." />
      </div>
    </Dialog>
  );
}
