import type { SDKInitMessage, SDKMessage, SendMessage } from '@letta-ai/letta-agent-sdk';
import { getVeraCoworkApiClient } from '../../api/index.js';
import {
  requireRegistryTarget,
  requireConversationRegistryTarget,
  type RegistryTarget,
  type RegistryApi,
} from '../../services/agents/provider-registry.js';
import { createSdkSession, resumeSdkSession, type DesktopSdkSessionOptions } from './sdk/index.js';
import type { RunnerAgentSession } from './types.js';
import { ServerAgentSession } from './server-agent-session.js';
import { bindRuntimeSessionOwner } from './runtime-session-ownership.js';

export interface RuntimeSessionFactoryContext {
  target: RegistryTarget;
  settings: DesktopSdkSessionOptions;
  readmit(): Promise<RegistryTarget>;
  assertCurrent(): void;
}
type DispatchSettings = DesktopSdkSessionOptions & { agentScopeHint?: string };
export class RuntimeSessionFactories {
  private readonly factories = new Map<
    string,
    (context: RuntimeSessionFactoryContext) => RunnerAgentSession
  >();
  register(
    id: string,
    create: (context: RuntimeSessionFactoryContext) => RunnerAgentSession,
  ): void {
    if (this.factories.has(id)) throw Error('DUPLICATE_RUNTIME_SESSION_FACTORY');
    this.factories.set(id, create);
  }
  create(context: RuntimeSessionFactoryContext): RunnerAgentSession {
    const factory = this.factories.get(context.target.runtime!.desktopTransport);
    if (!factory) throw Error('DESKTOP_RUNTIME_TRANSPORT_UNAVAILABLE');
    return factory(context);
  }
}
export const runtimeSessionFactories = new RuntimeSessionFactories();
runtimeSessionFactories.register('letta-native', ({ target, settings }) =>
  settings.conversationId
    ? resumeSdkSession(settings.conversationId, { ...settings, agentId: target.agentId })
    : createSdkSession(target.agentId, settings),
);
runtimeSessionFactories.register(
  'server',
  ({ target, settings, readmit, assertCurrent }) =>
    new ServerAgentSession({
      target,
      api: getVeraCoworkApiClient().captureOwnedRequestScope(),
      conversationId: settings.conversationId,
      accountScopeKey: settings.scope!.key,
      permissionMode: settings.permissionMode,
      requestedModel: settings.model,
      readmit,
      assertCurrent,
    }),
);

/** Deferred creation chooses the registered transport BEFORE opening a native
 * session. Resume learns its actual owner through the metadata authority. */
export class ProviderDispatchedSession implements RunnerAgentSession {
  private delegate?: RunnerAgentSession;
  private initialized?: Promise<SDKInitMessage>;
  private target?: RegistryTarget;
  private readonly ctrl = new AbortController();
  private readonly api: RegistryApi;
  constructor(
    private readonly settings: DispatchSettings,
    private readonly factories = runtimeSessionFactories,
    private readonly ports?: { api: RegistryApi; assertCurrent(): void },
  ) {
    this.api = ports?.api ?? getVeraCoworkApiClient();
  }
  get agentId() {
    return this.delegate?.agentId || this.target?.agentId || this.settings.agentId || null;
  }
  get conversationId() {
    return this.delegate?.conversationId || this.settings.conversationId || null;
  }
  get accountScopeKey() {
    return this.settings.scope!.key;
  }
  get connectionId() {
    return this.delegate?.connectionId;
  }
  get cancellationRequested() {
    return this.ctrl.signal.aborted || this.delegate?.cancellationRequested || false;
  }
  get usesDesktopSdk() {
    return this.delegate?.usesDesktopSdk ?? false;
  }
  get planMode() {
    return this.delegate?.planMode;
  }
  private assertCurrent = () => {
    this.settings.scope!.assertCurrent();
    if (this.ports) this.ports.assertCurrent();
    else if (this.api !== getVeraCoworkApiClient()) throw Error('AGENT_API_ACTOR_CHANGED');
  };
  private readmit = () =>
    requireRegistryTarget(this.api, {
      agentId: this.target?.agentId || this.settings.agentId!,
      connectionId: this.settings.lettaConnectionId,
      expectedRuntimeBaseUrl: this.settings.scope!.config.baseURL,
      assertCurrent: this.assertCurrent,
      signal: this.ctrl.signal,
    });
  initialize(): Promise<SDKInitMessage> {
    return (this.initialized ??= this.initializeOnce());
  }
  private async initializeOnce(): Promise<SDKInitMessage> {
    this.assertCurrent();
    this.ctrl.signal.throwIfAborted();
    const scope = this.settings.scope!;
    this.target = this.settings.conversationId
      ? await requireConversationRegistryTarget(this.api, {
          conversationId: this.settings.conversationId,
          agentId: this.settings.agentScopeHint || this.settings.agentId,
          connectionId: this.settings.lettaConnectionId,
          expectedRuntimeBaseUrl: scope.config.baseURL,
          assertCurrent: this.assertCurrent,
          signal: this.ctrl.signal,
        })
      : await this.readmit();
    this.assertCurrent();
    this.ctrl.signal.throwIfAborted();
    if (
      this.settings.conversationId &&
      this.settings.agentId &&
      this.target.agentId !== this.settings.agentId
    )
      throw Error('AGENT_SESSION_OWNER_CHANGED');
    if (this.settings.reasoningEffort !== undefined && this.target.runtime?.desktopTransport !== 'letta-native')
      throw Error('SDK_MODEL_EFFORT_UNSUPPORTED_TRANSPORT');
    this.delegate = this.factories.create({
      target: this.target,
      settings: this.settings,
      readmit: this.readmit,
      assertCurrent: this.assertCurrent,
    });
    bindRuntimeSessionOwner(this.delegate, this);
    const result = await this.delegate.initialize();
    this.assertCurrent();
    if (
      result.agentId !== this.target.agentId ||
      (this.settings.conversationId && result.conversationId !== this.settings.conversationId)
    )
      throw Error('AGENT_SESSION_OWNER_CHANGED');
    return result;
  }
  async send(message: SendMessage): Promise<void> {
    await this.initialize();
    this.assertCurrent();
    this.ctrl.signal.throwIfAborted();
    return this.delegate!.send(message);
  }
  async *stream(): AsyncGenerator<SDKMessage> {
    await this.initialize();
    yield* this.delegate!.stream();
  }
  async abort(): Promise<void> {
    this.ctrl.abort();
    if (this.delegate) await this.delegate.abort();
  }
  close(): void {
    this.delegate?.close?.();
  }
  async getDisplayName(): Promise<string | undefined> {
    return this.delegate?.getDisplayName?.();
  }
}
