import type { Letta } from '@letta-ai/letta-client';
import type { ConversationUsage } from '../../../shared/conversation-usage.js';
import { createLettaRuntimeClient, getLettaRuntimeConfig, veraRuntimeActorIdentity } from '../letta-runtime/index.js';

const RUN_LIMIT = 10;
const STEP_LIMIT = 50;
type UsageClient = Pick<Letta, 'conversations' | 'runs'>;

const tokenCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

export async function readConversationUsage(client: UsageClient, conversationId: string, agentId: string): Promise<ConversationUsage> {
  const request = { signal: AbortSignal.timeout(12_000), maxRetries: 0 };
  const conversation = await client.conversations.retrieve(conversationId, request);
  if (conversation.id !== conversationId || conversation.agent_id !== agentId) throw Error('CONVERSATION_USAGE_SCOPE_MISMATCH');
  const page = await client.runs.list({ conversation_id: conversationId, agent_id: agentId, limit: RUN_LIMIT + 1, order: 'desc', order_by: 'created_at' }, request);
  const runs = page.getPaginatedItems();
  if (runs.some(run => run.conversation_id !== conversationId || run.agent_id !== agentId || !run.id)) throw Error('CONVERSATION_USAGE_SCOPE_MISMATCH');
  let incomplete = runs.length > RUN_LIMIT;
  const ids = [...new Set(runs.map(run => run.id))].slice(0, RUN_LIMIT);
  const rows = new Map<string, ConversationUsage['rows'][number]>();
  const seen = new Set<string>();
  let runsRead = 0;
  // Bound concurrent fan-out and keep successful runs if a different one fails.
  for (let offset = 0; offset < ids.length; offset += 3) {
    const group = ids.slice(offset, offset + 3);
    const replies = await Promise.allSettled(group.map(id => client.runs.steps.list(id, { limit: STEP_LIMIT + 1 }, request)));
    for (const [index, reply] of replies.entries()) {
      if (reply.status === 'rejected') { incomplete = true; continue; }
      const steps = reply.value.getPaginatedItems();
      if (steps.some(step => (step.run_id && step.run_id !== group[index]) || (step.agent_id && step.agent_id !== agentId))) throw Error('CONVERSATION_USAGE_SCOPE_MISMATCH');
      runsRead++;
      incomplete ||= steps.length > STEP_LIMIT;
      for (const step of steps.slice(0, STEP_LIMIT)) {
        if (!step.id || seen.has(step.id)) continue;
        seen.add(step.id);
        const model = step.model_handle?.trim() || step.model?.trim() || 'Model not reported';
        const input = tokenCount(step.prompt_tokens) ? step.prompt_tokens : null;
        const output = tokenCount(step.completion_tokens) ? step.completion_tokens : null;
        if (input === null && output === null) { incomplete = true; continue; }
        incomplete ||= input === null || output === null;
        const row = rows.get(model) ?? { model, inputTokens: null, outputTokens: null, steps: 0 };
        if (input !== null) row.inputTokens = (row.inputTokens ?? 0) + input;
        if (output !== null) row.outputTokens = (row.outputTokens ?? 0) + output;
        row.steps++;
        rows.set(model, row);
      }
    }
  }
  if (ids.length && !runsRead) throw Error('CONVERSATION_USAGE_UNAVAILABLE');
  return { limit: RUN_LIMIT, runsRead, incomplete, rows: [...rows.values()] };
}

export async function getConversationUsage(conversationId: string, agentId: string, connectionId?: string) {
  if (typeof conversationId !== 'string' || !/^conv-[\w-]{1,100}$/.test(conversationId) ||
      typeof agentId !== 'string' || !/^agent-[\w-]{1,100}$/.test(agentId)) throw Error('Invalid conversation scope');
  const config = getLettaRuntimeConfig(connectionId);
  const actor = config.source === 'vera' ? veraRuntimeActorIdentity() : undefined;
  const usage = await readConversationUsage(createLettaRuntimeClient(connectionId), conversationId, agentId);
  if (actor && veraRuntimeActorIdentity() !== actor) throw Error('CONVERSATION_USAGE_SCOPE_CHANGED');
  return usage;
}
