import { memo, useEffect, useMemo, useState } from "react";

import { ChatTimeline } from "./ChatTimeline";
import { WorkerActivityPanel } from './WorkerActivityPanel';
import { visibleWorkerActivities } from '../worker-activity';
import { ConversationHeader } from "./ConversationHeader";
import { PlanModePanel } from "./PlanModePanel";
import { PromptInput } from "./PromptInput";
import { useAppStore } from "../../../store/useAppStore";
import {hasUnsettledStop,requestConversationStop,stopRecoveryLabel} from '../../../utils/request-stop';
import { DecisionPanel } from "../../system/components/DecisionPanel";

import type { IndexedMessage } from "../../../hooks/useMessageWindow";
import type { AgentDisplayStatus, PermissionRequest, ReasoningStep, ToolExecution } from "../../../store/useAppStore";
import type { CanUseToolResponse, ClientEvent } from "../../../types";

interface ChatWorkspaceProps {
  title?: string;
  agentName?: string;
  agentId?: string;
  activeSessionId: string | null;
  visibleMessages: IndexedMessage[];
  hasNewMessages: boolean;
  shouldAutoScroll: boolean;
  agentStatus: AgentDisplayStatus;
  partialMessage: string;
  showPartialMessage: boolean;
  partialReasoning: string;
  isHistoryLoading: boolean;
  hasMoreHistory: boolean;
  reasoningSteps: ReasoningStep[];
  toolExecutions: ToolExecution[];
  cliResults: any[];
  permissionRequests?: PermissionRequest[];
  onPermissionResult?: (toolUseId: string, result: CanUseToolResponse) => void;
  onScroll: () => void;
  onScrollToBottom: () => void;
  onSendMessage: () => void;
  onLoadMoreHistory: () => void;
  sendEvent: (event: ClientEvent) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  activityOpen: boolean;
  projectOpen?: boolean;
  onToggleActivity: () => void;
  onToggleProject?: () => void;
  onOpenMemory?: () => void;
  onViewRuns?: () => void;
}

