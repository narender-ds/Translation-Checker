"use client";
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Checkbox, Dialog, ErrorNote, Input, Label, Select, Textarea } from "@/components/ui";
import { api, useToast } from "@/lib/client";
import type { StaticMapping, Website } from "@/lib/types";

interface FormState {
  name: string; base_url: string; sitemap_url: string; default_lang: string;
  languages: { code: string; name: string; url_prefix: string }[];
  crawl_depth: number; max_pages: number; concurrency: number; delay_ms: number; render_mode: string;
  include: string; exclude: string; brand: string; blockAttrs: string; staticMaps: string; check_images: boolean;
}

const blank = (): FormState => ({
  name: "", base_url: "", sitemap_url: "", default_lang: "en",
  languages: [{ code: "en", name: "English", url_prefix: "/" }, { code: "fr", name: "French", url_prefix: "/fr/" }, { code: "es", name: "Spanish", url_prefix: "/es/" }],
  crawl_depth: 2, max_pages: 100, concurrency: 4, delay_ms: 250, render_mode: "auto", include: "", exclude: "", brand: "", blockAttrs: "", staticMaps: "", check_images: true,
});

/** "/locations | fr=/fr/emplacements | es=/es/ubicaciones" ⇄ StaticMapping */
const parseStatic = (s: string): StaticMapping[] =>
  s.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => {
    const [ref, ...rest] = l.split("|").map((x) => x.trim());
    const targets: Record<string, string> = {};
    for (const part of rest) { const i = part.indexOf("="); if (i > 0) targets[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim(); }
    return { ref, targets };
  });
const formatStatic = (m: StaticMapping[]) => m.map((x) => [x.ref, ...Object.entries(x.targets).map(([c, u]) => `${c}=${u}`)].join(" | ")).join("\n");

const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

function fromWebsite(w: Website): FormState {
  const baseHost = (() => { try { return new URL(w.base_url).origin; } catch { return ""; } })();
  return {
    name: w.name, base_url: w.base_url, sitemap_url: w.sitemap_url ?? "", default_lang: w.default_lang,
    languages: w.languages.map((l) => ({ code: l.code, name: l.name, url_prefix: l.url_prefix.startsWith(baseHost) ? l.url_prefix.slice(baseHost.length) || "/" : l.url_prefix })),
    crawl_depth: w.crawl_depth, max_pages: w.max_pages, concurrency: w.concurrency, delay_ms: w.delay_ms, render_mode: w.render_mode,
    include: w.include_patterns.join("\n"), exclude: w.exclude_patterns.join("\n"), brand: w.brand_terms.join("\n"), blockAttrs: w.block_id_attrs.join(", "), staticMaps: formatStatic(w.static_mappings ?? []), check_images: w.check_images,
  };
}

