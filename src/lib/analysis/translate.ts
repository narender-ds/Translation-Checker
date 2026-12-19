import { detectLanguage, segmentDetections, normForCompare, normalizeText, similarity, tokenize } from "./lang";
import { isLanguageIndependent } from "./neutral";
import type { TranslationStatus } from "../types";

export interface EvalContext {
  refLang: string;
  targetLang: string;
  brandTerms: string[];
  kind?: string;
  sharedTerms?: string[];
}

export interface EvalResult {
  status: TranslationStatus;
  confidence: number;
  reason: string;
  detectedLang: string | null;
}

const pct = (n: number) => Math.round(n * 100) + "%";

const KNOWN = new Set<string>(); // lazily filled with lexicon words via detectLanguage evidence

/** Remove tokens that are identical in the reference and carry no lexicon evidence (names, brands, product terms). */
function maskShared(target: string, ref: string): string {
  const refToks = new Set(tokenize(ref));
  const kept = target.split(/(\s+)/).filter((part) => {
    const t = tokenize(part);
    if (!t.length) return true;
    return !(t.every((x) => refToks.has(x)) && detectLanguage(part, ["en", "fr", "es"]).words > 0 && Object.values(detectLanguage(part, ["en", "fr", "es"]).scores).every((v) => v === 0));
  });
  const out = kept.join("").trim();
  return tokenize(out).length ? out : target;
}

