/** Work-context preferences, never access roles or tool grants. */
export interface BusinessRole {
  id: string; key: string; name: string; description: string;
  rolePrompt: string; defaultTools: string[]; isActive: boolean;
}
export interface BusinessRoleProfile {
  userId: string; organizationId: string;
  businessRoleId: string | null; businessRole: BusinessRole | null;
  description: string | null; revision: number;
}
export interface SaveBusinessRoleProfile {
  businessRoleId: string | null; description: string | null;
  expectedUserId: string; expectedOrganizationId: string; expectedRevision: number;
}
