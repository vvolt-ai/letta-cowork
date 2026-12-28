import Store from 'electron-store';
import type { CodexWorkerSettings } from '../../../shared/codex-worker.js';
import type { RemoteAccessSettings } from '../remote-access/types.js';
import { supportsLettaRemote } from '../remote-access/lettaRemotePlatform.js';
export type { RemoteAccessSettings } from '../remote-access/types.js';

// Define the settings schema
interface CoworkSettings {
  showWhatsApp: boolean;
  showTelegram: boolean;
  showSlack: boolean;
  showDiscord: boolean;
  showEmailAutomation: boolean;
  showLettaEnv: boolean;
}

// Session metadata stored in electron-store
export interface StoredSession {
  id: string; // conversation ID (conv-xxx)
  agentId: string;
  agentName?: string;
  lettaConnectionId?: string;
  computerDeviceId?: string | null;
  /** Explicit model override for this conversation; absent means agent default. */
  model?: string;
  title: string;
  createdAt: number; // Unix timestamp
  updatedAt: number; // Unix timestamp
  isEmailSession?: boolean; // true for email-routed sessions — hidden from sidebar
}

interface SettingsStoreSchema {
  codexWorkers?: Record<string, CodexWorkerSettings>;
  coworkSettings: CoworkSettings;
  remoteAccessSettings: RemoteAccessSettings;
  lettaRemoteEnrollment: string;
  sessions: StoredSession[];
}


// Default settings - visible by default
const defaultSettings: CoworkSettings = {
  showWhatsApp: true,
  showTelegram: true,
  showSlack: true,
  showDiscord: true,
  showEmailAutomation: true,
  showLettaEnv: true,
};

const defaultRemoteAccessSettings: RemoteAccessSettings = {
  enabled: false,
  providerMode: supportsLettaRemote() ? 'vera-and-letta' : 'vera',
  environmentName: '',
  allowedDirectories: [],
  autoApprove: true,
};

const sanitizeRemoteAccessSettings = (settings: Partial<RemoteAccessSettings> | undefined): RemoteAccessSettings => ({
  enabled: Boolean(settings?.enabled),
  providerMode: settings?.providerMode === 'vera-and-letta' ? 'vera-and-letta' : 'vera',
  environmentName: typeof settings?.environmentName === 'string' ? settings.environmentName.trim() : '',
  allowedDirectories: Array.isArray(settings?.allowedDirectories)
    ? Array.from(
        new Set(
          settings.allowedDirectories
            .filter((dir): dir is string => typeof dir === 'string')
            .map((dir) => dir.trim())
            .filter((dir) => dir.length > 0)
        )
      )
    : [],
  autoApprove: settings?.autoApprove ?? true,
});

// Create the electron store
const store = new Store<SettingsStoreSchema>({
  defaults: {
    coworkSettings: defaultSettings,
    remoteAccessSettings: defaultRemoteAccessSettings,
    lettaRemoteEnrollment: '',
    sessions: [],
  },
});

export function getCoworkSettings(): CoworkSettings {
  return store.get('coworkSettings', defaultSettings);
}

/** Account-scoped paths/preferences only; credentials stay in Codex's store. */
export function getScopedCodexWorker(scope: string): CodexWorkerSettings | undefined {
  return store.get('codexWorkers', {})[scope];
}
export function setScopedCodexWorker(scope: string, value: CodexWorkerSettings): void {
  store.set('codexWorkers', { ...store.get('codexWorkers', {}), [scope]: value });
}

export function updateCoworkSettings(updates: Partial<CoworkSettings>): CoworkSettings {
  const current = getCoworkSettings();
  const updated = { ...current, ...updates };
  store.set('coworkSettings', updated);
  return updated;
}

export function resetCoworkSettings(): CoworkSettings {
  store.set('coworkSettings', defaultSettings);
  return defaultSettings;
}

export function getRemoteAccessSettings(): RemoteAccessSettings {
  return sanitizeRemoteAccessSettings(store.get('remoteAccessSettings', defaultRemoteAccessSettings));
}

export function getLettaRemoteEnrollment(): string {
  return store.get('lettaRemoteEnrollment', '');
}

export function setLettaRemoteEnrollment(owner: string): void {
  store.set('lettaRemoteEnrollment', owner);
}

export function updateRemoteAccessSettings(updates: Partial<RemoteAccessSettings>): RemoteAccessSettings {
  const current = getRemoteAccessSettings();
  const updated = sanitizeRemoteAccessSettings({ ...current, ...updates });
  store.set('remoteAccessSettings', updated);
  return updated;
}

export function resetRemoteAccessSettings(): RemoteAccessSettings {
  store.set('remoteAccessSettings', defaultRemoteAccessSettings);
  return defaultRemoteAccessSettings;
}

// Session storage functions
export function getStoredSessions(): StoredSession[] {
  return store.get('sessions', []);
}

export function addStoredSession(session: StoredSession): void {
  const sessions = getStoredSessions();
  // Check if session already exists
  const existingIndex = sessions.findIndex(s => s.id === session.id);
  if (existingIndex >= 0) {
    // Update existing session
    sessions[existingIndex] = session;
  } else {
    // Add new session
    sessions.unshift(session);
  }
  store.set('sessions', sessions);
}

export function removeStoredSession(sessionId: string): void {
  const sessions = getStoredSessions().filter(s => s.id !== sessionId);
  store.set('sessions', sessions);
}

export function updateStoredSession(sessionId: string, updates: Partial<StoredSession>): void {
  const sessions = getStoredSessions();
  const index = sessions.findIndex(s => s.id === sessionId);
  if (index >= 0) {
    sessions[index] = { ...sessions[index], ...updates };
    store.set('sessions', sessions);
  }
}

export type { CoworkSettings };
