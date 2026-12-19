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
        actions={<Button onClick={() => setAdding(true)}><Plus className="icon" />Add website</Button>} />
      {loading ? <div className="website-list"><Skeleton className="website-list__skeleton" /><Skeleton className="website-list__skeleton" /></div>
        : websites.length === 0 ? <Card><EmptyState icon={Globe} title="No websites yet" description="Add a website to start discovering its pages and auditing translations." action={<Button onClick={() => setAdding(true)}><Plus className="icon" />Add website</Button>} /></Card>
        : (
          <div className="website-list">
            {websites.map((w) => (
              <Card key={w.id} className={`website-card ${current?.id === w.id ? "website-card--current" : ""}`}>
                <div className="website-card__header">
                  <div className="website-card__heading">
                    <Link href={`/websites/${w.id}`} onClick={() => setCurrentId(w.id)} className="website-card__name">{w.name}</Link>
                    <a href={w.base_url} target="_blank" rel="noreferrer" className="website-card__url">{w.base_url}<ExternalLink className="website-card__url-icon" /></a>
                  </div>
                  {w.lastAudit ? <Badge tone={w.lastAudit.status === "completed" ? "green" : w.lastAudit.status === "running" ? "indigo" : "amber"}>{w.lastAudit.status}</Badge> : <Badge>never audited</Badge>}
                </div>
                <div className="website-card__languages">
                  {w.languages.map((l) => <span key={l.code} className="website-card__language"><LangChip lang={l.code} />{l.name}<span className="website-card__language-path">{new URL(l.url_prefix).pathname}</span>{l.is_default && <span className="website-card__language-ref">· ref</span>}</span>)}
                </div>
                <dl className="website-card__stats">
                  {[["Pages", w.pages], ["Audits", w.audits], ["Depth", w.crawl_depth], ["Max pages", w.max_pages]].map(([k, v]) => <div key={String(k)}><dt className="website-card__stat-label">{k}</dt><dd className="website-card__stat-value">{v}</dd></div>)}
                </dl>
                <p className="website-card__last-audit">Last audit: {fmtDate(w.lastAudit?.finished_at || w.lastAudit?.created_at)}</p>
                <div className="website-card__actions">
                  <Link href={`/audits/new?websiteId=${w.id}`}><Button size="sm"><Play className="icon-sm" />Start audit</Button></Link>
                  <Link href={`/websites/${w.id}`}><Button size="sm" variant="secondary">Details</Button></Link>
                  <div className="website-card__icon-actions">
                    <Button size="icon" variant="ghost" onClick={() => setEditing(w)} aria-label={`Edit ${w.name}`}><Pencil className="icon" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setDeleting(w)} aria-label={`Delete ${w.name}`}><Trash2 className="website-card__delete-icon" /></Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      <WebsiteFormDialog open={adding || !!editing} website={editing} onClose={() => { setAdding(false); setEditing(null); }} onSaved={() => reload()} />
      <Dialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete website?" description="This permanently removes the website with its pages, audits, results and reports."
        footer={<><Button variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={remove}>Delete</Button></>}>
        <p className="website-list__delete-text">You are about to delete <strong>{deleting?.name}</strong>. This cannot be undone.</p>
      </Dialog>
    </>
  );
}
