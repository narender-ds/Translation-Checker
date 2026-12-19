"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { LayoutDashboard, Globe, ClipboardCheck, FileText, Boxes, FileBarChart, Settings, Languages, Menu, X, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWebsite } from "@/lib/client";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/websites", label: "Websites", icon: Globe },
  { href: "/audits", label: "Translation Audits", icon: ClipboardCheck },
  { href: "/pages", label: "Pages", icon: FileText },
  { href: "/block-analysis", label: "Block Analysis", icon: Boxes },
  { href: "/reports", label: "Reports", icon: FileBarChart },
  { href: "/settings", label: "Settings", icon: Settings },
];

function WebsiteSwitcher() {
  const { websites, current, setCurrentId, loading } = useWebsite();
  if (loading) return <div className="skeleton h-9 w-52" />;
  if (!websites.length) return <Link href="/websites" className="text-sm font-medium text-indigo-600 hover:underline">Add your first website →</Link>;
  return (
    <label className="relative flex items-center">
      <Globe className="pointer-events-none absolute left-2.5 h-4 w-4 text-slate-400" />
      <select aria-label="Active website" value={current?.id ?? ""} onChange={(e) => setCurrentId(Number(e.target.value))}
        className="h-9 w-56 cursor-pointer appearance-none rounded-lg border border-border bg-white pl-8 pr-8 text-sm font-medium text-slate-800 shadow-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-indigo-200">
        {websites.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <ChevronsUpDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400" />
    </label>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/") || (href === "/pages" && path.startsWith("/compare")) || (href === "/block-analysis" && path.startsWith("/visual")));
  const nav = (
    <nav className="flex flex-col gap-0.5 px-3" aria-label="Main">
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={isActive(n.href) ? "page" : undefined}
          className={cn("flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors", isActive(n.href) ? "bg-primary-soft text-indigo-700" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")}>
          <n.icon className={cn("h-[18px] w-[18px]", isActive(n.href) ? "text-indigo-600" : "text-slate-400")} />
          {n.label}
        </Link>
      ))}
    </nav>
  );
  const brand = (
    <Link href="/" className="flex items-center gap-2.5 px-6 py-5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-white shadow-sm"><Languages className="h-[18px] w-[18px]" /></span>
      <span className="leading-tight"><span className="block text-sm font-semibold text-slate-900">Translation Audit</span><span className="block text-[11px] text-slate-500">Multilingual content QA</span></span>
    </Link>
  );
  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-white lg:flex">
        {brand}
        {nav}
        <p className="mt-auto px-6 py-4 text-[11px] text-slate-400">Proof of concept · runs locally</p>
      </aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-slate-900/40" />
          <aside className="animate-slide absolute inset-y-0 left-0 flex w-64 flex-col bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between pr-3">{brand}<button onClick={() => setOpen(false)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close menu"><X className="h-4 w-4" /></button></div>
            {nav}
          </aside>
        </div>
      )}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-white/85 px-4 backdrop-blur lg:px-8">
          <button onClick={() => setOpen(true)} className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden" aria-label="Open menu"><Menu className="h-5 w-5" /></button>
          <span className="hidden text-xs font-medium uppercase tracking-wide text-slate-400 sm:block">Website</span>
          <WebsiteSwitcher />
        </header>
        <main className="mx-auto max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
