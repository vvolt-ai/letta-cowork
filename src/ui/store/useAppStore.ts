import { getAssistantDraft, setAssistantDraft, clearAssistantDraft } from './assistantDraftStore';
import { reduceWorkerActivity } from '../features/chat/worker-activity';
import { sameAssistantMessage, finalAssistantText } from '../utils/assistant-messages';
import { toolDescription } from '../utils/tool-description';
import { create } from 'zustand';
import {sessionErrorMessage,sessionErrorDetails,preserveSessionFailure} from '../../electron/libs/runner/session-error-display.js';
import { persist, createJSONStorage } from 'zustand/middleware';
import { writeConversationName } from '../utils/conversation-names';
import { createPreferenceStorage } from './preferenceStorage';

import { truncateInput } from "../utils/chat";
import { mergeConversationHistory, getConversationMessageId, type ConversationStreamMessage } from "../utils/conversation";
import { sendProgress } from '../utils/send-progress';

import type {
  ServerEvent,
  ClientEvent,
  SessionStatus,
  StreamMessage,
  SDKAssistantMessage,
  CliResultMessage,
} from "../types";
import type { QueuedPromptPreview } from '../../shared/chat-message-queue';

export type PermissionRequest = {
  toolUseId: string;
  toolName: string;
  input: unknown;
  source?: "live" | "recovered";
  runId?: string;
  conversationId?: string;
  isStuckRun?: boolean;
  requestedAt?: number;
};

export type PermissionMode = "standard" | "acceptEdits" | "unrestricted" | "strict";

export type AgentDisplayStatus =
  | "idle"
  | "thinking"
  | "running_tool"
  | "waiting_approval"
  | "generating"
  | "completed"
  | "error";

export type ReasoningStep = {
  id: string;
  content: string;
  updatedAt: number;
};

export type ToolExecution = {
  id: string;
  name: string;
  description?: string;
  input: unknown;
  status: "running" | "completed" | "failed";
  startedAt: number;
  finishedAt?: number;
  error?: string;
  output?: string;
  updates: string[];
};

export type EphemeralState = {
  /** Accepted input time for this UI turn; never reconstructed from history. */
  turnStartedAt?: number;
  /** Actual content/tool/init/approval receipt, not hydration, queues or heartbeats. */
  activityAt?: number;
  assistantDraft?: SDKAssistantMessage;
  reasoning: ReasoningStep[];
  tools: ToolExecution[];
  cliResults: CliResultMessage[];
  status: AgentDisplayStatus;
  lastUpdated: number;
  errorMessage?: string;
  /** Redacted diagnostic for this turn, separate from general recovery guidance. */
  errorDetails?: string;
  /** A failed tool attempt while the run is still active/recovering. */
  recoveryMessage?: string;
  /** Nonterminal SDK result received; owned completion is still being checked. */
  verifyingCompletion?: boolean;
  stopState?: 'stopping' | 'unverified';
  stopRequestId?: string;
  stopResumeDraft?: {queuedPrompt:string;typedText:string};
  /** Historical warning only, never a lock on a new turn or composer. */
  stopWarning?:string;
  queuedMessageRequests?:string[];
  queuedPrompts?: Record<string, QueuedPromptPreview>;
  pendingResultStatus?: "completed" | "error";
  pendingResultError?: string;
};

function initialEphemeralState(): EphemeralState {
  return {
    reasoning: [],
    tools: [],
    cliResults: [],
    status: "idle",
    lastUpdated: Date.now(),
    pendingResultStatus: undefined,
    pendingResultError: undefined,
  };
}

/** Only locally observed turn activity is live evidence. Backend history/list
 * snapshots may predate a send; their `running` status alone is not evidence. */
function hasLiveTurn(ephemeral: EphemeralState): boolean {
  return !ephemeral.errorMessage && !ephemeral.stopState &&
    ['thinking', 'running_tool', 'generating', 'waiting_approval'].includes(ephemeral.status);
}

function formatToolInput(raw: unknown): string | undefined {
  if (raw == null) return undefined;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "}" || trimmed === "\"}" || trimmed === "{}") {
      return undefined;
    }
    return trimmed;
  }

  if (typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    const preferredKeys = ["command", "file_path", "query", "pattern", "url", "description", "input", "text", "message", "prompt", "raw", "display"];
    for (const key of preferredKeys) {
      const value = record[key];
      if (typeof value === "string" && value.trim().length > 0) {
        return value.trim();
      }
    }

    try {
      const serialized = JSON.stringify(raw, null, 2);
      const trimmed = serialized.trim();
      if (!trimmed || trimmed === "}" || trimmed === "\"}" || trimmed === "{}") {
        return undefined;
      }
      return trimmed;
    } catch {
      // fall through
    }
  }

  const truncated = truncateInput(raw, 160);
  const trimmed = truncated.trim();
  if (!trimmed || trimmed === "}" || trimmed === "\"}" || trimmed === "{}") {
    return undefined;
  }
  return trimmed.length > 0 ? trimmed : undefined;
}

function formatToolOutput(raw: unknown): string | undefined {
  if (raw == null) return undefined;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "}" || trimmed === "\"}" || trimmed === "{}") {
      return undefined;
    }
    return trimmed;
  }

  try {
    const serialized = JSON.stringify(raw, null, 2);
    const trimmed = serialized.trim();
    if (!trimmed || trimmed === "}" || trimmed === "\"}" || trimmed === "{}") {
      return undefined;
    }
    return serialized;
  } catch {
    const fallback = String(raw ?? "").trim();
    if (!fallback || fallback === "}" || fallback === "\"}" || fallback === "{}") {
      return undefined;
    }
    return fallback;
  }
}

function mergeToolOutput(existing?: string, incoming?: string): string | undefined {
  const nextExisting = existing?.trim();
  const nextIncoming = incoming?.trim();

  if (!nextIncoming) return nextExisting;
  if (!nextExisting) return nextIncoming;

  if (nextExisting === nextIncoming) return nextExisting;
  if (nextExisting.includes(nextIncoming)) return nextExisting;
  if (nextIncoming.includes(nextExisting)) return nextIncoming;

  return `${nextExisting}\n${nextIncoming}`;
}

function mergeToolLogs(existing: string[], incoming: string[]): string[] {
  if (incoming.length === 0) return existing;
  return Array.from(new Set([...existing, ...incoming]));
}

function extractToolChunk(input: unknown): string | undefined {
  if (typeof input === "string") return input;
  if (input && typeof input === "object" && !Array.isArray(input)) {
    const record = input as Record<string, unknown>;
    if (Object.keys(record).length === 1 && typeof record.raw === "string") {
      return record.raw;
    }
  }
  return undefined;
}

function mergeToolChunk(existing?: string, incoming?: string): string | undefined {
  if (!incoming) return existing;
  if (!existing) return incoming;
  if (existing === incoming) return existing;
  if (existing.includes(incoming)) return existing;
  if (incoming.includes(existing)) return incoming;
  return `${existing}${incoming}`;
}

function mergeToolInputValue(existing: unknown, incoming: unknown): unknown {
  if (isPlaceholderToolInput(incoming)) return existing;

  const existingChunk = extractToolChunk(existing);
  const incomingChunk = extractToolChunk(incoming);
  if (existingChunk !== undefined || incomingChunk !== undefined) {
    const merged = mergeToolChunk(existingChunk, incomingChunk);
    if (merged === undefined) return existing ?? incoming;

    const prefersRawObject =
      (existing && typeof existing === "object" && !Array.isArray(existing) && Object.keys(existing as Record<string, unknown>).length === 1 && typeof (existing as Record<string, unknown>).raw === "string") ||
      (incoming && typeof incoming === "object" && !Array.isArray(incoming) && Object.keys(incoming as Record<string, unknown>).length === 1 && typeof (incoming as Record<string, unknown>).raw === "string");

    return prefersRawObject ? { raw: merged } : merged;
  }

  return incoming ?? existing;
}

