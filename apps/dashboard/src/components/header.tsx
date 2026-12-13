"use client";

import { useState, useEffect, useRef, useCallback, useSyncExternalStore, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Search, LogOut, UserRound, ChevronRight } from "lucide-react";
import { useLiveStatus } from "@/lib/live";
import { LiveIndicator } from "./LiveIndicator";
import { useAuth } from "@/lib/auth-context";
import CommandPalette from "./command-palette";
import { useProjects } from "@/lib/projects-context";
import { timeAgo } from "@/lib/format";
import { repositoryContext } from "@/lib/repository-context";

interface HeaderProps {
  title: string;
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

  const repository = repositoryContext(current.repository, current.branch);
  return (
    <div className="mb-1 min-w-0">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs text-text-secondary">
        <Link href="/" className="shrink-0 hover:text-text-primary hover:underline">
          Projects
        </Link>
        <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
        <label className="min-w-0">
          <span className="sr-only">Project (switch to another project)</span>
          <select
            value={current.slug}
            onChange={(e) => router.push(switchProjectPath(pathname, currentRef, e.target.value))}
            aria-label="Current project"
            className="min-h-11 max-w-[min(16rem,100%)] truncate rounded-md border border-border bg-card py-0.5 pl-1.5 pr-6 text-xs font-medium text-text-primary focus:border-accent-purple/50 focus:outline-none"
          >
            {(projects ?? [current]).map((p) => (
              <option key={p.id} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </nav>
      <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-text-secondary">
        <span className="max-w-full truncate" title={repository.label}>
          {repository.label}
        </span>
        {repository.branchLabel && (
          <span className="shrink-0" aria-label={`Branch: ${repository.branchLabel}`}>
            <span aria-hidden="true">·</span> {repository.branchLabel}
          </span>
        )}
        {current.lastAnalysis && (
          <time className="shrink-0" dateTime={current.lastAnalysis}>
            <span aria-hidden="true">·</span> Analyzed {timeAgo(current.lastAnalysis)}
          </time>
        )}
        {!current.lastAnalysis && <span className="shrink-0">· Not analyzed yet</span>}
      </p>
    </div>
  );
}

/** What the browser's tab, its history and a screen reader call a page: the page, its project, the product. */
export function documentTitle(title: string, project?: string): string {
  return [title, project, "Recurrsive"].filter(Boolean).join(" · ");
}

const noSubscription = () => () => {};

/** The key that opens the "Go to" palette with K, as the person's own keyboard labels it (Ctrl until the browser says). */
function useShortcutKey(): string {
  return useSyncExternalStore(
    noSubscription,
    () => (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}

/** Role pill colors (text meets 4.5:1 on the pill background). */
const ROLE_STYLES: Record<string, string> = {
  admin: "border border-border bg-card text-text-secondary",
  analyst: "border border-border bg-card text-text-secondary",
  viewer: "border border-border bg-card text-text-secondary",
};

export default function Header({ title, subtitle, actions }: HeaderProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const status = useLiveStatus();
  const { user, logout } = useAuth();
  const { current } = useProjects();
  const inProject = Boolean(current);
  const shortcut = useShortcutKey();

  // Every page names its tab: two tabs, or a page in the history, are told apart by what they are
  useEffect(() => {
    document.title = documentTitle(title, current?.name);
  }, [title, current?.name]);

  // Close the user menu when clicking outside it.
  useEffect(() => {
    if (!showUserMenu) return;
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setShowUserMenu(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showUserMenu]);

  // ⌘K / Ctrl+K toggles the command palette.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowCommandPalette((prev) => !prev);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  const closePalette = useCallback(() => setShowCommandPalette(false), []);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && searchQuery.trim() && current) {
      router.push(`/projects/${encodeURIComponent(current.slug)}/system-map?tab=search&q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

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
      const items = menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]');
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
      <header className="relative border-b border-border px-6 py-4 max-lg:pl-20" aria-label="Page header">
        <div className="mx-auto flex w-full max-w-[var(--rc-content-max)] items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <ProjectBreadcrumb />
            <h1 className="text-xl font-bold text-text-primary max-sm:text-lg">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-text-secondary max-sm:line-clamp-2 max-sm:text-xs">{subtitle}</p>}
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 transition-colors focus-within:border-accent-purple/50 md:flex">
              {inProject && (<>
              <Search className="h-4 w-4 text-text-secondary" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search this project…"
                aria-label="Search this project's system map"
                className="w-48 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
              />
              </>)}
              <button
                type="button"
                onClick={() => setShowCommandPalette(true)}
                className="hidden items-center gap-1.5 rounded bg-card px-1.5 py-0.5 text-[11px] font-medium text-text-secondary hover:bg-card-hover lg:inline-flex"
                aria-keyshortcuts="Control+K Meta+K"
              >
                Go to
                <kbd className="font-sans text-text-muted">{shortcut} K</kbd>
              </button>
            </div>

            <LiveIndicator status={status} />

            <div className="relative" ref={menuRef}>
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setShowUserMenu((v) => !v)}
                className="flex min-h-11 items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-card-hover"
                // The name it is called by starts with what it shows: the person's name and role, then what it opens
                aria-label={user ? `${name} ${user.role} account menu` : "Account menu"}
                aria-expanded={showUserMenu}
                aria-haspopup="menu"
              >
                {/* The initials are drawn, not written: a picture of the person, not words a screen reader's name must repeat */}
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent-purple/30 bg-accent-purple/10 text-xs font-bold text-accent-purple before:content-[attr(data-initials)]"
                  data-initials={initials}
                  aria-hidden="true"
                />
                {user && (
                  <span className="hidden flex-col items-start lg:flex">
                    <span className="text-xs font-medium text-text-primary">{name}</span>
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${ROLE_STYLES[user.role] ?? ROLE_STYLES.viewer}`}>
                      {user.role}
                    </span>
                  </span>
                )}
              </button>

              {showUserMenu && (
                <div
                  className="absolute right-0 top-full z-50 mt-1 w-52 overflow-hidden rounded-xl border border-border bg-surface shadow-2xl"
                  role="menu"
                  aria-label="Account"
                  tabIndex={-1}
                  onKeyDown={handleMenuKeyDown}
                >
                  {user && (
                    <div className="border-b border-border px-4 py-3" role="presentation">
                      <p className="text-sm font-medium text-text-primary">{name}</p>
                      <p className="text-xs text-text-secondary">{user.role}</p>
                    </div>
                  )}
                  <Link
                    href="/account"
                    onClick={() => setShowUserMenu(false)}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-text-secondary hover:bg-card-hover focus:bg-card"
                    role="menuitem"
                  >
                    <UserRound className="h-4 w-4" aria-hidden="true" />
                    Your account
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-red-300 hover:bg-card-hover focus:bg-card"
                    role="menuitem"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        {actions && <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>}
      </header>

      <CommandPalette open={showCommandPalette} onClose={closePalette} />
    </>
  );
}
