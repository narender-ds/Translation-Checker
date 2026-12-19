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
  if (loading) return <div className="site-switcher__skeleton skeleton" />;
  if (!websites.length) return <Link href="/websites" className="site-switcher__empty-link">Add your first website →</Link>;
  return (
    <label className="site-switcher">
      <Globe className="site-switcher__icon" />
      <select aria-label="Active website" value={current?.id ?? ""} onChange={(e) => setCurrentId(Number(e.target.value))}
        className="site-switcher__select">
        {websites.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
      </select>
      <ChevronsUpDown className="site-switcher__chevron" />
    </label>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/") || (href === "/pages" && path.startsWith("/compare")) || (href === "/block-analysis" && path.startsWith("/visual")));
  const nav = (
    <nav className="nav" aria-label="Main">
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={isActive(n.href) ? "page" : undefined}
          className={cn("nav__link", isActive(n.href) ? "nav__link--active" : "nav__link--idle")}>
          <n.icon className={cn("nav__icon", isActive(n.href) ? "nav__icon--active" : "nav__icon--idle")} />
          {n.label}
        </Link>
      ))}
    </nav>
  );
  const brand = (
    <Link href="/" className="brand">
      <span className="brand__logo"><Languages className="brand__logo-icon" /></span>
      <span className="brand__text"><span className="brand__name">Translation Audit</span><span className="brand__tagline">Multilingual content QA</span></span>
    </Link>
  );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        {brand}
        {nav}
        <p className="sidebar__footnote">Proof of concept · runs locally</p>
      </aside>
      {open && (
        <div className="drawer" onClick={() => setOpen(false)}>
          <div className="drawer__backdrop" />
          <aside className="drawer__panel anim-slide-in" onClick={(e) => e.stopPropagation()}>
            <div className="drawer__header">{brand}<button onClick={() => setOpen(false)} className="drawer__close" aria-label="Close menu"><X className="icon" /></button></div>
            {nav}
          </aside>
        </div>
      )}
      <div className="app-shell__body">
        <header className="topbar">
          <button onClick={() => setOpen(true)} className="topbar__menu-button" aria-label="Open menu"><Menu className="topbar__menu-icon" /></button>
          <span className="topbar__label">Website</span>
          <WebsiteSwitcher />
        </header>
        <main className="app-shell__content">{children}</main>
      </div>
    </div>
  );
}
