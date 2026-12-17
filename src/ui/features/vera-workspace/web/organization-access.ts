import type { AuthUser } from './types';
type AdminRoute = typeof import('./routes')['ADMIN_ROUTES'][number];

// Every administrative route must declare a level. New routes fail typecheck
// until their policy is classified. The legacy organization_admin account label
// does not grant tenant authority; super_admin has its explicit global override.
export const ADMIN_ROUTE_ACCESS: Record<AdminRoute, 'organization' | 'global'> = {
  updates: 'global',
  '': 'global', operations: 'global', 'organization-settings': 'organization', schedules: 'organization', 'all-schedules': 'global',
  users: 'organization', 'organization-members': 'organization', organizations: 'global', 'organization-create': 'global',
  memberships: 'global', invitations: 'organization', 'organization-setup': 'global', 'agent-communication': 'organization',
  'master-clio': 'global', 'whatsapp-business-credentials': 'organization', 'letta-connections': 'organization',
  'specialist-agents': 'organization', 'specialist-conversations': 'global', 'whatsapp-bridges': 'global',
  'whatsapp-business-senders': 'global', channels: 'global', 'channel-shares': 'global', skills: 'global', neo4j: 'global',
};

export function organizationAccess(user: AuthUser | null | undefined) {
  const organizationId = user?.organizationId || user?.currentOrganization?.organizationId;
  const matchingCurrent = organizationId && user?.currentOrganization?.organizationId === organizationId;
  const role = (matchingCurrent ? user?.currentOrganization?.role : undefined) || user?.memberships?.find(m => m.organizationId === organizationId)?.role;
  const isSuperAdmin = user?.role === 'super_admin';
  return {
    organizationId, role, isSuperAdmin,
    canManageOrganization: Boolean(organizationId) && (isSuperAdmin || role === 'owner' || role === 'admin')
  };
}

export function canAccessAdminRoute(user: AuthUser | null | undefined, route: string) {
  if (!user || !Object.prototype.hasOwnProperty.call(ADMIN_ROUTE_ACCESS, route)) return false;
  const access = organizationAccess(user);
  return ADMIN_ROUTE_ACCESS[route as AdminRoute] === 'global' ? access.isSuperAdmin : access.canManageOrganization;
}
