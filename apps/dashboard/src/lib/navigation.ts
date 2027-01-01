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
  BookCheck,
  Bot,
  Calendar,
  Clock,
  FileText,
  FolderGit2,
  GitPullRequest,
  HeartPulse,
  History,
  KeyRound,
  LayoutDashboard,
  MessageCircleQuestionMark,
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
  /** A project's page that has something of its own before the first analysis (how to start, the metrics source, the settings); every other shows what an analysis found. */
  readonly beforeAnalysis?: true;
  /** There only where questions are answered. */
  readonly asks?: true;
  /** There only where several people share the server: who they are, how they get in, what each did. */
  readonly shared?: true;
}

export interface NavSection {
  readonly key: string;
  readonly label: string;
  readonly items: readonly NavItem[];
}

/**
 * The workspace: everything on this server that is not one project's data.
 * What people come for first (the projects, asking about them, the rules they
 * are held to, what runs by itself), then what it is connected to, then who
 * may do what and how it is set up; the settings last, as in a project. An
 * entry is called what its page is called (`navigation.test.ts`).
 */
export const WORKSPACE_NAV: readonly NavSection[] = [
  {
    key: 'workspace',
    label: 'Workspace',
    items: [
      { href: '/', label: 'Projects', icon: FolderGit2, keywords: ['repository', 'analyze', 'home', 'add'] },
      { href: '/ask', label: 'Ask', icon: MessageCircleQuestionMark, asks: true, keywords: ['assistant', 'question', 'conversations', 'chat', 'ai'] },
      { href: '/rules', label: 'Rules', icon: BookCheck, keywords: ['catalog', 'precision'] },
      { href: '/scheduling', label: 'Schedules', icon: Calendar, keywords: ['cron', 'reports'] },
    ],
  },
  {
    key: 'integrations',
    label: 'Integrations',
    items: [
      { href: '/agents', label: 'Agents', icon: Bot, keywords: ['mcp', 'connect', 'claude code', 'cursor', 'codex', 'vs code', 'coding agent', 'integration'] },
      { href: '/connections', label: 'Issues and pull requests', icon: GitPullRequest, minRole: 'admin', keywords: ['github', 'gitlab', 'jira', 'linear', 'merge requests', 'issue tracking', 'tracker', 'token', 'connections'] },
      { href: '/webhooks', label: 'Webhooks', icon: Webhook, minRole: 'admin', keywords: ['notifications', 'slack', 'teams', 'google chat', 'discord', 'events'] },
    ],
  },
  {
    key: 'administration',
    label: 'Administration',
    items: [
      { href: '/people', label: 'People', icon: Users, minRole: 'admin', shared: true, keywords: ['users', 'invite', 'invitations', 'accounts', 'roles', 'sessions', 'api keys', 'password'] },
      { href: '/sso', label: 'Single sign-on', icon: KeyRound, minRole: 'admin', shared: true, keywords: ['sso', 'saml'] },
      { href: '/audit', label: 'Audit trail', icon: History, minRole: 'admin', shared: true, keywords: ['log'] },
      { href: '/settings', label: 'Settings', icon: Settings, keywords: ['analysis', 'repository access', 'push', 'deployment', 'backups'] },
    ],
  },
];

/** One project's pages, relative to `/projects/<slug>`. */
export const PROJECT_NAV: readonly NavItem[] = [
  { href: '', label: 'Overview', icon: LayoutDashboard, keywords: ['summary', 'health score'], beforeAnalysis: true },
  { href: '/opportunities', label: 'Opportunities', icon: Lightbulb, keywords: ['recommendations', 'decisions'] },
  { href: '/findings', label: 'Findings', icon: ShieldAlert, keywords: ['issues', 'suppressed'] },
  { href: '/health', label: 'Health', icon: HeartPulse, keywords: ['score', 'index', 'dimensions'] },
  { href: '/history', label: 'History', icon: Clock, keywords: ['timeline', 'analyses', 'compare', 'runs', 'fixes verified', 'trend'] },
  { href: '/system-map', label: 'System map', icon: Network, keywords: ['graph', 'parts', 'files', 'functions', 'routes', 'packages', 'entities'] },
  { href: '/production', label: 'Production', icon: Activity, keywords: ['metrics', 'prometheus', 'alerts', 'ai spend'], beforeAnalysis: true },
  { href: '/reports', label: 'Reports', icon: FileText, keywords: ['export', 'sarif', 'download'] },
  { href: '/settings', label: 'Project settings', icon: Settings, keywords: ['repository', 'branch', 'delete'], beforeAnalysis: true },
];

