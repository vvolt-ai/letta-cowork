import type { ReasoningEffort } from '@letta-ai/letta-agent-sdk';

// The pinned app-server's update_model protocol also supports Max.
export type ChatReasoningEffort = ReasoningEffort | 'max';
