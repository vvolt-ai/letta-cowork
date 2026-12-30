import { dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isStartupSender } from '../../main/startup-state.js';
import { getMainWindow } from '../../main/window.js';
import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { changeLocalMcpConfig, getLocalMcpConfig, removeLocalMcpConfig } from '../../services/local-mcp/settings.js';

export function registerLocalMcpHandlers() {
  const check = (event: IpcMainInvokeEvent) => {
    const window = getMainWindow();
    if (REMOTE_APP_ONLY || !window || window.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, window.webContents))
      throw Error('LOCAL_MCP_WINDOW_NOT_AUTHORIZED');
    return window;
  };
  ipcMain.handle('local-mcp:get', (event) => { check(event); return getLocalMcpConfig(); });
  ipcMain.handle('local-mcp:remove', (event, revision: unknown, name: unknown) =>
    removeLocalMcpConfig(revision, name, async selected => {
      const { response } = await dialog.showMessageBox(check(event), {
        type: 'warning', title: 'Remove Local MCP', message: `Remove “${selected}” from Cowork?`,
        detail: 'This removes the saved configuration on this computer only. It does not uninstall the program or change Vera connectors.',
        buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1,
      });
      return response === 0;
    }, () => { check(event); }));
  ipcMain.handle('local-mcp:save', async (event, revision: unknown, input: unknown) => {
    return changeLocalMcpConfig(revision, input, async (command, args) => {
      const { response } = await dialog.showMessageBox(check(event), {
        type: 'warning', title: 'Enable Local MCP', message: 'Allow this program to run under your local OS account?',
        detail: `Executable: ${JSON.stringify(command)}\nArguments: ${JSON.stringify(args)}\n\nThis program is not sandboxed. Its tools follow the chat’s approval mode; Full Access does not prompt per call. Enable only software you trust.`,
        buttons: ['Enable Local MCP', 'Cancel'], defaultId: 1, cancelId: 1,
      });
      check(event);
      return response === 0;
    }, () => { check(event); });
  });
}
