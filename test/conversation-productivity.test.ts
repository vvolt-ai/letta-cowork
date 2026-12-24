import { expect, test } from 'bun:test';
import { readConversationUsage } from '../src/electron/services/agents/conversation-usage';
import { readProfilePng } from '../src/electron/services/agents/profile-picture';
import { filterConversationMessages } from '../src/electron/libs/conversation';
import { inlineChatImages } from '../src/electron/libs/chat-image-source';
import { readConversationPins, writeConversationPins } from '../src/ui/features/sidebar/navigation';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
const dataUrl = `data:image/png;base64,${png}`;

test('pins persist only inside the same workspace and malformed values are ignored', () => {
  const values = new Map<string, string>();
  const storage = { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => { values.set(k, v); } };
  writeConversationPins(storage, 'owner:workspace-one', ['conv-a', 'conv-a', 'conv-b']);
  expect(readConversationPins(storage, 'owner:workspace-one')).toEqual(['conv-a', 'conv-b']);
  expect(readConversationPins(storage, 'owner:workspace-two')).toEqual([]);
  expect(readConversationPins(storage, ':')).toEqual([]);
});

test('agent thumbnails accept bounded PNG bytes only', async () => {
  const bytes = Buffer.from(png, 'base64');
  const response = (body: Buffer, headers: Record<string, string> = {}) => new Response(new Uint8Array(body), {
    headers: { 'content-type': 'image/png', ...headers },
  });
  expect(await readProfilePng(response(bytes))).toBe(dataUrl);
  expect(await readProfilePng(Response.json({ data_url: dataUrl }))).toBe(dataUrl);
  expect(await readProfilePng(Response.json({ data_url: `data:application/octet-stream;base64,${png}`, commit_sha: 'fixture' }))).toBe(dataUrl);
  expect(await readProfilePng(Response.json({ data_url: `data:application/octet-stream;base64,${Buffer.from('<svg/>').toString('base64')}` }))).toBeNull();
  expect(await readProfilePng(Response.json({ data_url: 'https://example.invalid/avatar.png' }))).toBeNull();
  expect(await readProfilePng(response(bytes, { 'content-type': 'image/svg+xml' }))).toBeNull();
  expect(await readProfilePng(response(bytes, { 'content-length': '1048576' }))).toBeNull();
  expect(await readProfilePng(response(Buffer.alloc(600 * 1024)))).toBeNull();
  const huge = Buffer.from(bytes);
  huge.writeUInt32BE(100_000, 16);
  expect(await readProfilePng(response(huge))).toBeNull();
});

test('typed images survive conversation history without promoting text or remote links', () => {
  const image = { type: 'image', source: { media_type: 'image/png', data: png } };
  const text = { type: 'text', text: 'Image returned by tool' };
  expect(inlineChatImages([image, image, { type: 'image', url: 'https://example.invalid/x.png' }])).toEqual([dataUrl]);
  expect(inlineChatImages(JSON.stringify([image]))).toEqual([]);
  const [assistant, tool] = filterConversationMessages([
    { id: 'assistant-fixture', message_type: 'assistant_message', content: [image] },
    { id: 'tool-fixture', message_type: 'tool_return_message', tool_call_id: 'tool-id', content: [text, image] },
  ] as any);
  expect(assistant.inlineImages).toEqual([dataUrl]);
  expect(tool.inlineImages).toEqual([dataUrl]);
  expect((tool as any).output).toBe(text.text);
});

test('model usage groups measured counts, preserves partial evidence, and rejects cross-scope rows', async () => {
  const conversationId = 'conv-one', agentId = 'agent-one';
  const run = (id: string) => ({ id, conversation_id: conversationId, agent_id: agentId });
  const step = (id: string, runId: string, model: string, prompt_tokens: number | null, completion_tokens: number) => ({
    id, agent_id: agentId, run_id: runId, model_handle: model, prompt_tokens, completion_tokens,
  });
  const page = (items: unknown[]) => ({ getPaginatedItems: () => items });
  const client = {
    conversations: { retrieve: async () => ({ id: conversationId, agent_id: agentId }) },
    runs: {
      list: async () => page([run('run-one'), run('run-two')]),
      steps: { list: async (id: string) => id === 'run-one'
        ? page([step('one', id, 'openai/a', 40, 4), step('two', id, 'openai/a', 0, 2), step('three', id, 'openai/b', null, 6)])
        : Promise.reject(Error('Unavailable')) },
    },
  };
  const result = await readConversationUsage(client as any, conversationId, agentId);
  expect(result.incomplete).toBe(true);
  expect(result.runsRead).toBe(1);
  expect(result.rows).toEqual([
    { model: 'openai/a', inputTokens: 40, outputTokens: 6, steps: 2 },
    { model: 'openai/b', inputTokens: null, outputTokens: 6, steps: 1 },
  ]);
  client.runs.list = async () => page([{ ...run('run-denied'), agent_id: 'agent-other' }]);
  await expect(readConversationUsage(client as any, conversationId, agentId)).rejects.toThrow('CONVERSATION_USAGE_SCOPE_MISMATCH');
});