function mergeToolCallMessage(existingMessage: StreamMessage, incomingMessage: StreamMessage): StreamMessage {
  const existingRaw = existingMessage as any;
  const incomingRaw = incomingMessage as any;
  const merged: any = {
    ...existingRaw,
    ...incomingRaw,
  };

  const resolvedName = isPlaceholderToolName(incomingRaw.toolName ?? incomingRaw.name)
    ? existingRaw.toolName ?? existingRaw.name ?? incomingRaw.toolName ?? incomingRaw.name
    : incomingRaw.toolName ?? incomingRaw.name;

  if (typeof resolvedName === "string" && resolvedName.trim().length > 0) {
    merged.toolName = resolvedName;
    if ("name" in existingRaw || "name" in incomingRaw) {
      merged.name = resolvedName;
    }
  }

  const mergedRawArguments = mergeToolChunk(
    extractToolChunk(existingRaw.rawArguments),
    extractToolChunk(incomingRaw.rawArguments),
  );
  if (mergedRawArguments !== undefined) {
    merged.rawArguments = mergedRawArguments;
  }

  const mergedInput = mergeToolInputValue(
    existingRaw.toolInput ?? existingRaw.input ?? existingRaw.arguments,
    incomingRaw.toolInput ?? incomingRaw.input ?? incomingRaw.arguments,
  );
  if (mergedInput !== undefined) {
    if ("toolInput" in existingRaw || "toolInput" in incomingRaw || (!('input' in existingRaw) && !('arguments' in existingRaw) && !('input' in incomingRaw) && !('arguments' in incomingRaw))) {
      merged.toolInput = mergedInput;
    }
    if ("input" in existingRaw || "input" in incomingRaw) {
      merged.input = mergedInput;
    }
    if ("arguments" in existingRaw || "arguments" in incomingRaw) {
      merged.arguments = mergedInput;
    }
  }

  const existingNested = existingRaw.tool_call && typeof existingRaw.tool_call === "object" ? existingRaw.tool_call : {};
  const incomingNested = incomingRaw.tool_call && typeof incomingRaw.tool_call === "object" ? incomingRaw.tool_call : {};
  if (Object.keys(existingNested).length > 0 || Object.keys(incomingNested).length > 0) {
    merged.tool_call = {
      ...existingNested,
      ...incomingNested,
    };

    const mergedNestedName = isPlaceholderToolName(incomingNested.name)
      ? existingNested.name ?? resolvedName
      : incomingNested.name ?? resolvedName;
    if (typeof mergedNestedName === "string" && mergedNestedName.trim().length > 0) {
      merged.tool_call.name = mergedNestedName;
    }

    const mergedNestedArguments = mergeToolInputValue(existingNested.arguments, incomingNested.arguments);
    if (mergedNestedArguments !== undefined) {
      merged.tool_call.arguments = mergedNestedArguments;
    }
  }

  if (typeof existingRaw.createdAt === "number") {
    merged.createdAt = existingRaw.createdAt;
  }

  return merged as StreamMessage;
}

function isPlaceholderToolName(name: unknown): boolean {
  return typeof name !== "string" || name.trim().length === 0 || name.trim() === "?";
}

function isPlaceholderToolInput(input: unknown): boolean {
  if (input == null) return true;
  if (typeof input === "string") {
    const trimmed = input.trim();
    return trimmed.length === 0 || trimmed === "{}" || trimmed === "\"}" || trimmed === "}";
  }
  if (typeof input === "object") {
    const record = input as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length === 0) return true;
    if (keys.length === 1 && keys[0] === "raw" && typeof record.raw === "string") {
      const raw = record.raw.trim();
      return raw.length === 0 || raw === "," || raw === "." || raw === "}" || raw === "\"}";
    }
  }
  return false;
}

function shouldIgnoreToolCallFragment(rawMessage: any, _formattedInput: string | undefined, existingTool?: ToolExecution): boolean {
  const placeholderName = isPlaceholderToolName(rawMessage.toolName ?? rawMessage.name);
  const placeholderInput = isPlaceholderToolInput(rawMessage.toolInput ?? rawMessage.rawArguments ?? rawMessage.input ?? rawMessage.arguments);
  return placeholderName && placeholderInput && !existingTool;
}

function updateReasoning(ephemeral: EphemeralState, message: StreamMessage): EphemeralState {
  if (message.type !== "reasoning") {
    return ephemeral;
  }

  const rawMessage = message as any;
  const id = String(
    rawMessage.uuid
    ?? rawMessage.id
    ?? rawMessage.messageId
    ?? rawMessage.message_id
    ?? rawMessage.runId
    ?? rawMessage.run_id
    ?? "active-reasoning"
  );
  const existingIndex = ephemeral.reasoning.findIndex((step) => step.id === id);
  const delta =
    typeof rawMessage.content === "string" ? rawMessage.content
      : typeof rawMessage.reasoning === "string" ? rawMessage.reasoning
        : typeof rawMessage.text === "string" ? rawMessage.text
          : "";
  if (!delta) {
    return ephemeral;
  }
  const previousContent = existingIndex >= 0 ? ephemeral.reasoning[existingIndex].content : "";
  const updatedStep: ReasoningStep = {
    id,
    content: previousContent + delta,
    updatedAt: Date.now(),
  };

  const nextReasoning = [...ephemeral.reasoning];
  if (existingIndex >= 0) {
    nextReasoning[existingIndex] = updatedStep;
  } else {
    nextReasoning.push(updatedStep);
  }

  return {
    ...ephemeral,
    reasoning: nextReasoning,
    lastUpdated: Date.now(),
  };
}

function upsertToolExecution(ephemeral: EphemeralState, message: StreamMessage): EphemeralState {
  if (message.type !== "tool_call" && message.type !== "tool_result") {
    return ephemeral;
  }

  const rawMessage: any = message;
  const nestedToolCall = rawMessage.tool_call ?? {};
  const id = rawMessage.toolCallId ?? nestedToolCall.tool_call_id ?? rawMessage.toolUseId ?? rawMessage.tool_call_id ?? rawMessage.id ?? ("uuid" in message ? message.uuid : `${Date.now()}`);
  const now = Date.now();
  const rawInput = nestedToolCall.arguments ?? rawMessage.rawArguments ?? rawMessage.toolInput ?? rawMessage.input ?? rawMessage.arguments ?? rawMessage.params;
  const existingTool = ephemeral.tools.find((tool) => tool.id === id);
  const mergedInput = mergeToolInputValue(existingTool?.input, rawInput);
  const formattedInput = formatToolInput(mergedInput);

  if (message.type === "tool_call") {
    if (shouldIgnoreToolCallFragment(rawMessage, formattedInput, existingTool)) {
      return ephemeral;
    }

    const resolvedName = isPlaceholderToolName(rawMessage.toolName ?? nestedToolCall.name)
      ? existingTool?.name ?? "tool"
      : rawMessage.toolName ?? nestedToolCall.name ?? existingTool?.name ?? "tool";

    const newTool: ToolExecution = {
      id,
      name: resolvedName,
      description: toolDescription(rawInput) ?? toolDescription(mergedInput) ?? existingTool?.description,
      input: formattedInput ?? existingTool?.input,
      status: existingTool?.status ?? "running",
      startedAt: existingTool?.startedAt ?? now,
      finishedAt: existingTool?.finishedAt,
      error: existingTool?.error,
      output: existingTool?.output,
      updates: existingTool?.updates ?? [],
    };

    return {
      ...ephemeral,
      tools: [...ephemeral.tools.filter((tool) => tool.id !== id), newTool],
      lastUpdated: now,
    };
  }

  if (message.type === "tool_result") {
    const logs = [
      ...(Array.isArray(rawMessage.logs) ? rawMessage.logs.map((log: unknown) => String(log)) : []),
      ...(Array.isArray(rawMessage.stdout) ? rawMessage.stdout.map((log: unknown) => `stdout: ${String(log)}`) : typeof rawMessage.stdout === "string" ? [`stdout: ${rawMessage.stdout}`] : []),
      ...(Array.isArray(rawMessage.stderr) ? rawMessage.stderr.map((log: unknown) => `stderr: ${String(log)}`) : typeof rawMessage.stderr === "string" ? [`stderr: ${rawMessage.stderr}`] : []),
    ];
    const outputValue = rawMessage.tool_return ?? rawMessage.output ?? rawMessage.result ?? rawMessage.content ?? null;
    const formattedOutput = formatToolOutput(outputValue);
    let errorText: string | undefined;

    if (message.isError || rawMessage.status === "error") {
      errorText = formattedOutput;
    }

    const updatedTool: ToolExecution = {
      id,
      name: rawMessage.toolName ?? nestedToolCall.name ?? existingTool?.name ?? "tool",
      description: toolDescription(rawInput) ?? toolDescription(mergedInput) ?? existingTool?.description,
      input: formattedInput ?? existingTool?.input,
      status: message.isError || rawMessage.status === "error" ? "failed" : "completed",
      startedAt: existingTool?.startedAt ?? now,
      finishedAt: now,
      error: errorText,
      output: mergeToolOutput(existingTool?.output, formattedOutput),
      updates: mergeToolLogs(existingTool?.updates ?? [], logs),
    };

    return {
      ...ephemeral,
      tools: [...ephemeral.tools.filter((tool) => tool.id !== id), updatedTool],
      lastUpdated: now,
    };
  }

  return ephemeral;
}

// Assistant token deltas can arrive much faster than the renderer can paint.
// Keep their growing payload outside Zustand so every token does not replace
// the full sessions tree and rerender the application. The completed message is
// committed to the canonical transcript when the result event arrives.
// Draft publication lives in a per-session external store; it does not notify
// Zustand's global sessions/persistence subscribers for every token.

function updateAssistantDraft(ephemeral: EphemeralState, message: StreamMessage): EphemeralState {
  if (message.type !== "assistant") {
    return ephemeral;
  }

  const now = Date.now();
  const existingDraft = ephemeral.assistantDraft;
  const delta = typeof (message as any).content === "string" ? (message as any).content : "";

  if (existingDraft && sameAssistantMessage(existingDraft, message)) {
    return {
      ...ephemeral,
      assistantDraft: {
        ...existingDraft,
        ...message,
        content: (existingDraft.content || "") + delta,
      } as SDKAssistantMessage,
      lastUpdated: now,
    };
  }

  return {
    ...ephemeral,
    assistantDraft: {
      ...(message as SDKAssistantMessage),
      content: delta,
      createdAt: now,
    } as SDKAssistantMessage & {createdAt:number},
    lastUpdated: now,
  };
}

