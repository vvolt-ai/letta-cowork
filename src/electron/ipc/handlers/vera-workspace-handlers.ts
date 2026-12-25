import { randomUUID } from 'node:crypto';
import { ipcMain, shell } from 'electron';
import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { isWorkspaceScheduleMutation, workspaceRoute } from '../../api/workspace-parity-routes.js';
import { getMainWindow } from '../../main/window.js';
import { schedulerService } from '../../services/scheduler/index.js';
import { validateEventFrame } from '../../utils/index.js';

type Api = ReturnType<typeof getVeraCoworkApiClient>;
const clientIds = new WeakMap<Api, string>();
function workspaceSession(api: Api): string {
  if (!clientIds.has(api)) clientIds.set(api, randomUUID());
  return `${clientIds.get(api)}:${api.authContextRevision}`;
}

export function registerVeraWorkspaceHandlers() {
  if (REMOTE_APP_ONLY) return;
  const register = (suffix: string, handler: (...args: unknown[]) => unknown) =>
    ipcMain.handle(`vera-workspace:${suffix}`, (event, ...args) => {
      if (event.sender !== getMainWindow()?.webContents || !event.senderFrame || event.senderFrame.parent) throw Error('Invalid workspace frame');
      validateEventFrame(event.senderFrame);
      return handler(...args);
    });

  register('scope', (userId, organizationId) => {
    const api = getVeraCoworkApiClient();
    const user = api.currentUser;
    if (!api.isAuthenticated() || !user || user.id !== userId || (user.currentOrganization?.organizationId ?? user.organizationId) !== organizationId) throw Error('Workspace session changed');
    return workspaceSession(api);
  });

  register('request', async (session, method, path, json) => {
    const api = getVeraCoworkApiClient();
    const current = () => api === getVeraCoworkApiClient() && api.isAuthenticated() && workspaceSession(api) === session;
    if (!current()) return { ok: false, status: 401, message: 'Workspace session changed. Reopen this page.' };
    const route = workspaceRoute(method, path);
    if (!route || (json !== undefined && (typeof json !== 'string' || json.length > 1024 * 1024 || route.method === 'GET'))) return { ok: false, status: 400, message: 'Invalid workspace request.' };
    try {
      const body = json === undefined ? undefined : JSON.parse(json);
      if (route.method === 'POST' && /^\/schedules\/[^/]+\/run-now$/i.test(route.pathname)) {
        const id = route.pathname.split('/')[2];
        const task = await api.scheduler.getTask(id);
        if (!current()) return { ok: false, status: 401, message: 'Workspace session changed. Reopen this page.' };
        if (task.scheduleType !== 'inbound_webhook' && task.executionTarget === 'cowork') {
          const result = await schedulerService.runLocalTaskNow(task, current);
          if (!current()) return { ok: false, status: 401, message: 'Workspace session changed. Reopen this page.' };
          return { ok: true, value: result };
        }
      }
      const value = await api.request(route.path, { method: route.method, body, rejectRedirects: true, retryAuthentication: route.method === 'GET' });
      if (!current()) return { ok: false, status: 401, message: 'Workspace session changed. Reopen this page.' };
      if (isWorkspaceScheduleMutation(route.method, route.pathname)) void schedulerService.refresh().catch(() => undefined);
      return { ok: true, value };
    } catch (error) {
      if (!current()) return { ok: false, status: 401, message: 'Workspace session changed. Reopen this page.' };
      const status = (error as { httpStatus?: number }).httpStatus ?? 502;
      // Do not expose arbitrary server response bodies (they can contain credentials or headers).
      const message = status === 401 ? 'Sign in to Vera again.' : status === 403 ? 'Your workspace permissions do not allow this action.' : status === 404 ? 'This resource is not available in the current workspace.' : route.method === 'GET' ? `Could not load this information (${status}).` : `Vera did not confirm this change (${status}). Refresh before trying again.`;
      return { ok: false, status, message };
    }
  });

  register('connect-zoho', async (session, channelId, mailboxEmail) => {
    const api = getVeraCoworkApiClient();
    if (!api.isAuthenticated() || workspaceSession(api) !== session) throw Error('Workspace session changed');
    if (typeof channelId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(channelId) ||
        typeof mailboxEmail !== 'string' || mailboxEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailboxEmail)) {
      throw Error('Select a channel and enter its primary Zoho mailbox address.');
    }
    const result = await api.request<{ channelId?: string; auth_url?: string; authUrl?: string }>('/channels/email/oauth/connect', {
      method: 'POST', body: { channelId, mailboxEmail }, rejectRedirects: true, retryAuthentication: false,
    }).catch((error: { httpStatus?: number }) => {
      const status = error?.httpStatus;
      if (status === 401) throw Error('Sign in to Vera again.');
      if (status === 403) throw Error('You do not have permission to connect this channel.');
      throw Error(`Vera could not start Zoho connection${Number.isInteger(status) ? ` (HTTP ${status})` : ''}. Refresh channel status before trying again.`);
    });
    if (api !== getVeraCoworkApiClient() || !api.isAuthenticated() || workspaceSession(api) !== session) throw Error('Workspace session changed');
    if (result?.channelId !== channelId) throw Error('Vera did not confirm the selected Zoho channel.');
    try {
      const url = new URL(result.auth_url || result.authUrl || '');
      if (url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/oauth/v2/auth' || !/^accounts\.zoho\.(?:com|eu|in|com\.au|jp|ca|sa|com\.cn)$/.test(url.hostname)) throw Error('Invalid OAuth URL');
      await shell.openExternal(url.href);
    } catch { throw Error('Could not open the supported Zoho OAuth page.'); }
  });
}
