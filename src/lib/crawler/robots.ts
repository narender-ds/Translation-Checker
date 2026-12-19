import { fetchText, USER_AGENT } from "./http";

interface Rule { allow: boolean; pattern: RegExp; len: number }

export class Robots {
  constructor(private rules: Rule[], public crawlDelaySec: number, public sitemaps: string[]) {}

  static empty() {
    return new Robots([], 0, []);
  }

  allowed(url: string): boolean {
    let path: string;
    try {
      const u = new URL(url);
      path = u.pathname + u.search;
    } catch {
      return false;
    }
    let best: Rule | null = null;
    for (const r of this.rules) {
      if (r.pattern.test(path) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
    }
    return best ? best.allow : true;
  }
}

function toRegex(p: string): RegExp {
  const end = p.endsWith("$");
  const body = (end ? p.slice(0, -1) : p).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp("^" + body + (end ? "$" : ""));
}

export function parseRobots(text: string, agent = "translationauditbot"): Robots {
  type Group = { agents: string[]; rules: Rule[]; delay: number };
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let cur: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const i = line.indexOf(":");
    if (i < 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    const v = line.slice(i + 1).trim();
    if (k === "sitemap") { sitemaps.push(v); continue; }
    if (k === "user-agent") {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [], delay: 0 }; groups.push(cur); }
      cur.agents.push(v.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (k === "allow" || k === "disallow") {
      if (v === "") { if (k === "disallow") continue; }
      cur.rules.push({ allow: k === "allow", pattern: toRegex(v || "/"), len: v.length });
    } else if (k === "crawl-delay") {
      const n = Number(v);
      if (Number.isFinite(n)) cur.delay = n;
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && agent.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  return new Robots(chosen.flatMap((g) => g.rules), Math.max(0, ...chosen.map((g) => g.delay), 0), sitemaps);
}

export async function loadRobots(origin: string, signal?: AbortSignal): Promise<Robots> {
  try {
    const r = await fetchText(new URL("/robots.txt", origin).toString(), { retries: 1, timeoutMs: 10000, signal });
    if (r.status >= 400) return Robots.empty();
    return parseRobots(r.text, USER_AGENT.split("/")[0].toLowerCase());
  } catch {
    return Robots.empty();
  }
}
