import type { OwnedWorkerActivity, WorkerActivityView } from '../../../shared/worker-activity';

const id = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,180}$/.test(value);
export function reduceWorkerActivity(
  current: WorkerActivityView[],
  event: OwnedWorkerActivity,
  now = Date.now(),
): WorkerActivityView[] {
  if (
    !event ||
    event.version !== 1 ||
    !id(event.workerId) ||
    !event.workerId.startsWith('subagent-') ||
    !id(event.clientRunId) ||
    !id(event.agentId) ||
    !id(event.conversationId) ||
    !id(event.parentToolCallId) ||
    !Number.isSafeInteger(event.seq) ||
    event.seq < 1 ||
    !Number.isFinite(event.at) ||
    event.at < 1 ||
    event.at > now + 5000
  )
    return current;
  if (
    event.kind === 'state' &&
    !['queued', 'running', 'completed', 'failed'].includes(event.state ?? '')
  )
    return current;
  if (event.kind === 'tool_start' || event.kind === 'tool_result') {
    if (
      !id(event.actionId) ||
      !['command', 'files', 'search', 'web', 'mcp', 'tool'].includes(event.action ?? '')
    )
      return current;
  } else if (event.kind !== 'state' && event.kind !== 'channel_closed') return current;
  const previous = current.find((w) => w.workerId === event.workerId);
  if (
    previous &&
    (previous.parentToolCallId !== event.parentToolCallId ||
      previous.clientRunId !== event.clientRunId ||
      previous.agentId !== event.agentId ||
      previous.conversationId !== event.conversationId ||
      (previous.lettaConnectionId ?? '') !== (event.lettaConnectionId ?? '') ||
      event.seq <= previous.seq ||
      previous.updatesUnavailable ||
      ['completed', 'failed'].includes(previous.status))
  )
    return current;
  if (!previous && event.kind === 'channel_closed') return current;
  const next: WorkerActivityView = previous
    ? { ...previous, actions: [...previous.actions] }
    : {
        agentId: event.agentId,
        conversationId: event.conversationId,
        lettaConnectionId: event.lettaConnectionId,
        workerId: event.workerId,
        parentToolCallId: event.parentToolCallId,
        clientRunId: event.clientRunId,
        seq: event.seq,
        status: 'running',
        startedAt: event.at,
        updatedAt: event.at,
        actions: [],
      };
  if (event.kind === 'channel_closed') next.updatesUnavailable = true;
  else if (event.kind === 'state') next.status = event.state ?? next.status;
  else {
    if (!event.actionId || !event.action) return current;
    const index = next.actions.findIndex((a) => a.id === event.actionId);
    const old = next.actions[index];
    // Duplicate notifications do not refresh activity or restart completed calls.
    if (old && (event.kind === 'tool_start' || old.status !== 'running')) return current;
    const action = {
      id: event.actionId,
      action: event.action,
      startedAt: old?.startedAt ?? event.at,
      status:
        event.kind === 'tool_start'
          ? ('running' as const)
          : event.isError
            ? ('failed' as const)
            : ('completed' as const),
      ...(event.kind === 'tool_result' ? { finishedAt: event.at } : {}),
    };
    if (index < 0) next.actions.push(action);
    else next.actions[index] = action;
    next.actions = next.actions.slice(-16);
  }
  next.seq = event.seq;
  if (event.kind !== 'channel_closed') next.updatedAt = Math.max(next.updatedAt, event.at);
  return previous
    ? current.map((w) => (w.workerId === event.workerId ? next : w))
    : [...current, next].slice(-24);
}

export function visibleWorkerActivities(
  workers: WorkerActivityView[],
  owner: { id: string; agentId?: string; lettaConnectionId?: string },
): WorkerActivityView[] {
  return workers.filter(
    (w) =>
      w.conversationId === owner.id &&
      w.agentId === owner.agentId &&
      (w.lettaConnectionId ?? '') === (owner.lettaConnectionId ?? ''),
  );
}
