/**
 * Type definitions for the runner module.
 */

import type { ServerEvent } from "../../types.js";
import type { PendingPermission, SessionPermissionGrants } from "../runtime-state.js";
import type {
  MessageContentItem,
  SDKInitMessage,
  SDKMessage,
  SendMessage,
} from "@letta-ai/letta-agent-sdk";

/**
 * Simplified session type for runner.
 */
export type RunnerSession = {
  id: string;
  title: string;
  status: string;
  cwd?: string;
  pendingPermissions: Map<string, PendingPermission>;
  permissionGrants?: SessionPermissionGrants;
};

/** Desktop lifecycle adapter around native SDK execution. */
export type RunnerLettaSession = {
  initialize(): Promise<SDKInitMessage>;
  send(message: SendMessage): Promise<void>;
  stream(): AsyncGenerator<SDKMessage>;
  abort(): Promise<void>;
  readonly agentId: string | null;
  readonly conversationId: string | null;
  readonly accountScopeKey?: string;
  readonly connectionId?: string;
  readonly cancellationRequested?: boolean;
  readonly usesDesktopSdk?: boolean;
  getDisplayName?():Promise<string|undefined>;
  readonly planMode?: import('./plan-mode/mode-manager.js').PlanModeManager;
  close?(): void;
};
/** Provider-neutral lifecycle; the legacy name stays as a source-compatible alias. */
export type RunnerAgentSession = RunnerLettaSession;

/**
 * Options for running a Letta session.
 */
export type RunnerOptions = {
  onWorkerActivity?: (event: import('../../../shared/worker-activity.js').OwnedWorkerActivity) => void;
  prompt: string;
  timing?:import('./sdk/startup-timing.js').StartupTiming;
  content?: MessageContentItem[];
  voiceProgress?: boolean;
  keepWarm?: boolean;
  /** Main-owned foreground chat grant; never read from renderer input. */
  interactiveLocalMcp?: boolean;
  session: RunnerSession;
  resumeConversationId?: string;
  preferredAgentId?: string;
  /** Persisted routing hint only; verified conversation ownership wins. */
  agentScopeHint?: string;
  lettaConnectionId?: string;
  computerDeviceId?: string | null;
  /** Main-owned capability captured when the foreground turn was submitted. */
  chatBrowserGrant?: string;
  /** Queue ownership check, immediately before sending to a registered computer. */
  isComputerSendCancelled?: () => boolean;
  model?: string;
  reasoningEffort?: import('../../../shared/chat-reasoning-effort.js').ChatReasoningEffort;
  permissionMode?: "standard" | "acceptEdits" | "unrestricted" | "strict";
  onEvent: (event: ServerEvent) => void;
  onSessionUpdate?: (updates: { lettaConversationId?: string;agentId?:string;lettaConnectionId?:string }) => void;
};

/**
 * Handle returned by runLetta for controlling the session.
 */
export type RunnerHandle = {
  abort: () => Promise<void>;
  sessionId: string;
  /** Settles after the stream closes and runner cleanup releases ownership. */
  done: Promise<void>;
};

/**
 * Context passed through the runner execution.
 */
export type RunnerContext = {
  sessionKey: string;
  currentSessionId: string;
  abortController: AbortController;
  signal: AbortSignal;
  agentName: string;
};
