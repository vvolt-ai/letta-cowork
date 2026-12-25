/**
 * PromptInput - Main component for chat input with attachments, slash commands, and model selection.
 */

import { memo, useCallback, useEffect, useRef, useState } from "react";


import { AttachmentPreview } from "./AttachmentPreview";
import { ComposerSettings } from './ComposerSettings';
import { ComputerPicker } from './ComputerPicker';
import { isReadyAttachment, useAttachments } from "./hooks/useAttachments";
import { useModels } from "./hooks/useModels";
import { usePromptActions } from "./hooks/usePromptActions";
import { useSlashSuggestions } from "./hooks/useSlashCommands";
import { useDictation, type DictationLanguage } from './hooks/useDictation';
import { ModelSelector } from "./ModelSelector";
import { PromptTextArea } from "./PromptTextArea";
import { QueuedMessageList, type QueuedMessageListHandle } from './QueuedMessageList';
import { SlashCommandSuggestions } from "./SlashCommandSuggestions";
import { buildTextWithLinks } from "./utils/formatPrompt";
import { composerDraftKey, useAppStore, type AppState, type PermissionMode } from "../../../../store/useAppStore";
import { VoiceMode } from '../VoiceMode';
import { sendProgress, sendProgressLabel, useSendProgress } from '../../../../utils/send-progress';
import type { ChatReasoningEffort } from '../../../../../shared/chat-reasoning-effort';

import type { ChatAttachment, ClientEvent, MessageContentItem } from "../../../../types";

const MAX_HEIGHT = 168;
const MIN_HEIGHT = 44;

function resizePromptArea(textarea: HTMLTextAreaElement) {
  textarea.style.height = 'auto';
  const height = Math.min(Math.max(textarea.scrollHeight, MIN_HEIGHT), MAX_HEIGHT);
  textarea.style.height = `${height}px`;
  textarea.style.overflowY = height === MAX_HEIGHT ? 'auto' : 'hidden';
}

interface PromptInputProps {
  sendEvent: (event: ClientEvent) => void;
  onSendMessage?: () => void;
  disabled?: boolean;
  onOpenMemory?: () => void;
  fullWidth?: boolean;
  overrideSessionId?: string;
  onCloseVoice?: () => void;
}

