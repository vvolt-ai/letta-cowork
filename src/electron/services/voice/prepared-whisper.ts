import { accessSync, constants, statSync } from 'node:fs';
import path from 'node:path';

/** Native dependencies are prepared in a dev checkout, not distributed with the app. */
export function resolvePreparedWhisper({ appPath, packaged, development, platform, arch }: {
  appPath: string;
  packaged: boolean;
  development: boolean;
  platform: NodeJS.Platform;
  arch: string;
}): { helper: string; model: string } | undefined {
  if (packaged || !development || platform !== 'darwin' || arch !== 'arm64') return;

  const folder = path.join(appPath, '.cowork-whisper.local');
  const helper = path.join(folder, 'cowork-whisper');
  const model = path.join(folder, 'ggml-tiny.en-q5_1.bin');
  try {
    if (!statSync(helper).isFile() || !statSync(model).isFile()) return;
    accessSync(helper, constants.X_OK);
    accessSync(model, constants.R_OK);
    return { helper, model };
  } catch {
    return undefined;
  }
}
