import { expect, test } from 'bun:test';
import { assertChatImageInputs, MAX_CHAT_IMAGE_BYTES, sniffChatImageMime, type ChatImageInput } from '../src/electron/libs/chat-image-input';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const image: ChatImageInput = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } };

test('native image wire accepts typed raster bytes, not URL or spoofed content', () => {
  expect(() => assertChatImageInputs([{ type: 'text', text: 'Look at this' }, image])).not.toThrow();
  expect(() => assertChatImageInputs([{ type: 'image', source: { type: 'url', url: 'https://example.invalid/photo' } } as unknown as ChatImageInput])).toThrow('CHAT_IMAGE_SOURCE_INVALID');
  expect(() => assertChatImageInputs([{ ...image, source: { ...image.source, media_type: 'image/jpeg' } }])).toThrow('CHAT_IMAGE_FORMAT_INVALID');
  expect(() => assertChatImageInputs([{ ...image, source: { ...image.source, data: 'bad!' } }])).toThrow('CHAT_IMAGE_SOURCE_INVALID');
  expect(sniffChatImageMime(Buffer.from('GIF89a'))).toBe('image/gif');
  expect(sniffChatImageMime(Buffer.from('RIFF0000WEBP'))).toBe('image/webp');
});

test('native image wire enforces both per-image and per-turn budgets', () => {
  const make = (bytes: number): ChatImageInput => {
    const buffer = Buffer.alloc(bytes);
    Buffer.from(PNG, 'base64').copy(buffer);
    return { ...image, source: { ...image.source, data: buffer.toString('base64') } };
  };
  expect(() => assertChatImageInputs([make(MAX_CHAT_IMAGE_BYTES + 1)])).toThrow('CHAT_IMAGE_SIZE_LIMIT');
  const maximum = make(MAX_CHAT_IMAGE_BYTES);
  expect(() => assertChatImageInputs([maximum, maximum])).not.toThrow();
  expect(() => assertChatImageInputs([maximum, maximum, image])).toThrow('CHAT_IMAGE_SIZE_LIMIT');
  expect(() => assertChatImageInputs(Array(6).fill(image))).toThrow('CHAT_IMAGE_SIZE_LIMIT');
});
