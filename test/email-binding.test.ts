import { describe, expect, test } from 'bun:test';

import { readEmailBinding } from '../src/electron/api/endpoints/email-binding';
import { openEmailConversation } from '../src/ui/features/email/openEmailConversation';
import { useAppStore } from '../src/ui/store/useAppStore';

const record = { messageId: 'message', agentId: 'agent-original', conversationId: 'conv-original' };
function client(response: unknown = record) {
  const paths: string[] = [];
  return {
    paths,
    authContextRevision: 0,
    async request<T>(path: string): Promise<T> {
      paths.push(path);
      if (response instanceof Error) throw response;
      return (
        path.startsWith('/letta/')
          ? { id: record.conversationId, agent_id: record.agentId }
          : response
      ) as T;
    },
  };
}
describe('exact email conversation binding', () => {
  test('uses exact GET, not a bulk folder snapshot; preserves returned pair', async () => {
    const api = client();
    expect(await readEmailBinding(api, 'account', 'moved-folder', 'message')).toEqual({
      status: 'found',
      binding: { agentId: record.agentId, conversationId: record.conversationId },
    });
    expect(api.paths).toEqual(['/channels/email/processed-ids/account/moved-folder/message']);
  });
  test('only typed missing-record 404 means missing', async () => {
    const error = Object.assign(Error('API error: 404 - {"message":"Processed email not found"}'), {
      httpStatus: 404,
    });
    expect(await readEmailBinding(client(error), 'account', 'folder', 'message')).toEqual({
      status: 'missing',
    });
  });
  test.each([
    Object.assign(Error('API error: 404 - {"message":"Cannot GET /route"}'), { httpStatus: 404 }),
    Object.assign(Error('Forbidden'), { httpStatus: 403 }),
    Object.assign(Error('Unauthorized'), { httpStatus: 401 }),
    Error('Network failure'),
  ])('lookup failure is not unprocessed: %s', async (error) => {
    expect((await readEmailBinding(client(error), 'account', 'folder', 'message')).status).toBe(
      'error',
    );
  });
  test.each([
    null,
    {},
    { ...record, agentId: null },
    { ...record, conversationId: 'skipped' },
    { ...record, messageId: 'other' },
  ])('invalid source/binding fails closed: %j', async (response) => {
    expect((await readEmailBinding(client(response), 'account', 'folder', 'message')).status).toBe(
      'error',
    );
  });
  test('view verification performs read-only conversation identity check', async () => {
    const api = client();
    expect((await readEmailBinding(api, 'account', 'folder', 'message', true)).status).toBe(
      'found',
    );
    expect(api.paths).toEqual([
      '/channels/email/processed-ids/account/folder/message',
      '/letta/conversations/conv-original',
    ]);
  });
  test('wrong upstream agent blocks opening', async () => {
    const api = client();
    api.request = async <T>(path: string) =>
      (path.startsWith('/letta/')
        ? { id: record.conversationId, agent_id: 'agent-wrong' }
        : record) as T;
    expect((await readEmailBinding(api, 'account', 'folder', 'message', true)).status).toBe(
      'error',
    );
  });
  test('authentication context changes invalidate an otherwise valid read', async () => {
    const api = client();
    api.request = async <T>() => {
      api.authContextRevision++;
      return record as T;
    };
    expect((await readEmailBinding(api, 'account', 'folder', 'message')).status).toBe('error');
  });
});

test('external binding creates a local view with original agent, org default, and history only', () => {
  const previous = useAppStore.getState();
  const events: Array<{ type: string }> = [];
  const history: string[] = [];
  try {
    useAppStore.setState({
      sessions: {},
      activeSessionId: null,
      ipcSendEvent: (event) => events.push(event),
      fetchSessionHistory: (id) => {
        history.push(id);
      },
    });
    openEmailConversation(record, 'Original email');
    const state = useAppStore.getState();
    expect(state.activeSessionId).toBe(record.conversationId);
    expect(state.sessions[record.conversationId].agentId).toBe(record.agentId);
    expect(state.sessions[record.conversationId].lettaConnectionId).toBeUndefined();
    expect(history).toEqual([record.conversationId]);
    expect(events).toEqual([]);
    const original = state.sessions[record.conversationId];
    useAppStore.setState({
      sessions: {
        ...state.sessions,
        [record.conversationId]: {
          ...original,
          status: 'running',
          model: 'keep-model',
          title: 'Keep title',
        },
      },
    });
    openEmailConversation(record, 'Do not replace');
    expect(useAppStore.getState().sessions[record.conversationId]).toMatchObject({
      status: 'running',
      model: 'keep-model',
      title: 'Keep title',
    });
    useAppStore.setState({
      sessions: {
        ...state.sessions,
        [record.conversationId]: { ...original, agentId: 'different' },
      },
    });
    expect(() => openEmailConversation(record, 'No overwrite')).toThrow(
      'different agent or connection',
    );
  } finally {
    useAppStore.setState(previous, true);
  }
});
