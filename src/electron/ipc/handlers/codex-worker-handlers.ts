import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import {
  getCodexConfiguration,
  saveCodexConfiguration,
  probeCodexConfiguration,
} from '../../services/letta-runtime/codex-configuration.js';

export function registerCodexWorkerHandlers(window: BrowserWindow): void {
  const trusted = (event: IpcMainInvokeEvent) => {
    if (
      window.isDestroyed() ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame
    )
      throw Error('CODEX_WINDOW_NOT_AUTHORIZED');
  };
  const sanitized = async <T>(
    event: IpcMainInvokeEvent,
    work: () => T | Promise<T>,
  ): Promise<T> => {
    trusted(event);
    try {
      return await work();
    } catch (error) {
      const code =
        error instanceof Error && /^CODEX_[A-Z_]+$/.test(error.message)
          ? error.message
          : 'CODEX_CONFIGURATION_FAILED';
      throw Error(code);
    }
  };
  ipcMain.handle('codex-worker:get', (event) => sanitized(event, () => getCodexConfiguration()));
  ipcMain.handle('codex-worker:save', (event, scope: string, settings: unknown) =>
    sanitized(event, () => saveCodexConfiguration(scope, settings)),
  );
  ipcMain.handle('codex-worker:probe', (event, scope: string, settings: unknown) =>
    sanitized(event, () => probeCodexConfiguration(scope, settings)),
  );
}
