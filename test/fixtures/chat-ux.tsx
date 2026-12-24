// Real workspace, reducer and streaming hook; fake IPC only. No agent/API calls.
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatWorkspace } from '../../src/ui/features/chat/components/ChatWorkspace';
import { AttachmentPreview } from '../../src/ui/features/chat/components/PromptInput/AttachmentPreview';
import { useMessageWindow } from '../../src/ui/hooks/useMessageWindow';
import { useAppStore } from '../../src/ui/store/useAppStore';
import { clearAssistantDraft } from '../../src/ui/store/assistantDraftStore';
import { sendProgress } from '../../src/ui/utils/send-progress';
import '../../src/ui/index.css';

const id = 'chat-ux-fixture';
const calls: unknown[] = [];
const externalUrls: string[] = [];
Object.assign(window, {
  electron: {
    getLettaEnv: async () => ({}),
    listLettaModels: async () => [],
    getLettaAgent: async () => null,
    openExternal: async (url: string) => { externalUrls.push(url); },
  },
});
useAppStore.setState({
  sessions: {},
  activeSessionId: id,
  prompt: '',
  fetchSessionHistory: () => undefined,
  ipcSendEvent: (event) => calls.push(event),
  notifications: [],
  pendingStart: false,
});
const emit = (message: any) =>
  useAppStore
    .getState()
    .handleServerEvent({ type: 'stream.message', payload: { sessionId: id, message } });
function stage(name: string) {
  sendProgress.reset();
  clearAssistantDraft(id);
  useAppStore.setState({ sessions: {}, activeSessionId: id, prompt: '', pendingStart: false });
  useAppStore.getState().handleServerEvent({
    type: 'stream.user_prompt',
    payload: { sessionId: id, prompt: 'Review our message interface and propose improvements.' },
  });
  useAppStore
    .getState()
    .handleServerEvent({ type: 'session.status', payload: { sessionId: id, status: 'running' } });
  if (name === 'thinking') return;
  if (name === 'inline-images') {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
    useAppStore.getState().handleServerEvent({ type: 'session.history', payload: {
      sessionId: id, status: 'completed', hasMore: false,
      messages: [
        { type: 'tool_result', uuid: 'image-tool', toolCallId: 'tool-image', content: 'Screenshot', isError: false, inlineImages: [image] },
        { type: 'assistant', uuid: 'image-assistant', content: '', inlineImages: [image] },
      ] as any,
    } });
    return;
  }
  if (name === 'cold-start') {
    // Automatic app-start hydration returns after the user's accepted prompt,
    // while native startup is still emitting queue/loop messages, not text.
    useAppStore.getState().handleServerEvent({type:'session.history',payload:{sessionId:id,status:'idle',messages:[],hasMore:false}});
    emit({type:'queue_update'});
    emit({type:'loop_status'});
    return;
  }
  emit({
    type: 'assistant',
    uuid: 'message-update',
    content: 'I’ll inspect the message and progress components.',
    clientRunId: 'input-fixture',
    runId: 'api-fixture',
  });
  emit({
    type: 'tool_call',
    toolCallId: 'tool-fixture',
    toolName: 'exec_command',
    toolInput: {
      description: 'Inspecting message and progress components',
      cmd: 'fixture command — never executed',
    },
    clientRunId: 'input-fixture',
  });
  if (name === 'tools') return;
  if (name === 'parallel') {
    emit({ type: 'tool_call', toolCallId: 'second-fixture', toolName: 'Read',
      toolInput: { description: 'Reading regression fixtures', path: 'fixture.ts' } });
    emit({ type: 'reasoning', id: 'parallel-summary', content: 'Public summary update' });
    return;
  }
  emit({
    type: 'tool_result',
    toolCallId: 'tool-fixture',
    toolName: 'exec_command',
    content: 'Read two fixture components.',
    clientRunId: 'input-fixture',
  });
  if (name === 'between-tools') return;
  if (name === 'headings') {
    useAppStore.setState({ showReasoningInChat: true });
    emit({ type: 'reasoning', id: 'headings-fixture',
      content: '**Reviewing tracked changes****Running focused tests****Checking asset references**' });
    return;
  }
  if (name === 'quiet') {
    clearAssistantDraft(id);
    const at = Date.now() - 30000;
    useAppStore.setState(state => ({ sessions: { ...state.sessions, [id]: {
      ...state.sessions[id],
      messages: state.sessions[id].messages.map(message => ({ ...message, createdAt: at })),
      ephemeral: { ...state.sessions[id].ephemeral, turnStartedAt: at - 10000,
        activityAt: at, tools: state.sessions[id].ephemeral.tools.map(tool => ({ ...tool,
          startedAt: at - 5000, finishedAt: at })) },
    } } }));
    return;
  }
  if (name === 'approval') {
    useAppStore.getState().handleServerEvent({
      type: 'permission.request',
      payload: {
        sessionId: id,
        toolUseId: 'approval-fixture',
        toolName: 'Read',
        input: { path: 'fixture.ts' },
      },
    });
    return;
  }
  const answer = name === 'links'
    ? '[Release notes](https://example.test/releases?q=one&sort=asc#notes) and [Guide](https://example.test/guide)'
    : name === 'bare-link'
      ? 'https://example.test/plain'
      : 'Here is the proposed design.\n\nKeep the conversation readable, with compact progress and optional activity details.';
  emit({
    type: 'assistant',
    uuid: 'message-answer',
    content: answer,
    clientRunId: 'input-fixture',
    runId: 'api-fixture',
  });
  if (name === 'verifying') {
    emit({
      type: 'loop_status',
      status: 'PROCESSING_API_RESPONSE',
      completionPhase: 'verifying',
      clientRunId: 'input-fixture',
    });
    return;
  }
  if (name === 'responding') return;
  if (name === 'stopping') {
    useAppStore.setState((state) => ({
      sessions: {
        ...state.sessions,
        [id]: {
          ...state.sessions[id],
          ephemeral: {
            ...state.sessions[id].ephemeral,
            stopState: 'stopping',
            stopRequestId: 'fixture-stop',
          },
        },
      },
    }));
    return;
  }
  if (name === 'error' || name === 'timeout') {
    emit({
      type: 'result',
      success: false,
      error: name === 'timeout' ? 'SDK_NATIVE_STARTUP_TIMEOUT: worker did not become ready; api_key=PRIVATE_FIXTURE_KEY' : 'SDK_NETWORK_ERROR',
      durationMs: 1,
      clientRunId: 'input-fixture',
    });
    return;
  }
  emit({
    type: 'result',
    success: true,
    result: 'I’ll inspect the message and progress components.' + answer,
    durationMs: 1,
    clientRunId: 'input-fixture',
  });
  if (name === 'content' || name === 'content-json') {
    useAppStore.setState((state) => ({
      sessions: {
        ...state.sessions,
        [id]: {
          ...state.sessions[id],
          messages: [
            ...state.sessions[id].messages,
            {
              type: 'user_prompt',
              id: 'runtime',
              prompt:
                name === 'content-json'
                  ? '{"value":9007199254740993,"duplicate":1,"duplicate":2}'
                  : '<task-notification><summary>Fixture finished</summary><result>' +
                    'technical fixture output\n'.repeat(80) +
                    '</result></task-notification>',
              origin: 'task_notification',
              createdAt: Date.now(),
            },
          ],
        },
      },
    }));
  }
}
stage('thinking');
Object.assign(window, {
  chatFixture: {
    stage,
    calls,
    title: () => useAppStore.getState().sessions[id]?.title,
    externalUrls,
    emit,
    append: () =>
      emit({
        type: 'assistant',
        uuid: 'message-answer',
        content: ' Additional streamed text.',
        clientRunId: 'input-fixture',
        runId: 'api-fixture',
      }),
  },
});

