import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useEffect, useRef, useState } from "react";

import { STATUS_LABELS } from '../../chat/progress';
import {sessionErrorDetails,sessionErrorLabel} from '../../../../electron/libs/runner/session-error-display';

import type { SessionView, AgentDisplayStatus } from "../../../store/useAppStore";

type ConversationListSession = Pick<SessionView, "id" | "title" | "updatedAt" | "lastPrompt"> & {
  ephemeralStatus?: AgentDisplayStatus;
  errorDetails?: string;
};

// ── Status indicator shown next to conversation title ───────────────────────
function StatusIndicator({ status }: { status: AgentDisplayStatus | undefined }) {
  if (!status || status === "idle") return null;

  if (status === "completed") {
    return (
      <span
        className="inline-flex shrink-0 h-3.5 w-3.5 text-green-500"
        title="Completed"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-full w-full">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      </span>
    );
  }

  if (status === "thinking" || status === "generating") {
    return (
      <span className="inline-flex items-center gap-[3px] shrink-0" title="Thinking…">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="block h-[5px] w-[5px] rounded-full bg-blue-400"
            style={{ animation: `sidebar-bounce 1.2s ease-in-out ${i * 0.2}s infinite` }}
          />
        ))}
      </span>
    );
  }

  if (status === "running_tool") {
    return (
      <span
        className="inline-flex shrink-0 h-3.5 w-3.5 text-violet-500"
        title="Running tool…"
        style={{ animation: "sidebar-spin 1s linear infinite" }}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-full w-full">
          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
        </svg>
      </span>
    );
  }

  if (status === "waiting_approval") {
    return (
      <span
        className="inline-flex shrink-0 h-3.5 w-3.5 text-amber-500"
        title="Waiting for approval"
        style={{ animation: "sidebar-pulse 1.5s ease-in-out infinite" }}
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-full w-full">
          <path d="M12 2a10 10 0 1 0 0 20A10 10 0 0 0 12 2zm0 5v6m0 2v2" stroke="white" strokeWidth="2.5" strokeLinecap="round" fill="none"/>
          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" fill="none"/>
          <line x1="12" y1="8" x2="12" y2="12" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          <circle cx="12" cy="16" r="1" fill="currentColor"/>
        </svg>
      </span>
    );
  }

  if (status === "error") {
    return (
      <span className="inline-flex shrink-0 h-2 w-2 rounded-full bg-red-500" title="Error" />
    );
  }

  return null;
}

// Keyframe styles injected once
const STYLE_ID = "sidebar-status-keyframes";
if (typeof document !== "undefined" && !document.getElementById(STYLE_ID)) {
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    @keyframes sidebar-bounce {
      0%, 80%, 100% { transform: scaleY(0.5); opacity: 0.4; }
      40% { transform: scaleY(1); opacity: 1; }
    }
    @keyframes sidebar-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    @keyframes sidebar-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.4; }
    }
  `;
  document.head.appendChild(style);
}

interface ConversationListProps {
  sessions: ConversationListSession[];
  activeSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onResumeSession?: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  emptyMessage?: string;
  getSessionTitle?: (session: ConversationListSession) => string;
  getSessionSubtitle?: (session: ConversationListSession) => string | undefined;
  maxVisible?: number;
  canManageSession?: (session: ConversationListSession) => boolean;
  isPinned?: (id: string) => boolean;
  onTogglePin?: (id: string) => void;
}

function formatRelativeTime(ts: number | null | undefined): string {
  if (!ts) return "";
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w}w`;
  const mo = Math.floor(d / 30);
  return `${mo}mo`;
}

