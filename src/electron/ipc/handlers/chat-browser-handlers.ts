import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { isStartupSender } from '../../main/startup-state.js';
import { getMainWindow } from '../../main/window.js';
import { getVeraCoworkApiClient } from '../../api/index.js';
import { captureDesktopSdkScope } from '../../libs/runner/sdk/session.js';
import { requireConversationRegistryTarget } from '../../services/agents/provider-registry.js';
import { closeChatBrowser, openChatBrowser, reloadChatBrowser, resizeChatBrowser, setChatBrowserNavigation, shareChatBrowser } from '../../services/chat-browser.js';
import type { ChatBrowserBounds, ChatBrowserTarget } from '../../../shared/chat-browser.js';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';

export function registerChatBrowserHandlers() {
  let openSequence = 0;
  const owner = (event: IpcMainInvokeEvent) => {
    const window = getMainWindow();
    if (REMOTE_APP_ONLY || !window || window.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, window.webContents))
      throw Error('Browser sharing is only available in the desktop chat sidebar.');
    return window;
  };
  ipcMain.handle('chat-browser:open', async (event, target: ChatBrowserTarget, url: string) => {
    const window = owner(event);
    const request = ++openSequence;
    if (!target || !new RegExp(`^agent-${uuid}$`, 'i').test(target.agentId) ||
        !new RegExp(`^(?:(?:conv|conversation)-)?${uuid}$`, 'i').test(target.conversationId) ||
        (target.connectionId && target.connectionId !== 'organization-default' && !new RegExp(`^${uuid}$`, 'i').test(target.connectionId))) throw Error('Select an existing chat before opening a browser.');
    const scope = captureDesktopSdkScope(target.connectionId);
    if (scope.config.source === 'vera') {
      const admitted = await requireConversationRegistryTarget(getVeraCoworkApiClient(), {
        agentId: target.agentId, conversationId: target.conversationId, connectionId: target.connectionId,
        expectedRuntimeBaseUrl: scope.config.baseURL, assertCurrent: scope.assertCurrent, signal: AbortSignal.timeout(10000),
      });
      if (admitted.runtime?.desktopTransport !== 'letta-native') throw Error('This chat uses a server agent. Browser sharing requires a desktop agent on This computer.');
    }
    scope.assertCurrent();
    if (window.isDestroyed() || request !== openSequence) throw Error('The browser request was superseded.');
    return openChatBrowser(window, target, url);
  });
  ipcMain.handle('chat-browser:bounds', (event, id: string, bounds: ChatBrowserBounds | null) => resizeChatBrowser(owner(event), id, bounds));
  ipcMain.handle('chat-browser:reload', (event, id: string) => reloadChatBrowser(owner(event), id));
  ipcMain.handle('chat-browser:share', (event, id: string, value: boolean) => {
    if (typeof value !== 'boolean') throw Error('Invalid sharing request.');
    return shareChatBrowser(owner(event), id, value);
  });
  ipcMain.handle('chat-browser:allow-navigation', (event, id: string, value: boolean) => {
    const window = owner(event);
    if (typeof id !== 'string' || typeof value !== 'boolean') throw Error('Invalid navigation permission.');
    return setChatBrowserNavigation(window, id, value);
  });
  ipcMain.handle('chat-browser:close', (event, id: string) => {
    if (typeof id !== 'string' || !id) throw Error('Invalid browser tab.');
    return closeChatBrowser(owner(event), id);
  });
}
