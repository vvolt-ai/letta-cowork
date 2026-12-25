import { spawn } from 'node:child_process';
import { app, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { isStartupSender } from '../../main/startup-state.js';
import { getMainWindow } from '../../main/window.js';

const validId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value);

export function registerVoicePlaybackHandlers() {
  let active: { id: string; stop: () => void } | undefined;
  const owner = (event: IpcMainInvokeEvent) => {
    const window = getMainWindow();
    if (REMOTE_APP_ONLY || !window || window.isDestroyed() || !isStartupSender(event.sender, event.senderFrame, window.webContents))
      throw Error('Voice playback is unavailable in this window.');
    return window.webContents;
  };
  ipcMain.handle('voice-playback:stop', (event, id: unknown) => {
    owner(event);
    if (validId(id) && active?.id === id) active.stop();
  });
  ipcMain.handle('voice-playback:speak', async (event, id: unknown, input: unknown): Promise<'spoken' | 'unavailable' | 'cancelled' | 'failed'> => {
    const contents = owner(event);
    if (process.platform !== 'darwin') return 'unavailable';
    if (!validId(id) || typeof input !== 'string' || input.length > 2400 || !input.trim()) return 'failed';
    active?.stop();
    // Use one built-in local voice. User/model text is not a command argument;
    // strip the synthesizer's embedded control delimiters as well.
    return new Promise(resolve => {
      const child = spawn('/usr/bin/say', ['-v', 'Samantha', '-f', '-'], {
        stdio: ['pipe', 'ignore', 'ignore'], env: { HOME: app.getPath('home'), LANG: 'en_US.UTF-8' },
      });
      let done = false;
      const finish = (result: 'spoken' | 'cancelled' | 'failed') => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        contents.removeListener('destroyed', stop);
        contents.removeListener('render-process-gone', stop);
        contents.removeListener('will-navigate', stop);
        if (active?.id === id) active = undefined;
        resolve(result);
      };
      const terminate = () => { if (child.exitCode === null) child.kill('SIGKILL'); };
      const stop = () => { terminate(); finish('cancelled'); };
      const timer = setTimeout(() => { terminate(); finish('failed'); }, 150_000);
      active = { id, stop };
      contents.once('destroyed', stop);
      contents.once('render-process-gone', stop);
      contents.once('will-navigate', stop);
      child.once('error', () => finish('failed'));
      child.once('close', code => finish(code === 0 ? 'spoken' : 'failed'));
      child.stdin.on('error', () => { terminate(); finish('failed'); });
      child.stdin.end(input.replace(/[\[\]\x00]/g, ' '));
    });
  });
}
