"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import useSWR, { SWRConfig } from "swr";
import type { Website } from "./types";

export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { ...(init?.json !== undefined ? { "content-type": "application/json" } : {}), ...init?.headers },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try { msg = (await res.json()).error || msg; } catch { /* not json */ }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}
export const fetcher = (url: string) => api(url);

export const qs = (o: Record<string, string | number | boolean | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "" && v !== false) p.set(k, String(v === true ? 1 : v));
  return p.toString();
};

// ---------------------------------------------------------------- toasts
export interface ToastMsg { id: number; title: string; description?: string; variant?: "success" | "error" | "info" }
const ToastCtx = createContext<(t: Omit<ToastMsg, "id">) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
let toastId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastMsg[]>([]);
  const push = useCallback((t: Omit<ToastMsg, "id">) => {
    const id = ++toastId;
    setItems((x) => [...x, { ...t, id }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), t.variant === "error" ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`pointer-events-auto animate-in rounded-lg border bg-white p-3 shadow-[var(--shadow-pop)] ${t.variant === "error" ? "border-red-200" : t.variant === "success" ? "border-emerald-200" : "border-border"}`}>
            <div className="flex items-start gap-2.5">
              <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${t.variant === "error" ? "bg-red-500" : t.variant === "success" ? "bg-emerald-500" : "bg-indigo-500"}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">{t.title}</p>
                {t.description && <p className="mt-0.5 break-words text-xs text-slate-600">{t.description}</p>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- website context
interface WebsiteRow extends Website { pages: number; audits: number; lastAudit: { id: number; status: string; finished_at: string | null; created_at: string } | null; latestJobId: number | null }
interface WebsiteCtxValue { websites: WebsiteRow[]; current: WebsiteRow | null; setCurrentId: (id: number | null) => void; loading: boolean; reload: () => void }
const WebsiteCtx = createContext<WebsiteCtxValue>({ websites: [], current: null, setCurrentId: () => undefined, loading: true, reload: () => undefined });
export const useWebsite = () => useContext(WebsiteCtx);

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <SWRConfig value={{ fetcher, revalidateOnFocus: false, shouldRetryOnError: false }}>
      <ToastProvider>
        <WebsiteProvider>{children}</WebsiteProvider>
      </ToastProvider>
    </SWRConfig>
  );
}

function WebsiteProvider({ children }: { children: ReactNode }) {
  const { data, isLoading, mutate } = useSWR<WebsiteRow[]>("/api/websites");
  const [id, setId] = useState<number | null>(null);
  useEffect(() => {
    const s = localStorage.getItem("ta.website");
    if (s) setId(Number(s));
  }, []);
  const websites = useMemo(() => data ?? [], [data]);
  const current = websites.find((w) => w.id === id) ?? websites[0] ?? null;
  const value = useMemo<WebsiteCtxValue>(() => ({
    websites, current, loading: isLoading, reload: () => void mutate(),
    setCurrentId: (n) => { setId(n); if (n) localStorage.setItem("ta.website", String(n)); },
  }), [websites, current, isLoading, mutate]);
  return <WebsiteCtx.Provider value={value}>{children}</WebsiteCtx.Provider>;
}
