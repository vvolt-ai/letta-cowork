/** Serializable dashboard contract shared across the IPC boundary; types only. */
export type DashboardKind = 'custom' | 'contracts' | 'logistics' | 'invoices' | 'email';
export interface PersonalDashboard {
  configurationVersion?: string;
  backgroundProcessing?: false;
  id: string;
  kind?: DashboardKind;
  isDefault?: boolean;
  sortOrder?: number;
  archivedAt?: string | null;
  contentRevision?: number;
  interactionConversationId?: string | null;
  title: string;
  markdown: string;
  maintainingAgentId: string;
  conversationId: string | null;
  lettaConnectionId: string;
  maintenancePrompt: string;
  enabled: boolean;
  refreshIntervalMinutes: number;
  configurationToken: string;
  configurationUpdatedAt: string;
  createdAt: string;
  updatedAt: string | null;
  updatedByAgentId: string | null;
  refreshState: {
    status: 'idle' | 'queued' | 'running' | 'partial' | 'failed';
    runId: string | null;
    lastAttemptAt: string | null;
    lastSuccessAt: string | null;
    error: string | null;
  };
}

export interface DashboardConfiguration {
  kind?: DashboardKind;
  sortOrder?: number;
  title: string;
  maintainingAgentId: string;
  conversationId: string | null;
  lettaConnectionId: string;
  maintenancePrompt: string;
  enabled: boolean;
  refreshIntervalMinutes: number;
  configurationToken: string | null;
}

export interface DashboardSummary {
  id: string;
  title: string;
  kind: DashboardKind;
  isDefault: boolean;
  archivedAt: string | null;
  sortOrder: number;
  updatedAt: string | null;
  configurationToken: string;
  refreshState: PersonalDashboard['refreshState'];
}

export interface DashboardCapabilities {
  directMarkdownPublishing?: boolean;
  multiDashboard: boolean;
  interactiveChat: boolean;
  backgroundProcessing?: false;
  schemaVersion: number;
  structuredActions: false;
}

export interface DashboardInteractionContext {
  dashboardId: string;
  title: string;
  markdown: string;
  contentRevision: number;
  updatedAt: string | null;
  maintainingAgentId: string;
  lettaConnectionId: string;
  /** Concrete authorized connection: never resolve a mutable default at dispatch. */
  executionConnectionId: string;
  interactionConversationId: string | null;
  configurationToken: string;
}
