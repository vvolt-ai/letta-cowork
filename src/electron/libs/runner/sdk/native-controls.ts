import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import type { LettaCodeSocketConstructor } from '@letta-ai/letta-agent-sdk';
import { withoutVeraCapabilityHints } from './vera-capabilities.js';
import { withoutDesktopCapabilityHints } from './desktop-capabilities.js';
import type { OwnershipConflictStage } from './startup-timing.js';

type Frame = Record<string, any>; // Validated, narrowly consumed native wire boundary.
type WireMilestone = 'native_terminal_received' | 'native_idle_received' | 'native_child_delta_isolated' |
  'sdk_result_without_submission' | 'sdk_result_conversation_mismatch' | 'sdk_result_run_unowned' |
  'sdk_result_run_foreign' | 'sdk_result_scope_waiting' | 'sdk_result_scope_reconciled' |
  OwnershipConflictStage;
type SdkResultScope = { conversationId?: string | null; runIds?: string[] };
const RESULT_SCOPE_TIMEOUT_MS = 1000;
interface NativeChild {
  id: string;
  conversationId: string;
  agentId: string | null;
  status: 'pending' | 'running' | 'completed' | 'error';
  submitted: boolean;
}

function nativeAgentLaunch(value: unknown): 'fork' | 'isolated' | 'unsupported' | 'missing' {
  if (value === undefined || value === null || value === '') return 'missing';
  try {
    const args: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    if (!args || typeof args !== 'object' || Array.isArray(args)) return 'unsupported';
    if ('agent_id' in args || 'conversation_id' in args || 'computer' in args ||
        'subagent_type' in args || ('harness' in args && args.harness !== 'letta') ||
        ('fork_context' in args && typeof args.fork_context !== 'boolean')) return 'unsupported';
    return 'fork_context' in args && args.fork_context === false ? 'isolated' : 'fork';
  } catch { return 'unsupported'; }
}

type NativeLaunchDecision = ReturnType<typeof nativeAgentLaunch>;
type NativeCall = { runId: string; startedAt: number; mode: 'fork' | 'isolated'; launchFailed?: boolean; child?: NativeChild; creating?: boolean; registeredChild?: string; callbackHandle?: string; managedGrant?: string };
const CHILD_STARTUP_TIMEOUT_MS = 90_000;
type ChildCallback = (scope: { agentId: string | null; conversationId: string; managedGrant?: string }, call: {
  id: string; alias: string; input: unknown; signal: AbortSignal;
}) => Promise<{ content: unknown[]; isError: boolean }>;

