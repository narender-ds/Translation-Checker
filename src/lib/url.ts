import type { WebsiteLanguage } from "./types";

const TRACKING = /^(utm_|fbclid|gclid|mc_|_hs|ref$|ref_)/i;

export function stripWww(host: string) {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Normalise a URL so that equivalent URLs compare equal. Returns null when unparsable / non-http. */
export function normalizeUrl(input: string, base?: string): string | null {
  try {
    const u = new URL(input.trim(), base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    u.hostname = u.hostname.toLowerCase();
    if ((u.protocol === "https:" && u.port === "443") || (u.protocol === "http:" && u.port === "80")) u.port = "";
    const keep: [string, string][] = [];
    u.searchParams.forEach((v, k) => {
      if (!TRACKING.test(k)) keep.push([k, v]);
    });
    keep.sort((a, b) => a[0].localeCompare(b[0]));
    u.search = "";
    for (const [k, v] of keep) u.searchParams.append(k, v);
    let s = u.toString();
    // drop trailing slash everywhere (including root) so "/fr/" == "/fr" == "https://x.com"
    s = s.replace(/\/(?=(\?|$))/, "");
    return s;
  } catch {
    return null;
  }
}

export function isInternal(url: string, baseUrl: string): boolean {
  try {
    return stripWww(new URL(url).hostname) === stripWww(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

export function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return (u.pathname + u.search) || "/";
  } catch {
    return url;
  }
}

/** Key used for prefix comparisons: host(without www) + path with a trailing slash. */
function prefixKey(url: string): string {
  const u = new URL(url);
  let p = u.pathname;
  if (!p.endsWith("/")) p += "/";
  return stripWww(u.hostname) + p.toLowerCase();
}

/** Resolve a user-entered prefix ("/fr/", "fr.example.com", full URL) against the base URL. */
export function resolvePrefix(input: string, baseUrl: string): string {
  const t = input.trim() || "/";
  try {
    if (/^https?:\/\//i.test(t)) return new URL(t).toString();
    return new URL(t, baseUrl).toString();
  } catch {
    return baseUrl;
  }
}

/** Find the language of a URL from the configured prefixes (longest prefix wins). */
export function langOfUrl(url: string, langs: WebsiteLanguage[]): string | null {
  let key: string;
  try {
    key = prefixKey(url);
  } catch {
    return null;
  }
  let best: { code: string; len: number } | null = null;
  for (const l of langs) {
    let pk: string;
    try {
      pk = prefixKey(l.url_prefix);
    } catch {
      continue;
    }
    if (key.startsWith(pk) || key + "" === pk) {
      if (!best || pk.length > best.len) best = { code: l.code, len: pk.length };
    }
  }
  return best?.code ?? null;
}

/** Strip a language's prefix to obtain the path remainder (used for the URL-pattern fallback). */
export function remainderAfterPrefix(url: string, prefix: string): string | null {
  try {
    const k = prefixKey(url);
    const p = prefixKey(prefix);
    if (!k.startsWith(p)) return null;
    return k.slice(p.length).replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function withPrefix(prefix: string, remainder: string): string {
  const base = prefix.replace(/\/+$/, "");
  return normalizeUrl(remainder ? `${base}/${remainder}` : base) as string;
}

function globToRegex(g: string): RegExp {
  if (g.startsWith("regex:")) return new RegExp(g.slice(6), "i");
  const esc = g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(esc, "i");
}

/** Include/exclude filter. Patterns are globs matched against path+query (or "regex:..."). */
export function passesFilters(url: string, include: string[], exclude: string[]): boolean {
  const p = pathOf(url);
  const full = url;
  for (const e of exclude) {
    if (!e.trim()) continue;
    const r = globToRegex(e.trim());
    if (r.test(p) || r.test(full)) return false;
  }
  const inc = include.map((s) => s.trim()).filter(Boolean);
  if (!inc.length) return true;
  return inc.some((i) => {
    const r = globToRegex(i);
    return r.test(p) || r.test(full);
  });
}

const NON_HTML_EXT = /\.(jpe?g|png|gif|webp|svg|ico|avif|pdf|zip|gz|rar|mp4|mp3|mov|avi|woff2?|ttf|eot|css|js|json|xml|txt|docx?|xlsx?|pptx?|csv)(\?|$)/i;
export function looksLikeAsset(url: string): boolean {
  try {
    return NON_HTML_EXT.test(new URL(url).pathname + "?");
  } catch {
    return true;
  }
}

/** Normalise an hreflang value to its primary language subtag ("fr-CA" -> "fr"). */
export function baseLang(code: string | null | undefined): string {
  return (code || "").toLowerCase().split(/[-_]/)[0];
}

export function slugOf(url: string): string {
  try {
    const p = new URL(url).pathname.replace(/\/+$/, "");
    return decodeURIComponent(p.split("/").filter(Boolean).pop() || "");
  } catch {
    return "";
  }
}
