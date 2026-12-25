import { useState } from 'react';
import type { PermissionRequest, EphemeralState, AgentDisplayStatus, CoworkSettings } from "../../../store/useAppStore";
import type { CanUseToolResponse } from "../../../types";
import { ConversationUsage } from './ConversationUsage';
import { ChatBrowserPanel } from './ChatBrowserPanel';

interface ActivityPanelProps {
  usageScope?: { conversationId: string; agentId: string; connectionId?: string };
  browserScope?: string;
  browserHidden?: boolean;
  expanded?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
  status: AgentDisplayStatus;
  ephemeral?: EphemeralState;
  permissionRequests: PermissionRequest[];
  coworkSettings: CoworkSettings;
  onPermissionResult?: (
    toolUseId: string,
    result: CanUseToolResponse,
    scope?: "once" | "tool" | "session"
  ) => void;
}

function PermissionsPanel({
  permissionRequests,
  onPermissionResult,
}: {
  permissionRequests: PermissionRequest[];
  onPermissionResult?: (
    toolUseId: string,
    result: CanUseToolResponse,
    scope?: "once" | "tool" | "session"
  ) => void;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-[12px] font-semibold uppercase tracking-[0.25em] text-muted">Permissions</h3>
      <div className="h-px bg-[var(--color-border)]" />
      {permissionRequests.length === 0 ? (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-3 text-xs text-muted">
          No pending approvals
        </div>
      ) : (
        <div className="space-y-2">
          {permissionRequests.map((request) => (
            <div
              key={request.toolUseId}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-ink-700"
            >
              <div className="flex items-center gap-2">
                <div className="font-medium text-ink-800">{request.toolName}</div>
                {request.source === "recovered" ? (
                  <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                    Recovered
                  </span>
                ) : null}
              </div>
              {request.runId ? (
                <div className="mt-1 text-[11px] text-ink-500">Run: {request.runId}</div>
              ) : null}
              <div className="mt-1 break-words text-ink-500">{String(request.input)}</div>
              {request.source === "recovered" ? (
                <div className="mt-2 text-[11px] text-orange-700">
                  This approval was recovered after a reconnect. If approval cannot be completed, cancel the stuck run from the conversation controls.
                </div>
              ) : null}
              {onPermissionResult ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    onClick={() => onPermissionResult(request.toolUseId, { behavior: "allow" }, "once")}
                    className="rounded-md bg-[var(--color-status-completed)] px-2 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--color-status-completed)]/90"
                    disabled={request.source === "recovered"}
                    title={request.source === "recovered" ? "Recovered approvals are currently informational only" : undefined}
                  >
                    Allow once
                  </button>
                  <button
                    onClick={() => onPermissionResult(request.toolUseId, { behavior: "deny", message: "Denied by user" }, "once")}
                    className="rounded-md border border-[var(--color-status-error)]/40 bg-[var(--color-status-error)]/10 px-2 py-1.5 text-[11px] font-semibold text-[var(--color-status-error)] hover:bg-[var(--color-status-error)]/20"
                    disabled={request.source === "recovered"}
                    title={request.source === "recovered" ? "Recovered approvals are currently informational only" : undefined}
                  >
                    Deny
                  </button>
                  {request.toolName !== "AskUserQuestion" ? (
                    <>
                      <button
                        onClick={() => onPermissionResult(request.toolUseId, { behavior: "allow" }, "tool")}
                        className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-000)] px-2 py-1.5 text-[11px] font-semibold text-ink-700 transition hover:bg-[var(--color-bg-100)]"
                        disabled={request.source === "recovered"}
                        title={`Allow ${request.toolName} without asking again in this session`}
                      >
                        Always allow {request.toolName}
                      </button>
                      <button
                        onClick={() => onPermissionResult(request.toolUseId, { behavior: "allow" }, "session")}
                        className="rounded-md border border-[var(--color-accent)]/30 bg-[var(--color-accent-light)] px-2 py-1.5 text-[11px] font-semibold text-[var(--color-accent)] transition hover:bg-[var(--color-accent-light)]/70"
                        disabled={request.source === "recovered"}
                        title="Allow every tool without asking again in this session"
                      >
                        Allow all this session
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function ActivityPanel({
  usageScope,
  browserScope,
  browserHidden,
  expanded,
  onExpand,
  onClose,
  status: _status,
  ephemeral: _ephemeral,
  permissionRequests,
  coworkSettings: _coworkSettings,
  onPermissionResult,
}: ActivityPanelProps) {
  const [activityOpen, setActivityOpen] = useState(false);
  const browser = Boolean(browserScope && usageScope && window.electron.chatBrowserOpen);
  const showActivity = !browser || activityOpen || permissionRequests.length > 0;
  return (
    <aside className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      {browser && usageScope && <ChatBrowserPanel key={JSON.stringify([browserScope, usageScope])} target={usageScope} hidden={browserHidden}
        expanded={expanded} onExpand={onExpand} onClose={onClose} onActivity={() => setActivityOpen(value => !value)} activityOpen={showActivity} />}
      {showActivity && <div className={`space-y-4 overflow-y-auto px-4 py-3 ${browser ? 'max-h-56 shrink-0 border-t border-[var(--color-border)]' : ''}`}>
          <PermissionsPanel permissionRequests={permissionRequests} onPermissionResult={onPermissionResult} />
          {usageScope && <ConversationUsage key={JSON.stringify(usageScope)} {...usageScope} />}
      </div>}
    </aside>
  );
}
