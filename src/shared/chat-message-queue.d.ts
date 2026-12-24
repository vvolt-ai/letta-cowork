export interface QueuedPromptPreview {
  text: string;
  attachmentNames: string[];
}

export type MessageAdmission = {
  sessionId: string;
  requestId: string;
  clientRequestId?: string;
  state: 'queued' | 'edited' | 'removed' | 'dispatched' | 'cancelled';
  queuedPrompt?: QueuedPromptPreview;
};

export type QueuedPromptMutation = { sessionId: string; requestId: string } & (
  | { action: 'edit'; text: string }
  | { action: 'remove' }
);

export type QueuedPromptResult = 'ok' | 'not-waiting' | 'invalid';

export interface PromptAttachmentLink {
  kind: 'file' | 'image';
  name: string;
  url: string;
}
