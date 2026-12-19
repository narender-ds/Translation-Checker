"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { cva, type VariantProps } from "class-variance-authority";
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, ChevronsUpDown, Loader2, X, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TranslationStatus } from "@/lib/types";

// ------------------------------------------------------------------ Button
const buttonVariants = cva("btn", {
  variants: {
    variant: { primary: "btn--primary", secondary: "btn--secondary", ghost: "btn--ghost", danger: "btn--danger", soft: "btn--soft" },
    size: { sm: "btn--sm", md: "btn--md", lg: "btn--lg", icon: "btn--icon" },
  },
  defaultVariants: { variant: "primary", size: "md" },
});
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { loading?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...p }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...p}>
    {loading && <Loader2 className="btn__spinner" />}
    {children}
  </button>
));
Button.displayName = "Button";

// ------------------------------------------------------------------ Card
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("card", className)} {...p} />;
export const CardHeader = ({ className, title, description, action }: { className?: string; title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode }) => (
  <div className={cn("card__header", className)}>
    <div className="card__heading">
      <h3 className="card__title">{title}</h3>
      {description && <p className="card__description">{description}</p>}
    </div>
    {action}
  </div>
);
export const CardBody = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("card__body", className)} {...p} />;

// ------------------------------------------------------------------ Form controls
const field = "field";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cn(field, "field--input", className)} {...p} />);
Input.displayName = "Input";
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} className={cn(field, "field--textarea", className)} {...p} />);
Textarea.displayName = "Textarea";
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => <select ref={ref} className={cn(field, "field--select", className)} {...p} />);
Select.displayName = "Select";
export const Label = ({ className, hint, children, ...p }: React.LabelHTMLAttributes<HTMLLabelElement> & { hint?: string }) => (
  <label className={cn("label", className)} {...p}>
    {children}
    {hint && <span className="label__hint">{hint}</span>}
  </label>
);
export function Checkbox({ label, hint, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode; hint?: string }) {
  return (
    <label className={cn("checkbox", className)}>
      <input type="checkbox" className="checkbox__input" {...p} />
      <span>
        {label}
        {hint && <span className="checkbox__hint">{hint}</span>}
      </span>
    </label>
  );
}

// ------------------------------------------------------------------ Badge / Status
export const Badge = ({ className, tone = "slate", ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: "slate" | "indigo" | "green" | "red" | "amber" | "pink" | "blue" }) => {
  const tones = { slate: "badge--slate", indigo: "badge--indigo", green: "badge--green", red: "badge--red", amber: "badge--amber", pink: "badge--pink", blue: "badge--blue" };
  return <span className={cn("badge", tones[tone], className)} {...p} />;
};

export const STATUS_STYLE: Record<TranslationStatus, { tone: "green" | "red" | "amber" | "pink" | "blue" | "slate"; dot: string; seg: string; hex: string }> = {
  Translated: { tone: "green", dot: "status-dot--green", seg: "counts-bar__segment--green", hex: "#10b981" },
  "Not Translated": { tone: "red", dot: "status-dot--red", seg: "counts-bar__segment--red", hex: "#ef4444" },
  "Partially Translated": { tone: "amber", dot: "status-dot--amber", seg: "counts-bar__segment--amber", hex: "#f59e0b" },
  Missing: { tone: "pink", dot: "status-dot--pink", seg: "counts-bar__segment--pink", hex: "#ec4899" },
  "Needs Review": { tone: "blue", dot: "status-dot--blue", seg: "counts-bar__segment--blue", hex: "#3b82f6" },
  "Not Applicable": { tone: "slate", dot: "status-dot--slate", seg: "counts-bar__segment--slate", hex: "#94a3b8" },
};
export function StatusBadge({ status, manual }: { status: string; manual?: boolean }) {
  const s = STATUS_STYLE[status as TranslationStatus] ?? STATUS_STYLE["Not Applicable"];
  return (
    <Badge tone={s.tone} title={manual ? "Manually corrected" : undefined}>
      <span className={cn("badge__dot", s.dot)} />
      {status}
      {manual && <span className="badge__manual">✎</span>}
    </Badge>
  );
}
export const LangChip = ({ lang }: { lang: string }) => <span className="lang-chip">{lang}</span>;

