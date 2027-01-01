"use client";

import { useProjects } from "@/lib/projects-context";
import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { ArrowLeft, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import { LogoMark } from "./logo";
import { useAuth } from "@/lib/auth-context";
import { useLiveApi } from "@/hooks/useApi";
import { useAssistant } from "@/hooks/useAssistant";
import { useKept } from "@/hooks/useKept";
import { getOpportunities } from "@/lib/api";
import { isActive, navFor, projectNavFor, type NavSection } from "@/lib/navigation";
import { standsAlone } from "@/lib/public-pages";
import { plural } from "@/lib/format";
import { usePersonal } from "@/lib/personal";
import { PRODUCT } from '@/lib/product';

/** One row of the sidebar: as high as a finger on a phone, as a line of a dense tool beside a mouse. */
const ITEM = "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 text-sm text-muted transition-colors hover:bg-fill hover:text-ink lg:min-h-8";


/** The pages beside what a person looks at: the project's, while they are in one, else the workspace's. */
function useSections(projectRef: string | null, name: string | undefined): NavSection[] {
  const { user } = useAuth();
  const assistant = useAssistant();
  const personal = usePersonal();
  return projectRef ? projectNavFor(projectRef, name) : navFor(user?.role, { answers: assistant?.answers ?? false, personal });
}

// ─── Component ───────────────────────────────────────────────────────────────

export default function Sidebar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const [width, setWidth] = useKept("sidebar", ["wide", "narrow"]);
  const collapsed = width === "narrow";
  const [mobileOpen, setMobileOpen] = useState(false);
  const alone = standsAlone(pathname);

  // Inside a project: its pages (while it loads too), and once it is known to have been analyzed the count of
  // its open opportunities (closed ones need no work): before its first analysis there is none to count, and
  // "0" would read as nothing to do. An address naming no project shows the workspace.
  const { currentRef, current } = useProjects();
  const projectRef = current === null ? null : (current?.slug ?? currentRef);
  const sections = useSections(projectRef, current?.name);
  const countRef = current?.lastAnalysis ? current.slug : null;
  const opportunityTotal = useLiveApi(
    () => getOpportunities({ status: 'open', limit: 1, project: countRef ?? '' }),
    [countRef],
    { enabled: !alone && !!user && !!countRef },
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

  if (alone || !user) return null;

  const total = countRef ? opportunityTotal.data?.total : undefined;
  const opportunitiesHref = projectRef ? `/projects/${encodeURIComponent(projectRef)}/opportunities` : null;

  return (
    <>
      <button
        type="button"
        className="fixed left-3 top-1.5 z-[60] flex h-11 w-11 items-center justify-center rounded-lg text-muted hover:bg-raised lg:hidden"
        onClick={() => setMobileOpen((o) => !o)}
        aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
        aria-expanded={mobileOpen}
        aria-controls="main-navigation"
      >
        {mobileOpen ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <Menu className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      {/* Mobile backdrop: a real button so it is operable; Escape and the toggle above also close. */}
      {mobileOpen && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close navigation"
          className="fixed inset-0 z-40 cursor-default bg-scrim lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <aside
        id="main-navigation"
        className={clsx(
          "fixed left-0 top-0 z-50 flex h-full flex-col border-r border-line bg-sidebar transition-[width,transform] duration-200",
          collapsed ? "lg:w-[var(--rc-sidebar-collapsed-width)]" : "lg:w-[var(--rc-sidebar-width)]",
          mobileOpen ? "max-lg:w-[var(--rc-sidebar-width)] max-lg:translate-x-0" : "max-lg:-translate-x-full",
        )}
        aria-label="Main navigation"
      >
        <div className={clsx("flex h-14 shrink-0 items-center gap-2.5 px-4 max-lg:pl-16", collapsed && "lg:justify-center lg:px-0")}>
          <LogoMark />
          {!collapsed && <p className="text-[15px] font-semibold tracking-tight text-ink">{PRODUCT.name}</p>}
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Pages">
          {projectRef && (
            <Link href="/" onClick={() => setMobileOpen(false)} title={collapsed ? "All projects" : undefined} className={ITEM}>
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              {collapsed ? <span className="sr-only">All projects</span> : "All projects"}
            </Link>
          )}
          {sections.map((section) => {
            const headingId = `nav-section-${section.key}`;
            return (
              <section key={section.key} aria-labelledby={headingId}>
                <h2 id={headingId} className={collapsed ? "sr-only" : "truncate px-2.5 pb-1 text-xs font-medium text-faint"} title={section.label}>
                  {section.label}
                </h2>
                <ul className="space-y-px">
                  {section.items.map(({ href, label, icon: Icon }) => {
                    const active = isActive(href, pathname);
                    return (
                      <li key={href}>
                        <Link
                          href={href}
                          onClick={() => setMobileOpen(false)}
                          title={collapsed ? label : undefined}
                          className={clsx(ITEM, active && "bg-fill-strong text-ink")}
                          aria-current={active ? "page" : undefined}
                        >
                          <Icon className={clsx("h-4 w-4 shrink-0", active && "text-brand")} aria-hidden="true" />
                          {collapsed ? <span className="sr-only">{label}</span> : <span className="truncate">{label}</span>}
                          {!collapsed && href === opportunitiesHref && total !== undefined && (
                            <span className="ml-auto text-xs tabular-nums text-faint" aria-label={plural(total, "open opportunity", "open opportunities")}>
                              {total}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </nav>

        <div className="px-3 pb-3 pt-1 max-lg:hidden">
          <button type="button" onClick={() => setWidth(collapsed ? "wide" : "narrow")} className={ITEM} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} title={collapsed ? "Expand sidebar" : undefined}>
            {collapsed ? <PanelLeftOpen className="h-4 w-4 shrink-0" aria-hidden="true" /> : <PanelLeftClose className="h-4 w-4 shrink-0" aria-hidden="true" />}
            {!collapsed && "Collapse"}
          </button>
        </div>
      </aside>

      <div className={clsx("hidden shrink-0 transition-[width] duration-200 lg:block", collapsed ? "w-[var(--rc-sidebar-collapsed-width)]" : "w-[var(--rc-sidebar-width)]")} />
    </>
  );
}
