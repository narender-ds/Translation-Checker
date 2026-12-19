"use client";
import Link from "next/link";
import { useState } from "react";
import { ExternalLink, Globe, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Card, Dialog, EmptyState, LangChip, PageHeader, Skeleton } from "@/components/ui";
import { WebsiteFormDialog } from "@/components/website-form";
import { api, useToast, useWebsite } from "@/lib/client";
import { fmtDate } from "@/lib/utils";

export default function WebsitesPage() {
  const { websites, loading, reload, setCurrentId, current } = useWebsite();
  const [editing, setEditing] = useState<(typeof websites)[number] | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<(typeof websites)[number] | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/websites/${deleting.id}`, { method: "DELETE" });
      toast({ title: "Website deleted", description: `${deleting.name} and all its audit data were removed.`, variant: "success" });
      setDeleting(null); reload();
    } catch (e) { toast({ title: "Could not delete", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Websites" description="Add and configure the websites you want to audit. Each site is independent: its own languages, URL patterns, crawl history and reports."
        actions={<Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add website</Button>} />
      {loading ? <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-44 rounded-xl" /><Skeleton className="h-44 rounded-xl" /></div>
        : websites.length === 0 ? <Card><EmptyState icon={Globe} title="No websites yet" description="Add a website to start discovering its pages and auditing translations." action={<Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Add website</Button>} /></Card>
        : (
          <div className="grid gap-4 lg:grid-cols-2">
            {websites.map((w) => (
              <Card key={w.id} className={`p-5 ${current?.id === w.id ? "ring-2 ring-indigo-200" : ""}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/websites/${w.id}`} onClick={() => setCurrentId(w.id)} className="text-base font-semibold text-slate-900 hover:text-indigo-600">{w.name}</Link>
                    <a href={w.base_url} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-500 hover:text-indigo-600">{w.base_url}<ExternalLink className="h-3 w-3" /></a>
                  </div>
                  {w.lastAudit ? <Badge tone={w.lastAudit.status === "completed" ? "green" : w.lastAudit.status === "running" ? "indigo" : "amber"}>{w.lastAudit.status}</Badge> : <Badge>never audited</Badge>}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {w.languages.map((l) => <span key={l.code} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs text-slate-600"><LangChip lang={l.code} />{l.name}<span className="font-mono text-slate-400">{new URL(l.url_prefix).pathname}</span>{l.is_default && <span className="text-indigo-600">· ref</span>}</span>)}
                </div>
                <dl className="mt-4 grid grid-cols-4 gap-3 text-xs">
                  {[["Pages", w.pages], ["Audits", w.audits], ["Depth", w.crawl_depth], ["Max pages", w.max_pages]].map(([k, v]) => <div key={String(k)}><dt className="text-slate-500">{k}</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">{v}</dd></div>)}
                </dl>
                <p className="mt-3 text-xs text-slate-500">Last audit: {fmtDate(w.lastAudit?.finished_at || w.lastAudit?.created_at)}</p>
                <div className="mt-4 flex items-center gap-2 border-t border-border pt-4">
                  <Link href={`/audits/new?websiteId=${w.id}`}><Button size="sm"><Play className="h-3.5 w-3.5" />Start audit</Button></Link>
                  <Link href={`/websites/${w.id}`}><Button size="sm" variant="secondary">Details</Button></Link>
                  <div className="ml-auto flex gap-1">
                    <Button size="icon" variant="ghost" onClick={() => setEditing(w)} aria-label={`Edit ${w.name}`}><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setDeleting(w)} aria-label={`Delete ${w.name}`}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      <WebsiteFormDialog open={adding || !!editing} website={editing} onClose={() => { setAdding(false); setEditing(null); }} onSaved={() => reload()} />
      <Dialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete website?" description="This permanently removes the website with its pages, audits, results and reports."
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={remove}>Delete</Button></>}>
        <p className="text-sm text-slate-600">You are about to delete <strong>{deleting?.name}</strong>. This cannot be undone.</p>
      </Dialog>
    </>
  );
}
