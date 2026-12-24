import { useEffect, useState } from 'react';
import { agentGradient } from '../navigation';

export function AgentThumbnail({ agentId, name, load, revision }: {
  agentId: string; name: string; load: boolean; revision: number;
}) {
  const [image, setImage] = useState<string | null>(null);
  useEffect(() => {
    setImage(null);
    if (!load) return;
    let current = true;
    void Promise.resolve().then(() => window.electron.getAgentProfilePicture?.(agentId)).then(url => {
      if (current && url?.startsWith('data:image/png;base64,')) setImage(url);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [agentId, load, revision]);
  return (
    <span style={{ background: agentGradient(agentId) }} aria-hidden='true'>
      {image ? <img className='size-full rounded-[inherit] object-cover' alt='' src={image} onError={() => setImage(null)} /> :
        name.split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase() || 'A'}
    </span>
  );
}
