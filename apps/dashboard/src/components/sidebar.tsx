"use client";

import { useProjects } from "@/lib/projects-context";
import { useState, useEffect, useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronDown, Menu, X } from "lucide-react";
import { LogoMark } from "./logo";
import { useAuth } from "@/lib/auth-context";
import { useLiveApi } from "@/hooks/useApi";
import { getOpportunities } from "@/lib/api";
import { isActive, navFor, projectNavFor } from "@/lib/navigation";
import { plural } from "@/lib/format";

// ─── Section expansion state (persisted per browser) ────────────────────────

const STORAGE_KEY = "recurrsive-sidebar-sections-v2"; // v2: workspace and project sections
const DEFAULT_EXPANDED: Record<string, boolean> = {
  project: true,
  workspace: true,
  integrations: true,
  people: true,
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

  // Inside a project: its pages (while it loads too), and once it is known to exist the count of its
  // open opportunities (closed ones need no work). An address naming no project shows the workspace.
  const { currentRef, current } = useProjects();
  const projectRef = current === null ? null : (current?.slug ?? currentRef);
  const countRef = current?.slug ?? null;
  const opportunityTotal = useLiveApi(
    () => getOpportunities({ status: 'open', limit: 1, project: countRef ?? '' }),
    [countRef],
    { enabled: !isPublic && !!user && !!countRef },
  );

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

  const sections = projectRef ? projectNavFor(projectRef) : navFor(user.role); // the project's name is shown above its pages
  const total = countRef ? opportunityTotal.data?.total : undefined;
  const opportunitiesHref = projectRef ? `/projects/${encodeURIComponent(projectRef)}/opportunities` : null;

  return (
    <>
      <button
        type="button"
        className="fixed left-4 top-4 z-[60] flex h-11 w-11 min-h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-surface lg:hidden"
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
          className="fixed inset-0 z-40 cursor-default bg-black/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="main-navigation"
        className={clsx(
          "fixed left-0 top-0 z-50 flex h-full flex-col border-r border-border bg-surface transition-all duration-300",
          collapsed ? "lg:w-[var(--rc-sidebar-collapsed-width)]" : "lg:w-[var(--rc-sidebar-width)]",
          mobileOpen ? "max-lg:w-[var(--rc-sidebar-width)] max-lg:translate-x-0" : "max-lg:-translate-x-full",
        )}
        aria-label="Main navigation"
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-5">
          <LogoMark />
          {!collapsed && (
            <div className="overflow-hidden">
              <p className="gradient-text text-base font-bold leading-tight tracking-tight">Recurrsive</p>
              <p className="text-[11px] leading-tight text-text-secondary">Evidence-led engineering</p>
            </div>
          )}
        </div>

        {projectRef && (
          <div className={clsx("border-b border-border py-3", collapsed ? "px-3" : "px-4")}>
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              title={collapsed ? "All projects" : undefined}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-text-secondary hover:bg-card-hover hover:text-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {collapsed ? <span className="sr-only">All projects</span> : "All projects"}
            </Link>
            {!collapsed && current && (
              <p className="mt-2 truncate px-2 text-sm font-semibold text-text-primary" title={current.repository}>
                {current.name}
                {current.branch && <span className="block truncate text-[11px] font-normal text-text-secondary">branch {current.branch}</span>}
              </p>
            )}
          </div>
        )}

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Pages">
          {sections.map((section) => {
            const isExpanded = collapsed || (expanded[section.key] ?? true);
            const hasActiveItem = section.items.some(({ href, also }) => isActive(href, pathname, also));
            const listId = `nav-section-${section.key}`;
            return (
              <div key={section.key} className="mb-1">
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleSection(section.key)}
                    className="group flex min-h-11 w-full items-center gap-1.5 rounded-lg px-3 pb-1.5 pt-3 hover:bg-card-hover"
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
                      <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-accent-purple" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <div className="mx-2 my-2 border-t border-border" aria-hidden="true" />
                )}

                <ul id={listId} hidden={!isExpanded} className="space-y-0.5">
                  {section.items.map(({ href, label, icon: Icon, also }) => {
                    const active = isActive(href, pathname, also);
                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          onClick={() => setMobileOpen(false)}
                          title={collapsed ? label : undefined}
                          className={clsx(
                            "group relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                            active
                              ? "border border-accent-purple/30 bg-accent-purple/10 text-text-primary"
                              : "text-text-secondary hover:bg-card-hover hover:text-text-primary",
                          )}
                          aria-current={active ? "page" : undefined}
                        >
                          {active && <span className="nav-active-indicator" aria-hidden="true" />}
                          <Icon
                            className={clsx("h-[18px] w-[18px] shrink-0", active ? "text-accent-purple" : "text-text-secondary")}
                            aria-hidden="true"
                          />
                          {collapsed ? <span className="sr-only">{label}</span> : <span>{label}</span>}
                          {!collapsed && href === opportunitiesHref && total !== undefined && (
                            <span
                              className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full border border-accent-purple/30 bg-accent-purple/10 px-1.5 text-[11px] font-semibold text-accent-purple"
                              aria-label={plural(total, 'open opportunity', 'open opportunities')}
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
            className="hidden min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-card py-2 text-xs text-text-secondary hover:bg-card-hover hover:text-text-primary lg:flex"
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

      <div className={clsx("hidden shrink-0 transition-all duration-300 lg:block", collapsed ? "w-[var(--rc-sidebar-collapsed-width)]" : "w-[var(--rc-sidebar-width)]")} />
    </>
  );
}
