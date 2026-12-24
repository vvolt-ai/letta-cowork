/**
 * Types for EventCard components
 */

import type { IndexedMessage } from "../../hooks/useMessageWindow";
import type { ReasoningStep, ToolExecution, AgentDisplayStatus } from "../../store/useAppStore";
import type { StreamMessage, SDKAssistantMessage, CliResultMessage } from "../../types";

export type ToolStatus = "pending" | "success" | "error";

export type AskUserQuestionInput = {
  questions?: Array<{
    question: string;
    header?: string;
    options?: Array<{ label: string; description?: string }>;
    multiSelect?: boolean;
  }>;
};

export type UserPromptCardMessage = {
  type: "user_prompt";
  prompt: string;
  attachments?: {
    id: string;
    name: string;
    size: number;
    url: string;
    kind: "image" | "file";
  }[];
};

/**
 * Types for ChatTimeline components
 */

export type TimelineEntry =
  | { kind: "user"; id: string; message: StreamMessage }
  | { kind: "assistant"; id: string; message?: SDKAssistantMessage; text?: string; streaming?: boolean }
  | { kind: 'inline_images'; id: string; sources: string[] }
  | { kind: "reasoning"; id: string; steps: string[] }
  | {
      kind: "tool";
      id: string;
      name: string;
      description?: string;
      startedAt?: number;
      finishedAt?: number;
      input?: string | null;
      output?: string | null;
      logs?: string[];
      status: "running" | "succeeded" | "failed";
    }
  | {
      // Synthetic entry: two or more consecutive same-name tool calls
      // collapsed into a single header (e.g. "Bash ×12") that expands
      // to reveal the individual ToolExecutionBlocks. Only produced by
      // useChatTimeline's post-process pass — never emitted by the
      // stream layer directly.
      kind: "tool_group";
      id: string;
      name: string;
      children: ToolTimelineEntry[];
    }
  | {
      kind: "activity_group";
      id: string;
      children: ActivityTimelineEntry[];
      isLive: boolean;
    }
  | { kind: "cli_result"; id: string; command: string; output: string; exitCode: number };

export type ToolTimelineEntry = Extract<TimelineEntry, { kind: "tool" }>;
export type ToolGroupTimelineEntry = Extract<TimelineEntry, { kind: "tool_group" }>;
export type ReasoningTimelineEntry = Extract<TimelineEntry, { kind: "reasoning" }>;
export type ActivityTimelineEntry = ReasoningTimelineEntry | ToolTimelineEntry;

export type ChatTimelineProps = {
  messages: IndexedMessage[];
  activeSessionId: string | null;
  agentName: string;
  agentStatus?: AgentDisplayStatus;
  partialMessage: string;
  showPartialMessage: boolean;
  partialReasoning?: string;
  reasoningSteps?: ReasoningStep[];
  toolExecutions?: ToolExecution[];
  cliResults?: CliResultMessage[];
  showReasoning?: boolean;
  errorMessage?: string;
  errorDetails?: string;
  errorAction?: import('react').ReactNode;
  turnStartedAt?: number;
  turnUpdatedAt?: number;
  turnActivityAt?: number;
  verifyingCompletion?: boolean;
  stopState?: 'stopping' | 'unverified';
};

export type { IndexedMessage };