function Fixture() {
  const session = useAppStore((state) => state.sessions[id]);
  const [follow, setFollow] = useState(true);
  const [attachment, setAttachment] = useState(false);
  const scroll = useRef<HTMLDivElement>(null),
    end = useRef<HTMLDivElement>(null);
  const messages = useMessageWindow(session.messages, id, end, follow);
  return (
    <div className='flex h-screen min-w-0 flex-col bg-[var(--color-bg-000)] text-ink-900'>
      <div
        aria-label='Fixture controls'
        className='flex shrink-0 flex-wrap gap-2 border-b p-2 text-xs'
      >
        {[
          'thinking',
          'cold-start',
          'tools',
          'responding',
          'verifying',
          'approval',
          'stopping',
          'completed',
          'links',
          'bare-link',
          'error',
          'timeout',
          'content',
          'content-json',
        ].map((name) => (
          <button key={name} onClick={() => stage(name)}>
            {name} fixture
          </button>
        ))}
        <button onClick={() => setAttachment((value) => !value)}>Attachment fixture</button>
        <button onClick={() => setFollow(false)}>Unread fixture</button>
        <button
          onClick={() => useAppStore.setState({ prompt: 'Please also review these screenshots.' })}
        >
          Draft fixture
        </button>
      </div>
      <div className='flex min-h-0 flex-1'>
        <ChatWorkspace
          workspaceScope='fixture-user:fixture-org'
          title='Conversation UX preview'
          agentName='Vera'
          agentId='agent-fixture'
          activeSessionId={id}
          visibleMessages={messages.visibleMessages}
          hasNewMessages={!follow}
          shouldAutoScroll={follow}
          agentStatus={session.ephemeral.status}
          partialMessage={messages.partialMessage}
          showPartialMessage={messages.showPartialMessage}
          partialReasoning=''
          isHistoryLoading={false}
          hasMoreHistory={true}
          reasoningSteps={session.ephemeral.reasoning}
          toolExecutions={session.ephemeral.tools}
          cliResults={[]}
          onScroll={() => {
            if (scroll.current)
              setFollow(
                scroll.current.scrollHeight -
                  scroll.current.scrollTop -
                  scroll.current.clientHeight <
                  80,
              );
          }}
          onScrollToBottom={() => {
            setFollow(true);
            end.current?.scrollIntoView();
          }}
          onSendMessage={() => undefined}
          onLoadMoreHistory={() => calls.push('history')}
          sendEvent={(event) => calls.push(event)}
          scrollContainerRef={scroll}
          messagesEndRef={end}
          activityOpen={false}
          onToggleActivity={() => calls.push('activity')}
          onOpenMemory={() => calls.push('memory')}
          onPermissionResult={(_, value) => calls.push(value)}
        />
      </div>
      {attachment ? (
        <div className='border-t px-4 py-2'>
          <AttachmentPreview
            onRemove={() => setAttachment(false)}
            attachments={[
              {
                id: 'image',
                file: new File(['fixture'], 'screenshot-with-a-long-but-readable-file-name.png', {
                  type: 'image/png',
                }),
                kind: 'image',
                scope: 'fixture',
                status: 'ready',
                progress: 100,
              },
            ]}
          />
        </div>
      ) : null}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Fixture />);
