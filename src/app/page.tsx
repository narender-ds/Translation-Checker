"use client";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, Blocks, CalendarClock, FileSearch, FileText, Globe, Languages, PieChart, SplitSquareHorizontal, Play } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, DataTable, EmptyState, LangChip, PageHeader, Progress, Select, Skeleton, StatCard, StatusBadge, STATUS_STYLE, UrlText } from "@/components/ui";
import { useWebsite } from "@/lib/client";
import { fmtDate, fmtNum } from "@/lib/utils";
import type { LangStat } from "@/lib/stats";

interface Dash {
  totals: { websites: number; pagesDiscovered: number; pagesAudited: number; blocksAnalyzed: number; audits: number; lastAudit: string | null };
  completion: number; missingTranslations: number; partialBlocks: number; notTranslatedBlocks: number; pagesMissingLanguage: number; structureIssues: number; brokenImages: number;
  languages: LangStat[];
  perSite: { websiteId: number; name: string; jobId: number | null; completion: number }[];
  recent: { id: number; website_id: number; website: string; mode: string; status: string; created_at: string; finished_at: string | null; crawled: number; failed: number }[];
  critical: { ref_url: string; lang: string; website: string; website_id: number; score: number; nt: number; pt: number; ms: number }[];
  history: { id: number; website: string; date: string; completion: number }[];
}

const statusTone = (s: string) => (s === "completed" ? "green" : s === "running" || s === "queued" ? "indigo" : s === "failed" ? "red" : "amber");

