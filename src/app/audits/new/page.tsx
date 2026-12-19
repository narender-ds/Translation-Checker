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

  if (!current || !cfg) return <Card><CardBody className="new-audit__empty">Add a website first.</CardBody></Card>;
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
    <div className="new-audit__layout">
      <div className="new-audit__main">
        <ErrorNote error={error} />
        <Card>
          <CardHeader title="Audit mode" />
          <CardBody className="new-audit__modes">
            {modes.map((m) => (
              <button key={m.v} type="button" onClick={() => set("mode", m.v)} aria-pressed={cfg.mode === m.v}
                className={`new-audit__mode ${cfg.mode === m.v ? "new-audit__mode--active" : "new-audit__mode--idle"}`}>
                <p className="new-audit__mode-title">{m.t}</p><p className="new-audit__mode-description">{m.d}</p>
              </button>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Languages" description={`${current.languages.find((l) => l.is_default)?.name} is the reference language and is always included.`} />
          <CardBody className="new-audit__languages">
            {current.languages.map((l) => (
              <label key={l.code} className={`new-audit__language ${cfg.languages.includes(l.code) ? "new-audit__language--selected" : "new-audit__language--idle"} ${l.is_default ? "new-audit__language--locked" : ""}`}>
                <input type="checkbox" checked={cfg.languages.includes(l.code)} disabled={l.is_default} onChange={() => toggleLang(l.code)} className="new-audit__language-checkbox" />
                <LangChip lang={l.code} />{l.name}
              </label>
            ))}
          </CardBody>
        </Card>
        {cfg.mode === "full" && (
          <Card>
            <CardHeader title="Crawl settings" description="Defaults come from the website configuration." />
            <CardBody className="new-audit__crawl">
              <div className="new-audit__crawl-grid">
                <div><Label hint="link depth">Crawl depth</Label><Input type="number" min={0} max={10} value={cfg.crawlDepth} onChange={(e) => set("crawlDepth", Number(e.target.value))} /></div>
                <div><Label hint="per language">Max pages</Label><Input type="number" min={1} value={cfg.maxPages} onChange={(e) => set("maxPages", Number(e.target.value))} /></div>
                <div><Label>Concurrency</Label><Input type="number" min={1} max={16} value={cfg.concurrency} onChange={(e) => set("concurrency", Number(e.target.value))} /></div>
                <div><Label hint="ms">Request delay</Label><Input type="number" min={0} value={cfg.delayMs} onChange={(e) => set("delayMs", Number(e.target.value))} /></div>
              </div>
              <div className="new-audit__render-grid">
                <div><Label>JavaScript rendering</Label>
                  <Select value={cfg.renderMode} onChange={(e) => set("renderMode", e.target.value as JobConfig["renderMode"])}><option value="auto">Auto (render only when needed)</option><option value="never">Never</option><option value="always">Always</option></Select>
                  {cfg.renderMode !== "never" && settings && !settings.env.browser && <p className="new-audit__warning"><AlertCircle className="new-audit__warning-icon" />Chromium isn&apos;t installed – run <code>npx playwright install chromium</code>. Pages will be fetched without JavaScript.</p>}
                </div>
                <div className="new-audit__options">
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
            <CardBody className="new-audit__advanced">
              <div className="new-audit__advanced-row">
                <Checkbox checked={cfg.visual} disabled={!settings?.env.browser} onChange={(e) => set("visual", e.target.checked)} label="Visual comparison" hint={settings?.env.browser ? "Screenshots + layout measurements of the most problematic pages" : "Needs Playwright Chromium (not installed)"} />
                {cfg.visual && <div className="new-audit__visual-max"><Label hint="pages">Max pages</Label><Input type="number" min={1} max={50} value={cfg.visualMaxPages} onChange={(e) => set("visualMaxPages", Number(e.target.value))} /></div>}
                <Checkbox checked={cfg.useAi} disabled={!aiReady} onChange={(e) => set("useAi", e.target.checked)} label="AI check for uncertain items" hint={aiReady ? `Uses ${settings?.ai.provider} (${settings?.ai.model}) only for “Needs Review” text` : "Enable a provider in Settings and set its API key in the environment"} />
              </div>
            </CardBody>
          </Card>
        )}
      </div>
      <div>
        <Card className="new-audit__summary">
          <CardHeader title="Summary" />
          <CardBody className="new-audit__summary-body">
            <div><p className="new-audit__summary-label">Website</p><p className="new-audit__summary-value">{current.name}</p><p className="new-audit__summary-url">{current.base_url}</p></div>
            <div><p className="new-audit__summary-label">Languages</p><div className="new-audit__summary-languages">{cfg.languages.map((l) => <LangChip key={l} lang={l} />)}</div></div>
            <p className="new-audit__summary-label">{cfg.mode === "full" ? `Up to ${cfg.maxPages * cfg.languages.length} pages, ${cfg.concurrency} at a time, ${cfg.delayMs} ms between requests to the same host. robots.txt is respected.` : cfg.mode === "analyze" ? "No network requests except for mapped pages that were never crawled." : "Only sitemap files are fetched."}</p>
            <Button className="new-audit__start" size="lg" onClick={start} loading={busy} disabled={cfg.languages.length < 2 && cfg.mode !== "discover"}><Play className="icon" />Start audit</Button>
            {cfg.languages.length < 2 && cfg.mode !== "discover" && <p className="new-audit__hint">Select at least one language besides the reference language.</p>}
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
