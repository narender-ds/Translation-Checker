"use client";
import Link from "next/link";
import { use, useState } from "react";
import useSWR from "swr";
import { CheckCircle2, CircleDashed, Loader2, Square, XCircle } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, DataTable, EmptyState, ErrorNote, LangChip, PageHeader, Progress, Skeleton, StatCard, UrlText } from "@/components/ui";
import { api, useToast } from "@/lib/client";
import { duration, fmtDate } from "@/lib/utils";
import type { Summary } from "@/lib/stats";

interface Job {
  id: number; website_id: number; website: string; mode: string; status: string; phase: string | null; created_at: string; started_at: string | null; finished_at: string | null;
  discovered: number; crawled: number; failed: number; pending: number; blocks: number; current_url: string | null; current_lang: string | null; error: string | null;
  summary: (Summary & { sitemaps?: unknown[] }) | null; config: { languages: string[]; mode: string; visual?: boolean };
}
interface Err { id: number; url: string | null; stage: string; message: string; status_code: number | null; created_at: string }

const PHASES = [["discovering", "Discover"], ["crawling", "Crawl"], ["mapping", "Map languages"], ["analyzing", "Analyse"], ["visual", "Visual"]] as const;
const active = (s?: string) => s === "running" || s === "queued";

export default function AuditDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: job, error, mutate } = useSWR<Job>(`/api/audits/${id}`, { refreshInterval: (d) => (active(d?.status) ? 1200 : 0) });
  const { data: errs } = useSWR<Err[]>(`/api/audits/${id}/errors`, { refreshInterval: active(job?.status) ? 4000 : 0 });
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  if (error) return <ErrorNote error={error} />;
  if (!job) return <Skeleton className="audit-detail__skeleton" />;
  const running = active(job.status);
  const total = Math.max(job.discovered, 1);
  const done = job.crawled + job.failed;
  const pct = job.phase === "analyzing" || job.phase === "visual" || job.status === "completed" ? 100 : (done / total) * 100;
  const idx = PHASES.findIndex((p) => p[0] === job.phase);

  async function cancel() {
    setBusy(true);
    try { await api(`/api/audits/${id}/cancel`, { method: "POST" }); toast({ title: "Cancelling…", description: "The audit stops after the in-flight requests finish.", variant: "info" }); void mutate(); }
    catch (e) { toast({ title: "Could not cancel", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title={`Audit #${job.id} · ${job.website}`} description={<>Started {fmtDate(job.started_at || job.created_at)} · {duration(job.started_at, job.finished_at)} · mode: {job.mode}</>}
        actions={<>
          <Badge tone={job.status === "completed" ? "green" : running ? "indigo" : job.status === "failed" ? "red" : "amber"} className="audit-detail__status">{running && <Loader2 className="audit-detail__status-spinner" />}{job.status}</Badge>
          {running && <Button variant="danger" onClick={cancel} loading={busy}><Square className="icon-sm" />Cancel audit</Button>}
          {job.status === "completed" && job.mode !== "discover" && <><Link href={`/audits`}><Button variant="secondary">All audits</Button></Link><Link href="/block-analysis"><Button>View results</Button></Link></>}
        </>} />
      {job.error && <div className="audit-detail__error"><ErrorNote error={job.error} /></div>}

      <Card>
        <CardBody>
          <ol className="audit-detail__phases">
            {PHASES.filter((p) => job.mode !== "discover" || p[0] === "discovering").filter((p) => p[0] !== "visual" || job.config.visual).filter((p) => job.mode !== "analyze" || p[0] !== "discovering").map(([k, label], i) => {
              const state = job.status === "completed" ? "done" : idx > PHASES.findIndex((p) => p[0] === k) ? "done" : job.phase === k ? (running ? "active" : "stopped") : "todo";
              return (
                <li key={k} className="audit-detail__phase">
                  {state === "done" ? <CheckCircle2 className="audit-detail__phase-icon--done" /> : state === "active" ? <Loader2 className="audit-detail__phase-icon--active" /> : state === "stopped" ? <XCircle className="audit-detail__phase-icon--stopped" /> : <CircleDashed className="audit-detail__phase-icon--todo" />}
                  <span className={state === "todo" ? "audit-detail__muted" : "audit-detail__phase-label--active"}>{label}</span>{i < 4 && <span className="audit-detail__phase-separator">›</span>}
                </li>
              );
            })}
          </ol>
          <div className="audit-detail__progress">
            <div className="audit-detail__progress-meta"><span>{job.phase === "crawling" || job.phase === "discovering" ? `${done} of ${job.discovered} pages` : job.phase}</span><span className="audit-detail__progress-value">{Math.round(pct)}%</span></div>
            <Progress value={pct} />
          </div>
          {running && (
            <p className="audit-detail__current">
              <span className="audit-detail__muted">Current:</span>{job.current_lang && <LangChip lang={job.current_lang} />}<UrlText url={job.current_url} className="audit-detail__current-url" />{!job.current_url && <span className="audit-detail__muted">starting…</span>}
            </p>
          )}
        </CardBody>
      </Card>

      <div className="audit-detail__stats">
        <StatCard label="Pages discovered" value={job.discovered} tone="blue" />
        <StatCard label="Pages crawled" value={job.crawled} tone="green" />
        <StatCard label="Pending" value={job.pending} tone="amber" />
        <StatCard label="Failed" value={job.failed} tone="red" />
        <StatCard label="Blocks analysed" value={job.blocks} tone="indigo" />
      </div>

      {job.status === "completed" && job.mode === "discover" && job.summary && (
        <Card className="audit-detail__section"><CardHeader title="Discovery result" description="URLs found from sitemaps (and seeds), by language" /><CardBody className="audit-detail__note">{job.discovered} URLs discovered. Open <Link className="audit-detail__link" href={`/websites/${job.website_id}`}>website details</Link> to see them.</CardBody></Card>
      )}
      {job.summary?.languages && job.mode !== "discover" && (
        <Card className="audit-detail__section">
          <CardHeader title="Result summary" description={`Overall completion ${job.summary.completion}% · ${job.summary.pagesMissingLanguage} pages missing a language · ${job.summary.structureIssues} structure differences`} />
          <DataTable rows={job.summary.languages.filter((l) => !l.isDefault)} rowKey={(l) => l.lang} columns={[
            { key: "l", header: "Language", cell: (l) => <div className="audit-detail__language"><LangChip lang={l.lang} />{l.name}</div> },
            { key: "p", header: "Pages available", cell: (l) => `${l.available} / ${l.pages}` },
            { key: "t", header: "Translated", cell: (l) => l.translated },
            { key: "pt", header: "Partial", cell: (l) => l.partial },
            { key: "nt", header: "Not translated", cell: (l) => l.notTranslated },
            { key: "m", header: "Missing", cell: (l) => l.missingBlocks },
            { key: "r", header: "Needs review", cell: (l) => l.review },
            { key: "c", header: "Completion", cell: (l) => <strong>{l.completion}%</strong> },
          ]} />
        </Card>
      )}

      <Card className="audit-detail__section">
        <CardHeader title="Crawl errors & warnings" description="HTTP errors, robots.txt blocks, broken images, language mismatches, sitemap problems" />
        {!errs ? <CardBody><Skeleton className="audit-detail__errors-skeleton" /></CardBody> : errs.length === 0 ? <EmptyState title="No errors" description="Nothing went wrong during this audit." /> : (
          <DataTable rows={errs} rowKey={(e) => e.id} columns={[
            { key: "s", header: "Stage", cell: (e) => <Badge tone={e.stage === "image" || e.stage === "lang-mismatch" ? "amber" : "red"}>{e.stage}</Badge> },
            { key: "u", header: "URL", cell: (e) => <UrlText url={e.url} /> },
            { key: "m", header: "Message", cell: (e) => <span className="audit-detail__error-message">{e.message}</span> },
          ]} />
        )}
      </Card>
    </>
  );
}
