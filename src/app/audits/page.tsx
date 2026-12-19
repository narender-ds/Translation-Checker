"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Play } from "lucide-react";
import { Badge, Button, Card, CardBody, DataTable, EmptyState, PageHeader, Select, Tabs } from "@/components/ui";
import { PageTable } from "@/components/page-table";
import { useWebsite } from "@/lib/client";
import { duration, fmtDate } from "@/lib/utils";

interface JobRow { id: number; website: string; mode: string; status: string; created_at: string; started_at: string | null; finished_at: string | null; crawled: number; failed: number; blocks: number; summary: { completion?: number } | null }

export default function AuditsPage() {
  const { current } = useWebsite();
  const router = useRouter();
  const [tab, setTab] = useState<"results" | "history">("results");
  const [jobId, setJobId] = useState<number | null>(null);
  const { data: jobs, isLoading } = useSWR<JobRow[]>(current ? `/api/audits?websiteId=${current.id}` : null, { refreshInterval: 5000 });
  const done = jobs?.filter((j) => j.status === "completed" && j.mode !== "discover") ?? [];

  return (
    <>
      <PageHeader title="Translation Audits" description="Page-wise and language-wise translation status from each audit. Select a row to compare the page across languages."
        actions={<><Tabs value={tab} onChange={setTab} tabs={[{ value: "results", label: "Results" }, { value: "history", label: "History", count: jobs?.length }]} /><Link href="/audits/new"><Button><Play className="h-4 w-4" />New audit</Button></Link></>} />
      {!current ? null : tab === "results" ? (
        <>
          {done.length > 1 && (
            <div className="mb-4 flex items-center gap-2 text-sm text-slate-600">Showing audit <Select value={jobId ?? ""} onChange={(e) => setJobId(e.target.value ? Number(e.target.value) : null)} className="w-72" aria-label="Audit"><option value="">Latest (#{done[0].id})</option>{done.map((j) => <option key={j.id} value={j.id}>#{j.id} · {fmtDate(j.finished_at)} · {j.summary?.completion ?? "?"}%</option>)}</Select></div>
          )}
          <PageTable key={`${current.id}-${jobId}`} website={current} variant="audit" jobId={jobId} />
        </>
      ) : (
        <Card>
          <DataTable rows={jobs} loading={isLoading} rowKey={(j) => j.id} onRowClick={(j) => router.push(`/audits/${j.id}`)}
            empty={<EmptyState title="No audits yet" description="Start your first audit to see results here." action={<Link href="/audits/new"><Button>Start audit</Button></Link>} />}
            columns={[
              { key: "id", header: "Audit", cell: (j) => <span className="font-medium text-slate-900">#{j.id}</span> },
              { key: "m", header: "Mode", cell: (j) => j.mode },
              { key: "s", header: "Status", cell: (j) => <Badge tone={j.status === "completed" ? "green" : j.status === "running" || j.status === "queued" ? "indigo" : j.status === "failed" ? "red" : "amber"}>{j.status}</Badge> },
              { key: "d", header: "Started", cell: (j) => fmtDate(j.started_at || j.created_at) },
              { key: "du", header: "Duration", cell: (j) => duration(j.started_at, j.finished_at) },
              { key: "p", header: "Pages crawled", cell: (j) => `${j.crawled}${j.failed ? ` · ${j.failed} failed` : ""}` },
              { key: "b", header: "Blocks", cell: (j) => j.blocks },
              { key: "c", header: "Completion", cell: (j) => (j.summary?.completion !== undefined ? <strong>{j.summary.completion}%</strong> : "—") },
            ]} />
          <CardBody className="border-t border-border text-xs text-slate-500">Compare two audits to see which issues were fixed or introduced under <Link href="/reports" className="text-indigo-600 hover:underline">Reports</Link>.</CardBody>
        </Card>
      )}
    </>
  );
}
