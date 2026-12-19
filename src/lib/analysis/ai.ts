import { getSetting } from "../db";
import type { TranslationStatus } from "../types";

/** Pluggable AI evaluator – used only for uncertain items and only when enabled in Settings. */
export interface AiVerdict { status: TranslationStatus; confidence: number; reason: string }
export interface AiProvider {
  name: string;
  evaluate(input: { ref: string; target: string; refLang: string; targetLang: string; kind: string }): Promise<AiVerdict>;
}

export interface AiSettings { enabled: boolean; provider: "anthropic" | "openai"; model: string; maxCalls: number }
export const DEFAULT_AI: AiSettings = { enabled: false, provider: "anthropic", model: "claude-haiku-5-5", maxCalls: 200 };

export const getAiSettings = (): AiSettings => ({ ...DEFAULT_AI, ...getSetting<Partial<AiSettings>>("ai", {}) });

const PROMPT = (i: { ref: string; target: string; refLang: string; targetLang: string; kind: string }) =>
  `You audit website translations. Reference (${i.refLang}) ${i.kind}:\n"""${i.ref}"""\n\nTranslated page (${i.targetLang}) ${i.kind}:\n"""${i.target}"""\n\n` +
  `Decide the status of the translated text. Reply with ONLY compact JSON: {"status":"Translated"|"Not Translated"|"Partially Translated"|"Not Applicable","confidence":0..1,"reason":"short"}. ` +
  `Use "Not Applicable" for brand names, codes or text legitimately identical across languages.`;

function parseVerdict(text: string): AiVerdict {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI returned no JSON");
  const j = JSON.parse(m[0]);
  const ok: TranslationStatus[] = ["Translated", "Not Translated", "Partially Translated", "Not Applicable"];
  if (!ok.includes(j.status)) throw new Error("AI returned unknown status");
  return { status: j.status, confidence: Math.max(0, Math.min(1, Number(j.confidence) || 0.5)), reason: `AI: ${String(j.reason || "").slice(0, 200)}` };
}

export function createAiProvider(s: AiSettings): AiProvider | null {
  if (!s.enabled) return null;
  if (s.provider === "anthropic") {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) return null;
    return {
      name: `anthropic:${s.model}`,
      async evaluate(i) {
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
          body: JSON.stringify({ model: s.model, max_tokens: 200, messages: [{ role: "user", content: PROMPT(i) }] }),
        });
        if (!r.ok) throw new Error(`Anthropic API ${r.status}`);
        const j = await r.json();
        return parseVerdict(j.content?.[0]?.text || "");
      },
    };
  }
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  return {
    name: `openai:${s.model}`,
    async evaluate(i) {
      const r = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: s.model, max_tokens: 200, messages: [{ role: "user", content: PROMPT(i) }] }),
      });
      if (!r.ok) throw new Error(`OpenAI API ${r.status}`);
      const j = await r.json();
      return parseVerdict(j.choices?.[0]?.message?.content || "");
    },
  };
}

export function aiKeyPresent(p: AiSettings["provider"]): boolean {
  return p === "anthropic" ? !!process.env.ANTHROPIC_API_KEY : !!process.env.OPENAI_API_KEY;
}