export class DesktopNativeControls {
  readonly messageId = randomUUID();
  readonly ownedRuns = new Set<string>();
  private readonly foreignRuns = new Set<string>();
  private readonly terminals = new Set<string>();
  private readonly reasons = new Map<string, string>();
  get stopReason() {
    let reason: string | undefined;
    for (const id of this.ownedRuns) if (this.reasons.has(id)) reason = this.reasons.get(id);
    return reason;
  }
  private submitted = false;
  private rejected = false;
  private mixed = false;
  private requestId?: string;
  private runtimeStartRequestId?: string;
  private startedConversation?: { model?: string };
  private toolTrafficSeen = false;
  private priorRuns?: ReadonlySet<string>;
  private readonly liveApprovalTools = new Set<string>();
  private readonly usedRelayApprovals = new Set<string>();
  private relayInputConsumed = false;
  private submittedAt = 0;
  private revision = 0;
  private aliases: string[] = [];
  private fault?: string;
  private readonly activeRuns = new Set<string>();
  private idle = false;
  private abortRequestId?: string;
  private abortAcknowledged = false;
  private sdkTerminal = false;
  private queueRemoved = false;
  private readonly queuedItems = new Set<string>();
  private removingItem?: string;
  private readonly listeners = new Set<() => void>();
  private readonly nativeAgentCalls = new Map<string, NativeCall>();
  private readonly nativeAgentApprovals = new Map<string, { runId: string; decision: NativeLaunchDecision }>();
  private readonly childDiagnostics = new Set<string>();
  private childCallback?: ChildCallback;
  private childAliases = new Set<string>();
  private childTools: Frame[] = [];
  private requireChildVeraGrant = true;
  configureChildCallbacks(aliases: Iterable<string>, execute: ChildCallback, requireVeraGrant = true) {
    if (this.submitted || this.childCallback) throw Error('SDK_CHILD_CALLBACK_POLICY_ALREADY_BOUND');
    this.childAliases = new Set(aliases);
    this.childCallback = execute;
    this.requireChildVeraGrant = requireVeraGrant;
  }
  reportChildGateway(route: 'managed' | 'local_vera' | 'none', count: number) {
    this.nativeChildDiagnostic(`${route}_gateway_${count}`);
  }
  constructor(
    readonly agentId: string,
    readonly conversationId: string,
    private readonly maxTurns?: number,
    private readonly observe?: (stage: WireMilestone) => void,
  ) {}
  private observeSafely(stage: WireMilestone) {
    try { this.observe?.(stage); } catch { /* Diagnostics cannot affect protocol ownership. */ }
  }
  private markMixed(reason: OwnershipConflictStage) {
    if (this.mixed) return;
    this.mixed = true;
    // Fixed label only. Never log IDs or input content from the wire.
    this.observeSafely(reason);
  }
  get scope() {
    return { agent_id: this.agentId, conversation_id: this.conversationId };
  }
  get hasSubmitted() {
    return this.submitted;
  }
  get conversationAtStart() {
    return this.startedConversation;
  }
  get isIdleAfterSuccess() {
    return this.sdkTerminal && this.idle && !this.activeRuns.size && !this.rejected && !this.mixed && !this.fault;
  }
  get sawToolTraffic() { return this.toolTrafficSeen; }
  bindReusedTransport(priorRuns: ReadonlySet<string>, previous: DesktopNativeControls) {
    if (this.submitted || this.priorRuns) throw Error('SDK_WARM_TURN_ALREADY_BOUND');
    this.priorRuns = priorRuns;
    this.childTools = previous.childTools.filter(tool => this.childAliases.has(tool.name));
  }
  /** The pinned app-server forwards the parent user OTID, or exact approval
   * tool IDs for a continuation. A delayed request from an older socket turn
   * must not borrow the new lease. */
  authorizeReusedRelayInput(data: Frame) {
    if (!this.priorRuns) return;
    const messages: Frame[] = Array.isArray(data.messages) ? data.messages : [];
    if (!this.relayInputConsumed && messages.filter(message => message?.role === 'user').length === 1 &&
        messages.some(message => message?.role === 'user' && message.otid === this.messageId)) {
      this.relayInputConsumed = true;
      return;
    }
    const approvalIds = messages.filter(message => message?.type === 'approval')
      .flatMap(message => Array.isArray(message.approvals) ? message.approvals.map((approval: Frame) => approval?.tool_call_id) : []);
    if (this.relayInputConsumed && approvalIds.length && messages.every(message => message?.type === 'approval') &&
        new Set(approvalIds).size === approvalIds.length &&
        approvalIds.every(id => typeof id === 'string' && this.liveApprovalTools.has(id) && !this.usedRelayApprovals.has(id))) {
      for (const id of approvalIds) this.usedRelayApprovals.add(id);
      return;
    }
    throw Error('SDK_WARM_RELAY_INPUT_UNCORRELATED');
  }
  private same(m: Frame) {
    return (
      m.runtime?.agent_id === this.agentId && m.runtime?.conversation_id === this.conversationId
    );
  }
  outgoing(text: string): string {
    const m: Frame = JSON.parse(text);
    if (m.type === 'runtime_start') {
      if (
        m.agent_id !== this.agentId ||
        m.conversation_id !== this.conversationId ||
        m.create_agent ||
        m.create_conversation
      )
        throw Error('SDK_RUNTIME_SCOPE_MISMATCH');
      this.runtimeStartRequestId = typeof m.request_id === 'string' ? m.request_id : undefined;
      this.startedConversation = undefined;
      m.recover_approvals = false;
      m.wait_for_replay = true;
      const aliases: string[] = [];
      for (const group of m.external_tools ?? [])
        for (const tool of group.tools ?? []) {
          aliases.push(tool.name);
          tool.auto_background = false;
          tool.timeout_ms = 300000;
        }
      this.aliases = aliases;
      this.childTools = (m.external_tools ?? []).flatMap((group: Frame) =>
        (group.tools ?? []).filter((tool: Frame) => this.childAliases.has(tool.name)).map((tool: Frame) => {
          const childTool = structuredClone(tool);
          if (typeof childTool.description === 'string') {
            if (/_VeraMcpListTools_\d+$/.test(childTool.name))
              childTool.description = withoutVeraCapabilityHints(childTool.description);
            if (/_DesktopListTools_\d+$/.test(childTool.name))
              childTool.description = withoutDesktopCapabilityHints(childTool.description);
          }
          return childTool;
        }));
      if (this.maxTurns !== undefined) {
        // Native step limits activate headless mode. Only exact callbacks may
        // pass that gate; actual user approval remains inside Cowork execution.
        m.execution_settings = {
          allowed_tools: aliases,
          disallowed_tools: [],
          max_turns: this.maxTurns,
          disable_memory_guard: false,
        };
      }
    }
    if (m.type === 'update_model' && (!this.same(m) || this.submitted))
      throw Error('SDK_MODEL_EFFORT_SCOPE_NOT_CONFIRMED');
    if (m.type === 'input' && m.payload?.kind === 'create_message') {
      if (
        !this.same(m) ||
        this.submitted ||
        m.payload.messages?.length !== 1 ||
        m.payload.messages[0]?.client_message_id !== this.messageId
      )
        throw Error('SDK_INPUT_CORRELATION_MISMATCH');
      this.requestId = m.request_id;
      this.submitted = true;
      this.submittedAt = Date.now();
    }
    if (m.type === 'abort_message') {
      if (!this.same(m) || m.run_id !== undefined) throw Error('SDK_ABORT_SCOPE_UNVERIFIED');
      this.assertCanAbort();
      this.abortRequestId = m.request_id;
    }
    if (m.type === 'remove_queue_item') {
      if (!this.same(m) || !this.queuedItems.has(m.item_id)) throw Error('SDK_QUEUE_SCOPE_UNVERIFIED');
      this.removingItem = m.item_id;
    }
    return JSON.stringify(m);
  }
  incoming(text: string): string | null {
    const m: Frame = JSON.parse(text);
    if (this.priorRuns) {
      const runId = m.run_id ?? m.delta?.run_id;
      if (typeof runId === 'string' && this.priorRuns.has(runId)) return null;
      if (m.type === 'stream_delta' && this.same(m) && typeof runId === 'string' && this.ownedRuns.has(runId) &&
          m.delta?.message_type === 'approval_request_message' && typeof m.delta.tool_call?.tool_call_id === 'string') {
        if (this.liveApprovalTools.size < 128) this.liveApprovalTools.add(m.delta.tool_call.tool_call_id);
      }
      if (m.type === 'external_tool_call_request' && this.same(m) &&
          (!this.submitted || !Number.isFinite(m.turn_started_at) || m.turn_started_at < this.submittedAt))
        return JSON.stringify({ ...m, tool_name: 'invalid_scope', input: {} });
      if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool' &&
          (!this.submitted || !this.liveApprovalTools.has(m.request.tool_call_id))) {
        return JSON.stringify({ ...m, request: { ...m.request, tool_name: 'cowork_invalid_scope', input: {} } });
      }
    }
    if (m.type === 'external_tool_call_request' || m.type === 'control_request' ||
        (m.type === 'stream_delta' && ['approval_request_message', 'tool_call_message', 'client_tool_start'].includes(m.delta?.message_type)))
      this.toolTrafficSeen = true;
    if (m.type === 'runtime_start_response' && this.runtimeStartRequestId && m.request_id === this.runtimeStartRequestId &&
        m.success === true && this.same(m) &&
        m.conversation?.id === this.conversationId && m.conversation.agent_id === this.agentId) {
      this.startedConversation = { model: typeof m.conversation.model === 'string' ? m.conversation.model : undefined };
    }
    if (m.type === 'runtime_start_response' && m.success && this.maxTurns !== undefined) {
      const s = m.execution_settings;
      if (
        !this.same(m) ||
        !s ||
        s.max_turns !== this.maxTurns ||
        s.disable_memory_guard !== false ||
        !Array.isArray(s.allowed_tools) ||
        s.allowed_tools.length !== this.aliases.length ||
        s.allowed_tools.some((name: unknown) => !this.aliases.includes(String(name))) ||
        !Array.isArray(s.disallowed_tools) ||
        s.disallowed_tools.length
      ) {
        this.fault = 'SDK_NATIVE_BUDGET_NOT_ACKNOWLEDGED';
        return JSON.stringify({ ...m, success: false, error: this.fault });
      }
    }
    if (m.type === 'external_tool_call_request' && !this.same(m))
      return JSON.stringify({ ...m, tool_name: 'invalid_scope', input: {} });
    if (m.type === 'abort_message_response' && m.request_id === this.abortRequestId && (!m.runtime || this.same(m))) this.abortAcknowledged = m.success === true;
    if (!this.same(m)) return text;
    // App Server projects child deltas onto the parent's runtime for observers.
    // Their explicit subagent marker is independent of when (or whether) the
    // separate child lifecycle/authorization state becomes visible here. The
    // SDK counts delta run IDs before renderer filtering, so isolate them at
    // the socket boundary without changing child lifetime or tool authority.
    if (m.type === 'stream_delta' && typeof m.subagent_id === 'string' && m.subagent_id) {
      this.observeSafely('native_child_delta_isolated');
      return null;
    }
    if (m.type === 'input_accepted' && m.request_id === this.requestId && m.accepted === false) {
      if (this.ownedRuns.size) this.markMixed('sdk_ownership_rejection_conflict');
      else this.rejected = true;
      this.revision++;
    }
    if (m.type === 'update_loop_status' && this.submitted) {
      if (Array.isArray(m.loop_status?.active_run_ids)) {
        this.activeRuns.clear();
        for (const id of m.loop_status.active_run_ids) if (typeof id === 'string') this.activeRuns.add(id);
      }
      this.idle = m.loop_status?.status === 'WAITING_ON_INPUT';
      const map = m.loop_status?.client_message_ids_by_run_id;
      if (map && typeof map === 'object')
        for (const [id, ids] of Object.entries(map)) {
          if (!Array.isArray(ids)) continue;
          if (ids.some((x) => typeof x === 'string' && x !== this.messageId)) this.foreignRuns.add(id);
          const hasForeignInput = ids.some((x) => x !== this.messageId);
          const containsCurrentInput = ids.includes(this.messageId);
          if (this.ownedRuns.has(id) && hasForeignInput)
            this.markMixed(containsCurrentInput ? 'sdk_ownership_shared_run' : 'sdk_ownership_mapping_changed');
          if (!containsCurrentInput) continue;
          if (this.rejected || this.foreignRuns.has(id) || hasForeignInput) {
            this.markMixed(this.rejected ? 'sdk_ownership_rejection_conflict' : hasForeignInput ? 'sdk_ownership_shared_run' : 'sdk_ownership_mapping_changed');
            continue;
          }
          if (/^run-[a-zA-Z0-9-]+$/.test(id) && !this.ownedRuns.has(id)) {
            this.ownedRuns.add(id);
            this.revision++;
          }
        }
    }
    if (
      m.type === 'turn_finished' &&
      this.submitted &&
      typeof m.run_id === 'string' &&
      typeof m.turn_id === 'string' &&
      m.turn_id &&
      typeof m.stop_reason === 'string' &&
      m.stop_reason
    ) {
      this.terminals.add(m.run_id);
      this.reasons.set(m.run_id, m.stop_reason);
    }
    if (this.submitted && !this.rejected && !this.mixed && !this.fault) this.observeNativeChildren(m);
    if (m.type === 'turn_finished' && this.submitted && this.terminals.has(m.run_id) && m.stop_reason !== 'requires_approval') this.observeSafely('native_terminal_received');
    if (m.type === 'update_loop_status' && this.submitted && m.loop_status?.status === 'WAITING_ON_INPUT') this.observeSafely('native_idle_received');
    for (const listener of this.listeners) listener();
    return text;
  }
  private observeNativeChildren(m: Frame) {
    if (m.type === 'stream_delta') {
      if (m.subagent_id !== undefined) return;
      const d = m.delta;
      if (!d) return;
      if (d.message_type === 'approval_request_message' && d.tool_call?.name === 'Agent' &&
          typeof d.tool_call.tool_call_id === 'string' && typeof d.run_id === 'string' &&
          this.nativeAgentApprovals.size < 64 && !this.nativeAgentApprovals.has(d.tool_call.tool_call_id)) {
        this.nativeAgentApprovals.set(d.tool_call.tool_call_id, { runId: d.run_id, decision: nativeAgentLaunch(d.tool_call.arguments) });
      }
      if (typeof d.tool_call_id !== 'string') return;
      if (d.message_type === 'client_tool_start' && d.tool_name === 'Agent') {
        const approval = this.nativeAgentApprovals.get(d.tool_call_id);
        const runId = d.run_id ?? approval?.runId;
        const startedAt = typeof d.date === 'string' ? Date.parse(d.date) :
          typeof m.emitted_at === 'string' ? Date.parse(m.emitted_at) : NaN;
        const input = nativeAgentLaunch(d.tool_args);
        const decision = input === 'missing' && approval?.runId === runId ? approval?.decision : input;
        if (typeof runId !== 'string' || !this.ownedRuns.has(runId)) return this.nativeChildDiagnostic('start_run_not_owned');
        if (decision !== 'fork' && decision !== 'isolated') return this.nativeChildDiagnostic(decision === 'unsupported' ? 'unsupported_launch' : 'missing_launch_args');
        if (!Number.isFinite(startedAt)) return this.nativeChildDiagnostic('missing_start_time');
        if (this.hasTerminalProof() || this.nativeAgentCalls.size >= 64 || this.nativeAgentCalls.has(d.tool_call_id)) return;
        this.nativeAgentCalls.set(d.tool_call_id, { runId, startedAt, mode: decision });
        this.nativeChildDiagnostic('owned_start');
      }
      else if (d.message_type === 'client_tool_end') {
        const call = this.nativeAgentCalls.get(d.tool_call_id);
        // A successful tool result may be the SDK's background receipt,
        // emitted before the fork has an ID. It does not close admission.
        if (call && !call.child && d.status === 'error' && (call.runId === d.run_id || d.run_id === undefined))
          call.launchFailed = true;
      }
      return;
    }
    if (m.type !== 'update_subagent_state' || !Array.isArray(m.subagents)) return;
    for (const entry of m.subagents) {
      if (!entry || entry.launch_tool !== 'dispatch' && !this.nativeAgentCalls.has(entry.tool_call_id)) continue;
      const call = this.nativeAgentCalls.get(entry.tool_call_id);
      if (!call) { this.nativeChildDiagnostic('snapshot_without_owned_start'); continue; }
      if (entry.parent_agent_id !== this.agentId || entry.parent_conversation_id !== this.conversationId) {
        this.nativeChildDiagnostic('snapshot_parent_mismatch'); continue;
      }
      if (!Number.isFinite(entry.start_time) || entry.start_time < call.startedAt) {
        this.nativeChildDiagnostic('snapshot_stale'); continue;
      }
      if (entry.conversation_id == null) {
        if (!call.child && entry.status === 'error') call.launchFailed = true;
        continue;
      }
      // A non-forking API worker is a detached conversation in the pinned App
      // Server. It is not a child running as the parent or another agent.
      const childAgentId = call.mode === 'isolated' ? null : this.agentId;
      if ((call.mode === 'isolated' && entry.launch_tool !== 'dispatch') ||
          entry.agent_id !== childAgentId || typeof entry.subagent_id !== 'string' ||
          typeof entry.conversation_id !== 'string' ||
          !/^conv-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(entry.conversation_id) ||
          entry.conversation_id === this.conversationId || !['pending', 'running', 'completed', 'error'].includes(entry.status)) {
        this.nativeChildDiagnostic('snapshot_child_mismatch'); continue;
      }
      if (call.child) {
        const child = call.child;
        if (child.id === entry.subagent_id && child.conversationId === entry.conversation_id &&
            child.status !== 'completed' && child.status !== 'error') child.status = entry.status;
      } else if (!call.launchFailed && Date.now() - call.startedAt <= CHILD_STARTUP_TIMEOUT_MS &&
          (!call.registeredChild || call.registeredChild === entry.conversation_id) &&
          ![...this.nativeAgentCalls.values()].some(other => other.child?.conversationId === entry.conversation_id)) {
        call.child = { id: entry.subagent_id, conversationId: entry.conversation_id, agentId: childAgentId, status: entry.status, submitted: false };
        this.nativeChildDiagnostic('verified_child');
      }
    }
  }
  private nativeChildDiagnostic(reason: string) {
    if (this.childDiagnostics.has(reason)) return;
    this.childDiagnostics.add(reason);
    // Fixed labels only. No raw frames, IDs, prompts, arguments or exceptions.
    console.info('[sdk-native-child] ' + JSON.stringify({ reason }));
  }
  pendingChildCreations(mode: NativeCall['mode']) {
    return [...this.nativeAgentCalls.values()].filter(call => call.mode === mode && !call.child &&
      !call.creating && !call.launchFailed && Date.now() - call.startedAt <= CHILD_STARTUP_TIMEOUT_MS);
  }
  async registerChildCreation(call: NativeCall, value: unknown, signal: AbortSignal, grant?: string) {
    this.assertExclusive();
    if (!call.creating || call.launchFailed || call.registeredChild || !value || typeof value !== 'object')
      throw Error('SDK_CHILD_CREATION_UNVERIFIED');
    const receipt = value as Frame;
    const cid = receipt.id;
    const agentId = call.mode === 'fork' ? this.agentId : null;
    if (typeof cid !== 'string' || !/^conv-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(cid) ||
        cid === this.conversationId || receipt.agent_id !== agentId ||
        (agentId === null && (receipt.parent_agent_id !== this.agentId || receipt.is_subagent !== true)))
      throw Error('SDK_CHILD_CREATION_UNVERIFIED');
    if (this.requireChildVeraGrant && this.childTools.length && (typeof grant !== 'string' || !/^[A-Za-z0-9_-]{1,4096}$/.test(grant)))
      throw Error('SDK_CHILD_VERA_GRANT_INVALID');
    signal.throwIfAborted();
    call.registeredChild = cid;
    call.callbackHandle = randomUUID();
    call.managedGrant = grant;
  }
  async nativeChildToolRequest(value: unknown, signal: AbortSignal) {
    this.assertExclusive();
    signal.throwIfAborted();
    const request = value as Frame | null;
    const cid = request?.conversationId;
    const call = typeof cid === 'string' && [...this.nativeAgentCalls.values()].find(candidate =>
      candidate.registeredChild === cid && candidate.callbackHandle && !candidate.launchFailed &&
      candidate.child?.status !== 'completed' && candidate.child?.status !== 'error');
    if (!request || !call || !this.childCallback || request.parentAgentId !== this.agentId ||
        request.parentConversationId !== this.conversationId) throw Error('SDK_CHILD_TOOL_SCOPE_UNVERIFIED');
    if (request.kind === 'catalog') {
      this.nativeChildDiagnostic(this.childTools.length ? 'callback_catalog_served' : 'callback_catalog_empty');
      return { tools: this.childTools, handle: call.callbackHandle };
    }
    const scope = this.nativeChildInputScope(cid);
    if (request.kind !== 'invoke' || request.handle !== call.callbackHandle || !scope || !call.child?.submitted ||
        !this.childAliases.has(request.alias) || typeof request.id !== 'string' || !request.id || request.id.length > 256)
      throw Error('SDK_CHILD_TOOL_SCOPE_UNVERIFIED');
    return this.childCallback({ ...scope, conversationId: cid, managedGrant: call.managedGrant }, { id: request.id, alias: request.alias, input: request.input, signal });
  }
  nativeChildInputScope(conversationId: string): { agentId: string | null } | undefined {
    for (const { child } of this.nativeAgentCalls.values()) {
      if (child?.conversationId === conversationId && (child.status === 'pending' || child.status === 'running'))
        return { agentId: child.agentId };
    }
  }
  hasNativeChild(conversationId: string): boolean {
    return [...this.nativeAgentCalls.values()].some(({ child }) => child?.conversationId === conversationId);
  }
  get hasPendingNativeChild(): boolean {
    return [...this.nativeAgentCalls.values()].some(call =>
      !call.launchFailed && !call.child && Date.now() - call.startedAt < CHILD_STARTUP_TIMEOUT_MS);
  }
  waitForNativeChildChange(conversationId: string, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const check = () => {
        if (!signal.aborted && !this.hasNativeChild(conversationId) && this.hasPendingNativeChild) return;
        this.listeners.delete(check);
        signal.removeEventListener('abort', check);
        resolve();
      };
      this.listeners.add(check);
      signal.addEventListener('abort', check, { once: true });
      check();
    });
  }
  markNativeChildInput(conversationId: string): void {
    for (const { child } of this.nativeAgentCalls.values()) {
      if (child?.conversationId === conversationId) child.submitted = true;
    }
  }
  async waitForNativeChildren(signal: AbortSignal): Promise<void> {
    if (!this.nativeAgentCalls.size) return;
    await new Promise<void>((resolve, reject) => {
      let startupTimer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(startupTimer);
        this.listeners.delete(check);
        signal.removeEventListener('abort', check);
      };
      const check = () => {
        try {
          this.assertExclusive();
          const calls = [...this.nativeAgentCalls.values()];
          if (calls.some(({ child }) => child?.status === 'error' && child.submitted))
            throw Error('SDK_NATIVE_CHILD_WORK_UNVERIFIED');
          if (calls.every(({ child, launchFailed }) => child
            ? child.status === 'completed' || child.status === 'error'
            : launchFailed)) {
            cleanup();
            resolve();
            return;
          }
          signal.throwIfAborted();
          clearTimeout(startupTimer);
          const pending = Math.min(...calls.filter(call => !call.child && !call.launchFailed)
            .map(call => call.startedAt + CHILD_STARTUP_TIMEOUT_MS));
          if (pending <= Date.now()) throw Error('SDK_NATIVE_CHILD_START_UNVERIFIED');
          if (Number.isFinite(pending)) startupTimer = setTimeout(check, pending - Date.now());
        } catch (error) {
          cleanup();
          reject(error);
        }
      };
      this.listeners.add(check);
      signal.addEventListener('abort', check, { once: true });
      check();
    });
  }
  assertExclusive() {
    if (this.fault) throw Error(this.fault);
    if (this.mixed) throw Error('SDK_INPUT_OWNERSHIP_MIXED');
  }
  hasTerminalProof() {
    return !this.mixed && (this.sdkTerminal || this.queueRemoved || [...this.ownedRuns].some((id) => this.terminals.has(id) && this.reasons.get(id) !== 'requires_approval'));
  }
  assertCanAbort() {
    this.assertExclusive();
    if (!this.submitted || !this.activeRuns.size || [...this.activeRuns].some(id => !this.ownedRuns.has(id))) throw Error('SDK_ABORT_SCOPE_UNVERIFIED');
  }
  get hasActiveOwnedRun() {
    return this.activeRuns.size > 0 && [...this.activeRuns].every(id => this.ownedRuns.has(id));
  }
  observeQueue(queue: readonly {id:string;clientMessageId:string}[]) {
    this.queuedItems.clear();
    for (const item of queue) if (item.clientMessageId === this.messageId && typeof item.id === 'string' && item.id) this.queuedItems.add(item.id);
  }
  ownQueuedItem(): string | undefined {
    this.assertExclusive();
    if (this.queuedItems.size > 1) throw Error('SDK_QUEUE_SCOPE_UNVERIFIED');
    return [...this.queuedItems][0];
  }
  confirmQueueRemoved(itemId: string) {
    this.assertExclusive();
    if (this.removingItem !== itemId || this.ownedRuns.size) throw Error('SDK_QUEUE_SCOPE_UNVERIFIED');
    this.queueRemoved = true;
    this.revision++;
  }
  private sdkResultScopeFailure(result: SdkResultScope) {
    this.assertExclusive();
    return !this.submitted ? 'sdk_result_without_submission'
      : result.conversationId && result.conversationId !== this.conversationId ? 'sdk_result_conversation_mismatch'
      : result.runIds?.some(id => this.foreignRuns.has(id)) ? 'sdk_result_run_foreign'
      : result.runIds?.some(id => !this.ownedRuns.has(id)) ? 'sdk_result_run_unowned' : null;
  }
  validateSdkResult(result: SdkResultScope) {
    const failure = this.sdkResultScopeFailure(result);
    if (failure) {
      this.observeSafely(failure);
      throw Error('SDK_RESULT_SCOPE_UNVERIFIED');
    }
  }
  async waitForSdkResultScope(result: SdkResultScope, timeout = RESULT_SCOPE_TIMEOUT_MS): Promise<void> {
    if (this.sdkResultScopeFailure(result) !== 'sdk_result_run_unowned') {
      this.validateSdkResult(result);
      return;
    }
    // Only a scoped native mapping can fill this gap. Do not resend input,
    // query backend run status, or accept the SDK result itself as proof.
    this.observeSafely('sdk_result_scope_waiting');
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.listeners.delete(check);
      };
      const check = () => {
        try {
          if (this.sdkResultScopeFailure(result) === 'sdk_result_run_unowned') return;
          this.validateSdkResult(result);
          cleanup();
          resolve();
        } catch (error) {
          cleanup();
          reject(error);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        try { this.validateSdkResult(result); resolve(); }
        catch (error) { reject(error); }
      }, timeout);
      this.listeners.add(check);
      check();
    });
    this.observeSafely('sdk_result_scope_reconciled');
  }
  confirmSdkTerminal(result: {success:boolean;conversationId?:string|null;runIds?:string[];stopReason?:string}, stopping: boolean) {
    this.validateSdkResult(result);
    const interruption = stopping && !result.success && ['interrupted','cancelled'].includes(result.stopReason ?? '') && this.abortAcknowledged && this.idle && !this.activeRuns.size && this.ownedRuns.size > 0;
    const completion = result.success && result.stopReason === 'end_turn' && this.idle && !this.activeRuns.size && this.ownedRuns.size > 0 && Boolean(result.runIds?.length);
    if (!this.hasTerminalProof() && !interruption && !completion && !(this.rejected && !this.ownedRuns.size)) throw Error('SDK_STOP_UNVERIFIED');
    this.sdkTerminal = true;
  }
  snapshot() {
    this.assertExclusive();
    if (!this.hasTerminalProof() && !(this.rejected && !this.ownedRuns.size))
      throw Error('SDK_STOP_UNVERIFIED');
    return { runs: [...this.ownedRuns].sort(), rejected: this.rejected || this.queueRemoved, revision: this.revision };
  }
  assertSnapshot(snapshot: ReturnType<DesktopNativeControls['snapshot']>) {
    const current = this.snapshot();
    if (
      current.revision !== snapshot.revision ||
      current.rejected !== snapshot.rejected ||
      current.runs.join(',') !== snapshot.runs.join(',')
    )
      throw Error('SDK_SETTLEMENT_CHANGED');
  }
  async wait(terminal: boolean, timeout = 30000): Promise<void> {
    const complete = () =>
      this.rejected || (terminal ? this.hasTerminalProof() : this.ownedRuns.size > 0);
    this.assertExclusive();
    if (complete()) return;
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.listeners.delete(check);
      };
      const check = () => {
        if (this.mixed) {
          cleanup();
          reject(Error('SDK_INPUT_OWNERSHIP_MIXED'));
        } else if (complete()) {
          cleanup();
          resolve();
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(Error('SDK_STOP_UNVERIFIED'));
      }, timeout);
      this.listeners.add(check);
      check();
    });
  }
  socketConstructor(current: () => DesktopNativeControls = () => this, onClose?: () => void): LettaCodeSocketConstructor {
    const outgoing = (text: string) => current().outgoing(text);
    const incoming = (text: string) => current().incoming(text);
    return class extends WebSocket {
      constructor(url: string, options?: { headers?: Record<string, string> }) {
        super(url, options);
        this.on('message', () => undefined);
        if (onClose) this.once('close', onClose);
      }
      send(data: WebSocket.Data, ...args: any[]): void {
        const value = typeof data === 'string' ? outgoing(data) : data;
        super.send(value, ...args);
      }
      emit(event: string | symbol, ...args: any[]): boolean {
        if (event === 'message') {
          try {
            const frame = incoming(String(args[0]));
            if (frame === null) return false;
            args[0] = Buffer.from(frame);
          } catch {
            this.close();
            return false;
          }
        }
        return super.emit(event, ...args);
      }
    } as unknown as LettaCodeSocketConstructor;
  }
}
