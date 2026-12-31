import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, lstat, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { safeDownloadUrl, stableParts } from './update-service.js';
import type { DesktopReleaseSummary } from './update-types.js';
import type { WindowsRestartHandoff } from './windows-restart.js';

export interface InstallerAsset {
  url: string;
  version: string;
  format: DesktopReleaseSummary['format'];
  sha256: string;
  windowsRestart?: boolean;
}
export interface StagedInstaller {
  verify: (signal: AbortSignal) => Promise<void>;
  open: () => Promise<void>;
  discard: () => Promise<void>;
  prepareRestart?: (signal: AbortSignal) => Promise<WindowsRestartHandoff>;
}

const MAX_INSTALLER_BYTES = 2 * 1024 ** 3;
const exec = promisify(execFile);

/** Preserve internet-download provenance when the browser is not involved. */
export async function markInstallerOrigin(path: string, platform: string) {
  if (platform === 'darwin') {
    const timestamp = Math.floor(Date.now() / 1000).toString(16);
    await exec(
      '/usr/bin/xattr',
      ['-w', 'com.apple.quarantine', `0081;${timestamp};Vera Cowork;`, path],
      { timeout: 10000 },
    );
  } else if (platform === 'win32') {
    await writeFile(`${path}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
  }
}

export async function stageInstaller(
  asset: InstallerAsset,
  signal: AbortSignal,
  deps: {
    tempDir: string;
    markOrigin: (path: string) => Promise<void>;
    openLocal: (path: string) => Promise<void>;
    windowsRestart?: {
      verify: (path: string, signal: AbortSignal) => Promise<void>;
      prepare: (path: string, signal: AbortSignal) => Promise<WindowsRestartHandoff>;
    };
    fetcher?: typeof fetch;
  },
): Promise<StagedInstaller> {
  if (
    !stableParts(asset.version) ||
    !/^[a-f0-9]{64}$/.test(asset.sha256) ||
    !['dmg', 'exe', 'tar.xz'].includes(asset.format)
  )
    throw Error('Invalid installer metadata');
  const url = safeDownloadUrl(asset.url);
  const transfer = new AbortController();
  const abort = AbortSignal.any([signal, transfer.signal, AbortSignal.timeout(15 * 60 * 1000)]);
  abort.throwIfAborted();
  const dir = await mkdtemp(join(deps.tempDir, 'vera-cowork-update-'));
  const path = join(dir, `Vera-Cowork-${asset.version}.${asset.format}`);
  const discard = () => rm(dir, { recursive: true, force: true }).catch(() => {});
  let idle: ReturnType<typeof setTimeout> | undefined;
  const resetIdle = () => {
    clearTimeout(idle);
    idle = setTimeout(() => transfer.abort(), 30_000);
    idle.unref();
  };
  try {
    resetIdle();
    const response = await (deps.fetcher ?? fetch)(url, {
      redirect: 'error',
      credentials: 'omit',
      signal: abort,
      headers: { Accept: 'application/octet-stream' },
    });
    if (
      response.status !== 200 ||
      !response.body ||
      Number(response.headers.get('content-length')) > MAX_INSTALLER_BYTES
    ) {
      await response.body?.cancel().catch(() => {});
      throw Error('Installer download unavailable or too large');
    }
    const hash = createHash('sha256');
    let bytes = 0;
    const body = response.body;
    async function* bounded() {
      for await (const chunk of body) {
        abort.throwIfAborted();
        resetIdle();
        bytes += chunk.byteLength;
        if (bytes > MAX_INSTALLER_BYTES) throw Error('Installer download too large');
        hash.update(chunk);
        yield chunk;
      }
    }
    await pipeline(bounded(), createWriteStream(path, { flags: 'wx', mode: 0o600 }), {
      signal: abort,
    });
    if (!bytes || hash.digest('hex') !== asset.sha256) throw Error('Installer checksum mismatch');
    await deps.markOrigin(path);
    await deps.windowsRestart?.verify(path, abort);
    abort.throwIfAborted();
    return {
      discard,
      ...(deps.windowsRestart && {
        prepareRestart: (signal: AbortSignal) => deps.windowsRestart!.prepare(path, signal),
      }),
      verify: async (openSignal) => {
        openSignal.throwIfAborted();
        const info = await lstat(path);
        if (!info.isFile() || info.size !== bytes) throw Error('Staged installer changed');
        const digest = createHash('sha256');
        for await (const chunk of createReadStream(path, { signal: openSignal }))
          digest.update(chunk);
        if (digest.digest('hex') !== asset.sha256)
          throw Error('Staged installer checksum mismatch');
        await deps.markOrigin(path);
        await deps.windowsRestart?.verify(path, openSignal);
        openSignal.throwIfAborted();
      },
      open: () => deps.openLocal(path),
    };
  } catch (error) {
    await discard();
    throw error;
  } finally {
    clearTimeout(idle);
  }
}
