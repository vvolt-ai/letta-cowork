import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { open, lstat, mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { LettaAgentClient } from '@letta-ai/letta-agent-sdk';

import { validLettaRemoteName } from './lettaRemotePlatform.js';
import { inspectWindowsProfile, readWindowsLettaSettings } from './lettaRemoteWindowsProfile.js';

import type { LettaListenerFailure, LettaListenerProbe, LettaRemoteTarget, LettaSignInUpdate, OwnedLettaListener } from './lettaRemoteController.js';

const shellEntry = fileURLToPath(new URL('./lettaRemoteChild.cjs', import.meta.url)).replace(/app\.asar([/\\])/, 'app.asar.unpacked$1');
const runCli = promisify(execFile);
const VERA_PACKAGE_NAME = '@verivolt/letta-code-vera';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LETTA_CLOUD = 'https://api.letta.com';

/** Use the OS account's installed skills, not the caller's overridden HOME. */
export async function installedLettaSkills(userHome?: string): Promise<string | undefined> {
  if (!userHome || !isAbsolute(userHome)) return;
  const directory = join(userHome, '.letta', 'skills');
  if ((await stat(directory).catch(() => undefined))?.isDirectory()) return directory;
}

export function lettaListenerEnvironment(home: string, deviceId: string, ambient: NodeJS.ProcessEnv, platform = process.platform): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  const keys = ['PATH', 'TMPDIR', 'LANG', 'LC_ALL'];
  if (platform === 'win32') {
    keys.push('SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA');
  } else if (platform === 'linux') {
    keys.push('DISPLAY', 'WAYLAND_DISPLAY', 'XDG_CURRENT_DESKTOP', 'XDG_SESSION_TYPE', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'XAUTHORITY');
  }
  for (const key of keys) {
    const name = platform === 'win32' ? Object.keys(ambient).find(candidate => candidate.toUpperCase() === key.toUpperCase()) : key;
    if (name && ambient[name]) env[key] = ambient[name];
  }
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    ELECTRON_RUN_AS_NODE: '1',
    LETTA_DISABLE_CRON_SCHEDULER: '1',
    LETTA_LISTENER_DEVICE_ID: deviceId,
    LETTA_LISTENER_INSTANCE_ID: `cowork:${deviceId}`,
  };
}

async function ensureBundledVeraMod(options: {
  executable: string; cli: string; packageDirectory: string; cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal;
}): Promise<void> {
  const invoke = async (...args: string[]) => {
    options.signal.throwIfAborted();
    const command = runCli(options.executable, [shellEntry, options.cli, ...args], {
      cwd: options.cwd, env: options.env, signal: options.signal, timeout: 10_000, maxBuffer: 64 * 1024,
    });
    const closed = new Promise<void>(resolve => command.child.once('close', resolve));
    // On cancellation don't let a new startup race an installer that is still exiting.
    try { return (await command).stdout; }
    finally { await closed; }
  };
  const installedState = async () => {
    for (const line of (await invoke('mods', 'list')).split('\n')) {
      const [state, specifier] = line.trim().split(/\s+/);
      if ((state === 'enabled' || state === 'disabled') && specifier?.startsWith(`npm:${VERA_PACKAGE_NAME}@`)) return state;
    }
  };

  // Retain an existing installation, including an explicit disable or newer version.
  if (await installedState()) return;
  if (!isAbsolute(options.packageDirectory)) throw Error('LETTA_REMOTE_VERA_MOD_INVALID');
  const manifest = JSON.parse(await readFile(join(options.packageDirectory, 'package.json'), 'utf8'));
  if (manifest?.name !== VERA_PACKAGE_NAME ||
    manifest.letta?.manifestVersion !== 1 || !Array.isArray(manifest.letta.mods) || !manifest.letta.mods.includes('mods/vera.js') ||
    !(await stat(join(options.packageDirectory, 'mods', 'vera.js'))).isFile()) {
    throw Error('LETTA_REMOTE_VERA_MOD_INVALID');
  }
  // Letta's local installer enables new packages by default. No registry edits needed.
  await invoke('install', options.packageDirectory);
  if (await installedState() !== 'enabled') throw Error('LETTA_REMOTE_VERA_MOD_NOT_ENABLED');
}

