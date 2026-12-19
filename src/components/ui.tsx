"use client";
import * as React from "react";
import { createPortal } from "react-dom";
import { cva, type VariantProps } from "class-variance-authority";
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, ChevronsUpDown, Loader2, X, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TranslationStatus } from "@/lib/types";

// ------------------------------------------------------------------ Button
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-primary text-white shadow-sm hover:bg-indigo-700",
        secondary: "border border-border bg-white text-slate-700 shadow-sm hover:bg-slate-50",
        ghost: "text-slate-600 hover:bg-slate-100",
        danger: "bg-red-600 text-white shadow-sm hover:bg-red-700",
        soft: "bg-primary-soft text-indigo-700 hover:bg-indigo-100",
      },
      size: { sm: "h-8 px-3 text-xs", md: "h-9 px-4", lg: "h-10 px-5", icon: "h-8 w-8" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> { loading?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, ...p }, ref) => (
  <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...p}>
    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
    {children}
  </button>
));
Button.displayName = "Button";

// ------------------------------------------------------------------ Card
export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("rounded-xl border border-border bg-card shadow-card", className)} {...p} />;
export const CardHeader = ({ className, title, description, action }: { className?: string; title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode }) => (
  <div className={cn("flex items-start justify-between gap-3 border-b border-border px-5 py-4", className)}>
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
    </div>
    {action}
  </div>
);
export const CardBody = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn("p-5", className)} {...p} />;

