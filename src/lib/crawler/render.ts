import { USER_AGENT } from "./http";

/* Playwright is optional. Everything here degrades gracefully if the package or browser is absent. */
type PW = typeof import("playwright");
type Browser = import("playwright").Browser;

let pw: PW | null | undefined;
let browserPromise: Promise<Browser> | null = null;
let available: boolean | undefined;

async function loadPw(): Promise<PW | null> {
  if (pw !== undefined) return pw;
  try {
    pw = await import("playwright");
  } catch {
    pw = null;
  }
  return pw;
}

let launchOpts: { channel?: string; executablePath?: string } | null | undefined;

function chromiumArgs(): string[] | undefined {
  const args = (process.env.PLAYWRIGHT_CHROMIUM_ARGS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return args.length ? args : undefined;
}

/** Try, in order: BROWSER_EXECUTABLE_PATH, Playwright's bundled Chromium, installed Google Chrome, installed Microsoft Edge. */
async function launchAny(): Promise<Browser> {
  const p = (await loadPw())!;
  const candidates: { channel?: string; executablePath?: string }[] = [];
  if (process.env.BROWSER_EXECUTABLE_PATH) candidates.push({ executablePath: process.env.BROWSER_EXECUTABLE_PATH });
  if (launchOpts) candidates.unshift(launchOpts);
  candidates.push({}, { channel: "chrome" }, { channel: "msedge" });
  const args = chromiumArgs();
  let last: unknown;
  for (const c of candidates) {
    try {
      const br = await p.chromium.launch({ headless: true, ...(args ? { args } : {}), ...c });
      launchOpts = c;
      return br;
    } catch (e) {
      last = e;
    }
  }
  launchOpts = null;
  throw last instanceof Error ? last : new Error("No browser could be launched");
}

export async function browserAvailable(): Promise<boolean> {
  if (available !== undefined) return available;
  if (!(await loadPw())) return (available = false);
  try {
    const br = await launchAny();
    await br.close();
    available = true;
  } catch {
    available = false;
  }
  return available;
}

export async function getBrowser(): Promise<Browser> {
  if (!(await browserAvailable())) throw new Error("No browser available for rendering. Install Chromium (npx playwright install chromium), install Google Chrome / Microsoft Edge, or set BROWSER_EXECUTABLE_PATH.");
  if (!browserPromise) {
    browserPromise = launchAny().then((b) => {
      b.on("disconnected", () => { browserPromise = null; });
      return b;
    });
  }
  return browserPromise;
}

export async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    browserPromise = null;
    await b?.close().catch(() => undefined);
  }
}

export async function renderPage(url: string, o: { timeoutMs?: number; viewport?: { width: number; height: number } } = {}) {
  const browser = await getBrowser();
  const ctx = await browser.newContext({ userAgent: USER_AGENT, viewport: o.viewport ?? { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  try {
    await page.route("**/*", (r) => {
      const t = r.request().resourceType();
      return t === "font" || t === "media" ? r.abort() : r.continue();
    });
    const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: o.timeoutMs ?? 30000 });
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
    // trigger lazy-loaded content
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 700) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    }).catch(() => undefined);
    await page.waitForTimeout(300);
    return { html: await page.content(), finalUrl: page.url(), status: resp?.status() ?? 0 };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}
