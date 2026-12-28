import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { promises as fs, existsSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import { homedir, tmpdir, userInfo } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { snapshotCodexWorker } from './native-codex-worker.cjs';
import { workerProgressDecoder } from './worker-progress-router.js';
import type { WorkerActivityPacket } from '../../../shared/worker-activity.js';
import type { CodexWorkerSettings } from '../../../shared/codex-worker.js';

import { nativeRelayAuthorization } from './native-git-auth.js';
import { fetchNativeGit } from './native-git-retry.js';
import { assertNativeMemoryPrepared } from './native-memory.js';
import { snapshotNativeRuntimeEnv } from './native-runtime-env.js';

import type { Socket } from 'node:net';

const require = createRequire(import.meta.url);
export interface NativeProviderConfig {
  source?: 'local' | 'vera';
  baseURL: string;
  apiKey: string;
  defaultHeaders?: Record<string, string>;
  fetch?: typeof fetch;
}
export interface DesktopNativeOptions {
  agentId: string;
  conversationId: string;
  cwd: string;
  provider: NativeProviderConfig;
  assertCurrent(): void;
  authorizeCancellation?: (agentId: string, runIds: readonly string[]) => boolean;
  awaitRelayScope?: (method: string, path: string, signal: AbortSignal) => Promise<void>;
  authorizeRelayRequest?: (method: string, path: string, bytes: Buffer) => void;
  beforeChildCreate?: (path: string, bytes: Buffer) => {
    create?: (signal: AbortSignal) => Promise<{ child: unknown; grant: string }>;
    record(child: unknown, signal: AbortSignal, grant?: string): Promise<void>;
  } | undefined;
  childToolRequest?: (value: unknown, signal: AbortSignal) => Promise<unknown>;
  signal: AbortSignal;
  executablePath?: string;
  cliPath?: string;
  profileRoot?: string;
  memoryEnabled?: boolean;
  runtimeEnv?: Readonly<Record<string, string>>;
  codexWorker?: Readonly<CodexWorkerSettings>;
  onWorkerPacket?: (packet: WorkerActivityPacket) => void;
  onWorkerProgressClosed?: () => void;
}
export interface DesktopNativeBinding {
  url: string;
  authToken: string;
  secretValues?: readonly string[];
  memoryDirectory?: string | null;
  close(): Promise<void>;
  isAlive?(): boolean;
  poolReused?: boolean;
  release?(verified: boolean, clientClosed?: boolean): Promise<void>;
  /** Transfer a verified idle pool lease to a fresh turn on the same runtime. */
  rebindTurn?(request: import('./desktop-app-server-pool.js').DesktopPoolRequest): void;
  /** Revoke this lease and isolate the next local session, without Stop proof. */
  detach?(): void;
  observeWorkerCall?(toolCallId: string, clientRunId: string): void;
}

const relayRejectionCodes = new Set([
  'SDK_ACCOUNT_SCOPE_CHANGED',
  'SDK_INPUT_OWNERSHIP_MIXED',
  'SDK_NEW_MODEL_INPUT_AFTER_STOP_DENIED',
  'SDK_POOL_INPUT_NOT_REGISTERED',
  'SDK_WARM_RELAY_INPUT_UNCORRELATED',
  'SDK_POOL_MODEL_AFTER_TERMINAL_DENIED',
  'SDK_POOL_MODEL_LEASE_RELEASED',
  'SDK_POOL_MODEL_SCOPE_UNVERIFIED',
  'SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH',
  'SDK_POOL_NATIVE_CHILD_NOT_ACTIVE',
  'SDK_POOL_NATIVE_CHILD_OWNERSHIP_CONFLICT',
  'SDK_POOL_NATIVE_CHILD_NOT_REGISTERED',
  'SDK_RELAY_PATH_INVALID',
  'SDK_RELAY_READER_CLOSED',
  'SDK_RELAY_REDIRECT_DENIED',
  'SDK_RELAY_REQUEST_TOO_LARGE',
  'SDK_RELAY_TARGET_INVALID',
  'SDK_UNOWNED_CANCELLATION_DENIED',
]);
const relayTransportCodes = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function relayFailureCode(error: unknown): string {
  if (!(error instanceof Error)) return 'UNCLASSIFIED';
  if (relayRejectionCodes.has(error.message)) return error.message;
  if (error.name === 'AbortError') return 'ABORTED';
  if (error instanceof URIError) return 'INVALID_URI';
  if (error instanceof SyntaxError) return 'INVALID_JSON';
  for (const candidate of [error, error.cause]) {
    if (!(candidate instanceof Error)) continue;
    const code = (candidate as NodeJS.ErrnoException).code;
    if (typeof code === 'string' && relayTransportCodes.has(code)) return code;
  }
  return 'UNCLASSIFIED';
}

function relayRequestKind(method: string, path: string): string {
  if (/\/cancel$/.test(path)) return 'cancel';
  if (method === 'POST' && /\/(?:messages(?:\/(?:stream|async))?|generate)$/.test(path))
    return 'model_input';
  if (method === 'POST' && /\/conversations\/[^/]+\/fork$/.test(path))
    return 'conversation_fork';
  if (/^\/(?:v1\/)?git\//.test(path)) return 'memory_git';
  return 'other';
}

function listen(server: ReturnType<typeof createServer>): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as { port: number }).port));
  });
}
export function resolveNativeCli(path = require.resolve('@letta-ai/letta-code')): string {
  const unpacked = path.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1');
  return unpacked !== path && existsSync(unpacked) ? unpacked : path;
}
export function desktopNativeEnvironment(
  profileHome: string,
  providerURL: string,
  token: string,
  memoryEnabled = false,
  runtimeEnv: Readonly<Record<string, string>> = {},
  userHome = profileHome,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of [
    'PATH',
    'Path',
    'SystemRoot',
    'WINDIR',
    'TMPDIR',
    'TMP',
    'TEMP',
    'LANG',
    'LC_ALL',
    'SSL_CERT_FILE',
    'SSL_CERT_DIR',
    'NODE_EXTRA_CA_CERTS',
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const scopedRuntime = snapshotNativeRuntimeEnv(runtimeEnv);
  return {
    ...env,
    ...scopedRuntime,
    HOME: userHome,
    USERPROFILE: userHome,
    LETTA_CONFIG_DIR: join(profileHome, '.letta'),
    // Moving HOME must not make managed Git pick up user credential helpers or
    // URL rewrites from the login home. Keep the prior private global config.
    ...(userHome !== profileHome ? { GIT_CONFIG_GLOBAL: join(profileHome, '.gitconfig') } : {}),
    ELECTRON_RUN_AS_NODE: '1',
    LETTA_DISABLE_CRON_SCHEDULER: '1',
    COWORK_NATIVE_CHILD_TOOLS: '1',
    COWORK_RUNTIME_SECRET_NAMES: Object.keys(scopedRuntime).join(','),
    LETTA_BASE_URL: providerURL,
    // Keep Git origins independent of the native host's ephemeral port.
    // Letta Code rewrites Git traffic to the relay, where its local token is valid.
    LETTA_MEMFS_BASE_URL: 'https://api.letta.com',
    LETTA_MEMFS_GIT_PROXY_BASE_URL: providerURL,
    ...(memoryEnabled ? { VERA_MANAGED_MEMFS_PRESERVE: '1' } : {}),
    LETTA_API_KEY: token,
  };
}
export function processGroupHasLiveMembers(output: string, group: number): boolean {
  const rows = output.trim().split(/\r?\n/).filter(Boolean);
  if (!rows.length) throw Error('SDK_NATIVE_GROUP_INSPECTION_EMPTY');
  let live = false;
  for (const row of rows) {
    const match = /^\s*\d+\s+(\d+)\s+(\S+)\s*$/.exec(row);
    if (!match) throw Error('SDK_NATIVE_GROUP_INSPECTION_INVALID');
    if (Number(match[1]) === group && !match[2].startsWith('Z')) live = true;
  }
  return live;
}
type NativeGroupState = 'alive' | 'gone' | 'unverified';
function groupState(pid: number): NativeGroupState {
  try {
    process.kill(-pid, 0);
    return 'alive';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return 'gone';
    if ((error as NodeJS.ErrnoException).code === 'EPERM') {
      const result = spawnSync('/bin/ps', ['-axo', 'pid=,pgid=,stat='], {
        encoding: 'utf8',
        timeout: 1000,
        maxBuffer: 2 * 1024 * 1024,
      });
      if (!result.error && result.status === 0 && !processGroupHasLiveMembers(result.stdout, pid))
        return 'gone';
      return 'unverified';
    }
    throw Error('SDK_NATIVE_GROUP_PROBE_FAILED: ' + (error as NodeJS.ErrnoException).code);
  }
}
/** Observe teardown after a delivered signal. A denied probe is neither stop
 * proof nor permission to escalate; wait boundedly for independent evidence. */
export async function waitForNativeGroup(
  probe: () => NativeGroupState,
  timeout: number,
): Promise<NativeGroupState> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const state = probe();
    if (state === 'gone' || Date.now() >= deadline) return state;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
async function terminate(child: ChildProcess, exited: Promise<void>): Promise<void> {
  if (!child.pid) {
    await exited;
    return;
  }
  const pid = child.pid;
  if (process.platform === 'win32') {
    await new Promise<void>((resolve, reject) => {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.once('error', reject);
      killer.once('exit', (code) =>
        code === 0 ? resolve() : reject(Error('SDK_NATIVE_TREE_CLEANUP_UNVERIFIED')),
      );
    });
    await exited;
    return;
  }
  const signal = (name: NodeJS.Signals) => {
    try {
      process.kill(-pid, name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH')
        throw Error('SDK_NATIVE_GROUP_SIGNAL_FAILED: ' + (error as NodeJS.ErrnoException).code);
    }
  };
  signal('SIGTERM');
  let state = await waitForNativeGroup(() => groupState(pid), 1500);
  if (state === 'unverified') throw Error('SDK_NATIVE_TREE_CLEANUP_UNVERIFIED');
  if (state === 'alive') {
    signal('SIGKILL');
    state = await waitForNativeGroup(() => groupState(pid), 1500);
  }
  if (state !== 'gone') throw Error('SDK_NATIVE_TREE_CLEANUP_UNVERIFIED');
  await exited;
}
/** Main-owned fixed-origin relay keeps provider keys/token rotation out of the
 * native child and renderer. No request changes identity or selects a backend. */
export async function startDesktopAppServer(
  options: DesktopNativeOptions,
): Promise<DesktopNativeBinding> {
  options.assertCurrent();
  options.signal.throwIfAborted();
  const runtimeEnv = snapshotNativeRuntimeEnv(options.runtimeEnv);
  const base = new URL(options.provider.baseURL);
  if (
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !['https:', 'http:'].includes(base.protocol)
  )
    throw Error('SDK_PROVIDER_SCOPE_INVALID');
  base.pathname = base.pathname.replace(/\/$/, '').replace(/\/v1$/, '') + '/v1/';
  const memoryEnabled = options.memoryEnabled === true;
  // All production hosts need the verified worker hook, even with memory off.
  // Explicit fixture CLIs remain a trusted test-only port.
  if (memoryEnabled || !options.cliPath) await assertNativeMemoryPrepared(resolveNativeCli(options.cliPath));
  // Resolve the real login home without trusting an inherited HOME override.
  // Scratch, cleanup and memory paths below must never refer to that home.
  const loginHome = process.platform === 'darwin' ? userInfo().homedir : undefined;
  if (loginHome !== undefined && !isAbsolute(loginHome)) throw Error('SDK_NATIVE_LOGIN_HOME_INVALID');
  const root = options.profileRoot ?? (memoryEnabled ? join(homedir(), '.letta', 'cowork-native') : tmpdir());
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const profileHome = await fs.mkdtemp(join(root, 'cowork-sdk-'));
  await fs.chmod(profileHome, 0o700);
  const relayToken = randomBytes(32).toString('hex');
  const authToken = randomBytes(32).toString('hex');
  const sockets = new Set<Socket>();
  const upstreams = new Set<AbortController>();
  let child: ChildProcess | undefined;
  let exited: Promise<void> = Promise.resolve();
  let stopping: Promise<void> | undefined;
  let closed = false;
  const relay = createServer(async (req, res: ServerResponse) => {
    const ctrl = new AbortController();
    const method = req.method ?? 'GET';
    let phase = 'request_validation';
    let requestKind = 'other';
    upstreams.add(ctrl);
    res.once('close', () => {
      if (!res.writableEnded) ctrl.abort();
    });
    try {
      const raw = req.url ?? '/';
      const path = raw.split('?')[0];
      requestKind = relayRequestKind(method, path);
      const gitAgent = /^\/(?:v1\/)?git\/([^/]+)(?:\/|$)/.exec(path);
      const upstreamAuthorization = nativeRelayAuthorization(req.headers.authorization, raw, relayToken, options.provider.apiKey, options.agentId, memoryEnabled);
      if (closed || !upstreamAuthorization || (gitAgent && (!memoryEnabled || gitAgent[1] !== options.agentId))) {
        res.writeHead(403).end();
        return;
      }
      options.assertCurrent();
      if (path === '/_cowork/child-tool') {
        if (method !== 'POST' || !options.childToolRequest || req.headers.authorization !== `Bearer ${relayToken}`) {
          res.writeHead(403).end();
          return;
        }
        let bytes = 0;
        const parts: Buffer[] = [];
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) throw Error('SDK_RELAY_REQUEST_TOO_LARGE');
          parts.push(Buffer.from(chunk));
        }
        const result = await options.childToolRequest(JSON.parse(Buffer.concat(parts).toString('utf8')), ctrl.signal);
        ctrl.signal.throwIfAborted();
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(result));
        return;
      }
      const decoded = decodeURIComponent(path);
      if (
        !path.startsWith('/') ||
        path.startsWith('//') ||
        decoded.includes('..') ||
        decoded.includes('\\') ||
        /%2e|%2f|%5c/i.test(decoded)
      )
        throw Error('SDK_RELAY_PATH_INVALID');
      const relative = raw.replace(/^\/v1(?:\/|(?=\?))/, '').replace(/^\//, '');
      const target = new URL(relative, base);
      if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname))
        throw Error('SDK_RELAY_TARGET_INVALID');
      phase = 'request_body';
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const data of req) {
        size += data.length;
        if (size > 32 * 1024 * 1024) throw Error('SDK_RELAY_REQUEST_TOO_LARGE');
        chunks.push(Buffer.from(data));
      }
      phase = 'admission';
      if (options.awaitRelayScope) await options.awaitRelayScope(method, target.pathname, ctrl.signal);
      ctrl.signal.throwIfAborted();
      if (options.authorizeRelayRequest) options.authorizeRelayRequest(method, target.pathname, Buffer.concat(chunks));
      const registerChild = method === 'POST' && options.beforeChildCreate &&
        /\/conversations\/(?:ephemeral|[^/]+\/fork)$/.test(target.pathname)
        ? options.beforeChildCreate(target.pathname, Buffer.concat(chunks)) : undefined;
      if (registerChild?.create) {
        // The server creates the child and binds its grant in the same request.
        // Only the provider receipt is visible to the native process.
        const created = await registerChild.create(ctrl.signal);
        await registerChild.record(created.child, ctrl.signal, created.grant);
        options.assertCurrent();
        ctrl.signal.throwIfAborted();
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(created.child));
        return;
      }
      if (!options.authorizeRelayRequest && req.method === 'POST' && /\/messages$/.test(target.pathname) && options.signal.aborted)
        throw Error('SDK_NEW_MODEL_INPUT_AFTER_STOP_DENIED');
      if (!options.authorizeRelayRequest && /\/cancel$/.test(target.pathname)) {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        const agentMatch = /\/agents\/([^/]+)\/messages\/cancel$/.exec(target.pathname);
        const runMatch = /\/runs\/([^/]+)\/cancel$/.exec(target.pathname);
        const ids = runMatch ? [runMatch[1]] : body.run_ids;
        if (
          (!agentMatch && !runMatch) ||
          !Array.isArray(ids) ||
          !ids.length ||
          ids.some((id) => typeof id !== 'string') ||
          (!runMatch && Object.keys(body).some((key) => key !== 'run_ids')) ||
          !options.authorizeCancellation?.(agentMatch?.[1] ?? options.agentId, ids)
        )
          throw Error('SDK_UNOWNED_CANCELLATION_DENIED');
      }
      const headers = new Headers(options.provider.defaultHeaders);
      headers.set('Authorization', upstreamAuthorization);
      for (const key of [
        'accept',
        'content-type',
        'x-letta-response-state',
        'x-letta-request-id',
        'git-protocol',
      ]) {
        const value = req.headers[key];
        if (typeof value === 'string') headers.set(key, value);
      }
      phase = 'upstream_fetch';
      const body = size ? Buffer.concat(chunks, size) : undefined;
      const request = () => {
        ctrl.signal.throwIfAborted();
        options.assertCurrent();
        return (options.provider.fetch ?? fetch)(target, {
          method, headers, body, signal: ctrl.signal, redirect: 'manual',
        });
      };
      const response = await (requestKind === 'memory_git'
        ? fetchNativeGit(target, method, ctrl.signal, request)
        : request());
      phase = 'upstream_response';
      options.assertCurrent();
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        throw Error('SDK_RELAY_REDIRECT_DENIED');
      }
      const out: Record<string, string> = {};
      for (const key of ['content-type', 'cache-control']) {
        const value = response.headers.get(key);
        if (value) out[key] = value;
      }
      if (requestKind === 'memory_git' && response.status === 429) {
        const retryAfter = response.headers.get('retry-after');
        if (retryAfter) out['retry-after'] = retryAfter;
        console.warn('[sdk-provider-relay] ' + JSON.stringify({
          event: 'upstream_rate_limited', requestKind, status: response.status,
        }));
      }
      if (registerChild && response.ok) {
        // Record the exact provider receipt before the launcher can start a
        // subprocess or select its first tool catalog.
        const reader = response.body?.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          if (reader) for (;;) {
            const item = await reader.read();
            if (item.done) break;
            size += item.value.length;
            if (size > 1024 * 1024) throw Error('SDK_RELAY_REQUEST_TOO_LARGE');
            chunks.push(item.value);
          }
        } finally { await reader?.cancel().catch(() => undefined); }
        const receipt = Buffer.concat(chunks);
        await registerChild.record(JSON.parse(receipt.toString('utf8')), ctrl.signal);
        ctrl.signal.throwIfAborted();
        options.assertCurrent();
        res.writeHead(response.status, out).end(receipt);
        return;
      }
      res.writeHead(response.status, out);
      phase = 'response_stream';
      if (response.body) {
        const reader = response.body.getReader();
        try {
          for (;;) {
            const item = await reader.read();
            if (item.done) break;
            options.assertCurrent();
            if (!res.write(item.value))
              await new Promise<void>((resolve, reject) => {
                res.once('drain', resolve);
                res.once('close', () => reject(Error('SDK_RELAY_READER_CLOSED')));
              });
          }
        } finally {
          await reader.cancel().catch(() => undefined);
        }
      }
      res.end();
    } catch (error) {
      const code = relayFailureCode(error);
      // Do not retry input for a lease that is known to have ended. Keep
      // other rejections unchanged: a new child's scope can still arrive.
      const modelDenied = phase === 'admission' && requestKind === 'model_input' &&
        (code === 'SDK_POOL_MODEL_LEASE_RELEASED' || code === 'SDK_POOL_MODEL_AFTER_TERMINAL_DENIED');
      // Only fixed labels/codes reach logs; URLs, headers, bodies, error text
      // and stacks can contain provider credentials or conversation data.
      console.warn('[sdk-provider-relay] ' + JSON.stringify({
        event: 'relay_failure',
        requestKind,
        phase,
        code,
        responseStarted: res.headersSent,
      }));
      ctrl.abort();
      if (!res.headersSent)
        res
          .writeHead(modelDenied ? 403 : 502, { 'content-type': 'application/json' })
          .end(JSON.stringify({ error: modelDenied ? 'Scoped SDK model input denied.' : 'Scoped SDK provider relay failed.' }));
      else res.destroy();
    } finally {
      upstreams.delete(ctrl);
    }
  });
  relay.on('connection', (socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  const close = (): Promise<void> => {
    if (stopping) return stopping;
    closed = true;
    stopping = (async () => {
      options.signal.removeEventListener('abort', abortStartup);
      try {
        if (child) await terminate(child, exited);
      } finally {
        for (const ctrl of upstreams) ctrl.abort();
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve) => relay.close(() => resolve()));
      }
      // Own fresh scratch only; never an existing user checkout/profile.
      if (!memoryEnabled) await fs.rm(profileHome, { recursive: true, force: true });
      // Native memory and any unpushed edits remain in this private profile.
    })();
    void stopping.catch(() => undefined);
    return stopping;
  };
  const abortStartup = () => {
    void close().catch(() => undefined);
  };
  options.signal.addEventListener('abort', abortStartup, { once: true });
  try {
    const port = await listen(relay);
    options.signal.throwIfAborted();
    options.assertCurrent();
    await fs.mkdir(join(profileHome, '.letta'), { mode: 0o700 });
    const settings = {
      createDefaultAgents: false,
      reflectionTrigger: 'off',
      agents: [{ agentId: options.agentId, baseUrl: `127.0.0.1:${port}`, memfs: memoryEnabled }],
    };
    await fs.writeFile(join(profileHome, '.letta', 'settings.json'), JSON.stringify(settings), {
      mode: 0o600,
      flag: 'wx',
    });
    options.signal.throwIfAborted();
    if (closed) throw Error('SDK_NATIVE_STARTUP_CANCELLED');
    options.assertCurrent();
    child = spawn(
      options.executablePath ?? process.execPath,
      [
        resolveNativeCli(options.cliPath),
        '--backend',
        'api',
        'server',
        '--listen',
        'ws://127.0.0.1:0',
        '--ws-auth',
        'capability-token',
        '--ws-token-sha256',
        createHash('sha256').update(authToken).digest('hex'),
      ],
      {
        cwd: profileHome,
        env: {
          ...desktopNativeEnvironment(profileHome, `http://127.0.0.1:${port}`, relayToken, memoryEnabled, runtimeEnv, loginHome),
          COWORK_RUNTIME_CODEX_MODULE: fileURLToPath(new URL('./native-codex-worker.cjs', import.meta.url))
            .replace(/app\.asar([/\\])/, 'app.asar.unpacked$1'),
          COWORK_RUNTIME_CODEX_CONFIG: JSON.stringify(snapshotCodexWorker(options.codexWorker ?? {
            enabled: false, executablePath: '', codexHome: '', voltaHome: '', acknowledgeFullAccess: false,
          })),
          COWORK_RUNTIME_WORKER_PROGRESS_FD: '3',
        },
        detached: process.platform !== 'win32',
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
      },
    );
    const ownedChild = child;
    const activityPipe = ownedChild.stdio[3] as import('node:stream').Readable | null;
    if (activityPipe) {
      activityPipe.setEncoding('utf8');
      activityPipe.on('data', workerProgressDecoder(value => {
        try { options.onWorkerPacket?.(value as WorkerActivityPacket); } catch { /* Display-only. */ }
      }));
      activityPipe.once('close', () => options.onWorkerProgressClosed?.());
      activityPipe.once('error', () => options.onWorkerProgressClosed?.());
    }
    exited = new Promise<void>((resolve) => {
      ownedChild.once('exit', () => resolve());
      ownedChild.once('error', () => resolve());
    });
    const url = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('SDK_NATIVE_STARTUP_TIMEOUT')), 90000);
      const finish = (value?: string) => {
        clearTimeout(timer);
        if (value) resolve(value);
        else reject(Error('SDK_NATIVE_STARTUP_FAILED'));
      };
      ownedChild.once('exit', () => finish());
      ownedChild.once('error', () => finish());
      ownedChild.stdout?.on('data', (data) => {
        output = (output + String(data)).slice(-16384);
        const match = /(?:^|\n)Listening on\s+(ws:\/\/127\.0\.0\.1:\d+\S*)[ \t]*\n/.exec(output);
        if (match) finish(match[1]);
      });
      ownedChild.stderr?.on('data', () => undefined);
    });
    options.signal.throwIfAborted();
    options.assertCurrent();
    options.signal.removeEventListener('abort', abortStartup);
    return { url, authToken, secretValues: [relayToken, authToken, ...Object.values(runtimeEnv)], memoryDirectory: memoryEnabled ? join(profileHome, '.letta', 'agents', options.agentId, 'memory') : null, close,
      isAlive: () => !closed && Boolean(child?.pid) && child?.exitCode === null && child?.signalCode === null };
  } catch (error) {
    await close();
    throw error;
  }
}
