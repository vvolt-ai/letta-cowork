import {DesktopToolCatalog,DESKTOP_DISCOVER,DESKTOP_INVOKE,type DesktopOperation} from './tool-catalog.js';
import { NATIVE_MEMORY_WAIT_MS, NativeMemoryWaitTimeout, nativeMemoryAccess, nativeMemoryNotice, waitNativeMemoryDirectory } from '../../../services/letta-runtime/native-memory.js';
import { UNAVAILABLE_MEMORY_NOTICE } from '../../../services/memfs/memory-notice.js';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  LettaAgentClient,
  type LettaCodeSession,
  type SDKMessage,
  type SDKInitMessage,
  type SendMessage,
  type CanUseToolResponse,
  type AnyAgentTool,
  type LettaCodeSocketConstructor,
} from '@letta-ai/letta-agent-sdk';
import type { Letta } from '@letta-ai/letta-client';
import type { ChatReasoningEffort } from '../../../../shared/chat-reasoning-effort.js';
import { applyConversationEffort, isChatReasoningEffort, readReasoningEffort, supportedReasoningEfforts } from './reasoning-effort.js';
import { getVeraCoworkApiClient } from '../../../api/index.js';
import {
  createLettaRuntimeClient,
  getLettaRuntimeConfig,
  getLettaConnectionScope,
  type LettaRuntimeConfig,
} from '../../../services/letta-runtime/index.js';
import {
  type DesktopNativeBinding,
  type DesktopNativeOptions,
} from '../../../services/letta-runtime/native-host.js';
import {
  createScopedMemory,
  type SessionMemoryAccess,
} from '../../../services/memfs/scoped-memory.js';
import { getClientToolsForWire, runClientTool } from '../../../services/client-tools/index.js';
import { captureChatBrowser } from '../../../services/chat-browser.js';
import type { ChatBrowserExecutor } from '../../../services/client-tools/runners/chat-browser.js';
import type { ToolRunContext } from '../../../services/client-tools/types.js';
import { SdkToolScheduler } from './tool-scheduler.js';
import { redactRuntimeSecrets } from '../../../services/client-tools/runners/_shared/runtime-secrets.js';
import { PlanModeManager } from '../plan-mode/mode-manager.js';
import { buildTurnReminders, createReminderState } from '../plan-mode/reminders.js';
import { buildSessionCapabilitiesReminder } from '../session-capabilities.js';
import { DesktopNativeControls } from './native-controls.js';
import { localMcpDefinitions, LocalMcpTurn } from '../../../services/local-mcp/session.js';
import { isLocalMcpTool, LOCAL_MCP_CALL, LOCAL_MCP_LIST } from '../../../services/local-mcp/config.js';
import { filterDelegatedVeraCatalog, isDelegableDesktopTool, isDelegableVeraTool, localChildVeraGateway, veraGateways, type ChildVeraApi } from './child-tool-policy.js';
import { readVeraCapabilityHints } from './vera-capabilities.js';
import { desktopCapabilityHints } from './desktop-capabilities.js';
import {delegatedToolNames} from './tool-grants.js';
import {admittedNativeTools,authorizeNativeTool,usesNativeAuto} from './native-tools.js';
import {ODOO_ATTACHMENT_TOOL} from '../../../services/client-tools/runners/_shared/attachmentApproval.js';
import {StartupTiming,abortableSetupRead} from './startup-timing.js';
import {readWithDeadline,waitForRead} from '../../../services/letta-runtime/read-deadline.js';
import {desktopAppServers, desktopPoolBoundary, type DesktopPoolRequest} from '../../../services/letta-runtime/desktop-app-server-pool.js';
import {veraRuntimeActorIdentity} from '../../../services/letta-runtime/index.js';
import {logRuntimeSecretEvent} from '../../../api/client/runtime-secret-cache.js';
import {isNativeLettaRegistryTarget, requireLettaRegistryTarget, type LettaRegistryTarget, type NativeLettaRegistryTarget} from '../../../services/agents/provider-registry.js';
async function actorCodexWorker(expectedActor: string) {
  // Standalone SDK/test runtimes have no Electron settings store. Fail closed.
  try {
    if (actor() !== expectedActor) return undefined;
    const settings = await import('../../../services/letta-runtime/codex-configuration.js');
    if (actor() !== expectedActor) return undefined;
    return settings.currentCodexWorker();
  }
  catch { return undefined; }
}

export interface DesktopSdkScope {
  config: LettaRuntimeConfig;
  client: Letta;
  key: string;
  assertCurrent(): void;
}
export interface DesktopSdkSessionOptions {
  chatBrowserGrant?: string;
  onWorkerActivity?: (event: import('../../../../shared/worker-activity.js').OwnedWorkerActivity) => void;
  agentId?: string;
  conversationId?: string;
  cwd?: string;
  model?: string;
  reasoningEffort?: ChatReasoningEffort;
  lettaConnectionId?: string;
  permissionMode?: 'standard' | 'acceptEdits' | 'unrestricted' | 'strict';
  canUseTool?: (name: string, input: unknown, signal?: AbortSignal) => Promise<CanUseToolResponse>;
  memoryDisabled?: boolean;
  scope?: DesktopSdkScope;
  /** Main-process provider dispatch only. Never set from IPC or a saved chat. */
  nativeRegistryTarget?: NativeLettaRegistryTarget;
  /** A cached route requires live Vera acknowledgement inside the owner read. */
  requireNativeConversationAdmission?: boolean;
  /** Interactive direct-Letta desktop chat only. */
  keepWarm?: boolean;
  interactiveLocalMcp?: boolean;
  inheritedContext?: ToolRunContext;
  tools?: readonly string[];
  /** Legacy explicit limited-native override; normal sessions use Auto. Not model input. */
  nativeTools?: readonly string[];
  /** Default on for broad catalogs; thin allowlists remain direct. */
  progressiveTools?: boolean;
  maxTurns?: number;
  timing?:StartupTiming;
}
export interface DesktopSdkDependencies {
  createPinnedClient?: typeof createLettaRuntimeClient;
  /** Trusted main-process test/runtime port; never exposed through renderer IPC. */
  admitTarget?:(agentId:string,scope:DesktopSdkScope,connectionId:string|undefined,signal:AbortSignal)=>Promise<LettaRegistryTarget>;
  createMemory?:typeof createScopedMemory;
  loadRuntimeEnv?:(agentId:string,signal:AbortSignal)=>Promise<Record<string,string>>;
  runtimeEnvTimeoutMs?:number;
  conversationReadTimeoutMs?:number;
  nativeMemoryWaitMs?:number;
  warmIdleMs?: number;
  /** Stop/drain receipt timeout only, never a model-turn deadline. */
  stopTimeoutMs?:number;
  runtimeActor?:()=>string;
  captureVeraExecution?: () => ReturnType<ReturnType<typeof getVeraCoworkApiClient>['captureOwnedRequestScope']>;
  localChildVeraApi?: ChildVeraApi;
  launch?: (options: DesktopNativeOptions) => Promise<DesktopNativeBinding>;
  acquire?: (options: DesktopPoolRequest) => Promise<DesktopNativeBinding>;
  open?: (
    binding: DesktopNativeBinding,
    controls: DesktopNativeControls,
    socket?: LettaCodeSocketConstructor,
  ) => Promise<LettaAgentClient>;
}
const owners = new Map<string, DesktopSdkSession>();
const sessions = new Set<DesktopSdkSession>();
const schedulers = new WeakMap<DesktopSdkScope, SdkToolScheduler>();
const displayNames=new Map<string,{name:string;at:number}>();
// A previously verified route only. The app-server must prove the live scope
// independently before input; never learn this hint from saved chats or IPC.
const directOwners = new Map<string, { agentId: string; expiresAt: number }>();
const DIRECT_OWNER_TTL_MS = 5 * 60_000;
const MAX_DIRECT_OWNERS = 128;
const WARM_IDLE_MS = 10 * 60_000;
const MAX_WARM_SESSIONS = 8;
interface NativeTurnSlot { current: DesktopSdkSession; disconnected: boolean; priorRuns: Set<string>; }
interface WarmSession {
  session: DesktopSdkSession;
  expiresAt: number;
  timer: ReturnType<typeof setTimeout>;
}
const idleSessions = new Map<string, WarmSession>();
const idleClosures = new Map<string, { conversationId: string; work: Promise<void> }>();
export async function closeIdleDesktopSdkSessions(conversationId?: string, exceptOwnerKey?: string): Promise<void> {
  const closing: Promise<void>[] = [];
  for (const [key, idle] of idleSessions) {
    if (key === exceptOwnerKey || (conversationId && idle.session.conversationId !== conversationId)) continue;
    idleSessions.delete(key);
    clearTimeout(idle.timer);
    closing.push(idle.session.closeIdleTransport());
  }
  for (const [key, { conversationId: closedConversation, work }] of idleClosures) {
    if (key !== exceptOwnerKey && (!conversationId || closedConversation === conversationId)) closing.push(work);
  }
  await Promise.all(closing);
}
function actor() {
  const api = getVeraCoworkApiClient();
  return veraRuntimeActorIdentity(api);
}
export function desktopSdkScopeKey(config: LettaRuntimeConfig, identity: string, connectionId?: string): string {
  return createHash('sha256').update(JSON.stringify([
    config.source, config.baseURL, getLettaConnectionScope(connectionId), identity,
    config.source === 'local' ? config.apiKey : null,
  ])).digest('hex');
}
export function captureDesktopSdkScope(connectionId?: string): DesktopSdkScope {
  const config = getLettaRuntimeConfig(connectionId);
  const identity = actor();
  const key = desktopSdkScopeKey(config, identity, connectionId);
  const assertCurrent = () => {
    const current = getLettaRuntimeConfig(connectionId);
    if (desktopSdkScopeKey(current, actor(), connectionId) !== key)
      throw Error('SDK_ACCOUNT_SCOPE_CHANGED');
  };
  assertCurrent();
  return { config, key, assertCurrent, client: createLettaRuntimeClient(connectionId) };
}
export function getOwnedDesktopSdkSessions(conversationId?: string): DesktopSdkSession[] {
  return [...sessions].filter(
    (session) => !conversationId || session.conversationId === conversationId,
  );
}
async function openSdk(
  binding: DesktopNativeBinding,
  controls: DesktopNativeControls,
  socket = controls.socketConstructor(),
): Promise<LettaAgentClient> {
  const { createAppServerClient } = await import('@letta-ai/letta-code/app-server-client');
  const probe = createAppServerClient({
    url: binding.url,
    authToken: binding.authToken,
    requestTimeoutMs: 10000,
  });
  try {
    await probe.connect();
    const info = await probe.info({ timeoutMs: 10000 });
    if (
      info.backend !== 'api' ||
      info.protocol_version !== 1 ||
      info.letta_code_version !== '0.34.139' ||
      !info.capabilities.runtime_start
    )
      throw Error('SDK_NATIVE_HOST_INCOMPATIBLE');
  } finally {
    probe.close();
  }
  return new LettaAgentClient({
    backend: 'remote',
    url: binding.url,
    authToken: binding.authToken,
    // requestTimeoutMs also bounds the entire SDK turn, including human/tool
    // waits. Keep it unset here; probe/control requests have explicit deadlines.
    WebSocket: socket,
  });
}
function json(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(json).join(',') + ']';
  return (
    '{' +
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ':' + json(v))
      .join(',') +
    '}'
  );
}
async function bounded(
  work: Promise<unknown>,
  milliseconds: number,
  message: string,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error(message)), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
/** Native SDK owns model execution. This class supplies scoped product tools,
 * UI approvals, memory context, canonical lifecycle and owned-stop proof only. */
