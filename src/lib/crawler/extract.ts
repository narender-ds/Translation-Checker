import * as cheerio from "cheerio";
import type { Element, AnyNode } from "domhandler";
import { createHash } from "node:crypto";
import { isInternal, normalizeUrl } from "../url";
import type { ElementKind, ExtractedBlock, ExtractedElement, ExtractedPage, PageAlternate } from "../types";

export interface ExtractOptions {
  baseUrl: string;
  blockIdAttrs: string[];
  maxBlocks?: number;
}

const SKIP = new Set(["script", "style", "noscript", "template", "svg", "head", "meta", "link", "iframe", "canvas", "video", "audio", "map", "object", "embed", "source", "track"]);
const SEMANTIC_TAGS = new Set(["section", "article", "aside", "form", "header", "footer", "nav", "details", "dialog"]);
const SEMANTIC_ROLES = new Set(["banner", "contentinfo", "navigation", "region", "complementary", "search", "form", "dialog"]);
const LEAF_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "dl", "img", "picture", "figure", "span", "a", "button", "blockquote", "table", "hr", "label", "em", "strong", "small", "input", "textarea", "select", "pre", "b", "i"]);
const INLINE = new Set(["a", "span", "b", "i", "em", "strong", "small", "sup", "sub", "u", "mark", "code", "abbr", "cite", "time", "br", "wbr", "font", "s", "del", "ins", "q", "var", "kbd", "img", "picture", "source", "svg", "path", "g"]);
const BTN_RE = /(^|[\s_-])(btn|button|cta|bttn)|btn|button/i;
const TITLE_RE = /(^|[\s_-])(title|heading|headline|hdg)([\s_-]|$)|(title|heading|headline)$/i;

const isEl = (n: AnyNode | null | undefined): n is Element => !!n && n.type === "tag";

