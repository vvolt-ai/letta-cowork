import { pathToFileURL } from 'node:url';

import { app, ipcMain, type Event, type IpcMainInvokeEvent, type WebContentsDidStartNavigationEventParams } from 'electron';

import { REMOTE_APP_ONLY } from '../../app-mode.js';
import { isStartupSender } from '../../main/startup-state.js';
import { getMainWindow } from '../../main/window.js';
import { resolvePreparedWhisper } from '../../services/voice/prepared-whisper.js';
import { WhisperProcess } from '../../services/voice/whisper-process.js';
import { DEV_PORT, isDev } from '../../utils/index.js';
import { getUIPath } from '../../utils/path-resolver.js';

export function registerVoiceTranscriptionHandlers() {
  let active: { id: string; runtime: WhisperProcess; close: () => void } | undefined;
  const owner = (event: IpcMainInvokeEvent) => {
    const window = getMainWindow();
    const appUrl = isDev() ? `http://localhost:${DEV_PORT}/` : pathToFileURL(getUIPath()).href;
    if (REMOTE_APP_ONLY || !window || window.isDestroyed() ||
        !isStartupSender(event.sender, event.senderFrame, window.webContents) || event.senderFrame?.url.split(/[?#]/, 1)[0] !== appUrl)
      throw Error('Native transcription is unavailable in this window.');
    return window;
  };
  ipcMain.handle('voice-transcription:open', async (event, id: unknown): Promise<'browser' | 'whisper.cpp'> => {
    const window = owner(event);
    const prepared = resolvePreparedWhisper({
      appPath: app.getAppPath(), packaged: app.isPackaged, development: isDev(),
      platform: process.platform, arch: process.arch,
    });
    if (!prepared) return 'browser';
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || active) throw Error('Native transcription is already active or the request is invalid.');
    const runtime = new WhisperProcess(prepared.helper, prepared.model);
    const contents = window.webContents;
    const close = () => {
      runtime.close();
      window.removeListener('hide', close);
      contents.removeListener('destroyed', close);
      contents.removeListener('render-process-gone', close);
      contents.removeListener('did-start-navigation', navigation);
      if (active?.runtime === runtime) active = undefined;
    };
    const navigation = (event: Event<WebContentsDidStartNavigationEventParams>) => {
      if (event.isMainFrame && !event.isSameDocument) close();
    };
    active = { id, runtime, close };
    window.once('hide', close);
    contents.once('destroyed', close);
    contents.once('render-process-gone', close);
    contents.on('did-start-navigation', navigation);
    try {
      await runtime.ready;
      if (active?.runtime !== runtime) throw Error('Microphone stopped.');
      return 'whisper.cpp';
    } catch { close(); throw Error('whisper.cpp could not start. Run bun run voice:prepare-whisper, then enable the mic again.'); }
  });

  ipcMain.handle('voice-transcription:clip', async (event, id: unknown, samples: unknown) => {
    owner(event);
    const take = active;
    if (!take || id !== take.id) throw Error('Native transcription is not active.');
    try {
      const text = await take.runtime.transcribe(samples);
      if (active !== take) throw Error('Microphone stopped.');
      return text;
    } catch { take.close(); throw Error('Native transcription failed.'); }
  });

  ipcMain.handle('voice-transcription:close', (event, id: unknown) => {
    owner(event);
    if (active && id === active.id) active.close();
  });
}