export function ConversationList({
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onResumeSession,
  onRenameSession,
  emptyMessage = "No conversations yet.",
  getSessionTitle,
  getSessionSubtitle,
  maxVisible = 4,
  canManageSession,
  isPinned,
  onTogglePin,
}: ConversationListProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [showAll, setShowAll] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const actionClass = 'conversationRowAction flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] text-ink-500 shadow-sm hover:bg-[var(--color-surface-hover)] hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-[var(--color-accent)]';

  useEffect(() => {
    if (!editingId) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(raf);
  }, [editingId]);

  const finishEditing = () => {
    setEditingId(null);
    setDraftTitle("");
  };

  const commitRename = (session: ConversationListSession) => {
    if (!editingId || editingId !== session.id) return;
    const nextTitle = draftTitle.trim();
    if (nextTitle.length === 0 || nextTitle === session.title) {
      finishEditing();
      return;
    }
    onRenameSession(session.id, nextTitle);
    finishEditing();
  };

  const confirmDeleteSession = (session: ConversationListSession) => {
    const title = getSessionTitle?.(session) || session.title || "Untitled session";
    const confirmed = window.confirm(
      `Delete conversation "${title}"?\n\nThis will remove the conversation from Cowork.`
    );

    if (confirmed) {
      onDeleteSession(session.id);
    }
  };

  if (sessions.length === 0) {
    return (
      <div className="mx-3 rounded-2xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface)]/60 px-4 py-5 text-center text-xs leading-5 text-muted">{emptyMessage}</div>
    );
  }

  const visible = showAll ? sessions : sessions.slice(0, maxVisible);
  const hasMore = sessions.length > maxVisible;

  return (
    <div className="flex flex-col gap-0.5 px-2 pb-2">
      {visible.map((session) => {
        const isActive = activeSessionId === session.id;
        const isEditing = editingId === session.id;
        const displayTitle = getSessionTitle?.(session) || session.title || "Untitled session";
        const subtitle = getSessionSubtitle?.(session);
        const ephStatus = session.ephemeralStatus;
        const relTime = formatRelativeTime(session.updatedAt);
        const canManage = canManageSession?.(session) !== false;
        const pinned = isPinned?.(session.id) ?? false;
        const showActions = !isEditing && (canManage || onTogglePin);
        const pinLabel = pinned ? 'Unpin conversation' : 'Pin conversation';

        return (
          <div
            key={session.id}
            className={`group relative flex cursor-pointer items-center gap-2 rounded-2xl px-3 py-2 transition ${
              isActive
                ? "bg-[var(--color-surface)] text-ink-900 shadow-sm ring-1 ring-[var(--color-accent)]/20"
                : "text-ink-600 hover:bg-[var(--color-surface-hover)] hover:text-ink-800 hover:shadow-sm"
            }`}
            role="button"
            tabIndex={0}
            onClick={() => onSelectSession(session.id)}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelectSession(session.id);
              }
            }}
          >
            <div className="min-w-0 flex-1">
              {isEditing ? (
                <input
                  ref={inputRef}
                  aria-label="Conversation title"
                  className="w-full rounded border border-[var(--color-accent)] bg-[var(--color-surface)] px-1.5 py-0.5 text-sm text-ink-900 outline-none"
                  value={draftTitle}
                  maxLength={160}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => setDraftTitle(event.target.value)}
                  onBlur={() => commitRename(session)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") { event.preventDefault(); commitRename(session); }
                    if (event.key === "Escape") { event.preventDefault(); finishEditing(); }
                  }}
                />
              ) : (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {pinned && <svg viewBox='0 0 24 24' className='h-3.5 w-3.5 shrink-0 text-muted' fill='none' stroke='currentColor' strokeWidth='1.8' role='img' aria-label='Pinned'>
                      <path d='m14 4 6 6-3 1-3 4v2l-2 2-7-7 2-2h2l4-3 1-3ZM5 19l4-4' />
                    </svg>}
                    <span className={`block truncate text-[13.5px] ${isActive ? "font-semibold text-ink-900" : "font-medium text-ink-700"}`}>
                      {displayTitle}
                    </span>
                    <StatusIndicator status={ephStatus} />
                  </div>
                  {/* Status label row — only show for non-idle states */}
                  {ephStatus && ephStatus !== "idle" && (
                    <span title={ephStatus==='error'?sessionErrorDetails(session.errorDetails):undefined} className={`mt-1 block truncate text-[10.5px] font-medium ${
                      ephStatus === "error"            ? "text-red-500" :
                      ephStatus === "waiting_approval" ? "text-amber-500" :
                      ephStatus === "completed"        ? "text-green-600" :
                      "text-blue-500"
                    }`}>
                      {ephStatus==='error'?sessionErrorLabel(session.errorDetails):ephStatus ? STATUS_LABELS[ephStatus] : null}
                    </span>
                  )}
                  {subtitle && (!ephStatus || ephStatus === "idle") ? (
                    <span className="mt-0.5 block truncate text-[11px] text-muted">{subtitle}</span>
                  ) : null}
                </div>
              )}
            </div>

            {/* Actions replace the timestamp and reserve their width when revealed. */}
            <div className={`grid h-4 shrink-0 grid-rows-[minmax(0,1fr)] items-center justify-items-end ${showActions ? 'max-w-7 group-hover:max-w-none group-focus-within:max-w-none group-has-[[data-state=open]]:max-w-none [@media(hover:none)]:max-w-none' : ''}`}>
              <span className={`col-start-1 row-start-1 text-[11px] text-muted ${showActions ? 'group-hover:invisible group-focus-within:invisible group-has-[[data-state=open]]:invisible [@media(hover:none)]:invisible' : ''}`}>
                {relTime}
              </span>
              {showActions && (
              <div className="pointer-events-none col-start-1 row-start-1 flex gap-1 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-has-[[data-state=open]]:pointer-events-auto group-has-[[data-state=open]]:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100" onClick={event => event.stopPropagation()}>
                {onTogglePin && (
                  <button type="button" className={actionClass} aria-label={pinLabel} title={pinLabel} onClick={() => onTogglePin(session.id)}>
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="m14 4 6 6-3 1-3 4v2l-2 2-7-7 2-2h2l4-3 1-3ZM5 19l4-4" />
                    </svg>
                  </button>
                )}
                {canManage && (
                  <button type="button" className={actionClass} aria-label="Rename conversation" title="Rename conversation"
                    onClick={() => { setDraftTitle(displayTitle); setEditingId(session.id); }}>
                    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="m15 5 4 4M4 20l5-1 11-11a2.8 2.8 0 0 0-4-4L5 15l-1 5Z" />
                    </svg>
                  </button>
                )}
                {canManage && <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      className={actionClass}
                      onClick={(event) => event.stopPropagation()}
                      onPointerDown={(event) => event.stopPropagation()}
                      aria-label="Conversation menu"
                    >
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor">
                        <circle cx="5" cy="12" r="1.7" />
                        <circle cx="12" cy="12" r="1.7" />
                        <circle cx="19" cy="12" r="1.7" />
                      </svg>
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="z-50 min-w-[180px] rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-1 shadow-lg"
                      align="end"
                      sideOffset={6}
                    >
                      {onResumeSession && (
                        <DropdownMenu.Item
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink-700 outline-none hover:bg-[var(--color-sidebar-hover)]"
                          onSelect={() => onResumeSession(session.id)}
                        >
                          Resume in Vera
                        </DropdownMenu.Item>
                      )}
                      <DropdownMenu.Item
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm text-error outline-none hover:bg-error/10"
                        onSelect={(event) => {
                          event.preventDefault();
                          confirmDeleteSession(session);
                        }}
                      >
                        Delete conversation
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>}
              </div>
              )}
            </div>
          </div>
        );
      })}

      {hasMore && !showAll && (
        <button
          onClick={() => setShowAll(true)}
          className="px-4 py-1.5 text-left text-[12.5px] text-muted hover:text-ink-700 transition-colors"
        >
          Show more
        </button>
      )}
      {showAll && hasMore && (
        <button
          onClick={() => setShowAll(false)}
          className="px-4 py-1.5 text-left text-[12.5px] text-muted hover:text-ink-700 transition-colors"
        >
          Show less
        </button>
      )}
    </div>
  );
}
