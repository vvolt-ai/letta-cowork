/**
 * Type definitions for session IPC handlers
 */

import type { RunnerHandle } from "../../../libs/runner/index.js";
import type { PendingPermission } from "../../../libs/runtime-state.js";

/**
 * Context shared across session handlers
 */
export interface SessionIpcContext {
    runnerHandles: Map<string, RunnerHandle>;
    broadcast: (event: ServerEvent) => void;
}

/**
 * Server event types
 */
export interface ServerEvent {
    type: string;
    payload: Record<string, unknown>;
}

/**
 * Message batch for history retrieval
 */
export interface MessageBatch {
    messages: unknown[];
    hasMore: boolean;
    nextBefore?: string;
    totalFetchedCount: number;
    totalDisplayableCount: number;
    allFiltered: unknown[];
}

/**
 * Session creation options
 */
export interface SessionStartOptions {
    clientRequestId?: string;
    voiceProgress?: boolean;
    prompt?: string;
    content?: unknown;
    attachments?: unknown[];
    cwd?: string;
    agentId?: string;
    lettaConnectionId?: string;
    computerDeviceId?: string | null;
    model?: string;
    reasoningEffort?: import('../../../../shared/chat-reasoning-effort.js').ChatReasoningEffort;
    permissionMode?: "standard" | "acceptEdits" | "unrestricted" | "strict";
    title?: string;
    background?: boolean;
    isEmailSession?: boolean;
}

/**
 * Session continuation options
 */
export interface SessionContinueOptions {
    clientRequestId?: string;
    voiceProgress?: boolean;
    queuedText?: string;
    sessionId: string;
    prompt?: string;
    content?: unknown;
    attachments?: unknown[];
    cwd?: string;
    agentId?: string;
    lettaConnectionId?: string;
    computerDeviceId?: string | null;
    model?: string;
    reasoningEffort?: import('../../../../shared/chat-reasoning-effort.js').ChatReasoningEffort;
    permissionMode?: "standard" | "acceptEdits" | "unrestricted" | "strict";
}

/**
 * Runner handle with abort capability
 */
export type { RunnerHandle };

/**
 * Pending permission type
 */
export type { PendingPermission };
