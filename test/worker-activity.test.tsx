import { test, expect } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  reduceWorkerActivity,
  visibleWorkerActivities,
} from '../src/ui/features/chat/worker-activity';
import { WorkerActivityPanel } from '../src/ui/features/chat/components/WorkerActivityPanel';
import { useAppStore } from '../src/ui/store/useAppStore';
import type { OwnedWorkerActivity } from '../src/shared/worker-activity';

const now = Date.now();
const event = (extra: Partial<OwnedWorkerActivity> = {}): OwnedWorkerActivity => ({
  version: 1,
  workerId: 'subagent-fixture-1',
  agentId: 'agent-A',
  conversationId: 'conv-A',
  parentToolCallId: 'call-A',
  clientRunId: 'client-A',
  seq: 1,
  at: now,
  kind: 'state',
  state: 'running',
  ...extra,
});

test('tool results and errors are observations, not worker or parent completion', () => {
  let workers = reduceWorkerActivity([], event());
  workers = reduceWorkerActivity(
    workers,
    event({ kind: 'tool_start', action: 'command', actionId: 'i', seq: 2 }),
  );
  workers = reduceWorkerActivity(
    workers,
    event({ kind: 'tool_result', action: 'command', actionId: 'i', seq: 3, isError: true }),
  );
  expect(workers[0].status).toBe('running');
  expect(workers[0].actions[0].status).toBe('failed');
  expect(
    reduceWorkerActivity(
      workers,
      event({ seq: 4, kind: 'tool_start', action: 'command', actionId: 'i' }),
    ),
  ).toBe(workers);
  workers = reduceWorkerActivity(workers, event({ seq: 5, state: 'completed' }));
  expect(workers[0].status).toBe('completed');
  expect(reduceWorkerActivity(workers, event({ seq: 6, state: 'running' }))).toBe(workers);
});
test('late and mismatched ownership updates cannot steal or revive a worker', () => {
  const workers = reduceWorkerActivity([], event({ seq: 5 }));
  for (const extra of [
    { seq: 4 },
    { seq: 6, clientRunId: 'another-client' },
    { seq: 6, parentToolCallId: 'another-call' },
  ])
    expect(reduceWorkerActivity(workers, event(extra))).toBe(workers);
  const closed = reduceWorkerActivity(workers, event({ seq: 6, kind: 'channel_closed' }));
  expect(closed[0].status).toBe('running');
  expect(closed[0].updatesUnavailable).toBe(true);
  expect(reduceWorkerActivity(closed, event({ seq: 7 }))).toBe(closed);
});
test('parallel tasks stay distinct, metadata stays bounded and raw payload fields are never retained', () => {
  let workers = reduceWorkerActivity([], {
    ...event(),
    reasoning: 'PRIVATE_THOUGHT',
    output: 'PRIVATE_TOKEN',
  } as OwnedWorkerActivity);
  workers = reduceWorkerActivity(
    workers,
    event({ workerId: 'subagent-fixture-2', parentToolCallId: 'call-B' }),
  );
  expect(workers.length).toBe(2);
  expect(JSON.stringify(workers)).not.toContain('PRIVATE_');
  for (let i = 0; i < 40; i++)
    workers = reduceWorkerActivity(
      workers,
      event({ seq: 10 + i, kind: 'tool_start', actionId: `item-${i}`, action: 'files' }),
    );
  expect(workers.find((w) => w.workerId === 'subagent-fixture-1')!.actions.length).toBe(16);
  expect(workers.map((w) => w.workerId)).toEqual(['subagent-fixture-1', 'subagent-fixture-2']);
});
test('worker activity can arrive after the parent completed without changing parent authority, errors or freshness', () => {
  useAppStore.setState({ sessions: {}, activeSessionId: null });
  useAppStore.getState().handleServerEvent({
    type: 'session.status',
    payload: { sessionId: 'conv-A', status: 'completed', agentId: 'agent-A' },
  });
  useAppStore.getState().handleServerEvent({
    type: 'session.status',
    payload: { sessionId: 'conv-B', status: 'idle', agentId: 'agent-B' },
  });
  const before = useAppStore.getState().sessions['conv-A'];
  const other = useAppStore.getState().sessions['conv-B'];
  useAppStore.getState().handleServerEvent({
    type: 'worker.activity',
    payload: { sessionId: 'conv-A', activity: event() },
  });
  const after = useAppStore.getState().sessions['conv-A'];
  expect(after.status).toBe(before.status);
  expect(after.ephemeral).toBe(before.ephemeral);
  expect(after.latestClientRunId).toBe(before.latestClientRunId);
  expect(after.updatedAt).toBe(before.updatedAt);
  expect(after.workerActivities?.length).toBe(1);
  expect(useAppStore.getState().sessions['conv-B']).toBe(other);
  useAppStore.getState().handleServerEvent({
    type: 'worker.activity',
    payload: { sessionId: 'conv-A', activity: event({ seq: 2, agentId: 'agent-B' }) },
  });
  expect(useAppStore.getState().sessions['conv-A']).toBe(after);
  useAppStore.getState().handleServerEvent({
    type: 'worker.activity',
    payload: { sessionId: 'deleted-session', activity: event() },
  });
  expect(useAppStore.getState().sessions['deleted-session']).toBeUndefined();
});
test('rendered worker status has controlled labels, honest silence and explicit channel-loss uncertainty', () => {
  const workers = reduceWorkerActivity([], event({ at: Date.now() - 60000 }));
  const html = renderToStaticMarkup(createElement(WorkerActivityPanel, { workers }));
  expect(html).toContain('No new Codex tool/status event');
  expect(html).toContain('Completion is not confirmed');
  const closed = reduceWorkerActivity(workers, event({ seq: 2, kind: 'channel_closed' }));
  const lost = renderToStaticMarkup(createElement(WorkerActivityPanel, { workers: closed }));
  expect(lost).toContain('task status unverified');
  expect(lost).not.toContain('Task completed');
  expect(renderToStaticMarkup(createElement(WorkerActivityPanel, {}))).toBe('');
});