export function WebsiteFormDialog({ open, onClose, website, onSaved }: { open: boolean; onClose: () => void; website?: Website | null; onSaved: (w: Website) => void }) {
  const [f, setF] = useState<FormState>(blank());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  useEffect(() => { if (open) { setF(website ? fromWebsite(website) : blank()); setError(null); } }, [open, website]);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((x) => ({ ...x, [k]: v }));
  const setLang = (i: number, k: "code" | "name" | "url_prefix", v: string) => setF((x) => ({ ...x, languages: x.languages.map((l, j) => (j === i ? { ...l, [k]: v } : l)) }));

  async function save() {
    setBusy(true); setError(null);
    try {
      const body = {
        name: f.name, base_url: f.base_url, sitemap_url: f.sitemap_url || null, default_lang: f.default_lang, languages: f.languages,
        crawl_depth: Number(f.crawl_depth), max_pages: Number(f.max_pages), concurrency: Number(f.concurrency), delay_ms: Number(f.delay_ms), render_mode: f.render_mode,
        include_patterns: lines(f.include), exclude_patterns: lines(f.exclude), brand_terms: lines(f.brand), block_id_attrs: f.blockAttrs.split(",").map((s) => s.trim()).filter(Boolean), static_mappings: parseStatic(f.staticMaps), check_images: f.check_images,
      };
      const w = website ? await api<Website>(`/api/websites/${website.id}`, { method: "PUT", json: body }) : await api<Website>("/api/websites", { method: "POST", json: body });
      toast({ title: website ? "Website updated" : "Website added", description: w.name, variant: "success" });
      onSaved(w); onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onClose={onClose} wide title={website ? `Edit ${website.name}` : "Add website"} description="Each website has its own crawl history, audits, settings and reports."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>{website ? "Save changes" : "Add website"}</Button></>}>
      <div className="website-form">
        <ErrorNote error={error} />
        <div className="website-form__grid">
          <div><Label htmlFor="wn">Website name</Label><Input id="wn" value={f.name} onChange={(e) => set("name", e.target.value)} placeholder="Samuel" /></div>
          <div><Label htmlFor="wb">Base URL</Label><Input id="wb" value={f.base_url} onChange={(e) => set("base_url", e.target.value)} placeholder="https://www.example.com/" /></div>
          <div className="website-form__field--wide"><Label htmlFor="ws" hint="optional – auto-detected from robots.txt and /sitemap.xml when empty">Sitemap URL</Label><Input id="ws" value={f.sitemap_url} onChange={(e) => set("sitemap_url", e.target.value)} placeholder="https://www.example.com/sitemap.xml" /></div>
        </div>

        <div>
          <div className="website-form__languages-header">
            <Label className="website-form__languages-label">Languages & URL patterns</Label>
            <Button variant="ghost" size="sm" onClick={() => set("languages", [...f.languages, { code: "", name: "", url_prefix: "/" }])}><Plus className="icon-sm" />Add language</Button>
          </div>
          <div className="website-form__languages">
            {f.languages.map((l, i) => (
              <div key={i} className="website-form__language-row">
                <Input value={l.code} onChange={(e) => setLang(i, "code", e.target.value.toLowerCase())} placeholder="en" aria-label="Language code" />
                <Input value={l.name} onChange={(e) => setLang(i, "name", e.target.value)} placeholder="English" aria-label="Language name" />
                <Input value={l.url_prefix} onChange={(e) => setLang(i, "url_prefix", e.target.value)} placeholder="/fr/ or https://fr.example.com/" aria-label="URL prefix" className="website-form__prefix-input" />
                <label className="website-form__reference-option"><input type="radio" name="deflang" checked={f.default_lang === l.code && !!l.code} onChange={() => set("default_lang", l.code)} className="website-form__reference-radio" />Reference</label>
                <Button variant="ghost" size="icon" onClick={() => set("languages", f.languages.filter((_, j) => j !== i))} disabled={f.languages.length <= 1} aria-label="Remove language"><Trash2 className="website-form__remove-icon" /></Button>
              </div>
            ))}
          </div>
          <p className="website-form__note">The reference language&apos;s prefix is a catch-all (e.g. <code>/</code>); longer prefixes such as <code>/fr/</code> win. Translated URLs are matched using hreflang/sitemap data — prefixes only decide which language a URL belongs to.</p>
        </div>

        <div className="website-form__crawl-grid">
          <div><Label htmlFor="cd" hint="link depth">Crawl depth</Label><Input id="cd" type="number" min={0} max={10} value={f.crawl_depth} onChange={(e) => set("crawl_depth", Number(e.target.value))} /></div>
          <div><Label htmlFor="mp" hint="per language">Max pages</Label><Input id="mp" type="number" min={1} value={f.max_pages} onChange={(e) => set("max_pages", Number(e.target.value))} /></div>
          <div><Label htmlFor="cc">Concurrency</Label><Input id="cc" type="number" min={1} max={16} value={f.concurrency} onChange={(e) => set("concurrency", Number(e.target.value))} /></div>
          <div><Label htmlFor="dl" hint="ms">Request delay</Label><Input id="dl" type="number" min={0} value={f.delay_ms} onChange={(e) => set("delay_ms", Number(e.target.value))} /></div>
        </div>
        <div className="website-form__grid">
          <div>
            <Label htmlFor="rm">JavaScript rendering</Label>
            <Select id="rm" value={f.render_mode} onChange={(e) => set("render_mode", e.target.value)}>
              <option value="auto">Auto – render only when the page looks empty</option>
              <option value="never">Never – plain HTTP only (fastest)</option>
              <option value="always">Always – Playwright for every page</option>
            </Select>
          </div>
          <div className="website-form__checkbox-cell"><Checkbox checked={f.check_images} onChange={(e) => set("check_images", e.target.checked)} label="Check images" hint="HTTP status + intrinsic dimensions" /></div>
          <div><Label hint="one per line · glob or regex:…">Included URL patterns</Label><Textarea rows={3} value={f.include} onChange={(e) => set("include", e.target.value)} placeholder="/products/*" className="website-form__code-input" /></div>
          <div><Label hint="one per line">Excluded URL patterns</Label><Textarea rows={3} value={f.exclude} onChange={(e) => set("exclude", e.target.value)} placeholder={"/search*\n/tag/*"} className="website-form__code-input" /></div>
          <div><Label hint="one per line – never flagged as untranslated">Brand / product terms</Label><Textarea rows={2} value={f.brand} onChange={(e) => set("brand", e.target.value)} placeholder="Acme Corp" /></div>
          <div><Label hint="comma separated">CMS block-id attributes</Label><Input value={f.blockAttrs} onChange={(e) => set("blockAttrs", e.target.value)} placeholder="bundle-id, data-component" className="website-form__code-input" /><p className="website-form__help">Attributes the CMS uses to mark components; improves block detection. Blank = defaults.</p></div>
          <div className="website-form__field--wide"><Label hint="one per line · for pages whose translated URL cannot be found from the sitemap / hreflang">Static page mappings</Label><Textarea rows={3} value={f.staticMaps} onChange={(e) => set("staticMaps", e.target.value)} placeholder={"/locations | fr=/fr/emplacements | es=/es/ubicaciones"} className="website-form__code-input" /><p className="website-form__help">Format: <code>reference path | lang=translated path | lang=translated path</code>. Used when a page is not in the sitemap and has no hreflang. These URLs are crawled even if nothing links to them; a mapping added in the Pages table still takes precedence.</p></div>
        </div>
      </div>
    </Dialog>
  );
}
