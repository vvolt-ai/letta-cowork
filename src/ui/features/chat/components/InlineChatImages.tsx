import { ChatImagePreview } from './ChatImagePreview';

export function InlineChatImages({ sources, label }: { sources: string[]; label: string }) {
  if (!sources.length) return null;
  return <div className='my-2 flex max-w-full flex-wrap gap-2'>
    {sources.map((src, index) => (
      <ChatImagePreview key={index} src={src} name={`${label} image ${index + 1}`}
        thumbnailClass='max-h-48 max-w-full [&>img]:max-h-48' />
    ))}
  </div>;
}
