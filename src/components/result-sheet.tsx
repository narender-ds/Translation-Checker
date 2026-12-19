"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Camera, Columns3, ExternalLink } from "lucide-react";
import { Badge, Button, LangChip, Select, Sheet, Skeleton, StatusBadge, Textarea, UrlText, pct } from "@/components/ui";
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
    <div className={`panel ${tone ?? "panel--default"}`}>
      <div className="panel__label">{lang && <LangChip lang={lang} />}{label}</div>
      <div className="panel__text">{children}</div>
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
    <Sheet open={!!id} onClose={onClose} title={r ? <div className="result-sheet__title"><span>{r.level === "block" ? "Block analysis" : r.level === "page" ? "Page" : r.element_name}</span><LangChip lang={r.lang} /><StatusBadge status={r.effective_status} manual={!!r.manual_status} /></div> : "Loading…"}>
      {isLoading || !r || !data ? <div className="result-sheet__loading"><Skeleton className="result-sheet__skeleton--title" /><Skeleton className="result-sheet__skeleton--block" /><Skeleton className="result-sheet__skeleton--block" /></div> : (
        <div className="result-sheet__content">
          <dl className="result-sheet__meta">
            <div><dt className="result-sheet__label">English (reference) page</dt><dd><UrlText url={r.ref_url} /></dd></div>
            <div><dt className="result-sheet__label">Translated page</dt><dd>{r.target_url ? <UrlText url={r.target_url} /> : <span className="result-sheet__missing">none</span>}</dd></div>
            <div><dt className="result-sheet__label">Block</dt><dd className="result-sheet__value">{r.block_name}{r.block_type && <Badge className="result-sheet__block-type">{r.block_type}</Badge>}</dd></div>
            <div><dt className="result-sheet__label">Bundle ID</dt><dd className="result-sheet__code">{r.bundle_id || "—"}</dd></div>
            <div><dt className="result-sheet__label">Block identifier</dt><dd className="result-sheet__code">{r.block_key} · #{r.block_idx}</dd></div>
            <div><dt className="result-sheet__label">Element</dt><dd className="result-sheet__value">{r.element_name}</dd></div>
            <div><dt className="result-sheet__label">Audited</dt><dd>{fmtDate(r.created_at)} · audit #{r.job_id}</dd></div>
          </dl>

          {r.element_kind === "image" ? (
            <div className="result-sheet__panels">
              {[{ l: "Reference", a: refAttrs, src: r.ref_text }, { l: r.lang.toUpperCase(), a: tgtAttrs, src: r.target_text }].map((x, i) => (
                <Panel key={i} label={`${x.l} image`}>
                  {x.src ? <>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={x.src} alt={x.a?.alt || ""} className="result-sheet__image" /><p className="result-sheet__image-src">{x.src}</p><p className="result-sheet__image-size">{x.a?.width ? `${x.a.width}×${x.a.height}` : "size unknown"}{x.a?.httpStatus ? ` · HTTP ${x.a.httpStatus}` : ""}{x.a?.alt ? ` · alt “${x.a.alt}”` : " · no alt"}</p></> : <span className="result-sheet__missing">Image absent</span>}
                </Panel>
              ))}
            </div>
          ) : r.level !== "page" && (
            <div className="result-sheet__stack">
              <Panel label="English reference" lang="en">{r.ref_text || <span className="result-sheet__empty">(empty)</span>}</Panel>
              <Panel label="Translated content" lang={r.lang} tone={r.effective_status === "Translated" ? "panel--ok" : r.effective_status === "Not Applicable" ? "panel--na" : "panel--bad"}>{r.target_text || <span className="result-sheet__missing">{r.level === "block" ? "(block absent or has no text)" : "(missing)"}</span>}</Panel>
              {def.length > 0 && <div className="result-sheet__panels">{def.map((o) => <Panel key={o.lang} label="other language" lang={o.lang}><div className="result-sheet__badge-row"><StatusBadge status={o.s} /></div>{o.target_text || <span className="result-sheet__empty">—</span>}</Panel>)}</div>}
            </div>
          )}

          <div className="result-sheet__analysis">
            <div className="result-sheet__analysis-row"><span><span className="result-sheet__label">Automatic status </span><StatusBadge status={r.status} /></span>
              <span className="result-sheet__confidence"><span className="result-sheet__label">Confidence</span><span className="result-sheet__confidence-track"><span className={`result-sheet__confidence-fill ${pct((r.confidence ?? 0) * 100)}`} /></span><span className="result-sheet__confidence-value">{Math.round((r.confidence ?? 0) * 100)}%</span></span>
              {r.detected_lang && <span className="result-sheet__label">Detected language: <strong className="result-sheet__lang-code">{r.detected_lang}</strong></span>}</div>
            <p className="result-sheet__reason"><span className="result-sheet__reason-label">Detection reason · </span>{r.reason}</p>
          </div>

          {structure && (
            <div>
              <h4 className="result-sheet__section-title">Block structure</h4>
              {structure.ref && structure.target && (
                <div className="result-sheet__structure-grid">
                  {(["text", "images", "buttons", "links", "headings"] as const).map((k) => <div key={k} className={`result-sheet__structure-cell ${structure.ref?.[k] !== structure.target?.[k] ? "result-sheet__structure-cell--diff" : "result-sheet__structure-cell--same"}`}><p className="result-sheet__structure-key">{k}</p><p className="result-sheet__structure-value">{structure.ref?.[k]} → {structure.target?.[k]}</p></div>)}
                </div>
              )}
              {structure.issues?.length ? <ul className="result-sheet__issue-list">{structure.issues.map((i, k) => <li key={k}>{i}</li>)}</ul> : <p className="result-sheet__ok-text">Structure matches the reference block.</p>}
            </div>
          )}

          {elements.length > 0 && (
            <div>
              <h4 className="result-sheet__section-title">Other elements in this block</h4>
              <ul className="result-sheet__element-list">
                {elements.map((e) => (
                  <li key={e.id} className="result-sheet__element">
                    <div className="result-sheet__element-main"><p className="result-sheet__label">{e.element_name}</p><p className="result-sheet__element-ref">{e.element_kind === "image" ? "🖼 image" : e.ref_text}</p><p className="result-sheet__element-target">{e.element_kind === "image" ? "" : e.target_text || "—"}</p></div>
                    <StatusBadge status={e.effective_status} manual={!!e.manual_status} />
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <div className="result-sheet__visual-header"><h4 className="result-sheet__visual-title">Visual comparison</h4>
              <Button size="sm" variant="secondary" onClick={capture} loading={capturing}><Camera className="icon-sm" />{data.visual ? "Re-capture" : "Capture screenshots"}</Button></div>
            {data.visual ? (
              <div className="result-sheet__screenshots">
                <div className="result-sheet__panels">
                  {[["English", data.visual.ref_screenshot], [r.lang.toUpperCase(), data.visual.target_screenshot]].map(([l, p]) => (
                    <div key={l} className="result-sheet__screenshot"><p className="result-sheet__screenshot-label">{l}</p>
                      {p ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/screenshots/${p}`} alt={`${l} block screenshot`} className="result-sheet__screenshot-image" /> : <p className="result-sheet__screenshot-empty">No screenshot (block not found on page)</p>}</div>
                  ))}
                </div>
                {data.visual.issues.length ? <ul className="result-sheet__visual-issues">{data.visual.issues.map((i, k) => <li key={k}>{i}</li>)}</ul> : <p className="result-sheet__ok-text">No major layout differences. (Different text length is expected and not flagged.)</p>}
              </div>
            ) : <p className="result-sheet__visual-empty">No screenshots yet for this block. Capture them on demand (needs Playwright Chromium) or enable “Visual comparison” when starting an audit.</p>}
          </div>

          <div className="result-sheet__correction">
            <h4 className="result-sheet__section-title">Manual correction</h4>
            <div className="result-sheet__correction-form">
              <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Manual status"><option value="">Use automatic status</option>{ALL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</Select>
              <Textarea rows={1} placeholder="Optional note (e.g. “brand slogan, intentionally English”)" value={note} onChange={(e) => setNote(e.target.value)} />
              <Button onClick={saveStatus} loading={busy}>Save</Button>
            </div>
            <p className="result-sheet__correction-hint">Corrections are remembered for this content in future audits and update the block status and all reports.</p>
          </div>

          <div className="result-sheet__actions">
            <Link href={`/compare?websiteId=${r.website_id}&refUrl=${encodeURIComponent(r.ref_url)}&jobId=${r.job_id}`}><Button variant="soft"><Columns3 className="icon" />Open page comparison</Button></Link>
            {r.target_url && <a href={r.target_url} target="_blank" rel="noreferrer"><Button variant="secondary"><ExternalLink className="icon" />Open translated page</Button></a>}
          </div>
        </div>
      )}
    </Sheet>
  );
}
