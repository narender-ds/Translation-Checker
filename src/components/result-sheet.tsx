"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Camera, Columns3, ExternalLink } from "lucide-react";
import { Badge, Button, LangChip, Select, Sheet, Skeleton, StatusBadge, Textarea, UrlText } from "@/components/ui";
import { api, useToast } from "@/lib/client";
import { fmtDate } from "@/lib/utils";
import { ALL_STATUSES } from "@/lib/types";

export interface ResultRow {
  id: number; job_id: number; website_id: number; lang: string; ref_page_id: number | null; target_page_id: number | null; ref_url: string; target_url: string | null; level: string; result_key: string;
  block_idx: number | null; block_key: string | null; bundle_id: string | null; block_name: string | null; block_type: string | null; element_idx: number | null; element_kind: string | null; element_name: string | null;
  ref_text: string | null; target_text: string | null; ref_attrs: string | null; target_attrs: string | null; status: string; manual_status: string | null; manual_note: string | null; effective_status: string;
  confidence: number | null; detected_lang: string | null; reason: string | null; structure: string | null; created_at: string;
}
interface Detail { result: ResultRow; siblings: ResultRow[]; visual: { ref_screenshot: string | null; target_screenshot: string | null; issues: string[]; status: string } | null; otherLanguages: { lang: string; s: string; target_text: string | null }[]; job: { id: number; created_at: string; finished_at: string | null } }

const parse = <T,>(s: string | null): T | null => { try { return s ? (JSON.parse(s) as T) : null; } catch { return null; } };

function Panel({ label, lang, children, tone }: { label: string; lang?: string; children: React.ReactNode; tone?: string }) {
  return (
    <div className={`rounded-lg border p-3 ${tone ?? "border-border bg-white"}`}>
      <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{lang && <LangChip lang={lang} />}{label}</div>
      <div className="whitespace-pre-wrap break-words text-sm text-slate-900">{children}</div>
    </div>
  );
}