function retainObservedDraft(messages: StreamMessage[], draft?: SDKAssistantMessage): StreamMessage[] {
  if (!draft?.content) return messages;
  const saved = withMessageTimestamp({...draft} as StreamMessage, (draft as SDKAssistantMessage & {createdAt?:number}).createdAt ?? Date.now());
  const at = messages.findIndex(m => m.type === 'assistant' && 'uuid' in m && m.uuid === draft.uuid);
  return at < 0 ? [...messages, saved] : messages.map((m,i) => i === at ? saved : m);
}
function clearEphemeral(_ephemeral: EphemeralState, status: AgentDisplayStatus = "idle", errorMessage?: string): EphemeralState {
  return {
    stopWarning:_ephemeral.stopWarning,
    turnStartedAt:_ephemeral.turnStartedAt,
    activityAt:_ephemeral.activityAt,
    queuedMessageRequests:_ephemeral.queuedMessageRequests,
    queuedPrompts:_ephemeral.queuedPrompts,
    reasoning: [],
    tools: [],
    cliResults: [],
    assistantDraft: undefined,
    status,
    errorMessage,
    errorDetails: errorMessage ? _ephemeral.errorDetails : undefined,
    recoveryMessage: undefined,
    lastUpdated: Date.now(),
    pendingResultStatus: undefined,
    pendingResultError: undefined,
  };
}

function settleCompletedTools(tools: ToolExecution[]): ToolExecution[] {
  const finishedAt = Date.now();
  return tools.map((tool) => {
    if (tool.status !== "running") {
      return tool;
    }

    const hasTranscript = Boolean(tool.output?.trim()) || tool.updates.length > 0;
    return {
      ...tool,
      status: "completed",
      finishedAt,
      updates: hasTranscript
        ? tool.updates
        : [...tool.updates, "Tool finished. Syncing output from conversation history..."],
    };
  });
}

function extractRunId(message: StreamMessage): string | undefined {
  const raw = message as Record<string, unknown>;
  const directRunId = raw.runId ?? raw.run_id;
  if (typeof directRunId === "string" && directRunId.trim().length > 0) {
    return directRunId;
  }

  const runIds = raw.runIds;
  if (Array.isArray(runIds)) {
    const firstRunId = runIds.find((value): value is string => typeof value === "string" && value.trim().length > 0);
    if (firstRunId) {
      return firstRunId;
    }
  }

  return undefined;
}

function extractClientRunId(message: StreamMessage): string | undefined {
  const raw = message as Record<string, unknown>;
  const value = raw.clientRunId ?? raw.client_run_id;
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

const TERMINAL_RUN_STATUSES = new Set(["completed", "failed", "cancelled"]);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

async function waitForRunToSettle(runId: string, maxAttempts: number = 8, delayMs: number = 400): Promise<boolean> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const run = await window.electron.getRunStatus(runId);
      const status = typeof run?.status === "string" ? run.status.toLowerCase() : undefined;
      if ((status && TERMINAL_RUN_STATUSES.has(status)) || run?.completedAt) {
        return true;
      }
    } catch (error) {
      console.warn("[useAppStore] Failed to retrieve run status", { runId, attempt, error });
    }

    if (attempt < maxAttempts - 1) {
      await delay(delayMs);
    }
  }

  return false;
}

function withMessageTimestamp<T extends StreamMessage>(message: T, fallback: number = Date.now()): T {
  const existingCreatedAt = (message as { createdAt?: number; }).createdAt;
  if (typeof existingCreatedAt === "number" && Number.isFinite(existingCreatedAt)) {
    return message;
  }

  return {
    ...message,
    createdAt: fallback,
  } as T;
}

export type SessionView = {
  workerActivities?: import('../../shared/worker-activity').WorkerActivityView[];
  id: string;
  title: string;
  /** Embedded views must not consume unrelated main-chat startup/navigation. */
  embedded?: boolean;
  /** Opened from an existing remote conversation, not necessarily in the local session list yet. */
  openedFromCatalog?: boolean;
  status: SessionStatus;
  cwd?: string;
  agentName?: string;
  agentId?: string;
  lettaConnectionId?: string;
  computerDeviceId?: string | null;
  /** Explicit model override for this conversation; absent means agent default. */
  model?: string;
  latestRunId?: string;
  latestClientRunId?: string;
  latestPromptRequestId?: string;
  messages: StreamMessage[];
  permissionRequests: PermissionRequest[];
  lastPrompt?: string;
  createdAt?: number;
  updatedAt?: number;
  hydrated: boolean;
  hasMoreHistory?: boolean;
  totalFetchedCount?: number;
  totalDisplayableCount?: number;
  isEmailSession?: boolean;
  oldestMessageId?: string | null;
  isLoadingHistory?: boolean;
  ephemeral: EphemeralState;
  /** Per-session plan-mode state, mirrored from the backend WsSession. */
  planMode?: "plan" | "unrestricted";
  planFilePath?: string | null;
  /** Plan body text, populated when ExitPlanMode finalizes a plan. */
  planBody?: string | null;
  /** Bumps each time a new plan body arrives so the UI can re-open the viewer. */
  planUpdatedAt?: number;
};

export type ExistingConversationSelection = {
  id: string;
  title?: string;
  agentId?: string;
  lettaConnectionId?: string;
  model?: string;
  createdAt?: number;
  updatedAt?: number;
};

export type CoworkSettings = {
  showWhatsApp: boolean;
  showTelegram: boolean;
  showSlack: boolean;
  showDiscord: boolean;
  showEmailAutomation: boolean;
  showLettaEnv: boolean;
};

export type SessionCompletionNotification = {
  id: string;
  sessionId: string;
  title?: string;
  agentName?: string;
  status: "completed" | "error";
  timestamp: number;
};

const APP_PREFERENCES_STORAGE_KEY = "letta:app-preferences";

const createNotificationId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `notif-${Math.random().toString(36).slice(2)}`;
};

export interface AppState {
  sessions: Record<string, SessionView>;
  activeSessionId: string | null;
  emailSessionId: string | null;
  prompt: string;
  /** In-memory composer drafts scoped to a conversation or new-chat agent. */
  composerDrafts: Record<string, string>;
  composerDraftRevisions: Record<string, number>;
  setComposerDraft: (scope: string, prompt: string) => void;
  acknowledgeComposer: (scope: string, revision: number, draft: string, startedSessionId?: string) => void;
  cwd: string;
  pendingStart: boolean;
  globalError: string | null;
  sessionsLoaded: boolean;
  historyRequested: Set<string>;
  coworkSettings: CoworkSettings;
  selectedModel: string;
  newConversationAgentId: string;
  /**
   * Models that the Letta Code CLI runtime has rejected during session init
   * with an "Invalid model" error. The Letta workspace catalog can list
   * models that the underlying CLI subprocess doesn't accept; once we've
   * hit that error, we hide the model from the picker for the session.
   */
  rejectedModels: string[];
  showReasoningInChat: boolean;
  permissionMode: PermissionMode;
  notifications: SessionCompletionNotification[];
  // IPC function reference
  ipcSendEvent: ((event: ClientEvent) => void) | null;

  setIPCSendEvent: (sendEvent: (event: ClientEvent) => void) => void;
  resetOrganizationState: () => void;
  setPrompt: (prompt: string) => void;
  setCwd: (cwd: string) => void;
  setPendingStart: (pending: boolean) => void;
  setGlobalError: (error: string | null) => void;
  setActiveSessionId: (id: string | null, fetchHistory?: boolean) => void;
  openExistingConversation: (conversation: ExistingConversationSelection, options?: { activate?: boolean }) => boolean;
  renameSession: (sessionId: string, title: string, workspaceScope?: string) => void;
  fetchSessionHistory: (sessionId: string, limit?: number, before?: string) => void;
  setEmailSessionId: (id: string) => void;
  markHistoryRequested: (sessionId: string) => void;
  resolvePermissionRequest: (sessionId: string, toolUseId: string, fallbackStatus?:AgentDisplayStatus) => void;
  setCoworkSettings: (settings: CoworkSettings) => void;
  setSelectedModel: (model: string) => void;
  setSessionModel: (sessionId: string, model: string) => void;
  setNewConversationAgentId: (agentId: string) => void;
  markModelRejected: (model: string) => void;
  setShowReasoningInChat: (show: boolean) => void;
  setPermissionMode: (mode: PermissionMode) => void;
  addNotification: (notification: SessionCompletionNotification) => void;
  dismissNotification: (id: string) => void;
  dismissNotificationsForSession: (sessionId: string) => void;
  handleServerEvent: (event: ServerEvent) => void;
  appendCliResult: (sessionId: string, result: CliResultMessage) => void;
}

