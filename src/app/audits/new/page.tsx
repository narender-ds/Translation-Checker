"use client";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import useSWR from "swr";
import { AlertCircle, Play } from "lucide-react";
import { Button, Card, CardBody, CardHeader, Checkbox, ErrorNote, Input, Label, LangChip, PageHeader, Select } from "@/components/ui";
import { api, useToast, useWebsite } from "@/lib/client";
import type { JobConfig } from "@/lib/types";

interface Settings { env: { browser: boolean; anthropicKey: boolean; openaiKey: boolean }; ai: { enabled: boolean; provider: "anthropic" | "openai"; model: string } }

function Form() {
  const { websites, current, setCurrentId } = useWebsite();
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { data: settings } = useSWR<Settings>("/api/settings");
  const [cfg, setCfg] = useState<JobConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const wid = Number(sp.get("websiteId"));
    if (wid && wid !== current?.id && websites.some((w) => w.id === wid)) setCurrentId(wid);
  }, [sp, websites, current, setCurrentId]);

  useEffect(() => {
    if (!current) return;
    setCfg({ languages: current.languages.map((l) => l.code), mode: "full", crawlDepth: current.crawl_depth, maxPages: current.max_pages, concurrency: current.concurrency, delayMs: current.delay_ms, renderMode: current.render_mode, incremental: true, checkImages: current.check_images, visual: false, visualMaxPages: 5, useAi: false });
  }, [current]);

  if (!current || !cfg) return <Card><CardBody className="text-sm text-slate-500">Add a website first.</CardBody></Card>;
  const set = <K extends keyof JobConfig>(k: K, v: JobConfig[K]) => setCfg((c) => (c ? { ...c, [k]: v } : c));
  const toggleLang = (code: string) => set("languages", cfg.languages.includes(code) ? cfg.languages.filter((l) => l !== code) : [...cfg.languages, code]);
  const aiReady = !!settings?.ai.enabled && (settings.ai.provider === "anthropic" ? settings.env.anthropicKey : settings.env.openaiKey);

  async function start() {
    if (!cfg || !current) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ id: number }>("/api/audits", { method: "POST", json: { websiteId: current.id, config: cfg } });
      toast({ title: "Audit started", description: `Audit #${r.id} is running in the background.`, variant: "success" });
      router.push(`/audits/${r.id}`);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  const modes = [
    { v: "full", t: "Full audit", d: "Discover URLs, crawl pages, map languages, analyse translations." },
    { v: "analyze", t: "Re-analyse only", d: "Reuse already crawled pages. Re-runs mapping and translation detection in seconds (use after fixing a mapping or changing settings)." },
    { v: "discover", t: "Discover URLs only", d: "Read robots.txt and sitemaps; no pages are fetched." },
  ] as const;

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <ErrorNote error={error} />
        <Card>
          <CardHeader title="Audit mode" />
          <CardBody className="grid gap-3 sm:grid-cols-3">
            {modes.map((m) => (
              <button key={m.v} type="button" onClick={() => set("mode", m.v)} aria-pressed={cfg.mode === m.v}
                className={`cursor-pointer rounded-lg border p-3 text-left transition-colors ${cfg.mode === m.v ? "border-primary bg-primary-soft ring-1 ring-indigo-300" : "border-border hover:bg-slate-50"}`}>
                <p className="text-sm font-semibold text-slate-900">{m.t}</p><p className="mt-1 text-xs text-slate-600">{m.d}</p>
              </button>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Languages" description={`${current.languages.find((l) => l.is_default)?.name} is the reference language and is always included.`} />
          <CardBody className="flex flex-wrap gap-3">
            {current.languages.map((l) => (
              <label key={l.code} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${cfg.languages.includes(l.code) ? "border-primary bg-primary-soft" : "border-border"} ${l.is_default ? "opacity-80" : ""}`}>
                <input type="checkbox" checked={cfg.languages.includes(l.code)} disabled={l.is_default} onChange={() => toggleLang(l.code)} className="h-4 w-4 accent-indigo-600" />
                <LangChip lang={l.code} />{l.name}
              </label>
            ))}
          </CardBody>
        </Card>
        {cfg.mode === "full" && (
          <Card>
            <CardHeader title="Crawl settings" description="Defaults come from the website configuration." />
            <CardBody className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-4">
                <div><Label hint="link depth">Crawl depth</Label><Input type="number" min={0} max={10} value={cfg.crawlDepth} onChange={(e) => set("crawlDepth", Number(e.target.value))} /></div>
                <div><Label hint="per language">Max pages</Label><Input type="number" min={1} value={cfg.maxPages} onChange={(e) => set("maxPages", Number(e.target.value))} /></div>
                <div><Label>Concurrency</Label><Input type="number" min={1} max={16} value={cfg.concurrency} onChange={(e) => set("concurrency", Number(e.target.value))} /></div>
                <div><Label hint="ms">Request delay</Label><Input type="number" min={0} value={cfg.delayMs} onChange={(e) => set("delayMs", Number(e.target.value))} /></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div><Label>JavaScript rendering</Label>
                  <Select value={cfg.renderMode} onChange={(e) => set("renderMode", e.target.value as JobConfig["renderMode"])}><option value="auto">Auto (render only when needed)</option><option value="never">Never</option><option value="always">Always</option></Select>
                  {cfg.renderMode !== "never" && settings && !settings.env.browser && <p className="mt-1.5 flex items-start gap-1 text-xs text-amber-700"><AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />Chromium isn&apos;t installed – run <code>npx playwright install chromium</code>. Pages will be fetched without JavaScript.</p>}
                </div>
                <div className="space-y-3 pt-1">
                  <Checkbox checked={cfg.incremental} onChange={(e) => set("incremental", e.target.checked)} label="Incremental crawl" hint="Re-use cached pages when the server answers 304 Not Modified" />
                  <Checkbox checked={cfg.checkImages} onChange={(e) => set("checkImages", e.target.checked)} label="Check images" hint="Detect broken images and read intrinsic sizes" />
                </div>
              </div>
            </CardBody>
          </Card>
        )}
        {cfg.mode !== "discover" && (
          <Card>
            <CardHeader title="Advanced analysis" />
            <CardBody className="space-y-4">
              <div className="flex flex-wrap items-start gap-6">
                <Checkbox checked={cfg.visual} disabled={!settings?.env.browser} onChange={(e) => set("visual", e.target.checked)} label="Visual comparison" hint={settings?.env.browser ? "Screenshots + layout measurements of the most problematic pages" : "Needs Playwright Chromium (not installed)"} />
                {cfg.visual && <div className="w-40"><Label hint="pages">Max pages</Label><Input type="number" min={1} max={50} value={cfg.visualMaxPages} onChange={(e) => set("visualMaxPages", Number(e.target.value))} /></div>}
                <Checkbox checked={cfg.useAi} disabled={!aiReady} onChange={(e) => set("useAi", e.target.checked)} label="AI check for uncertain items" hint={aiReady ? `Uses ${settings?.ai.provider} (${settings?.ai.model}) only for “Needs Review” text` : "Enable a provider in Settings and set its API key in the environment"} />
              </div>
            </CardBody>
          </Card>
        )}
      </div>
      <div>
        <Card className="sticky top-20">
          <CardHeader title="Summary" />
          <CardBody className="space-y-3 text-sm">
            <div><p className="text-xs text-slate-500">Website</p><p className="font-medium text-slate-900">{current.name}</p><p className="truncate text-xs text-slate-500">{current.base_url}</p></div>
            <div><p className="text-xs text-slate-500">Languages</p><div className="mt-1 flex gap-1">{cfg.languages.map((l) => <LangChip key={l} lang={l} />)}</div></div>
            <p className="text-xs text-slate-500">{cfg.mode === "full" ? `Up to ${cfg.maxPages * cfg.languages.length} pages, ${cfg.concurrency} at a time, ${cfg.delayMs} ms between requests to the same host. robots.txt is respected.` : cfg.mode === "analyze" ? "No network requests except for mapped pages that were never crawled." : "Only sitemap files are fetched."}</p>
            <Button className="w-full" size="lg" onClick={start} loading={busy} disabled={cfg.languages.length < 2 && cfg.mode !== "discover"}><Play className="h-4 w-4" />Start audit</Button>
            {cfg.languages.length < 2 && cfg.mode !== "discover" && <p className="text-xs text-amber-700">Select at least one language besides the reference language.</p>}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

export default function NewAudit() {
  return (
    <>
      <PageHeader title="Start new audit" description="Crawl a website and check every content block in each language against the reference language. The audit runs in the background — you can leave this page." />
      <Suspense><Form /></Suspense>
    </>
  );
}
