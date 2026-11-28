"use client";

import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { Search, LogOut, Settings } from "lucide-react";
import { useWebSocket } from "../hooks/useWebSocket";
import { LiveIndicator } from "./LiveIndicator";
import { useAuth } from "@/lib/auth-context";
import NotificationsPanel from "./notifications-panel";
import CommandPalette from "./command-palette";
import { useProjects } from "@/lib/projects-context";
import { timeAgo } from "@/lib/format";

interface HeaderProps {
  title: string;
  subtitle?: string;
  /** Page-level actions rendered under the title row. */
  actions?: ReactNode;
}

/** Pages that show one project's analysis (the header names it). */
const PROJECT_PAGES = ["/opportunities", "/findings", "/health", "/analytics", "/reports", "/timeline", "/snapshots", "/system-map", "/search", "/policies"];

function isProjectPage(pathname: string): boolean {
  return pathname === "/" || PROJECT_PAGES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Role pill colours (text meets 4.5:1 on the pill background). */
const ROLE_STYLES: Record<string, string> = {
  admin: "bg-purple-500/15 text-purple-200",
  analyst: "bg-blue-500/15 text-blue-200",
  viewer: "bg-slate-500/20 text-slate-200",
};

export default function Header({ title, subtitle, actions }: HeaderProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showCommandPalette, setShowCommandPalette] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { status, clientCount } = useWebSocket({ autoConnect: true });
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const { active, selected } = useProjects();
  const showProject = isProjectPage(pathname) && active;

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
    if (e.key === "Enter" && searchQuery.trim()) {
      router.push(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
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
      <header className="border-b border-border px-6 py-4 max-lg:pl-20" aria-label="Page header">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold text-text-primary max-sm:text-lg">{title}</h1>
            {subtitle && <p className="mt-0.5 text-sm text-text-secondary max-sm:hidden">{subtitle}</p>}
            {showProject && (
              <p className="mt-0.5 truncate text-xs text-text-secondary">
                <span className="text-text-primary">{active.name}</span>
                {selected ? "" : " (latest analysed)"}
                {active.lastAnalysis ? ` · analysed ${timeAgo(active.lastAnalysis)}` : " · not analysed yet"}
              </p>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 transition-colors focus-within:border-accent-blue/50 md:flex">
              <Search className="h-4 w-4 text-text-secondary" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search findings, opportunities…"
                aria-label="Search"
                className="w-48 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
              />
              <button
                type="button"
                onClick={() => setShowCommandPalette(true)}
                className="hidden items-center rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-text-secondary hover:bg-white/10 lg:inline-flex"
                aria-label="Go to page (Ctrl+K)"
              >
                ⌘K
              </button>
            </div>

            <LiveIndicator status={status} clientCount={clientCount} showClientCount size="sm" />

            <NotificationsPanel />

            <div className="relative" ref={menuRef}>
              <button
                ref={menuButtonRef}
                type="button"
                onClick={() => setShowUserMenu((v) => !v)}
                className="flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-white/5"
                aria-label={`Account menu for ${name || "current user"}`}
                aria-expanded={showUserMenu}
                aria-haspopup="menu"
              >
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-purple-700 text-xs font-bold text-white"
                  aria-hidden="true"
                >
                  {initials}
                </span>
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
                  className="absolute right-0 top-full z-50 mt-1 w-52 overflow-hidden rounded-xl border border-white/10 bg-surface shadow-2xl"
                  role="menu"
                  aria-label="Account"
                  tabIndex={-1}
                  onKeyDown={handleMenuKeyDown}
                >
                  {user && (
                    <div className="border-b border-white/10 px-4 py-3" role="presentation">
                      <p className="text-sm font-medium text-text-primary">{name}</p>
                      <p className="text-xs text-text-secondary">{user.role}</p>
                    </div>
                  )}
                  <Link
                    href="/settings"
                    onClick={() => setShowUserMenu(false)}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-text-secondary hover:bg-white/5 focus:bg-white/5"
                    role="menuitem"
                  >
                    <Settings className="h-4 w-4" aria-hidden="true" />
                    Account &amp; settings
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-red-300 hover:bg-white/5 focus:bg-white/5"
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
