import { handle, json } from "@/lib/api";
import { getSetting, setSetting } from "@/lib/db";
import { DEFAULT_AI, aiKeyPresent, getAiSettings } from "@/lib/analysis/ai";
import { browserAvailable } from "@/lib/crawler/render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const APP_DEFAULTS = { defaultLanguages: [{ code: "en", name: "English" }, { code: "fr", name: "French" }, { code: "es", name: "Spanish" }], crawlDepth: 2, maxPages: 100, concurrency: 4, delayMs: 250, renderMode: "auto" };

export const GET = handle(async () => json({
  app: { ...APP_DEFAULTS, ...getSetting<object>("app", {}) },
  ai: getAiSettings(),
  env: { anthropicKey: aiKeyPresent("anthropic"), openaiKey: aiKeyPresent("openai"), openaiBaseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1", browser: await browserAvailable(), node: process.version },
  defaultsAi: DEFAULT_AI,
}));

export const PUT = handle(async (req: Request) => {
  const b = await req.json();
  if (b.app) setSetting("app", b.app);
  if (b.ai) {
    if (!["anthropic", "openai"].includes(b.ai.provider)) throw new Error("Invalid AI provider");
    setSetting("ai", { enabled: !!b.ai.enabled, provider: b.ai.provider, model: String(b.ai.model || DEFAULT_AI.model), maxCalls: Math.max(1, Math.min(5000, Number(b.ai.maxCalls) || 200)) });
  }
  return json({ ok: true });
});