export function humanize(s: string): string {
  return s
    .replace(/[_\-.]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const clean = (s: string) => s.replace(/[\u00a0\u200b]/g, " ").replace(/\s+/g, " ").trim();

export function extractPage(html: string, pageUrl: string, opts: ExtractOptions): ExtractedPage {
  const $ = cheerio.load(html);
  const baseHref = $("base[href]").attr("href");
  const base = baseHref ? new URL(baseHref, pageUrl).toString() : pageUrl;
  const abs = (u: string | undefined) => (u ? normalizeUrl(u, base) : null);

  // ---- metadata -----------------------------------------------------------
  const title = clean($("head title").first().text()) || clean($("title").first().text());
  const metaDescription = clean($('meta[name="description" i]').attr("content") || $('meta[property="og:description"]').attr("content") || "");
  const htmlLang = ($("html").attr("lang") || $('meta[http-equiv="content-language" i]').attr("content") || "").trim();
  const canonicalRaw = $('link[rel="canonical" i]').attr("href");
  const canonical = abs(canonicalRaw) || null;

  const alternates: PageAlternate[] = [];
  const addAlt = (lang: string, url: string | null, via: PageAlternate["via"]) => {
    if (!url) return;
    if (!alternates.some((a) => a.url === url && a.lang === lang)) alternates.push({ lang: lang.toLowerCase(), url, via });
  };
  $('link[rel~="alternate" i][hreflang]').each((_, e) => addAlt($(e).attr("hreflang") || "", abs($(e).attr("href")), "html"));
  $("a[hreflang][href]").each((_, e) => addAlt($(e).attr("hreflang") || "", abs($(e).attr("href")), "switcher"));
  $('[class*="lang" i],[id*="lang" i],[class*="locale" i],[class*="translat" i],[aria-label*="language" i]').each((_, c) => {
    $(c).find("a[href]").slice(0, 20).each((__, a) => {
      const u = abs($(a).attr("href"));
      if (u && isInternal(u, opts.baseUrl)) addAlt("", u, "switcher");
    });
  });

  // ---- clean DOM ----------------------------------------------------------
  $("script,style,noscript,template,svg,comment").remove();
  $("br").replaceWith(" ");
  $("[hidden],[style*='display:none' i],[style*='display: none' i]").remove();

  const body = $("body").get(0) as Element | undefined;
  if (!body) {
    return { title, metaDescription, h1: "", htmlLang, canonical, headings: [], links: [], alternates, blocks: [], wordCount: 0, imageCount: 0 };
  }

  const headings: { level: number; text: string }[] = [];
  $("h1,h2,h3,h4,h5,h6").each((_, h) => {
    const t = clean($(h).text());
    if (t) headings.push({ level: Number(h.tagName.slice(1)), text: t });
  });

  const links: ExtractedPage["links"] = [];
  const seenLinks = new Set<string>();
  $("a[href]").each((_, a) => {
    const h = $(a).attr("href") || "";
    if (/^(javascript:|mailto:|tel:|#)/i.test(h)) return;
    const u = abs(h);
    if (!u || seenLinks.has(u) || links.length >= 600) return;
    seenLinks.add(u);
    links.push({ href: u, text: clean($(a).text()).slice(0, 120), internal: isInternal(u, opts.baseUrl) });
  });

  // ---- helpers ------------------------------------------------------------
  const textOf = (e: Element) => clean($(e).text());
  const cls = (e: Element) => (e.attribs?.class || "") + " " + (e.attribs?.id || "");
  const isHeadingTag = (t: string) => /^h[1-6]$/.test(t);

  const hasText = (e: Element) => clean($(e).text()).length > 0;
  const hasMedia = (e: Element) => $(e).find("img,picture,input,textarea,select,button").length > 0 || ["img", "picture", "input", "textarea", "select", "button"].includes(e.name);
  const contentChildren = (e: Element): Element[] => e.children.filter(isEl).filter((c) => !SKIP.has(c.name) && (hasText(c) || hasMedia(c)));

  const blockIdOf = (e: Element): string | null => {
    for (const a of opts.blockIdAttrs) if (e.attribs?.[a]) return e.attribs[a];
    return null;
  };
  const isSemantic = (e: Element) => SEMANTIC_TAGS.has(e.name) || SEMANTIC_ROLES.has(e.attribs?.role || "") || !!blockIdOf(e);
  const containsSemantic = (e: Element) => $(e).find("section,article,aside,form,header,footer,nav").length > 0;
  const isLeafish = (e: Element) => LEAF_TAGS.has(e.name) && !containsSemantic(e);
  const isForcedContainer = (e: Element) => e.name === "main" || e.attribs?.role === "main" || e.name === "body";
  const sigOf = (e: Element) => `${e.name}.${(e.attribs?.class || "").split(/\s+/)[0] || ""}`;

  const isStructural = (c: Element) =>
    isSemantic(c) || $(c).find("h1,h2,h3,h4,h5,h6").length > 0 || (hasMedia(c) && textOf(c).length > 20);

  const isContainerOfBlocks = (e: Element): boolean => {
    if (isForcedContainer(e)) return true;
    const kids = contentChildren(e);
    if (kids.length < 2) return false;
    const structural = kids.filter(isStructural);
    if (structural.length < 2) return false;
    // repeated small siblings (cards in a grid) form ONE block, not many
    if (structural.length >= 3) {
      const sigs = new Set(structural.map(sigOf));
      const avgLen = structural.reduce((n, c) => n + textOf(c).length, 0) / structural.length;
      const headsPer = structural.reduce((n, c) => n + $(c).find("h1,h2,h3,h4,h5,h6").length, 0) / structural.length;
      if (sigs.size === 1 && avgLen < 350 && headsPer <= 1.5) return false;
    }
    return true;
  };

  type Candidate = Element | Element[];
  const split = (e: Element, depth: number): Candidate[] => {
    const kids = contentChildren(e);
    if (!kids.length) return [];
    if (kids.length === 1) {
      const k = kids[0];
      if (depth < 14 && !isSemantic(k) && !isLeafish(k)) return split(k, depth + 1);
      return [k];
    }
    const out: Candidate[] = [];
    let loose: Element[] = [];
    const flush = () => {
      if (loose.length) out.push(loose.length === 1 ? loose[0] : loose);
      loose = [];
    };
    for (const k of kids) {
      if (isSemantic(k) && !isForcedContainer(k)) {
        flush();
        out.push(k);
      } else if (isLeafish(k)) loose.push(k);
      else if (depth < 14 && isContainerOfBlocks(k)) {
        flush();
        out.push(...split(k, depth + 1));
      } else {
        flush();
        out.push(k);
      }
    }
    flush();
    return out;
  };

  const containsTagged = (e: Element) => opts.blockIdAttrs.some((a) => $(e).find(`[${a}]`).length > 0);
  const descendTagged = (e: Element, depth: number): Candidate[] => {
    const out: Candidate[] = [];
    for (const k of contentChildren(e)) {
      if (blockIdOf(k)) out.push(k);
      else if (containsTagged(k) && depth < 20) out.push(...descendTagged(k, depth + 1));
      else out.push(...split(k, depth + 1).length ? split(k, depth + 1) : [k]);
    }
    return out;
  };

  const taggedCount = opts.blockIdAttrs.length ? $(opts.blockIdAttrs.map((a) => `[${a}]`).join(",")).length : 0;
  let candidates: Candidate[] = taggedCount >= 2 ? descendTagged(body, 0) : split(body, 0);
  if (!candidates.length) candidates = [body];

  // ---- element collection -------------------------------------------------
  const selectorOf = (e: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = e;
    while (cur && cur.name !== "body" && cur.name !== "html") {
      const id = cur.attribs?.id;
      if (id && /^[A-Za-z][\w-]*$/.test(id) && $(`#${id}`).length === 1) {
        parts.unshift(`#${id}`);
        return parts.join(" > ");
      }
      const parent: Element | null = (cur.parent as Element | null) && isEl(cur.parent as AnyNode) ? (cur.parent as Element) : null;
      const idx = parent ? parent.children.filter(isEl).indexOf(cur) + 1 : 1;
      parts.unshift(`${cur.name}:nth-child(${idx})`);
      cur = parent;
    }
    return "body > " + parts.join(" > ");
  };

  const isButtonLike = (e: Element) =>
    e.name === "button" || (e.name === "input" && /^(submit|button|reset)$/i.test(e.attribs?.type || "")) || e.attribs?.role === "button" || (e.name === "a" && BTN_RE.test(e.attribs?.class || ""));

  const inlineOnly = (e: Element): boolean => {
    let ok = true;
    const walk = (n: Element) => {
      for (const c of n.children.filter(isEl)) {
        if (!ok) return;
        if (!INLINE.has(c.name) || isButtonLike(c)) { ok = false; return; }
        walk(c);
      }
    };
    walk(e);
    return ok;
  };

  const attrNum = (v: string | undefined) => {
    const n = parseInt(v || "", 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const imageOf = (img: Element): { src: string; attrs: ExtractedElement["attrs"] } | null => {
    const a = img.attribs || {};
    let src = a.src && !a.src.startsWith("data:") ? a.src : a["data-src"] || a["data-lazy-src"] || a["data-original"] || "";
    if (!src) {
      const ss = a.srcset || a["data-srcset"] || (img.parent && isEl(img.parent as AnyNode) && (img.parent as Element).name === "picture" ? $(img.parent as Element).find("source").first().attr("srcset") : "") || "";
      src = ss.split(",")[0]?.trim().split(/\s+/)[0] || "";
    }
    if (!src || src.startsWith("data:")) return null;
    const url = abs(src);
    if (!url) return null;
    const w = attrNum(a.width);
    const h = attrNum(a.height);
    if (w !== null && h !== null && w <= 2 && h <= 2) return null;
    const alt = a.alt ?? "";
    return { src: url, attrs: { src: url, alt, hasAlt: a.alt !== undefined ? 1 : 0, width: w, height: h, decorative: alt === "" || a.role === "presentation" ? 1 : 0 } };
  };

  const collect = (root: Element[]): ExtractedElement[] => {
    const out: ExtractedElement[] = [];
    const push = (kind: ElementKind, node: Element, text: string, attrs: ExtractedElement["attrs"] = {}) => {
      if (out.length >= 500) return;
      out.push({ idx: out.length, kind, tag: node.name, text, selector: "", attrs });
    };
    const imagesIn = (n: Element) => {
      const imgs = n.name === "img" ? [n] : ($(n).find("img").toArray() as Element[]);
      for (const im of imgs) {
        const r = imageOf(im);
        if (r) push("image", im, r.attrs.alt as string, r.attrs);
      }
    };
    const anchor = (a: Element) => {
      const t = textOf(a);
      if (t && inlineOnly(a)) {
        push(isButtonLike(a) ? "button" : "link", a, t, { href: abs(a.attribs?.href) });
        imagesIn(a);
      } else if (t) container(a);
      else imagesIn(a);
    };
    const container = (e: Element) => {
      let stray = "";
      const flushStray = () => {
        const t = clean(stray);
        stray = "";
        if (t) push("paragraph", e, t);
      };
      for (const n of e.children) {
        if (n.type === "text") stray += n.data;
        else if (isEl(n)) {
          if (INLINE.has(n.name) && !isButtonLike(n) && n.name !== "img" && n.name !== "picture" && n.name !== "a") stray += " " + textOf(n) + " ";
          else {
            flushStray();
            visit(n);
          }
        }
      }
      flushStray();
    };
    const li = (l: Element) => {
      if ($(l).find("ul,ol").length) return container(l);
      const kids = l.children.filter(isEl).filter((c) => !SKIP.has(c.name));
      const t = textOf(l);
      if (!t) return imagesIn(l);
      if (kids.length === 1 && kids[0].name === "a" && textOf(kids[0]) === t) return anchor(kids[0]);
      if (inlineOnly(l)) {
        push("list_item", l, t);
        imagesIn(l);
      } else container(l);
    };
    const visit = (n: Element) => {
      const tag = n.name;
      if (SKIP.has(tag)) return;
      if (isHeadingTag(tag)) {
        const t = textOf(n);
        if (t) push("heading", n, t, { level: Number(tag[1]) });
        return imagesIn(n);
      }
      if (["p", "blockquote", "pre", "address", "legend"].includes(tag)) {
        if (inlineOnly(n)) {
          const t = textOf(n);
          if (t) push("paragraph", n, t);
          return imagesIn(n);
        }
        return container(n);
      }
      if (tag === "summary") {
        const t = textOf(n);
        if (t) push("heading", n, t, { level: 0 });
        return;
      }
      if (tag === "ul" || tag === "ol") {
        for (const c of n.children.filter(isEl)) c.name === "li" ? li(c) : visit(c);
        return;
      }
      if (tag === "li") return li(n);
      if (tag === "dl") {
        for (const c of n.children.filter(isEl)) {
          const t = textOf(c);
          if (t && (c.name === "dt" || c.name === "dd")) push("list_item", c, t);
        }
        return;
      }
      if (tag === "table") {
        $(n).find("th,td").each((_, c) => {
          const t = clean($(c).text());
          if (t) push(c.tagName === "th" ? "label" : "list_item", c as Element, t);
        });
        return;
      }
      if (tag === "figcaption") {
        const t = textOf(n);
        if (t) push("caption", n, t);
        return;
      }
      if (tag === "a") return anchor(n);
      if (tag === "button" || (tag === "input" && /^(submit|button|reset)$/i.test(n.attribs?.type || ""))) {
        const t = tag === "input" ? clean(n.attribs?.value || "") : textOf(n) || clean(n.attribs?.["aria-label"] || "");
        if (t) push("button", n, t);
        return;
      }
      if (tag === "label") {
        const t = textOf(n);
        if (t) push("label", n, t);
        return;
      }
      if (tag === "input" || tag === "textarea" || tag === "select") {
        if (/^(hidden|checkbox|radio|submit|button|image|file)$/i.test(n.attribs?.type || "")) return;
        const ph = clean(n.attribs?.placeholder || "");
        if (ph) push("label", n, ph, { placeholder: 1 });
        return;
      }
      if (tag === "img") return imagesIn(n);
      if (tag === "picture") return imagesIn(n);
      if (tag === "figure") return container(n);
      if (n.attribs?.role === "button") {
        const t = textOf(n);
        if (t) push("button", n, t);
        return;
      }
      // generic container
      if (inlineOnly(n) && textOf(n)) {
        const t = textOf(n);
        push(TITLE_RE.test(n.attribs?.class || "") ? "heading" : "paragraph", n, t, TITLE_RE.test(n.attribs?.class || "") ? { level: 0 } : {});
        return imagesIn(n);
      }
      container(n);
    };
    for (const r of root) visit(r);
    return out.map((e, i) => ({ ...e, idx: i }));
  };

  // ---- block classification ----------------------------------------------
  const TYPE_LABEL: Record<string, string> = {
    hero: "Hero Banner", header: "Header", footer: "Footer", navigation: "Navigation", form: "Form", carousel: "Carousel",
    accordion: "Accordion / FAQ", cta: "Call To Action", testimonial: "Testimonials", grid: "Card Grid", gallery: "Image Gallery",
    "media-text": "Media + Text", text: "Text Section", cookie: "Cookie Banner", breadcrumb: "Breadcrumb",
  };

  const classify = (nodes: Element[], els: ExtractedElement[], idx: number, total: number, bid: string | null): string => {
    const first = nodes[0];
    const sig = nodes.map((n) => `${n.name} ${n.attribs?.class || ""} ${n.attribs?.id || ""} ${n.attribs?.role || ""}`).join(" ").toLowerCase() + " " + (bid || "").toLowerCase();
    const count = (k: ElementKind) => els.filter((e) => e.kind === k).length;
    const imgs = count("image");
    const heads = count("heading");
    const links = count("link");
    const hasForm = nodes.some((n) => n.name === "form" || $(n).find("form,input,textarea,select").length > 0);
    if (/cookie|consent|gdpr|onetrust/.test(sig)) return "cookie";
    if (first.name === "footer" || /contentinfo|footer/.test(sig)) return "footer";
    if (first.name === "header" || /banner(?!.*hero)|(^|[\s_-])header|masthead/.test(sig) && idx === 0 && !/hero/.test(sig)) return "header";
    if (/breadcrumb/.test(sig)) return "breadcrumb";
    if (/hero|jumbotron|splash/.test(sig) || (/banner/.test(sig) && idx <= 2) || (idx <= 1 && els.some((e) => e.kind === "heading" && e.tag === "h1") && imgs >= 1)) return "hero";
    if (first.name === "nav" || (/nav|menu/.test(sig) && links >= 3 && count("paragraph") <= 1)) return "navigation";
    if (hasForm && els.some((e) => e.kind === "label" || e.kind === "button")) return "form";
    if (/carousel|slider|swiper|slick/.test(sig)) return "carousel";
    if (/accordion|faq|collapse/.test(sig) || nodes.some((n) => n.name === "details" || $(n).find("details").length > 1)) return "accordion";
    if (/testimonial|review|quote/.test(sig)) return "testimonial";
    if (imgs >= 4 && count("paragraph") + heads <= imgs) return "gallery";
    if (heads >= 3 && imgs >= 3) return "grid";
    if (/grid|cards|listing|products|list/.test(sig) && heads >= 2) return "grid";
    if (/cta|call-to-action|callout/.test(sig) || (heads <= 1 && count("button") + count("link") >= 1 && count("paragraph") <= 1 && imgs === 0 && idx > 0)) return "cta";
    if (imgs >= 1 && els.length - imgs >= 1) return "media-text";
    void total;
    return "text";
  };

  // ---- build blocks -------------------------------------------------------
  const maxBlocks = opts.maxBlocks ?? 80;
  const blocks: ExtractedBlock[] = [];
  const keyCount = new Map<string, number>();
  let idx = 0;
  for (const c of candidates) {
    if (blocks.length >= maxBlocks) break;
    const nodes = Array.isArray(c) ? c : [c];
    const els = collect(nodes);
    if (!els.length) continue;
    const bid = nodes.length === 1 ? blockIdOf(nodes[0]) : null;
    // bundle id: the block's own attribute, else the first one on the grouped nodes / their descendants
    let bundleId: string | null = bid;
    for (const n of nodes) {
      if (bundleId) break;
      bundleId = blockIdOf(n);
      if (!bundleId && opts.blockIdAttrs.length) {
        const t = $(n).find(opts.blockIdAttrs.map((a) => `[${a}]`).join(",")).first().get(0) as Element | undefined;
        if (t) bundleId = blockIdOf(t);
      }
    }
    const type = classify(nodes, els, idx, candidates.length, bid);
    const heading = els.find((e) => e.kind === "heading")?.text;
    const label = TYPE_LABEL[type] || "Section";
    let name = bid ? humanize(bid) : label;
    if (!bid && heading) name = `${label}: ${heading.length > 48 ? heading.slice(0, 45) + "…" : heading}`;
    else if (bid && heading && heading.length <= 48) name = `${humanize(bid)}: ${heading}`;
    const baseKey = bid || type;
    const n = keyCount.get(baseKey) || 0;
    keyCount.set(baseKey, n + 1);
    blocks.push({ idx: idx++, key: `${baseKey}#${n}`, bundleId, name, type, selector: selectorOf(nodes[0]), elements: els });
  }

  const textTotal = blocks.reduce((n, b) => n + b.elements.filter((e) => e.kind !== "image").reduce((m, e) => m + e.text.split(/\s+/).length, 0), 0);
  const imageCount = blocks.reduce((n, b) => n + b.elements.filter((e) => e.kind === "image").length, 0);
  const h1 = headings.find((h) => h.level === 1)?.text || "";
  return { title, metaDescription, h1, htmlLang, canonical, headings, links, alternates, blocks, wordCount: textTotal, imageCount };
}

export function contentHash(p: ExtractedPage): string {
  const h = createHash("sha1");
  h.update(p.title + "|" + p.metaDescription);
  for (const b of p.blocks) for (const e of b.elements) h.update(`${e.kind}:${e.text}:${e.attrs.src ?? ""}\n`);
  return h.digest("hex");
}
