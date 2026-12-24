import { getLettaRuntimeConfig, getLettaRuntimeRequestBase, veraRuntimeActorIdentity } from '../letta-runtime/index.js';

const MAX_BYTES = 512 * 1024;
const PNG_PREFIX = 'data:image/png;base64,';
const BINARY_PREFIX = 'data:application/octet-stream;base64,';
const MAX_JSON_BYTES = Math.ceil(MAX_BYTES / 3) * 4 + 1024;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Bound the renderer payload and reject remote redirects and non-PNG content. */
export async function readProfilePng(response: Response): Promise<string | null> {
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || !response.body || (mime !== 'image/png' && mime !== 'application/json')) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  const limit = mime === 'application/json' ? MAX_JSON_BYTES : MAX_BYTES;
  let length = 0;
  try {
    if (Number(response.headers.get('content-length')) > limit) return null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) return null;
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  let image = Buffer.concat(chunks, length);
  if (mime === 'application/json') {
    try {
      const link: unknown = JSON.parse(image.toString('utf8'))?.data_url;
      if (typeof link !== 'string') return null;
      // Cloud MemFS may wrap profile.png in a generic binary data URL. The
      // bytes still have to pass the PNG checks below before reaching the UI.
      const prefix = [PNG_PREFIX, BINARY_PREFIX].find(value => link.startsWith(value));
      if (!prefix) return null;
      const payload = link.slice(prefix.length);
      if (!/^[a-z\d+/]+={0,2}$/i.test(payload) || payload.length % 4 !== 0) return null;
      image = Buffer.from(payload, 'base64');
    } catch { return null; }
  }
  if (image.length > MAX_BYTES) return null;
  if (image.length < 33 || !image.subarray(0, 8).equals(PNG_SIGNATURE) || image.readUInt32BE(8) !== 13 || image.toString('ascii', 12, 16) !== 'IHDR') return null;
  const dimensions = [image.readUInt32BE(16), image.readUInt32BE(20)];
  if (dimensions.some(dimension => !dimension || dimension > 2048)) return null;
  return PNG_PREFIX + image.toString('base64');
}

export async function getAgentProfilePicture(agentId: string): Promise<string | null> {
  if (typeof agentId !== 'string' || !/^agent-[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(agentId)) return null;
  const config = getLettaRuntimeConfig(); // Same connection as the sidebar catalog.
  const actor = config.source === 'vera' ? veraRuntimeActorIdentity() : undefined;
  const url = `${getLettaRuntimeRequestBase(config)}/agents/${agentId}/profile-picture`;
  const response = await (config.fetch ?? fetch)(url, {
    headers: { ...config.defaultHeaders, Authorization: `Bearer ${config.apiKey}`, Accept: 'application/json, image/png' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  const image = await readProfilePng(response);
  return actor && veraRuntimeActorIdentity() !== actor ? null : image;
}
