import { expect, test, beforeEach } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useAppStore } from '../src/ui/store/useAppStore';
import { ConversationHeader } from '../src/ui/features/chat/components/ConversationHeader';
import { ConversationList } from '../src/ui/features/sidebar/components/ConversationList';
import { ChatTimeline } from '../src/ui/features/chat/components/ChatTimeline';
import { TEMPORARY_SESSION_ERROR } from '../src/electron/libs/runner/session-error-display';
const id = 'specific-error-fixture';
const emit = (event: any) => useAppStore.getState().handleServerEvent(event);
const state = () => useAppStore.getState().sessions[id];
beforeEach(() => {
  useAppStore.setState({
    sessions: {},
    activeSessionId: id,
    pendingStart: false,
    globalError: null,
    fetchSessionHistory: () => undefined,
  });
  emit({ type: 'session.status', payload: { sessionId: id, status: 'running' } });
  emit({ type: 'stream.user_prompt', payload: { sessionId: id, prompt: 'Fixture question' } });
});
test('exact error survives cleanup and clears only for the next accepted turn', () => {
  emit({
    type: 'session.status',
    payload: {
      sessionId: id,
      status: 'error',
      error: 'SDK_NATIVE_STARTUP_TIMEOUT api_key=PRIVATE_KEY',
    },
  });
  expect(state().ephemeral.errorDetails).toContain('SDK_NATIVE_STARTUP_TIMEOUT');
  expect(JSON.stringify(state().ephemeral)).not.toContain('PRIVATE_KEY');
  emit({ type: 'session.status', payload: { sessionId: id, status: 'idle' } });
  expect(state().ephemeral.errorDetails).toContain('SDK_NATIVE_STARTUP_TIMEOUT');
  emit({ type: 'stream.user_prompt', payload: { sessionId: id, prompt: 'New fixture question' } });
  expect(state().ephemeral.errorDetails).toBeUndefined();
});
test('failed SDK results keep diagnostic code and do not contaminate another chat', () => {
  emit({ type: 'session.status', payload: { sessionId: 'other-fixture', status: 'idle' } });
  emit({
    type: 'stream.message',
    payload: {
      sessionId: id,
      message: {
        type: 'result',
        success: false,
        errorCode: 'SDK_SESSION_INITIALIZATION_TIMEOUT',
        errorDetail: 'Initialization exceeded 90000ms',
        durationMs: 1,
      },
    },
  });
  expect(state().ephemeral.errorDetails).toContain('Initialization exceeded 90000ms');
  expect(state().ephemeral.errorDetails).toContain('SDK_SESSION_INITIALIZATION_TIMEOUT');
  expect(useAppStore.getState().sessions['other-fixture'].ephemeral.errorDetails).toBeUndefined();
});
test('header and sidebar show the actual failure rather than Needs attention', () => {
  const errorDetails = 'SDK_NATIVE_STARTUP_TIMEOUT';
  const header = renderToStaticMarkup(
    <ConversationHeader
      title='Fixture'
      agentName='Fixture agent'
      status='error'
      errorMessage={TEMPORARY_SESSION_ERROR}
      errorDetails={errorDetails}
    />,
  );
  const sidebar = renderToStaticMarkup(
    <ConversationList
      sessions={[
        {
          id,
          title: 'Fixture',
          updatedAt: Date.now(),
          lastPrompt: 'Fixture',
          ephemeralStatus: 'error',
          errorDetails,
        },
      ]}
      activeSessionId={id}
      onSelectSession={() => {}}
      onDeleteSession={() => {}}
      onRenameSession={() => {}}
    />,
  );
  for (const html of [header, sidebar]) {
    expect(html).toContain(errorDetails);
    expect(html).not.toContain('Needs attention');
  }
});
test('chat failure alert includes visible escaped diagnostics and safe guidance', () => {
  const html = renderToStaticMarkup(
    <ChatTimeline
      messages={[]}
      activeSessionId={id}
      agentStatus='error'
      showPartialMessage={false}
      errorMessage={TEMPORARY_SESSION_ERROR}
      errorDetails='SDK_NATIVE_STARTUP_TIMEOUT <fixture> api_key=PRIVATE_KEY'
    />,
  );
  expect(html).toContain('role="alert"');
  expect(html).toContain('SDK_NATIVE_STARTUP_TIMEOUT');
  expect(html).toContain('&lt;fixture&gt;');
  expect(html).not.toContain('PRIVATE_KEY');
  expect(html).toContain('5 minutes');
});
test('pending approval keeps its own status while failure diagnostics remain available', () => {
  const html = renderToStaticMarkup(
    <ConversationHeader
      title='Fixture'
      agentName='Fixture agent'
      status='waiting_approval'
      errorMessage={TEMPORARY_SESSION_ERROR}
      errorDetails='SDK_NATIVE_STARTUP_TIMEOUT'
    />,
  );
  expect(html).toContain('Waiting approval');
  expect(html).not.toContain('>SDK_NATIVE_STARTUP_TIMEOUT<');
});
test('a secondary timeout cannot overwrite the original unverified-stop diagnostic', () => {
  for (const error of ['SDK_STOP_NOT_VERIFIED', 'SDK_NATIVE_STARTUP_TIMEOUT'])
    emit({ type: 'session.status', payload: { sessionId: id, status: 'error', error } });
  expect(state().ephemeral.errorDetails).toBe('SDK_STOP_NOT_VERIFIED');
});
