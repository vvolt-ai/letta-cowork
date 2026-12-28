import { createHash } from 'node:crypto';

import { startDesktopAppServer, type DesktopNativeOptions, type DesktopNativeBinding } from './native-host.js';
import { snapshotNativeRuntimeEnv, nativeRuntimeEnvBoundary } from './native-runtime-env.js';
import { snapshotCodexWorker } from './native-codex-worker.cjs';
import { WorkerProgressRouter } from './worker-progress-router.js';
import type { OwnedWorkerActivity } from '../../../shared/worker-activity.js';

import type { DesktopNativeControls } from '../../libs/runner/sdk/native-controls.js';

export interface DesktopPoolRequest extends DesktopNativeOptions {
  scopeKey: string;
  controls: DesktopNativeControls;
  onWorkerActivity?: (event: OwnedWorkerActivity) => void;
  workerConnectionId?: string;
  createManagedChild?: (mode: 'fork' | 'isolated', args: Record<string, unknown>, signal: AbortSignal) => Promise<{ child: unknown; grant: string }>;
}
interface RuntimeOwner { request: DesktopPoolRequest; released: boolean; reused?: boolean; }
interface Host {
  key: string;
  boundary: string;
  binding: DesktopNativeBinding;
  request: DesktopPoolRequest;
  assertCurrent(): void;
  owners: Map<string, RuntimeOwner>;
  releasedScopes: Map<string, number>;
  fences: Set<string>;
  retired: boolean;
  progress: WorkerProgressRouter;
  draining: boolean;
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const RELEASED_SCOPE_TTL_MS = 90_000;
const MAX_RELEASED_SCOPES = 64;
function providerBase(value: string) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || !['http:', 'https:'].includes(url.protocol)) throw Error('SDK_POOL_PROVIDER_INVALID');
  return url.href.replace(/\/+$/, '').replace(/\/v1$/, '');
}
function desktopActorBoundary(request: DesktopPoolRequest): string {
  if (!request.scopeKey || !request.agentId || !request.conversationId || !request.provider.apiKey) throw Error('SDK_POOL_SCOPE_REQUIRED');
  // Native memory policy and agent identity remain isolated. Old memory-off
  // hosts cannot be reused as memory-enabled hosts; CWD/tools remain per lease.
  return digest([request.scopeKey, providerBase(request.provider.baseURL), request.provider.source ?? 'local',
    request.provider.source === 'vera' ? null : digest(request.provider.apiKey),
    new Headers(request.provider.defaultHeaders).get('x-letta-connection-id'),
    request.agentId, request.memoryEnabled ? 'desktop-native-memfs-preserve-v1' : 'desktop-stateless-memfs-off-v1', '0.34.126']);
}
export function desktopPoolBoundary(request: DesktopPoolRequest): string {
  return digest([desktopActorBoundary(request), nativeRuntimeEnvBoundary(request.runtimeEnv), request.codexWorker ?? null]);
}
function runtimeKey(request: DesktopPoolRequest) {
  return digest([providerBase(request.provider.baseURL), request.agentId, request.conversationId]);
}
async function waitForCaller<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(Error('SDK_POOL_ACQUIRE_CANCELLED'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try { return await Promise.race([work, cancelled]); }
  finally { signal.removeEventListener('abort', abort); }
}

/** All authority comes from trusted main-process leases, never child headers.
 * Readback remains available after a lease's input is stopped, for stop proof. */
export function authorizeDesktopPoolRelay(
  owners: Iterable<RuntimeOwner>, method: string, path: string, bytes: Buffer,
  reserveChild?: (owner: RuntimeOwner, conversationId: string) => boolean,
  wasReleased?: (conversationId: string, agentId?: string) => boolean,
): void {
  const active = [...owners].filter(owner => !owner.released);
  const body = () => bytes.length ? JSON.parse(bytes.toString('utf8')) as Record<string, any> : {};
  if (/\/cancel$/.test(path)) {
    const data = body();
    const agent = /\/agents\/([^/]+)\/messages\/cancel$/.exec(path);
    const run = /\/runs\/([^/]+)\/cancel$/.exec(path);
    const ids = run ? [run[1]] : data.run_ids;
    if ((!agent && !run) || method !== 'POST' || !Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string') || (!run && Object.keys(data).some(key => key !== 'run_ids'))) throw Error('SDK_UNOWNED_CANCELLATION_DENIED');
    const matches = active.filter(({request}) => {
      if (agent && request.agentId !== agent[1]) return false;
      return ids.every(id => request.controls.ownedRuns.has(id));
    });
    if (matches.length !== 1) throw Error('SDK_UNOWNED_CANCELLATION_DENIED');
    const request = matches[0].request;
    request.assertCurrent();
    request.controls.assertExclusive();
    if (!request.authorizeCancellation?.(request.agentId, ids)) throw Error('SDK_UNOWNED_CANCELLATION_DENIED');
    return;
  }
  if (method === 'POST' && /\/(?:messages(?:\/(?:stream|async))?|generate)$/.test(path)) {
    const data = body();
    const conversation = /\/conversations\/([^/]+)\/messages(?:\/(?:stream|async))?$/.exec(path)?.[1];
    const agent = /\/agents\/([^/]+)\/(?:messages(?:\/(?:stream|async))?|generate)$/.exec(path)?.[1];
    const cid = conversation ?? data.conversation_id;
    const matches = active.filter(({request}) => request.conversationId === cid && (!agent || request.agentId === agent));
    // Native children are announced on the authenticated App Server
    // connection, not by this request. Only that exact conversation may send
    // input; the parent finishing normally does not end the child's lease.
    if (reserveChild && typeof cid === 'string') {
      const parents = active.filter(({request}) => request.controls.hasNativeChild(cid));
      if (parents.length) {
        if (parents.length !== 1 || matches.length) throw Error('SDK_POOL_NATIVE_CHILD_OWNERSHIP_CONFLICT');
        if (!conversation || !/\/messages$/.test(path)) throw Error('SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH');
        const owner = parents[0], request = owner.request;
        const child = request.controls.nativeChildInputScope(conversation);
        if (!child) throw Error('SDK_POOL_NATIVE_CHILD_NOT_ACTIVE');
        if ((data.agent_id !== undefined && data.agent_id !== child.agentId) ||
            (data.conversation_id !== undefined && data.conversation_id !== conversation))
          throw Error('SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH');
        request.assertCurrent();
        request.signal.throwIfAborted();
        request.controls.assertExclusive();
        if (!reserveChild(owner, conversation)) throw Error('SDK_POOL_NATIVE_CHILD_OWNERSHIP_CONFLICT');
        request.controls.markNativeChildInput(conversation);
        return;
      }
    }
    if ((conversation || agent) && typeof cid === 'string' && !matches.length && wasReleased?.(cid, agent))
      throw Error('SDK_POOL_MODEL_LEASE_RELEASED');
    if (reserveChild && conversation && !matches.length && active.some(({request}) => request.controls.hasPendingNativeChild))
      throw Error('SDK_POOL_NATIVE_CHILD_NOT_REGISTERED');
    if ((!conversation && !agent) || matches.length !== 1) throw Error('SDK_POOL_MODEL_SCOPE_UNVERIFIED');
    const request = matches[0].request;
    request.assertCurrent();
    request.signal.throwIfAborted();
    request.controls.assertExclusive();
    if (!request.controls.hasSubmitted) throw Error('SDK_POOL_INPUT_NOT_REGISTERED');
    if (request.controls.hasTerminalProof()) throw Error('SDK_POOL_MODEL_AFTER_TERMINAL_DENIED');
    if (matches[0].reused) request.controls.authorizeReusedRelayInput(data);
  }
}

/** Persistent local hosts. A lease/client closing never terminates a neighbour. */
export class DesktopAppServerPool {
  private readonly hosts = new Map<string, Host>();
  private readonly starting = new Map<string, Promise<Host>>();
  private readonly startupControllers = new Map<string, AbortController>();
  private readonly terminating = new Map<string, Promise<void>>();
  private readonly runtimeOwners = new Map<string, RuntimeOwner>();
  private hostSequence = 0;
  private closed = false;
  private admission = true;
  constructor(
    private readonly launch: (options: DesktopNativeOptions) => Promise<DesktopNativeBinding> = startDesktopAppServer,
    private readonly maxHosts = 16,
  ) {
    if (!Number.isInteger(maxHosts) || maxHosts < 1 || maxHosts > 16) throw Error('SDK_POOL_CAPACITY_INVALID');
  }
  get hostCount() { return this.hosts.size; }
  get leaseCount() { return [...this.hosts.values()].reduce((n, host) => n + host.owners.size, 0); }
  suspendAdmission() { this.admission = false; }
  resumeAdmission() { if (!this.closed) this.admission = true; }
  async pruneIdleInvalid(): Promise<void> {
    for (const host of this.hosts.values()) {
      try { host.assertCurrent(); } catch { host.retired = true; }
      if (host.draining) {
        if (!host.owners.size && !host.fences.size) void this.retire(host);
      } else if (host.binding.isAlive?.() === false || (host.retired && !host.owners.size && !host.fences.size)) await this.retire(host);
    }
  }
  private retire(host: Host): Promise<void> {
    const previous = this.terminating.get(host.key);
    if (previous) return previous;
    host.retired = true;
    const work = Promise.resolve().then(() => host.binding.close()).then(() => {
      host.progress.close();
      if (this.hosts.get(host.key) === host) this.hosts.delete(host.key);
      this.terminating.delete(host.key);
    });
    this.terminating.set(host.key, work);
    void work.catch(() => undefined); // Failed tree proof keeps boundary/capacity fenced.
    return work;
  }
  async acquire(request: DesktopPoolRequest): Promise<DesktopNativeBinding> {
    if (this.closed || !this.admission) throw Error('SDK_POOL_CLOSED');
    request.signal.throwIfAborted(); request.assertCurrent();
    request = {...request, runtimeEnv: snapshotNativeRuntimeEnv(request.runtimeEnv)};
    if (request.codexWorker) request = { ...request, codexWorker: snapshotCodexWorker(request.codexWorker) };
    const boundary = desktopPoolBoundary(request), runtime = runtimeKey(request);
    if (this.runtimeOwners.has(runtime)) throw Error('SDK_RUNTIME_ALREADY_OWNED');
    const owner: RuntimeOwner = {request, released: false};
    this.runtimeOwners.set(runtime, owner);
    try {
      // A failed retirement retains its host/capacity fence, not a global
      // outage for unrelated healthy boundaries.
      await this.pruneIdleInvalid().catch(() => undefined);
      // Retire only idle older snapshots for this exact actor/agent boundary.
      // Active turns retain their snapshot and all existing cancellation fences.
      for (const host of this.hosts.values()) {
        if (!host.draining && host.boundary !== boundary && !host.owners.size && !host.fences.size &&
            desktopActorBoundary(host.request) === desktopActorBoundary(request))
          await waitForCaller(this.retire(host), request.signal);
      }
      request.signal.throwIfAborted(); request.assertCurrent();
      if (this.closed || !this.admission) throw Error('SDK_POOL_CLOSED');
      let host = [...this.hosts.values()].find(candidate => candidate.boundary === boundary && !candidate.draining);
      const reused = Boolean(host);
      if (host?.retired || host?.binding.isAlive?.() === false) throw Error('SDK_POOL_BOUNDARY_UNAVAILABLE');
      if (!host) {
        let startup = this.starting.get(boundary);
        if (!startup) {
          if (this.hosts.size + this.starting.size >= this.maxHosts) throw Error('SDK_POOL_CAPACITY');
          const key = `${boundary}:${++this.hostSequence}`;
          const controller = new AbortController();
          this.startupControllers.set(boundary, controller);
          const owners = new Map<string, RuntimeOwner>();
          const releasedScopes = new Map<string, number>();
          const progress = new WorkerProgressRouter();
          startup = Promise.resolve().then(() => this.launch({...request, signal: controller.signal,
            onWorkerPacket: packet => progress.receive(packet),
            onWorkerProgressClosed: () => progress.close(),
            childToolRequest: async (value, signal) => {
              const data = value as { parentConversationId?: string; parentAgentId?: string } | null;
              const matches = [...owners.values()].filter(owner => !owner.released &&
                owner.request.conversationId === data?.parentConversationId && owner.request.agentId === data?.parentAgentId);
              if (matches.length !== 1) throw Error('SDK_CHILD_TOOL_SCOPE_UNVERIFIED');
              const { request: active } = matches[0];
              const scopedSignal = AbortSignal.any([signal, active.signal]);
              scopedSignal.throwIfAborted();
              active.assertCurrent();
              return active.controls.nativeChildToolRequest(value, scopedSignal);
            },
            beforeChildCreate: (path, bytes) => {
              const fork = /\/conversations\/([^/]+)\/fork$/.exec(path)?.[1];
              const data = JSON.parse(bytes.toString('utf8'));
              if (data.is_subagent !== true) return;
              const matches = [...owners.values()].filter(owner => !owner.released && !owner.request.signal.aborted &&
                (fork ? owner.request.conversationId === fork : owner.request.agentId === data.parent_agent_id))
                .flatMap(owner => owner.request.controls.pendingChildCreations(fork ? 'fork' : 'isolated').map(call => ({ owner, call })));
              if (matches.length !== 1) throw Error('SDK_CHILD_CREATION_UNVERIFIED');
              const { owner, call } = matches[0];
              owner.request.assertCurrent();
              owner.request.controls.assertExclusive();
              call.creating = true;
              const record = async (child: unknown, signal: AbortSignal, grant?: string) => {
                const active = AbortSignal.any([signal, owner.request.signal]);
                active.throwIfAborted();
                owner.request.assertCurrent();
                const cid = child && typeof child === 'object' && Reflect.get(child, 'id');
                if (typeof cid !== 'string' || owner.released || releasedScopes.has(cid) ||
                    this.runtimeOwners.has(runtimeKey({ ...owner.request, conversationId: cid })))
                  throw Error('SDK_CHILD_CREATION_UNVERIFIED');
                if (owner.request.createManagedChild && !grant) throw Error('SDK_CHILD_VERA_GRANT_MISSING');
                await owner.request.controls.registerChildCreation(call, child, active, grant);
                owner.request.assertCurrent();
              };
              return { record, ...(owner.request.createManagedChild ? {
                create: (signal: AbortSignal) => owner.request.createManagedChild!(fork ? 'fork' : 'isolated', data,
                  AbortSignal.any([signal, owner.request.signal])),
              } : {}) };
            },
            awaitRelayScope: async (method, path, signal) => {
              const cid = method === 'POST' && /\/conversations\/([^/]+)\/messages$/.exec(path)?.[1];
              if (!cid) return;
              // HTTP model input can arrive before the scoped WebSocket
              // snapshot. Wait briefly for evidence, never for permission.
              const deadline = AbortSignal.any([signal, AbortSignal.timeout(1500)]);
              while (!deadline.aborted) {
                const active = [...owners.values()].filter(owner => !owner.released);
                if (active.some(({request}) => request.conversationId === cid || request.controls.hasNativeChild(cid))) return;
                if ((releasedScopes.get(cid) ?? 0) > Date.now()) return;
                const pending = active.filter(({request}) => !request.signal.aborted && request.controls.hasPendingNativeChild);
                if (!pending.length) return;
                const round = new AbortController();
                try {
                  await Promise.race(pending.map(({request}) => request.controls.waitForNativeChildChange(
                    cid, AbortSignal.any([deadline, round.signal, request.signal]),
                  )));
                } finally { round.abort(); }
              }
            },
            authorizeRelayRequest: (method, path, bytes) => authorizeDesktopPoolRelay(owners.values(), method, path, bytes, (parent, conversationId) => {
              const key = runtimeKey({ ...parent.request, conversationId });
              const existing = this.runtimeOwners.get(key);
              if (existing) return existing === parent;
              this.runtimeOwners.set(key, parent);
              return true;
            }, (conversationId, agentId) => (!agentId || agentId === request.agentId) &&
              (releasedScopes.get(conversationId) ?? 0) > Date.now()),
          })).then(async binding => {
            const started: Host = {key, boundary, binding, request, owners, releasedScopes, progress, fences: new Set(), retired: false, draining: false, assertCurrent: request.assertCurrent};
            this.hosts.set(key, started);
            if (this.closed) { await this.retire(started); throw Error('SDK_POOL_CLOSED'); }
            return started;
          }).finally(() => { this.starting.delete(boundary); this.startupControllers.delete(boundary); });
          this.starting.set(boundary, startup); void startup.catch(() => undefined);
        }
        host = await waitForCaller(startup, request.signal);
      }
      request.signal.throwIfAborted(); request.assertCurrent();
      if (this.closed || !this.admission || host.retired || host.draining || host.binding.isAlive?.() === false || this.hosts.get(host.key) !== host) throw Error('SDK_POOL_CLOSED');
      host.owners.set(runtime, owner);
      const shared = host;
      let released = false, detached = false;
      const revoke = () => { released = true; owner.released = true; shared.owners.delete(runtime); };
      const retireWhenIdle = () => {
        if (shared.draining && !shared.owners.size && !shared.fences.size) void this.retire(shared);
      };
      const release = async (verified: boolean, clientClosed = true) => {
        if (released) return;
        revoke();
        if (clientClosed && (verified || !owner.request.controls.hasSubmitted)) {
          if (verified && owner.request.controls.hasSubmitted) {
            // Diagnostic only: remembers a finished scope, never grants it.
            shared.releasedScopes.delete(request.conversationId);
            shared.releasedScopes.set(request.conversationId, Date.now() + RELEASED_SCOPE_TTL_MS);
            if (shared.releasedScopes.size > MAX_RELEASED_SCOPES)
              shared.releasedScopes.delete(shared.releasedScopes.keys().next().value!);
          }
          for (const [ownedRuntime, current] of this.runtimeOwners)
            if (current === owner) this.runtimeOwners.delete(ownedRuntime);
        } else shared.fences.add(runtime);
        retireWhenIdle();
      };
      const detach = () => {
        if (released) return;
        detached = true;
        revoke();
        // The relay on this host can no longer send or cancel for the old turn.
        // Never bind its replacement to this host, even if the socket is slow
        // to close. Existing neighbors keep their own working leases.
        shared.draining = true;
        if (this.runtimeOwners.get(runtime) === owner) this.runtimeOwners.delete(runtime);
        retireWhenIdle();
      };
      return {url: host.binding.url, authToken: host.binding.authToken, secretValues: host.binding.secretValues,
        poolReused: reused, memoryDirectory: host.binding.memoryDirectory,
        isAlive: () => !released && !shared.retired && !shared.draining && shared.binding.isAlive?.() !== false,
        rebindTurn: (next) => {
          next.assertCurrent(); next.signal.throwIfAborted();
          if (released || this.closed || !this.admission || shared.retired || shared.draining ||
              shared.binding.isAlive?.() === false || shared.owners.get(runtime) !== owner ||
              this.runtimeOwners.get(runtime) !== owner || runtimeKey(next) !== runtime ||
              desktopPoolBoundary(next) !== boundary || next.cwd !== owner.request.cwd ||
              !owner.request.controls.isIdleAfterSuccess || next.controls.hasSubmitted)
            throw Error('SDK_WARM_LEASE_UNAVAILABLE');
          owner.request = { ...next, runtimeEnv: snapshotNativeRuntimeEnv(next.runtimeEnv) };
          owner.reused = true;
        },
        observeWorkerCall: (parentToolCallId, clientRunId) => {
          if (released) return;
          const active = owner.request;
          if (!active.onWorkerActivity) return;
          shared.progress.authorize({ agentId: active.agentId, conversationId: active.conversationId,
            lettaConnectionId: active.workerConnectionId ?? new Headers(active.provider.defaultHeaders).get('x-letta-connection-id') ?? undefined,
            parentToolCallId, clientRunId, assertCurrent: () => {
              if (detached || released || active !== owner.request) throw Error('SDK_POOL_LEASE_DETACHED');
              active.assertCurrent();
            }, emit: active.onWorkerActivity });
        },
        release, detach, close: () => release(false)};
    } catch (error) {
      if (this.runtimeOwners.get(runtime) === owner) this.runtimeOwners.delete(runtime);
      throw error;
    }
  }
  async shutdown(): Promise<void> {
    if ([...this.hosts.values()].some(host => host.owners.size > 0)) throw Error('SDK_POOL_ACTIVE_LEASES');
    this.admission = false; this.closed = true;
    for (const controller of this.startupControllers.values()) controller.abort();
    await Promise.allSettled([...this.starting.values()]);
    const results = await Promise.allSettled([...this.hosts.values()].map(host => this.retire(host)));
    const failures = results.filter(result => result.status === 'rejected');
    if (failures.length) throw Error('SDK_POOL_SHUTDOWN_UNVERIFIED');
    // Runtime ownership/fences intentionally survive process exit. Never infer
    // stopped backend work merely because all local child processes are gone.
  }
}
export const desktopAppServers = new DesktopAppServerPool();
