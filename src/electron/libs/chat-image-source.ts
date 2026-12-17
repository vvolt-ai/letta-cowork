// Browser-safe presentation helpers shared by history and chat rendering.
const imageData = /^data:(image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon));base64,([a-z0-9+/]+={0,2})$/i;
const base64 = /^[a-z0-9+/]+={0,2}$/i;
const maxEncodedBytes = Math.ceil((25 * 1024 * 1024) / 3) * 4;

export function chatImageDataUrl(value: unknown, mime?: string): string | undefined {
  if (typeof value !== 'string' || value.length > maxEncodedBytes + 64) return;
  const url = mime ? `data:${mime.toLowerCase()};base64,${value}` : value;
  const match = imageData.exec(url);
  if (match && match[2].length <= maxEncodedBytes && match[2].length % 4 !== 1) {
    return `data:${match[1].toLowerCase()};base64,${match[2]}`;
  }
}

export function chatAttachmentHttpUrl(value: unknown, allowHttp = false): string | undefined {
  if (typeof value !== 'string' || value.length > 8192) return;
  try {
    const url = new URL(value);
    if ((url.protocol === 'https:' || (allowHttp && url.protocol === 'http:')) && !url.username && !url.password) return url.href;
  } catch { /* Missing and malformed URLs are not previews. */ }
}

export function chatImageDataInfo(url: string): { mimeType: string; size: number } | undefined {
  const separator = url.indexOf(';base64,');
  if (separator < 0 || !url.startsWith('data:')) return;
  const data = url.slice(separator + 8);
  if (!data.length || data.length > maxEncodedBytes || !base64.test(data)) return;
  return {
    mimeType: url.slice(5, separator),
    size: Math.floor(data.replace(/=+$/, '').length * 3 / 4),
  };
}
