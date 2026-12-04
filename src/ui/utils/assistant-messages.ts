import type { SDKAssistantMessage, StreamMessage } from '../types';

// SDK 0.8.90 synthesizes these counters only when the API omitted its message
// ID. An OTID identifies a turn, not an individual assistant message.
const isFallbackId = (id: string) => /^(?:app-server|cloud|sdk-generated)-\d+$/.test(id);

export function sameAssistantMessage(
  previous: SDKAssistantMessage,
  next: SDKAssistantMessage,
): boolean {
  if (previous.runId && next.runId && previous.runId !== next.runId) return false;
  if (previous.uuid === next.uuid) return true;
  return Boolean(
    previous.otid &&
    previous.otid === next.otid &&
    isFallbackId(previous.uuid) &&
    isFallbackId(next.uuid),
  );
}

/** The SDK result can contain every assistant message joined without separators.
 * Split only an exact, observed aggregate from this client turn; a different
 * authoritative result (including result-only turns) must remain untouched. */
export function finalAssistantText(
  result: string | undefined,
  draft: SDKAssistantMessage | undefined,
  messages: StreamMessage[],
  clientRunId?: string,
): string | undefined {
  if (result === undefined) return draft?.content;
  if (!draft || !clientRunId) return result;
  const preceding = messages.filter(
    (message): message is SDKAssistantMessage =>
      message.type === 'assistant' &&
      message.uuid !== draft.uuid &&
      (message as SDKAssistantMessage & { clientRunId?: string }).clientRunId === clientRunId,
  );
  if (
    preceding.length &&
    preceding.map((message) => message.content).join('') + draft.content === result
  )
    return draft.content;
  return result;
}
