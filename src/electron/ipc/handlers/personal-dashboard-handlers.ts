import { ipcMain } from 'electron';

import { getVeraCoworkApiClient } from '../../api/index.js';

import type { DashboardConfiguration } from '../../../shared/personal-dashboard.js';

export function registerPersonalDashboardHandlers() {
  async function scoped<T>(
    expectedScope: string,
    work: (api: ReturnType<typeof getVeraCoworkApiClient>) => Promise<T>,
  ) {
    const api = getVeraCoworkApiClient();
    if (!api.isAuthenticated()) throw new Error('Sign in to view your dashboard.');
    const user = api.currentUser;
    const currentScope = `${user?.id ?? ''}:${user?.currentOrganization?.organizationId ?? user?.organizationId ?? ''}`;
    if (!expectedScope || expectedScope !== currentScope)
      throw new Error('Dashboard account changed. Reload the current workspace.');
    const epoch = api.authContextRevision;
    const result = await work(api);
    if (!api.isAuthenticated() || api.authContextRevision !== epoch)
      throw new Error('Dashboard account changed. Reload the current workspace.');
    return result;
  }
  ipcMain.handle('personal-dashboard:read', (_event, scope: string) =>
    scoped(scope, (api) => api.personalDashboard.read()),
  );
  ipcMain.handle(
    'personal-dashboard:configure',
    (_event, scope: string, config: DashboardConfiguration) =>
      scoped(scope, (api) => api.personalDashboard.configure(config)),
  );
  ipcMain.handle('personal-dashboard:refresh', (_event, scope: string) =>
    scoped(scope, (api) => api.personalDashboard.refresh()),
  );
}