test('successful completion removes its live card but preserves active, failed and unverified tasks', () => {
  let workers = reduceWorkerActivity([], event());
  workers = reduceWorkerActivity(
    workers,
    event({ workerId: 'subagent-fixture-2', parentToolCallId: 'call-B' }),
  );
  workers = reduceWorkerActivity(workers, event({ seq: 2, state: 'completed' }));
  const html = renderToStaticMarkup(createElement(WorkerActivityPanel, { workers }));
  expect(html).not.toContain('ixture-1');
  expect(html).toContain('ixture-2');
  expect(renderToStaticMarkup(createElement(WorkerActivityPanel, { workers: [workers[0]] }))).toBe(
    '',
  );
  const failed = reduceWorkerActivity([], event({ state: 'failed' }));
  expect(renderToStaticMarkup(createElement(WorkerActivityPanel, { workers: failed }))).toContain(
    'Task failed',
  );
});

test('identical raw conversation IDs cannot carry worker activity across connections or agents', () => {
  const workers = reduceWorkerActivity([], event({ lettaConnectionId: 'connection-A' }));
  expect(
    visibleWorkerActivities(workers, {
      id: 'conv-A',
      agentId: 'agent-A',
      lettaConnectionId: 'connection-A',
    }),
  ).toHaveLength(1);
  expect(
    visibleWorkerActivities(workers, {
      id: 'conv-A',
      agentId: 'agent-A',
      lettaConnectionId: 'connection-B',
    }),
  ).toHaveLength(0);
  expect(
    visibleWorkerActivities(workers, {
      id: 'conv-A',
      agentId: 'agent-B',
      lettaConnectionId: 'connection-A',
    }),
  ).toHaveLength(0);
  expect(reduceWorkerActivity(workers, event({ seq: 2, lettaConnectionId: 'connection-B' }))).toBe(
    workers,
  );
});
