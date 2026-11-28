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
  BarChart3,
  Bell,
  BookCheck,
  Calendar,
  Camera,
  Clock,
  FileText,
  FolderGit2,
  GitCompare,
  HeartPulse,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lightbulb,
  Network,
  Search,
  Settings,
  Shield,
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
}

export interface NavSection {
  readonly key: string;
  readonly label: string;
  readonly items: readonly NavItem[];
}

export const NAV_SECTIONS: readonly NavSection[] = [
  {
    key: 'intelligence',
    label: 'Intelligence',
    items: [
      { href: '/', label: 'Overview', icon: LayoutDashboard, keywords: ['home', 'dashboard'] },
      { href: '/health', label: 'Health', icon: HeartPulse, keywords: ['score', 'status'] },
      { href: '/timeline', label: 'Timeline', icon: Clock, keywords: ['history', 'trend'] },
      { href: '/comparisons', label: 'Comparisons', icon: GitCompare, keywords: ['diff', 'runs'] },
    ],
  },
  {
    key: 'analysis',
    label: 'Analysis',
    items: [
      { href: '/projects', label: 'Projects', icon: FolderGit2, keywords: ['repository', 'analyze'] },
      { href: '/production', label: 'Production', icon: Activity, keywords: ['metrics', 'prometheus', 'runtime', 'alerts', 'ai spend'] },
      { href: '/findings', label: 'Findings', icon: ShieldAlert, keywords: ['issues'] },
      { href: '/opportunities', label: 'Opportunities', icon: Lightbulb, keywords: ['recommendations'] },
      { href: '/rules', label: 'Rules', icon: BookCheck, keywords: ['catalogue', 'precision', 'outcomes'] },
      { href: '/system-map', label: 'System Map', icon: Network, keywords: ['graph', 'entities'] },
      { href: '/analytics', label: 'Analytics', icon: BarChart3, keywords: ['categories', 'runs'] },
    ],
  },
  {
    key: 'operations',
    label: 'Operations',
    items: [
      { href: '/batch', label: 'Batch', icon: Layers, keywords: ['multiple'] },
      { href: '/scheduling', label: 'Scheduling', icon: Calendar, keywords: ['cron', 'reports'] },
      { href: '/reports', label: 'Reports', icon: FileText, keywords: ['export', 'sarif', 'download'] },
      { href: '/search', label: 'Search', icon: Search, keywords: ['find'] },
      { href: '/snapshots', label: 'Snapshots', icon: Camera, keywords: ['evolution'] },
    ],
  },
  {
    key: 'administration',
    label: 'Administration',
    items: [
      { href: '/users', label: 'Users', icon: Users, minRole: 'admin', keywords: ['invites', 'accounts'] },
      { href: '/policies', label: 'Policies', icon: Shield, keywords: ['compliance'] },
      { href: '/audit', label: 'Audit Trail', icon: History, minRole: 'admin', keywords: ['log'] },
      { href: '/webhooks', label: 'Webhooks', icon: Webhook, keywords: ['integrations'] },
      { href: '/notifications', label: 'Notifications', icon: Bell, keywords: ['slack', 'channels'] },
      { href: '/sso', label: 'SSO', icon: KeyRound, minRole: 'admin', keywords: ['saml'] },
      { href: '/settings', label: 'Settings', icon: Settings, keywords: ['account', 'password', 'sessions', 'api keys'] },
    ],
  },
];

const RANK: Record<Role, number> = { viewer: 0, analyst: 1, admin: 2 };

/** Whether `role` meets `minRole`. */
export function hasRole(role: Role | undefined, minRole: Role | undefined): boolean {
  if (!minRole) return true;
  if (!role) return false;
  return RANK[role] >= RANK[minRole];
}

/** Sections with only the items `role` may open. */
export function navFor(role: Role | undefined): NavSection[] {
  return NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => hasRole(role, i.minRole)) })).filter(
    (s) => s.items.length > 0,
  );
}

/** True when `href` is the active page for `pathname`. */
export function isActive(href: string, pathname: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