// ------------------------------------------------------------------ Progress / Skeleton / Empty
/** Maps a 0–100 value to a `pct-N` width class (defined in styles/utilities.css). */
export const pct = (v: number) => `width-pct-${Math.max(0, Math.min(100, Math.round(v)))}`;
export const Progress = ({ value, className, tone = "progress__bar--primary" }: { value: number; className?: string; tone?: string }) => (
  <div className={cn("progress", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
    <div className={cn("progress__bar", tone, pct(value))} />
  </div>
);
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton--line skeleton", className)} />;
export function EmptyState({ icon: Icon = Inbox, title, description, action }: { icon?: React.ComponentType<{ className?: string }>; title: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <div className="empty-state__icon"><Icon className="empty-state__icon-svg" /></div>
      <p className="empty-state__title">{title}</p>
      {description && <p className="empty-state__description">{description}</p>}
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ Dialog / Sheet
function useLockScroll(open: boolean) {
  React.useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);
}
function Overlay({ open, onClose, children, side }: { open: boolean; onClose: () => void; children: React.ReactNode; side?: boolean }) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  useLockScroll(open);
  React.useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!mounted || !open) return null;
  return createPortal(
    <div className={cn("overlay", side ? "overlay--side" : "overlay--center")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {children}
    </div>,
    document.body,
  );
}
export function Dialog({ open, onClose, title, description, children, footer, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  return (
    <Overlay open={open} onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn("dialog anim-fade-in", wide ? "dialog--wide" : "dialog--narrow")}>
        <div className="dialog__header">
          <div className="shrinkable">
            <h2 className="dialog__title">{title}</h2>
            {description && <p className="dialog__description">{description}</p>}
          </div>
          <button onClick={onClose} className="close-button" aria-label="Close"><X className="icon" /></button>
        </div>
        <div className="dialog__body">{children}</div>
        {footer && <div className="dialog__footer">{footer}</div>}
      </div>
    </Overlay>
  );
}
export function Sheet({ open, onClose, title, children, width = "sheet--3xl" }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; width?: string }) {
  return (
    <Overlay open={open} onClose={onClose} side>
      <aside role="dialog" aria-modal="true" className={cn("sheet anim-slide-in", width)}>
        <div className="sheet__header">
          <div className="sheet__title">{title}</div>
          <button onClick={onClose} className="close-button" aria-label="Close"><X className="icon" /></button>
        </div>
        <div className="sheet__body">{children}</div>
      </aside>
    </Overlay>
  );
}

// ------------------------------------------------------------------ Tabs
export function Tabs<T extends string>({ value, onChange, tabs, className }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: React.ReactNode; count?: number }[]; className?: string }) {
  return (
    <div className={cn("tabs", className)} role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={cn("tabs__tab", value === t.value ? "tabs__tab--active" : "tabs__tab--idle")}>
          {t.label}
          {t.count !== undefined && <span className="tabs__count">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Data table (server-driven sort / pagination)
export interface Column<T> { key: string; header: React.ReactNode; cell: (row: T) => React.ReactNode; sortKey?: string; className?: string }
export function DataTable<T>({ columns, rows, loading, rowKey, onRowClick, sort, order, onSort, empty, page, pageSize, total, onPage, onPageSize, rowClassName }: {
  columns: Column<T>[]; rows: T[] | undefined; loading?: boolean; rowKey: (r: T) => string | number; onRowClick?: (r: T) => void;
  sort?: string; order?: "asc" | "desc"; onSort?: (key: string) => void; empty?: React.ReactNode;
  page?: number; pageSize?: number; total?: number; onPage?: (p: number) => void; onPageSize?: (n: number) => void; rowClassName?: (r: T) => string | undefined;
}) {
  const pages = total !== undefined && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div>
      <div className="data-table__scroll">
        <table className="data-table">
          <thead>
            <tr className="data-table__head-row">
              {columns.map((c) => (
                <th key={c.key} className={cn("data-table__th", c.className)} aria-sort={c.sortKey && sort === c.sortKey ? (order === "desc" ? "descending" : "ascending") : undefined}>
                  {c.sortKey && onSort ? (
                    <button onClick={() => onSort(c.sortKey!)} className="data-table__sort">
                      {c.header}
                      {sort === c.sortKey ? (order === "desc" ? <ChevronDown className="data-table__sort-icon" /> : <ChevronUp className="data-table__sort-icon" />) : <ChevronsUpDown className="data-table__sort-icon--idle" />}
                    </button>
                  ) : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !rows && Array.from({ length: 6 }).map((_, i) => (
              <tr key={i} className="data-table__row--skeleton">{columns.map((c) => <td key={c.key} className="data-table__cell--skeleton"><Skeleton className="data-table__skeleton" /></td>)}</tr>
            ))}
            {rows?.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cn("data-table__row", onRowClick && "data-table__row--clickable", rowClassName?.(r))}>
                {columns.map((c) => <td key={c.key} className={cn("data-table__cell", c.className)}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows && rows.length === 0 && (empty ?? <EmptyState title="Nothing to show" description="No rows match the current filters." />)}
      {total !== undefined && page !== undefined && pageSize !== undefined && total > 0 && (
        <div className="data-table__footer">
          <div>Showing {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total.toLocaleString()}</div>
          <div className="data-table__pager">
            {onPageSize && (
              <Select className="data-table__page-size" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} aria-label="Rows per page">
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </Select>
            )}
            <Button variant="secondary" size="icon" disabled={page <= 1} onClick={() => onPage?.(page - 1)} aria-label="Previous page"><ChevronLeft className="icon" /></Button>
            <span className="data-table__page-indicator">{page} / {pages}</span>
            <Button variant="secondary" size="icon" disabled={page >= pages} onClick={() => onPage?.(page + 1)} aria-label="Next page"><ChevronRight className="icon" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ misc
export const PageHeader = ({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) => (
  <div className="page-header">
    <div className="shrinkable">
      <h1 className="page-header__title">{title}</h1>
      {description && <p className="page-header__description">{description}</p>}
    </div>
    {actions && <div className="page-header__actions">{actions}</div>}
  </div>
);

export function StatCard({ label, value, sub, icon: Icon, tone = "indigo" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; tone?: "indigo" | "green" | "red" | "amber" | "pink" | "blue" | "slate" }) {
  const t = `stat-card__icon--${tone}`;
  return (
    <Card className="stat-card">
      <div className="stat-card__inner">
        <div className="shrinkable">
          <p className="stat-card__label">{label}</p>
          <p className="stat-card__value">{value}</p>
          {sub && <p className="stat-card__sub">{sub}</p>}
        </div>
        {Icon && <div className={cn("stat-card__icon", t)}><Icon className="stat-card__icon-svg" /></div>}
      </div>
    </Card>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="error-note">{error instanceof Error ? error.message : String(error)}</div>;
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = React.useState(value);
  React.useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function UrlText({ url, className, plain }: { url: string | null | undefined; className?: string; plain?: boolean }) {
  if (!url) return <span className="url-text--empty">—</span>;
  let p = url;
  let host = "";
  try { const u = new URL(url); p = (u.pathname.replace(/\/$/, "") || "/") + u.search; host = u.host; } catch { /* keep */ }
  if (plain) return <span title={url} className={cn("url-text", className)}>{p}</span>;
  return <a href={url} target="_blank" rel="noreferrer" title={url} onClick={(e) => e.stopPropagation()} className={cn("url-text--link", className)}>{p}<span className="sr-only"> on {host}</span></a>;
}
