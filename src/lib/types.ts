export type TranslationStatus =
  | "Translated"
  | "Not Translated"
  | "Partially Translated"
  | "Missing"
  | "Needs Review"
  | "Not Applicable";

export const ALL_STATUSES: TranslationStatus[] = [
  "Translated",
  "Not Translated",
  "Partially Translated",
  "Missing",
  "Needs Review",
  "Not Applicable",
];

/** Statuses that count as a translation problem. */
export const ISSUE_STATUSES: TranslationStatus[] = ["Not Translated", "Partially Translated", "Missing"];

export type ElementKind =
  | "meta"
  | "heading"
  | "paragraph"
  | "list_item"
  | "button"
  | "link"
  | "label"
  | "caption"
  | "image"
  | "block";

export type RenderMode = "auto" | "always" | "never";

export interface WebsiteLanguage {
  id?: number;
  code: string;
  name: string;
  /** Absolute URL prefix, e.g. https://www.samuel.com/fr/ */
  url_prefix: string;
  is_default: boolean;
}

/** A page whose translated URLs are known up-front (static pages missing from sitemaps), e.g. /locations → fr: /fr/emplacements */
export interface StaticMapping {
  ref: string;
  targets: Record<string, string>;
}

export interface Website {
  id: number;
  name: string;
  base_url: string;
  sitemap_url: string | null;
  default_lang: string;
  crawl_depth: number;
  max_pages: number;
  concurrency: number;
  delay_ms: number;
  render_mode: RenderMode;
  include_patterns: string[];
  exclude_patterns: string[];
  brand_terms: string[];
  block_id_attrs: string[];
  static_mappings: StaticMapping[];
  check_images: boolean;
  created_at: string;
  updated_at: string;
  languages: WebsiteLanguage[];
}

export interface PageAlternate {
  lang: string;
  url: string;
  via: "html" | "sitemap" | "switcher";
}

export interface ExtractedElement {
  idx: number;
  kind: ElementKind;
  tag: string;
  text: string;
  selector: string;
  attrs: Record<string, string | number | null>;
}

export interface ExtractedBlock {
  idx: number;
  key: string;
  /** CMS bundle id (e.g. bundle-id="about_v1"), when the block carries one */
  bundleId: string | null;
  name: string;
  type: string;
  selector: string;
  elements: ExtractedElement[];
}

export interface ExtractedPage {
  title: string;
  metaDescription: string;
  h1: string;
  htmlLang: string;
  canonical: string | null;
  headings: { level: number; text: string }[];
  links: { href: string; text: string; internal: boolean }[];
  alternates: PageAlternate[];
  blocks: ExtractedBlock[];
  wordCount: number;
  imageCount: number;
}

export interface JobConfig {
  languages: string[];
  mode: "full" | "analyze" | "discover";
  crawlDepth: number;
  maxPages: number;
  concurrency: number;
  delayMs: number;
  renderMode: RenderMode;
  incremental: boolean;
  checkImages: boolean;
  visual: boolean;
  visualMaxPages: number;
  useAi: boolean;
}