// ------------------------------------------------------------------ Form controls
const field = "w-full rounded-lg border border-border bg-white px-3 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:bg-slate-50";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cn(field, "h-9", className)} {...p} />);
Input.displayName = "Input";
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} className={cn(field, "py-2", className)} {...p} />);
Textarea.displayName = "Textarea";
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => <select ref={ref} className={cn(field, "h-9 cursor-pointer pr-8", className)} {...p} />);
Select.displayName = "Select";
export const Label = ({ className, hint, children, ...p }: React.LabelHTMLAttributes<HTMLLabelElement> & { hint?: string }) => (
  <label className={cn("mb-1.5 block text-xs font-medium text-slate-700", className)} {...p}>
    {children}
    {hint && <span className="ml-1.5 font-normal text-slate-400">{hint}</span>}
  </label>
);
export function Checkbox({ label, hint, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode; hint?: string }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-2.5 text-sm text-slate-700", className)}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 cursor-pointer rounded border-slate-300 text-primary focus:ring-indigo-300" {...p} />
      <span>
        {label}
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

// ------------------------------------------------------------------ Badge / Status
export const Badge = ({ className, tone = "slate", ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: "slate" | "indigo" | "green" | "red" | "amber" | "pink" | "blue" }) => {
  const tones = { slate: "bg-slate-100 text-slate-700", indigo: "bg-indigo-50 text-indigo-700", green: "bg-emerald-50 text-emerald-700", red: "bg-red-50 text-red-700", amber: "bg-amber-50 text-amber-800", pink: "bg-pink-50 text-pink-700", blue: "bg-blue-50 text-blue-700" };
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", tones[tone], className)} {...p} />;
};

export const STATUS_STYLE: Record<TranslationStatus, { tone: "green" | "red" | "amber" | "pink" | "blue" | "slate"; dot: string; hex: string }> = {
  Translated: { tone: "green", dot: "bg-emerald-500", hex: "#10b981" },
  "Not Translated": { tone: "red", dot: "bg-red-500", hex: "#ef4444" },
  "Partially Translated": { tone: "amber", dot: "bg-amber-500", hex: "#f59e0b" },
  Missing: { tone: "pink", dot: "bg-pink-500", hex: "#ec4899" },
  "Needs Review": { tone: "blue", dot: "bg-blue-500", hex: "#3b82f6" },
  "Not Applicable": { tone: "slate", dot: "bg-slate-400", hex: "#94a3b8" },
};
export function StatusBadge({ status, manual }: { status: string; manual?: boolean }) {
  const s = STATUS_STYLE[status as TranslationStatus] ?? STATUS_STYLE["Not Applicable"];
  return (
    <Badge tone={s.tone} title={manual ? "Manually corrected" : undefined}>
      <span className={cn("h-1.5 w-1.5 rounded-full", s.dot)} />
      {status}
      {manual && <span className="text-[10px] opacity-70">✎</span>}
    </Badge>
  );
}
export const LangChip = ({ lang }: { lang: string }) => <span className="inline-flex h-5 min-w-7 items-center justify-center rounded bg-slate-100 px-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">{lang}</span>;

// ------------------------------------------------------------------ Progress / Skeleton / Empty
export const Progress = ({ value, className, tone = "bg-primary" }: { value: number; className?: string; tone?: string }) => (
  <div className={cn("h-2 w-full overflow-hidden rounded-full bg-slate-100", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
    <div className={cn("h-full rounded-full transition-all duration-500", tone)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
  </div>
);
export const Skeleton = ({ className }: { className?: string }) => <div className={cn("skeleton h-4", className)} />;
export function EmptyState({ icon: Icon = Inbox, title, description, action }: { icon?: React.ComponentType<{ className?: string }>; title: string; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-indigo-50 text-indigo-600"><Icon className="h-5 w-5" /></div>
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {description && <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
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
    <div className={cn("fixed inset-0 z-50 flex bg-slate-900/40 backdrop-blur-[1px]", side ? "justify-end" : "items-center justify-center p-4")} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      {children}
    </div>,
    document.body,
  );
}
export function Dialog({ open, onClose, title, description, children, footer, wide }: { open: boolean; onClose: () => void; title: string; description?: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  return (
    <Overlay open={open} onClose={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn("animate-in flex max-h-[92vh] w-full flex-col rounded-xl bg-white shadow-[var(--shadow-pop)]", wide ? "max-w-3xl" : "max-w-lg")}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border bg-slate-50/60 px-5 py-3">{footer}</div>}
      </div>
    </Overlay>
  );
}
export function Sheet({ open, onClose, title, children, width = "max-w-3xl" }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode; width?: string }) {
  return (
    <Overlay open={open} onClose={onClose} side>
      <aside role="dialog" aria-modal="true" className={cn("animate-slide flex h-full w-full flex-col bg-white shadow-[var(--shadow-pop)]", width)}>
        <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-3.5">
          <div className="min-w-0 text-base font-semibold text-slate-900">{title}</div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </aside>
    </Overlay>
  );
}

// ------------------------------------------------------------------ Tabs
export function Tabs<T extends string>({ value, onChange, tabs, className }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: React.ReactNode; count?: number }[]; className?: string }) {
  return (
    <div className={cn("inline-flex rounded-lg bg-slate-100 p-1", className)} role="tablist">
      {tabs.map((t) => (
        <button key={t.value} role="tab" aria-selected={value === t.value} onClick={() => onChange(t.value)}
          className={cn("cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors", value === t.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900")}>
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 text-xs text-slate-400">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Data table (server-driven sort / pagination)
export interface Column<T> { key: string; header: React.ReactNode; cell: (row: T) => React.ReactNode; sortKey?: string; className?: string; width?: string }
export function DataTable<T>({ columns, rows, loading, rowKey, onRowClick, sort, order, onSort, empty, page, pageSize, total, onPage, onPageSize, rowClassName }: {
  columns: Column<T>[]; rows: T[] | undefined; loading?: boolean; rowKey: (r: T) => string | number; onRowClick?: (r: T) => void;
  sort?: string; order?: "asc" | "desc"; onSort?: (key: string) => void; empty?: React.ReactNode;
  page?: number; pageSize?: number; total?: number; onPage?: (p: number) => void; onPageSize?: (n: number) => void; rowClassName?: (r: T) => string | undefined;
}) {
  const pages = total !== undefined && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-max border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-slate-50/80 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
              {columns.map((c) => (
                <th key={c.key} className={cn("px-4 py-2.5", c.className)} style={c.width ? { width: c.width } : undefined} aria-sort={c.sortKey && sort === c.sortKey ? (order === "desc" ? "descending" : "ascending") : undefined}>
                  {c.sortKey && onSort ? (
                    <button onClick={() => onSort(c.sortKey!)} className="inline-flex cursor-pointer items-center gap-1 uppercase tracking-wide hover:text-slate-900">
                      {c.header}
                      {sort === c.sortKey ? (order === "desc" ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />) : <ChevronsUpDown className="h-3 w-3 opacity-40" />}
                    </button>
                  ) : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && !rows && Array.from({ length: 6 }).map((_, i) => (
              <tr key={i} className="border-b border-border/70">{columns.map((c) => <td key={c.key} className="px-4 py-3"><Skeleton className="h-4 w-full max-w-[160px]" /></td>)}</tr>
            ))}
            {rows?.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cn("border-b border-border/70 transition-colors last:border-0", onRowClick && "cursor-pointer hover:bg-indigo-50/40", rowClassName?.(r))}>
                {columns.map((c) => <td key={c.key} className={cn("px-4 py-2.5 align-top text-slate-700", c.className)}>{c.cell(r)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows && rows.length === 0 && (empty ?? <EmptyState title="Nothing to show" description="No rows match the current filters." />)}
      {total !== undefined && page !== undefined && pageSize !== undefined && total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-xs text-slate-500">
          <div>Showing {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total.toLocaleString()}</div>
          <div className="flex items-center gap-2">
            {onPageSize && (
              <Select className="h-8 w-[110px] text-xs" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} aria-label="Rows per page">
                {[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </Select>
            )}
            <Button variant="secondary" size="icon" disabled={page <= 1} onClick={() => onPage?.(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
            <span className="min-w-14 text-center tabular-nums">{page} / {pages}</span>
            <Button variant="secondary" size="icon" disabled={page >= pages} onClick={() => onPage?.(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ misc
export const PageHeader = ({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
      {description && <p className="mt-1 max-w-3xl text-sm text-slate-500">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export function StatCard({ label, value, sub, icon: Icon, tone = "indigo" }: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; tone?: "indigo" | "green" | "red" | "amber" | "pink" | "blue" | "slate" }) {
  const t = { indigo: "bg-indigo-50 text-indigo-600", green: "bg-emerald-50 text-emerald-600", red: "bg-red-50 text-red-600", amber: "bg-amber-50 text-amber-600", pink: "bg-pink-50 text-pink-600", blue: "bg-blue-50 text-blue-600", slate: "bg-slate-100 text-slate-600" }[tone];
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight text-slate-900">{value}</p>
          {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
        </div>
        {Icon && <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", t)}><Icon className="h-[18px] w-[18px]" /></div>}
      </div>
    </Card>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error instanceof Error ? error.message : String(error)}</div>;
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = React.useState(value);
  React.useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function UrlText({ url, className, plain }: { url: string | null | undefined; className?: string; plain?: boolean }) {
  if (!url) return <span className="text-slate-400">—</span>;
  let p = url;
  let host = "";
  try { const u = new URL(url); p = (u.pathname.replace(/\/$/, "") || "/") + u.search; host = u.host; } catch { /* keep */ }
  if (plain) return <span title={url} className={cn("break-all font-mono text-xs text-slate-700", className)}>{p}</span>;
  return <a href={url} target="_blank" rel="noreferrer" title={url} onClick={(e) => e.stopPropagation()} className={cn("break-all font-mono text-xs text-slate-700 hover:text-indigo-600 hover:underline", className)}>{p}<span className="sr-only"> on {host}</span></a>;
}
