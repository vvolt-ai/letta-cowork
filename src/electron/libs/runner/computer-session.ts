import { randomUUID } from 'node:crypto';
import type { LettaAgentClient, LettaCodeSession, SDKInitMessage, SDKMessage, SendMessage, SessionDeviceStatus } from '@letta-ai/letta-agent-sdk';
import { createChatComputerClient, requireChatDeviceId } from '../../services/letta-runtime/chat-computers.js';
import { getOwnedRuntimeSessions, registerServerSession, releaseServerSession } from './runtime-session-ownership.js';
import { closeIdleDesktopSdkSessions } from './sdk/session.js';
import { buildSessionCapabilitiesReminder } from './session-capabilities.js';
import type { DesktopSdkSessionOptions, DesktopSdkScope } from './sdk/session.js';
import type { RunnerLettaSession } from './types.js';

/** Use the selected computer's native tools, not desktop tool registrations. */
export class ComputerSession implements RunnerLettaSession {
  private client?: LettaAgentClient;
  private session?: LettaCodeSession;
  private init?: Promise<SDKInitMessage>;
  private readonly ctrl = new AbortController();
  private active = false;
  private closed = false;
  private stopping?: Promise<void>;
  private sending?: Promise<void>;
  private lease?: string;
  private readonly clientRunId = randomUUID();
  constructor(private readonly options: DesktopSdkSessionOptions & { scope: DesktopSdkScope; deviceId: string },
    private readonly open = createChatComputerClient) {}

  get agentId() { return this.session?.agentId ?? this.options.agentId ?? null; }
  get conversationId() { return this.session?.conversationId ?? this.options.conversationId ?? null; }
  get accountScopeKey() { return this.options.scope.key; }
  get cancellationRequested() { return this.ctrl.signal.aborted; }
  private get effectiveApprovalMode(): 'strict' | 'standard' {
    return this.options.permissionMode === 'strict' ? 'strict' : 'standard';
  }
  private check() {
    this.options.scope.assertCurrent();
    this.ctrl.signal.throwIfAborted();
    if (this.closed) throw Error('Computer session closed.');
  }
  private isIdle(status: SessionDeviceStatus): boolean {
    return status.raw.current_connection_id === this.lease && status.isOnline && !status.isProcessing && !status.pendingControlRequests.length;
  }

  initialize() {
    return this.init ??= this.initializeOnce().catch(error => { this.close(); throw error; });
  }

  private async initializeOnce(): Promise<SDKInitMessage> {
    this.check();
    const { scope, conversationId, agentId, model, reasoningEffort } = this.options;
    const deviceId = requireChatDeviceId(this.options.deviceId);
    if (!conversationId && !agentId) throw Error('Choose a Letta agent before sending.');
    // The SDK treats non-conv-* resume IDs as agents. Never let a conversation
    // identifier be interpreted as a request to run an agent's default chat.
    if (conversationId && !/^conv-[\w-]+$/.test(conversationId)) throw Error('Switching computers requires a named Letta conversation.');
    if (reasoningEffort === 'max') throw Error('Maximum reasoning is not supported on registered computers by this SDK.');
    this.client = this.open(scope.config, scope.assertCurrent);
    const computer = await this.client.computers.get(deviceId);
    this.check();
    if (computer.deviceId !== deviceId || computer.status !== 'online' || !computer.connectionId) {
      throw Error('The selected Letta computer is unavailable. No message was sent.');
    }
    if (conversationId) {
      const owned = await scope.client.conversations.retrieve(conversationId);
      this.check();
      if (owned.id !== conversationId || !owned.agent_id || (agentId && owned.agent_id !== agentId)) throw Error('Letta conversation ownership changed.');
      if (getOwnedRuntimeSessions(conversationId).length) throw Error('The previous turn must settle before switching computers.');
      await closeIdleDesktopSdkSessions(conversationId);
      this.check();
      registerServerSession(this);
    }
    this.lease = computer.connectionId;
    const settings = {
      computer: { connectionId: this.lease },
      ...(model ? { model } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      // Keep the SDK's approval callback active even for Cowork Full access.
      permissionMode: this.effectiveApprovalMode,
      canUseTool: async (name: string, input: Record<string, unknown>) => {
        this.check();
        return this.options.canUseTool?.(name, input, this.ctrl.signal)
          ?? { behavior: 'deny' as const, message: 'Cowork approval is unavailable.' };
      },
    };
    this.session = conversationId ? this.client.resumeSession(conversationId, settings) : this.client.createSession(agentId!, settings);
    const ready = await this.session.ready();
    this.check();
    if ((conversationId && ready.conversationId !== conversationId) || (agentId && ready.agentId !== agentId)) {
      throw Error('Letta opened a different conversation or agent. No message was sent.');
    }
    const status = await this.session.getDeviceStatus({ timeoutMs: 5_000 });
    this.check();
    if (!this.isIdle(status)) {
      throw Error('The selected computer is offline or the chat is busy. No message was sent.');
    }
    registerServerSession(this);
    return { type: 'init', ...ready, sessionId: this.session.sessionId ?? ready.conversationId, model: ready.model ?? '' };
  }

  async send(message: SendMessage) {
    await this.initialize();
    this.check();
    if (this.active) throw Error('The selected computer is already running this chat.');
    const context = buildSessionCapabilitiesReminder({ target: 'registered-computer', approvalMode: this.effectiveApprovalMode });
    const payload: SendMessage = typeof message === 'string' ? `${context}\n\n${message}` : [{ type: 'text', text: context }, ...message];
    this.active = true;
    this.sending = this.session!.send(payload, { otid: this.clientRunId });
    await this.sending;
  }

  async *stream(): AsyncGenerator<SDKMessage> {
    for await (const message of this.session!.stream()) {
      this.options.scope.assertCurrent();
      if (message.type === 'result') {
        if (message.origin !== undefined) continue;
        this.active = false;
      }
      const correlated = { ...message, clientRunId: this.clientRunId, turnSeq: 1 };
      yield correlated;
    }
    if (this.active) throw Error('The selected computer disconnected before confirming completion.');
  }

  abort(): Promise<void> {
    this.ctrl.abort();
    if (this.stopping) return this.stopping;
    this.stopping = (async () => {
      await this.sending?.catch(() => undefined);
      if (this.active && this.session) {
        this.options.scope.assertCurrent();
        await this.session.abort();
        const receipt = await this.session.getDeviceStatus({ timeoutMs: 5_000 });
        this.options.scope.assertCurrent();
        if (!this.isIdle(receipt)) {
          throw Error('The selected computer has not confirmed the turn stopped.');
        }
        this.active = false;
      }
      this.close();
    })().finally(() => { this.stopping = undefined; });
    return this.stopping;
  }

  close() {
    // Keep the exact controller available for Stop if a sent turn is uncertain.
    if (this.closed || this.active) return;
    this.closed = true;
    this.ctrl.abort();
    releaseServerSession(this);
    this.session?.close();
    void this.client?.close().catch(() => undefined);
  }
}
