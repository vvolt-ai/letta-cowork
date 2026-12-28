/** Main-process only. Registry errors never fall back to another provider or
 * local account. No API key, bearer token or agent instructions enter the DTO. */
export interface RegistryApi {
  readonly apiBaseUrl: string;
  request<T>(
    path: string,
    options?: { method?: 'GET' | 'POST'; body?: unknown; signal?: AbortSignal },
  ): Promise<T>;
}
export interface LettaRegistryTarget {
  agentId: string;
  executionProvider: 'letta';
  connectionId: string;
  requestedConnectionId: string;
  configurationRevision: number;
  runtime?: { enabled: boolean; desktopTransport: string };
  nativeConversationAdmission?: 'v1';
  name?: string;
  model?: string | null;
}
export type RegistryTarget = Omit<LettaRegistryTarget, 'executionProvider'> & {
  executionProvider: string;
};
export type NativeLettaRegistryTarget = LettaRegistryTarget & {
  runtime: { enabled: true; desktopTransport: 'letta-native' };
};
export function isNativeLettaRegistryTarget(target: RegistryTarget): target is NativeLettaRegistryTarget {
  return target.executionProvider === 'letta' && target.runtime?.enabled === true &&
    target.runtime.desktopTransport === 'letta-native';
}
export async function requireConversationRegistryTarget(
  api: RegistryApi,
  input: {
    conversationId: string;
    agentId?: string;
    connectionId?: string;
    expectedRuntimeBaseUrl: string;
    assertCurrent(): void;
    signal?: AbortSignal;
  },
): Promise<RegistryTarget> {
  input.signal?.throwIfAborted();
  input.assertCurrent();
  if (
    input.expectedRuntimeBaseUrl.replace(/\/$/, '') !==
    api.apiBaseUrl.replace(/\/$/, '') + '/letta/runtime'
  )
    throw Error('PROVIDER_REGISTRY_ORIGIN_MISMATCH');
  const requested = input.connectionId?.trim() || 'organization-default';
  const target = await api.request<RegistryTarget & { conversationId: string }>(
    '/agent-registry/conversation-target',
    {
      method: 'POST',
      body: {
        conversationId: input.conversationId,
        connectionId: requested,
        ...(input.agentId ? { agentId: input.agentId } : {}),
      },
      signal: input.signal,
    },
  );
  input.signal?.throwIfAborted();
  input.assertCurrent();
  if (
    target.conversationId !== input.conversationId ||
    typeof target.agentId !== 'string' ||
    !target.agentId ||
    target.requestedConnectionId !== requested ||
    typeof target.executionProvider !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(target.executionProvider) ||
    typeof target.connectionId !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target.connectionId) ||
    (requested !== 'organization-default' && target.connectionId !== requested) ||
    !Number.isInteger(target.configurationRevision) ||
    target.configurationRevision < 1 ||
    !target.runtime?.enabled ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(target.runtime.desktopTransport)
  )
    throw Error('PROVIDER_CONVERSATION_TARGET_MISMATCH');
  return Object.freeze({ ...target, runtime: Object.freeze({ ...target.runtime }) });
}
export async function requireRegistryTarget(
  api: RegistryApi,
  input: {
    agentId: string;
    connectionId?: string;
    expectedRuntimeBaseUrl: string;
    assertCurrent(): void;
    signal?: AbortSignal;
  },
): Promise<RegistryTarget> {
  input.signal?.throwIfAborted();
  input.assertCurrent();
  if (
    input.expectedRuntimeBaseUrl.replace(/\/$/, '') !==
    api.apiBaseUrl.replace(/\/$/, '') + '/letta/runtime'
  )
    throw Error('PROVIDER_REGISTRY_ORIGIN_MISMATCH');
  const requested = input.connectionId?.trim() || 'organization-default';
  const target = await api.request<RegistryTarget>('/agent-registry/execution-target', {
    method: 'POST',
    body: { agentId: input.agentId, connectionId: requested },
    signal: input.signal,
  });
  input.signal?.throwIfAborted();
  input.assertCurrent();
  if (
    target.agentId !== input.agentId ||
    target.requestedConnectionId !== requested ||
    typeof target.executionProvider !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(target.executionProvider) ||
    typeof target.connectionId !== 'string' ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(target.connectionId) ||
    (requested !== 'organization-default' && target.connectionId !== requested) ||
    !Number.isInteger(target.configurationRevision) ||
    target.configurationRevision < 1
  )
    throw Error('PROVIDER_REGISTRY_TARGET_MISMATCH');
  if (!target.runtime?.enabled || !/^[a-z][a-z0-9_-]{0,63}$/.test(target.runtime.desktopTransport))
    throw Error('EXECUTION_RUNTIME_NOT_ENABLED');
  return Object.freeze({ ...target, runtime: Object.freeze({ ...target.runtime }) });
}
export async function requireLettaRegistryTarget(
  api: RegistryApi,
  input: {
    agentId: string;
    connectionId?: string;
    expectedRuntimeBaseUrl: string;
    assertCurrent(): void;
    signal?: AbortSignal;
  },
): Promise<LettaRegistryTarget> {
  input.signal?.throwIfAborted();
  input.assertCurrent();
  if (
    input.expectedRuntimeBaseUrl.replace(/\/$/, '') !==
    api.apiBaseUrl.replace(/\/$/, '') + '/letta/runtime'
  )
    throw Error('PROVIDER_REGISTRY_ORIGIN_MISMATCH');
  const connectionId = input.connectionId?.trim() || 'organization-default';
  const target = await api.request<Record<string, unknown>>('/agent-registry/execution-target', {
    method: 'POST',
    body: { agentId: input.agentId, connectionId },
    signal: input.signal,
  });
  input.signal?.throwIfAborted();
  input.assertCurrent();
  if (target.executionProvider !== 'letta')
    throw Error('EXECUTION_PROVIDER_NOT_ENABLED_NO_LETTA_FALLBACK');
  if (
    target.agentId !== input.agentId ||
    target.requestedConnectionId !== connectionId ||
    typeof target.connectionId !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target.connectionId) ||
    (connectionId !== 'organization-default' && target.connectionId !== connectionId) ||
    !Number.isInteger(target.configurationRevision) ||
    Number(target.configurationRevision) < 1
  )
    throw Error('PROVIDER_REGISTRY_TARGET_MISMATCH');
  return Object.freeze(target as unknown as LettaRegistryTarget);
}

export async function discoverRegisteredLettaAgents(
  api: RegistryApi,
  input: {
    query: string;
    connectionId?: string;
    favoritesOnly?: boolean;
    assertCurrent(): void;
  },
): Promise<unknown[]> {
  input.assertCurrent();
  const page = await api.request<{ items: unknown[]; next_cursor: string | null }>(
    '/agent-registry/agents/letta/discover',
    {
      method: 'POST',
      body: {
        query: input.query,
        connectionId: input.connectionId?.trim() || 'organization-default',
        favoritesOnly: input.favoritesOnly ?? false,
      },
    },
  );
  input.assertCurrent();
  if (!Array.isArray(page.items) || page.next_cursor !== null)
    throw Error('PROVIDER_REGISTRY_DISCOVERY_INCOMPLETE');
  return page.items;
}
