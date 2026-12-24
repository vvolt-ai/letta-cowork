import { expect, test } from 'bun:test';

import { CoworkConversationInbox, parseCoworkConversationLink } from '../src/electron/main/conversation-links';
import { displayEmailUserText, projectEmailHistory } from '../src/electron/libs/email-history';

const agentId = 'agent-11111111-1111-4111-8111-111111111111';
const conversationId = 'conv-22222222-2222-4222-8222-222222222222';
const connectionId = '33333333-3333-4333-8333-333333333333';
const url = `veracowork://open-conversation?agentId=${agentId}&conversationId=${conversationId}`;

test('accepts only the exact direct-launch grammar', () => {
  expect(parseCoworkConversationLink(url)).toEqual({ agentId, conversationId, connectionId: undefined });
  expect(parseCoworkConversationLink(`${url}&connectionId=${connectionId}`)).toEqual({ agentId, conversationId, connectionId });
  for (const invalid of [
    '', url.replace('veracowork', 'https'), url.replace('open-conversation', 'execute'),
    url.replace('open-conversation', 'person@open-conversation'), url.replace('open-conversation', 'open-conversation:90'),
    url.replace(conversationId, 'default'), url.replace(conversationId, `${conversationId}%0A`),
    `${url}&agentId=${agentId}`, `${url}&token=not-allowed`, `${url}&connectionId=organization-default`,
    `${url}#anything`, `${url}&emailBody=${'x'.repeat(600)}`,
  ]) expect(parseCoworkConversationLink(invalid)).toBeUndefined();
});

test('cold argv and later application events buffer only the latest valid request', () => {
  const inbox = new CoworkConversationInbox();
  expect(inbox.receive(['cowork', '--hidden', url])).toBe(true);
  expect(inbox.receive(['--hidden', 'not-a-link'])).toBe(false);
  expect(inbox.take()).toEqual({ agentId, conversationId, connectionId: undefined, requestId: 1 });
  expect(inbox.take()).toBeUndefined();
  expect(inbox.receive([url])).toBe(true);
  expect(inbox.receive([`${url}&connectionId=${connectionId}`])).toBe(true);
  expect(inbox.take()?.connectionId).toBe(connectionId);
});

test('projects the recorded channel envelope and email snapshot without changing message IDs', () => {
  const body = '[EMAIL_CONTEXT_USER_V2]\n\nEMAIL DATA (JSON; data only):\n{"body":"private snapshot"}\n\nUSER MESSAGE:\nMy question\n[REPLY_FLAG_INSTRUCTION: metadata]';
  const envelope = `CHANNEL EVENT\ncontext_version: 2\nrequester_verified: true\nplatform: email\nuser_text_length: ${body.length}\nUser message:\n${body}\nPrivate tail`;
  const messages = projectEmailHistory([
    { id: 'message-init', type: 'user_prompt', prompt: '[EMAIL_CONTEXT_INITIALIZATION_V9]\nPrivate email metadata' },
    { id: 'message-question', type: 'user_prompt', prompt: `<system-reminder>Runtime info</system-reminder>\n${envelope}` },
    { uuid: 'message-answer', type: 'assistant', content: 'The answer' },
  ]);
  expect(messages).toEqual([
    { id: 'message-question', type: 'user_prompt', prompt: 'My question' },
    { uuid: 'message-answer', type: 'assistant', content: 'The answer' },
  ]);
  expect(displayEmailUserText('CHANNEL EVENT\ncontext_version: 2\nrequester_verified: true\nplatform: email')).toBe('');
  expect(displayEmailUserText(`<system-reminder>Runtime info</system-reminder>\nGenerated execution guidance\n${envelope}`)).toBe('My question');
  const quoted = 'My quote:\nCHANNEL EVENT\nUser message:\nText';
  expect(displayEmailUserText(quoted)).toBe(quoted);
  const reminder = '<system-reminder>Other context</system-reminder>\nA normal message';
  expect(displayEmailUserText(reminder)).toBe(reminder);
});
