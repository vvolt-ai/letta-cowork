export type AuthMode = 'login' | 'signup';
export type WorkspaceMode = 'new' | 'existing';
export type ChannelProvider = 'whatsapp' | 'whatsapp_business' | 'telegram' | 'discord' | 'slack' | 'wechat' | 'email' | 'gmail' | 'custom';
export type SetupProvider = 'telegram' | 'whatsapp' | 'whatsapp_business' | 'wechat' | 'email' | 'discord' | 'slack';
export type LettaAgent = { id: string; name?: string };
export type InstalledSkill = {
  name: string;
  description: string;
  managed: boolean;
  repository: string | null;
  sourcePath: string | null;
  requestedRef: string | null;
  commitSha: string | null;
  installedAt: string | null;
};
export type SkillCatalogEntry = {
  name: string;
  description: string;
  path: string;
  directory: string;
  installed: boolean;
  installedCommitSha: string | null;
  updateAvailable: boolean;
};
export type SkillCatalog = {
  repository: string;
  requestedRef: string;
  pathPrefix?: string;
  commitSha: string;
  skills: SkillCatalogEntry[];
};

export type LettaConnection = {
  id: string;
  organizationId: string;
  ownerUserId: string | null;
  scope: 'organization';
  name: string;
  lettaBaseUrl: string | null;
  isDefault: boolean;
  isActive: boolean;
  canManage: boolean;
  lastValidatedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type UnknownRecord = Record<string, any>;
export type AgentSecret = { id: string; name: string; keyVersion?: string; createdAt?: string; updatedAt?: string; sharedWithOrganization?: boolean; publicAgentUseEnabled?: boolean; canManage?: boolean };
export type SecretDraft = { id: string; secretId?: string; name: string; value: string; sharedWithOrganization?: boolean };
export type OrganizationUser = {
  id: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  phoneNumber?: string | null;
  isActive?: boolean;
  role?: string;
};

export type AuthUser = {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string | null;
  phoneNumber?: string | null;
  organizationId?: string;
  role?: string;
  currentOrganization?: { organizationId?: string; name?: string; role?: string } | null;
  memberships?: Array<{ organizationId?: string; name?: string; role?: string }>;
};

export type Tokens = {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  user?: AuthUser;
  currentOrganization?: AuthUser['currentOrganization'];
  memberships?: AuthUser['memberships'];
};
export type OrganizationInvitationRole = 'member' | 'admin';
export type OrganizationInvitation = {
  id: string;
  email: string;
  role: OrganizationInvitationRole;
  organizationId: string;
  invitedByUserId?: string;
  invitedByEmail?: string | null;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  invitationUrl?: string;
  expiresAt: string;
  acceptedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
  updatedAt?: string;
};
export type OrganizationInvitationDetails = {
  organization: { id: string; name: string };
  email: string;
  role: OrganizationInvitationRole;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  expiresAt: string;
};
export type Workspace = { id: string; name: string };
export type Channel = {
  id: string;
  organizationId?: string;
  createdByUserId?: string;
  provider: ChannelProvider;
  name: string;
  externalId?: string | null;
  config?: Record<string, unknown> | null;
  hasCredentials: boolean;
  isActive: boolean;
  access?: {
    owner: boolean;
    permission: 'owner' | 'read' | 'write' | 'admin';
    sharedByUserId?: string;
    sharedAt?: string;
  };
};
export type WhatsappBridge = {
  id: string;
  name: string;
  url: string;
  connectedPhoneNumber?: string;
  normalizedPhoneNumber?: string;
  isActive?: boolean;
};
export type WhatsappBusinessSender = {
  id: string;
  name: string;
  displayPhoneNumber: string;
  phoneNumberId: string;
  isActive: boolean;
  assignedChannelId?: string | null;
  assignedChannelName?: string | null;
  assignedOrganizationId?: string | null;
  createdAt?: string;
  updatedAt?: string;
};
export type ChannelShare = {
  id: string;
  channelId: string;
  sharedWithUserId: string;
  sharedWithUserEmail?: string;
  sharedByUserId: string;
  sharedByUserEmail?: string;
  permission: 'read' | 'write' | 'admin';
  isActive: boolean;
  revokedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
export type RuntimeStatus = {
  channelId: string;
  provider?: string;
  status?: string;
  connected?: boolean;
  qrDataUrl?: string | null;
  error?: string | null;
  selfJid?: string | null;
  botUsername?: string | null;
};
export type RemoteEnvironment = {
  id: string;
  userId: string;
  organizationId: string;
  name: string;
  machineId: string;
  status: 'online' | 'offline' | string;
  lastSeenAt: string;
  capabilities: string[];
  allowedDirectories: string[];
  cwd?: string;
  os?: string;
  version?: string;
  autoApprove: boolean;
};
export type EmailTokenMetadata = {
  channelId?: string;
  hasCredentials: boolean;
  keyVersion?: number | null;
  updatedAt?: string | null;
  email?: unknown;
  accountId?: unknown;
  folderId?: string | null;
};
export type ChannelDraft = { name: string; config: string; credentials: string };
export type ProfileShareScopes = {
  channels: boolean;
  email: boolean;
  mcp: boolean;
  remoteMachines: boolean;
  conversations: boolean;
  agents: boolean;
};

export type ProfileSharePermission = 'use' | 'admin';

export type ProfileShare = {
  id: string;
  organizationId?: string;
  ownerUserId: string;
  ownerUserEmail?: string;
  sharedWithUserId: string;
  sharedWithUserEmail?: string;
  sharedByUserId?: string;
  sharedByUserEmail?: string;
  permission: ProfileSharePermission;
  scopes: ProfileShareScopes;
  isActive: boolean;
  revokedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type SetupPage = 'overview' | 'features' | 'onboarding' | 'downloads' | 'profile' | 'sharing' | 'secrets' | 'channels' | 'schedules' | 'mcp' | 'api-tokens';

export type McpAccessToken = {
  id: string;
  name: string;
  expiresAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
};

export type CreatedMcpAccessToken = McpAccessToken & {
  accessToken: string;
  tokenType: 'Bearer';
};

export type McpTransport = 'http' | 'sse';
export type McpAuthMode = 'none' | 'static' | 'oauth';
export type McpOAuthStatus = {
  status: 'not_configured' | 'not_connected' | 'connected';
  connectedAt: string | null;
  refreshedAt: string | null;
  hasRefreshToken: boolean;
};
export type McpTool = {
  id?: string;
  name?: string;
  toolName?: string;
  description?: string | null;
  parameters?: Record<string, unknown>;
  inputSchema?: Record<string, unknown>;
  enabled?: boolean;
  lastRefreshedAt?: string;
};
export type McpServer = {
  id: string;
  organizationId?: string;
  ownerUserId?: string | null;
  name: string;
  description?: string | null;
  slug: string;
  transport: McpTransport;
  url: string;
  authMode: McpAuthMode;
  oauthScopes?: string[] | null;
  oauthStatus?: McpOAuthStatus;
  authHeaderName?: string | null;
  hasAuth?: boolean;
  canManage?: boolean;
  enabled: boolean;
  lastConnectedAt?: string | null;
  lastError?: string | null;
  createdAt?: string;
  updatedAt?: string;
  tools?: McpTool[];
};

export type ChannelProviderDefinition = {
  provider: SetupProvider;
  label: string;
  icon: string;
  help: string;
  steps: string[];
  configFields: Array<{ key: string; label: string; placeholder?: string }>;
  credentialFields: Array<{ key: string; label: string; placeholder?: string; secret?: boolean; required?: boolean }>;
};