export class DesktopSdkSession {
  readonly planMode = new PlanModeManager();
  readonly options: DesktopSdkSessionOptions;
  private readonly ctrl = new AbortController();
  private readonly reminderState = createReminderState();
  private aliasPrefix = 'cowork_' + randomUUID().replace(/-/g, '').slice(0, 10) + '_';
  private nativeSlot?: NativeTurnSlot;
  private warmKey?: string;
  private localMcp?: LocalMcpTurn;
  private warmModel?: string;
  private warmMemoryVerified = false;
  private warmCwd?: string;
  private cleanSuccess = false;
  private usedTools = false;
  private parked = false;
  private invokeManagedVera?: (name: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ output: string; isError: boolean }>;
  private readonly aliases = new Map<string, string>();
  private nativeAuto = false;
  private readonly nativeNames = new Set<string>();
  private get effectiveApprovalMode() {
    return this.nativeAuto ? (this.options.permissionMode ?? 'unrestricted') : (this.nativeNames.size ? 'strict' : 'standard');
  }
  private readonly nativeApprovals = new Set<string>();
  private toolCatalog?: DesktopToolCatalog;
  private chatBrowser?: ChatBrowserExecutor;
  private readonly permissions = new Map<
    string,
    { identity: string; decision: CanUseToolResponse }
  >();
  private readonly receipts = new Map<
    string,
    {
      identity: string;
      work: Promise<{ content: Array<{ type: 'text'; text: string }>; isError: boolean }>;
    }
  >();
  private readonly work = new Set<Promise<unknown>>();
  private readonly children = new Set<DesktopSdkSession>();
  private scope?: DesktopSdkScope;
  private binding?: DesktopNativeBinding;
  private native?: LettaCodeSession;
  private sdk?: LettaAgentClient;
  private controls?: DesktopNativeControls;
  private memory?: ReturnType<typeof createScopedMemory>;
  private memoryAccess?: SessionMemoryAccess;
  private nativeMemoryNotice?: string;
  private runtimeEnv: Readonly<Record<string, string>> = {};
  private init?: Promise<SDKInitMessage>;
  private sendSettled?: Promise<void>;
  private stop?: Promise<void>;
  private stopRequested = false;
  private stopUnverified = false;
  private stoppedVerified = false;
  private proof?: ReturnType<DesktopNativeControls['snapshot']>;
  private settling?: Promise<void>;
  private pump?: Promise<void>;
  private pumpFinished = false;
  private pumpFailure?: unknown;
  private sdkTerminalSeen = false;
  private sdkAbortSent = false;
  private queueRemovalConfirmed = false;
  private readonly events: SDKMessage[] = [];
  private readonly eventWaiters = new Set<() => void>();
  private resolveSdkTerminal!: () => void;
  private readonly sdkTerminalArrival = new Promise<void>(resolve => { this.resolveSdkTerminal = resolve; });
  private closeRequested = false;
  private detaching?: Promise<void>;
  private closed = false;
  private sent = false;
  private streaming = false;
  private ownerKey?: string;
  private cwd: string;
  private model = '';
  private scheduler!: SdkToolScheduler;
  private _agentId: string | null;
  private _conversationId: string | null;
  private registryRequestedConnection?: string;
  private registryPinnedConnection?: string;
  constructor(
    options: DesktopSdkSessionOptions,
    private readonly dependencies: DesktopSdkDependencies = {},
  ) {
    this.options = options;
    this.timing=options.timing??new StartupTiming();
    this._agentId = options.agentId?.trim() || null;
    this._conversationId = options.conversationId?.trim() || null;
    this.cwd = options.cwd ?? process.cwd();
    if (sessions.size >= 16) throw Error('SDK_DESKTOP_RUNTIME_CAPACITY');
    sessions.add(this);
  }
  get agentId() {
    return this._agentId;
  }
  get conversationId() {
    return this._conversationId;
  }
  get cancellationRequested() {
    return this.stopRequested;
  }
  get usesDesktopSdk() {
    return true;
  }
  get accountScopeKey() {
    return this.scope?.key;
  }
  get isVerified() {
    return Boolean(this.proof || this.stoppedVerified);
  }
  get canRestartDesktop() {
    return this.isVerified && !this.streaming && !this.work.size;
  }
  private checkOpen() {
    if (this.closed || this.ctrl.signal.aborted) throw Error('SDK_SESSION_CLOSED');
    this.scope?.assertCurrent();
  }
  private safe(text: string) {
    return redactRuntimeSecrets(text, this.runtimeEnv, [
      this.scope?.config.apiKey,
      this.binding?.authToken,
      ...(this.binding?.secretValues ?? []),
    ]);
  }
  private readonly timing:StartupTiming;
  private async prepareMemory():Promise<void>{
    this.timing.begin('memory_checkpoint');
    try{
      this.checkOpen();
      if(this.options.inheritedContext?.agentMemory)this.memoryAccess=this.options.inheritedContext.agentMemory;
      else{
        // Construct the scoped capability only. No Git/API refresh on a chat
        // turn; explicit AgentMemory sync prepares this session's access.
        this.memory=(this.dependencies.createMemory??createScopedMemory)({agentId:this._agentId!,baseURL:this.scope!.config.baseURL,apiKey:this.scope!.config.apiKey,fetch:this.scope!.config.fetch,connectionId:(this.registryPinnedConnection ?? this.options.lettaConnectionId),disabled:this.options.memoryDisabled,getApiKey:this.scope!.config.source==='vera'?()=>getVeraCoworkApiClient().accessToken||undefined:undefined});
        this.memoryAccess={snapshot:()=>this.memory!.snapshot(),refresh:()=>this.memory!.sync(),push:request=>this.memory!.push(request),withRead:(name,read)=>this.memory!.withRead(name,read)};
      }
      this.timing.finish('memory_checkpoint','skipped');
    }catch{this.memoryAccess=undefined;this.timing.finish('memory_checkpoint','error');}
  }
  private async prepareRuntimeEnv():Promise<void>{
    try{await this.timing.measure('runtime_env',async()=>{
      this.checkOpen();const inherited=this.options.inheritedContext?.runtimeEnv;
      if(inherited!==undefined){logRuntimeSecretEvent('inherited_env',{traceId:this.timing.traceId});this.runtimeEnv=Object.freeze({...inherited});return;}
      const api=this.dependencies.loadRuntimeEnv?undefined:getVeraCoworkApiClient();
      const currentActor=this.dependencies.runtimeActor??actor;const identity=currentActor();
      if(!this.dependencies.loadRuntimeEnv&&!api?.accessToken){logRuntimeSecretEvent('skipped_no_vera_session',{traceId:this.timing.traceId});this.runtimeEnv=Object.freeze({});return;}
      const timeout=this.dependencies.runtimeEnvTimeoutMs??10000;
      if(!Number.isSafeInteger(timeout)||timeout<1||timeout>90000)throw Error('INVALID_SETUP_READ_DEADLINE');
      const signal=AbortSignal.any([this.ctrl.signal,AbortSignal.timeout(timeout)]);
      const loaded=await abortableSetupRead(this.dependencies.loadRuntimeEnv?this.dependencies.loadRuntimeEnv(this._agentId!,signal):api!.getAgentSecretRuntimeEnv(this._agentId!,{signal,traceId:this.timing.traceId,connectionId:(this.registryPinnedConnection ?? this.options.lettaConnectionId),onCacheOutcome:outcome=>this.timing.mark(`runtime_env_cache_${outcome}`)}),signal);
      this.checkOpen();if(currentActor()!==identity)throw Error('SDK_RUNTIME_ENV_ACTOR_CHANGED');
      this.runtimeEnv=Object.freeze({...loaded});
      logRuntimeSecretEvent('runtime_env_applied',{traceId:this.timing.traceId});
    });}catch{logRuntimeSecretEvent('runtime_env_unavailable',{traceId:this.timing.traceId});this.runtimeEnv=Object.freeze({});}
  }
  async getDisplayName():Promise<string|undefined>{
    return this.timing.measure('agent_name',async()=>{
      this.checkOpen();const key=this.scope!.key+':'+this._agentId;const cached=displayNames.get(key);if(cached&&Date.now()-cached.at<60000)return cached.name;
      const agent=await this.scope!.client.agents.retrieve(this._agentId!,{},{signal:this.ctrl.signal});this.checkOpen();
      if(agent.name){displayNames.set(key,{name:agent.name,at:Date.now()});if(displayNames.size>128)displayNames.delete(displayNames.keys().next().value!);}
      return agent.name||undefined;
    });
  }
  private async claimConversationOwner(): Promise<void> {
    const key = this.ownerKey!;
    const previous = owners.get(key);
    if (previous && previous !== this) {
      const signal = AbortSignal.any([this.ctrl.signal, AbortSignal.timeout(5000)]);
      let released = false;
      try { released = await previous.releaseForContinuation(signal); } catch { this.checkOpen(); }
      if (!released) throw Error('SDK_PREVIOUS_TURN_ACTIVE_OR_UNVERIFIED');
    }
    this.checkOpen();
    if (owners.has(key)) throw Error('SDK_CONVERSATION_ACTIVE');
    owners.set(key, this);
  }
  private async releaseForContinuation(signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted(); this.scope!.assertCurrent();
    // Preserve a genuinely live local consumer and in-flight local tool effects.
    // An abandoned turn does not require remote receipt verification to hand off.
    if ((!this.closeRequested && !this.pumpFinished && !this.stopUnverified && !this.isVerified) || this.streaming || this.work.size) return false;
    if (this.init) await abortableSetupRead(this.init.catch(() => undefined), signal);
    if (this.sendSettled) await abortableSetupRead(this.sendSettled, signal);
    for (const child of this.children) if (!(await child.releaseForContinuation(signal))) return false;
    signal.throwIfAborted(); this.scope!.assertCurrent();
    if (this.streaming || this.work.size) return false;
    if (this.isVerified && !this.sdkAbortSent) {
      await abortableSetupRead(this.dispose(), signal);
      return true;
    }
    await abortableSetupRead(this.detachLocal(), signal);
    return true;
  }

  private warmEligible(): boolean {
    return this.warmEligibilityReason() === undefined;
  }

  private warmEligibilityReason() {
    if (!this.options.keepWarm) return 'disabled';
    if (this.localMcp) return 'local_mcp_enabled';
    if (this.scope?.config.source !== 'local') return 'not_direct_letta';
    if (!/^conv-[\w-]+$/.test(this._conversationId ?? '')) return 'not_named_conversation';
    if (this.options.chatBrowserGrant) return 'browser_shared';
    if (this.options.inheritedContext || this.options.maxTurns !== undefined) return 'noninteractive';
    if (this.options.reasoningEffort !== undefined) return 'reasoning_override';
    return undefined;
  }

  private parkBlocker() {
    const eligibility = this.warmEligibilityReason();
    if (eligibility) return eligibility;
    if (this.stopRequested) return 'stop_requested';
    if (!this.cleanSuccess || !this.pumpFinished || !this.proof) return 'turn_not_verified_success';
    if (this.usedTools || this.controls?.sawToolTraffic) return 'tool_activity';
    if (!this.controls?.isIdleAfterSuccess) return 'native_idle_not_verified';
    if (this.warmCwd !== this.cwd || this.planMode.getMode() === 'plan') return 'turn_settings_changed';
    if (this.options.memoryDisabled !== true && !this.warmMemoryVerified) return 'memory_not_verified';
    if (this.streaming || this.work.size || this.children.size) return 'work_not_drained';
    if (!this.nativeSlot || this.nativeSlot.disconnected || this.binding?.isAlive?.() === false || !this.binding?.rebindTurn) return 'transport_unavailable';
    if (this.nativeSlot.priorRuns.size >= 64) return 'turn_history_limit';
    return undefined;
  }

