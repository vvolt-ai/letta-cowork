import type { LettaCodeSession, SDKProtocolMessage } from '@letta-ai/letta-agent-sdk';
import type { ChatReasoningEffort } from '../../../../shared/chat-reasoning-effort.js';

export function isChatReasoningEffort(value: unknown): value is ChatReasoningEffort {
  return value === 'none' || value === 'minimal' || value === 'low' || value === 'medium' ||
    value === 'high' || value === 'xhigh' || value === 'max';
}

/** These are fields consumed by Letta Code's available-models catalog. No provider or model-name inference. */
export function advertisedReasoningEfforts(model: unknown): ChatReasoningEffort[] {
  const record = model as { reasoning_capabilities?: { supported_efforts?: unknown }; reasoning_levels?: unknown } | null;
  if (!record || typeof record !== 'object') return [];
  const supported = record.reasoning_capabilities?.supported_efforts;
  const levels = Array.isArray(supported) ? supported : record.reasoning_levels;
  return Array.isArray(levels) ? [...new Set(levels.filter(isChatReasoningEffort))] : [];
}

export function readReasoningEffort(settings: unknown): unknown {
  if (!settings || typeof settings !== 'object') return undefined;
  const { reasoning, reasoning_effort, effort } = settings as Record<string, unknown>;
  const nested = reasoning && typeof reasoning === 'object'
    ? (reasoning as Record<string, unknown>).reasoning_effort
    : undefined;
  return nested ?? reasoning_effort ?? effort;
}

export async function applyConversationEffort(
  session: Pick<LettaCodeSession, 'listModels' | 'sendCommand'>,
  runtime: { agent_id: string; conversation_id: string },
  modelHandle: string,
  reasoningEffort: ChatReasoningEffort,
  contextWindow: number | null | undefined,
  assertCurrent: () => void,
  confirm: () => Promise<boolean>,
) {
  const catalog = await session.listModels();
  assertCurrent();
  const slash = modelHandle.indexOf('/');
  const alias = catalog.byokProviderAliases?.[modelHandle.slice(0, slash)];
  const baseHandle = alias ? `${alias}${modelHandle.slice(slash)}` : modelHandle;
  const tiers = catalog.entries.filter((entry) => (entry.handle === modelHandle || entry.handle === baseHandle) &&
    entry.updateArgs?.reasoning_effort === reasoningEffort);
  const tier = tiers.find((entry) => entry.updateArgs?.context_window === contextWindow) ?? tiers[0];
  // Use Letta's preset when available and its native effort field for dynamic models.
  // The pinned SDK's convenience updateModel() type omits Max; the app-server protocol supports it.
  const payload = { model_handle: modelHandle, reasoning_effort: reasoningEffort,
    ...(tier ? { model_id: tier.id } : {}) };
  const result = await session.sendCommand<SDKProtocolMessage<'update_model_response'> & {
    runtime?: typeof runtime; success?: boolean; applied_to?: 'agent' | 'conversation'; model_handle?: string;
  }>(
    { type: 'update_model', runtime, payload }, { responseType: 'update_model_response', timeoutMs: 15000 },
  );
  assertCurrent();
  if (result.success !== true || result.applied_to !== 'conversation' ||
      (result.model_handle && result.model_handle !== modelHandle) ||
      (result.runtime && (result.runtime.agent_id !== runtime.agent_id || result.runtime.conversation_id !== runtime.conversation_id)))
    throw Error('SDK_MODEL_EFFORT_SCOPE_NOT_CONFIRMED');
  if (!await confirm()) throw Error('SDK_MODEL_EFFORT_NOT_CONFIRMED');
}
