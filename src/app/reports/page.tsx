"use client";
import { useState } from "react";
import useSWR from "swr";
import { Download, FileSpreadsheet, FileText, FileType2, GitCompare } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, DataTable, EmptyState, PageHeader, Select, UrlText, LangChip, Skeleton } from "@/components/ui";
import { api, qs, useToast, useWebsite } from "@/lib/client";
import { fmtDate } from "@/lib/utils";

interface Resp { types: { type: string; title: string; description: string }[]; history: { id: number; website: string; type: string; format: string; filename: string; rows: number; created_at: string }[]; jobs: { id: number; created_at: string; finished_at: string | null }[] }
interface Diff { fixed: string[][]; introduced: string[][]; fixedCount: number; introducedCount: number; persisting: number }

export default function ReportsPage() {
  const { current } = useWebsite();
  const toast = useToast();
  const { data, mutate } = useSWR<Resp>(current ? `/api/reports?websiteId=${current.id}` : null);
  const [jobId, setJobId] = useState("");
  const [from, setFrom] = useState("");
  const [diff, setDiff] = useState<Diff | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const jobs = data?.jobs ?? [];
  const to = jobId || String(jobs[0]?.id ?? "");

  async function download(type: string, format: string) {
    if (!current) return;
    const key = `${type}.${format}`;
    setBusy(key);
    try {
      const url = `/api/reports?${qs({ download: 1, type, format, websiteId: current.id, jobId: to, compareJobId: type === "diff" ? from : undefined })}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") || "")?.[1] || `${type}.${format}`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
      toast({ title: "Report downloaded", description: name, variant: "success" });
      void mutate();
    } catch (e) { toast({ title: "Export failed", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setBusy(null); }
  }
  async function runDiff() {
    if (!current) return;
    try { setDiff(await api<Diff>(`/api/reports?${qs({ diff: 1, websiteId: current.id, from, to })}`)); } catch (e) { toast({ title: "Comparison failed", description: String(e instanceof Error ? e.message : e), variant: "error" }); }
  }
  const FormatBtn = ({ type, f, icon: Icon, label }: { type: string; f: string; icon: typeof Download; label: string }) => (
    <Button size="sm" variant="secondary" loading={busy === `${type}.${f}`} disabled={!to || (type === "diff" && !from)} onClick={() => download(type, f)}><Icon className="h-3.5 w-3.5" />{label}</Button>
  );

  return (
    <>
      <PageHeader title="Reports" description="Export exact page URLs, block identifiers and problematic content as Excel, CSV or PDF, and compare audits to see what was fixed or introduced." />
      {!current ? null : !data ? <Skeleton className="h-64 w-full rounded-xl" /> : jobs.length === 0 ? (
        <Card><EmptyState icon={FileText} title="No completed audits to report on" description={`Run an audit for ${current.name} first.`} /></Card>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate-600">Report for audit
            <Select value={to} onChange={(e) => setJobId(e.target.value)} className="w-72" aria-label="Audit">{jobs.map((j) => <option key={j.id} value={j.id}>#{j.id} · {fmtDate(j.finished_at || j.created_at)}</option>)}</Select></div>
          <div className="grid gap-4 md:grid-cols-2">
            {data.types.filter((t) => t.type !== "diff").map((t) => (
              <Card key={t.type}><CardBody>
                <h3 className="text-sm font-semibold text-slate-900">{t.title}</h3><p className="mt-1 min-h-10 text-sm text-slate-500">{t.description}</p>
                <div className="mt-3 flex gap-2"><FormatBtn type={t.type} f="xlsx" icon={FileSpreadsheet} label="Excel" /><FormatBtn type={t.type} f="csv" icon={FileType2} label="CSV" /><FormatBtn type={t.type} f="pdf" icon={FileText} label="PDF" /></div>
              </CardBody></Card>
            ))}
          </div>

          <Card className="mt-6">
            <CardHeader title="Compare audits" description="Which translation issues were fixed or introduced between two audits?" />
            <CardBody>
              {jobs.length < 2 ? <p className="text-sm text-slate-500">You need at least two completed audits for this website.</p> : (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">Earlier <Select value={from} onChange={(e) => setFrom(e.target.value)} className="w-64" aria-label="Earlier audit"><option value="">Select…</option>{jobs.filter((j) => String(j.id) !== to).map((j) => <option key={j.id} value={j.id}>#{j.id} · {fmtDate(j.finished_at || j.created_at)}</option>)}</Select> → later #{to}
                    <Button onClick={runDiff} disabled={!from}><GitCompare className="h-4 w-4" />Compare</Button><FormatBtn type="diff" f="xlsx" icon={FileSpreadsheet} label="Excel" /><FormatBtn type="diff" f="csv" icon={FileType2} label="CSV" /></div>
                  {diff && (
                    <div className="mt-5">
                      <div className="mb-3 flex gap-3"><Badge tone="green" className="px-3 py-1 text-sm">{diff.fixedCount} fixed</Badge><Badge tone="red" className="px-3 py-1 text-sm">{diff.introducedCount} introduced</Badge><Badge className="px-3 py-1 text-sm">{diff.persisting} unchanged</Badge></div>
                      {[["Introduced issues", diff.introduced, "red"], ["Fixed issues", diff.fixed, "green"]].map(([title, rows, tone]) => (
                        <div key={String(title)} className="mt-4"><h4 className="mb-2 text-sm font-semibold text-slate-900">{String(title)}</h4>
                          <DataTable rows={rows as string[][]} rowKey={(r) => r.join("|")} empty={<p className="py-4 text-sm text-slate-500">None.</p>} columns={[
                            { key: "u", header: "Page", cell: (r) => <UrlText url={r[0]} /> }, { key: "l", header: "Lang", cell: (r) => <LangChip lang={r[1]} /> }, { key: "b", header: "Block", cell: (r) => r[2] }, { key: "e", header: "Element", cell: (r) => r[3] },
                            { key: "p", header: "Before → after", cell: (r) => <span className="text-xs">{r[4]} → <Badge tone={tone as "red"}>{r[5]}</Badge></span> }, { key: "c", header: "Content", cell: (r) => <span className="line-clamp-2 max-w-xs text-xs">{r[6]}</span> }]} /></div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </CardBody>
          </Card>

          <Card className="mt-6">
            <CardHeader title="Generated reports" description="History of exports for this website" />
            <DataTable rows={data.history} rowKey={(h) => h.id} empty={<EmptyState title="No exports yet" />} columns={[
              { key: "f", header: "File", cell: (h) => <span className="font-mono text-xs">{h.filename}</span> }, { key: "t", header: "Type", cell: (h) => h.type }, { key: "fm", header: "Format", cell: (h) => <Badge>{h.format.toUpperCase()}</Badge> }, { key: "r", header: "Rows", cell: (h) => h.rows }, { key: "d", header: "Generated", cell: (h) => fmtDate(h.created_at) }]} />
          </Card>
        </>
      )}
    </>
  );
}
