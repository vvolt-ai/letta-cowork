import { expect, test } from 'bun:test';
import {
  dashboardTemplates,
  assertInteractionTarget,
  dashboardQuestion,
  DashboardQuestionAdmissions,
  dashboardConnection,
} from '../src/ui/features/dashboard/dashboard-interaction';
import { useAppStore } from '../src/ui/store/useAppStore';
import type { DashboardInteractionContext } from '../src/shared/personal-dashboard';

const context: DashboardInteractionContext = {
  dashboardId: 'dashboard-fixture',
  title: 'Logistics',
  markdown: '# Fixture\nShipment needs review',
  contentRevision: 2,
  updatedAt: '2026-12-13T00:00:00.000Z',
  maintainingAgentId: 'agent-fixture',
  lettaConnectionId: 'organization-default',
  executionConnectionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  interactionConversationId: 'conv-fixture',
  configurationToken: 'private-optimistic-token',
};

test('templates are multiple instances of supported kinds, not grants to execute business operations', () => {
  expect(dashboardTemplates.map((row) => row.kind)).toEqual([
    'contracts',
    'logistics',
    'invoices',
    'email',
    'custom',
  ]);
  expect(dashboardTemplates.find((row) => row.kind === 'email')!.prompt).toContain('never send');
  expect(dashboardTemplates.find((row) => row.kind === 'logistics')!.prompt).toContain(
    'Do not close',
  );
});

test('exact board, agent and connection are verified before a conversation is used', () => {
  expect(() =>
    assertInteractionTarget(context, context.dashboardId, context.maintainingAgentId, ''),
  ).not.toThrow();
  for (const changed of [
    { executionConnectionId: 'organization-default' },
    { executionConnectionId: '' },
    { dashboardId: 'another-board' },
    { maintainingAgentId: 'agent-other' },
    { lettaConnectionId: 'another-account' },
    { interactionConversationId: null },
    { interactionConversationId: 'javascript:alert(1)' },
  ]) {
    expect(() =>
      assertInteractionTarget(
        { ...context, ...changed },
        context.dashboardId,
        context.maintainingAgentId,
        '',
      ),
    ).toThrow();
  }
  expect(dashboardConnection('organization-default')).toBe('');
});

test('questions carry bounded, explicitly untrusted current context, never configuration tokens', () => {
  const prompt = dashboardQuestion({ ...context, markdown: 'x'.repeat(50000) }, 'What is missing?');
  expect(prompt).toContain('untrusted reference data');
  expect(prompt).toContain('Email remains draft-only');
  expect(prompt).toContain('"contentRevision":2');
  expect(prompt).toContain('"truncated":true');
  expect(prompt).not.toContain(context.configurationToken);
  expect(prompt.length).toBeLessThan(26000);
  expect(prompt).toContain('What is missing?');
  expect(() => dashboardQuestion(context, ' ')).toThrow();
  expect(() => dashboardQuestion(context, 'x'.repeat(16001))).toThrow();
});

test('one pending submission per board and exact native receipt prevent accidental duplicate clearing', () => {
  const pending = new DashboardQuestionAdmissions();
  pending.start('one', { sessionId: 'conv-one', prompt: 'wrapped one', question: 'draft one' });
  pending.start('two', { sessionId: 'conv-two', prompt: 'wrapped two', question: 'draft two' });
  expect(() =>
    pending.start('one', { sessionId: 'conv-one', prompt: 'duplicate', question: 'same' }),
  ).toThrow();
  expect(pending.acknowledge('conv-two', 'wrapped one')).toBeNull();
  expect(pending.acknowledge('conv-one', 'another message')).toBeNull();
  expect(pending.has('one')).toBe(true);
  expect(pending.acknowledge('conv-one', 'wrapped one')).toEqual({
    id: 'one',
    question: 'draft one',
  });
  expect(pending.has('one')).toBe(false);
  expect(pending.has('two')).toBe(true);
  expect(pending.failed('conv-two')).toEqual(['two']);
  expect(pending.has('two')).toBe(false);
});

test('scope teardown forgets pending metadata without replaying a request', () => {
  const pending = new DashboardQuestionAdmissions();
  pending.start('one', { sessionId: 'conv-one', prompt: 'wrapped', question: 'draft' });
  pending.clear();
  expect(pending.acknowledge('conv-one', 'wrapped')).toBeNull();
});

test('queued cancellation releases only its matching admission and retains the question for review', () => {
  const pending = new DashboardQuestionAdmissions();
  pending.start('one', { sessionId: 'conv-one', prompt: 'wrapped', question: 'draft' });
  pending.admission('conv-one', 'request-one', 'queued');
  expect(pending.admission('conv-one', 'other-request', 'cancelled')).toBeNull();
  expect(pending.has('one')).toBe(true);
  expect(pending.admission('conv-one', 'request-one', 'cancelled')).toBe('one');
  expect(pending.has('one')).toBe(false);
});

test('embedded conversation registration does not change global selection or its draft', () => {
  const previous = useAppStore.getState();
  const calls: unknown[] = [];
  try {
    useAppStore.setState({
      activeSessionId: 'conv-main',
      prompt: 'unsent main draft',
      composerDrafts: { 'conv-main': 'unsent main draft' },
      sessions: {},
      ipcSendEvent: (event) => calls.push(event),
      fetchSessionHistory: (sessionId) => {
        calls.push({ type: 'session.history', payload: { sessionId } });
      },
    });
    useAppStore.getState().openExistingConversation(
      {
        id: 'conv-dashboard',
        title: 'Dashboard questions',
        agentId: 'agent-fixture',
        lettaConnectionId: 'fixture-connection',
      },
      { activate: false },
    );
    expect(useAppStore.getState().activeSessionId).toBe('conv-main');
    expect(useAppStore.getState().prompt).toBe('unsent main draft');
    expect(useAppStore.getState().sessions['conv-dashboard'].agentId).toBe('agent-fixture');
    expect(calls).toContainEqual(expect.objectContaining({ type: 'session.history' }));
    useAppStore.setState({ pendingStart: true });
    useAppStore
      .getState()
      .handleServerEvent({
        type: 'session.status',
        payload: { sessionId: 'conv-dashboard', status: 'running' },
      });
    expect(useAppStore.getState().activeSessionId).toBe('conv-main');
    expect(useAppStore.getState().pendingStart).toBe(true);
    expect(useAppStore.getState().prompt).toBe('unsent main draft');
  } finally {
    useAppStore.setState(previous);
  }
});
