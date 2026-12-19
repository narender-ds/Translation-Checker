"use client";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Check, X } from "lucide-react";
import { Badge, Button, Card, CardBody, CardHeader, Checkbox, Input, Label, PageHeader, Select, Skeleton } from "@/components/ui";
import { api, useToast } from "@/lib/client";

interface S {
  app: { defaultLanguages: { code: string; name: string }[]; crawlDepth: number; maxPages: number; concurrency: number; delayMs: number; renderMode: string };
  ai: { enabled: boolean; provider: "anthropic" | "openai"; model: string; maxCalls: number };
  env: { anthropicKey: boolean; openaiKey: boolean; openaiBaseUrl: string; browser: boolean; node: string };
}
const Dot = ({ ok }: { ok: boolean }) => (ok ? <Badge tone="green"><Check className="h-3 w-3" />available</Badge> : <Badge tone="amber"><X className="h-3 w-3" />not set</Badge>);

export default function SettingsPage() {
  const { data, mutate } = useSWR<S>("/api/settings");
  const [s, setS] = useState<S | null>(null);
  const [langs, setLangs] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => { if (data) { setS(data); setLangs(data.app.defaultLanguages.map((l) => `${l.code}=${l.name}`).join(", ")); } }, [data]);
  if (!s) return <Skeleton className="h-64 w-full rounded-xl" />;

  async function save() {
    if (!s) return;
    setBusy(true);
    try {
      const defaultLanguages = langs.split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [code, ...n] = x.split("="); return { code: code.trim().toLowerCase(), name: (n.join("=") || code).trim() }; });
      await api("/api/settings", { method: "PUT", json: { app: { ...s.app, defaultLanguages }, ai: s.ai } });
      toast({ title: "Settings saved", variant: "success" }); void mutate();
    } catch (e) { toast({ title: "Could not save", description: String(e instanceof Error ? e.message : e), variant: "error" }); } finally { setBusy(false); }
  }
  const a = (k: keyof S["app"], v: string | number) => setS({ ...s, app: { ...s.app, [k]: v } });

  return (
    <>
      <PageHeader title="Settings" description="Application preferences. Website-specific options (languages, URL patterns, brand terms) live on each website." actions={<Button onClick={save} loading={busy}>Save settings</Button>} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Defaults for new websites" description="Pre-fill the “Add website” form" />
          <CardBody className="space-y-4">
            <div><Label hint="code=Name, comma separated – the first is the reference">Languages</Label><Input value={langs} onChange={(e) => setLangs(e.target.value)} placeholder="en=English, fr=French, es=Spanish" /></div>
            <div className="grid grid-cols-2 gap-4">
              <div><Label>Crawl depth</Label><Input type="number" min={0} value={s.app.crawlDepth} onChange={(e) => a("crawlDepth", Number(e.target.value))} /></div>
              <div><Label>Max pages / language</Label><Input type="number" min={1} value={s.app.maxPages} onChange={(e) => a("maxPages", Number(e.target.value))} /></div>
              <div><Label>Concurrency</Label><Input type="number" min={1} max={16} value={s.app.concurrency} onChange={(e) => a("concurrency", Number(e.target.value))} /></div>
              <div><Label hint="ms">Request delay</Label><Input type="number" min={0} value={s.app.delayMs} onChange={(e) => a("delayMs", Number(e.target.value))} /></div>
            </div>
            <div><Label>JavaScript rendering</Label><Select value={s.app.renderMode} onChange={(e) => a("renderMode", e.target.value)}><option value="auto">Auto</option><option value="never">Never</option><option value="always">Always</option></Select></div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Environment" description="Detected on the server" />
          <CardBody className="space-y-3 text-sm">
            {[["Playwright Chromium (JS rendering, screenshots)", s.env.browser, "npx playwright install chromium"], ["ANTHROPIC_API_KEY", s.env.anthropicKey, "set in .env.local"], ["OPENAI_API_KEY", s.env.openaiKey, "set in .env.local"]].map(([l, ok, hint]) => (
              <div key={String(l)} className="flex items-center justify-between gap-3"><div><p className="font-medium text-slate-800">{l}</p>{!ok && <p className="font-mono text-xs text-slate-500">{hint}</p>}</div><Dot ok={!!ok} /></div>
            ))}
            <p className="border-t border-border pt-3 text-xs text-slate-500">Node {s.env.node} · API keys are read from environment variables only and are never stored in the database.</p>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="AI translation evaluation (optional)" description="Lightweight language detection and text similarity run first on every element. AI is only asked about the uncertain “Needs Review” items — and only when enabled here and per audit." />
          <CardBody className="space-y-4">
            <Checkbox checked={s.ai.enabled} onChange={(e) => setS({ ...s, ai: { ...s.ai, enabled: e.target.checked } })} label="Enable AI evaluation of uncertain items" hint="Each audit also has its own opt-in checkbox" />
            <div className="grid gap-4 sm:grid-cols-3">
              <div><Label>Provider</Label><Select value={s.ai.provider} onChange={(e) => setS({ ...s, ai: { ...s.ai, provider: e.target.value as "anthropic" | "openai", model: e.target.value === "anthropic" ? "claude-haiku-5-5" : "gpt-4o-mini" } })}><option value="anthropic">Anthropic (Claude)</option><option value="openai">OpenAI-compatible</option></Select></div>
              <div><Label>Model</Label><Input value={s.ai.model} onChange={(e) => setS({ ...s, ai: { ...s.ai, model: e.target.value } })} /></div>
              <div><Label hint="per audit">Max AI calls</Label><Input type="number" min={1} value={s.ai.maxCalls} onChange={(e) => setS({ ...s, ai: { ...s.ai, maxCalls: Number(e.target.value) } })} /></div>
            </div>
            <p className="text-xs text-slate-500">{s.ai.provider === "anthropic" ? "Reads ANTHROPIC_API_KEY." : `Reads OPENAI_API_KEY and OPENAI_BASE_URL (${s.env.openaiBaseUrl}) – works with any OpenAI-compatible endpoint such as Ollama or vLLM.`} Key status: <Dot ok={s.ai.provider === "anthropic" ? s.env.anthropicKey : s.env.openaiKey} /></p>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