/**
 * A project's pages in the order of the job: what to do (the overview, the
 * opportunities to decide on, the findings behind them), what helps to
 * understand it (health, history, the system map, production), and what is
 * done with it as a whole (its reports, its settings).
 */
const PROJECT_GROUPS: ReadonlyArray<{ key: string; label: string | null; hrefs: readonly string[] }> = [
  { key: 'project', label: null, hrefs: ['', '/opportunities', '/findings'] },
  { key: 'project-understand', label: 'Understand', hrefs: ['/health', '/history', '/system-map', '/production'] },
  { key: 'project-manage', label: 'Manage', hrefs: ['/reports', '/settings'] },
];

/** The project's pages in their groups, with their addresses; the first group is named for the project. */
export function projectNavFor(ref: string, name?: string): NavSection[] {
  const base = `/projects/${encodeURIComponent(ref)}`;
  return PROJECT_GROUPS.map((g) => ({
    key: g.key,
    label: g.label ?? name ?? 'Project',
    items: g.hrefs.map((href) => PROJECT_NAV.find((i) => i.href === href)!).map((i) => ({ ...i, href: `${base}${i.href}` })),
  }));
}

const RANK: Record<Role, number> = { viewer: 0, analyst: 1, admin: 2 };

/** The roles, the most rights first. */
export const ROLES: readonly Role[] = ['admin', 'analyst', 'viewer'];

/**
 * What each role may do, as the server's access policy decides it
 * (`resolveAccess` in the server's middleware/access.ts): said wherever a role is chosen.
 */
export const ROLE_MEANING: Readonly<Record<Role, string>> = {
  admin: 'Everything an analyst does, and people, invitations, single sign-on, every API key, webhooks, rules, analysis settings, backups and the audit trail.',
  analyst: 'Adds projects, runs analyses, records decisions on opportunities and sets schedules; reads everything.',
  viewer: 'Reads every project, its analyses and decisions; changes nothing but their own account.',
};

/** A role named in a sentence ("an admin", "a viewer"). */
export function aRole(role: Role): string {
  return `${role === 'admin' || role === 'analyst' ? 'an' : 'a'} ${role}`;
}

/** The role a form's value names, if it names one. */
export function roleOf(value: string): Role | undefined {
  return ROLES.find((r) => r === value);
}

/** Whether `role` meets `minRole`. */
export function hasRole(role: Role | undefined, minRole: Role | undefined): boolean {
  if (!minRole) return true;
  if (!role) return false;
  return RANK[role] >= RANK[minRole];
}

/** The workspace's pages a role can open: asking is one of them where questions are answered, and who else is there where the server is not one person's own. */
export function navFor(role: Role | undefined, { answers = false, personal = false }: { answers?: boolean; personal?: boolean } = {}): NavSection[] {
  return WORKSPACE_NAV.map((s) => ({ ...s, items: s.items.filter((i) => hasRole(role, i.minRole) && (answers || !i.asks) && !(personal && i.shared)) })).filter(
    (s) => s.items.length > 0,
  );
}

/** The role a workspace page asks for, by its address; undefined when every signed-in role may open it. */
export function requiredRole(pathname: string): Role | undefined {
  for (const section of WORKSPACE_NAV) {
    for (const item of section.items) {
      if (item.minRole && item.href !== '/' && isActive(item.href, pathname)) return item.minRole;
    }
  }
  return undefined;
}

/**
 * Whether a page of a project shows what an analysis found, by its address: before the project's first analysis
 * such a page has nothing of its own, and says so once. False off a project's pages and on those that stand
 * without one.
 */
export function showsAnAnalysis(pathname: string): boolean {
  const item = projectPageAt(pathname);
  return item !== undefined && !item.beforeAnalysis;
}

/** The page of a project an address is of (its Opportunities, for one opportunity's own page); undefined off a project's pages. */
export function projectPageAt(pathname: string): NavItem | undefined {
  const sub = /^\/projects\/[^/]+(\/[^/]+)?/.exec(pathname);
  return sub ? PROJECT_NAV.find((i) => i.href === (sub[1] ?? '')) : undefined;
}

/** Whether a nav item is the current page. A project's Overview (`/projects/<slug>`) matches itself only. */
export function isActive(href: string, pathname: string): boolean {
  if (href === '/' || /^\/projects\/[^/]+$/.test(href)) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}
