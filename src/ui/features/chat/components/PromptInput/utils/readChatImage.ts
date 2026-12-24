import { MAX_CHAT_IMAGE_BYTES, sniffChatImageMime, type ChatImageInput } from '../../../../../../electron/libs/chat-image-input';

export async function readChatImage(file: File): Promise<ChatImageInput> {
  if (!file.size) throw Error('Image is empty.');
  if (file.size > MAX_CHAT_IMAGE_BYTES) throw Error('Chat images must be 5 MB or smaller.');
  const mime = sniffChatImageMime(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (!mime) throw Error('Use a PNG, JPEG, GIF, or WebP image.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      if (!dataUrl || !dataUrl.includes(',')) { reject(Error('Could not read the image.')); return; }
      resolve({ type: 'image', source: { type: 'base64', media_type: mime, data: dataUrl.slice(dataUrl.indexOf(',') + 1) } });
    };
    reader.onerror = reader.onabort = () => reject(Error('Could not read the image.'));
    reader.readAsDataURL(file);
  });
}
