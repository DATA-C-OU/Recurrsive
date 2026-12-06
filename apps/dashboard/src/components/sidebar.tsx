"use client";

import { ProjectSwitcher } from "./project-switcher";
import { useProjects } from "@/lib/projects-context";
import { useState, useEffect, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, ChevronDown, Zap, Menu, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useApi } from "@/hooks/useApi";
import { getOpportunities } from "@/lib/api";
import { isActive, navFor } from "@/lib/navigation";

// ─── Section expansion state (persisted per browser) ────────────────────────

const STORAGE_KEY = "recurrsive-sidebar-sections";
const DEFAULT_EXPANDED: Record<string, boolean> = {
  intelligence: true,
  analysis: true,
  operations: false,
  administration: false,
};
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedValue: Record<string, boolean> = DEFAULT_EXPANDED;

function readExpanded(): Record<string, boolean> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage unavailable
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    try {
      cachedValue = raw ? { ...DEFAULT_EXPANDED, ...JSON.parse(raw) } : DEFAULT_EXPANDED;
    } catch {
      cachedValue = DEFAULT_EXPANDED;
    }
  }
  return cachedValue;
}

function writeExpanded(next: Record<string, boolean>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage full or unavailable
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const PUBLIC_PAGES = ["/login", "/setup", "/invite"];

// ─── Component ───────────────────────────────────────────────────────────────

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const expanded = useSyncExternalStore(subscribe, readExpanded, () => DEFAULT_EXPANDED);
  const isPublic = PUBLIC_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // Open opportunities for the nav badge (one request per page load): closed ones need no work.
  const { generation } = useProjects();
  const opportunityTotal = useApi(() => getOpportunities({ status: 'open', limit: 1 }), [generation], { enabled: !isPublic && !!user });

  // Escape closes the mobile drawer.
  useEffect(() => {
    if (!mobileOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMobileOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const toggleSection = useCallback(
    (key: string) => writeExpanded({ ...expanded, [key]: !(expanded[key] ?? true) }),
    [expanded],
  );

  if (isPublic || !user) return null;

  const sections = navFor(user.role);
  const total = opportunityTotal.data?.total;

  return (
    <>
      <button
        type="button"
        className="fixed left-4 top-4 z-[60] flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface lg:hidden"
        onClick={() => setMobileOpen((o) => !o)}
        aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={mobileOpen}
        aria-controls="main-navigation"
      >
        {mobileOpen ? (
          <X className="h-5 w-5 text-text-secondary" aria-hidden="true" />
        ) : (
          <Menu className="h-5 w-5 text-text-secondary" aria-hidden="true" />
        )}
      </button>

      {/* Mobile backdrop: a real button so it is operable; Escape and the toggle above also close. */}
      {mobileOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close navigation"
          className="fixed inset-0 z-40 cursor-default bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="main-navigation"
        className={clsx(
          "fixed left-0 top-0 z-50 flex h-full flex-col border-r border-border bg-surface transition-all duration-300",
          collapsed ? "lg:w-[68px]" : "lg:w-[260px]",
          mobileOpen ? "max-lg:w-[260px] max-lg:translate-x-0" : "max-lg:-translate-x-full",
        )}
        aria-label="Main navigation"
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-pink-600">
            <Zap className="h-[18px] w-[18px] text-white" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="overflow-hidden">
              <p className="gradient-text text-base font-bold leading-tight tracking-tight">Recurrsive</p>
              <p className="text-[11px] leading-tight text-text-secondary">Engineering Intelligence</p>
            </div>
          )}
        </div>

        {!collapsed && <ProjectSwitcher />}

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Pages">
          {sections.map((section) => {
            const isExpanded = collapsed || (expanded[section.key] ?? true);
            const hasActiveItem = section.items.some(({ href }) => isActive(href, pathname));
            const listId = `nav-section-${section.key}`;
            return (
              <div key={section.key} className="mb-1">
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleSection(section.key)}
                    className="group flex w-full items-center gap-1.5 rounded-lg px-3 pb-1.5 pt-3 hover:bg-white/5"
                    aria-expanded={isExpanded}
                    aria-controls={listId}
                  >
                    <ChevronDown
                      className={clsx("h-3 w-3 text-text-secondary transition-transform duration-200", !isExpanded && "-rotate-90")}
                      aria-hidden="true"
                    />
                    <span className="select-none text-[11px] font-semibold uppercase tracking-widest text-text-secondary">
                      {section.label}
                    </span>
                    {!isExpanded && hasActiveItem && (
                      <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-accent-blue" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <div className="mx-2 my-2 border-t border-border" aria-hidden="true" />
                )}

                <ul id={listId} hidden={!isExpanded} className="space-y-0.5">
                  {section.items.map(({ href, label, icon: Icon }) => {
                    const active = isActive(href, pathname);
                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          onClick={() => setMobileOpen(false)}
                          title={collapsed ? label : undefined}
                          className={clsx(
                            "group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                            active
                              ? "border border-white/10 bg-white/[0.07] text-text-primary"
                              : "text-text-secondary hover:bg-white/5 hover:text-text-primary",
                          )}
                          aria-current={active ? "page" : undefined}
                        >
                          {active && <span className="nav-active-indicator" aria-hidden="true" />}
                          <Icon
                            className={clsx("h-[18px] w-[18px] shrink-0", active ? "text-purple-300" : "text-text-secondary")}
                            aria-hidden="true"
                          />
                          {collapsed ? <span className="sr-only">{label}</span> : <span>{label}</span>}
                          {!collapsed && href === "/opportunities" && total !== undefined && (
                            <span
                              className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-purple-500/20 px-1.5 text-[11px] font-semibold text-purple-100"
                              aria-label={`${total} open opportunities`}
                            >
                              {total}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        <div className="px-3 pb-4">
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden w-full items-center justify-center gap-2 rounded-xl bg-white/5 py-2 text-xs text-text-secondary hover:bg-white/10 hover:text-text-primary lg:flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      <div className={clsx("hidden shrink-0 transition-all duration-300 lg:block", collapsed ? "w-[68px]" : "w-[260px]")} />
    </>
  );
}
