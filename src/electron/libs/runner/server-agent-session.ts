import { randomUUID } from 'node:crypto';
import type { SDKInitMessage, SDKMessage, SendMessage } from '@letta-ai/letta-agent-sdk';
import type { RegistryTarget } from '../../services/agents/provider-registry.js';
import type { RunnerAgentSession } from './types.js';
import { registerServerSession, releaseServerSession } from './runtime-session-ownership.js';

export interface OwnedAgentApi {
  readonly apiBaseUrl: string;
  assertCurrent(): void;
  open(
    path: string,
    options?: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
  ): Promise<Response>;
  request<T>(
    path: string,
    options?: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
  ): Promise<T>;
}
/** Shared desktop transport for every server-side model provider. Model tools
 * remain in the scoped platform broker; no vendor SDK or feature catalogue here. */
export class ServerAgentSession implements RunnerAgentSession {
  private conversation: string | null;
  private init?: Promise<SDKInitMessage>;
  private values: SDKMessage[] = [];
  private wake?: () => void;
  private ended = true;
  private active = false;
  private uncertain = false;
  private cancelled = false;
  private stopSettled?: 'verified' | 'already_terminal';
  private turnId?: string;
  private ctrl?: AbortController;
  private activeStop?: Promise<void>;
  constructor(
    private readonly options: {
      api: OwnedAgentApi;
      target: RegistryTarget;
      conversationId?: string;
      accountScopeKey: string;
      permissionMode?: string;
      requestedModel?: string;
      assertCurrent(): void;
      readmit(signal?: AbortSignal): Promise<RegistryTarget>;
    },
  ) {
    this.conversation = options.conversationId || null;
  }
  get agentId() {
    return this.options.target.agentId;
  }
  get conversationId() {
    return this.conversation;
  }
  get accountScopeKey() {
    return this.options.accountScopeKey;
  }
  get connectionId() {
    return this.options.target.connectionId;
  }
  get cancellationRequested() {
    return this.cancelled;
  }
  private assertCurrent() {
    this.options.assertCurrent();
    this.options.api.assertCurrent();
  }
  initialize(): Promise<SDKInitMessage> {
    return (this.init ??= this.initializeOnce());
  }
  private async initializeOnce(): Promise<SDKInitMessage> {
    this.assertCurrent();
    if (this.cancelled) throw Error('AGENT_SESSION_CANCELLED');
    if (this.options.permissionMode && this.options.permissionMode !== 'unrestricted')
      throw Error('SERVER_INTERACTIVE_APPROVAL_TRANSPORT_UNAVAILABLE');
    const target = this.options.target;
    if (this.options.requestedModel && this.options.requestedModel !== target.model)
      throw Error('SERVER_MODEL_OVERRIDE_REQUIRES_VERIFIED_AGENT_CONFIGURATION');
    const prepared = await this.options.api.request<{
      agentId: string;
      conversationId: string;
      connectionId: string;
      executionProvider: string;
      configurationRevision: number;
    }>('/agent-registry/conversations/prepare', {
      method: 'POST',
      body: {
        agentId: target.agentId,
        connectionId: target.connectionId,
        ...(this.conversation ? { conversationId: this.conversation } : {}),
      },
    });
    this.assertCurrent();
    if (
      this.cancelled ||
      prepared.agentId !== target.agentId ||
      prepared.executionProvider !== target.executionProvider ||
      prepared.connectionId !== target.connectionId ||
      prepared.configurationRevision !== target.configurationRevision ||
      typeof prepared.conversationId !== 'string' ||
      !prepared.conversationId ||
      (this.conversation && prepared.conversationId !== this.conversation)
    )
      throw Error('AGENT_CONVERSATION_TARGET_CHANGED');
    this.conversation = prepared.conversationId;
    registerServerSession(this);
    return {
      type: 'init',
      agentId: this.agentId,
      conversationId: this.conversation,
      sessionId: this.conversation,
      model: target.model || 'unknown',
    };
  }
  private push(message: SDKMessage) {
    this.values.push(message);
    this.wake?.();
    this.wake = undefined;
  }
  async send(message: SendMessage): Promise<void> {
    await this.initialize();
    this.assertCurrent();
    if (this.active || this.uncertain)
      throw Error('PREVIOUS_AGENT_EXECUTION_REQUIRES_RECONCILIATION');
    if (this.cancelled) throw Error('AGENT_SESSION_CANCELLED');
    const current = await this.options.readmit();
    this.assertCurrent();
    const expected = this.options.target;
    if (
      current.agentId !== expected.agentId ||
      current.executionProvider !== expected.executionProvider ||
      current.connectionId !== expected.connectionId ||
      current.configurationRevision !== expected.configurationRevision ||
      current.runtime?.desktopTransport !== 'server'
    )
      throw Error('AGENT_EXECUTION_ORIGIN_CHANGED');
    this.values = [];
    this.ended = false;
    this.active = true;
    this.turnId = randomUUID();
    this.ctrl = new AbortController();
    void this.submit(message, this.turnId, this.ctrl.signal);
  }
  private async submit(message: SendMessage, turnId: string, signal: AbortSignal): Promise<void> {
    const started = Date.now(),
      messageId = randomUUID();
    let complete = false,
      submitted = false,
      text = '';
    try {
      const content =
        typeof message === 'string' ? [{ type: 'text' as const, text: message }] : message;
      const body = {
        agentId: this.agentId,
        conversationId: this.conversation,
        connectionId: this.options.target.connectionId,
        clientTurnId: turnId,
        text: content
          .filter((i) => i.type === 'text')
          .map((i) => i.text)
          .join('\n'),
      };
      const images = content.filter((i) => i.type === 'image');
      let payload: unknown = body,
        path = '/agents/respond/stream';
      if (images.length) {
        const form = new FormData();
        form.append('payload', JSON.stringify(body));
        for (const [index, image] of images.entries()) {
          const source = image.source;
          if (source.type !== 'base64') throw Error('UNSUPPORTED_IMAGE_SOURCE');
          const bytes = Buffer.from(source.data, 'base64');
          if (!bytes.length || bytes.length > 5 * 1024 * 1024)
            throw Error('PRIVATE_IMAGE_SIZE_LIMIT');
          const ext = source.media_type === 'image/jpeg' ? 'jpg' : source.media_type.split('/')[1];
          form.append(
            'files',
            new Blob([bytes], { type: source.media_type }),
            `image-${index}.${ext}`,
          );
        }
        payload = form;
        path = '/agents/respond-with-files/stream';
      }
      this.assertCurrent();
      signal.throwIfAborted();
      submitted = true;
      const response = await this.options.api.open(path, { method: 'POST', body: payload, signal });
      if (!response.headers.get('content-type')?.includes('text/event-stream') || !response.body)
        throw Error('INVALID_AGENT_STREAM_RESPONSE');
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = '',
        sequence = 0,
        requestId: string | undefined;
      try {
        while (true) {
          const part = await reader.read();
          this.assertCurrent();
          buffer += decoder.decode(part.value, { stream: !part.done });
          buffer = buffer.replace(/\r\n/g, '\n');
          if (Buffer.byteLength(buffer) > 512 * 1024) throw Error('AGENT_STREAM_FRAME_LIMIT');
          let boundary: number;
          while ((boundary = buffer.indexOf('\n\n')) >= 0) {
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const data = frame
              .split('\n')
              .filter((l) => l.startsWith('data:'))
              .map((l) => l.slice(5).trimStart())
              .join('\n');
            if (!data) continue;
            const event = frame
              .split('\n')
              .find((l) => l.startsWith('event:'))
              ?.slice(6)
              .trim();
            const value = JSON.parse(data) as Record<string, unknown>;
            if (
              value.agentId !== this.agentId ||
              value.conversationId !== this.conversation ||
              value.sequence !== sequence + 1 ||
              typeof value.requestId !== 'string' ||
              (requestId && requestId !== value.requestId)
            )
              throw Error('AGENT_STREAM_SCOPE_OR_SEQUENCE_CHANGED');
            sequence++;
            requestId = value.requestId;
            if (event === 'started') {
              if (sequence !== 1) throw Error('DUPLICATE_AGENT_STREAM_START');
            } else if (sequence === 1) throw Error('MISSING_AGENT_STREAM_START');
            else if (event === 'assistant_delta') {
              if (typeof value.text !== 'string') throw Error('INVALID_AGENT_TEXT_DELTA');
              text += value.text;
              this.push({ type: 'assistant', content: text, uuid: messageId, runId: turnId });
            } else if (event === 'progress') {
              if (typeof value.phase === 'string')
                this.push({ type: 'loop_status', status: value.phase, activeRunIds: [] });
            } else if (event === 'error')
              throw Error(
                typeof value.userMessage === 'string'
                  ? value.userMessage.slice(0, 800)
                  : 'AGENT_RESPONSE_OUTCOME_UNKNOWN',
              );
            else if (event === 'completed') {
              const result = value.result as {
                assistantText?: unknown;
                conversationId?: unknown;
                executionFailed?: boolean;
                outcomeUnknown?: boolean;
              };
              if (
                result?.conversationId !== this.conversation ||
                typeof result.assistantText !== 'string'
              )
                throw Error('AGENT_RESULT_TARGET_CHANGED');
              text = result.assistantText;
              complete = true;
              if (text)
                this.push({ type: 'assistant', content: text, uuid: messageId, runId: turnId });
              this.push({
                type: 'result',
                success: !result.executionFailed,
                result: text,
                conversationId: this.conversation,
                durationMs: Date.now() - started,
                stopReason: result.executionFailed ? 'error' : 'end_turn',
              });
            }
          }
          if (part.done) break;
        }
        if (!complete) throw Error('AGENT_STREAM_ENDED_WITHOUT_TERMINAL_RECEIPT');
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    } catch (error) {
      this.uncertain = submitted && !complete && !this.stopSettled;
      const detail = error instanceof Error ? error.message : 'AGENT_REQUEST_OUTCOME_UNKNOWN';
      if (!this.stopSettled)
        this.push({ type: 'error', message: detail, stopReason: 'error', recoverable: false });
      this.push({
        type: 'result',
        success: false,
        ...(this.stopSettled ? {} : { error: detail }),
        conversationId: this.conversation,
        durationMs: Date.now() - started,
        stopReason:
          this.stopSettled === 'verified'
            ? 'cancelled'
            : this.stopSettled === 'already_terminal'
              ? 'already_terminal'
              : 'error',
      });
    } finally {
      this.active = false;
      this.ended = true;
      this.wake?.();
      this.wake = undefined;
      if (complete) this.uncertain = false;
    }
  }
  async *stream(): AsyncGenerator<SDKMessage> {
    while (!this.ended || this.values.length) {
      if (this.values.length) {
        yield this.values.shift()!;
        continue;
      }
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
    }
  }
  abort(): Promise<void> {
    return (this.activeStop ??= this.stopOnce().finally(() => {
      this.activeStop = undefined;
    }));
  }
  private async stopOnce(): Promise<void> {
    this.cancelled = true;
    this.assertCurrent();
    if (!this.active && !this.uncertain) {
      releaseServerSession(this);
      return;
    }
    if (!this.turnId) throw Error('AGENT_STOP_SCOPE_UNAVAILABLE');
    type Receipt = {
      clientTurnId: string;
      verified?: boolean;
      alreadyTerminal?: boolean;
      status?: string;
    };
    let receipt = await this.options.api.request<Receipt>('/agents/respond/stop', {
      method: 'POST',
      body: { clientTurnId: this.turnId },
    });
    const deadline = Date.now() + 10000;
    while (
      receipt.clientTurnId === this.turnId &&
      !receipt.verified &&
      !receipt.alreadyTerminal &&
      receipt.status === 'stopping' &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      this.assertCurrent();
      receipt = await this.options.api.request<Receipt>(
        `/agents/respond/stop/${encodeURIComponent(this.turnId)}`,
      );
    }
    if (receipt.clientTurnId !== this.turnId || (!receipt.verified && !receipt.alreadyTerminal))
      throw Error('AGENT_STOP_OUTCOME_UNVERIFIED');
    this.stopSettled = receipt.verified ? 'verified' : 'already_terminal';
    this.ctrl?.abort();
    this.uncertain = false;
    releaseServerSession(this);
  }
  close(): void {
    if (!this.active && !this.uncertain) releaseServerSession(this);
  }
  async getDisplayName(): Promise<string | undefined> {
    return this.options.target.name || this.options.target.executionProvider;
  }
}