export function confirmedListenerLease(log: string): string | undefined {
  let lease: string | undefined;
  let connected = false;
  for (const line of log.split(/\r?\n/)) {
    const event = /^\[[\d:.]+\] (.*)$/.exec(line)?.[1];
    const id = event && /^(?:Registered|Re-registered): connectionId=([\w:-]{1,160})$/.exec(event)?.[1];
    if (id) { lease = id; connected = false; }
    else if (event === 'Connected. Awaiting instructions.') connected = true;
    else if (event && /^(?:Reconnecting \(|Disconnected\.|Computer connection expired|Error:)/.test(event)) connected = false;
  }
  return connected ? lease : undefined;
}

async function privateDirectory(path: string, signal: AbortSignal): Promise<void> {
  if (process.platform === 'win32') {
    const existing = await lstat(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing && !existing.isDirectory()) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
    await inspectWindowsProfile(path, 'directory', signal);
    return;
  }
  try { await mkdir(path, { mode: 0o700 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const info = await lstat(path);
  if (!info.isDirectory() || !isPrivateOnPosix(info)) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
}

function isPrivateOnPosix(info: { mode: number; uid: number }): boolean {
  return (info.mode & 0o077) === 0 && info.uid === process.getuid?.();
}

// Letta's interactive CLI reports errors as text. Keep only known categories
// from the pinned CLI; provider messages can contain URLs or credentials.
function classifyListenerError(line: string): LettaListenerFailure | undefined {
  const text = line.trim().replace(/^(?:\[[\d:.]+\]|✗)\s+/, '');
  if (/^(?:OAuth login failed:|Error: LETTA_API_KEY not found$)/.test(text)) return 'sign-in-failed';
  if (text.startsWith('Re-registration failed:')) return 'cloud-registration-failed';
  if (text.startsWith('Failed to start listener:')) {
    const detail = text.slice('Failed to start listener:'.length).trimStart();
    if (/^(?:Registration timed out after |Network error:|HTTP \d{3}\b|Server returned (?:non-JSON|unexpected) |Invalid organization (?:command|file) policy\b)/.test(detail)) {
      return 'cloud-registration-failed';
    }
    return 'cloud-startup-failed';
  }
  if (text === 'Disconnected.') return 'cloud-connection-lost';
}

const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

async function readPrivateFile(path: string, maxBytes: number, signal: AbortSignal): Promise<string> {
  if (process.platform === 'win32') {
    const info = await lstat(path);
    if (!info.isFile() || info.size > maxBytes) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
    const value = await inspectWindowsProfile(path, 'file', signal);
    if (Buffer.byteLength(value) > maxBytes) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
    return value;
  }
  const file = await open(path, readFlags);
  try {
    const info = await file.stat();
    if (!info.isFile() || !isPrivateOnPosix(info) || info.size > maxBytes) throw Error('LETTA_REMOTE_PROFILE_NOT_PRIVATE');
    const bytes = Buffer.alloc(info.size);
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    return bytes.toString('utf8', 0, bytesRead);
  } finally { await file.close(); }
}

async function profile(root: string, owner: string, signal: AbortSignal): Promise<{ directory: string; deviceId: string }> {
  if (!/^[0-9a-f]{64}$/.test(owner)) throw Error('LETTA_REMOTE_OWNER_INVALID');
  await privateDirectory(root, signal);
  const path = join(root, owner);
  await privateDirectory(path, signal);
  const directory = await realpath(path);
  const identity = join(directory, 'device-id');
  try { await writeFile(identity, randomUUID(), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const deviceId = await readPrivateFile(identity, 36, signal);
  if (!uuid.test(deviceId)) throw Error('LETTA_REMOTE_DEVICE_ID_INVALID');
  return { directory, deviceId };
}

async function leaseFromLog(path: string): Promise<string | undefined> {
  const before = await lstat(path);
  if (!before.isFile()) return;
  const file = await open(path, readFlags);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || before.dev !== stat.dev || before.ino !== stat.ino) throw Error('LETTA_REMOTE_LOG_CHANGED');
    const tail = Buffer.alloc(Math.min(64 * 1024, stat.size));
    const { bytesRead } = await file.read(tail, 0, tail.length, stat.size - tail.length);
    return confirmedListenerLease(tail.toString('utf8', 0, bytesRead));
  } finally { await file.close(); }
}

type VerifyLease = (input: { apiKey: string; deviceId: string; lease: string; signal: AbortSignal }) => Promise<boolean>;

const verifyCloudLease: VerifyLease = async ({ apiKey, deviceId, lease, signal }) => {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8_000)]);
  const client = new LettaAgentClient({
    backend: 'cloud',
    apiKey,
    apiBaseUrl: LETTA_CLOUD,
    fetch: (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      if (url.origin !== LETTA_CLOUD) throw Error('LETTA_REMOTE_STATUS_ORIGIN_INVALID');
      return fetch(input, { ...init, signal: deadline, redirect: 'error' });
    },
  });
  try {
    const result = await client.computers.get(deviceId);
    return result.deviceId === deviceId && result.connectionId === lease;
  } finally { await client.close(); }
};

// Letta owns OAuth and refresh. Main only uses the current Cloud credential
// for the exact-device verification GET, never credentials for other servers.
async function readListenerAccessToken(home: string, signal: AbortSignal): Promise<string | undefined> {
  const path = join(home, '.letta', 'settings.json');
  let contents: string;
  if (process.platform === 'win32') {
    const info = await lstat(path);
    if (!info.isFile() || info.size > 256 * 1024) return;
    contents = await readWindowsLettaSettings(home, signal);
  } else contents = await readPrivateFile(path, 256 * 1024, signal);
  const settings = JSON.parse(contents);
  const server: unknown = settings?.env?.LETTA_BASE_URL;
  if (server !== undefined && (typeof server !== 'string' || server.trim().replace(/\/+$/, '') !== LETTA_CLOUD)) return;
  const token: unknown = settings?.env?.LETTA_API_KEY;
  if (typeof token === 'string' && /^[\x21-\x7e]{1,8192}$/.test(token)) return token;
}

export async function launchBundledLettaListener(
  options: { cli: string; dataRoot: string; userHome: string; veraModPackage?: string; executable?: string; verifyLease?: VerifyLease },
  target: LettaRemoteTarget,
  signal: AbortSignal,
  signIn: (update: LettaSignInUpdate) => void,
): Promise<OwnedLettaListener> {
  if (!validLettaRemoteName(target.name)) throw Error('LETTA_REMOTE_NAME_INVALID');
  if (!isAbsolute(options.userHome)) throw Error('LETTA_REMOTE_USER_HOME_INVALID');
  const home = await realpath(options.userHome);
  const { directory: stateDirectory, deviceId } = await profile(options.dataRoot, target.owner, signal);
  signal.throwIfAborted();
  const executable = options.executable ?? process.execPath;
  const env = lettaListenerEnvironment(home, deviceId, process.env);
  if (options.veraModPackage) {
    await ensureBundledVeraMod({ executable, cli: options.cli, packageDirectory: options.veraModPackage, cwd: stateDirectory, env, signal });
  }
  const skills = await installedLettaSkills(home);
  signal.throwIfAborted();
  const child = spawn(executable, [shellEntry, options.cli, 'server', `--computer-name=${target.name}`, ...(skills ? ['--skills', skills] : [])], {
    // Remote commands without an explicit workspace start in the user's home;
    // the owner-bound device identity stays in Cowork's private state directory.
    cwd: home,
    env,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  let log: string | undefined;
  let partial = '';
  let expectingUserCode = false;
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
    const lines = (partial + chunk).split('\n');
    partial = (lines.pop() ?? '').slice(-4096);
    for (const line of lines) {
      // Surface only the human-entered device code, never raw CLI output,
      // URLs, device tokens, or other credentials.
      const text = line.trim();
      if (text === 'No API key found. Starting OAuth login...') {
        expectingUserCode = true;
        signIn({ status: 'pending' });
      } else if (expectingUserCode && text.startsWith('Your code:')) {
        const userCode = /^Your code: ([A-Z0-9]{4}-[A-Z0-9]{4})$/.exec(text)?.[1];
        if (userCode) {
          expectingUserCode = false;
          signIn({ status: 'pending', userCode });
        }
      } else if (text === 'Authenticated successfully.') {
        expectingUserCode = false;
        signIn({ status: 'complete' });
      }
      if (!log && line.startsWith('Log file: ')) {
        const path = line.slice('Log file: '.length).trim();
        if (isAbsolute(path) && !relative(join(home, '.letta', 'logs', 'remote'), dirname(path)) && /^[\w.-]+\.log$/.test(basename(path))) log = path;
      }
    }
  });
  let failure: LettaListenerFailure | undefined;
  let stderrPrefix = '';
  const stderr = child.stderr;
  const stderrDrained = new Promise<void>(resolve => {
    if (!stderr) { resolve(); return; }
    stderr.once('end', resolve);
    stderr.once('close', resolve);
    stderr.once('error', resolve);
  });
  stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    // Keep only a bounded prefix of a partial line, never a suffix that could
    // make part of an unrelated long line look like a real error marker.
    const lines = (stderrPrefix + chunk).split('\n');
    stderrPrefix = (lines.pop() ?? '').slice(0, 512);
    for (const line of lines) failure = classifyListenerError(line) ?? failure;
  });
  const exited = new Promise<LettaListenerFailure | void>(resolve => {
    child.on('error', () => { if (!child.pid) resolve('spawn-failed'); });
    // 'exit' may arrive before the last stderr chunk. Wait for that stream,
    // not the child's 'close' event, which also depends on IPC teardown.
    child.once('exit', code => {
      if (code === 0) { resolve(); return; }
      void stderrDrained.then(() => resolve(classifyListenerError(stderrPrefix) ?? failure));
    });
  });
  let stopping = false;
  return {
    exited,
    stop: () => {
      if (stopping) return true;
      if (!child.connected) return false;
      try { child.disconnect(); stopping = true; return true; } catch { return false; }
    },
    async probe(probeSignal): Promise<LettaListenerProbe> {
      probeSignal.throwIfAborted();
      if (!log) return 'listener-not-ready';
      let lease: string | undefined;
      try { lease = await leaseFromLog(log); }
      catch { return 'listener-log-unavailable'; }
      if (!lease) return 'listener-not-ready';
      let apiKey: string | undefined;
      try { apiKey = await readListenerAccessToken(home, probeSignal); }
      catch (error) {
        probeSignal.throwIfAborted();
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'credentials-missing';
        if (error instanceof Error && error.message === 'LETTA_REMOTE_PROFILE_NOT_PRIVATE') return 'credentials-not-private';
        return 'credentials-unreadable';
      }
      probeSignal.throwIfAborted();
      if (!apiKey) return 'credentials-missing';
      try {
        if (!await (options.verifyLease ?? verifyCloudLease)({ apiKey, deviceId, lease, signal: probeSignal })) return 'cloud-lease-unconfirmed';
      } catch (error) {
        probeSignal.throwIfAborted();
        const status = (error as { status?: number } | null)?.status;
        if (status === 401 || status === 403) return 'cloud-auth-rejected';
        if (status === 404) return 'cloud-lease-unconfirmed';
        return 'cloud-check-failed';
      }
      probeSignal.throwIfAborted();
      try { return await leaseFromLog(log) === lease ? 'online' : 'cloud-lease-unconfirmed'; }
      catch { return 'listener-log-unavailable'; }
    },
  };
}
