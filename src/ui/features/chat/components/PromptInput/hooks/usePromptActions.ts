/**
 * Hook for managing prompt actions (send, stop, slash commands).
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { useSlashCommands } from "./useSlashCommands";
import { composerDraftKey, useAppStore } from "../../../../../store/useAppStore";
import {hasBlockedConversationOwner,hasUnsettledStop,isPromptTurnRunning,markStopRequested,requestConversationStop} from '../../../../../utils/request-stop';
import { sendProgress } from '../../../../../utils/send-progress';
import { sendPrompt } from '../../../../../utils/send-prompt';
import { generateSessionTitle } from "../../../../../utils/session";
import type { ChatReasoningEffort } from '../../../../../../shared/chat-reasoning-effort';

import type { ChatAttachment, ClientEvent, MessageContentItem } from "../../../../../types";

const DEFAULT_ALLOWED_TOOLS = "Read,Edit,Bash";

export interface SendMessageOptions {
  text?: string;
  content?: MessageContentItem[];
  attachments?: ChatAttachment[];
  reasoningEffort?: ChatReasoningEffort;
}

export interface UsePromptActionsOptions {
  sendEvent: (event: ClientEvent) => void;
  onOpenMemory?: () => void;
  overrideSessionId?: string;
}

export interface UsePromptActionsResult {
  prompt: string;
  setPrompt: (prompt: string) => void;
  isRunning: boolean;
  computerDeviceId: string | null;
  selectComputer: (deviceId: string | null) => void;
  handleSend: (options?: SendMessageOptions) => Promise<void>;
  handleQueueAfterResponse: (options: SendMessageOptions & { queuedText: string }) => Promise<void>;
  handleStopAndResend: (options?: SendMessageOptions) => Promise<void>;
  handleVoiceSend: (text: string, onRequest: (id: string) => void) => Promise<void>;
  handleStop: () => void;
  handleSlashCommand: (rawPrompt: string) => Promise<boolean>;
}

export function usePromptActions(
  sendEvent: (event: ClientEvent) => void,
  onOpenMemory?: () => void,
  overrideSessionId?: string
): UsePromptActionsResult {
  const scope = useAppStore(state => overrideSessionId ? `chat:${overrideSessionId}` : composerDraftKey(state));
  const prompt = useAppStore((state) => overrideSessionId ? state.composerDrafts[scope] ?? '' : state.prompt);
  const cwd = useAppStore((state) => state.cwd);
  const pendingStart = useAppStore((state) => state.pendingStart);
  const globalActiveSessionId = useAppStore((state) => state.activeSessionId);
  const activeSessionId = overrideSessionId ?? globalActiveSessionId;
  const activeSession = useAppStore((state) =>
    activeSessionId ? state.sessions[activeSessionId] : undefined
  );
  const computerScope = JSON.stringify([scope, activeSession?.lettaConnectionId]);
  const [computerSelection, setComputerSelection] = useState<{ scope: string; deviceId: string | null }>();
  const computerDeviceId = computerSelection?.scope === computerScope
    ? computerSelection.deviceId : activeSession?.computerDeviceId ?? null;
  const selectComputer = useCallback((deviceId: string | null) =>
    setComputerSelection({ scope: computerScope, deviceId }), [computerScope]);
  const draftSelectedModel = useAppStore((state) => state.selectedModel);
  const requestModel = activeSessionId
    ? activeSession?.model?.trim() ?? ""
    : draftSelectedModel.trim();
  const newConversationAgentId = useAppStore((state) => state.newConversationAgentId);
  const permissionMode = useAppStore((state) => state.permissionMode);
  const setPrompt = useCallback((text: string) => useAppStore.getState().setComposerDraft(scope, text), [scope]);
  const setPendingStart = useAppStore((state) => state.setPendingStart);
  const setGlobalError = useAppStore((state) => state.setGlobalError);
  const setActiveSessionId = useAppStore((state) => state.setActiveSessionId);
  const appendCliResult = useAppStore((state) => state.appendCliResult);
  const startTimeoutRef = useRef<number | null>(null);

  // Check if the current UI turn is actively processing.
  // Do not use top-level session.status here: session.list/history can report
  // stale backend "running" after the visible turn is done, which leaves the
  // input stuck on the red stop button. stream.user_prompt/init/result drive
  // ephemeral.status for the live turn.
  const isRunning = isPromptTurnRunning(activeSession,!overrideSessionId && !activeSessionId && pendingStart);

  const handleSend = useCallback(
    async (options?: SendMessageOptions) => {
      const text = options?.text ?? prompt;
      const trimmedText = text.trim();
      const hasAttachments = (options?.attachments?.length ?? 0) > 0;

      if (!trimmedText && !hasAttachments) {
        return;
      }

      if (!activeSessionId) {
        setGlobalError(null);
        setPendingStart(true);
        const derivedTitle = generateSessionTitle(text, options?.attachments ?? []);
        await sendPrompt(sendEvent, {
          type: "session.start",
          payload: {
            title: derivedTitle,
            prompt: text,
            content: options?.content,
            attachments: options?.attachments,
            cwd: cwd.trim() || undefined,
            allowedTools: DEFAULT_ALLOWED_TOOLS,
            agentId: newConversationAgentId.trim() || undefined,
            computerDeviceId,
            model: requestModel,
            reasoningEffort: options?.reasoningEffort,
            permissionMode,
          },
        }, scope);
        // Keep the draft until session.status confirms a real running session.
        // Startup failure must not erase the user's unsent text.
      } else {
        if (isRunning) {
          setGlobalError("Session is still running. Please wait for it to finish.");
          return;
        }
        await sendPrompt(sendEvent, {
          type: "session.continue",
          payload: {
            sessionId: activeSessionId,
            prompt: text,
            content: options?.content,
            attachments: options?.attachments,
            cwd: overrideSessionId ? undefined : activeSession?.cwd,
            agentId: activeSession?.agentId,
            lettaConnectionId: activeSession?.lettaConnectionId ?? "",
            computerDeviceId,
            model: requestModel,
            reasoningEffort: options?.reasoningEffort,
            permissionMode,
          },
        }, scope);
      }
    },
    [
      activeSession,
      activeSessionId,
      computerDeviceId,
      cwd,
      isRunning,
      newConversationAgentId,
      overrideSessionId,
      prompt,
      permissionMode,
      requestModel,
      sendEvent,
      scope,
      setGlobalError,
      setPendingStart,
    ]
  );

  const handleStop = useCallback(() => {
    if (!activeSessionId) {
      if (pendingStart) {
        setPendingStart(false);
        setGlobalError(null);
        sendEvent({ type: "session.cancelPending", payload: {} });
      }
      return;
    }

    requestConversationStop(activeSessionId, sendEvent);
  }, [activeSessionId, pendingStart, sendEvent, setGlobalError, setPendingStart]);

  const handleVoiceSend = useCallback(async (text: string, onRequest: (id: string) => void) => {
    const state = useAppStore.getState();
    const current = activeSessionId ? state.sessions[activeSessionId] : undefined;
    if (overrideSessionId || composerDraftKey(state) !== scope || state.activeSessionId !== activeSessionId ||
        (activeSessionId && (!current || current.agentId !== activeSession?.agentId || current.lettaConnectionId !== activeSession?.lettaConnectionId)))
      throw Error('The active chat changed.');
    if (sendProgress.locked(scope) || state.pendingStart) throw Error('The previous message is still awaiting acknowledgment.');
    if (hasUnsettledStop(current) || hasBlockedConversationOwner(current)) throw Error('Stop is not verified. The instruction was not sent.');
    const prompt = text.trim();
    if (!prompt) return;
    const options = { preserveDraft: true, onRequest };
    const payload = { prompt, computerDeviceId, model: current?.model ?? state.selectedModel,
      permissionMode: state.permissionMode };
    if (!activeSessionId) {
      state.setGlobalError(null);
      state.setPendingStart(true);
      await sendPrompt(sendEvent, { type: 'session.start', payload: { ...payload,
        title: generateSessionTitle(prompt, []), cwd: state.cwd.trim() || undefined,
        agentId: state.newConversationAgentId.trim() || undefined, allowedTools: DEFAULT_ALLOWED_TOOLS,
      } }, scope, options);
      return;
    }
    const ready = { ...payload, sessionId: activeSessionId, cwd: current?.cwd,
      agentId: current?.agentId, lettaConnectionId: current?.lettaConnectionId ?? '' };
    if (isPromptTurnRunning(current)) {
      if (!current?.latestPromptRequestId) throw Error('The current run could not be identified. The instruction was not sent.');
      if (Object.keys(current.ephemeral.queuedPrompts ?? {}).length) throw Error('Review queued messages before interrupting. The instruction was not sent.');
      await sendPrompt(sendEvent, { type: 'session.stopAndContinue', payload: { ...ready,
        replaceRequestId: current.latestPromptRequestId,
      } }, scope, options);
      return;
    }
    await sendPrompt(sendEvent, { type: 'session.continue', payload: ready }, scope, options);
  }, [activeSessionId, activeSession?.agentId, activeSession?.lettaConnectionId, computerDeviceId, overrideSessionId, scope, sendEvent]);

  const handleQueueAfterResponse = useCallback(
    async (options: SendMessageOptions & { queuedText: string }) => {
      if (!activeSessionId) return;
      const text = options?.text ?? prompt;
      const trimmedText = text.trim();
      const hasAttachments = (options?.attachments?.length ?? 0) > 0;
      if (!trimmedText && !hasAttachments) return;

      await sendPrompt(sendEvent, {
        type: "session.continue",
        payload: {
          sessionId: activeSessionId,
          prompt: text,
          queuedText: options.queuedText,
          content: options?.content,
          attachments: options?.attachments,
          cwd: overrideSessionId ? undefined : activeSession?.cwd,
          agentId: activeSession?.agentId,
          lettaConnectionId: activeSession?.lettaConnectionId ?? "",
          computerDeviceId,
          model: requestModel,
          reasoningEffort: options?.reasoningEffort,
          permissionMode,
        },
      }, scope);
    },
    [activeSession?.agentId, activeSession?.cwd, activeSession?.lettaConnectionId, activeSessionId, computerDeviceId, overrideSessionId, permissionMode, prompt, requestModel, sendEvent, scope]
  );

  const handleStopAndResend = useCallback(
    async (options?: SendMessageOptions) => {
      if (!activeSessionId) return;
      const text = options?.text ?? prompt;
      const trimmedText = text.trim();
      const hasAttachments = (options?.attachments?.length ?? 0) > 0;
      if (!trimmedText && !hasAttachments) return;

      const originalPrompt = activeSession?.lastPrompt?.trim();
      const combinedText = originalPrompt
        ? `${originalPrompt}\n\nAdditional instruction from user:\n${text}`
        : text;
      const combinedContent = options?.content?.map((item) => {
        if (item.type === "text") return { ...item, text: combinedText };
        return item;
      });

      if (sendProgress.locked(scope)) throw new Error('A message is awaiting acknowledgment.');
      if (!markStopRequested(activeSessionId, {queuedPrompt:combinedText,typedText:text})) throw new Error('Stop is already pending.');

      await sendPrompt(sendEvent, {
        type: "session.stopAndContinue",
        payload: {
          sessionId: activeSessionId,
          prompt: combinedText,
          content: combinedContent,
          attachments: options?.attachments,
          cwd: overrideSessionId ? undefined : activeSession?.cwd,
          agentId: activeSession?.agentId,
          lettaConnectionId: activeSession?.lettaConnectionId ?? "",
          computerDeviceId,
          model: requestModel,
          reasoningEffort: options?.reasoningEffort,
          permissionMode,
        },
      }, scope);
    },
    [activeSession?.agentId, activeSession?.cwd, activeSession?.lastPrompt, activeSession?.lettaConnectionId, activeSessionId, computerDeviceId, overrideSessionId, permissionMode, prompt, requestModel, sendEvent, scope]
  );

  // Keep one slash-command dispatcher. PromptInput previously used a second,
  // older switch in this hook, so newly added commands such as /connect were
  // visible in suggestions but always fell through as unsupported.
  const { handleSlashCommand } = useSlashCommands({
    activeSessionId: activeSessionId ?? null,
    handleSend,
    onOpenMemory,
    setActiveSessionId,
    setGlobalError,
    setPrompt,
    appendCliResult,
  });

  useEffect(() => {
    if (!pendingStart) {
      if (startTimeoutRef.current) {
        window.clearTimeout(startTimeoutRef.current);
        startTimeoutRef.current = null;
      }
      return;
    }

    startTimeoutRef.current = window.setTimeout(() => {
      const state = useAppStore.getState();
      const hasRunningSession = Object.values(state.sessions).some(
        (session) => session.status === "running"
      );

      // Only show the error if the session truly hasn't appeared yet.
      // The Letta API can sometimes take >15s to respond; giving it 45s
      // prevents false "Failed to start" errors when the server is just slow.
      if (state.pendingStart && !sendProgress.hasNewStart() && !state.activeSessionId && !hasRunningSession) {
        state.setPendingStart(false);
        state.setGlobalError("Failed to start session. Please try again.");
      }

      startTimeoutRef.current = null;
    }, 45000);

    return () => {
      if (startTimeoutRef.current) {
        window.clearTimeout(startTimeoutRef.current);
        startTimeoutRef.current = null;
      }
    };
  }, [pendingStart, setGlobalError, setPendingStart]);

  return {
    prompt,
    setPrompt,
    isRunning,
    computerDeviceId,
    selectComputer,
    handleSend,
    handleQueueAfterResponse,
    handleStopAndResend,
    handleVoiceSend,
    handleStop,
    handleSlashCommand,
  };
}
