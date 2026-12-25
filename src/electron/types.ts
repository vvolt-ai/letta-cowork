/**
 * Letta SDK message types for electron communication.
 */

// Re-export SDK types
import type { ChatReasoningEffort } from "../shared/chat-reasoning-effort.js";
export type {
  SDKMessage,
  SDKInitMessage,
  SDKAssistantMessage,
  SDKToolCallMessage,
  SDKToolResultMessage,
  SDKReasoningMessage,
  SDKResultMessage,
  CanUseToolResponse,
  MessageContentItem,
} from "@letta-ai/letta-agent-sdk";

export type ChatAttachmentKind = "image" | "file";

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  kind: ChatAttachmentKind;
}

export type UserPromptMessage = {
  type: "user_prompt";
  prompt: string;
  attachments?: ChatAttachment[];
  content?: MessageContentItem[];
  origin?: 'user' | 'task_notification' | 'cron' | 'subagent' | 'system' | 'channel' | 'unknown';
};

// Import for union type and local use
import type { SDKMessage, CanUseToolResponse, MessageContentItem } from "@letta-ai/letta-agent-sdk";

export type StreamMessage = SDKMessage | UserPromptMessage;

export type SessionStatus = "idle" | "running" | "completed" | "error";

export type SessionInfo = {
  id: string;
  title: string;
  status: SessionStatus;
  lettaConversationId?: string;
  cwd?: string;
  agentName?: string;
  agentId?: string;
  lettaConnectionId?: string;
  computerDeviceId?: string | null;
  model?: string;
  createdAt: number;
  updatedAt: number;
};

// Server -> Client events
export type ServerEvent =
  | { type: 'worker.activity'; payload: { sessionId: string; activity: import('../shared/worker-activity.js').OwnedWorkerActivity } }
  | { type: "stream.message"; payload: { sessionId: string; message: StreamMessage; clientRequestId?: string } }
  | { type: "stream.user_prompt"; payload: { clientRequestId?: string; sessionId: string; prompt: string; attachments?: ChatAttachment[]; content?: MessageContentItem[]; afterStop?:boolean } }
  | { type: "session.messageAdmission"; payload: import('../shared/chat-message-queue.js').MessageAdmission }
  | { type: 'session.sendProgress'; payload: {clientRequestId:string;sessionId?:string;phase:'preparing'|'failed'} }
  | { type: "session.status"; payload: { sessionId: string; status: SessionStatus; title?: string; cwd?: string; error?: string; agentName?: string; agentId?: string; lettaConnectionId?: string; model?: string; background?: boolean; isEmailSession?: boolean; stopState?: 'stopping' | 'verified' | 'unverified'; stopRequestId?: string } }
  | { type: "session.list"; payload: { sessions: SessionInfo[] } }
  | { type: "session.computer"; payload: { sessionId: string; computerDeviceId: string | null } }
  | {
      type: "session.history";
      payload: {
        sessionId: string;
        status: SessionStatus;
        messages: StreamMessage[];
        hasMore?: boolean;
        nextBefore?: string;
        requestedBefore?: string;
        totalFetchedCount?: number;
        totalDisplayableCount?: number;
        error?: string;
      };
    }
  | { type: "session.deleted"; payload: { sessionId: string } }
  | { type: "session.pendingCancelled"; payload: Record<string, never> }
  | { type: 'permission.cancelled'; payload: {sessionId:string;toolUseId:string} }
  | { type: "permission.request"; payload: { sessionId: string; toolUseId: string; toolName: string; input: unknown; source?: "live" | "recovered"; runId?: string; conversationId?: string; isStuckRun?: boolean; requestedAt?: number } }
  | { type: "runner.error"; payload: { sessionId?: string; message: string } }
  | { type: "plan_mode_state"; payload: { sessionId: string; mode: "plan" | "unrestricted"; planFilePath: string | null } }
  | { type: "plan_mode_plan"; payload: { sessionId: string; planFilePath: string; body: string } }
  | {
      type: "whatsapp-bridge-status";
      payload: {
        state: "stopped" | "starting" | "qr" | "connected" | "reconnecting" | "error";
        connected: boolean;
        selfJid: string;
        qrAvailable: boolean;
        qrDataUrl: string;
        message: string;
        lastError: string;
        updatedAt: number;
      };
    };

// Client -> Server events
export type ClientEvent =
  | { type: "session.start"; payload: { clientRequestId?: string; voiceProgress?: boolean; title: string; prompt: string; content?: MessageContentItem[]; attachments?: ChatAttachment[]; cwd?: string; allowedTools?: string; agentId?: string; lettaConnectionId?: string; computerDeviceId?: string | null; model?: string; reasoningEffort?: ChatReasoningEffort; permissionMode?: "standard" | "acceptEdits" | "unrestricted" | "strict"; background?: boolean; isEmailSession?: boolean } }
  | { type: "session.continue"; payload: { clientRequestId?: string; voiceProgress?: boolean; sessionId: string; prompt: string; queuedText?: string; content?: MessageContentItem[]; attachments?: ChatAttachment[]; cwd?: string; agentId?: string; lettaConnectionId?: string; computerDeviceId?: string | null; model?: string; reasoningEffort?: ChatReasoningEffort; permissionMode?: "standard" | "acceptEdits" | "unrestricted" | "strict" } }
  | { type: "session.stopAndContinue"; payload: { clientRequestId?: string; voiceProgress?: boolean; replaceRequestId?: string; sessionId: string; prompt: string; content?: MessageContentItem[]; attachments?: ChatAttachment[]; cwd?: string; agentId?: string; lettaConnectionId?: string; computerDeviceId?: string | null; model?: string; reasoningEffort?: ChatReasoningEffort; permissionMode?: "standard" | "acceptEdits" | "unrestricted" | "strict" } }
  | { type: "session.stop"; payload: { sessionId: string } }
  | { type: "session.delete"; payload: { sessionId: string } }
  | { type: "session.abort"; payload: { sessionId: string } }
  | { type: "session.abortAll"; payload: Record<string, never> }
  | { type: "session.cancelPending"; payload: Record<string, never> }
  | { type: "session.list" }
  | { type: "session.history"; payload: { sessionId: string; limit?: number; before?: string; lettaConnectionId?: string } }
  | { type: "session.rename"; payload: { sessionId: string; title: string } }
  | { type: "permission.response"; payload: { sessionId: string; toolUseId: string; result: CanUseToolResponse; scope?: "once" | "tool" | "session" } };
