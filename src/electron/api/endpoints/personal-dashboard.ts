import type {
  DashboardConfiguration,
  PersonalDashboard,
} from '../../../shared/personal-dashboard.js';
import type { BaseHttpClient } from '../client/base-client.js';

export class PersonalDashboardEndpoints {
  constructor(private readonly client: BaseHttpClient) {}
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
