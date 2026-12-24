import type { MessageContentItem } from '@letta-ai/letta-agent-sdk';

export const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_IMAGE_COUNT = 5;
export const MAX_CHAT_IMAGE_TOTAL_BYTES = 10 * 1024 * 1024;
export type ChatImageInput = Extract<MessageContentItem, { type: 'image' }>;
export type ChatImageMime = ChatImageInput['source']['media_type'];

export function sniffChatImageMime(bytes: Uint8Array): ChatImageMime | undefined {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => bytes[i] === byte)) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
}

// The renderer bridge is untrusted. Reject old URL sources and mislabeled or
// oversized payloads before either execution transport can submit the turn.
export function assertChatImageInputs(content?: MessageContentItem[]): void {
  if (!Array.isArray(content)) return;
  let count = 0;
  let total = 0;
  for (const item of content) {
    if (item?.type !== 'image') continue;
    const source = item.source;
    if (!source || source.type !== 'base64' || typeof source.data !== 'string') throw Error('CHAT_IMAGE_SOURCE_INVALID');
    const { data } = source;
    if (data.length > Math.ceil(MAX_CHAT_IMAGE_BYTES / 3) * 4 || ++count > MAX_CHAT_IMAGE_COUNT) throw Error('CHAT_IMAGE_SIZE_LIMIT');
    if (!data.length || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw Error('CHAT_IMAGE_SOURCE_INVALID');
    const length = data.length / 4 * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
    total += length;
    if (length > MAX_CHAT_IMAGE_BYTES || total > MAX_CHAT_IMAGE_TOTAL_BYTES) throw Error('CHAT_IMAGE_SIZE_LIMIT');
    const mime = sniffChatImageMime(Uint8Array.from(atob(data.slice(0, 16)), char => char.charCodeAt(0)));
    if (!mime || mime !== source.media_type) throw Error('CHAT_IMAGE_FORMAT_INVALID');
  }
}
