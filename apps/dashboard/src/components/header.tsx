"use client";

import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Keyboard, MessageCircleQuestionMark, MessageSquareWarning, Search, LogOut, UserRound, ChevronRight } from "lucide-react";
import { useLiveStatus } from "@/lib/live";
import { LiveIndicator } from "./LiveIndicator";
import { useAskPanel } from "@/components/ask/panel";
import { useAuth } from "@/lib/auth-context";
import { useHeldKey, useOpen } from "@/components/with-actions";
import { HowCurrent } from "@/components/how-current";
import { Kbd } from "@/components/kbd";
import { ThemeMenu } from "./theme-choice";
import { useTellUs } from "@/components/tell-us";
import { usePersonal } from "@/lib/personal";
import { useProjects } from "@/lib/projects-context";
import { TabTitle } from "./tab-title";
import clsx from "clsx";

interface HeaderProps {
  title: string;
  /** What its tab is called, when that is not its title. */
  tab?: string;
  subtitle?: string;
  /** Page-level actions rendered under the title row. */
  actions?: ReactNode;
}

/**
 * Where a project page sends you in another project: the same section, not
 * the same record (an opportunity of one project does not exist in another).
 */
export function switchProjectPath(pathname: string, fromRef: string, toSlug: string): string {
  const rest = pathname.slice(`/projects/${encodeURIComponent(fromRef)}`.length);
  const section = /^\/[^/]+/.exec(rest)?.[0] ?? "";
  return `/projects/${encodeURIComponent(toSlug)}${section}`;
}

