import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { isStartupSender } from '../../main/startup-state.js';
import { getMainWindow } from '../../main/window.js';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { captureDesktopSdkScope } from '../../libs/runner/sdk/session.js';
import { requireConversationRegistryTarget } from '../../services/agents/provider-registry.js';
import { closeChatBrowser, openChatBrowser, openChatBrowserDevTools, readChatBrowserState, reloadChatBrowser, resizeChatBrowser, setChatBrowserNavigation, setChatBrowserParked, shareChatBrowser } from '../../services/chat-browser.js';
import { chatBrowserTargetKey } from '../../services/chat-browser-policy.js';
import type { ChatBrowserBounds, ChatBrowserTarget } from '../../../shared/chat-browser.js';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
function assertTarget(target: ChatBrowserTarget) {
  if (!target || !new RegExp(`^agent-${uuid}$`, 'i').test(target.agentId) ||
      !new RegExp(`^(?:(?:conv|conversation)-)?${uuid}$`, 'i').test(target.conversationId) ||
      (target.connectionId && !new RegExp(`^(?:organization-default|${uuid})$`, 'i').test(target.connectionId))) throw Error('Select an existing chat before opening a browser.');
}

export function registerChatBrowserHandlers() {
  let openSequence = 0;
  let panel: { token: string; window: BrowserWindow; key: string; id?: string } | undefined;
  const owner = (event: IpcMainInvokeEvent) => {
    const window = getMainWindow();
    if (REMOTE_APP_ONLY || !window || window.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, window.webContents))
      throw Error('Browser sharing is only available in the desktop chat sidebar.');
    return window;
  };
  const detach = () => {
    const old = panel;
    panel = undefined;
    if (old?.id) {
      try { resizeChatBrowser(old.window, old.id, null); } catch { /* The old view already ended. */ }
    }
  };
  ipcMain.handle('chat-browser:attach', (event, token: string, target: ChatBrowserTarget) => {
    const window = owner(event);
    if (typeof token !== 'string' || !new RegExp(`^${uuid}$`, 'i').test(token)) throw Error('Invalid browser panel.');
    assertTarget(target);
    detach();
    const state = readChatBrowserState(window, target);
    panel = { token, window, key: chatBrowserTargetKey(target), id: state?.id };
    return state;
  });
  ipcMain.handle('chat-browser:detach', (event, token: string) => {
    if (panel && owner(event) === panel.window && panel.token === token) detach();
  });
  ipcMain.handle('chat-browser:open', async (event, target: ChatBrowserTarget, url: string, token: string) => {
    const window = owner(event);
    assertTarget(target);
    const attached = panel;
    if (!attached || attached.token !== token || attached.window !== window || attached.key !== chatBrowserTargetKey(target)) throw Error('This browser panel closed.');
    const request = ++openSequence;
    const scope = captureDesktopSdkScope(target.connectionId);
    if (scope.config.source === 'vera') {
      const admitted = await requireConversationRegistryTarget(getVeraCoworkApiClient(), {
        agentId: target.agentId, conversationId: target.conversationId, connectionId: target.connectionId,
        expectedRuntimeBaseUrl: scope.config.baseURL, assertCurrent: scope.assertCurrent, signal: AbortSignal.timeout(10000),
      });
      if (admitted.runtime?.desktopTransport !== 'letta-native') throw Error('This chat uses a server agent. Browser sharing requires a desktop agent on This computer.');
    }
    const assertAttached = () => {
      scope.assertCurrent();
      if (window.isDestroyed() || attached !== panel || request !== openSequence) throw Error('The browser request was superseded.');
    };
    assertAttached();
    const state = await openChatBrowser(window, target, url, undefined, assertAttached);
    attached.id = state.id;
    return state;
  });
  ipcMain.handle('chat-browser:bounds', (event, id: string, bounds: ChatBrowserBounds | null, token: string) => {
    const window = owner(event);
    if (panel?.token === token && panel.window === window && panel.id === id) resizeChatBrowser(window, id, bounds);
  });
  const owningPanel = (event: IpcMainInvokeEvent, id: string, token: string) => {
    const window = owner(event);
    if (!panel || panel.token !== token || panel.window !== window || panel.id !== id) throw Error('This browser panel closed.');
    return window;
  };
  ipcMain.handle('chat-browser:park', (event, id: string, parked: boolean, token: string) => {
    if (typeof parked !== 'boolean') throw Error('Invalid tab state.');
    return setChatBrowserParked(owningPanel(event, id, token), id, parked);
  });
  ipcMain.handle('chat-browser:reload', (event, id: string, token: string) => reloadChatBrowser(owningPanel(event, id, token), id));
  ipcMain.handle('chat-browser:devtools', (event, id: string, token: string) =>
    openChatBrowserDevTools(owningPanel(event, id, token), id, () => { owningPanel(event, id, token); }));
  ipcMain.handle('chat-browser:share', (event, id: string, value: boolean, token: string) => {
    if (typeof value !== 'boolean') throw Error('Invalid sharing request.');
    return shareChatBrowser(owningPanel(event, id, token), id, value);
  });
  ipcMain.handle('chat-browser:allow-navigation', (event, id: string, value: boolean, token: string) => {
    const window = owningPanel(event, id, token);
    if (typeof id !== 'string' || typeof value !== 'boolean') throw Error('Invalid navigation permission.');
    return setChatBrowserNavigation(window, id, value);
  });
  ipcMain.handle('chat-browser:close', (event, id: string, token: string) => {
    if (typeof id !== 'string' || !id) throw Error('Invalid browser tab.');
    return closeChatBrowser(owningPanel(event, id, token), id);
  });
}