export const PromptInput = memo(function PromptInput({
  sendEvent,
  onSendMessage,
  disabled = false,
  onOpenMemory,
  fullWidth = false,
  overrideSessionId,
  onCloseVoice,
}: PromptInputProps) {
  const voiceProgressEnabled = Boolean(onCloseVoice);
  const sendWithVoiceProgress = useCallback((event: ClientEvent) => {
    if (voiceProgressEnabled && (event.type === 'session.start' || event.type === 'session.continue' || event.type === 'session.stopAndContinue')) {
      sendEvent({ ...event, payload: { ...event.payload, voiceProgress: true } } as ClientEvent);
    } else sendEvent(event);
  }, [sendEvent, voiceProgressEnabled]);
  const {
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
  } = usePromptActions(
    sendWithVoiceProgress, onOpenMemory, overrideSessionId
  );

  const draftSelectedModel = useAppStore((state: AppState) => state.selectedModel);
  const setDraftSelectedModel = useAppStore((state: AppState) => state.setSelectedModel);
  const setSessionModel = useAppStore((state: AppState) => state.setSessionModel);
  const showReasoningInChat = useAppStore((state: AppState) => state.showReasoningInChat);
  const setShowReasoningInChat = useAppStore((state: AppState) => state.setShowReasoningInChat);
  const setGlobalError = useAppStore((state: AppState) => state.setGlobalError);
  const permissionMode = useAppStore((state: AppState) => state.permissionMode);
  const setPermissionMode = useAppStore((state: AppState) => state.setPermissionMode);
  const globalActiveSessionId = useAppStore((state: AppState) => state.activeSessionId);
  const activeSessionId = overrideSessionId ?? globalActiveSessionId;
  const activeAgentId = useAppStore((state: AppState) =>
    activeSessionId ? state.sessions[activeSessionId]?.agentId : undefined
  );
  const activeConnectionId = useAppStore((state: AppState) =>
    activeSessionId ? state.sessions[activeSessionId]?.lettaConnectionId : undefined
  );
  const activeSessionModel = useAppStore((state: AppState) =>
    activeSessionId ? state.sessions[activeSessionId]?.model : undefined
  );
  const newConversationAgentId = useAppStore((state: AppState) => state.newConversationAgentId);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const queueRef = useRef<QueuedMessageListHandle>(null);
  const [defaultAgentId, setDefaultAgentId] = useState<string | null>(null);
  const scope = useAppStore(state => overrideSessionId ? `chat:${overrideSessionId}` : composerDraftKey(state));
  const progress = useSendProgress(scope);
  const hasEditableQueue = useAppStore(state => activeSessionId
    ? !!Object.keys(state.sessions[activeSessionId]?.ephemeral.queuedPrompts ?? {}).length
    : false);
  const submittingRef = useRef(new Set<string>());
  const [submittingScopes, setSubmittingScopes] = useState<Set<string>>(new Set());
  const isUploading = submittingScopes.has(scope) || Boolean(progress && !['queued', 'failed'].includes(progress.phase));
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const [multiline, setMultiline] = useState(false);
  const [dictationLanguage, setDictationLanguage] = useState<DictationLanguage>('en');
  const dictation = useDictation(JSON.stringify([scope, activeConnectionId]), dictationLanguage, (text) => {
    const state = useAppStore.getState();
    if (!overrideSessionId && composerDraftKey(state) !== scope) return;
    if (activeSessionId && state.sessions[activeSessionId]?.lettaConnectionId !== activeConnectionId) return;
    const draft = overrideSessionId ? state.composerDrafts[scope] ?? '' : state.prompt;
    setPrompt(draft && !/\s$/.test(draft) ? `${draft} ${text}` : draft + text);
    promptRef.current?.focus();
  });
  const cancelDictation = dictation.cancel;
  useEffect(() => { if (onCloseVoice) cancelDictation(); }, [Boolean(onCloseVoice), cancelDictation]);

  // Get default agent ID from env
  useEffect(() => {
    let cancelled = false;
    window.electron.getLettaEnv()
      .then((env) => {
        if (cancelled) return;
        const id = env?.LETTA_AGENT_ID?.trim();
        setDefaultAgentId(id && id.length > 0 ? id : null);
      }).catch((error) => console.error("Failed to load Vera environment:", error));
    return () => { cancelled = true; };
  }, []);

  // An active conversation with no connection ID means Vera's organization
  // default. Never fall back to the last account selected in New Conversation.
  const agentIdForModels = activeSessionId
    ? activeAgentId
    : newConversationAgentId.trim() || defaultAgentId || undefined;
  const connectionIdForModels = activeSessionId ? activeConnectionId : undefined;
  const effortScope = JSON.stringify([connectionIdForModels, scope]);
  const [effortChoice, setEffortChoice] = useState<{ scope: string; model: string; value?: ChatReasoningEffort }>();
  const selectedModel = activeSessionId ? activeSessionModel ?? "" : draftSelectedModel;
  const setSelectedModel = useCallback((model: string) => {
    if (activeSessionId) {
      setSessionModel(activeSessionId, model);
    } else {
      setDraftSelectedModel(model);
    }
  }, [activeSessionId, setDraftSelectedModel, setSessionModel]);

  // Models hook
  const { models, allModels, modelsLoading, hasSelectedModelOption, setModelTouched } = useModels({
    agentId: agentIdForModels,
    connectionId: connectionIdForModels,
    contextKey: activeSessionId ?? "new-conversation",
    selectedModel,
    setSelectedModel,
  });
  const supportedEfforts = allModels.find((model) => model.name === selectedModel)?.reasoningEfforts ?? [];
  const effort = effortChoice?.scope === effortScope && effortChoice.model === selectedModel &&
    effortChoice.value !== undefined && supportedEfforts.includes(effortChoice.value)
    ? effortChoice.value : undefined;

  const handleSelectModel = useCallback((model: string) => {
    if (model !== selectedModel) setEffortChoice(undefined);
    setModelTouched(true);
    setSelectedModel(model);
  }, [selectedModel, setModelTouched, setSelectedModel]);

  const handleToggleReasoning = useCallback(() => {
    setShowReasoningInChat(!showReasoningInChat);
  }, [setShowReasoningInChat, showReasoningInChat]);

  // Attachments hook
  const {
    attachments, attachmentsRef, dragActive, isUploading: attachmentsUploading,
    removeAttachment, handleFileInputChange, handleDragEnter, handleDragOver, handleDragLeave,
    handleDrop, handlePaste, hasReadyAttachments, hasBlockingErrors, hasPendingUploads,
    fileInputRef, triggerFilePicker,
  } = useAttachments({ scope: effortScope, disabled, isRunning, onUploadError: setGlobalError });

  // Slash suggestions
  const { slashSuggestions } = useSlashSuggestions(prompt);

  // Auto-resize textarea
  useEffect(() => {
    if (!promptRef.current) return;
    resizePromptArea(promptRef.current);
  }, [prompt]);

  // Sidebar/viewport resizing can wrap an unchanged draft or placeholder. Watch
  // width, not height, and measure next frame to avoid observer feedback loops.
  useEffect(() => {
    const textarea = promptRef.current;
    if (!textarea) return;
    let width = textarea.getBoundingClientRect().width;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry.borderBoxSize[0]?.inlineSize ?? entry.contentRect.width;
      if (Math.abs(nextWidth - width) < 0.5) return;
      width = nextWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => resizePromptArea(textarea));
    });
    observer.observe(textarea);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  const canSend = !attachmentsUploading && !hasPendingUploads && !hasBlockingErrors &&
    (prompt.trim().length > 0 || hasReadyAttachments) && !(disabled && !isRunning);

  const buildCurrentSendOptions = useCallback(() => {
    const state = useAppStore.getState();
    const currentPrompt = composerDraftKey(state) === scope ? state.prompt : state.composerDrafts[scope] ?? '';
    const trimmedPrompt = currentPrompt.trim();
    const currentAttachments = attachmentsRef.current.filter(attachment => attachment.scope === effortScope);
    const pendingUploads = currentAttachments.some((a) => a.status === "pending" || a.status === "uploading");
    const blockingErrors = currentAttachments.some((a) => a.status === "error");
    const readyToSend = currentAttachments.filter(isReadyAttachment);

    if (!trimmedPrompt && readyToSend.length === 0) return null;
    if (blockingErrors) { setGlobalError("Remove or replace invalid attachments before sending."); return null; }
    if (pendingUploads) { setGlobalError("Please wait for attachments to finish preparing."); return null; }

    const attachmentMetadata: ChatAttachment[] = readyToSend.map((a) => a.image ? {
      id: a.id, name: a.file.name, mimeType: a.image.source.media_type, size: a.file.size,
      url: '', kind: 'image', previewUrl: `data:${a.image.source.media_type};base64,${a.image.source.data}`,
    } : {
      id: a.uploaded!.fileId, name: a.uploaded!.fileName || a.file.name,
      mimeType: a.uploaded!.mimeType || a.file.type || "application/octet-stream",
      size: a.uploaded!.size || a.file.size, url: a.uploaded!.url, kind: 'file',
    });

    const textToSend = buildTextWithLinks(currentPrompt, attachmentMetadata);
    const messageContent: MessageContentItem[] = [];
    if (textToSend.trim()) messageContent.push({ type: "text", text: textToSend });
    for (const attachment of readyToSend) if (attachment.image) messageContent.push(attachment.image);

    return { text: textToSend, queuedText: currentPrompt, content: messageContent, attachments: attachmentMetadata, currentAttachments };
  }, [attachmentsRef, effortScope, scope, setGlobalError]);

  const clearPreparedAttachments = useCallback((currentAttachments: typeof attachmentsRef.current) => {
    // Remove only accepted attachments. New picks made during IPC preparation
    // are separate intent and must survive a late receipt.
    const accepted = new Set(currentAttachments.map(attachment => attachment.id));
    attachmentsRef.current = attachmentsRef.current.filter(attachment => !accepted.has(attachment.id));
    for (const attachment of currentAttachments) removeAttachment(attachment.id);
  }, [attachmentsRef, removeAttachment]);

  // Submit handler
  const handleSubmit = useCallback(async () => {
    if (disabled && !isRunning) return;
    if (isRunning) { handleStop(); return; }
    if (submittingRef.current.has(scope) || sendProgress.locked(scope)) return;
    if (attachmentsUploading) return;

    const prepared = buildCurrentSendOptions();
    if (!prepared) return;

    setGlobalError(null);
    submittingRef.current.add(scope);
    setSubmittingScopes(previous => new Set([...previous, scope]));
    const revision = useAppStore.getState().composerDraftRevisions[scope] ?? 0;
    try {
      if (!overrideSessionId) onSendMessage?.();
      const handledAsCommand = prepared.attachments.length === 0 ? await handleSlashCommand(prepared.text) : false;
      if (!handledAsCommand) await handleSend({ text: prepared.text, content: prepared.content, attachments: prepared.attachments, reasoningEffort: effort });

      clearPreparedAttachments(prepared.currentAttachments);
      if (handledAsCommand && (useAppStore.getState().composerDraftRevisions[scope] ?? 0) === revision)
        useAppStore.getState().setComposerDraft(scope, '');
    } catch (error) {
      const state = useAppStore.getState();
      if (composerDraftKey(state) === scope && !state.globalError)
        setGlobalError('Could not prepare or send the message. Your draft was kept.');
      void error;
    } finally {
      submittingRef.current.delete(scope);
      setSubmittingScopes(previous => { const next = new Set(previous); next.delete(scope); return next; });
    }
  }, [attachmentsUploading, buildCurrentSendOptions, clearPreparedAttachments, disabled, effort, handleSend, handleSlashCommand, handleStop, isRunning, onSendMessage, overrideSessionId, setGlobalError, scope]);

  const handleQueueClick = useCallback(async () => {
    if (!activeSessionId || sendProgress.locked(scope)) return;
    const prepared = buildCurrentSendOptions();
    if (!prepared) return;
    try {
      await handleQueueAfterResponse({ text: prepared.text, queuedText: prepared.queuedText, content: prepared.content, attachments: prepared.attachments, reasoningEffort: effort });
      clearPreparedAttachments(prepared.currentAttachments);
    } catch { /* The scoped send helper reports failure and preserves input. */ }
  }, [activeSessionId, buildCurrentSendOptions, clearPreparedAttachments, effort, handleQueueAfterResponse, scope]);

  const handleStopAndResendClick = useCallback(async () => {
    const prepared = buildCurrentSendOptions();
    if (!prepared) return;
    try {
      await handleStopAndResend({ text: prepared.text, content: prepared.content, attachments: prepared.attachments, reasoningEffort: effort });
      clearPreparedAttachments(prepared.currentAttachments);
    } catch { /* The scoped send helper reports failure and preserves input. */ }
  }, [buildCurrentSendOptions, clearPreparedAttachments, effort, handleStopAndResend]);

  // Apply slash suggestion
  const applySlashSuggestion = useCallback((suggestion: { command: string; insertText?: string }) => {
    setPrompt(suggestion.insertText ?? suggestion.command);
    setSelectedSlashIndex(0);
    window.requestAnimationFrame(() => {
      promptRef.current?.focus();
      const length = (suggestion.insertText ?? suggestion.command).length;
      promptRef.current?.setSelectionRange(length, length);
    });
  }, [setPrompt]);

  // Keyboard handler
  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || (disabled && !isRunning)) return;
    if (slashSuggestions.length > 0) {
      if (event.key === "ArrowDown") { event.preventDefault(); setSelectedSlashIndex((c) => (c + 1) % slashSuggestions.length); return; }
      if (event.key === "ArrowUp") { event.preventDefault(); setSelectedSlashIndex((c) => (c - 1 + slashSuggestions.length) % slashSuggestions.length); return; }
      if (event.key === "Tab") { event.preventDefault(); applySlashSuggestion(slashSuggestions[selectedSlashIndex] ?? slashSuggestions[0]); return; }
    }
    if (event.key === 'ArrowUp' && !event.currentTarget.value && queueRef.current?.editLast()) {
      event.preventDefault();
      return;
    }
    if (event.key !== "Enter") return;
    if (event.shiftKey || event.altKey) return;
    const sendShortcut = event.metaKey || event.ctrlKey;
    if (multiline && !sendShortcut) return;
    if (!sendShortcut && slashSuggestions.length > 0) { event.preventDefault(); applySlashSuggestion(slashSuggestions[selectedSlashIndex] ?? slashSuggestions[0]); return; }
    event.preventDefault();
    if (isRunning) { if (canSend && !isUploading) void handleQueueClick(); return; }
    void handleSubmit();
  }, [applySlashSuggestion, canSend, disabled, handleQueueClick, handleSubmit, isRunning, isUploading, multiline, selectedSlashIndex, slashSuggestions]);

  return (
    <section
      className={`${fullWidth ? "w-full min-w-0 bg-transparent p-0" : "sticky bottom-0 left-0 right-0 z-40 bg-[var(--color-bg-000)]/92 px-5 pb-5 pt-2 backdrop-blur-md lg:px-8"}`}
      onDragEnter={handleDragEnter} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
    >
      {onCloseVoice && <VoiceMode onSend={handleVoiceSend} onClose={onCloseVoice} />}
      {(progress || submittingScopes.has(scope)) && (
        <p role="status" aria-live="polite" className="mx-auto mb-2 flex max-w-[920px] items-center gap-2 px-2 text-xs text-[var(--color-text-secondary)]">
          {progress?.phase !== 'failed' && <span aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none" />}
          {progress ? sendProgressLabel(progress) : 'Preparing your message…'}
        </p>
      )}
      {activeSessionId && <div className={fullWidth ? 'w-full min-w-0' : 'mx-auto w-full max-w-[920px]'}>
        <QueuedMessageList key={scope} ref={queueRef} sessionId={activeSessionId} />
      </div>}
      <div className={`${fullWidth ? "w-full min-w-0" : "mx-auto w-full max-w-[920px]"} rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/88 px-3 py-2 shadow-[var(--shadow-soft)] backdrop-blur-sm transition ${dragActive ? "border-[var(--color-accent)] bg-[var(--color-accent-light)]/60 ring-2 ring-[var(--color-accent)]/15" : ""}`}>
        <AttachmentPreview attachments={attachments} onRemove={removeAttachment} />
        <SlashCommandSuggestions suggestions={slashSuggestions} selectedIndex={selectedSlashIndex} onSelect={applySlashSuggestion} />
        {dictation.error && <p role='alert' className='px-1 text-xs text-red-500'>{dictation.error}</p>}
        <PromptTextArea prompt={prompt} disabled={disabled} isRunning={isRunning} isUploading={isUploading} canSend={canSend}
          multiline={multiline}
          placeholder={disabled ? "Approval needed" : hasEditableQueue ? 'Message… or press ↑ to edit the last queued message' : "Message…"} promptRef={promptRef}
          onPromptChange={setPrompt} onKeyDown={handleKeyDown} onPaste={handlePaste}
          onAttach={triggerFilePicker} onSend={handleSubmit} onStop={handleStop}
          onQueueAfterResponse={handleQueueClick} onStopAndResend={handleStopAndResendClick}
          canAppendWhileRunning={canSend && Boolean(activeSessionId) && !isUploading}
          onMicToggle={dictation.toggle} onMicCancel={dictation.cancel}
          dictationPhase={dictation.phase} isMicSupported={dictation.supported && !onCloseVoice} />
        <div className='promptControls relative mt-1 flex min-w-0 items-center gap-1.5 border-t border-[var(--color-border)] pt-1' role='group' aria-label='Composer controls'>
          <ModelSelector key={effortScope} models={models} selectedModel={selectedModel}
            hasSelectedModelOption={hasSelectedModelOption} modelsLoading={modelsLoading} onSelectModel={handleSelectModel} />
          <ComputerPicker key={JSON.stringify([scope, activeConnectionId])} connectionId={activeConnectionId}
            deviceId={computerDeviceId} disabled={disabled || isRunning || isUploading} select={selectComputer} />
          <label className="relative ml-auto inline-flex min-w-0 max-w-[46%] items-center gap-1.5 rounded-lg px-1 text-xs text-muted hover:bg-[var(--color-surface-hover)]">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path d="M12 3 5 6v5c0 4.7 2.8 8.1 7 10 4.2-1.9 7-5.3 7-10V6l-7-3Z" />
              <path d="m9.5 12 1.6 1.6 3.6-3.8" />
            </svg>
            <select
              value={permissionMode}
              onChange={(event) => setPermissionMode(event.target.value as PermissionMode)}
              disabled={isRunning}
              className="h-8 min-w-0 truncate appearance-none bg-transparent pr-4 text-xs font-medium text-ink-600 transition hover:text-ink-900 disabled:cursor-not-allowed disabled:opacity-60"
              aria-label="Tool approval mode"
              title="Choose how Vera handles tool approvals"
            >
              <option value="standard">Default approvals</option>
              <option value="acceptEdits">Auto-allow edits</option>
              <option value="unrestricted">Full access</option>
              <option value="strict">Strict approvals</option>
            </select>
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-1 top-2.5 h-3 w-3 text-muted" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m7 10 5 5 5-5" />
            </svg>
          </label>
          <ComposerSettings showReasoning={showReasoningInChat} onToggleReasoning={handleToggleReasoning}
            supportedEfforts={modelsLoading ? [] : supportedEfforts} effort={effort}
            onSelectEffort={(value) => setEffortChoice({ scope: effortScope, model: selectedModel, value })}
            language={dictation.supported ? dictationLanguage : undefined} languageDisabled={dictation.phase !== 'idle'}
            onSelectLanguage={setDictationLanguage} multiline={multiline} onToggleMultiline={() => setMultiline(value => !value)} />
        </div>
      </div>
      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileInputChange} />
    </section>
  );
});

export { usePromptActions } from "./hooks/usePromptActions";
export type { SendMessageOptions } from "./hooks/usePromptActions";