  private canPark(): boolean {
    return this.parkBlocker() === undefined;
  }

  private reportWarm(event: 'parked' | 'not_parked' | 'fresh_connection', reason?: string) {
    if (!this.options.keepWarm) return;
    try { console.info('[native-session-warm]', JSON.stringify({ traceId: this.timing.traceId, event, reason })); }
    catch { /* Diagnostics only. */ }
  }

  /** No Stop authority while parked. The old controller can never abort the next turn. */
  closeIdleTransport(): Promise<void> {
    if (!this.parked) return Promise.resolve();
    const parked = this.ownerKey ? idleSessions.get(this.ownerKey) : undefined;
    if (parked?.session === this) {
      idleSessions.delete(this.ownerKey!);
      clearTimeout(parked.timer);
    }
    this.parked = false;
    // A late ownership change invalidates the old receipt. Revoke that lease
    // without claiming cancellation or allowing another turn on its socket.
    let work: Promise<void>;
    try { this.controls!.assertSnapshot(this.proof!); work = this.dispose(); }
    catch { work = this.detachLocal(); }
    if (this.ownerKey && this._conversationId) {
      const key = this.ownerKey;
      const closing = { conversationId: this._conversationId, work };
      idleClosures.set(key, closing);
      void work.finally(() => { if (idleClosures.get(key) === closing) idleClosures.delete(key); }).catch(() => undefined);
    }
    return work;
  }

  private park(): boolean {
    const blocker = this.parkBlocker();
    if (blocker || !this.warmKey || !this.ownerKey) {
      this.reportWarm('not_parked', blocker ?? 'configuration_unavailable');
      return false;
    }
    try { this.scope!.assertCurrent(); this.controls!.assertSnapshot(this.proof!); }
    catch { this.reportWarm('not_parked', 'scope_or_receipt_changed'); return false; }
    const key = this.ownerKey;
    const evict = (candidate: string) => {
      const entry = idleSessions.get(candidate);
      if (!entry) return;
      idleSessions.delete(candidate);
      clearTimeout(entry.timer);
      void entry.session.closeIdleTransport().catch(() => undefined);
    };
    evict(key);
    if (idleSessions.size >= MAX_WARM_SESSIONS) evict(idleSessions.keys().next().value!);
    const idleMs = this.dependencies.warmIdleMs ?? WARM_IDLE_MS;
    const timer = setTimeout(() => evict(key), idleMs);
    timer.unref?.();
    this.parked = true;
    this.closed = true;
    owners.delete(key);
    sessions.delete(this);
    idleSessions.set(key, { session: this, expiresAt: performance.now() + idleMs, timer });
    this.reportWarm('parked');
    return true;
  }

  private async takeWarm(entry: WarmSession | undefined, request: DesktopPoolRequest): Promise<boolean> {
    if (!entry || !this.ownerKey || idleSessions.get(this.ownerKey) !== entry) return false;
    const previous = entry.session;
    idleSessions.delete(this.ownerKey);
    clearTimeout(entry.timer);
    let reason = 'lease_transfer_failed';
    try {
      const blocker = previous.parkBlocker();
      if (!this.warmKey || previous.warmKey !== this.warmKey || this.aliasPrefix !== previous.aliasPrefix)
        reason = 'configuration_changed';
      else if (entry.expiresAt <= performance.now()) reason = 'idle_expired';
      else if (blocker) reason = blocker;
      if (reason !== 'lease_transfer_failed')
        throw Error('SDK_WARM_SESSION_UNAVAILABLE');
      previous.scope!.assertCurrent();
      previous.controls!.assertSnapshot(previous.proof!);
      this.checkOpen();
      const previousSlot = previous.nativeSlot!;
      for (const id of previous.proof!.runs) previousSlot.priorRuns.add(id);
      previous.binding!.rebindTurn!(request);
      this.controls!.bindReusedTransport(previousSlot.priorRuns, previous.controls!);
      this.binding = previous.binding;
      this.native = previous.native;
      this.sdk = previous.sdk;
      this.nativeSlot = previous.nativeSlot;
      this.nativeSlot!.current = this;
      this.model = previous.model;
      this.warmMemoryVerified = previous.warmMemoryVerified;
      this.warmCwd = previous.warmCwd;
      previous.parked = false;
      previous.binding = undefined;
      previous.native = undefined;
      previous.sdk = undefined;
      previous.nativeSlot = undefined;
      this.timing.mark('native_session_reused');
      return true;
    } catch {
      this.reportWarm('fresh_connection', reason);
      await previous.closeIdleTransport();
      this.checkOpen();
      return false;
    }
  }

  /** Drop local callbacks and transport authority, not the backend execution. */
  detachLocal(): Promise<void> {
    if (this.detaching) return this.detaching;
    this.closed = true;
    const binding = this.binding;
    binding?.detach?.();
    this.ctrl.abort();
    void this.localMcp?.close();
    this.wakeStream();
    const forget = () => {
      if (this.ownerKey && owners.get(this.ownerKey) === this) owners.delete(this.ownerKey);
      sessions.delete(this);
    };
    if (binding?.detach || !binding) forget();
    const cleanup = async () => {
      try { this.native?.close(); await this.sdk?.close(); }
      finally { if (binding && !binding.detach) await binding.close(); }
    };
    if (binding?.detach || !binding) {
      // The old relay authority is already revoked; slow socket cleanup must
      // not gate the next send. A draining host is never reused for new leases.
      void cleanup().catch(() => undefined);
      this.detaching = Promise.resolve();
    } else {
      this.detaching = cleanup().then(forget);
      void this.detaching.catch(() => undefined);
    }
    return this.detaching;
  }

