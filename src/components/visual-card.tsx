"use client";
import { useState } from "react";
import { Badge, Dialog, LangChip } from "@/components/ui";

export interface VisualRow { id: number; lang: string; ref_url: string; target_url: string | null; block_idx: number; block_name: string; ref_screenshot: string | null; target_screenshot: string | null; status: string; issues: string[]; ref_metrics: Record<string, number | string | boolean> | null; target_metrics: Record<string, number | string | boolean> | null }

const Shot = ({ label, path, onZoom }: { label: string; path: string | null; onZoom: (src: string) => void }) => (
  <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-white">
    <p className="border-b border-border bg-slate-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
    {path ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/api/screenshots/${path}`} alt={`${label} screenshot`} loading="lazy" onClick={() => onZoom(`/api/screenshots/${path}`)} className="max-h-72 w-full cursor-zoom-in object-contain object-top" /> : <p className="p-6 text-center text-xs text-slate-400">no screenshot</p>}
  </div>
);

/** Side-by-side English / FR / ES screenshots of the same block with detected layout differences. */
export function VisualGroup({ name, items, defaultLang }: { name: string; items: VisualRow[]; defaultLang: string }) {
  const [zoom, setZoom] = useState<string | null>(null);
  const first = items[0];
  const metric = (m: VisualRow["ref_metrics"]) => (m ? `${m.w}×${m.h}px · ${m.cols} col · img ${m.imgPos}` : "");
  return (
    <div className="rounded-xl border border-border bg-white p-4 shadow-card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-900">{name}</h4>
        <div className="flex gap-1.5">{items.map((i) => <Badge key={i.lang} tone={i.status === "issue" ? "amber" : "green"}><LangChip lang={i.lang} />{i.status === "issue" ? `${i.issues.length} difference${i.issues.length > 1 ? "s" : ""}` : "OK"}</Badge>)}</div></div>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0, 1fr))` }}>
        <div><Shot label={defaultLang} path={first.ref_screenshot} onZoom={setZoom} /><p className="mt-1 text-[11px] text-slate-500">{metric(first.ref_metrics)}</p></div>
        {items.map((i) => <div key={i.lang}><Shot label={i.lang} path={i.target_screenshot} onZoom={setZoom} /><p className="mt-1 text-[11px] text-slate-500">{metric(i.target_metrics)}</p></div>)}
      </div>
      {items.some((i) => i.issues.length) && (
        <ul className="mt-3 space-y-1 text-sm text-amber-800">{items.flatMap((i) => i.issues.map((m, k) => <li key={`${i.lang}${k}`} className="flex gap-2"><LangChip lang={i.lang} />{m}</li>))}</ul>
      )}
      <Dialog open={!!zoom} onClose={() => setZoom(null)} title={name} wide>{/* eslint-disable-next-line @next/next/no-img-element */}{zoom && <img src={zoom} alt="Zoomed screenshot" className="w-full" />}</Dialog>
    </div>
  );
}
