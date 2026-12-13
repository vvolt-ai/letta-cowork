import type {
  DashboardConfiguration,
  PersonalDashboard,
  DashboardCapabilities,
  DashboardSummary,
  DashboardInteractionContext,
} from '../../../shared/personal-dashboard.js';
import type { BaseHttpClient } from '../client/base-client.js';

export class PersonalDashboardEndpoints {
  constructor(private readonly client: BaseHttpClient) {}
  capabilities() {
    return this.client.request<DashboardCapabilities>('/personal-dashboards/capabilities', {
      suppressAuthExpired: true,
    });
  }
  list(offset = 0) {
    return this.client.request<{ dashboards: DashboardSummary[]; nextOffset: number | null }>(
      `/personal-dashboards?offset=${offset}&limit=50`,
      { suppressAuthExpired: true },
    );
  }
  readBoard(id: string) {
    return this.client.request<PersonalDashboard>(
      `/personal-dashboards/${encodeURIComponent(id)}`,
      { suppressAuthExpired: true },
    );
  }
  create(body: DashboardConfiguration) {
    return this.client.request<PersonalDashboard>('/personal-dashboards', {
      method: 'POST',
      body,
      suppressAuthExpired: true,
    });
  }
  configureBoard(id: string, body: DashboardConfiguration) {
    return this.client.request<PersonalDashboard>(
      `/personal-dashboards/${encodeURIComponent(id)}`,
      { method: 'PATCH', body, suppressAuthExpired: true },
    );
  }
  refreshBoard(id: string, configurationToken: string) {
    return this.client.request<PersonalDashboard>(
      `/personal-dashboards/${encodeURIComponent(id)}/refresh`,
      { method: 'POST', body: { configurationToken }, suppressAuthExpired: true },
    );
  }
  archive(id: string, configurationToken: string) {
    return this.client.request<{ archived: boolean; id: string }>(
      `/personal-dashboards/${encodeURIComponent(id)}/archive`,
      { method: 'POST', body: { configurationToken }, suppressAuthExpired: true },
    );
  }
  interaction(id: string, configurationToken: string, create: boolean) {
    return this.client.request<DashboardInteractionContext>(
      `/personal-dashboards/${encodeURIComponent(id)}/${create ? 'interaction-session' : 'interaction-context'}`,
      { method: 'POST', body: { configurationToken }, suppressAuthExpired: true },
    );
  }
  resetInteraction(id: string, configurationToken: string, expectedConversationId: string) {
    return this.client.request<{ cleared: boolean; dashboardId: string }>(
      `/personal-dashboards/${encodeURIComponent(id)}/interaction-reset`,
      {
        method: 'POST',
        body: { configurationToken, expectedConversationId },
        suppressAuthExpired: true,
      },
    );
  }
  read() {
    return this.client.request<PersonalDashboard | null>('/personal-dashboard', {
      suppressAuthExpired: true,
    });
  }
  configure(body: DashboardConfiguration) {
    return this.client.request<PersonalDashboard>('/personal-dashboard', {
      method: 'PATCH',
      body: { ...body },
      suppressAuthExpired: true,
    });
  }
  refresh() {
    return this.client.request<PersonalDashboard>('/personal-dashboard/refresh', {
      method: 'POST',
      suppressAuthExpired: true,
    });
  }
}
