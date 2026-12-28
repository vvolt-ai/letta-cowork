import { app, type BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";
import { createHash } from 'node:crypto';
import { hostname, userInfo } from 'node:os';
import { join } from 'node:path';

import { RemoteRunnerClient } from "./remoteRunnerClient.js";
import { LettaRemoteController } from './lettaRemoteController.js';
import { launchBundledLettaListener } from './lettaRemoteProcess.js';
import { supportsLettaRemote, validLettaRemoteName } from './lettaRemotePlatform.js';
import { resolveNativeCli } from '../letta-runtime/native-host.js';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { getMainWindow } from '../../main/window.js';
import { isStartupSender } from '../../main/startup-state.js';
import {
  getRemoteAccessSettings,
  updateRemoteAccessSettings,
  resetRemoteAccessSettings,
  getLettaRemoteEnrollment,
  setLettaRemoteEnrollment,
  type RemoteAccessSettings,
} from "../settings/index.js";

import type { RemoteAccessState } from "./types.js";

let client: RemoteRunnerClient | null = null;
let mainWindow: BrowserWindow | null = null;
let quitting = false;
const letta = new LettaRemoteController((target, signal, signIn) => launchBundledLettaListener({
  cli: resolveNativeCli(),
  dataRoot: join(app.getPath('userData'), 'letta-remote'),
  userHome: userInfo().homedir,
  veraModPackage: join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'mods', 'letta-code-vera'),
}, target, signal, signIn), broadcastState);

function veraOwner(): string | undefined {
  const api = getVeraCoworkApiClient();
  const user = api.currentUser;
  const organization = user?.currentOrganization?.organizationId ?? user?.organizationId;
  if (!api.accessToken || !user?.id || !organization) return;
  return createHash('sha256').update(JSON.stringify([api.apiBaseUrl, user.id, organization])).digest('hex');
}

function syncLetta(settings: RemoteAccessSettings, retry = false): void {
  const owner = veraOwner();
  letta.setTarget(!quitting && supportsLettaRemote() && settings.enabled && settings.providerMode === 'vera-and-letta' && owner && owner === getLettaRemoteEnrollment()
    ? { owner, name: settings.environmentName || hostname().slice(0, 80) || 'Cowork Computer' }
    : undefined, retry);
}

export function initializeRemoteAccessService(window: BrowserWindow): void {
  mainWindow = window;
  const settings = getRemoteAccessSettings();
  client = new RemoteRunnerClient(settings, broadcastState);
  registerRemoteAccessIpcHandlers();
}

export function getRemoteAccessState(): RemoteAccessState {
  const settings = getRemoteAccessSettings();
  const state = { ...(client?.getState() ?? { settings, status: settings.enabled ? 'offline' as const : 'disabled' as const }), lettaAvailable: supportsLettaRemote() };
  const listener = letta.getState();
  if (listener.status === 'stopping') return { ...state, letta: listener };
  if (!settings.enabled || settings.providerMode !== 'vera-and-letta') return { ...state, letta: { status: 'disabled' } };
  if (!state.lettaAvailable) return { ...state, letta: { status: 'error', message: 'Letta Remote is available on macOS, Windows, and Linux.' } };
  const owner = veraOwner();
  if (!owner || owner !== getLettaRemoteEnrollment()) return { ...state, letta: { status: 'not-enrolled', message: 'Enable Letta for this Vera workspace before connecting.' } };
  return { ...state, letta: listener };
}

export function applyRemoteAccessSettings(updates: Partial<RemoteAccessSettings>): RemoteAccessState {
  if (quitting) throw Error('REMOTE_ACCESS_SHUTTING_DOWN');
  if (!updates || typeof updates !== 'object' || Array.isArray(updates) ||
    (updates.enabled !== undefined && typeof updates.enabled !== 'boolean')) throw Error('REMOTE_ACCESS_SETTINGS_INVALID');
  const current = getRemoteAccessSettings();
  if (updates.providerMode !== undefined && updates.providerMode !== 'vera' && updates.providerMode !== 'vera-and-letta') throw Error('REMOTE_ACCESS_MODE_INVALID');
  const both = (updates.providerMode ?? current.providerMode) === 'vera-and-letta';
  const name = typeof updates.environmentName === 'string' ? updates.environmentName.trim() : current.environmentName;
  if (both && (updates.enabled ?? current.enabled) && name && !validLettaRemoteName(name)) throw Error('LETTA_REMOTE_NAME_INVALID');
  // A preference migration, account refresh, or ordinary Save cannot enroll a
  // machine. The UI must explicitly request both providers when enabling them.
  const enroll = updates.providerMode === 'vera-and-letta' && (updates.enabled ?? current.enabled) &&
    (updates.enabled === true || current.providerMode !== 'vera-and-letta');
  if (enroll) authorizeLetta();
  const settings = updateRemoteAccessSettings(updates);
  if (updates.providerMode === 'vera') setLettaRemoteEnrollment('');
  if (!client) {
    client = new RemoteRunnerClient(settings, broadcastState);
  } else {
    client.updateSettings(settings);
  }
  if (settings.enabled) client.start();
  syncLetta(settings);
  broadcastState();
  return getRemoteAccessState();
}

export function restartRemoteAccessService(): void {
  if (quitting) return;
  const settings = getRemoteAccessSettings();
  if (settings.enabled) {
    client?.restart();
  }
  syncLetta(settings);
  broadcastState();
}

export function stopRemoteAccessService(): void {
  client?.stop();
  letta.setTarget();
  broadcastState();
}

export async function shutdownRemoteAccessService(): Promise<void> {
  quitting = true;
  client?.stop();
  await letta.shutdown();
}

function authorizeLetta(): void {
  const owner = veraOwner();
  if (!supportsLettaRemote() || !owner) throw Error('LETTA_REMOTE_ENROLLMENT_UNAVAILABLE');
  setLettaRemoteEnrollment(owner);
}

function requireMainRenderer(event: IpcMainInvokeEvent): void {
  const window = getMainWindow() ?? mainWindow;
  if (!window || window.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, window.webContents)) throw Error('REMOTE_ACCESS_WINDOW_INVALID');
}

let handlersRegistered = false;
function registerRemoteAccessIpcHandlers(): void {
  if (handlersRegistered) return;
  handlersRegistered = true;

  ipcMain.handle("remote-access:get-state", event => { requireMainRenderer(event); return getRemoteAccessState(); });
  ipcMain.handle("remote-access:update-settings", (event, updates: Partial<RemoteAccessSettings>) => {
    requireMainRenderer(event);
    return applyRemoteAccessSettings(updates);
  });
  ipcMain.handle('remote-access:retry-letta', event => {
    requireMainRenderer(event);
    const settings = getRemoteAccessSettings();
    if (quitting || !settings.enabled || settings.providerMode !== 'vera-and-letta') throw Error('LETTA_REMOTE_NOT_ENABLED');
    if (['online', 'connecting', 'sign-in-required', 'stopping'].includes(letta.getState().status)) return getRemoteAccessState();
    authorizeLetta();
    syncLetta(settings, true);
    return getRemoteAccessState();
  });
  ipcMain.handle("remote-access:reset-settings", event => {
    requireMainRenderer(event);
    const settings = resetRemoteAccessSettings();
    setLettaRemoteEnrollment('');
    client?.updateSettings(settings);
    syncLetta(settings);
    broadcastState();
    return getRemoteAccessState();
  });
}

function broadcastState(): void {
  const window = getMainWindow() ?? mainWindow;
  if (!window || window.isDestroyed()) return;
  window.webContents.send("remote-access:state", getRemoteAccessState());
}
