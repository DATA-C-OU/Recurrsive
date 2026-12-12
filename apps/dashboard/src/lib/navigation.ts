/**
 * @module Navigation
 *
 * One definition of the dashboard's pages, shared by the sidebar and the
 * command palette. `minRole` mirrors the server's `x-required-role` for the
 * page's data, so people are not sent to pages that would only answer 403.
 */

import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Bell,
  BookCheck,
  Calendar,
  Clock,
  FileText,
  FolderGit2,
  HeartPulse,
  History,
  KeyRound,
  LayoutDashboard,
  Lightbulb,
  Network,
  Settings,
  ShieldAlert,
  Users,
  Webhook,
} from 'lucide-react';
import type { Role } from './auth-context';

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly minRole?: Role;
  readonly keywords?: readonly string[];
  /** Other pages that belong to this item (it shows as current on them). */
  readonly also?: readonly string[];
}

export interface NavSection {
  readonly key: string;
  readonly label: string;
  readonly items: readonly NavItem[];
}

/**
 * The workspace: everything on this server that is not one project's data
 * (projects themselves, schedules, rules, integrations, people).
 */
export const WORKSPACE_NAV: readonly NavSection[] = [
  {
    key: 'workspace',
    label: 'Workspace',
    items: [
      { href: '/', label: 'Projects', icon: FolderGit2, keywords: ['repository', 'analyze', 'home', 'batch'], also: ['/batch'] },
      { href: '/scheduling', label: 'Schedules', icon: Calendar, keywords: ['cron', 'reports'] },
      { href: '/rules', label: 'Rules', icon: BookCheck, keywords: ['catalogue', 'precision'] },
      { href: '/settings', label: 'Settings', icon: Settings, keywords: ['analysis', 'api keys', 'repository access', 'push', 'deployment'] },
    ],
  },
  {
    key: 'integrations',
    label: 'Integrations',
    items: [
      { href: '/webhooks', label: 'Webhooks', icon: Webhook, minRole: 'admin', keywords: ['events'] },
      { href: '/notifications', label: 'Notifications', icon: Bell, keywords: ['slack'] },
    ],
  },
  {
    key: 'people',
    label: 'People',
    items: [
      { href: '/users', label: 'Users', icon: Users, minRole: 'admin', keywords: ['invites', 'accounts', 'roles'] },
      { href: '/sso', label: 'SSO', icon: KeyRound, minRole: 'admin', keywords: ['saml'] },
      { href: '/audit', label: 'Audit trail', icon: History, minRole: 'admin', keywords: ['log'] },
    ],
  },
];

/** One project's pages, relative to `/projects/<slug>`. */
export const PROJECT_NAV: readonly NavItem[] = [
  { href: '', label: 'Overview', icon: LayoutDashboard, keywords: ['summary', 'health score'] },
  { href: '/opportunities', label: 'Opportunities', icon: Lightbulb, keywords: ['recommendations', 'decisions'] },
  { href: '/findings', label: 'Findings', icon: ShieldAlert, keywords: ['issues', 'suppressed'] },
  { href: '/health', label: 'Health', icon: HeartPulse, keywords: ['score', 'dimensions', 'analytics', 'runs'] },
  { href: '/history', label: 'History', icon: Clock, keywords: ['timeline', 'comparisons', 'snapshots', 'outcomes'] },
  { href: '/system-map', label: 'System map', icon: Network, keywords: ['graph', 'entities', 'search'] },
  { href: '/production', label: 'Production', icon: Activity, keywords: ['metrics', 'prometheus', 'alerts', 'ai spend'] },
  { href: '/reports', label: 'Reports', icon: FileText, keywords: ['export', 'sarif', 'download'] },
  { href: '/settings', label: 'Project settings', icon: Settings, keywords: ['repository', 'branch', 'delete'] },
];

/** The project's pages as one section, with their addresses. */
export function projectNavFor(ref: string, name?: string): NavSection[] {
  const base = `/projects/${encodeURIComponent(ref)}`;
  return [{ key: 'project', label: name ?? 'Project', items: PROJECT_NAV.map((i) => ({ ...i, href: `${base}${i.href}` })) }];
}

const RANK: Record<Role, number> = { viewer: 0, analyst: 1, admin: 2 };

/** Whether `role` meets `minRole`. */
export function hasRole(role: Role | undefined, minRole: Role | undefined): boolean {
  if (!minRole) return true;
  if (!role) return false;
  return RANK[role] >= RANK[minRole];
}

/** Sections with only the items `role` may open. */
/** The workspace's pages a role can open. */
export function navFor(role: Role | undefined): NavSection[] {
  return WORKSPACE_NAV.map((s) => ({ ...s, items: s.items.filter((i) => hasRole(role, i.minRole)) })).filter(
    (s) => s.items.length > 0,
  );
}

/** The role a workspace page asks for, by its address; undefined when every signed-in role may open it. */
export function requiredRole(pathname: string): Role | undefined {
  for (const section of WORKSPACE_NAV) {
    for (const item of section.items) {
      if (item.minRole && item.href !== '/' && isActive(item.href, pathname, item.also)) return item.minRole;
    }
  }
  return undefined;
}

/** True when `href` is the active page for `pathname`. */
/** Whether a nav item is the current page. A project's Overview (`/projects/<slug>`) matches itself only. */
export function isActive(href: string, pathname: string, also: readonly string[] = []): boolean {
  if (also.some((a) => pathname === a || pathname.startsWith(`${a}/`))) return true;
  if (href === '/' || /^\/projects\/[^/]+$/.test(href)) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
