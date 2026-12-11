/** Serializable dashboard contract shared across the IPC boundary; types only. */
export interface PersonalDashboard {
  id: string;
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
  title: string;
  maintainingAgentId: string;
  conversationId: string | null;
  lettaConnectionId: string;
  maintenancePrompt: string;
  enabled: boolean;
  refreshIntervalMinutes: number;
  configurationToken: string | null;
}