/** Workspace › Project ▾: the scope of the page, and a switch to the same page of another project. */
function ProjectBreadcrumb() {
  const router = useRouter();
  const pathname = usePathname();
  const { projects, current, currentRef } = useProjects();
  if (!currentRef || !current) return null;
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
      {/* On a phone the project's name has the room (at 320 it was cut to its first letter): "All projects" is in the menu */}
      <Link href="/" className="shrink-0 hover:text-ink hover:underline max-sm:hidden">
        Projects
      </Link>
      <ChevronRight className="h-3 w-3 shrink-0 max-sm:hidden" aria-hidden="true" />
      <label className="min-w-0">
        <span className="sr-only">Project (switch to another project)</span>
        <select
          value={current.slug}
          onChange={(e) => router.push(switchProjectPath(pathname, currentRef, e.target.value))}
          // Never wider than the room the header leaves it: on a phone it shortens instead of running under the buttons
          className="h-9 max-w-[min(18rem,100%)] truncate rounded-lg border border-transparent bg-transparent pl-1.5 pr-6 text-sm font-medium text-ink hover:border-edge max-lg:h-11"
        >
          {(projects ?? [current]).map((p) => (
            <option key={p.id} value={p.slug}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
    </nav>
  );
}

/** A row of the account's menu. */
const MENU_ITEM = "flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-muted hover:bg-fill hover:text-ink focus:bg-fill focus:text-ink focus:outline-none";

export default function Header({ title, tab, subtitle, actions }: HeaderProps) {
  const router = useRouter();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const status = useLiveStatus();
  const { user, logout } = useAuth();
  const personal = usePersonal();
  const { current } = useProjects();
  const held = useHeldKey();
  const open = useOpen();
  const asking = useAskPanel();
  const tellUs = useTellUs();

  // Close the user menu when clicking outside it.
  useEffect(() => {
    if (!showUserMenu) return;
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setShowUserMenu(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showUserMenu]);

  const handleLogout = async () => {
    setShowUserMenu(false);
    const result = await logout();
    router.replace(
      result.revoked || !result.message
        ? "/login"
        : `/login?logout_error=${encodeURIComponent(result.message)}`,
    );
  };

  const handleMenuKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setShowUserMenu(false);
      menuButtonRef.current?.focus();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const items = menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]');
      if (!items?.length) return;
      const idx = Array.from(items).indexOf(document.activeElement as HTMLElement);
      const next =
        e.key === "ArrowDown" ? items[(idx + 1) % items.length] : items[(idx - 1 + items.length) % items.length];
      next?.focus();
    }
  }, []);

  // Move focus into the menu when it opens.
  useEffect(() => {
    if (showUserMenu) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [showUserMenu]);

  const name = user?.displayName || user?.username || "";
  const initials = name ? name.slice(0, 2).toUpperCase() : "?";

  return (
    <>
      {/* Every page names its tab: two tabs, or a page in the history, are told apart by what they are */}
      <TabTitle title={tab ?? title} project={current?.name} />
      <div className="@container/bar sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-canvas px-6 max-lg:pl-16 max-sm:pr-3">
        <div className="min-w-0 flex-1"><ProjectBreadcrumb /></div>
        <div className="flex shrink-0 items-center gap-2">
          {/* One way to find and to go: it looks like the field it opens. On a phone the glass alone */}
          <button
            type="button"
            onClick={() => open("palette")}
            aria-keyshortcuts="Control+K Meta+K /"
            className="flex h-9 items-center gap-2 rounded-lg border border-edge bg-input px-2.5 text-sm text-muted hover:border-field hover:text-ink max-md:h-11 max-md:w-11 max-md:justify-center max-md:border-transparent max-md:bg-transparent"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="w-44 text-left max-md:sr-only">Search or go to…</span>
            <span className="max-md:hidden"><Kbd>{held} K</Kbd></span>
          </button>

          {asking.offered && (
            <button
              type="button"
              onClick={asking.toggle}
              aria-pressed={asking.open}
              aria-keyshortcuts="q"
              title="Ask about this page (q)"
              className={clsx("flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-sm max-md:h-11 max-md:w-11 max-md:justify-center max-md:border-transparent max-md:bg-transparent", asking.open ? "border-brand/40 bg-brand/8 text-brand" : "border-edge bg-surface text-ink hover:bg-raised")}
            >
              <MessageCircleQuestionMark className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="max-md:sr-only">Ask</span>
            </button>
          )}

          <LiveIndicator status={status} />

            <div className="relative" ref={menuRef}>
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setShowUserMenu((v) => !v)}
                className="flex h-11 w-11 items-center justify-center rounded-full"
                aria-label={user ? `${name} ${user.role} account menu` : "Account menu"}
                aria-expanded={showUserMenu}
                aria-haspopup="menu"
              >
                {/* The initials are drawn, not written: a picture of the person, not words a screen reader's name must repeat */}
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-brand before:content-[attr(data-initials)]"
                  data-initials={initials}
                  aria-hidden="true"
                />
              </button>

              {showUserMenu && (
                <div
                  className="absolute right-0 top-full z-50 mt-1 w-60 overflow-hidden rounded-xl border border-edge bg-overlay py-1 shadow-lg"
                  role="menu"
                  aria-label="Account"
                  tabIndex={-1}
                  onKeyDown={handleMenuKeyDown}
                >
                  {user && (
                    <div className="mb-1 border-b border-line px-4 pb-2.5 pt-2" role="presentation">
                      <p className="text-sm font-medium text-ink">{name}</p>
                      <p className="text-xs text-muted">{personal ? 'On this computer' : user.role}</p>
                    </div>
                  )}
                  {!personal && (
                    <Link
                      href="/account"
                      onClick={() => setShowUserMenu(false)}
                      className={MENU_ITEM}
                      role="menuitem"
                    >
                      <UserRound className="h-4 w-4" aria-hidden="true" />
                      Your account
                    </Link>
                  )}
                  <ThemeMenu className={MENU_ITEM} />
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserMenu(false);
                      open("keys");
                    }}
                    className={MENU_ITEM}
                    role="menuitem"
                  >
                    <Keyboard className="h-4 w-4" aria-hidden="true" />
                    Keyboard shortcuts
                  </button>
                  <a href={tellUs} target="_blank" rel="noopener noreferrer" onClick={() => setShowUserMenu(false)} className={MENU_ITEM} role="menuitem">
                    <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />
                    Report a bug
                  </a>
                  {!personal && (
                    <button
                      type="button"
                      onClick={handleLogout}
                      className={MENU_ITEM}
                      role="menuitem"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      Sign out
                    </button>
                  )}
                </div>
              )}
            </div>
        </div>
      </div>

      <header className="px-6 pt-6 max-sm:px-4 max-sm:pt-5" aria-label="Page header">
        <div className="mx-auto flex w-full max-w-[var(--rc-content-max)] flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-muted wrap-anywhere">{subtitle}</p>}
          </div>
          {/* How current a project is stands in one place on all its pages: here, before what the page itself offers */}
          {(current || actions) && <div className="flex flex-wrap items-center gap-2"><HowCurrent />{actions}</div>}
        </div>
      </header>

    </>
  );
}
