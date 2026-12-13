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
  const boardId = (id: string) => {
    if (
      typeof id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
    )
      throw Error('Invalid dashboard ID.');
    return id;
  };
  ipcMain.handle('personal-dashboards:capabilities', (_event, scope: string) =>
    scoped(scope, (api) => api.personalDashboard.capabilities()),
  );
  ipcMain.handle('personal-dashboards:list', (_event, scope: string, offset = 0) => {
    if (!Number.isInteger(offset) || offset < 0 || offset > 10000)
      throw Error('Invalid dashboard page.');
    return scoped(scope, (api) => api.personalDashboard.list(offset));
  });
  ipcMain.handle('personal-dashboards:read', (_event, scope: string, id: string) =>
    scoped(scope, (api) => api.personalDashboard.readBoard(boardId(id))),
  );
  ipcMain.handle(
    'personal-dashboards:create',
    (_event, scope: string, config: DashboardConfiguration) =>
      scoped(scope, (api) => api.personalDashboard.create(config)),
  );
  ipcMain.handle(
    'personal-dashboards:configure',
    (_event, scope: string, id: string, config: DashboardConfiguration) =>
      scoped(scope, (api) => api.personalDashboard.configureBoard(boardId(id), config)),
  );
  ipcMain.handle(
    'personal-dashboards:refresh',
    (_event, scope: string, id: string, token: string) =>
      scoped(scope, (api) => api.personalDashboard.refreshBoard(boardId(id), token)),
  );
  ipcMain.handle(
    'personal-dashboards:archive',
    (_event, scope: string, id: string, token: string) =>
      scoped(scope, (api) => api.personalDashboard.archive(boardId(id), token)),
  );
  ipcMain.handle(
    'personal-dashboards:interaction',
    (_event, scope: string, id: string, token: string, create: boolean) => {
      if (typeof create !== 'boolean') throw Error('Invalid interaction operation.');
      return scoped(scope, (api) => api.personalDashboard.interaction(boardId(id), token, create));
    },
  );
  ipcMain.handle(
    'personal-dashboards:interaction-reset',
    (_event, scope: string, id: string, token: string, conversationId: string) =>
      scoped(scope, (api) =>
        api.personalDashboard.resetInteraction(boardId(id), token, conversationId),
      ),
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