export default function Dashboard() {
  const { websites } = useWebsite();
  const [site, setSite] = useState("");
  const { data, isLoading } = useSWR<Dash>(`/api/dashboard${site ? `?websiteId=${site}` : ""}`, { refreshInterval: 5000 });
  const hasAudit = (data?.perSite ?? []).some((s) => s.jobId);
  const targets = data?.languages.filter((l) => !l.isDefault) ?? [];
  const chart = targets.map((l) => ({ name: l.name, Translated: l.translated, "Partially Translated": l.partial, "Not Translated": l.notTranslated, Missing: l.missingBlocks, "Needs Review": l.review }));

  return (
    <>
      <PageHeader title="Dashboard" description="Translation health across your websites, computed from the most recent completed audit of each site."
        actions={<>
          <Select value={site} onChange={(e) => setSite(e.target.value)} className="w-48" aria-label="Filter by website">
            <option value="">All websites</option>
            {websites.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </Select>
          <Link href="/audits/new"><Button><Play className="h-4 w-4" />New audit</Button></Link>
        </>} />

      {isLoading ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      ) : !data ? null : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Websites" value={fmtNum(data.totals.websites)} icon={Globe} sub={`${data.totals.audits} audits run`} />
            <StatCard label="Pages discovered" value={fmtNum(data.totals.pagesDiscovered)} icon={FileSearch} tone="blue" />
            <StatCard label="Pages audited" value={fmtNum(data.totals.pagesAudited)} icon={FileText} tone="green" sub="crawled successfully" />
            <StatCard label="Blocks analysed" value={fmtNum(data.totals.blocksAnalyzed)} icon={Blocks} tone="slate" />
            <StatCard label="Translation completion" value={hasAudit ? `${data.completion}%` : "—"} icon={PieChart} tone={data.completion >= 90 ? "green" : "amber"} sub="blocks fully translated (FR/ES…)" />
            <StatCard label="Missing translations" value={fmtNum(data.missingTranslations)} icon={AlertTriangle} tone="pink" sub="blocks absent incl. missing pages" />
            <StatCard label="Partially translated blocks" value={fmtNum(data.partialBlocks)} icon={SplitSquareHorizontal} tone="amber" sub={`${fmtNum(data.notTranslatedBlocks)} not translated`} />
            <StatCard label="Pages missing a language" value={fmtNum(data.pagesMissingLanguage)} icon={Languages} tone="red" sub={`Last audit ${fmtDate(data.totals.lastAudit)}`} />
          </div>

          {!hasAudit ? (
            <Card className="mt-6"><EmptyState icon={CalendarClock} title="No completed audit yet" description="Add a website and run an audit. Every figure on this dashboard is calculated from real crawl and analysis data — nothing is pre-filled." action={<Link href="/audits/new"><Button>Start an audit</Button></Link>} /></Card>
          ) : (
            <>
              <Card className="mt-6">
                <CardHeader title="Language-wise statistics" description="Pages = logical pages in the reference language. Completion = share of applicable blocks that are fully translated." />
                <DataTable<LangStat> rows={data.languages} rowKey={(r) => r.lang}
                  columns={[
                    { key: "lang", header: "Language", cell: (r) => <div className="flex items-center gap-2"><LangChip lang={r.lang} /><span className="font-medium text-slate-900">{r.name}</span>{r.isDefault && <Badge tone="indigo">reference</Badge>}</div> },
                    { key: "pages", header: "Pages", cell: (r) => <span className="tabular-nums">{fmtNum(r.pages)}</span> },
                    { key: "tr", header: "Translated", cell: (r) => <span className="tabular-nums text-emerald-700">{fmtNum(r.available)}</span> },
                    { key: "ms", header: "Missing", cell: (r) => <span className={`tabular-nums ${r.missingPages ? "font-medium text-pink-700" : ""}`}>{fmtNum(r.missingPages)}</span> },
                    { key: "bl", header: "Blocks", cell: (r) => <span className="tabular-nums">{fmtNum(r.blocks)}</span> },
                    { key: "issues", header: "Issue blocks", cell: (r) => r.isDefault ? "—" : <span className="tabular-nums">{r.partial + r.notTranslated + r.missingBlocks}</span> },
                    { key: "c", header: "Completion", className: "min-w-44", cell: (r) => (
                      <div className="flex items-center gap-3"><Progress value={r.completion} className="w-24" tone={r.completion >= 90 ? "bg-emerald-500" : r.completion >= 60 ? "bg-amber-500" : "bg-red-500"} /><span className="w-12 font-medium tabular-nums text-slate-900">{r.completion}%</span></div>) },
                  ]} />
                <p className="border-t border-border px-5 py-2.5 text-xs text-slate-500">“Translated” = pages that exist in that language (page coverage). Block completion is shown in the last column.</p>
              </Card>

              <div className="mt-6 grid gap-6 lg:grid-cols-5">
                <Card className="lg:col-span-3">
                  <CardHeader title="Block status by language" description="Every analysed block, by translation status" />
                  <CardBody className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chart} layout="vertical" margin={{ left: 8, right: 16 }}>
                        <CartesianGrid horizontal={false} stroke="#eef0f5" />
                        <XAxis type="number" tick={{ fontSize: 12, fill: "#64748b" }} allowDecimals={false} />
                        <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: "#334155" }} width={70} />
                        <Tooltip cursor={{ fill: "#f8fafc" }} contentStyle={{ borderRadius: 8, border: "1px solid #e4e7ee", fontSize: 12 }} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {(["Translated", "Partially Translated", "Not Translated", "Missing", "Needs Review"] as const).map((k) => <Bar key={k} dataKey={k} stackId="a" fill={STATUS_STYLE[k].hex} />)}
                      </BarChart>
                    </ResponsiveContainer>
                  </CardBody>
                </Card>
                <Card className="lg:col-span-2">
                  <CardHeader title="Completion over time" description="One point per completed audit" />
                  <CardBody className="h-72">
                    {data.history.length < 2 ? <EmptyState title="Run another audit" description="Trends appear once a website has at least two completed audits." /> : (
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={data.history.map((h) => ({ ...h, label: `#${h.id}` }))} margin={{ left: -16, right: 8 }}>
                          <CartesianGrid vertical={false} stroke="#eef0f5" />
                          <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#64748b" }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: "#64748b" }} unit="%" />
                          <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid #e4e7ee", fontSize: 12 }} />
                          <Line type="monotone" dataKey="completion" stroke="#4f46e5" strokeWidth={2.5} dot={{ r: 3 }} name="Completion %" />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </CardBody>
                </Card>
              </div>

              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader title="Critical issues" description="Pages with the most translation problems" action={<Link href="/block-analysis" className="text-xs font-medium text-indigo-600 hover:underline">All issues →</Link>} />
                  {data.critical.length === 0 ? <EmptyState title="No issues found" description="Great — nothing is flagged in the latest audits." /> : (
                    <ul className="divide-y divide-border">
                      {data.critical.map((c) => (
                        <li key={`${c.ref_url}${c.lang}`}>
                          <Link href={`/compare?websiteId=${c.website_id}&refUrl=${encodeURIComponent(c.ref_url)}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                            <div className="min-w-0"><UrlText plain url={c.ref_url} className="block truncate" /><p className="mt-0.5 text-xs text-slate-500">{c.website}</p></div>
                            <div className="flex shrink-0 items-center gap-1.5"><LangChip lang={c.lang} />{c.nt > 0 && <Badge tone="red">{c.nt} not tr.</Badge>}{c.pt > 0 && <Badge tone="amber">{c.pt} partial</Badge>}{c.ms > 0 && <Badge tone="pink">{c.ms} missing</Badge>}</div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
                <Card>
                  <CardHeader title="Recent audits" action={<Link href="/audits" className="text-xs font-medium text-indigo-600 hover:underline">History →</Link>} />
                  <ul className="divide-y divide-border">
                    {data.recent.map((j) => (
                      <li key={j.id}>
                        <Link href={`/audits/${j.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                          <div><p className="text-sm font-medium text-slate-900">#{j.id} · {j.website}</p><p className="text-xs text-slate-500">{fmtDate(j.finished_at || j.created_at)} · {j.mode} · {j.crawled} pages crawled{j.failed ? `, ${j.failed} failed` : ""}</p></div>
                          <Badge tone={statusTone(j.status) as "green"}>{j.status}</Badge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
              {(data.structureIssues > 0 || data.brokenImages > 0) && (
                <p className="mt-4 text-xs text-slate-500">Also flagged: {data.structureIssues} blocks with structure differences · {data.brokenImages} broken image URLs. <StatusBadge status="Needs Review" /> items need manual confirmation.</p>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
