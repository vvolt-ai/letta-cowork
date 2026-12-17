import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';

import { filterConversationMessages } from '../src/electron/libs/conversation';
import { UserMessage } from '../src/ui/features/chat/components/UserMessage';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzZkAAAAASUVORK5CYII=';

test('persisted inline image bytes render as a preview button, not a download or zero-byte file', () => {
  const [message] = filterConversationMessages([{ id: 'msg-images', message_type: 'user_message', content: [
    { type: 'text', text: 'Screenshots' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png, file_name: 'first.png' } },
    { type: 'image', source: { type: 'letta', file_id: 'file-image', media_type: 'image/png', data: png } },
  ] }]);
  if (message.type !== 'user_prompt') throw Error('Expected user message');
  expect(message.attachments?.map(a => a.id)).toEqual(['msg-images:image:0', 'msg-images:image:1']);
  expect(message.attachments?.[0]).toMatchObject({ name: 'first.png', size: Buffer.from(png, 'base64').length, url: `data:image/png;base64,${png}` });
  const html = renderToStaticMarkup(<UserMessage message={message} />);
  expect(html).toContain('Preview first.png');
  expect(html).toContain('data:image/png;base64,');
  expect(html).not.toContain('<a ');
  expect(html).not.toContain('0 B');
});

test('persisted URL image opens in app; file-ID-only and unsafe sources never become links', () => {
  const [message] = filterConversationMessages([{ id: 'msg-links', message_type: 'user_message', content: [
    { type: 'image_url', image_url: { url: 'https://filemanage.ngrok.app/files/synthetic' } },
    { type: 'image', source: { type: 'letta', file_id: 'file-without-bytes' } },
    { type: 'image', source: { type: 'url', url: 'javascript:fixture()' } },
    { type: 'image', source: { type: 'base64', media_type: 'image/svg+xml', data: 'PHN2Zz4=' } },
  ] }]);
  if (message.type !== 'user_prompt') throw Error('Expected user message');
  expect(message.attachments?.map(a => a.url)).toEqual(['https://filemanage.ngrok.app/files/synthetic', '', '', '']);
  const html = renderToStaticMarkup(<UserMessage message={message} />);
  expect(html).toContain('Preview unavailable');
  expect(html).not.toContain('0 B');
  expect(html).not.toContain('<a ');
});
