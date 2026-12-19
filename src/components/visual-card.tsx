"use client";
import { useState } from "react";
import { Badge, Dialog, LangChip } from "@/components/ui";

export interface VisualRow { id: number; lang: string; ref_url: string; target_url: string | null; block_idx: number; block_name: string; ref_screenshot: string | null; target_screenshot: string | null; status: string; issues: string[]; ref_metrics: Record<string, number | string | boolean> | null; target_metrics: Record<string, number | string | boolean> | null }

const Shot = ({ label, path, onZoom }: { label: string; path: string | null; onZoom: (src: string) => void }) => (
  <div className="visual-shot">
    <p className="visual-shot__label">{label}</p>
    {path ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/screenshots/${path}`} alt={`${label} screenshot`} loading="lazy" onClick={() => onZoom(`/api/screenshots/${path}`)} className="visual-shot__image" /> : <p className="visual-shot__empty">no screenshot</p>}
  </div>
);

/** Side-by-side English / FR / ES screenshots of the same block with detected layout differences. */
export function VisualGroup({ name, items, defaultLang }: { name: string; items: VisualRow[]; defaultLang: string }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const first = items[0];
  const metric = (m: VisualRow["ref_metrics"]) => (m ? `${m.w}×${m.h}px · ${m.cols} col · img ${m.imgPos}` : "");
  return (
    <div className="visual-group">
      <div className="visual-group__header"><h4 className="visual-group__title">{name}</h4>
        <div className="visual-group__badges">{items.map((i) => <Badge key={i.lang} tone={i.status === "issue" ? "amber" : "green"}><LangChip lang={i.lang} />{i.status === "issue" ? `${i.issues.length} difference${i.issues.length > 1 ? "s" : ""}` : "OK"}</Badge>)}</div></div>
      <div className={`visual-group__shots visual-group__shots--cols-${Math.min(items.length + 1, 8)}`}>
        <div><Shot label={defaultLang} path={first.ref_screenshot} onZoom={setZoom} /><p className="visual-group__metrics">{metric(first.ref_metrics)}</p></div>
        {items.map((i) => <div key={i.lang}><Shot label={i.lang} path={i.target_screenshot} onZoom={setZoom} /><p className="visual-group__metrics">{metric(i.target_metrics)}</p></div>)}
      </div>
      {items.some((i) => i.issues.length) && (
        <ul className="visual-group__issues">{items.flatMap((i) => i.issues.map((m, k) => <li key={`${i.lang}${k}`} className="visual-group__issue"><LangChip lang={i.lang} />{m}</li>))}</ul>
      )}
      <Dialog open={!!zoom} onClose={() => setZoom(null)} title={name} wide>{/* eslint-disable-next-line @next/next/no-img-element */}{zoom && <img src={zoom} alt="Zoomed screenshot" className="visual-group__zoom-image" />}</Dialog>
    </div>
  );
}
