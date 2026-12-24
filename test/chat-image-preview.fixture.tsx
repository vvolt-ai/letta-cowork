import { createRoot } from 'react-dom/client';

import { AttachmentPreview } from '../src/ui/features/chat/components/PromptInput/AttachmentPreview';
import { UserMessage } from '../src/ui/features/chat/components/UserMessage';
import '../src/ui/index.css';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jzZkAAAAASUVORK5CYII=';
const draft = new File([Uint8Array.from(atob(png), char => char.charCodeAt(0))], 'draft.png', { type: 'image/png' });
createRoot(document.getElementById('root')!).render(<>
  <AttachmentPreview attachments={[{ id: 'draft', scope: 'fixture', file: draft, kind: 'image', status: 'ready', progress: 100, previewUrl: URL.createObjectURL(draft) }]} onRemove={() => undefined} />
  <UserMessage message={{ type: 'user_prompt', prompt: 'Fixture', attachments: [
    { id: 'history', name: 'history.png', kind: 'image', mimeType: 'image/png', size: 68, url: `data:image/png;base64,${png}` },
    { id: 'remote', name: 'remote.png', kind: 'image', mimeType: 'image/png', size: 0, url: 'https://filemanage.ngrok.app/files/fixture-image' },
  ] }} />
</>);