export function composerDraftKey(state: Pick<AppState, 'activeSessionId' | 'newConversationAgentId'>): string {
  return state.activeSessionId ? `chat:${state.activeSessionId}` : `new:${state.newConversationAgentId}`;
}

function createSession(id: string): SessionView {
  return {
    id,
    title: "",
    status: "idle",
    messages: [],
    permissionRequests: [],
    hydrated: false,
    hasMoreHistory: false,
    oldestMessageId: null,
    ephemeral: initialEphemeralState(),
  };
}

export const useAppStore = create<AppState>()(persist((set, get) => ({
  sessions: {},
  activeSessionId: null,
  emailSessionId: null,
  prompt: "",
  composerDrafts: {},
  composerDraftRevisions: {},
  cwd: "",
  pendingStart: false,
  globalError: null,
  sessionsLoaded: false,
  historyRequested: new Set(),
  coworkSettings: {
    showWhatsApp: true,
    showTelegram: true,
    showSlack: true,
    showDiscord: true,
    showEmailAutomation: true,
    showLettaEnv: true,
  },
  selectedModel: "",
  newConversationAgentId: "",
  rejectedModels: [],
  showReasoningInChat: true,
  permissionMode: "unrestricted",
  notifications: [],
  ipcSendEvent: null,

  setIPCSendEvent: (sendEvent) => set({ ipcSendEvent: sendEvent }),

  resetOrganizationState: () => {
    sendProgress.reset();
    set({
      sessions: {},
      activeSessionId: null,
      emailSessionId: null,
      prompt: "",
      composerDrafts: {},
      composerDraftRevisions: {},
      pendingStart: false,
      globalError: null,
      sessionsLoaded: false,
      historyRequested: new Set(),
      newConversationAgentId: "",
          rejectedModels: [],
      notifications: [],
    });
  },

  addNotification: (notification) =>
    set((state) => ({
      notifications: [
        ...state.notifications.filter((n) => n.sessionId !== notification.sessionId),
        notification,
      ],
    })),

  dismissNotification: (id) =>
    set((state) => ({ notifications: state.notifications.filter((n) => n.id !== id) })),

  dismissNotificationsForSession: (sessionId) =>
    set((state) => ({ notifications: state.notifications.filter((n) => n.sessionId !== sessionId) })),

  fetchSessionHistory: (sessionId, limit = 50, before) => {
    const state = get();
    const session = state.sessions[sessionId];
    if (!session || session.isLoadingHistory || !state.ipcSendEvent) return;

    const cursor = before ?? session.oldestMessageId ?? undefined;
    console.debug("[useAppStore] fetchSessionHistory", {
      sessionId,
      limit,
      cursor,
      hydrated: session.hydrated,
    });

    set((current) => ({
      historyRequested: new Set([...current.historyRequested, sessionId]),
      sessions: {
        ...current.sessions,
        [sessionId]: { ...session, isLoadingHistory: true },
      },
    }));

    if (state.ipcSendEvent) {
      state.ipcSendEvent({
        type: "session.history",
        payload: {
          sessionId,
          limit,
          lettaConnectionId: session.lettaConnectionId ?? "",
          ...(cursor ? { before: cursor } : {}),
        },
      });
    }
  },

  setPrompt: (prompt) => get().setComposerDraft(composerDraftKey(get()), prompt),
  setComposerDraft: (scope, prompt) => set(state => ({
    ...(composerDraftKey(state) === scope ? { prompt } : {}),
    composerDrafts: { ...state.composerDrafts, [scope]: prompt },
    composerDraftRevisions: { ...state.composerDraftRevisions, [scope]: (state.composerDraftRevisions[scope] ?? 0) + 1 },
  })),
  acknowledgeComposer: (scope, revision, draft, startedSessionId) => set(state => {
    const currentScope = composerDraftKey(state);
    const currentDraft = currentScope === scope ? state.prompt : state.composerDrafts[scope] ?? '';
    const unchanged = (state.composerDraftRevisions[scope] ?? 0) === revision && currentDraft === draft;
    const composerDrafts = { ...state.composerDrafts, [scope]: unchanged ? '' : currentDraft };
    if (scope.startsWith('new:') && startedSessionId && currentScope === scope) {
      const remainder = unchanged ? '' : currentDraft;
      composerDrafts[scope] = '';
      composerDrafts[`chat:${startedSessionId}`] = remainder;
      return { composerDrafts, activeSessionId: startedSessionId, prompt: remainder, pendingStart: false };
    }
    return { composerDrafts, ...(unchanged && currentScope === scope ? { prompt: '' } : {}), ...(scope.startsWith('new:') && startedSessionId ? {pendingStart:false} : {}) };
  }),
  setCwd: (cwd) => set({ cwd }),
  setPendingStart: (pendingStart) => set({ pendingStart }),
  setGlobalError: (globalError) => set({ globalError }),
  setActiveSessionId: (id, fetchHistory = true) => {
    // NOTE: Do NOT stop running sessions on conversation switch.
    // Background sessions should continue running while the user browses other conversations.

    set((state) => {
      // Clear messages from inactive sessions to free memory,
      // but NEVER clear a session that is currently running (it may be processing in background).
      const updatedSessions: Record<string, SessionView> = {};

      for (const [sessionId, sess] of Object.entries(state.sessions)) {
        if (sessionId === id) {
          updatedSessions[sessionId] = sess;
        } else if (sess.status === "running") {
          // Keep running sessions fully intact — they are processing in background
          updatedSessions[sessionId] = sess;
        } else {
          // Only clear idle/stopped sessions to free memory
          updatedSessions[sessionId] = {
            ...sess,
            messages: [],
            hydrated: false,
            hasMoreHistory: false,
            oldestMessageId: null,
            ephemeral: initialEphemeralState(),
          };
        }
      }

      const composerDrafts = { ...state.composerDrafts, [composerDraftKey(state)]: state.prompt };
      const nextKey = id ? `chat:${id}` : `new:${state.newConversationAgentId}`;
      return { activeSessionId: id, sessions: updatedSessions, composerDrafts, prompt: composerDrafts[nextKey] ?? "" };
    });

    if (id) {
      get().dismissNotificationsForSession(id);
    }

    // Always try to fetch history - the useEffect will also try, but this ensures it happens
    // We don't clear historyRequested here anymore to avoid race conditions
    if (fetchHistory && id) {
      // Use setTimeout to ensure state is updated first
      setTimeout(() => {
        const state = get();
        const session = state.sessions[id];
        // Only fetch if session exists, not hydrated, and not currently loading
        if (session && !session.hydrated && !session.isLoadingHistory && state.ipcSendEvent) {
          state.ipcSendEvent({
            type: "session.history",
            payload: {
              sessionId: id,
              lettaConnectionId: session.lettaConnectionId ?? "",
            }
          });
        }

        // Auto-resume: if the session is idle/completed (not actively running),
        // reset its ephemeral status to "idle" so it appears ready for new messages
        // without the user needing to do any manual resume action.
        if (session && session.status !== "running" && !hasLiveTurn(session.ephemeral) && state.ipcSendEvent) {
          set((s) => {
            const sess = s.sessions[id];
            if (!sess) return s;
            if (sess.ephemeral.status === "idle") return s; // already ready
            return {
              sessions: {
                ...s.sessions,
                [id]: {
                  ...sess,
                  ephemeral: {
                    ...sess.ephemeral,
                    status: "idle",
                    errorMessage: undefined,
                    errorDetails: undefined,
                  },
                },
              },
            };
          });
        }
      }, 0);
    }
  },

  openExistingConversation: (conversation, options) => {
    const existing = get().sessions[conversation.id];
    if (existing && (
      (existing.agentId && conversation.agentId && existing.agentId !== conversation.agentId) ||
      (existing.lettaConnectionId !== conversation.lettaConnectionId &&
        (existing.hydrated || existing.isLoadingHistory || hasLiveTurn(existing.ephemeral)))
    )) return false;

    set((state) => ({
      sessions: {
        ...state.sessions,
        [conversation.id]: {
          ...(existing ?? createSession(conversation.id)),
          title: conversation.title ?? existing?.title ?? "",
          openedFromCatalog: true,
          embedded: options?.activate === false,
          agentId: conversation.agentId ?? existing?.agentId,
          // The picker account is authoritative, including undefined = org default.
          lettaConnectionId: conversation.lettaConnectionId,
          model: conversation.model?.trim() || undefined,
          createdAt: conversation.createdAt ?? existing?.createdAt,
          updatedAt: conversation.updatedAt ?? existing?.updatedAt,
        },
      },
    }));

    if (options?.activate !== false) get().setActiveSessionId(conversation.id, false);

    const selected = get().sessions[conversation.id];
    if (selected && !selected.hydrated && !selected.isLoadingHistory) {
      get().fetchSessionHistory(conversation.id, 50);
    }
    return true;
  },

  renameSession: (sessionId, title, workspaceScope) => {
    const state = get();
    const session = state.sessions[sessionId];
    if (!session || !title.trim() || title.trim().length > 160) return;
    title = title.trim();
    if (workspaceScope && workspaceScope !== ':') writeConversationName(workspaceScope, sessionId, title);

    set((current) => ({
      sessions: {
        ...current.sessions,
        [sessionId]: {
          ...current.sessions[sessionId],
          title,
          updatedAt: Date.now(),
        },
      },
    }));

    if (workspaceScope && workspaceScope !== ':') return;
    state.ipcSendEvent?.({
      type: "session.rename",
      payload: { sessionId, title },
    });
  },

  setEmailSessionId: (id: string) => set({ emailSessionId: id }),

  markHistoryRequested: (sessionId) => {
    set((state) => {
      const next = new Set(state.historyRequested);
      next.add(sessionId);
      return { historyRequested: next };
    });
  },

  setCoworkSettings: (settings) => {
    set({ coworkSettings: settings });
  },

  markModelRejected: (model) => {
    if (!model) return;
    set((state) => ({
      rejectedModels: state.rejectedModels.includes(model)
        ? state.rejectedModels
        : [...state.rejectedModels, model],
    }));
  },

  setSelectedModel: (model) => {
    set({ selectedModel: model });
  },

  setSessionModel: (sessionId, model) => {
    set((state) => {
      const session = state.sessions[sessionId];
      if (!session) return state;
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...session,
            model: model.trim() || undefined,
          },
        },
      };
    });
  },

  setNewConversationAgentId: (newConversationAgentId) => {
    set((state) => {
      if (state.activeSessionId) return { newConversationAgentId, selectedModel: "" };
      const composerDrafts = { ...state.composerDrafts, [composerDraftKey(state)]: state.prompt };
      return { newConversationAgentId, selectedModel: "", composerDrafts, prompt: composerDrafts[`new:${newConversationAgentId}`] ?? "" };
    });
  },


  setShowReasoningInChat: (show) => {
    set({ showReasoningInChat: show });
  },

  setPermissionMode: (permissionMode) => {
    set({ permissionMode });
  },


  appendCliResult: (sessionId, result) => {
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return state;
      const ephemeral = existing.ephemeral ?? initialEphemeralState();
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            ephemeral: {
              ...ephemeral,
              cliResults: [...(ephemeral.cliResults ?? []), result],
              lastUpdated: Date.now(),
            },
          },
        },
      };
    });
  },

  resolvePermissionRequest: (sessionId, toolUseId, fallbackStatus='generating') => {
    set((state) => {
      const existing = state.sessions[sessionId];
      if (!existing) return {};
      const remaining = existing.permissionRequests.filter((req) => req.toolUseId !== toolUseId);
      // When all permissions are resolved, check if there's a pending result status
      // (e.g. an error that arrived while we were waiting for approval)
      let nextStatus: AgentDisplayStatus;
      if (remaining.length === 0) {
        const pendingResult = existing.ephemeral.pendingResultStatus;
        if (pendingResult === "error") {
          nextStatus = "error";
        } else if (pendingResult === "completed") {
          nextStatus = "completed";
        } else {
          nextStatus = fallbackStatus;
        }
      } else {
        nextStatus = existing.ephemeral.status;
      }
      const nextEphemeral = {
        ...existing.ephemeral,
        status: nextStatus,
        lastUpdated: Date.now(),
      };
      // Clear pending result status once applied
      if (remaining.length === 0 && existing.ephemeral.pendingResultStatus) {
        nextEphemeral.pendingResultStatus = undefined;
        nextEphemeral.pendingResultError = undefined;
        if (nextStatus === "error") {
          nextEphemeral.errorMessage = existing.ephemeral.pendingResultError ?? "Assistant failed to respond";
        }
      }
      return {
        sessions: {
          ...state.sessions,
          [sessionId]: {
            ...existing,
            permissionRequests: remaining,
            ephemeral: nextEphemeral,
          },
        },
      };
    });
  },

  handleServerEvent: (event) => {
    sendProgress.observe(event);
    const rootState = get();

    switch (event.type) {
      case "session.list": {
        const nextSessions: Record<string, SessionView> = {};
        for (const [id, session] of Object.entries(rootState.sessions)) {
          if (session.openedFromCatalog) nextSessions[id] = session;
        }
        for (const session of event.payload.sessions) {
          const existing = rootState.sessions[session.id] ?? createSession(session.id);
          if (existing.openedFromCatalog && (existing.agentId !== session.agentId || existing.lettaConnectionId !== session.lettaConnectionId)) continue;
          nextSessions[session.id] = {
            ...existing,
            status: hasLiveTurn(existing.ephemeral) ? 'running' : session.status,
            // Preserve local title if server sends null/empty (happens on new sessions)
            title: session.title || existing.title,
            agentName: session.agentName || existing.agentName,
            agentId: session.agentId ?? existing.agentId,
            // These fields are authoritative. Missing connection means Vera's
            // organization default; it must not inherit a prior UI selection.
            lettaConnectionId: session.lettaConnectionId,
            computerDeviceId: session.computerDeviceId,
            model: session.model,
            cwd: session.cwd,
            createdAt: session.createdAt,
            updatedAt: session.updatedAt,
            ephemeral: existing.ephemeral ?? initialEphemeralState(),
          };
        }

        set({ sessions: nextSessions, sessionsLoaded: true });

        if (Object.keys(nextSessions).length === 0) {
          get().setActiveSessionId(null);
          break;
        }

        if (!rootState.activeSessionId) {
          const sorted = [...event.payload.sessions].sort((a, b) => {
            const aTime = a.updatedAt ?? a.createdAt ?? 0;
            const bTime = b.updatedAt ?? b.createdAt ?? 0;
            return aTime - bTime;
          });
          const latestSession = sorted[sorted.length - 1];
          if (latestSession) {
            get().setActiveSessionId(latestSession.id);
          }
        } else {
          const stillExists = Boolean(nextSessions[rootState.activeSessionId]);
          if (!stillExists) {
            get().setActiveSessionId(null);
          }
        }
        break;
      }

      case "session.history": {
        const {
          sessionId,
          messages: historyMessages,
          status,
          hasMore,
          nextBefore,
          requestedBefore,
          totalFetchedCount,
          totalDisplayableCount,
          error: historyError,
        } = event.payload as any;

        set((state) => {
          const existing = state.sessions[sessionId] ?? createSession(sessionId);

          // A failed page must not replace a canonical pagination cursor with a
          // display-message ID derived from the locally merged transcript.
          if (historyError) {
            return {
              sessions: {
                ...state.sessions,
                [sessionId]: {
                  ...existing,
                  isLoadingHistory: false,
                },
              },
            };
          }

          const incoming = (historyMessages as ConversationStreamMessage[]) ?? [];

          // Drop optimistic local messages that never received a server id.
          // These are user_prompts (and potentially assistant/tool entries) inserted
          // live by the stream handlers before Letta assigned its canonical id.
          // When a history refetch arrives, the server has the authoritative copy
          // with a real id — keeping the id-less local copy would cause duplicates
          // because mergeConversationHistory can only dedupe on ids.
          //
          // Guard: only drop id-less locals that are OLDER than the newest incoming
          // message. Anything newer than the server has seen is still in-flight
          // (e.g., a user prompt whose result hasn't come back yet) — keep it so
          // the user's message doesn't briefly vanish.
          const incomingMaxCreatedAt = incoming.reduce(
            (max, m) => Math.max(max, m.createdAt ?? 0),
            0,
          );
          const existingMessages = ((existing.messages as ConversationStreamMessage[]) ?? [])
            .filter((m) => {
              if (getConversationMessageId(m) !== undefined) return true;
              if(existing.ephemeral.errorMessage&&m.type==='user_prompt')return true;
              // Keep id-less messages that are still in-flight (newer than server's latest).
              return (m.createdAt ?? 0) > incomingMaxCreatedAt;
            });

          const mergedMessages = requestedBefore
            ? mergeConversationHistory(incoming, existingMessages)
            : mergeConversationHistory(existingMessages, incoming);

          // `nextBefore` is an opaque API cursor. Never substitute a normalized
          // UI message identity such as `<tool-call-id>::result`.
          const oldestMessageId = nextBefore ?? null;
          // Cold startup history can finish after stream.user_prompt. Hydrate
          // messages/cursors without erasing that newer accepted turn, its tools,
          // approvals, draft or elapsed-time baseline.
          const liveTurn = hasLiveTurn(existing.ephemeral);
          const preserveProgress = liveTurn || existing.ephemeral.stopState || existing.ephemeral.errorMessage ||
            (existing.ephemeral.verifyingCompletion && existing.status === 'running');

          return {
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...existing,
                status:liveTurn ? 'running' : (existing.ephemeral.stopState || (existing.ephemeral.verifyingCompletion && existing.status === 'running')) ? existing.status : existing.ephemeral.errorMessage?'error':status,
                messages: mergedMessages,
                hydrated: true,
                hasMoreHistory: hasMore,
                totalFetchedCount,
                totalDisplayableCount,
                oldestMessageId: oldestMessageId ?? null,
                isLoadingHistory: false,
                ephemeral: preserveProgress ? existing.ephemeral : clearEphemeral(
                  existing.ephemeral ?? initialEphemeralState(),
                  status === "completed" ? "completed" : "idle"
                ),
              },
            },
          };
        });

        if (historyError) {
          set({ globalError: sessionErrorMessage(historyError) });
        }
        break;
      }

      case 'session.messageAdmission': {
        const { sessionId, requestId, state: admissionState, queuedPrompt } = event.payload;
        set(state => {
          const current = state.sessions[sessionId];
          if (!current) return state;
          const queued = current.ephemeral.queuedMessageRequests ?? [];
          if (admissionState === 'edited' && !queued.includes(requestId)) return state;
          const previews = { ...current.ephemeral.queuedPrompts };
          const waiting = admissionState === 'queued' || admissionState === 'edited';
          if (waiting && queuedPrompt) previews[requestId] = queuedPrompt;
          if (!waiting) delete previews[requestId];
          const queuedMessageRequests = admissionState === 'queued'
            ? [...new Set([...queued, requestId])]
            : waiting ? queued : queued.filter(id => id !== requestId);
          return { sessions: { ...state.sessions, [sessionId]: { ...current, ephemeral: {
            ...current.ephemeral, queuedMessageRequests, queuedPrompts: previews,
          } } } };
        });
        break;
      }
      case 'session.computer': {
        const { sessionId, computerDeviceId } = event.payload;
        set(state => state.sessions[sessionId] ? { sessions: { ...state.sessions,
          [sessionId]: { ...state.sessions[sessionId], computerDeviceId },
        } } : state);
        break;
      }
      case "session.status": {
        const { sessionId, status, title, cwd, error, agentName, agentId, lettaConnectionId, model, background, isEmailSession, stopState, stopRequestId } = event.payload;
        const prior = rootState.sessions[sessionId];
        if ((stopState === 'verified' || stopState === 'unverified') && (!prior?.ephemeral.stopRequestId || prior.ephemeral.stopRequestId !== stopRequestId)) break;
        if (prior?.ephemeral.stopState && (status === 'idle' || status === 'completed') && stopState !== 'verified') break;
        if (prior?.ephemeral.stopState === 'stopping' && status === 'error' && !stopState) break;
        const verificationDraft = (status === 'error' || stopState === 'verified') && (prior?.ephemeral.verifyingCompletion || prior?.ephemeral.stopState)
          ? getAssistantDraft(sessionId) ?? rootState.sessions[sessionId]?.ephemeral.assistantDraft : undefined;
        if (status === "idle" || status === "error") {
          clearAssistantDraft(sessionId);
        }
        const existing = rootState.sessions[sessionId] ?? createSession(sessionId);
        const previousStatus = existing.status;
        const hadPendingPermissions = stopState !== 'verified' && (existing.permissionRequests?.length ?? 0) > 0;

        // Detect "Invalid model" CLI rejection — the Letta workspace catalog lists
        // models the underlying CLI runtime doesn't accept. Auto-recover by clearing
        // the selected model (falls back to agent default on next send) and rewriting
        // the error to something the user can act on.
        let resolvedError = error;
        if (status === "error" && error) {
          const invalidModelMatch = /Invalid model\s+"([^"]+)"/i.exec(error);
          if (invalidModelMatch) {
            const badModel = invalidModelMatch[1];
            resolvedError = sessionErrorMessage(error);
            // Only act on a known selected identifier, never arbitrary quoted
            // server text (which could contain URLs, credentials or a body).
            if(resolvedError===sessionErrorMessage('Invalid model')&&/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,159}$/.test(badModel)&&(badModel===rootState.selectedModel||badModel===existing.model)){
              get().markModelRejected(badModel);
              if(rootState.selectedModel===badModel)set({selectedModel:''});
            }
          }else{resolvedError=sessionErrorMessage(error);}
        }
        if(status==='error'&&!error)resolvedError=sessionErrorMessage(undefined);
        // An original timeout can be repeated by IPC after cleanup reports an
        // unverified stop. Do not replace that stronger safety warning.
        if(status==='error'&&!error?.includes('SDK_STOP_SCOPE_UNAVAILABLE')&&(existing.ephemeral.stopState === 'unverified' || existing.ephemeral.errorMessage===sessionErrorMessage('SDK_STOP_NOT_VERIFIED')))resolvedError=existing.ephemeral.errorMessage;

        set((state) => {
          const current = state.sessions[sessionId] ?? createSession(sessionId);
          const nextEphemeral = { ...current.ephemeral };
          if (status !== 'running') nextEphemeral.verifyingCompletion = undefined;
          const keepFailure=stopState !== 'verified' && preserveSessionFailure(current.ephemeral.errorMessage,status);
          if (stopState === 'stopping') { nextEphemeral.stopState='stopping'; nextEphemeral.stopRequestId=stopRequestId; nextEphemeral.pendingResultStatus=undefined; nextEphemeral.pendingResultError=undefined; }
          if (stopState === 'unverified') nextEphemeral.stopState='unverified';
          if (stopState === 'verified') { nextEphemeral.stopState=undefined; nextEphemeral.stopRequestId=undefined; nextEphemeral.errorMessage=undefined; nextEphemeral.errorDetails=undefined; nextEphemeral.pendingResultStatus=undefined; nextEphemeral.pendingResultError=undefined; }
          if (status === "completed"&&!keepFailure) {
            nextEphemeral.status = "completed";
            nextEphemeral.errorMessage = undefined;
            nextEphemeral.errorDetails = undefined;
          }
          if (status === "error") {
            nextEphemeral.status = "error";
            nextEphemeral.errorMessage = resolvedError ?? "Unknown error";
            nextEphemeral.errorDetails = resolvedError===current.ephemeral.errorMessage&&(current.ephemeral.stopState||current.ephemeral.errorMessage===sessionErrorMessage('SDK_STOP_NOT_VERIFIED'))
              ? current.ephemeral.errorDetails
              : sessionErrorDetails(error) ?? current.ephemeral.errorDetails;
            // If we also have pending permissions, store the error as pending
            // so it gets applied when permissions are resolved
            if (hadPendingPermissions) {
              nextEphemeral.pendingResultStatus = "error";
              nextEphemeral.pendingResultError = resolvedError ?? "Unknown error";
              nextEphemeral.status = "waiting_approval";
            }
          }
          // When the backend goes idle (e.g. after session.stop), reset display status immediately
          if (status === "idle"&&!keepFailure) {
            nextEphemeral.status = "idle";
            nextEphemeral.errorMessage = undefined;
            nextEphemeral.errorDetails = undefined;
          }
          if(keepFailure)nextEphemeral.status='error';
          if (hadPendingPermissions && status !== "error") {
            nextEphemeral.status = "waiting_approval";
          }
          return {
            ...(stopState === 'verified' && state.activeSessionId === sessionId && state.globalError === sessionErrorMessage('SDK_STOP_NOT_VERIFIED') ? {globalError:null} : {}),
            ...(stopState === 'unverified' && state.activeSessionId === sessionId && !state.prompt && current.ephemeral.stopResumeDraft ? {prompt:current.ephemeral.stopResumeDraft.typedText} : {}),
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...current,
                messages: verificationDraft ? retainObservedDraft(current.messages, verificationDraft) : current.messages,
                permissionRequests: stopState === 'verified' ? [] : current.permissionRequests,
                status:keepFailure?'error':status,
                title: title === sessionId && current.title ? current.title : title ?? current.title,
                cwd: cwd ?? current.cwd,
                agentName: agentName ?? current.agentName,
                agentId: agentId ?? current.agentId,
                lettaConnectionId: typeof lettaConnectionId === "string"
                  ? lettaConnectionId.trim() || undefined
                  : current.lettaConnectionId,
                model: typeof model === "string" ? model.trim() || undefined : current.model,
                isEmailSession: isEmailSession ?? current.isEmailSession,
                updatedAt: Date.now(),
                ephemeral: nextEphemeral,
              },
            },
          };
        });

        if (status === "completed" && !existing.ephemeral.errorMessage && previousStatus !== "completed" && !hadPendingPermissions) {
          const activeId = get().activeSessionId;
          if (activeId !== sessionId) {
            get().addNotification({
              id: createNotificationId(),
              sessionId,
              title: title ?? existing.title ?? "Untitled session",
              agentName: agentName ?? existing.agentName,
              status: "completed",
              timestamp: Date.now(),
            });
          }
        }

        if(status==='error'&&previousStatus!=='error'&&!rootState.pendingStart&&get().activeSessionId!==sessionId){
          get().addNotification({id:createNotificationId(),sessionId,title:title??existing.title??'Request failed',agentName:agentName??existing.agentName,status:'error',timestamp:Date.now()});
        }
        // "Completed" stays visible in the sidebar until the user sends the next message.
        // It is cleared back to "idle" when a new prompt is submitted (see handleSend).

        // Switch to this session if it's the one we were waiting for
        if (rootState.pendingStart && !background && !existing.embedded && !sendProgress.hasNewStart()) {
          if (status === "running") {
            // Consume the new-chat draft only once startup is confirmed.
            get().setPrompt("");
            get().setActiveSessionId(sessionId);
            set({ pendingStart: false, prompt: "", globalError: null });
          } else {
            set({
              pendingStart: false,
              ...(status === "error" ? { globalError: resolvedError ?? "Failed to start session." } : {}),
            });
          }
        } else if (
          // Late arrival: session arrived after the 45s timeout fired.
          // If the user sees "Failed to start session" but the session IS now running,
          // auto-navigate to it and clear the error.
          !background && !existing.embedded &&
          status === "running" &&
          !rootState.activeSessionId &&
          rootState.globalError?.includes("Failed to start session")
        ) {
          get().setActiveSessionId(sessionId);
          set({ prompt: "", globalError: null });
        }
        break;
      }

      case "session.deleted": {
        const { sessionId } = event.payload;
        clearAssistantDraft(sessionId);
        const state = get();
        const nextSessions = { ...state.sessions };
        delete nextSessions[sessionId];

        const nextHistoryRequested = new Set(state.historyRequested);
        nextHistoryRequested.delete(sessionId);

        const composerDrafts = { ...state.composerDrafts };
        delete composerDrafts[`chat:${sessionId}`];
        if (state.activeSessionId === sessionId) get().setPrompt("");

        set({
          composerDrafts,
          sessions: nextSessions,
          historyRequested: nextHistoryRequested,
        });

        if (state.activeSessionId === sessionId) {
          const remaining = Object.values(nextSessions).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
          get().setActiveSessionId(remaining[0]?.id ?? null);
        }
        break;
      }

      case 'worker.activity': {
        const { sessionId, activity } = event.payload;
        set(state => {
          const existing = state.sessions[sessionId];
          if (!existing || !activity || activity.conversationId !== sessionId ||
            (existing.lettaConnectionId ?? '') !== (activity.lettaConnectionId ?? '') ||
            (existing.agentId && existing.agentId !== activity.agentId)) return state;
          const previous = existing.workerActivities ?? [];
          const next = reduceWorkerActivity(previous, activity);
          if (next === previous) return state;
          return { sessions: { ...state.sessions, [sessionId]: { ...existing, workerActivities: next } } };
        });
        break;
      }
      case "stream.message": {
        const { sessionId, message } = event.payload;
        if (message.type === "tool_call" || message.type === "tool_result") {
          console.debug("[ui] received tool message", {
            sessionId,
            type: message.type,
            toolCallId: (message as { toolCallId?: string }).toolCallId,
          });
        }
        if (message.type === "stream_event") {
          // Partial token deltas are rendered by local UI state in useMessageWindow.
          // Skipping the global store update prevents full sessions tree churn per token.
          break;
        }
        let previousAssistant: SDKAssistantMessage | undefined;
        if (message.type === "assistant") {
          const existing = rootState.sessions[sessionId] ?? createSession(sessionId);
          const currentEphemeral = existing.ephemeral ?? initialEphemeralState();
          const bufferedDraft = getAssistantDraft(sessionId);
          const priorDraft = bufferedDraft ?? currentEphemeral.assistantDraft;
          if (priorDraft && !sameAssistantMessage(priorDraft, message)) previousAssistant = priorDraft;
          const updatedDraft = updateAssistantDraft(
            bufferedDraft ? { ...currentEphemeral, assistantDraft: bufferedDraft } : currentEphemeral,
            message,
          );
          if (updatedDraft.assistantDraft) {
            setAssistantDraft(sessionId, updatedDraft.assistantDraft);
          }

          // Once the generating transition has been published, avoid calling
          // Zustand set() entirely. This prevents both subscriber notifications
          // and persistence middleware work for every following token.
          if (!previousAssistant && currentEphemeral.status === "generating" && currentEphemeral.tools.length === 0) {
            break;
          }
        }
        set((state) => {
          const existing = state.sessions[sessionId] ?? createSession(sessionId);
          const currentEphemeral = existing.ephemeral ?? initialEphemeralState();
          const messageRunId = extractRunId(message);
          const messageClientRunId = extractClientRunId(message);
          const isStaleTerminalEvent =
            message.type === "result" &&
            typeof messageClientRunId === "string" &&
            typeof existing.latestClientRunId === "string" &&
            messageClientRunId !== existing.latestClientRunId;
          if (isStaleTerminalEvent) {
            console.debug("[useAppStore] ignoring stale result event", {
              sessionId,
              messageClientRunId,
              latestClientRunId: existing.latestClientRunId,
            });
            return state;
          }
          const verificationProgress = message.type === 'loop_status' && (message as {completionPhase?:string}).completionPhase === 'verifying';
          if (verificationProgress && (currentEphemeral.stopState || !messageClientRunId || messageClientRunId !== existing.latestClientRunId || existing.status !== 'running' || currentEphemeral.errorMessage)) return state;
          let messages = retainObservedDraft(existing.messages, previousAssistant);
          if (message.type === 'tool_call') messages = retainObservedDraft(messages, getAssistantDraft(sessionId) ?? currentEphemeral.assistantDraft);
          let ephemeral = currentEphemeral;
          let status: AgentDisplayStatus = currentEphemeral.status;
          const eventTimestamp = Date.now();

          switch (message.type) {
            case 'loop_status': {
              if (verificationProgress) {
                ephemeral = {...currentEphemeral, verifyingCompletion:true};
                status = existing.permissionRequests?.length ? 'waiting_approval' : 'generating';
              }
              break;
            }
            case "reasoning": {
              ephemeral = updateReasoning(currentEphemeral, message);
              status = currentEphemeral.tools.some(tool => tool.status === 'running') ? 'running_tool' : 'thinking';
              break;
            }
            case "tool_call": {
              const toolCall = withMessageTimestamp(message as StreamMessage, eventTimestamp);
              const toolCallId = (toolCall as any).toolCallId ?? (toolCall as any).id ?? (toolCall as any).uuid;
              const existingIndex = typeof toolCallId !== "undefined"
                ? messages.findIndex(
                  (msg) =>
                    msg.type === "tool_call" &&
                    ((msg as any).toolCallId ?? (msg as any).id ?? (msg as any).uuid) === toolCallId,
                )
                : -1;
              if (existingIndex >= 0) {
                messages = messages.map((msg, idx) => (
                  idx === existingIndex ? mergeToolCallMessage(msg, toolCall) : msg
                ));
              } else {
                messages = [...messages, toolCall];
              }

              ephemeral = upsertToolExecution(currentEphemeral, message);
              status = ephemeral.tools.some(tool => tool.status === 'running')
                ? 'running_tool' : currentEphemeral.status;
              break;
            }
            case "tool_result": {
              const toolResult = withMessageTimestamp(message as StreamMessage, eventTimestamp);
              const toolCallId = (toolResult as any).toolCallId ?? (toolResult as any).id ?? (toolResult as any).uuid;
              const existingIndex = typeof toolCallId !== "undefined"
                ? messages.findIndex(
                  (msg) =>
                    msg.type === "tool_result" &&
                    ((msg as any).toolCallId ?? (msg as any).id ?? (msg as any).uuid) === toolCallId,
                )
                : -1;
              if (existingIndex >= 0) {
                messages = messages.map((msg, idx) => (idx === existingIndex ? toolResult : msg));
              } else {
                messages = [...messages, toolResult];
              }

              ephemeral = upsertToolExecution(currentEphemeral, message);
              const hasRunning = ephemeral.tools.some((tool) => tool.status === "running");
              const buildToolErrorText = () => {
                const raw = message as any;
                const candidate = raw.output ?? raw.result ?? raw.error ?? raw.message;
                let errorText = "Tool execution failed";
                if (candidate) {
                  try {
                    errorText = typeof candidate === "string" ? candidate : JSON.stringify(candidate, null, 2);
                  } catch {
                    errorText = String(candidate);
                  }
                }
                return errorText;
              };

              if (message.isError) {
                const errorText = buildToolErrorText();
                ephemeral = {
                  ...ephemeral,
                  // Tool failures are model-visible and the agent can retry or
                  // choose another approach. Only a failed `result` is terminal.
                  errorMessage: undefined,
                  errorDetails: undefined,
                  recoveryMessage: errorText,
                  pendingResultStatus: undefined,
                  pendingResultError: undefined,
                };
                status = hasRunning ? "running_tool" : "thinking";
                break;
              }

              if (!hasRunning && ephemeral.pendingResultStatus) {
                const finalStatus = ephemeral.pendingResultStatus;
                const finalError = finalStatus === "error"
                  ? (ephemeral.pendingResultError ?? buildToolErrorText())
                  : undefined;
                const settledTools = settleCompletedTools(ephemeral.tools);
                status = finalStatus;
                ephemeral = {
                  ...clearEphemeral(ephemeral, finalStatus, finalError),
                  tools: settledTools,
                };
                break;
              }

              // A returned tool is not evidence of new answer text. Only an
              // assistant chunk (or completion verification) means responding.
              status = hasRunning ? "running_tool" : currentEphemeral.verifyingCompletion ? "generating" : "thinking";
              break;
            }
            case "assistant": {
              // The complete draft is buffered outside Zustand above. The local
              // message window owns the throttled streaming presentation.
              ephemeral = {
                ...currentEphemeral,
                assistantDraft: undefined,
                tools: [],
              };
              status = "generating";
              break;
            }
            case "result": {
              const resultError = message.success ? undefined : sessionErrorMessage([message.errorCode,message.errorDetail ?? message.error].filter(Boolean).join(': '));
              const resultDetails = message.success ? undefined : sessionErrorDetails([message.errorCode,message.errorDetail ?? message.error].filter(Boolean).join(': ')) ?? currentEphemeral.errorDetails;
              if (message.success || currentEphemeral.verifyingCompletion || currentEphemeral.stopState) {
                const committed = messageClientRunId ? messages.slice().reverse().find(m=>m.type==='assistant'&&extractClientRunId(m)===messageClientRunId) : undefined;
                const streamed = getAssistantDraft(sessionId) ?? currentEphemeral.assistantDraft ?? (committed?.type==='assistant' ? committed : undefined);
                const finalAnswer = message.success ? finalAssistantText(message.result, streamed, messages, messageClientRunId) : streamed?.content;
                const draft = finalAnswer === undefined ? undefined : {
                  ...streamed,type:'assistant' as const,
                  ...(messageClientRunId ? {clientRunId:messageClientRunId} : {}),
                  ...(messageRunId ? {runId:messageRunId} : {}),
                  uuid:streamed?.uuid ?? `sdk-result:${messageClientRunId ?? messageRunId ?? eventTimestamp}`,
                  content:finalAnswer,
                };
                if (draft) {
                  const existingIndex = messages.findIndex(
                    (m) => m.type === "assistant" && "uuid" in m && "uuid" in draft && m.uuid === draft.uuid
                  );
                  const finalMessage: StreamMessage = withMessageTimestamp({
                    ...draft,
                    content: draft.content ?? "",
                  } as StreamMessage, eventTimestamp);
                  messages = existingIndex >= 0
                    ? messages.map((msg, idx) => (idx === existingIndex ? finalMessage : msg))
                    : [...messages, finalMessage];
                }
              }

              clearAssistantDraft(sessionId);
              const hasPendingPermissions = (existing.permissionRequests?.length ?? 0) > 0;

              if (hasPendingPermissions) {
                status = "waiting_approval";
                ephemeral = {
                  ...currentEphemeral,
                  assistantDraft: undefined,
                  verifyingCompletion: undefined,
                  pendingResultStatus: message.success ? "completed" : "error",
                  pendingResultError: resultError,
                  errorDetails: resultDetails,
                };
                break;
              }

              if (message.success) {
                status = "completed";
                ephemeral = {
                  ...clearEphemeral(currentEphemeral, "completed"),
                  tools: settleCompletedTools(currentEphemeral.tools),
                };
              } else {
                status = "error";
                ephemeral = clearEphemeral({...currentEphemeral,errorDetails:resultDetails}, "error", resultError);
              }
              break;
            }
            case "error": {
              // Native SDK may report an error before its final result. Show
              // feedback now without discarding running tools/approval state.
              ephemeral={...currentEphemeral,errorDetails:sessionErrorDetails((message as {error?:string;message?:string}).error??(message as {message?:string}).message),recoveryMessage:sessionErrorMessage((message as {error?:string;message?:string}).error??(message as {message?:string}).message)};
              break;
            }
            case "init": {
              status = "thinking";
              ephemeral = {
                ...currentEphemeral,
                status,
                lastUpdated: Date.now(),
              };
              break;
            }
            default: {
              break;
            }
          }

          if (message.type === 'result' && currentEphemeral.stopState) {
            status = currentEphemeral.stopState === 'unverified' ? 'error' : currentEphemeral.status;
            ephemeral = {...ephemeral,stopState:currentEphemeral.stopState,stopRequestId:currentEphemeral.stopRequestId,
              stopResumeDraft:currentEphemeral.stopResumeDraft,errorMessage:currentEphemeral.errorMessage,
              pendingResultStatus:undefined,pendingResultError:undefined,verifyingCompletion:undefined};
          }
          const sessionStatus: SessionStatus =
            message.type === 'result' && currentEphemeral.stopState ? existing.status : message.type === "result"
              ? (status === "error" ? "error" : status === "waiting_approval" ? existing.status : "completed")
              : existing.status;

          return {
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...existing,
                status: sessionStatus,
                latestRunId: messageRunId ?? existing.latestRunId,
                latestClientRunId: messageClientRunId ?? existing.latestClientRunId,
                messages,
                ephemeral: {
                  ...ephemeral,
                  status,
                  activityAt: ['init', 'assistant', 'tool_call', 'tool_result'].includes(message.type) ||
                    (message.type === 'reasoning' && ephemeral.reasoning !== currentEphemeral.reasoning)
                    ? eventTimestamp : ephemeral.activityAt,
                  lastUpdated: Date.now(),
                },
              },
            },
          };
        });

        if (message.type === "result" && message.success) {
          void (async () => {
            const settledSession = get().sessions[sessionId];
            const latestRunId = settledSession?.latestRunId;

            if (latestRunId) {
              await waitForRunToSettle(latestRunId);
              await delay(150);
            } else {
              await delay(250);
            }

            const latestState = get();
            const latestSession = latestState.sessions[sessionId];
            if (!latestSession || latestSession.isLoadingHistory) {
              return;
            }
            latestState.fetchSessionHistory(sessionId, 100);
          })();
        }
        break;
      }

      case "stream.user_prompt": {
        const { sessionId, prompt, attachments, content, afterStop } = event.payload;
        if (rootState.sessions[sessionId]?.ephemeral.stopState && !afterStop) break;
        clearAssistantDraft(sessionId);
        set((state) => {
          const existing = state.sessions[sessionId] ?? createSession(sessionId);
          const newMessages = [
            ...existing.messages,
            withMessageTimestamp({ type: "user_prompt" as const, origin:'user' as const, prompt, attachments, content }, Date.now()),
          ];
          const nextEphemeral = clearEphemeral(existing.ephemeral ?? initialEphemeralState(), "thinking");
          nextEphemeral.turnStartedAt = Date.now();
          nextEphemeral.activityAt = undefined;
          nextEphemeral.stopWarning=existing.ephemeral.stopWarning??(existing.ephemeral.stopState==='unverified'||existing.ephemeral.errorMessage===sessionErrorMessage('SDK_STOP_NOT_VERIFIED')?existing.ephemeral.errorMessage:undefined);
          return {
            ...(state.activeSessionId===sessionId&&state.globalError===sessionErrorMessage('SDK_STOP_NOT_VERIFIED')?{globalError:null}:{}),
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...existing,
                messages: newMessages,
                lastPrompt: prompt,
                latestPromptRequestId: event.payload.clientRequestId,
                latestRunId: undefined,
                latestClientRunId: undefined,
                ephemeral: nextEphemeral,
              },
            },
          };
        });
        break;
      }

      case "permission.cancelled": {
        const { sessionId, toolUseId } = event.payload;
        const existing=get().sessions[sessionId];
        if(existing?.permissionRequests.some(request=>request.toolUseId===toolUseId))get().resolvePermissionRequest(sessionId,toolUseId,existing.ephemeral.status==='waiting_approval'?'thinking':existing.ephemeral.status);
        break;
      }

      case "permission.request": {
        const { sessionId, toolUseId, toolName, input } = event.payload;
        set((state) => {
          const existing = state.sessions[sessionId] ?? createSession(sessionId);
          return {
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...existing,
                permissionRequests: [...existing.permissionRequests, { toolUseId, toolName, input }],
                ephemeral: {
                  ...existing.ephemeral,
                  status: "waiting_approval",
                  activityAt: Date.now(),
                  lastUpdated: Date.now(),
                },
              },
            },
          };
        });
        break;
      }

      case "runner.error": {
        set(state=>({ globalError: state.globalError===sessionErrorMessage('SDK_STOP_NOT_VERIFIED')?state.globalError:sessionErrorMessage(event.payload.message), pendingStart: false }));
        break;
      }

      case "plan_mode_state": {
        const { sessionId, mode, planFilePath } = event.payload;
        set((state) => {
          const existing = state.sessions[sessionId];
          if (!existing) return state;
          return {
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...existing,
                planMode: mode,
                planFilePath,
              },
            },
          };
        });
        break;
      }

      case "plan_mode_plan": {
        const { sessionId, planFilePath, body } = event.payload;
        set((state) => {
          const existing = state.sessions[sessionId];
          if (!existing) return state;
          return {
            sessions: {
              ...state.sessions,
              [sessionId]: {
                ...existing,
                planFilePath,
                planBody: body,
                planUpdatedAt: Date.now(),
              },
            },
          };
        });
        break;
      }
    }
  }
}), {
  name: APP_PREFERENCES_STORAGE_KEY,
  storage: createJSONStorage(() => createPreferenceStorage(() => localStorage)),
  partialize: (state) => ({
    selectedModel: state.selectedModel,
    newConversationAgentId: state.newConversationAgentId,
    showReasoningInChat: state.showReasoningInChat,
    permissionMode: state.permissionMode,
  }),
}));