export function ResultSheet({ id, onClose, onChanged }: { id: number | null; onClose: () => void; onChanged?: () => void }) {
  const { data, mutate, isLoading } = useSWR<Detail>(id ? `/api/results/${id}` : null);
  const [status, setStatus] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const toast = useToast();
  const r = data?.result;
  useEffect(() => { if (r) { setStatus(r.manual_status ?? ""); setNote(r.manual_note ?? ""); } }, [r]);

  async function saveStatus() {
    if (!r) return;
    setBusy(true);
    try {
      await api(`/api/results/${r.id}`, { method: "PATCH", json: { status: status || null, note } });
      toast({ title: status ? "Status corrected" : "Manual status cleared", description: status ? `Marked as ${status}. It will persist in future audits.` : undefined, variant: "success" });
      await mutate(); onChanged?.();
    } catch (e) { toast({ title: "Could not save", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setBusy(false); }
  }
  async function capture() {
    if (!r) return;
    setCapturing(true);
    try {
      const out = await api<{ blocks: number }>("/api/visual/capture", { method: "POST", json: { jobId: r.job_id, refUrl: r.ref_url } });
      toast({ title: "Screenshots captured", description: `${out.blocks} blocks compared for this page.`, variant: "success" });
      await mutate();
    } catch (e) { toast({ title: "Capture failed", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setCapturing(false); }
  }

  const blockRow = r?.level === "block" ? r : data?.siblings.find((s) => s.level === "block");
  const structure = parse<{ issues?: string[]; ref?: Record<string, number>; target?: Record<string, number> }>(blockRow?.structure ?? null);
  const refAttrs = parse<{ src?: string; alt?: string; width?: number; height?: number; httpStatus?: number }>(r?.ref_attrs ?? null);
  const tgtAttrs = parse<{ src?: string; alt?: string; width?: number; height?: number; httpStatus?: number }>(r?.target_attrs ?? null);
  const elements = data?.siblings.filter((s) => s.level === "element") ?? [];
  const def = data?.otherLanguages ?? [];

  return (
    <Sheet open={!!id} onClose={onClose} title={r ? <div className="flex flex-wrap items-center gap-2"><span>{r.level === "block" ? "Block analysis" : r.level === "page" ? "Page" : r.element_name}</span><LangChip lang={r.lang} /><StatusBadge status={r.effective_status} manual={!!r.manual_status} /></div> : "Loading…"}>
      {isLoading || !r || !data ? <div className="space-y-3 p-5"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-24 w-full" /><Skeleton className="h-24 w-full" /></div> : (
        <div className="space-y-5 p-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-slate-500">English (reference) page</dt><dd><UrlText url={r.ref_url} /></dd></div>
            <div><dt className="text-xs text-slate-500">Translated page</dt><dd>{r.target_url ? <UrlText url={r.target_url} /> : <span className="text-pink-700">none</span>}</dd></div>
            <div><dt className="text-xs text-slate-500">Block</dt><dd className="font-medium text-slate-900">{r.block_name}{r.block_type && <Badge className="ml-2">{r.block_type}</Badge>}</dd></div>
            <div><dt className="text-xs text-slate-500">Bundle ID</dt><dd className="font-mono text-xs">{r.bundle_id || "—"}</dd></div>
            <div><dt className="text-xs text-slate-500">Block identifier</dt><dd className="font-mono text-xs">{r.block_key} · #{r.block_idx}</dd></div>
            <div><dt className="text-xs text-slate-500">Element</dt><dd className="font-medium text-slate-900">{r.element_name}</dd></div>
            <div><dt className="text-xs text-slate-500">Audited</dt><dd>{fmtDate(r.created_at)} · audit #{r.job_id}</dd></div>
          </dl>

          {r.element_kind === "image" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {[{ l: "Reference", a: refAttrs, src: r.ref_text }, { l: r.lang.toUpperCase(), a: tgtAttrs, src: r.target_text }].map((x, i) => (
                <Panel key={i} label={`${x.l} image`}>
                  {x.src ? <>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={x.src} alt={x.a?.alt || ""} className="mb-2 max-h-48 rounded border border-border object-contain" /><p className="break-all font-mono text-[11px] text-slate-500">{x.src}</p><p className="mt-1 text-xs text-slate-600">{x.a?.width ? `${x.a.width}×${x.a.height}` : "size unknown"}{x.a?.httpStatus ? ` · HTTP ${x.a.httpStatus}` : ""}{x.a?.alt ? ` · alt “${x.a.alt}”` : " · no alt"}</p></> : <span className="text-pink-700">Image absent</span>}
                </Panel>
              ))}
            </div>
          ) : r.level !== "page" && (
            <div className="grid gap-3">
              <Panel label="English reference" lang="en">{r.ref_text || <span className="text-slate-400">(empty)</span>}</Panel>
              <Panel label="Translated content" lang={r.lang} tone={r.effective_status === "Translated" ? "border-emerald-200 bg-emerald-50/40" : r.effective_status === "Not Applicable" ? "border-border bg-slate-50" : "border-red-200 bg-red-50/40"}>{r.target_text || <span className="text-pink-700">{r.level === "block" ? "(block absent or has no text)" : "(missing)"}</span>}</Panel>
              {def.length > 0 && <div className="grid gap-3 sm:grid-cols-2">{def.map((o) => <Panel key={o.lang} label="other language" lang={o.lang}><div className="mb-1"><StatusBadge status={o.s} /></div>{o.target_text || <span className="text-slate-400">—</span>}</Panel>)}</div>}
            </div>
          )}

          <div className="rounded-lg border border-border bg-slate-50 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1"><span><span className="text-xs text-slate-500">Automatic status </span><StatusBadge status={r.status} /></span>
              <span className="flex items-center gap-2"><span className="text-xs text-slate-500">Confidence</span><span className="relative h-1.5 w-20 overflow-hidden rounded-full bg-slate-200"><span className="absolute inset-y-0 left-0 rounded-full bg-indigo-500" style={{ width: `${Math.round((r.confidence ?? 0) * 100)}%` }} /></span><span className="tabular-nums">{Math.round((r.confidence ?? 0) * 100)}%</span></span>
              {r.detected_lang && <span className="text-xs text-slate-500">Detected language: <strong className="uppercase text-slate-700">{r.detected_lang}</strong></span>}</div>
            <p className="mt-2 text-slate-700"><span className="text-xs font-medium text-slate-500">Detection reason · </span>{r.reason}</p>
          </div>

          {structure && (
            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-900">Block structure</h4>
              {structure.ref && structure.target && (
                <div className="mb-2 grid grid-cols-5 gap-2 text-center text-xs">
                  {(["text", "images", "buttons", "links", "headings"] as const).map((k) => <div key={k} className={`rounded-lg border p-2 ${structure.ref?.[k] !== structure.target?.[k] ? "border-amber-300 bg-amber-50" : "border-border"}`}><p className="text-slate-500">{k}</p><p className="mt-0.5 text-sm font-semibold tabular-nums">{structure.ref?.[k]} → {structure.target?.[k]}</p></div>)}
                </div>
              )}
              {structure.issues?.length ? <ul className="list-disc space-y-0.5 pl-5 text-sm text-amber-800">{structure.issues.map((i, k) => <li key={k}>{i}</li>)}</ul> : <p className="text-sm text-emerald-700">Structure matches the reference block.</p>}
            </div>
          )}

          {elements.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-semibold text-slate-900">Other elements in this block</h4>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {elements.map((e) => (
                  <li key={e.id} className="flex items-start justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0"><p className="text-xs text-slate-500">{e.element_name}</p><p className="line-clamp-1 text-slate-800">{e.element_kind === "image" ? "🖼 image" : e.ref_text}</p><p className="line-clamp-1 text-xs text-slate-500">{e.element_kind === "image" ? "" : e.target_text || "—"}</p></div>
                    <StatusBadge status={e.effective_status} manual={!!e.manual_status} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between"><h4 className="text-sm font-semibold text-slate-900">Visual comparison</h4>
              <Button size="sm" variant="secondary" onClick={capture} loading={capturing}><Camera className="h-3.5 w-3.5" />{data.visual ? "Re-capture" : "Capture screenshots"}</Button></div>
            {data.visual ? (
              <div className="space-y-2">
                <div className="grid gap-3 sm:grid-cols-2">
                  {[["English", data.visual.ref_screenshot], [r.lang.toUpperCase(), data.visual.target_screenshot]].map(([l, p]) => (
                    <div key={l} className="overflow-hidden rounded-lg border border-border"><p className="border-b border-border bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">{l}</p>
                      {p ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/screenshots/${p}`} alt={`${l} block screenshot`} className="max-h-96 w-full object-contain" /> : <p className="p-6 text-center text-xs text-slate-400">No screenshot (block not found on page)</p>}</div>
                  ))}
                </div>
                {data.visual.issues.length ? <ul className="list-disc pl-5 text-sm text-amber-800">{data.visual.issues.map((i, k) => <li key={k}>{i}</li>)}</ul> : <p className="text-sm text-emerald-700">No major layout differences. (Different text length is expected and not flagged.)</p>}
              </div>
            ) : <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-slate-500">No screenshots yet for this block. Capture them on demand (needs Playwright Chromium) or enable “Visual comparison” when starting an audit.</p>}
          </div>

          <div className="rounded-lg border border-border p-3">
            <h4 className="mb-2 text-sm font-semibold text-slate-900">Manual correction</h4>
            <div className="grid gap-2 sm:grid-cols-[220px_1fr_auto]">
              <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Manual status"><option value="">Use automatic status</option>{ALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</Select>
              <Textarea rows={1} placeholder="Optional note (e.g. “brand slogan, intentionally English”)" value={note} onChange={(e) => setNote(e.target.value)} />
              <Button onClick={saveStatus} loading={busy}>Save</Button>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">Corrections are remembered for this content in future audits and update the block status and all reports.</p>
          </div>

          <div className="flex gap-2 border-t border-border pt-4">
            <Link href={`/compare?websiteId=${r.website_id}&refUrl=${encodeURIComponent(r.ref_url)}&jobId=${r.job_id}`}><Button variant="soft"><Columns3 className="h-4 w-4" />Open page comparison</Button></Link>
            {r.target_url && <a href={r.target_url} target="_blank" rel="noreferrer"><Button variant="secondary"><ExternalLink className="h-4 w-4" />Open translated page</Button></a>}
          </div>
        </div>
      )}
    </Sheet>
  );
}