export const ChatWorkspace = memo(function ChatWorkspace({
  title,
  agentName,
  agentId,
  activeSessionId,
  visibleMessages,
  hasNewMessages,
  shouldAutoScroll,
  agentStatus,
  partialMessage,
  showPartialMessage,
  partialReasoning,
  isHistoryLoading,
  hasMoreHistory,
  reasoningSteps,
  toolExecutions,
  cliResults,
  permissionRequests: permissionRequestsProp,
  onPermissionResult,
  onScroll,
  onScrollToBottom,
  onSendMessage,
  onLoadMoreHistory,
  sendEvent,
  scrollContainerRef,
  messagesEndRef,
  activityOpen,
  projectOpen,
  onToggleActivity,
  onToggleProject,
  onOpenMemory,
  onViewRuns,
}: ChatWorkspaceProps) {
  const resolvedTitle = title || (activeSessionId ? "Untitled conversation" : "New chat");
  const resolvedAgentName = agentName || "Vera";
  const activeSession = useAppStore((state) => (activeSessionId ? state.sessions[activeSessionId] : undefined));
  const showReasoningInChat = useAppStore((state) => state.showReasoningInChat);
  const errorMessage = activeSession?.ephemeral?.errorMessage;
  const recoveryStopLabel=stopRecoveryLabel(activeSession);
  const stopWarning=activeSession?.ephemeral?.stopWarning;
  const queuedMessages=activeSession?.ephemeral?.queuedMessageRequests?.length??0;
  const recoveryMessage = activeSession?.ephemeral?.recoveryMessage;
  const setGlobalError = useAppStore((state) => state.setGlobalError);
  const [isCancellingRecoveredRun, setIsCancellingRecoveredRun] = useState(false);
  const [isResolvingApprovals, setIsResolvingApprovals] = useState(false);
  const [showRecoveryNotice, setShowRecoveryNotice] = useState(false);

  useEffect(() => {
    if (!recoveryMessage) {
      setShowRecoveryNotice(false);
      return;
    }

    setShowRecoveryNotice(true);
    const timeout = window.setTimeout(() => setShowRecoveryNotice(false), 6000);
    return () => window.clearTimeout(timeout);
  }, [recoveryMessage]);

  const permissionRequests = permissionRequestsProp ?? activeSession?.permissionRequests ?? [];
  const livePermissionRequests = useMemo(
    () => permissionRequests.filter((request) => request.source !== "recovered"),
    [permissionRequests]
  );
  const recoveredRequests = useMemo(
    () => permissionRequests.filter((request) => request.source === "recovered"),
    [permissionRequests]
  );
  const recoveredRunId = recoveredRequests[0]?.runId;

  const statusCopy = {
    idle: "Ready for your next prompt",
    thinking: `${resolvedAgentName} is thinking`,
    running_tool: `${resolvedAgentName} is running a tool`,
    waiting_approval: `${resolvedAgentName} is waiting for approval`,
    generating: `${resolvedAgentName} is writing a response`,
    completed: "Last response completed",
    error: "Something went wrong in the last run",
  }[agentStatus];

  return (
    <section className="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--color-bg-000)]">
      <ConversationHeader
        title={resolvedTitle}
        agentName={resolvedAgentName}
        agentId={agentId}
        sessionId={activeSessionId ?? undefined}
        status={agentStatus}
        verifyingCompletion={activeSession?.ephemeral?.verifyingCompletion}
        stopState={activeSession?.ephemeral?.stopState}
        activityOpen={activityOpen}
        projectOpen={projectOpen}
        onToggleActivity={onToggleActivity}
        onToggleProject={onToggleProject}
        onViewRuns={onViewRuns}
        onOpenMemory={onOpenMemory}
      />

      <PlanModePanel sessionId={activeSessionId} />

      <div
        ref={scrollContainerRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto bg-[var(--color-bg-000)]"
      >
        <div className="mx-auto w-full max-w-[920px] px-5 py-8 lg:px-8">
          {permissionRequests.length > 0 ? <div className="mb-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)]/65 px-3.5 py-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">Action required</div>
                <div className="mt-0.5 text-xs font-medium text-ink-700">{statusCopy}</div>
              </div>
              <div className="flex items-center gap-2">
                {permissionRequests.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!activeSessionId || !activeSession?.agentId || isResolvingApprovals) return;
                      setIsResolvingApprovals(true);
                      void window.electron.recoverPendingApprovals(activeSessionId, activeSession.agentId)
                        .then((resolved) => {
                          if (!resolved || resolved.length === 0) {
                            setGlobalError("No pending approvals were resolved automatically. Open the Activity panel to review approvals manually.");
                          }
                        })
                        .catch((error) => {
                          console.error("Failed to resolve approvals", error);
                          setGlobalError(`Failed to resolve approvals: ${String(error)}`);
                        })
                        .finally(() => {
                          setIsResolvingApprovals(false);
                        });
                    }}
                    className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] font-medium text-ink-700 transition hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-70"
                    disabled={isResolvingApprovals}
                  >
                    {isResolvingApprovals ? "Resolving approvals…" : "Resolve approvals"}
                  </button>
                ) : null}
                {recoveredRunId ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!recoveredRunId || isCancellingRecoveredRun) return;
                      setIsCancellingRecoveredRun(true);
                      void window.electron.cancelStuckRun(recoveredRunId)
                        .then(() => {
                          setGlobalError("Recovered stuck run cancelled. You can now retry the conversation.");
                        })
                        .catch((error) => {
                          console.error("Failed to cancel recovered stuck run", error);
                          setGlobalError(`Failed to cancel stuck run: ${String(error)}`);
                        })
                        .finally(() => {
                          setIsCancellingRecoveredRun(false);
                        });
                    }}
                    className="rounded-full border border-warning/40 bg-[var(--color-warning-light)] px-3 py-1.5 text-[11px] font-medium text-warning transition hover:border-warning/70 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-70"
                    disabled={isCancellingRecoveredRun}
                  >
                    {isCancellingRecoveredRun ? "Cancelling stuck run…" : "Cancel stuck run"}
                  </button>
                ) : null}
                <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  agentStatus === "error"
                    ? "bg-[var(--color-status-error)]/10 text-[var(--color-status-error)]"
                    : agentStatus === "completed"
                      ? "bg-[var(--color-status-completed)]/10 text-[var(--color-status-completed)]"
                      : "bg-[var(--color-accent)]/10 text-[var(--color-accent)]"
                }`}>
                  {agentStatus.replace("_", " ")}
                </span>
              </div>
            </div>
          </div> : null}
          {stopWarning && stopWarning!==errorMessage ? <div role="status" className="mb-3 rounded-2xl border border-amber-300/70 bg-amber-50/80 px-4 py-3 text-sm text-amber-900"><div className="flex items-center justify-between gap-3"><strong>Previous request: stop not verified</strong><button type="button" aria-label="Dismiss previous stop warning" onClick={()=>{if(!activeSessionId)return;useAppStore.setState(state=>{const current=state.sessions[activeSessionId];return current?{sessions:{...state.sessions,[activeSessionId]:{...current,ephemeral:{...current.ephemeral,stopWarning:undefined}}}}:state;});}}>Dismiss</button></div><p className="mt-1 text-xs leading-5">{stopWarning}</p></div> : null}
          {queuedMessages>0?<p role="status" className="mb-3 text-sm text-[var(--color-text-secondary)]">{queuedMessages} new {queuedMessages===1?'message':'messages'} accepted and queued. Waiting for the previous conversation owner to release.</p>:null}
          {errorMessage ? (
            <div role="alert" className="mb-4 rounded-2xl border border-[var(--color-status-error)]/30 bg-[var(--color-status-error)]/5 px-4 py-3 text-sm text-[var(--color-status-error)]">
              <div className="flex items-start gap-2">
                <svg viewBox="0 0 24 24" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 8v4M12 16h.01" />
                </svg>
                <div>
                  <div className="font-medium">Couldn’t complete this request</div>
                  <div className="mt-0.5 text-xs leading-5 opacity-90">{errorMessage}</div>
                  {activeSessionId&&recoveryStopLabel?<button type="button" className="mt-2 rounded border px-2 py-1 text-xs" disabled={activeSession?.ephemeral.stopState==='stopping'} onClick={()=>requestConversationStop(activeSessionId,sendEvent)}>{recoveryStopLabel}</button>:null}
                </div>
              </div>
            </div>
          ) : null}

          {recoveredRequests.length > 0 ? (
            <div className="mb-4 rounded-2xl border border-warning/30 bg-[var(--color-warning-light)] px-4 py-3 text-sm text-ink-800">
              <div className="font-medium">Recovered pending approval detected</div>
              <div className="mt-1 text-xs text-ink-700">
                This conversation has a Letta run that appears to still be waiting for approval after reconnect. You can inspect it in the activity panel or cancel the stuck run.
              </div>
            </div>
          ) : null}

          {activeSessionId && (hasMoreHistory || (isHistoryLoading && visibleMessages.length > 0)) ? (
            <div className="mb-5 flex justify-center">
              <button
                onClick={onLoadMoreHistory}
                disabled={isHistoryLoading}
                className="pointer-events-auto rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2 text-xs font-medium text-ink-700 shadow-[var(--shadow-soft)] transition hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isHistoryLoading ? "Loading earlier messages…" : "Load more messages"}
              </button>
            </div>
          ) : null}

          {isHistoryLoading && visibleMessages.length === 0 ? (
            <div className="flex min-h-[220px] items-center justify-center">
              <div className="flex flex-col items-center gap-3 text-center">
                <svg className="h-6 w-6 animate-spin text-[var(--color-accent)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle className="opacity-20" cx="12" cy="12" r="10" />
                  <path d="M4 12a8 8 0 018-8" />
                </svg>
                <p className="text-sm font-medium text-ink-700">Loading conversation…</p>
                <p className="text-xs text-muted max-w-sm">
                  Fetching previous messages so you can pick up right where you left off.
                </p>
              </div>
            </div>
          ) : (
            <>
              <ChatTimeline
                messages={visibleMessages}
                activeSessionId={activeSessionId}
                agentName={resolvedAgentName}
                agentStatus={agentStatus}
                partialMessage={partialMessage}
                showPartialMessage={showPartialMessage}
                partialReasoning={partialReasoning}
                reasoningSteps={reasoningSteps}
                toolExecutions={toolExecutions}
                cliResults={cliResults}
                showReasoning={showReasoningInChat}
                turnStartedAt={activeSession?.ephemeral.turnStartedAt}
                turnUpdatedAt={activeSession?.ephemeral.lastUpdated}
                turnActivityAt={activeSession?.ephemeral.activityAt}
                verifyingCompletion={activeSession?.ephemeral.verifyingCompletion}
                stopState={activeSession?.ephemeral.stopState}
              />
              <WorkerActivityPanel workers={activeSession ? visibleWorkerActivities(activeSession.workerActivities ?? [], activeSession) : []} />
          {recoveryMessage && showRecoveryNotice && agentStatus !== "error" ? (
                <div className="mt-3 flex items-start gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
                  <svg className="mt-0.5 h-4 w-4 shrink-0 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 12a8 8 0 1 1-2.34-5.66" />
                    <path d="M20 4v6h-6" />
                  </svg>
                  <div className="min-w-0">
                    <div className="font-medium">Tool attempt failed — agent is continuing</div>
                    <div className="mt-0.5 text-xs leading-5 text-amber-800">The agent is still working and may retry automatically or use another approach.</div>
                    <details className="mt-1 text-xs text-amber-800/80">
                      <summary className="cursor-pointer select-none">Failure details</summary>
                      <div className="mt-1 whitespace-pre-wrap break-words">{recoveryMessage}</div>
                    </details>
                  </div>
                </div>
              ) : null}
            </>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {livePermissionRequests.length > 0 && onPermissionResult ? (
        <div className="border-t border-[var(--color-border)] bg-[var(--color-bg-000)] px-4 py-2">
          <div className="mx-auto w-full max-w-[920px] space-y-2">
            {livePermissionRequests.map((request) => (
              <DecisionPanel
                key={request.toolUseId}
                request={request}
                onSubmit={(result) => onPermissionResult(request.toolUseId, result)}
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className="bg-[var(--color-bg-000)] px-2">
        <PromptInput
          sendEvent={sendEvent}
          onSendMessage={onSendMessage}
          disabled={agentStatus === "waiting_approval" && !hasUnsettledStop(activeSession) && !errorMessage}
          onOpenMemory={onOpenMemory}
        />
      </div>

      {!shouldAutoScroll && (
        <button
          onClick={onScrollToBottom}
          style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 116px)" }}
          className={`pointer-events-auto absolute right-5 z-40 flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium shadow-md transition lg:right-10 ${
            hasNewMessages
              ? "border border-[var(--color-accent)] bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)]"
              : "border border-[var(--color-border)] bg-[var(--color-surface)] text-ink-700 hover:bg-[var(--color-surface-hover)]"
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            className={`h-4 w-4 ${hasNewMessages ? "text-white" : "text-[var(--color-accent)]"}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M12 5v14M5 12l7 7 7-7" />
          </svg>
          <span>{hasNewMessages ? "New messages" : "Scroll to bottom"}</span>
        </button>
      )}
    </section>
  );
});
