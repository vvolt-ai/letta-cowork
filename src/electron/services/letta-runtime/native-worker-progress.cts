import { createWriteStream } from 'node:fs';
import type {
  WorkerActivityPacket,
  WorkerAction,
  WorkerState,
} from '../../../shared/worker-activity.js';

const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const id = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,180}$/.test(value);
const states: Record<string, WorkerState> = {
  pending: 'queued',
  running: 'running',
  completed: 'completed',
  error: 'failed',
};
const action = (value: unknown): WorkerAction => {
  if (
    ['exec_command', 'shell', 'command_execution', 'commandExecution', 'Bash'].includes(
      String(value),
    )
  )
    return 'command';
  if (['apply_patch', 'file_change', 'fileChange', 'Write', 'Edit'].includes(String(value)))
    return 'files';
  if (['search', 'grep', 'file_search'].includes(String(value))) return 'search';
  if (['web_search', 'webSearch', 'WebSearch', 'web.run'].includes(String(value))) return 'web';
  if (typeof value === 'string' && /^(mcp__|mcp_tool_call)/.test(value)) return 'mcp';
  return 'tool';
};
/** Reproject untrusted input: never return arbitrary fields, strings, commands or output. */
export function normalizeWorkerPacket(input: unknown): WorkerActivityPacket | undefined {
  const p = record(input);
  if (
    !p ||
    p.version !== 1 ||
    !id(p.workerId) ||
    !p.workerId.startsWith('subagent-') ||
    !id(p.agentId) ||
    !id(p.conversationId) ||
    !id(p.parentToolCallId) ||
    !Number.isSafeInteger(p.seq) ||
    Number(p.seq) < 1 ||
    typeof p.at !== 'number' ||
    !Number.isFinite(p.at) ||
    p.at < 1
  )
    return;
  const base = {
    version: 1 as const,
    workerId: p.workerId,
    agentId: p.agentId,
    conversationId: p.conversationId,
    parentToolCallId: p.parentToolCallId,
    seq: Number(p.seq),
    at: p.at,
  };
  if (p.kind === 'state' && ['queued', 'running', 'completed', 'failed'].includes(String(p.state)))
    return { ...base, kind: 'state', state: p.state as WorkerState };
  if (
    ['tool_start', 'tool_result'].includes(String(p.kind)) &&
    id(p.actionId) &&
    ['command', 'files', 'search', 'web', 'mcp', 'tool'].includes(String(p.action))
  )
    return {
      ...base,
      kind: p.kind as 'tool_start' | 'tool_result',
      actionId: p.actionId,
      action: p.action as WorkerAction,
      ...(p.kind === 'tool_result' ? { isError: p.isError === true } : {}),
    };
}

/** Exports a testable metadata-only producer. No free text or reasoning crosses this boundary. */
export function createWorkerProgressEmitter(
  write: (packet: WorkerActivityPacket) => void,
  now = Date.now,
) {
  let seq = 0;
  const lastState = new Map<string, WorkerState>();
  return (rawOwner: unknown, rawEvent: unknown) => {
    try {
      const owner = record(rawOwner),
        event = record(rawEvent);
      if (
        !owner ||
        owner.type !== 'Codex' ||
        !event ||
        !id(owner.id) ||
        !id(owner.parentAgentId) ||
        !id(owner.parentConversationId) ||
        !id(owner.toolCallId)
      )
        return;
      const base = {
        version: 1 as const,
        workerId: owner.id,
        agentId: owner.parentAgentId,
        conversationId: owner.parentConversationId,
        parentToolCallId: owner.toolCallId,
        seq: 0,
        at: now(),
      };
      let packet: WorkerActivityPacket;
      if (event.type === 'task_state') {
        const state = Object.hasOwn(states, String(owner.status))
          ? states[String(owner.status)]
          : undefined;
        if (!state || lastState.get(owner.id) === state) return;
        if (['completed', 'failed'].includes(lastState.get(owner.id) ?? '')) return;
        if (lastState.size >= 256 && !lastState.has(owner.id)) return;
        lastState.set(owner.id, state);
        packet = { ...base, kind: 'state', state };
      } else if (event.type === 'tool_call' && id(event.id)) {
        packet = { ...base, kind: 'tool_start', actionId: event.id, action: action(event.name) };
      } else if (event.type === 'tool_result' && id(event.tool_call_id)) {
        packet = {
          ...base,
          kind: 'tool_result',
          actionId: event.tool_call_id,
          action: action(event.name),
          isError: event.is_error === true,
        };
      } else return;
      write({ ...packet, seq: ++seq });
    } catch {
      /* Progress cannot fail or block a worker's execution. */
    }
  };
}

export function bindWorkerProgressPipe(fd: string | undefined) {
  if (fd !== '3') return () => {};
  const stream = createWriteStream('', { fd: 3, autoClose: false });
  let failed = false;
  stream.on('error', () => {
    failed = true;
  });
  return createWorkerProgressEmitter((packet) => {
    if (!failed && stream.writableLength < 32768) stream.write(JSON.stringify(packet) + '\n');
  });
}
