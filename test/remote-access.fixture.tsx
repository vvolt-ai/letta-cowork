import { createRoot } from 'react-dom/client';
import { ConfigurationTab } from '../src/ui/features/sidebar/components/ConfigurationTab';
import type { RemoteAccessSettings, RemoteAccessState } from '../src/electron/services/remote-access/types';

const updates: Partial<RemoteAccessSettings>[] = [];
let state: RemoteAccessState = {
  settings: { enabled: true, providerMode: 'vera', environmentName: 'Office Mac', allowedDirectories: ['/fixture'], autoApprove: true },
  status: 'online', lettaAvailable: true, letta: { status: 'disabled' },
};
let listener: ((value: RemoteAccessState) => void) | undefined;
Object.assign(window, {
  remoteFixture: { updates, lettaStatus: (status: NonNullable<RemoteAccessState['letta']>['status']) => {
    state = { ...state, letta: { status } };
    listener?.(state);
  } },
  electron: {
    apiGetCurrentUser: async () => null,
    getRemoteAccessState: async () => state,
    onRemoteAccessState: (callback: typeof listener) => { listener = callback; return () => { listener = undefined; }; },
    updateRemoteAccessSettings: async (change: Partial<RemoteAccessSettings>) => {
      updates.push(change);
      const settings = { ...state.settings, ...change };
      state = { ...state, settings, status: settings.enabled ? 'online' : 'disabled', letta: {
        status: settings.enabled && settings.providerMode === 'vera-and-letta' ? 'sign-in-required' :
          settings.providerMode === 'vera-and-letta' ? 'stopping' : 'disabled',
        ...(settings.enabled && settings.providerMode === 'vera-and-letta' ? { userCode: 'TEST-CODE' } : {}),
      } };
      return state;
    },
  },
});
const noop = () => undefined;
createRoot(document.getElementById('root')!).render(<ConfigurationTab section="remote-access"
  coworkSettings={{ showWhatsApp: false, showTelegram: false, showSlack: false, showDiscord: false, showEmailAutomation: false, showLettaEnv: false }}
  lettaEnvOpen={false} onLettaEnvOpenChange={noop} onOpenSkillDownload={noop} onOpenLettaCli={noop} onOpenMcpServers={noop}
  isEmailConnected={false} unreadLabel="" onConnectEmail={noop} onDisconnectEmail={noop} onOpenEmailView={noop} onRefreshEmails={noop} />);
