"use client";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { FileSearch, Pencil, Play } from "lucide-react";
import { Badge, Button, Card, CardHeader, DataTable, EmptyState, Input, LangChip, PageHeader, Select, Skeleton, UrlText, ErrorNote } from "@/components/ui";
import { WebsiteFormDialog } from "@/components/website-form";
import { api, useToast, useWebsite } from "@/lib/client";
import { duration, fmtDate } from "@/lib/utils";
import type { Website } from "@/lib/types";

interface Detail {
  website: Website; byLang: { lang: string | null; state: string; c: number }[]; sitemaps: { url: string; kind: string; count: number; error?: string }[];
  pages: { id: number; url: string; lang: string | null; state: string; status_code: number | null; title: string | null; source: string | null; block_count: number | null; fetched_at: string | null }[];
  errors: { stage: string; c: number }[]; latestJobId: number | null;
  jobs: { id: number; mode: string; status: string; created_at: string; finished_at: string | null; started_at: string | null; crawled: number; failed: number; blocks: number; discovered: number; summary: { completion?: number } | null; error: string | null }[];
}

const stateTone = (s: string) => (s === "crawled" ? "green" : s === "failed" || s === "robots_blocked" ? "red" : s === "pending" ? "amber" : "slate") as "green";

export default function WebsiteDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error, isLoading, mutate } = useSWR<Detail>(`/api/websites/${id}`, { refreshInterval: 8000 });
  const { reload, setCurrentId } = useWebsite();
  const [edit, setEdit] = useState(false);
  const [q, setQ] = useState("");
  const [lang, setLang] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const filtered = useMemo(() => (data?.pages ?? []).filter((p) => (!lang || p.lang === lang) && (!q || `${p.url} ${p.title}`.toLowerCase().includes(q.toLowerCase()))), [data, q, lang]);

  async function discover() {
    setBusy(true);
    try {
      const r = await api<{ id: number }>("/api/audits", { method: "POST", json: { websiteId: Number(id), config: { mode: "discover" } } });
      toast({ title: "URL discovery started", description: "Reading robots.txt and sitemaps…", variant: "info" });
      router.push(`/audits/${r.id}`);
    } catch (e) { toast({ title: "Could not start", description: String(e instanceof Error ? e.message : e), variant: "error" }); setBusy(false); }
  }

  if (error) return <ErrorNote error={error} />;
  if (isLoading || !data) return <Skeleton className="website-detail__skeleton" />;
  const w = data.website;
  const total = (l: string | null) => data.byLang.filter((x) => x.lang === l).reduce((n, x) => n + x.c, 0);
  const crawled = (l: string | null) => data.byLang.find((x) => x.lang === l && x.state === "crawled")?.c ?? 0;

  return (
    <>
      <PageHeader title={w.name} description={<a href={w.base_url} target="_blank" rel="noreferrer" className="website-detail__url">{w.base_url}</a>}
        actions={<>
          <Button variant="secondary" onClick={() => setEdit(true)}><Pencil className="icon" />Configure</Button>
          <Button variant="secondary" onClick={discover} loading={busy}><FileSearch className="icon" />Discover URLs</Button>
          <Link href={`/audits/new?websiteId=${w.id}`} onClick={() => setCurrentId(w.id)}><Button><Play className="icon" />Start audit</Button></Link>
        </>} />

      <div className="website-detail__layout">
        <Card className="website-detail__languages-card">
          <CardHeader title="Languages" description="URL prefixes decide which language a discovered URL belongs to" />
          <DataTable rows={w.languages} rowKey={(l) => l.code} columns={[
            { key: "l", header: "Language", cell: (l) => <div className="website-detail__language"><LangChip lang={l.code} /><span className="website-detail__value">{l.name}</span>{l.is_default && <Badge tone="indigo">reference</Badge>}</div> },
            { key: "p", header: "URL prefix", cell: (l) => <span className="website-detail__mono">{l.url_prefix}</span> },
            { key: "d", header: "Discovered", cell: (l) => <span className="website-detail__number">{total(l.code)}</span> },
            { key: "c", header: "Crawled", cell: (l) => <span className="website-detail__number">{crawled(l.code)}</span> },
          ]} />
        </Card>
        <Card>
          <CardHeader title="Crawl settings" action={<Button size="sm" variant="ghost" onClick={() => setEdit(true)}>Edit</Button>} />
          <dl className="website-detail__settings">
            {[["Sitemap", w.sitemap_url ? "configured" : "auto-detect"], ["Crawl depth", w.crawl_depth], ["Max pages / lang", w.max_pages], ["Concurrency", w.concurrency], ["Delay", `${w.delay_ms} ms`], ["Rendering", w.render_mode]].map(([k, v]) => <div key={String(k)}><dt className="website-detail__label">{k}</dt><dd className="website-detail__value">{v}</dd></div>)}
            <div className="website-detail__setting--wide"><dt className="website-detail__label">Include / exclude</dt><dd className="website-detail__patterns">{w.include_patterns.length ? w.include_patterns.join(", ") : "(all)"} / {w.exclude_patterns.length ? w.exclude_patterns.join(", ") : "(none)"}</dd></div>
          </dl>
        </Card>
      </div>

      <Card className="website-detail__section">
        <CardHeader title="Sitemap information" description="From the last discovery or audit run" />
        {data.sitemaps.length === 0 ? <EmptyState title="No sitemap data yet" description="Run “Discover URLs” to read robots.txt and sitemap.xml (including nested sitemap indexes and hreflang alternates)." /> : (
          <DataTable rows={data.sitemaps} rowKey={(s) => s.url} columns={[
            { key: "u", header: "Sitemap", cell: (s) => <UrlText url={s.url} /> },
            { key: "k", header: "Type", cell: (s) => <Badge tone={s.kind === "error" ? "red" : s.kind === "index" ? "indigo" : "green"}>{s.kind === "index" ? "sitemap index" : s.kind === "urlset" ? "URL set" : "error"}</Badge> },
            { key: "n", header: "Entries", cell: (s) => s.count },
            { key: "e", header: "Note", cell: (s) => <span className="website-detail__error">{s.error}</span> },
          ]} />
        )}
      </Card>

      <Card className="website-detail__section">
        <CardHeader title="Discovered URLs" description={`${filtered.length} of ${data.pages.length} shown (first 500)`}
          action={<div className="website-detail__url-filters"><Input placeholder="Filter URLs…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="website-detail__url-search" /><Select value={lang} onChange={(e) => { setLang(e.target.value); setPage(1); }} className="website-detail__language-select" aria-label="Language"><option value="">All languages</option>{w.languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select></div>} />
        <DataTable rows={filtered.slice((page - 1) * pageSize, page * pageSize)} rowKey={(p) => p.id} page={page} pageSize={pageSize} total={filtered.length} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }}
          empty={<EmptyState title="No URLs discovered" description="Run URL discovery or an audit to populate this list." />}
          columns={[
            { key: "u", header: "URL", cell: (p) => <UrlText url={p.url} /> },
            { key: "l", header: "Lang", cell: (p) => (p.lang ? <LangChip lang={p.lang} /> : "—") },
            { key: "t", header: "Title", cell: (p) => <span className="website-detail__page-title">{p.title || "—"}</span> },
            { key: "s", header: "State", cell: (p) => <Badge tone={stateTone(p.state)}>{p.state}{p.status_code && p.state === "failed" ? ` ${p.status_code}` : ""}</Badge> },
            { key: "b", header: "Blocks", cell: (p) => p.block_count ?? "—" },
            { key: "src", header: "Found via", cell: (p) => <span className="website-detail__label">{p.source}</span> },
          ]} />
      </Card>

      <Card className="website-detail__section">
        <CardHeader title="Audit history" description="Every audit keeps its own results so you can compare runs in Reports" />
        <DataTable rows={data.jobs} rowKey={(j) => j.id} onRowClick={(j) => router.push(`/audits/${j.id}`)}
          empty={<EmptyState title="No audits yet" />}
          columns={[
            { key: "id", header: "#", cell: (j) => <span className="website-detail__job-id">#{j.id}</span> },
            { key: "m", header: "Mode", cell: (j) => j.mode },
            { key: "s", header: "Status", cell: (j) => <Badge tone={j.status === "completed" ? "green" : j.status === "running" ? "indigo" : j.status === "failed" ? "red" : "amber"}>{j.status}</Badge> },
            { key: "d", header: "Started", cell: (j) => fmtDate(j.started_at || j.created_at) },
            { key: "du", header: "Duration", cell: (j) => duration(j.started_at, j.finished_at) },
            { key: "p", header: "Pages", cell: (j) => `${j.crawled}${j.failed ? ` (+${j.failed} failed)` : ""}` },
            { key: "b", header: "Blocks", cell: (j) => j.blocks },
            { key: "c", header: "Completion", cell: (j) => (j.summary?.completion !== undefined ? `${j.summary.completion}%` : "—") },
          ]} />
      </Card>
      {data.errors.length > 0 && <p className="website-detail__footnote">Last audit logged: {data.errors.map((e) => `${e.c} ${e.stage}`).join(", ")} issue(s).</p>}

      <WebsiteFormDialog open={edit} website={w} onClose={() => setEdit(false)} onSaved={() => { reload(); void mutate(); }} />
    </>
  );
}