const strict = (s: string) => normalizeText(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();
const DIACRITICS = /[àâäçèéêëîïôöùûüœñáíóúãõß¿¡]/i;

function looksLikeProperName(text: string): boolean {
  const toks = text.split(/\s+/).filter((t) => /\p{L}/u.test(t));
  if (!toks.length || toks.length > 4) return false;
  if (!toks.every((t) => /^\p{Lu}/u.test(t.replace(/^[("]+/, "")))) return false;
  return Object.values(detectLanguage(text, ["en", "fr", "es"]).scores).every((v) => v === 0);
}
void KNOWN;

/**
 * Core text comparison. Order of checks:
 *  1. language-independent reference  -> Not Applicable
 *  2. empty target                    -> Missing
 *  3. identical to reference          -> Not Translated | Needs Review | Not Applicable
 *  4. language identification of the target (+ per-segment mixed-language check)
 *  5. similarity to the reference as supporting evidence
 */
export function evaluateText(refRaw: string, targetRaw: string, ctx: EvalContext): EvalResult {
  const ref = normalizeText(refRaw);
  const target = normalizeText(targetRaw);
  const neutral = isLanguageIndependent(ref, ctx.brandTerms, ctx.kind);
  if (neutral) return { status: "Not Applicable", confidence: 0.9, reason: `Language-independent content: ${neutral}`, detectedLang: null };
  if ((ctx.sharedTerms || []).some((t) => normForCompare(t) === normForCompare(ref)))
    return { status: "Not Applicable", confidence: 0.9, reason: "Listed as an intentionally shared term", detectedLang: null };
  if (!target) return { status: "Missing", confidence: 0.95, reason: "Element exists in the translated page but is empty", detectedLang: null };

  const cands = Array.from(new Set([ctx.refLang, ctx.targetLang, "en", "fr", "es"]));
  const dr = detectLanguage(ref, cands);
  const masked = maskShared(target, ref);
  const dt = detectLanguage(masked, cands);
  const words = tokenize(masked).length;
  const sim = similarity(ref, target);

  // 3. identical text (accent-sensitive: "Président" is not identical to "President")
  if (strict(ref) === strict(target)) {
    if (looksLikeProperName(ref)) return { status: "Not Applicable", confidence: 0.6, reason: "Looks like a proper name / brand (capitalised, no recognisable common words)", detectedLang: null };
    if ((dr.scores[ctx.refLang] || 0) - (dr.scores[ctx.targetLang] || 0) >= 0.25 && tokenize(ref).length >= 2)
      return { status: "Not Translated", confidence: 0.6, reason: `Identical to the ${ctx.refLang.toUpperCase()} reference and contains ${ctx.refLang.toUpperCase()} words`, detectedLang: dr.lang === "und" ? null : dr.lang };
    if (dr.lang === ctx.refLang && dr.confidence >= 0.35 && tokenize(ref).length >= 2)
      return { status: "Not Translated", confidence: Math.min(0.95, 0.6 + dr.confidence * 0.4), reason: `Identical to the ${ctx.refLang.toUpperCase()} reference and detected as ${ctx.refLang.toUpperCase()}`, detectedLang: dt.lang };
    if (dr.lang === ctx.targetLang && dr.confidence >= 0.35)
      return { status: "Not Applicable", confidence: 0.6, reason: `Identical text is also valid ${ctx.targetLang.toUpperCase()} (shared wording)`, detectedLang: dt.lang };
    if (ctx.kind === "image" && (dr.scores[ctx.refLang] || 0) > (dr.scores[ctx.targetLang] || 0) && (dr.scores[ctx.refLang] || 0) > 0)
      return { status: "Not Translated", confidence: 0.55, reason: `Alt text is identical to the reference and looks like ${ctx.refLang.toUpperCase()}`, detectedLang: dr.lang === "und" ? null : dr.lang };
    return { status: "Needs Review", confidence: 0.4, reason: "Identical to the reference; too short or ambiguous to decide whether it is an intentionally shared term", detectedLang: dt.lang === "und" ? null : dt.lang };
  }

  // 4. mixed-language check on multi-sentence / long text
  const segs = segmentDetections(masked, cands).filter((s) => s.lang !== "und");
  const segRef = segs.filter((s) => s.lang === ctx.refLang).length;
  const segTgt = segs.filter((s) => s.lang === ctx.targetLang).length;
  if (segs.length >= 2 && segRef > 0 && segTgt > 0)
    return { status: "Partially Translated", confidence: 0.8, reason: `Mixed-language content: ${segTgt} ${ctx.targetLang.toUpperCase()} and ${segRef} ${ctx.refLang.toUpperCase()} segments`, detectedLang: "mixed" };

  if (dt.lang === ctx.targetLang && dt.confidence >= 0.3) {
    const refShare = dt.scores[ctx.refLang] || 0;
    if (words >= 6 && refShare >= 0.3 && (dt.scores[ctx.targetLang] || 0) < 0.7)
      return { status: "Partially Translated", confidence: 0.6, reason: `Detected as ${ctx.targetLang.toUpperCase()} but ${pct(refShare)} of recognised words are ${ctx.refLang.toUpperCase()}`, detectedLang: "mixed" };
    return { status: "Translated", confidence: Math.min(0.97, 0.55 + dt.confidence * 0.45), reason: `Detected as ${ctx.targetLang.toUpperCase()} (${pct(dt.confidence)} confidence); similarity to reference ${pct(sim)}`, detectedLang: dt.lang };
  }
  if (dt.lang === ctx.refLang && dt.confidence >= 0.3 && !(words <= 5 && DIACRITICS.test(target) && !DIACRITICS.test(ref))) {
    return { status: "Not Translated", confidence: Math.min(0.95, 0.55 + dt.confidence * 0.4), reason: `Text is still in ${ctx.refLang.toUpperCase()} (${pct(dt.confidence)} confidence); similarity to reference ${pct(sim)}`, detectedLang: dt.lang };
  }
  if (dt.lang === ctx.targetLang && (dt.scores[ctx.refLang] || 0) <= 0.2)
    return { status: "Translated", confidence: 0.5, reason: `Best match is ${ctx.targetLang.toUpperCase()} (low confidence ${pct(dt.confidence)}) with little ${ctx.refLang.toUpperCase()} evidence; short text`, detectedLang: dt.lang };
  if ((dt.lang !== ctx.refLang || words <= 5) && DIACRITICS.test(target) && !DIACRITICS.test(ref) && ((dt.scores[ctx.refLang] || 0) <= 0.2 || words <= 5))
    return { status: "Translated", confidence: 0.55, reason: "Differs from the reference and contains target-language accented characters; short text so confidence is low", detectedLang: null };
  if (sim >= 0.85)
    return { status: "Not Translated", confidence: 0.6, reason: `Near-identical to the reference (${pct(sim)} similar) and language could not be confirmed`, detectedLang: dt.lang === "und" ? null : dt.lang };
  if (dt.lang === "und" && (dt.scores[ctx.targetLang] || 0) > 0 && (dt.scores[ctx.targetLang] || 0) >= (dt.scores[ctx.refLang] || 0) && sim < 0.9)
    return { status: "Translated", confidence: 0.5, reason: `Contains ${ctx.targetLang.toUpperCase()} wording and is not dominated by ${ctx.refLang.toUpperCase()}; short text so confidence is low`, detectedLang: ctx.targetLang };
  // differs from the reference and shows no sign of being in the reference language
  if (dt.lang === "und" && (dt.scores[ctx.refLang] || 0) <= 0.15 && sim < 0.6 && words >= 1)
    return { status: "Translated", confidence: 0.5, reason: `Differs from the reference and shows no sign of being ${ctx.refLang.toUpperCase()}; language too ambiguous to confirm`, detectedLang: null };
  if (dt.lang !== "und" && dt.lang !== ctx.targetLang)
    return { status: "Needs Review", confidence: 0.4, reason: `Detected as ${dt.lang.toUpperCase()}, expected ${ctx.targetLang.toUpperCase()}`, detectedLang: dt.lang };
  return { status: "Needs Review", confidence: 0.3, reason: words <= 3 ? "Very short text; language could not be determined reliably" : "Language could not be determined reliably", detectedLang: null };
}
