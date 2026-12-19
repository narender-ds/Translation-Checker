"use client";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { Camera } from "lucide-react";
import { Card, EmptyState, PageHeader, Select, Skeleton } from "@/components/ui";
import { VisualGroup, type VisualRow } from "@/components/visual-card";
import { qs, useWebsite } from "@/lib/client";
import Link from "next/link";

export default function VisualPage() {
  const { current } = useWebsite();
  const [status, setStatus] = useState("issue");
  const [lang, setLang] = useState("");
  const { data, isLoading } = useSWR<{ jobId: number | null; rows: VisualRow[] }>(current ? `/api/visual?${qs({ websiteId: current.id, status, lang })}` : null);
  const groups = useMemo(() => {
    const m = new Map<string, VisualRow[]>();
    for (const r of data?.rows ?? []) { const k = `${r.ref_url}|${r.block_idx}`; m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m.entries()];
  }, [data]);
  return (
    <>
      <PageHeader title="Visual Comparison" description="Side-by-side screenshots of the same block in each language, with layout differences (columns, image position, button alignment, blank sections, overflow). Differences in text length or line count are never flagged."
        actions={<><Select value={status} onChange={(e) => setStatus(e.target.value)} className="visual-page__result-filter" aria-label="Result"><option value="issue">With differences</option><option value="">All compared blocks</option><option value="ok">No differences</option></Select>
          <Select value={lang} onChange={(e) => setLang(e.target.value)} className="visual-page__language-filter" aria-label="Language"><option value="">All languages</option>{current?.languages.filter((l) => !l.is_default).map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</Select></>} />
      {isLoading ? <Skeleton className="visual-page__skeleton" /> : groups.length === 0 ? (
        <Card><EmptyState icon={Camera} title="No visual comparisons" description={<>Enable “Visual comparison” when <Link href="/audits/new" className="visual-page__link">starting an audit</Link>, or capture screenshots for a single page from any result in Block Analysis (requires <code>npx playwright install chromium</code>).</>} /></Card>
      ) : (
        <div className="visual-page__groups">{groups.map(([k, items]) => <div key={k}><p className="visual-page__url">{items[0].ref_url}</p><VisualGroup name={items[0].block_name} items={items.sort((a, b) => a.lang.localeCompare(b.lang))} defaultLang={current?.default_lang ?? "en"} /></div>)}</div>
      )}
    </>
  );
}
