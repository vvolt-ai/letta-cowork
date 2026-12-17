import type { AuthMode, SetupPage } from './types';

export const SETUP_PAGE_PATHS: Record<SetupPage, string> = {
  overview: '/overview',
  features: '/features',
  onboarding: '/getting-started',
  downloads: '/downloads',
  profile: '/profile',
  channels: '/workspace/channels',
  schedules: '/workspace/schedules',
  sharing: '/access-sharing',
  secrets: '/tools/secrets',
  mcp: '/tools/mcp',
  'api-tokens': '/tools/api-tokens',
};

export const AUTH_PATHS: Record<AuthMode, string> = {
  login: '/login',
  signup: '/signup',
};

export const NEO4J_HOME_PATH = '/tools/neo4j';

export const ADMIN_ROUTES = ['', 'updates', 'operations', 'organization-settings', 'schedules', 'all-schedules', 'users', 'organization-members', 'organizations', 'organization-create', 'memberships', 'invitations', 'organization-setup', 'agent-communication', 'master-clio', 'whatsapp-business-credentials', 'letta-connections', 'specialist-agents', 'specialist-conversations', 'whatsapp-bridges', 'whatsapp-business-senders', 'channels', 'channel-shares', 'skills', 'neo4j'] as const;

const SETUP_PAGE_BY_PATH = new Map(Object.entries(SETUP_PAGE_PATHS).map(([page, path]) => [path, page as SetupPage]));

const LEGACY_REDIRECTS: Record<string, string> = {
  '/neo4j': NEO4J_HOME_PATH,
  '/workspace/sharing': SETUP_PAGE_PATHS.sharing,
  '/admin/privacy': '/admin/organizations',
};

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

export function setupPageForPath(pathname: string): SetupPage | null {
  return SETUP_PAGE_BY_PATH.get(normalizePathname(pathname)) || null;
}

export function authModeForPath(pathname: string): AuthMode | null {
  const normalized = normalizePathname(pathname);
  if (normalized === AUTH_PATHS.signup) return 'signup';
  if (normalized === AUTH_PATHS.login) return 'login';
  return null;
}

export function setupPath(page: SetupPage): string {
  return SETUP_PAGE_PATHS[page];
}

export function invitationTokenForPath(pathname: string): string | null {
  const match = normalizePathname(pathname).match(/^\/invite\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function invitationPath(token: string): string {
  return `/invite/${encodeURIComponent(token)}`;
}

export function neo4jViewerPath(instanceId: string): string {
  return `${NEO4J_HOME_PATH}/viewer/${encodeURIComponent(instanceId)}`;
}

export function neo4jViewerInstanceForPath(pathname: string): string | null {
  const match = normalizePathname(pathname).match(/^\/tools\/neo4j\/viewer\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function adminRouteForPath(pathname: string): string | null {
  const normalized = normalizePathname(pathname);
  if (normalized === '/admin') return '';
  const match = normalized.match(/^\/admin\/([^/]+)$/);
  if (!match) return null;
  return (ADMIN_ROUTES as readonly string[]).includes(match[1]) ? match[1] : null;
}

export function legacyRedirectForPath(pathname: string): string | null {
  return LEGACY_REDIRECTS[normalizePathname(pathname)] || null;
}

export function isKnownAuthenticatedPath(pathname: string): boolean {
  const normalized = normalizePathname(pathname);
  return normalized === '/' || setupPageForPath(normalized) !== null || adminRouteForPath(normalized) !== null || invitationTokenForPath(normalized) !== null || normalized === NEO4J_HOME_PATH || neo4jViewerInstanceForPath(normalized) !== null || legacyRedirectForPath(normalized) !== null;
}
