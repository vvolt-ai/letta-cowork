import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, lstat, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { safeDownloadUrl, stableParts } from './update-service.js';
import type { DesktopReleaseSummary } from './update-types.js';
import { extractZipInstaller, isZipInstaller, type ZipInstaller } from './update-zip.js';

export interface InstallerAsset {
  url: string;
  version: string;
  format: DesktopReleaseSummary['format'];
  sha256: string;
  requireWindowsInstallerTrust?: boolean;
  installer?: ZipInstaller;
}
export interface StagedInstaller {
  verify: (signal: AbortSignal, requireWindowsTrust?: boolean) => Promise<void>;
  open: () => Promise<void>;
  discard: () => Promise<void>;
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
    verifyWindowsTrust?: (path: string, signal: AbortSignal, sha256: string) => Promise<void>;
    fetcher?: typeof fetch;
  },
): Promise<StagedInstaller> {
  const isZip = asset.format === 'zip';
  if (
    !stableParts(asset.version) ||
    !/^[a-f0-9]{64}$/.test(asset.sha256) ||
    asset.sha256.length !== 64 ||
    !['dmg', 'exe', 'tar.xz', 'zip'].includes(asset.format) ||
    (isZip ? !isZipInstaller(asset.installer) : asset.installer !== undefined)
  )
    throw Error('Invalid installer metadata');
  const url = safeDownloadUrl(asset.url);
  const needsWindowsTrust = isZip || asset.requireWindowsInstallerTrust;
  if (needsWindowsTrust && !deps.verifyWindowsTrust)
    throw Error('Windows installer trust verification unavailable');
  const verifyTrust = needsWindowsTrust ? deps.verifyWindowsTrust : undefined;
  const transfer = new AbortController();
  const abort = AbortSignal.any([signal, transfer.signal, AbortSignal.timeout(15 * 60 * 1000)]);
  abort.throwIfAborted();
  const dir = await mkdtemp(join(deps.tempDir, 'vera-cowork-update-'));
  const downloadPath = join(dir, `Vera-Cowork-${asset.version}.${asset.format}`);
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
    await pipeline(bounded(), createWriteStream(downloadPath, { flags: 'wx', mode: 0o600 }), {
      signal: abort,
    });
    clearTimeout(idle);
    if (!bytes || hash.digest('hex') !== asset.sha256) throw Error('Download checksum mismatch');
    let path = downloadPath;
    let installerSha256 = asset.sha256;
    if (isZip && asset.installer) {
      path = join(dir, `Vera-Cowork-${asset.version}-Setup.exe`);
      installerSha256 = asset.installer.sha256;
      bytes = await extractZipInstaller(
        downloadPath,
        path,
        asset.installer,
        MAX_INSTALLER_BYTES,
        abort,
      );
      await rm(downloadPath);
    }
    await deps.markOrigin(path);
    await verifyTrust?.(path, abort, installerSha256);
    abort.throwIfAborted();
    return {
      discard,
      verify: async (openSignal, requireWindowsTrust) => {
        openSignal.throwIfAborted();
        const trust = requireWindowsTrust ? deps.verifyWindowsTrust : verifyTrust;
        if (requireWindowsTrust && !trust)
          throw Error('Windows installer trust verification unavailable');
        const info = await lstat(path);
        if (!info.isFile() || info.size !== bytes) throw Error('Staged installer changed');
        const digest = createHash('sha256');
        for await (const chunk of createReadStream(path, { signal: openSignal }))
          digest.update(chunk);
        if (digest.digest('hex') !== installerSha256)
          throw Error('Staged installer checksum mismatch');
        await deps.markOrigin(path);
        await trust?.(path, openSignal, installerSha256);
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
