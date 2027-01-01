import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createWriteStream } from 'node:fs';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl, { type Entry, type ZipFile } from 'yauzl';

export interface ZipInstaller {
  entryName: string;
  sha256: string;
}

export function isZipInstaller(value: unknown): value is ZipInstaller {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { entryName, sha256 } = value as Record<string, unknown>;
  return (
    typeof entryName === 'string' &&
    /^Vera Cowork-Setup-[A-Za-z0-9][A-Za-z0-9._ -]{0,150}\.exe$/i.test(entryName) &&
    !/[\r\n]/.test(entryName) &&
    typeof sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(sha256) &&
    sha256.length === 64
  );
}

/** Only the caller-selected output path is writable; archive names are never paths. */
export async function extractZipInstaller(
  archive: string,
  output: string,
  installer: ZipInstaller,
  maxBytes: number,
  signal: AbortSignal,
): Promise<number> {
  signal.throwIfAborted();
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    yauzl.open(
      archive,
      { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true },
      (error, file) => {
        if (error || !file) reject(Error('Invalid installer ZIP'));
        else resolve(file);
      },
    );
  });
  // EventEmitter errors may also arrive during cancellation/cleanup. The
  // active entry listener or stream handles errors while work is pending.
  const onZipError = () => undefined;
  zip.on('error', onZipError);
  try {
    signal.throwIfAborted();
    if (zip.entryCount !== 1) throw Error('Installer ZIP must contain exactly one file');
    const reading = once(zip, 'entry', { signal });
    zip.readEntry();
    const [entry] = (await reading) as [Entry];
    const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
    if (
      entry.fileName !== installer.entryName ||
      (mode !== 0 && mode !== 0x8000) ||
      (entry.externalFileAttributes & 0x10) !== 0 ||
      entry.isEncrypted() ||
      !entry.canDecodeFileData() ||
      !Number.isSafeInteger(entry.uncompressedSize) ||
      entry.uncompressedSize < 1 ||
      entry.uncompressedSize > maxBytes
    )
      throw Error('Installer ZIP entry is not the approved setup file');
    signal.throwIfAborted();
    const input = await new Promise<Readable>((resolve, reject) => {
      zip.openReadStream(entry, (error, stream) => {
        if (error || !stream) reject(Error('Cannot extract the approved installer'));
        else resolve(stream);
      });
    });
    const hash = createHash('sha256');
    let size = 0;
    const verify = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > maxBytes || size > entry.uncompressedSize)
          return callback(Error('Extracted installer too large'));
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(input, verify, createWriteStream(output, { flags: 'wx', mode: 0o600 }), {
      signal,
    });
    if (size !== entry.uncompressedSize || hash.digest('hex') !== installer.sha256)
      throw Error('Extracted installer checksum mismatch');
    return size;
  } finally {
    const closed = zip.isOpen ? once(zip, 'close') : undefined;
    zip.close();
    await closed;
  }
}
