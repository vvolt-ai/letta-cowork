import { createHmac, randomBytes } from 'node:crypto';

// These belong to the host/relay/memory boundary, never to an agent secret.
const protectedNames = new Set([
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'HOMEDRIVE',
  'HOMEPATH',
  'USER',
  'LOGNAME',
  'COMSPEC',
  'PATHEXT',
  'PATH',
  'SYSTEMROOT',
  'WINDIR',
  'TMPDIR',
  'TMP',
  'TEMP',
  'LANG',
  'LC_ALL',
  'ENV',
  'BASH_ENV',
  'SHELL',
  'SHELLOPTS',
  'BASHOPTS',
  'ZDOTDIR',
  'PROMPT_COMMAND',
  'PYTHONHOME',
  'PYTHONPATH',
  'PYTHONSTARTUP',
  'MEMORY_DIR',
  'AGENT_ID',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'VOLTA_HOME',
]);
const protectedPrefix =
  /^(?:LETTA_|VERA_|CODEX_|NODE_|ELECTRON_|XDG_|GIT_|LD_|DYLD_|BASH_FUNC_|COWORK_RUNTIME_)/;
const boundaryKey = randomBytes(32);

/** Immutable application-only snapshot. Never mutate ambient process.env. */
export function snapshotNativeRuntimeEnv(
  input: Readonly<Record<string, string>> = {},
): Readonly<Record<string, string>> {
  const result: Record<string, string> = Object.create(null);
  const seen = new Set<string>();
  let bytes = 0;
  try {
    for (const [key, value] of Object.entries(input).sort(([a], [b]) => a.localeCompare(b))) {
      const upper = key.toUpperCase();
      if (protectedNames.has(upper) || protectedPrefix.test(upper)) continue;
      if (
        !/^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(key) ||
        typeof value !== 'string' ||
        value.includes('\0') ||
        seen.has(upper)
      )
        throw Error('Invalid environment');
      seen.add(upper);
      bytes += Buffer.byteLength(key) + Buffer.byteLength(value) + 2;
      if (bytes > 65536) throw Error('Environment too large');
      result[key] = value;
    }
  } catch {
    // No key names, values, provider errors or hashes in diagnostic text.
    throw Error('SDK_NATIVE_RUNTIME_ENV_INVALID');
  }
  return Object.freeze(result);
}

/** Process-private keyed digest prevents low-entropy secret guessing from a key. */
export function nativeRuntimeEnvBoundary(input?: Readonly<Record<string, string>>): string {
  return createHmac('sha256', boundaryKey)
    .update(JSON.stringify(snapshotNativeRuntimeEnv(input)))
    .digest('hex');
}
