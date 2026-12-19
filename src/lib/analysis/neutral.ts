/** Detection of content that is language-independent (brands, codes, numbers, URLs...). */
const UNITS = new Set("mm cm m km in ft yd mil kg g lb lbs oz t psi bar mpa kpa n kn lbf hz khz mhz v kv a ma w kw hp rpm ° c f x pcs pc ea ml l gal sec min h hr s".split(" "));

const RE_URL = /^(https?:\/\/|www\.)\S+$/i;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RE_PHONE = /^[+()\d\s.\-–x#ext]{6,}$/i;
const RE_CODE = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9\-_/.#+]*$/;
const RE_FILELIKE = /^[\w\-. ]+\.(jpe?g|png|gif|webp|svg|avif)$/i;

export function isFileNameLike(s: string): boolean {
  const t = s.trim();
  if (RE_FILELIKE.test(t)) return true;
  return !/\s/.test(t) && /[-_]/.test(t) && t.length >= 8;
}

export function isLanguageIndependent(text: string, brandTerms: string[] = [], kind?: string): string | null {
  const t = text.replace(/[\u00a0\u200b]/g, " ").trim();
  if (!t) return null;
  if (!/\p{L}/u.test(t)) return "contains no letters (number / symbol)";
  if (RE_URL.test(t)) return "URL";
  if (RE_EMAIL.test(t)) return "email address";
  if (RE_PHONE.test(t) && /\d{3}/.test(t)) return "phone number";
  if (kind === "image" && isFileNameLike(t)) return "alt text is a file name";
  const toks = t.split(/\s+/);
  if (toks.length === 1 && RE_CODE.test(toks[0])) return "product code / model number";

  let remaining = t;
  for (const b of brandTerms) {
    const bt = b.trim();
    if (!bt) continue;
    remaining = remaining.replace(new RegExp(bt.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
  }
  if (remaining !== t && !/\p{L}{2,}/u.test(remaining)) return "brand name";
  const rest = remaining.split(/\s+/).filter(Boolean);
  if (!rest.length) return "brand name";
  // technical specs: every token is a number, unit, code or short acronym
  const allTechnical = rest.every((w) => {
    const c = w.replace(/^[(\[]+|[)\],.;:]+$/g, "");
    if (!c) return true;
    if (/\d/.test(c)) return true;
    if (UNITS.has(c.toLowerCase())) return true;
    if (/^[A-Z]{2,6}$/.test(c)) return true; // acronym
    if (/^[×x*/+\-–=<>±%]$/.test(c)) return true;
    return false;
  });
  if (allTechnical) return "technical specification / acronyms / numbers";
  return null;
}