  private async readConversation(timeoutCode = 'SDK_CONVERSATION_LOOKUP_TIMEOUT') {
    this.checkOpen();
    const conversation = await readWithDeadline(
      async signal => {
        const client = this.scope!.client;
        if (!this.options.requireNativeConversationAdmission)
          return client.conversations.retrieve(this._conversationId!, { signal });
        const target = this.options.nativeRegistryTarget;
        if (this.scope!.config.source !== 'vera' || target?.nativeConversationAdmission !== 'v1' ||
            target.connectionId !== this.registryPinnedConnection)
          throw Error('SDK_NATIVE_CONVERSATION_ADMISSION_UNAVAILABLE');
        const { data, response } = await client.conversations.retrieve(this._conversationId!, {
          signal, headers: { 'x-cowork-native-route': `${target.agentId}:${target.configurationRevision}` },
        }).withResponse();
        if (response.headers.get('x-cowork-native-route-verified') !== '1')
          throw Error('SDK_NATIVE_CONVERSATION_ADMISSION_UNAVAILABLE');
        return data;
      },
      this.ctrl.signal,
      this.dependencies.conversationReadTimeoutMs ?? 20000,
      timeoutCode,
    ).catch(error => { this.checkOpen(); throw error; });
    this.checkOpen();
    return conversation;
  }
  private async prepareModel(currentModel: string | null | undefined, model?: string) {
    if (model && model !== currentModel) {
      await this.timing.measure('model_update', () => this.scope!.client.conversations.update(this._conversationId!, { model }));
      this.checkOpen();
      const confirmed = await this.timing.measure('model_confirm', () => this.readConversation('SDK_CONVERSATION_CONFIRMATION_TIMEOUT'));
      if (confirmed.id !== this._conversationId || confirmed.agent_id !== this._agentId || (confirmed.model && confirmed.model !== model))
        throw Error('SDK_CONVERSATION_MODEL_NOT_CONFIRMED');
      this.model = confirmed.model ?? model;
    } else if (model) {
      this.timing.mark('model_unchanged');
    }
  }
  initialize(): Promise<SDKInitMessage> {
    if (!this.init)
      this.init = this.timing.measure('initialization',()=>this.initializeOnce()).catch((error) => {
        this.close();
        throw Error(
          this.safe(error instanceof Error ? error.message : 'SDK_INITIALIZATION_FAILED'),
        );
      });
    return this.init;
  }
  private async admitRegistryTarget(): Promise<void> {
    this.checkOpen();
    const scope = this.scope!;
    if (scope.config.source !== 'vera') return; // Explicit local mode, never a fallback.
    if (!this._agentId) throw Error('SDK_CANONICAL_AGENT_REQUIRED');
    const connectionId = this.registryRequestedConnection ?? scope.config.defaultHeaders?.['x-letta-connection-id'] ?? this.options.lettaConnectionId ?? 'organization-default';
    let target: LettaRegistryTarget;
    if (this.options.nativeRegistryTarget) {
      target = this.options.nativeRegistryTarget;
      if (!isNativeLettaRegistryTarget(target) || target.agentId !== this._agentId ||
        (target.connectionId !== connectionId && target.requestedConnectionId !== connectionId))
        throw Error('SDK_NATIVE_REGISTRY_TARGET_MISMATCH');
    } else if (this.dependencies.admitTarget) {
      target = await waitForRead(this.dependencies.admitTarget(this._agentId, scope, connectionId, this.ctrl.signal), this.ctrl.signal);
    } else {
      const api = getVeraCoworkApiClient();
      const identity = veraRuntimeActorIdentity(api);
      target = await waitForRead(requireLettaRegistryTarget(api, { agentId: this._agentId, connectionId, expectedRuntimeBaseUrl: scope.config.baseURL, signal: this.ctrl.signal,
        assertCurrent: () => { scope.assertCurrent(); if (getVeraCoworkApiClient() !== api || veraRuntimeActorIdentity(api) !== identity) throw Error('PROVIDER_REGISTRY_ACTOR_CHANGED'); } }), this.ctrl.signal);
    }
    this.checkOpen();
    if (this.registryPinnedConnection && this.registryPinnedConnection !== target.connectionId) throw Error('SDK_ACCOUNT_SCOPE_CHANGED');
    if (!this.registryPinnedConnection) {
      this.registryRequestedConnection = connectionId;
      this.registryPinnedConnection = target.connectionId;
      // Preserve the conversation owner namespace, but pin every HTTP/native/tool
      // credential lookup to the verified stored account, not a mutable default.
      this.scope = { ...scope, config: { ...scope.config, defaultHeaders: { ...scope.config.defaultHeaders, 'x-letta-connection-id': target.connectionId } }, client: (this.dependencies.createPinnedClient ?? createLettaRuntimeClient)(target.connectionId) };
      schedulers.set(this.scope, this.scheduler);
    }
  }
  private async initializeOnce(): Promise<SDKInitMessage> {
    const codexOwner = actor();
    this.checkOpen();
    const { model, reasoningEffort } = this.options;
    if (reasoningEffort !== undefined && (!isChatReasoningEffort(reasoningEffort) || !model?.includes('/') || this.options.memoryDisabled))
      throw Error('SDK_MODEL_EFFORT_UNSUPPORTED_SETTINGS');
    this.scope = this.options.scope ?? captureDesktopSdkScope(this.options.lettaConnectionId);
    if (this.options.interactiveLocalMcp && !this.options.inheritedContext && this.options.maxTurns === undefined && !this.options.tools) {
      try {
        const { captureLocalMcp } = await import('../../../services/local-mcp/settings.js');
        this.checkOpen();
        const grant = captureLocalMcp();
        if (grant.servers.length) this.localMcp = new LocalMcpTurn(grant);
      } catch { /* Unavailable local configuration does not block the chat. */ }
      this.checkOpen();
    }
    this.scheduler = schedulers.get(this.scope) ?? new SdkToolScheduler();
    schedulers.set(this.scope, this.scheduler);
    // A process default selects an agent only when creating a conversation.
    // Existing conversations resolve their canonical owner in the selected
    // account; an explicitly supplied agent still must match that owner.
    if (!this._conversationId) this._agentId ??= process.env.LETTA_AGENT_ID?.trim() || null;
    if (!this._agentId && !this._conversationId) throw Error('SDK_AGENT_ID_REQUIRED');
    const admittedAgentId = this._agentId;
    if (this._agentId) await this.admitRegistryTarget();
    const client = this.scope.client;
    if (!this._conversationId) {
      const created = await this.timing.measure('conversation_create',()=>client.conversations.create({
        agent_id: this._agentId!,
        ...(this.options.model && reasoningEffort === undefined ? { model: this.options.model } : {}),
      }));
      this._conversationId = created.id;
    }
    this.checkOpen();
    const ownerKey = this.scope.key + ':' + this._conversationId;
    const direct = this.scope.config.source === 'local' && /^conv-[\w-]+$/.test(this._conversationId!);
    if (idleSessions.size || idleClosures.size) {
      const closing = idleClosures.get(ownerKey);
      await closeIdleDesktopSdkSessions(this._conversationId!, this.warmEligible() ? ownerKey : undefined);
      await closing?.work;
      this.checkOpen();
    }
    const idle = this.warmEligible() ? idleSessions.get(ownerKey) : undefined;
    const candidate = direct && this.options.conversationId && reasoningEffort === undefined
      ? idle?.session.agentId && idle.expiresAt > performance.now() && idle.session.canPark()
        ? { agentId: idle.session.agentId, expiresAt: idle.expiresAt }
        : directOwners.get(ownerKey)
      : undefined;
    const knownOwner = candidate && candidate.expiresAt > performance.now() &&
      (!this._agentId || this._agentId === candidate.agentId) ? candidate : undefined;
    if (candidate && !knownOwner) directOwners.delete(ownerKey);
    const conversation = knownOwner ? undefined : await this.timing.measure('conversation_lookup',()=>this.readConversation());
    if (conversation && (this.options.nativeRegistryTarget || direct) && conversation.id !== this._conversationId)
      throw Error('SDK_CONVERSATION_ID_MISMATCH');
    if (conversation && this._agentId && conversation.agent_id !== this._agentId)
      throw Error('SDK_CONVERSATION_AGENT_MISMATCH');
    this._agentId = knownOwner?.agentId ?? conversation?.agent_id ?? null;
    if (!this._agentId) throw Error('SDK_CANONICAL_AGENT_REQUIRED');
    if (reasoningEffort !== undefined && (this._conversationId === 'default' || this._conversationId === this._agentId || conversation?.id !== this._conversationId))
      throw Error('SDK_MODEL_EFFORT_REQUIRES_NAMED_CONVERSATION');
    if (this._agentId !== admittedAgentId) await this.admitRegistryTarget();
    this.model = model ?? conversation?.model ?? '';
    this.checkOpen();
    this.ownerKey = ownerKey;
    await this.claimConversationOwner();
    if (conversation && reasoningEffort === undefined) await this.prepareModel(conversation.model, model);
    else if (reasoningEffort !== undefined && model) this.timing.mark('model_unchanged');
    // Bind scoped setup to the fresh or previously verified agent identity.
    // Native startup independently checks the live conversation before input.
    await Promise.all([this.prepareMemory(),this.prepareRuntimeEnv()]);
    this.checkOpen();
    this.nativeAuto = usesNativeAuto(this.options);
    for (const name of admittedNativeTools(this.options.nativeTools,this.options.tools)) this.nativeNames.add(name);
    const existingWarm = idleSessions.get(ownerKey);
    const warmCandidate = this.warmEligible() ? existingWarm : undefined;
    if (existingWarm && !warmCandidate && idleSessions.get(ownerKey) === existingWarm) {
      idleSessions.delete(ownerKey);
      clearTimeout(existingWarm.timer);
      await existingWarm.session.closeIdleTransport();
      this.checkOpen();
    }
    if (warmCandidate) this.aliasPrefix = warmCandidate.session.aliasPrefix;
    const freshSlot: NativeTurnSlot = { current: this, disconnected: false, priorRuns: new Set() };
    if (this.nativeNames.size && this.options.maxTurns !== undefined) throw Error('SDK_NATIVE_HEADLESS_ADMISSION_NOT_VERIFIED');
    if (this.options.chatBrowserGrant) this.chatBrowser = captureChatBrowser({ agentId: this._agentId!, conversationId: this._conversationId!, connectionId: this.options.lettaConnectionId }, this.options.chatBrowserGrant);
    const desktopDefinitions = this.enabledDefinitions();
    this.toolCatalog=new DesktopToolCatalog(desktopDefinitions,this.options.progressiveTools!==false);
    const definitions = this.toolCatalog.bootstrap();
    const desktopHints = this.toolCatalog.progressive
      ? desktopCapabilityHints(new Set(desktopDefinitions.map(({ name }) => name))) : '';
    const tools: AnyAgentTool[] = definitions.map((tool, index) => {
      const alias =
        this.aliasPrefix + tool.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 38) + '_' + index;
      this.aliases.set(alias, tool.name);
      return {
        name: alias,
        label: tool.name,
        description: 'Cowork tool ' + tool.name + '. ' + tool.description +
          (tool.name === DESKTOP_DISCOVER ? desktopHints : ''),
        parameters: tool.parameters,
        execute: (id, input, signal) => freshSlot.current.executeTool(id, alias, input, signal),
      };
    });
    this.controls = new DesktopNativeControls(
      this._agentId,
      this._conversationId!,
      this.options.maxTurns,
      stage => this.timing.markOnce(stage),
    );
    const ownedVera = this.scope.config.source === 'vera'
      ? (this.dependencies.captureVeraExecution?.() ?? getVeraCoworkApiClient().captureOwnedRequestScope()) : undefined;
    const localVera = this.scope.config.source === 'local'
      ? (this.dependencies.localChildVeraApi ?? getVeraCoworkApiClient()) : undefined;
    const localChildVera = localVera?.isAuthenticated() ? localVera : undefined;
    const childAllows = (name: string) => isDelegableDesktopTool(name) &&
      (!veraGateways.has(name) || Boolean(ownedVera || localChildVera));
    const childDefinitions = () => this.enabledDefinitions().filter(tool => childAllows(tool.name));
    const childAliases = tools.filter(tool => tool.label && childAllows(tool.label)).map(tool => tool.name);
    const gateways = childAliases.map(alias => this.aliases.get(alias)!).filter(name => veraGateways.has(name));
    const localGateways = new Map<string, ReturnType<typeof localChildVeraGateway>>();
    this.controls.reportChildGateway(ownedVera ? 'managed' : localChildVera ? 'local_vera' : 'none', gateways.length);
    let parentGrant: Promise<{ grant: string }> | undefined;
    const requestParentGrant = async (signal: AbortSignal) => {
      this.checkOpen();
      signal.throwIfAborted();
      if (!ownedVera || !gateways.length) throw Error('SDK_MANAGED_VERA_GRANT_UNAVAILABLE');
      const { grant } = await ownedVera.request<{ grant: string }>('/desktop-execution/v1/turns', {
        method: 'POST', signal, body: { agentId: this._agentId,
          conversationId: this._conversationId, connectionId: this.registryPinnedConnection, tools: gateways },
      });
      signal.throwIfAborted();
      if (typeof grant !== 'string' || !/^[A-Za-z0-9_-]{1,4096}$/.test(grant)) throw Error('SDK_MANAGED_VERA_GRANT_INVALID');
      this.checkOpen();
      return { grant };
    };
    const grantFor = async (signal: AbortSignal) => {
      this.checkOpen();
      signal.throwIfAborted();
      parentGrant ??= requestParentGrant(this.ctrl.signal);
      const { grant } = await waitForRead(parentGrant, signal);
      this.checkOpen();
      return grant;
    };
    const runManagedVera = async (name: string, args: Record<string, unknown>, signal: AbortSignal, grant: string) => {
      if (!ownedVera) throw Error('SDK_MANAGED_VERA_GRANT_UNAVAILABLE');
      if (!gateways.includes(name)) throw Error('SDK_MANAGED_VERA_TOOL_NOT_GRANTED');
      const result = await ownedVera.request<{ output: string; isError: boolean }>('/desktop-execution/v1/tools', {
        method: 'POST', body: { name, args, conversationId: this._conversationId }, executionGrant: grant, signal,
      });
      return { ...result, output: result.output.replaceAll(grant, '[REDACTED]') };
    };
    if (ownedVera && gateways.length) this.invokeManagedVera = async (name, args, signal) =>
      runManagedVera(name, args, signal, await grantFor(signal));
    const childActor = actor();
    const discover = tools.find(tool => tool.label === 'VeraMcpListTools');
    if (discover && tools.some(tool => tool.label === 'VeraMcpCallTool') &&
        !this.options.inheritedContext && this.options.maxTurns === undefined) {
      const direct = ownedVera ? undefined : getVeraCoworkApiClient();
      if (this.invokeManagedVera || direct?.isAuthenticated()) {
        const hints = await readVeraCapabilityHints(async (query, signal) => {
          if (direct) return direct.mcpFetchVisibleTools(query, signal);
          if (!parentGrant) {
            // Share only a verified grant. Optional discovery cannot cache a
            // rejection or cancellation for a later explicit tool call.
            const verified = await requestParentGrant(signal);
            parentGrant = Promise.resolve(verified);
          }
          return runManagedVera('VeraMcpListTools', query, signal, await grantFor(signal));
        }, this.ctrl.signal);
        this.checkOpen();
        this.scope!.assertCurrent();
        if (actor() === childActor) discover.description = (discover.description ?? '') + hints;
      }
    }
    this.timing.mark('tools_registered');
    const childReceipts = new Map<string, { identity: string; work: ReturnType<typeof runChildTool> }>();
    const runChildTool = async (
      scope: { conversationId: string; agentId: string | null; managedGrant?: string },
      call: { id: string; alias: string; input: unknown; signal: AbortSignal },
    ) => {
      const signal = AbortSignal.any([this.ctrl.signal, call.signal]);
      const assertCurrent = () => {
        this.checkOpen();
        signal.throwIfAborted();
        if (actor() !== childActor || this.controls!.nativeChildInputScope(scope.conversationId)?.agentId !== scope.agentId)
          throw Error('SDK_CHILD_TOOL_SCOPE_CHANGED');
      };
      const output = (text: string, isError: boolean) => ({ content: [{ type: 'text' as const, text }], isError });
      try {
        assertCurrent();
        const label = this.aliases.get(call.alias);
        if (!label || !childAllows(label)) throw Error('SDK_CHILD_TOOL_NOT_GRANTED');
        const operation = this.toolCatalog!.resolve(label, call.input, childDefinitions());
        const approval = await this.requestPermission(operation.name, operation.args, signal);
        assertCurrent();
        if (approval.behavior !== 'allow') return output(approval.message ?? 'Child tool denied.', true);
        const args = approval.updatedInput ?? operation.args;
        if (operation.kind === 'discovery') {
          this.toolCatalog!.resolve(label, args, childDefinitions());
          return output(this.toolCatalog!.discovery(args, childDefinitions()), false);
        }
        this.toolCatalog!.validate(operation.name, args, childDefinitions());
        const plan = this.planMode.checkPermission(operation.name, args);
        if (plan.decision === 'deny') return output(plan.reason ?? 'Plan mode denied this tool.', true);
        if (!veraGateways.has(operation.name)) {
          const skillRead = operation.name === 'Skill' || operation.name === 'list_skills';
          const result = await this.scheduler.run(operation.name, args, this.cwd, () => {
            assertCurrent();
            const currentPlan = this.planMode.checkPermission(operation.name, args);
            if (currentPlan.decision === 'deny') throw Error(currentPlan.reason ?? 'Plan mode denied this tool.');
            this.toolCatalog!.validate(operation.name, args, childDefinitions());
            return runClientTool(operation.name, args, {
              signal, agentId: skillRead ? this._agentId! : scope.agentId ?? undefined,
              conversationId: scope.conversationId, workingDirectory: this.cwd, toolCallId: call.id,
              agentMemory: skillRead ? this.memoryAccess : undefined,
            });
          });
          assertCurrent();
          return output(this.safe(result.output), result.isError);
        }
        if (operation.name === 'VeraMcpCallTool' &&
            (typeof args.toolName !== 'string' || !isDelegableVeraTool(args.toolName)))
          return output('SDK_CHILD_VERA_TOOL_NOT_GRANTED', true);
        if (localChildVera) {
          let run = localGateways.get(scope.conversationId);
          if (!run) {
            run = localChildVeraGateway(localChildVera, () => {
              this.checkOpen();
              if (actor() !== childActor || !localChildVera.isAuthenticated() ||
                  this.controls!.nativeChildInputScope(scope.conversationId)?.agentId !== scope.agentId)
                throw Error('SDK_CHILD_TOOL_SCOPE_CHANGED');
            });
            localGateways.set(scope.conversationId, run);
          }
          const result = await run(operation.name, args, signal);
          assertCurrent();
          return output(this.safe(result.output), result.isError);
        }
        if (!ownedVera || !scope.managedGrant) return output('A managed Vera child execution grant is required.', true);
        const result = await ownedVera.request<{ output: string; isError: boolean }>('/desktop-execution/v1/tools', {
          method: 'POST', body: { name: operation.name, args, conversationId: scope.conversationId },
          executionGrant: scope.managedGrant, signal,
        });
        assertCurrent();
        const filtered = operation.name === 'VeraMcpListTools' ? filterDelegatedVeraCatalog(result) : result;
        return output(this.safe(filtered.output.replaceAll(scope.managedGrant, '[REDACTED]')), filtered.isError);
      } catch (error) { return output(this.safe(error instanceof Error ? error.message : 'Child tool unavailable.'), true); }
    };
    this.controls.configureChildCallbacks(childAliases, (scope, call) => {
      const key = JSON.stringify([scope.conversationId, call.id]);
      const identity = json([call.alias, call.input]);
      const previous = childReceipts.get(key);
      if (previous?.identity === identity) return previous.work;
      if (previous || childReceipts.size >= 512 || !call.id || call.id.length > 256)
        return Promise.resolve({ content: [{ type: 'text', text: 'Child tool receipt is unavailable or conflicting.' }], isError: true });
      const work = runChildTool(scope, call);
      childReceipts.set(key, { identity, work });
      this.work.add(work);
      void work.finally(() => this.work.delete(work)).catch(() => undefined);
      return work;
    }, Boolean(ownedVera && gateways.length));
    const codexWorker = await actorCodexWorker(codexOwner);
    const poolRequest: DesktopPoolRequest = {
      scopeKey: this.scope!.key,
      controls: this.controls!,
      ...(ownedVera && gateways.length ? {
        createManagedChild: async (mode: 'fork' | 'isolated', request: Record<string, unknown>, signal: AbortSignal) =>
          ownedVera.request<{ child: unknown; grant: string }>('/desktop-execution/v1/children', {
            method: 'POST', signal, executionGrant: await grantFor(signal), body: { agentId: this._agentId, parentId: this._conversationId,
              connectionId: this.registryPinnedConnection, mode, request, tools: gateways },
          }),
      } : {}),
      agentId: this._agentId!,
      conversationId: this._conversationId!,
      cwd: this.cwd,
      memoryEnabled: this.options.memoryDisabled !== true,
      provider: this.scope!.config,
      runtimeEnv: this.runtimeEnv,
      codexWorker,
      workerConnectionId: this.registryPinnedConnection ?? this.options.lettaConnectionId,
      onWorkerActivity: event => {
        try { this.scope!.assertCurrent(); this.options.onWorkerActivity?.(event); } catch { /* No stale-account display. */ }
      },
      assertCurrent: () => this.scope!.assertCurrent(),
      authorizeCancellation: (agentId, ids) => {
        this.scope!.assertCurrent();
        this.controls!.assertExclusive();
        return (
          agentId === this._agentId &&
          ids.length > 0 &&
          ids.every((id) => this.controls!.ownedRuns.has(id))
        );
      },
      signal: this.ctrl.signal,
    };
    if (this.warmEligible()) {
      const warmKey = JSON.stringify([desktopPoolBoundary(poolRequest), this._agentId, this._conversationId,
        this.cwd, this.options.model ?? '', this.options.permissionMode, this.effectiveApprovalMode, this.nativeAuto,
        [...this.nativeNames], this.options.progressiveTools !== false,
        tools.map(({ name, label, description, parameters }) => [name, label, description, parameters])]);
      const expected = warmCandidate?.session.warmModel;
      this.warmKey = conversation && expected !== undefined && conversation.model !== expected ? undefined : warmKey;
      if (await this.takeWarm(warmCandidate, poolRequest)) {
        this.checkOpen();
        this.warmModel = expected;
        if (this.warmMemoryVerified && this.binding!.memoryDirectory) {
          const directory = this.binding!.memoryDirectory;
          const access = nativeMemoryAccess(this._agentId!, directory, () => this.checkOpen());
          this.nativeMemoryNotice = nativeMemoryNotice(await access.snapshot());
          this.memoryAccess = access;
          this.runtimeEnv = Object.freeze({ ...this.runtimeEnv, MEMORY_DIR: directory });
          this.checkOpen();
        }
        return this.initMessage();
      }
      this.warmKey = warmKey;
      this.warmCwd = this.cwd;
      if (!warmCandidate) this.reportWarm('fresh_connection', 'no_parked_session');
    } else this.reportWarm('fresh_connection', this.warmEligibilityReason());
    this.binding = await this.timing.measure('native_launch',()=>(this.dependencies.launch ?? this.dependencies.acquire ?? (request => desktopAppServers.acquire(request)))(poolRequest));
    if (this.detaching) {
      if (this.binding.detach) this.binding.detach();
      else await this.binding.close();
    }
    this.checkOpen();
    if (this.binding.poolReused !== undefined) this.timing.mark(this.binding.poolReused ? 'pool_reused' : 'pool_cold_start');
    logRuntimeSecretEvent('native_runtime_env_bound',{traceId:this.timing.traceId});
    this.nativeSlot = freshSlot;
    const socket = this.controls.socketConstructor(() => freshSlot.current.controls!, () => {
      freshSlot.disconnected = true;
      const turn = freshSlot.current;
      const entry = turn.ownerKey ? idleSessions.get(turn.ownerKey) : undefined;
      if (entry?.session !== turn) return;
      idleSessions.delete(turn.ownerKey!);
      clearTimeout(entry.timer);
      void turn.closeIdleTransport().catch(() => undefined);
    });
    this.sdk = await this.timing.measure('native_connect',()=>(this.dependencies.open ?? openSdk)(this.binding!, this.controls!, socket));
    if (this.detaching) await this.sdk.close();
    this.checkOpen();
    try { console.info('[native-toolset] ' + JSON.stringify({source:'cowork.sdk-options',traceId:this.timing.traceId,preset:this.nativeAuto?'auto':'none',permissionMode:this.effectiveApprovalMode,availabilityFilter:this.nativeAuto?'omitted':'exact',skillSources:this.nativeAuto?'harness-defaults':'disabled'})); } catch { /* Diagnostics only. */ }
    this.native = this.sdk.resumeSession(this._conversationId!, {
      cwd: this.cwd,
      tools,
      toolset: this.nativeAuto ? {base:'auto'} : {base:'none',...(this.nativeNames.size?{include:[...this.nativeNames]}:{})},
      ...(this.nativeAuto ? {} : {allowedTools:[...tools.map(tool=>tool.name),...this.nativeNames],skillSources:[]}),
      stateless: this.options.memoryDisabled === true,
      // Auto availability is independent of approvals. Honor the selected SDK
      // mode (default Full Access/unrestricted). SDK-native calls may auto-run;
      // Cowork extras still enforce policy inside executeTool even when the SDK
      // skips its approval callback. UI questions are never auto-answered.
      permissionMode: this.effectiveApprovalMode,
      canUseTool: (alias, input, context) => freshSlot.current.approveNativeTool(alias, input, context?.toolCallId),
    });
    try {
      const ready = await this.timing.measure('native_ready',()=>this.native!.ready());
      this.checkOpen();
      if (ready.agentId !== this._agentId || ready.conversationId !== this._conversationId)
        throw Error('SDK_RUNTIME_IDENTITY_MISMATCH');
      this.warmModel = this.controls.conversationAtStart?.model;
      if (knownOwner) {
        const snapshot = this.controls.conversationAtStart;
        if (!snapshot) throw Error('SDK_RUNTIME_IDENTITY_MISMATCH');
        this.model = model || snapshot.model || ready.model || '';
        await this.prepareModel(snapshot.model, model);
        if (model) this.warmModel = model;
      }
    } catch (error) {
      if (knownOwner && directOwners.get(ownerKey) === knownOwner) directOwners.delete(ownerKey);
      throw error;
    }
    return this.finishInitialization(conversation, ownerKey, direct && !knownOwner);
  }

  private async approveNativeTool(alias: string, input: Record<string, unknown>, toolCallId?: string): Promise<CanUseToolResponse> {
        this.usedTools = true;
        if (this.parked || (this.nativeSlot?.priorRuns.size &&
            (this.closed || !this.sent || !this.controls?.hasSubmitted || this.proof || this.controls.hasTerminalProof())))
          return { behavior: 'deny', message: 'No active owned Cowork turn.' };
        if (this.nativeAuto && !this.aliases.has(alias)) {
          // Native names are owned/resolved by the selected harness preset, not
          // a copied name list. Never reinterpret an unknown Cowork wire alias.
          if(alias.startsWith('cowork_'))return {behavior:'deny',message:'Unregistered Cowork alias.'};
          try {
            this.checkOpen();
            if(!this.sent||!this.controls?.hasSubmitted||this.proof||this.controls.hasTerminalProof())throw Error('SDK_NATIVE_TOOL_HAS_NO_ACTIVE_INPUT');
            this.controls.assertExclusive();
            if(!this.controls.hasActiveOwnedRun)throw Error('SDK_NATIVE_TOOL_HAS_NO_OWNED_RUN');
            const decision=await this.permission(alias,input);
            this.checkOpen();
            this.controls.assertExclusive();
            if(this.proof||this.controls.hasTerminalProof())throw Error('SDK_TOOL_AFTER_TERMINAL_DENIED');
            return decision;
          }catch(error){return {behavior:'deny',message:this.safe(error instanceof Error?error.message:'Native tool unavailable.')};}
        }
        if (this.nativeNames.has(alias)) {
          const id=toolCallId;
          if (typeof id!=='string' || !id.trim() || id.length>256 || this.nativeApprovals.has(id)) return {behavior:'deny',message:'Native tool requires a fresh correlated approval; do not replay an uncertain call.'};
          this.nativeApprovals.add(id);
          try {
            return await authorizeNativeTool({name:alias,args:input,toolCallId:id,admitted:[...this.nativeNames],
              assertOwned:()=>{
                this.checkOpen();
                if(!this.sent||!this.controls?.hasSubmitted||this.proof||this.controls.hasTerminalProof())throw Error('SDK_NATIVE_TOOL_HAS_NO_ACTIVE_INPUT');
                this.controls.assertExclusive();
                if(!this.controls.hasActiveOwnedRun)throw Error('SDK_NATIVE_TOOL_HAS_NO_OWNED_RUN');
              },
              checkPlan:()=>this.planMode.checkPermission(alias,input),
              permission:()=>this.permission(alias,input),
            });
          } catch(error) { return {behavior:'deny',message:this.safe(error instanceof Error?error.message:'Native tool unavailable.')}; }
        }
        const name = this.aliases.get(alias);
        if (!name || !toolCallId)
          return {
            behavior: 'deny',
            message: 'Only registered, correlated Cowork tools are available.',
          };
        try{
          const operation=this.resolveTool(alias,input);
          const decision=await this.permission(operation.name,operation.args);
          let wireInput=input;
          if(decision.behavior==='allow'){
            const args=decision.updatedInput??operation.args;
            if (isLocalMcpTool(operation.name) && json(args) !== json(operation.args))
              return { behavior: 'deny', message: 'Local MCP approval cannot change the original arguments.' };
            if(operation.kind==='discovery')this.toolCatalog!.resolve(DESKTOP_DISCOVER,args,this.enabledDefinitions());
            else if(name===DESKTOP_INVOKE)this.toolCatalog!.validate(operation.name,args,this.enabledDefinitions());
            if(decision.updatedInput!==undefined)wireInput=name===DESKTOP_INVOKE?{toolName:operation.name,args}:args;
          }
          this.permissions.set(toolCallId,{identity:alias+':'+json(decision.behavior==='allow'?wireInput:input),decision});
          return decision.behavior==='allow'&&decision.updatedInput?{...decision,updatedInput:wireInput as Record<string,unknown>}:decision;
        }catch(error){return {behavior:'deny',message:this.safe(error instanceof Error?error.message:'Desktop tool target unavailable.')};}
  }
  private async finishInitialization(conversation: Awaited<ReturnType<DesktopSdkSession['readConversation']>> | undefined, ownerKey: string, rememberDirect: boolean): Promise<SDKInitMessage> {
    const { model, reasoningEffort } = this.options;
    if (conversation && reasoningEffort !== undefined && model && (conversation.model !== model || readReasoningEffort(conversation.model_settings) !== reasoningEffort)) {
      this.controls!.assertExclusive();
      const available = await readWithDeadline((signal) => this.scope!.client.models.list({}, { signal }),
        this.ctrl.signal, 15000, 'SDK_MODEL_EFFORT_CATALOG_TIMEOUT');
      this.checkOpen();
      if (!available.some((entry) => entry.handle === model && supportedReasoningEfforts(entry).includes(reasoningEffort)))
        throw Error('SDK_MODEL_EFFORT_NOT_ADVERTISED');
      await this.timing.measure('model_update', () => applyConversationEffort(
        this.native!, this.controls!.scope, model, reasoningEffort, conversation.context_window_limit,
        () => { this.checkOpen(); this.controls!.assertExclusive(); }, async () => {
          const confirmed = await this.timing.measure('model_confirm', () => this.readConversation('SDK_CONVERSATION_CONFIRMATION_TIMEOUT'));
          return confirmed.id === this._conversationId && confirmed.agent_id === this._agentId &&
            confirmed.model === model && readReasoningEffort(confirmed.model_settings) === reasoningEffort;
        },
      ));
      this.checkOpen();
    }
    let nativeMemoryVerified = false;
    if (this.options.memoryDisabled !== true) {
      const nativeMemoryDirectory = this.binding?.memoryDirectory;
      if (!nativeMemoryDirectory) throw Error('SDK_MEMFS_NOT_LOADED');
      // SDK types declare bootstrap.memfsEnabled but its runtime omits
      // that field. Fresh native device status reports the active directory;
      // verify that scope/path plus the real checkout instead of trusting types.
      let lastDeviceMemoryObservation: string | undefined;
      const timeoutMs = this.dependencies.nativeMemoryWaitMs ?? NATIVE_MEMORY_WAIT_MS;
      try {
        const directory = await waitNativeMemoryDirectory(nativeMemoryDirectory, true, async () => {
          this.checkOpen();
          const status = await this.native!.getDeviceStatus();
          this.checkOpen();
          const observation = {
            source: 'sdk.getDeviceStatus', traceId: this.timing.traceId,
            requestedStateless: false, memoryDisabled: false, sdkStatusQueried: true,
            memoryDirectory: typeof status.memoryDirectory === 'string' ? this.safe(status.memoryDirectory).slice(0, 2048) : null,
            directoryMatchesExpected: status.memoryDirectory === this.binding!.memoryDirectory,
          };
          const signature = JSON.stringify(observation);
          if (signature !== lastDeviceMemoryObservation) {
            lastDeviceMemoryObservation = signature;
            try { console.info('[native-memfs-status] ' + signature); } catch { /* Diagnostics only. */ }
          }
          return status;
        }, this.ctrl.signal, async () => {
          this.checkOpen();
          // Let the shorter Cowork deadline classify a missing reply first;
          // the SDK still needs its own bounded request cleanup.
          const response = await this.native!.sendCommand({type:'list_memory',request_id:randomUUID(),agent_id:this._agentId!}, {responseType:'list_memory_response',timeoutMs:timeoutMs + 1000});
          this.checkOpen();
          if(response.success!==true||response.memfs_enabled!==true||response.memfs_initialized!==true)throw Error('SDK_MEMFS_PREPARATION_FAILED');
        }, timeoutMs);
        const access = nativeMemoryAccess(this._agentId!, directory, () => this.checkOpen());
        this.nativeMemoryNotice = nativeMemoryNotice(await access.snapshot());
        this.checkOpen();
        this.memoryAccess = access;
        this.runtimeEnv = Object.freeze({ ...this.runtimeEnv, MEMORY_DIR: directory });
        nativeMemoryVerified = true;
      } catch (error) {
        this.checkOpen(); // Cancellation or account change must never fall back.
        if (!(error instanceof NativeMemoryWaitTimeout)) throw error;
        this.memoryAccess = undefined;
        this.nativeMemoryNotice = '<agent_memory>Local native memory is unavailable for this turn: checkout verification timed out. Do not use another checkout or attempt an automatic sync. Server memory is separate.</agent_memory>';
        const runtimeEnv = { ...this.runtimeEnv };
        delete runtimeEnv.MEMORY_DIR;
        this.runtimeEnv = Object.freeze(runtimeEnv);
        try { console.info('[native-memfs-status] ' + JSON.stringify({source:'cowork.memory-startup',traceId:this.timing.traceId,outcome:'checkout_timeout',chatContinues:true})); } catch { /* Diagnostics only. */ }
      }
      this.checkOpen();
    } else {
      try { console.info('[native-memfs-status] ' + JSON.stringify({source:'cowork.session-options',traceId:this.timing.traceId,requestedStateless:true,memoryDisabled:true,sdkStatusQueried:false})); } catch { /* Diagnostics only. */ }
    }
    if (rememberDirect && this.controls!.conversationAtStart) {
      directOwners.delete(ownerKey);
      if (directOwners.size >= MAX_DIRECT_OWNERS) directOwners.delete(directOwners.keys().next().value!);
      directOwners.set(ownerKey, { agentId: this._agentId!, expiresAt: performance.now() + DIRECT_OWNER_TTL_MS });
    }
    this.warmMemoryVerified = nativeMemoryVerified;
    return this.initMessage();
  }

  private initMessage(): SDKInitMessage {
    return {
      type: 'init',
      agentId: this._agentId!,
      conversationId: this._conversationId!,
      sessionId: this._conversationId!,
      model: this.model,
      memfsEnabled: this.warmMemoryVerified,
    };
  }
  private enabledDefinitions(){return [...getClientToolsForWire({nativeAuto:this.nativeAuto,chatBrowser:!!this.chatBrowser}), ...(this.localMcp?.names.length ? localMcpDefinitions : [])].filter(tool=>!this.nativeNames.has(tool.name)&&(!this.options.tools||this.options.tools.includes(tool.name)));}
  private resolveTool(alias:string,input:unknown):DesktopOperation{
    const name=this.aliases.get(alias);if(!name||!this.toolCatalog)throw Error('Unregistered desktop tool.');
    return this.toolCatalog.resolve(name,input,this.enabledDefinitions());
  }
  private permission(name: string, input: unknown): Promise<CanUseToolResponse> {
    const operation = this.requestPermission(name, input);
    this.work.add(operation);
    void operation.finally(() => this.work.delete(operation)).catch(() => undefined);
    return operation;
  }
  private async requestPermission(name: string, input: unknown, signal = this.ctrl.signal): Promise<CanUseToolResponse> {
    this.checkOpen();
    if (isLocalMcpTool(name) && (this.planMode.getMode() === 'plan' ||
        !this.localMcp?.names.includes((input as { server?: string })?.server ?? '')))
      return { behavior: 'deny', message: 'Local MCP requires an enabled server and is unavailable in plan mode.' };
    const plan = this.planMode.checkPermission(name, input as Record<string, unknown>);
    if (plan.decision === 'deny')
      return { behavior: 'deny', message: plan.reason ?? 'Plan mode denied this tool.' };
    if (!this.options.canUseTool)
      return { behavior: 'deny', message: 'Cowork approval policy is unavailable.' };
    let abort: () => void = () => undefined;
    const cancelled = new Promise<CanUseToolResponse>((resolve) => {
      if (signal.aborted) resolve({ behavior: 'deny', message: 'Cancelled.' });
      else {
        abort = () => resolve({ behavior: 'deny', message: 'Cancelled.' });
        signal.addEventListener('abort', abort, { once: true });
      }
    });
    try {
      const result = await Promise.race([
        this.options.canUseTool(name, input, signal),
        cancelled,
      ]);
      this.checkOpen();
      return result;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
  private executeTool(id: string, alias: string, input: unknown, signal?: AbortSignal) {
    this.usedTools = true;
    const identity = alias + ':' + json(input);
    const existing = this.receipts.get(id);
    if (existing) {
      if (existing.identity !== identity)
        return Promise.resolve({
          content: [
            { type: 'text' as const, text: 'Tool call identity changed; nothing was executed.' },
          ],
          isError: true,
        });
      return existing.work;
    }
    const operation = (async () => {
      try {
        this.checkOpen();
        if (!this.sent || !this.controls?.hasSubmitted) throw Error('SDK_TOOL_HAS_NO_OWNED_INPUT');
        if (this.proof || this.controls.hasTerminalProof())
          throw Error('SDK_TOOL_AFTER_TERMINAL_DENIED');
        await this.controls.wait(false, 10000);
        this.controls.assertExclusive();
        if (!this.controls.ownedRuns.size) throw Error('SDK_TOOL_HAS_NO_OWNED_RUN');
        if (signal?.aborted) throw Error('Tool cancelled.');
        const operation=this.resolveTool(alias,input),name=operation.name;
        const cached = this.permissions.get(id);
        if (cached && cached.identity !== identity) throw Error('Approval input identity changed.');
        const decision = cached?.decision ?? (await this.permission(name, operation.args));
        this.checkOpen();
        if (decision.behavior !== 'allow')
          return {
            content: [{ type: 'text' as const, text: decision.message ?? 'Tool denied.' }],
            isError: true,
          };
        const args = decision.updatedInput ?? operation.args;
        if (isLocalMcpTool(name) && json(args) !== json(operation.args)) throw Error('Local MCP approval cannot change the original arguments.');
        if(operation.kind==='discovery'){
          this.toolCatalog!.resolve(DESKTOP_DISCOVER,args,this.enabledDefinitions());
          this.checkOpen();signal?.throwIfAborted();
          if(this.proof||this.controls.hasTerminalProof())throw Error('SDK_TOOL_AFTER_TERMINAL_DENIED');
          return {content:[{type:'text' as const,text:this.toolCatalog!.discovery(args,this.enabledDefinitions())}],isError:false};
        }
        if(this.aliases.get(alias)===DESKTOP_INVOKE)this.toolCatalog!.validate(name,args,this.enabledDefinitions());
        const executionSignal = signal
          ? AbortSignal.any([this.ctrl.signal, signal])
          : this.ctrl.signal;
        executionSignal.throwIfAborted();
        const context: ToolRunContext = {
          ...this.options.inheritedContext,
          chatBrowser: this.chatBrowser,
          signal: executionSignal,
          agentId: this._agentId!,
          conversationId: this._conversationId!,
          toolCallId: id,
          workingDirectory: this.cwd,
          setWorkingDirectory: (directory) => {
            this.cwd = resolve(directory);
          },
          workingDirectoryOwnerConversationId: this._conversationId!,
          lettaClient: this.scope!.client,
          lettaConnectionId: getLettaConnectionScope(this.registryPinnedConnection ?? this.options.lettaConnectionId),
          runtimeEnv: this.runtimeEnv,
          // Preserve the incoming single-use exact human approval, not a model
          // field or an inherited parent decision. All other tools get none.
          attachmentApproval:name===ODOO_ATTACHMENT_TOOL?decision:undefined,
          planMode: this.planMode,
          agentMemory: this.memoryAccess,
          memoryDir: (await this.memoryAccess?.snapshot())?.memoryDir ?? undefined,
          sdkSubagent: (request) => this.runChild(request),
        };
        const result = await this.scheduler.run(name, args, this.cwd, () => {
          this.checkOpen();
          executionSignal.throwIfAborted();
          if (this.proof || this.controls!.hasTerminalProof())
            throw Error('SDK_TOOL_AFTER_TERMINAL_DENIED');
          const plan = this.planMode.checkPermission(name, args);
          if (plan.decision === 'deny') throw Error(plan.reason ?? 'Plan mode denied this tool.');
          if(this.aliases.get(alias)===DESKTOP_INVOKE)this.toolCatalog!.validate(name,args,this.enabledDefinitions());
          if (isLocalMcpTool(name)) {
            if (!this.localMcp || this.planMode.getMode() === 'plan') throw Error('Local MCP is unavailable.');
            return this.localMcp.run(name, args, executionSignal);
          }
          if (this.invokeManagedVera && ['VeraMcpListTools', 'VeraMcpCallTool'].includes(name)) {
            this.toolCatalog!.validate(name, args, this.enabledDefinitions());
            return this.invokeManagedVera(name, args, executionSignal);
          }
          return runClientTool(name, args, context);
        });
        return {
          content: [{ type: 'text' as const, text: this.safe(result.output) }],
          isError: result.isError,
        };
      } catch (error) {
        return {
          content: [
            {
              type: 'text' as const,
              text: this.safe(error instanceof Error ? error.message : 'Cowork tool failed.'),
            },
          ],
          isError: true,
        };
      }
    })();
    this.receipts.set(id, { identity, work: operation });
    this.work.add(operation);
    void operation.finally(() => this.work.delete(operation));
    return operation;
  }
  private async runChild(
    request: NonNullable<ToolRunContext['sdkSubagent']> extends (request: infer T) => unknown
      ? T
      : never,
  ) {
    const { childMemoryContext } = await import('../../../services/memfs/agent-memory-access.js');
    const parentContext: ToolRunContext = {
      signal: this.ctrl.signal,
      agentId: this._agentId!,
      memoryDir: (await this.memoryAccess?.snapshot())?.memoryDir ?? undefined,
      agentMemory: this.memoryAccess,
      prepareAgentMemory: async (agentId) => {
        if (agentId === this._agentId && this.memoryAccess) return this.memoryAccess;
        if (!this.memory?.scopeId()) throw Error('CHILD_MEMORY_SCOPE_UNAVAILABLE');
        const memory = createScopedMemory({
          agentId,
          baseURL: this.scope!.config.baseURL,
          apiKey: this.scope!.config.apiKey,
          fetch: this.scope!.config.fetch,
          connectionId: (this.registryPinnedConnection ?? this.options.lettaConnectionId),
          expectedScopeId: this.memory.scopeId(),
          getApiKey:
            this.scope!.config.source === 'vera'
              ? () => getVeraCoworkApiClient().accessToken || undefined
              : undefined,
        });
        const access = {
          snapshot: () => memory.snapshot(),
          refresh: () => memory.sync(),
          push:(request:import('../../../services/memfs/memory-push.js').MemoryPushRequest)=>memory.push(request),
          withRead: <T>(
            name: string,
            read: (s: Awaited<ReturnType<SessionMemoryAccess['snapshot']>>) => Promise<T>,
          ) => memory.withRead(name, read),
        };
        // Child memory also remains explicit-sync; never download merely
        // because delegation prepared a tool context.
        return access;
      },
    };
    const inherited = await childMemoryContext(parentContext, request.agentId);
    const child = new DesktopSdkSession(
      {
        ...this.options,
        interactiveLocalMcp: false,
        timing:undefined,
        scope: this.scope,
        agentId: request.agentId,
        conversationId: request.conversationId,
        inheritedContext: {
          ...inherited,
          signal: request.signal,
          runtimeEnv: request.agentId === this._agentId ? this.runtimeEnv : undefined,
        },
        // Budgeted children must not use native additions until their callback
        // path is verified. Delegate only actually exposed Cowork executors;
        // do not silently restore a hidden overlapping native tool as Cowork.
        tools: delegatedToolNames(this.enabledDefinitions().map(tool=>tool.name),this.options.tools),
        nativeTools: [],
        progressiveTools: this.options.progressiveTools,
        maxTurns: 25,
      },
      this.dependencies,
    );
    this.children.add(child);
    const abort = () => {
      void child.abort().catch(() => undefined);
    };
    request.signal.addEventListener('abort', abort, { once: true });
    if (request.signal.aborted) abort();
    let finalText = '',
      toolCallCount = 0;
    const started = Date.now();
    try {
      await child.send(request.prompt);
      for await (const message of child.stream()) {
        if (message.type === 'assistant') finalText += message.content;
        if (message.type === 'tool_call') toolCallCount++;
        if (message.type === 'result' && !message.success)
          throw Error(message.error ?? 'Child SDK run failed.');
      }
      return {
        conversationId: child.conversationId!,
        finalText,
        toolCallCount,
        turnCount: child.controls?.ownedRuns.size ?? 0,
        durationMs: Date.now() - started,
      };
    } finally {
      request.signal.removeEventListener('abort', abort);
      await child.abort();
      if (child.isVerified) this.children.delete(child);
    }
  }
  async send(message: SendMessage): Promise<void> {
    this.checkOpen();
    if (this.sent || this.sendSettled) throw Error('SDK_SESSION_ACCEPTS_ONE_LOGICAL_TURN');
    let complete!: () => void;
    this.sendSettled = new Promise((resolve) => {
      complete = resolve;
    });
    try {
      await this.initialize();
      this.checkOpen();
      await this.admitRegistryTarget();
      this.checkOpen();
      const memoryNotice =
        this.nativeMemoryNotice ?? this.memory?.notice() ??
        UNAVAILABLE_MEMORY_NOTICE;
      const exposedTools = new Set([...this.aliases.values(), ...this.nativeNames]);
      const hasBrowserTools = exposedTools.has('ChatBrowserInspect') ||
        (exposedTools.has(DESKTOP_DISCOVER) && exposedTools.has(DESKTOP_INVOKE) &&
          this.enabledDefinitions().some(tool => tool.name === 'ChatBrowserInspect'));
      const context = [
        buildSessionCapabilitiesReminder({
          target: 'local', approvalMode: this.effectiveApprovalMode,
          nativeAuto: this.nativeAuto, exposedTools, planMode: this.planMode.getMode() === 'plan',
          localMcpServers: this.planMode.getMode() !== 'plan' &&
            ((exposedTools.has(LOCAL_MCP_LIST) && exposedTools.has(LOCAL_MCP_CALL)) ||
            (exposedTools.has(DESKTOP_DISCOVER) && exposedTools.has(DESKTOP_INVOKE))) ? this.localMcp?.names : undefined,
          sharedTab: hasBrowserTools && !!this.chatBrowser && !!this.options.chatBrowserGrant &&
            !!captureChatBrowser({ agentId: this._agentId!, conversationId: this._conversationId!, connectionId: this.options.lettaConnectionId }, this.options.chatBrowserGrant),
        }),
        memoryNotice,
        buildTurnReminders({
          planMode: this.planMode,
          state: this.reminderState,
          workingDirectory: this.cwd,
        }),
      ]
        .filter(Boolean)
        .join('\n\n');
      const payload: SendMessage =
        typeof message === 'string'
          ? context + '\n\n' + message
          : [{ type: 'text', text: context }, ...message];
      this.checkOpen();
      this.sent = true;
      await this.timing.measure('input_queued',()=>this.native!.send(payload, { otid: this.controls!.messageId }));
      this.startPump();
      this.checkOpen();
    } finally {
      complete();
    }
  }
  private async sync() {
    await this.native?.sendCommand(
      {
        type: 'sync',
        runtime: this.controls!.scope,
        recover_approvals: false,
        force_device_status: true,
      },
      { responseType: 'sync_response', timeoutMs: 10000 },
    );
  }
  private settle(timeout = 90000): Promise<void> {
    if (this.settling) return this.settling;
    if (this.proof) {
      this.scope!.assertCurrent();
      this.controls!.assertSnapshot(this.proof);
      return Promise.resolve();
    }
    const operation = this.settleOnce(timeout);
    this.settling = operation;
    void operation.finally(() => { if (this.settling === operation) this.settling = undefined; }).catch(() => undefined);
    return operation;
  }
  private async settleOnce(timeout: number): Promise<void> {
    this.scope!.assertCurrent();
    if (!this.sdkTerminalSeen && !this.queueRemovalConfirmed) throw Error('SDK_TERMINAL_RESULT_NOT_RECEIVED');
    const snapshot = this.controls!.snapshot();
    await this.timing.measure('completion_tools_wait',()=>bounded(Promise.allSettled([...this.work]), timeout, 'SDK_TOOL_WORK_UNVERIFIED'));
    for (const child of this.children) if (!child.isVerified) throw Error('SDK_CHILD_WORK_UNVERIFIED');
    // Native Agent runs on the App Server, not in runChild(). Keep its parent
    // connection and relay lease alive until the native child settles.
    await this.controls!.waitForNativeChildren(this.stopRequested ? AbortSignal.timeout(timeout) : this.ctrl.signal);
    this.scope!.assertCurrent();
    this.controls!.assertSnapshot(snapshot);
    this.proof = snapshot;
  }
  private async waitBackendCancellation(): Promise<void> {
    // Native 0.34.41 acknowledges abort before its backend cancel task settles.
    // This is stop-only readback, never a second cancellation mechanism or a
    // gate on ordinary successful SDK results.
    await readWithDeadline(async signal => {
      while (true) {
        signal.throwIfAborted();
        this.scope!.assertCurrent();
        this.controls!.assertExclusive();
        const ids=[...this.controls!.ownedRuns];
        if (!ids.length) throw Error('SDK_ABORT_SCOPE_UNVERIFIED');
        const runs=await waitForRead(Promise.all(ids.map(id=>this.scope!.client.runs.retrieve(id,{signal}))),signal);
        this.scope!.assertCurrent();
        if (runs.some((run,i)=>run.id!==ids[i]||(run.agent_id&&run.agent_id!==this._agentId)||(run.conversation_id&&run.conversation_id!==this._conversationId))) throw Error('SDK_STOP_SCOPE_UNAVAILABLE');
        if (runs.every(run=>['completed','failed','cancelled','expired'].includes(run.status??''))) return;
        await waitForRead(new Promise<void>(resolve=>setTimeout(resolve,100)),signal);
      }
    },new AbortController().signal,10000,'SDK_BACKEND_CANCEL_UNVERIFIED');
  }
  private wakeStream() { for (const wake of this.eventWaiters) wake(); this.eventWaiters.clear(); }
  private enqueue(message: SDKMessage) { this.events.push(message); this.wakeStream(); }
  private startPump() {
    if (this.pump) return;
    this.pump = (async () => {
      try { await this.consumeSdk(); }
      catch (error) { this.pumpFailure=error; throw error; }
      finally { this.pumpFinished=true; this.wakeStream(); }
    })();
    void this.pump.catch(() => undefined);
  }
  private async consumeSdk(): Promise<void> {
    // Exactly one SDK consumer, independent of UI subscriptions and the tool
    // cancellation signal. Stop must not discard the SDK interruption result.
    for await (const message of this.native!.stream()) {
      if (this.closed) { if (this.queueRemovalConfirmed) return; throw Error('SDK_SESSION_CLOSED'); }
      this.scope!.assertCurrent();
      // SDK server-initiated turns must not be relabelled as this UI request.
      if (message.type === 'result' && message.origin !== undefined) continue;
      if ('runId' in message && typeof message.runId === 'string' && !this.controls!.ownedRuns.has(message.runId)) continue;
      this.timing.markOnce('first_stream_event');
      const value = {...message,clientRunId:this.controls!.messageId,turnSeq:1} as SDKMessage & {clientRunId:string;turnSeq:number};
      if (value.type === 'tool_call') this.usedTools = true;
      if (value.type === 'queue_update') this.controls!.observeQueue(value.queue);
      if (value.type === 'assistant' && value.content?.trim()) this.timing.markOnce('first_assistant_text');
      if (value.type === 'tool_call') { this.timing.markOnce('first_tool_call'); const alias=value.toolName;value.toolName=this.aliases.get(alias) ?? alias;try{if(value.toolName===DESKTOP_INVOKE){const operation=this.resolveTool(alias,(value as unknown as {toolInput?:unknown;input?:unknown}).toolInput??(value as unknown as {input?:unknown}).input);value.toolName=operation.name;if('toolInput' in value)(value as unknown as {toolInput:unknown}).toolInput=operation.args;else if('input' in value)(value as unknown as {input:unknown}).input=operation.args;}}catch{/* Invalid targets stay visible as rejected gateway calls. */} }
      if (value.type === 'tool_call' && /(?:^|[.:])(?:Handoff|Task)$/.test(value.toolName) && typeof value.toolCallId === 'string'
        && typeof value.runId === 'string' && this.controls!.ownedRuns.has(value.runId))
        this.binding?.observeWorkerCall?.(value.toolCallId, this.controls!.messageId);
      for (const key of ['content','result','error','errorDetail','message'] as const) if (key in value && typeof (value as unknown as Record<string,unknown>)[key] === 'string') (value as unknown as Record<string,unknown>)[key]=this.safe((value as unknown as Record<string,string>)[key]);
      if (value.type === 'result') {
        await this.controls!.waitForSdkResultScope(value);
        if (this.closed) throw Error('SDK_SESSION_CLOSED');
        this.scope!.assertCurrent();
        this.sdkTerminalSeen = true;
        this.resolveSdkTerminal();
        this.timing.markOnce('sdk_result_received');
        this.enqueue({type:'loop_status',status:'PROCESSING_API_RESPONSE',activeRunIds:[...this.controls!.ownedRuns],completionPhase:'verifying',clientRunId:this.controls!.messageId,turnSeq:1} as SDKMessage);
        try { this.controls!.confirmSdkTerminal(value,this.stopRequested); }
        catch (error) {
          if (!(error instanceof Error) || error.message !== 'SDK_STOP_UNVERIFIED') throw error;
          await this.controls!.wait(true,this.dependencies.stopTimeoutMs ?? 90000);
          this.controls!.confirmSdkTerminal(value,this.stopRequested);
        }
        await this.settle();
        this.cleanSuccess = value.success === true && value.stopReason === 'end_turn' && Boolean(value.runIds?.length);
        // SDK result.success/errorCode/errorDetail are authoritative. Raw
        // native hints are correlation/cleanup evidence, not a second outcome.
        this.timing.markOnce('turn_finished');
        this.enqueue(value);
        return;
      }
      this.enqueue(value);
    }
    if (!this.queueRemovalConfirmed) throw Error('SDK_STREAM_ENDED_WITHOUT_VERIFIED_RESULT');
  }
  async *stream(): AsyncGenerator<SDKMessage> {
    if (!this.sent || this.streaming) throw Error('SDK_STREAM_UNAVAILABLE');
    this.streaming = true;
    this.startPump();
    try {
      while (true) {
        if (this.detaching || this.stopUnverified) return;
        this.scope!.assertCurrent();
        const message = this.events.shift();
        if (message) {
          if (message.type === 'result') await this.pump;
          yield message;
          if (message.type === 'result') return;
          continue;
        }
        if (this.pumpFinished) { if (this.pumpFailure) throw this.pumpFailure; return; }
        await new Promise<void>(resolve => { this.eventWaiters.add(resolve); });
      }
    } finally { this.streaming=false; }
  }
  abort(): Promise<void> {
    if (this.parked) return this.closeIdleTransport();
    if (this.closed && this.isVerified && !this.binding) return Promise.resolve();
    if (this.detaching) return Promise.reject(Error('SDK_STOP_UNVERIFIED'));
    if (this.stop) return this.stop;
    // Normal terminal cleanup may already be closing this client's socket.
    // Join it instead of issuing sync/cancel against a half-closed client.
    if (this.shutdown) return this.shutdown;
    this.stopRequested = true;
    this.ctrl.abort();
    void this.localMcp?.close();
    const operation = (async () => {
      const preparation =
        this.sendSettled ??
        this.init?.then(
          () => undefined,
          () => undefined,
        );
      if (preparation) await bounded(preparation, 90000, 'SDK_SEND_SETTLEMENT_UNVERIFIED');
      for (const child of this.children) await child.abort();
      if (this.sent && this.controls?.hasSubmitted) {
        this.startPump();
        if (!this.sdkTerminalSeen || !this.controls.hasTerminalProof()) {
          await this.sync();
          if (this.detaching) throw Error('SDK_STOP_UNVERIFIED');
          this.scope!.assertCurrent();
          this.controls.assertExclusive();
          const queued = this.controls.ownQueuedItem();
          if (queued && !this.controls.ownedRuns.size) {
            const removed = await this.native!.removeQueuedMessage(queued);
            this.scope!.assertCurrent();
            if (removed.itemId !== queued) throw Error('SDK_QUEUE_SCOPE_UNVERIFIED');
            if (removed.removed) {
              this.controls.confirmQueueRemoved(queued);
              this.queueRemovalConfirmed = true;
              this.timing.markOnce('sdk_queue_removed');
              await this.settle();
              this.stoppedVerified = true;
              await this.dispose();
              return;
            }
            await this.sync(); // It may have started; recheck exact run ownership.
          }
          if (!this.controls.hasTerminalProof() && (this.controls.hasActiveOwnedRun || !this.sdkTerminalSeen)) {
            if (this.detaching) throw Error('SDK_STOP_UNVERIFIED');
            this.controls.assertCanAbort();
            this.timing.markOnce('sdk_abort_requested');
            this.sdkAbortSent = true;
            try { await bounded(this.native!.abort(),10000,'SDK_ABORT_ACK_TIMEOUT'); }
            catch (error) { if (!this.sdkTerminalSeen && !this.controls.hasTerminalProof()) throw error; }
          }
          await bounded(Promise.race([this.sdkTerminalArrival,this.pump!]),this.dependencies.stopTimeoutMs ?? 90000,'SDK_TERMINAL_RESULT_TIMEOUT');
        }
        try { await bounded(this.pump!,this.dependencies.stopTimeoutMs ?? 90000,'SDK_TERMINAL_DRAIN_TIMEOUT'); }
        catch (error) {
          // The SDK result may precede a late scoped native receipt or local
          // drain. An explicit Stop can re-verify that exact stopped consumer;
          // never restart it, replay a result, or close a still-running pump.
          if (!this.pumpFinished || !this.sdkTerminalSeen || !this.controls.hasTerminalProof()) throw error;
        }
        await this.settle();
        if (this.sdkAbortSent) await this.waitBackendCancellation();
      } else await bounded(Promise.allSettled([...this.work]), 90000, 'SDK_TOOL_WORK_UNVERIFIED');
      if (this.detaching) throw Error('SDK_STOP_UNVERIFIED');
      this.stoppedVerified = true;
      await this.dispose();
    })();
    const attempt: Promise<void> = operation.catch((error) => {
      // Do not hold the UI/FIFO behind a consumer whose explicit Stop failed.
      // Keep the exact controller for a retry until a fresh Send detaches it.
      this.stopUnverified = true;
      this.wakeStream();
      if (!this.closed && this.stop === attempt) this.stop = undefined;
      throw Error(this.safe(error instanceof Error ? error.message : 'SDK_STOP_UNVERIFIED'));
    });
    this.stop = attempt;
    return attempt;
  }
  close() {
    if (this.parked || this.closed) return;
    this.closeRequested = true;
    // Cleanup is not cancellation. An unknown active owner must remain
    // available to explicit Stop; never quietly abort from close().
    if (!this.isVerified) { this.reportWarm('not_parked', 'turn_not_verified'); return; }
    if (this.park()) return;
    void this.dispose().catch(() => undefined);
  }
  private shutdown?: Promise<void>;
  private dispose(): Promise<void> {
    if (this.shutdown) return this.shutdown;
    this.closed = true;
    this.shutdown = (async () => {
      await this.localMcp?.close();
      if (this.proof) this.controls!.assertSnapshot(this.proof);
      let clientClosed = false;
      try {
        this.native?.close();
        await this.sdk?.close();
        if (this.queueRemovalConfirmed && this.pump) await bounded(this.pump,this.dependencies.stopTimeoutMs ?? 90000,'SDK_TERMINAL_DRAIN_TIMEOUT');
        if (this.proof) this.controls!.assertSnapshot(this.proof);
        clientClosed = true;
      } finally {
        if (this.binding?.release) await this.binding.release(this.isVerified && clientClosed, clientClosed);
        else await this.binding?.close();
      }
      if (this.proof) this.controls!.assertSnapshot(this.proof);
      if (this.isVerified) {
        if (this.ownerKey && owners.get(this.ownerKey) === this) owners.delete(this.ownerKey);
        sessions.delete(this);
      }
    })();
    const attempt = this.shutdown;
    void attempt.catch(() => { if (this.shutdown === attempt) this.shutdown = undefined; });
    return attempt;
  }
}
export function createDesktopSdkSession(options: DesktopSdkSessionOptions): DesktopSdkSession {
  return new DesktopSdkSession(options);
}
