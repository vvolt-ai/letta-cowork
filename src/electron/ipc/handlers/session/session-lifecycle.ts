/**
 * Session lifecycle handlers
 * Handles stop, delete, list, rename, and cancel pending operations
 */

import {
    cancelQueuedConversationTurns,
    enqueueConversationTurn,
    shutdownConversationQueue,
} from "./conversation-turn-queue.js";
import {
    runnerHandles,
    emit,
    cancelAllRunners,
} from "./session-creation.js";
import { debug, createLettaClient } from "./utils.js";
import { abortAllSessions } from "../../../libs/runner/index.js";
import { deleteSession, updateSession, getSession } from "../../../libs/runtime-state.js";
import { getStoredSessions, removeStoredSession, updateStoredSession, type StoredSession } from "../../../services/settings/index.js";
import {findOwnedAbortTarget,abortCapturedSession} from '../../../libs/runner/abort-handler.js';
import {closeIdleDesktopSdkSessions, getOwnedDesktopSdkSessions} from '../../../libs/runner/sdk/session.js';
import {stopConversationVerified,findCanonicalStopHandle} from './verified-stop.js';

/**
 * Handle session.stop event
 * Only works with real Letta conversation IDs.
 */
export async function handleStopSession(sessionId: string, expectedHandle?: import('./types.js').RunnerHandle): Promise<void> {
    debug("session.stop: stopping session", { sessionId, availableHandles: Array.from(runnerHandles.keys()) });
    return stopConversationVerified(sessionId, {
        exact: Boolean(expectedHandle),
        capture: () => {
            const handle = findCanonicalStopHandle(runnerHandles, sessionId);
            if (expectedHandle && handle !== expectedHandle) return undefined;
            if (handle) return {abort: async () => {
                await handle.abort();
                // Cancellation proof came from abort(); done is a cleanup
                // boundary, not a requirement that the model itself succeeded.
                await handle.done.catch(() => undefined);
                const current = findCanonicalStopHandle(runnerHandles, sessionId);
                if ((current && current !== handle) || getOwnedDesktopSdkSessions(sessionId).length) return false;
                for (const [key, candidate] of runnerHandles) if (candidate === handle) runnerHandles.delete(key);
                return true;
            }};
            const target = findOwnedAbortTarget(sessionId);
            return target ? {abort: () => abortCapturedSession(sessionId, target)} : undefined;
        },
        publish: (stopState, stopRequestId, errorCode) => {
            if (stopState === 'verified') getSession(sessionId)?.pendingPermissions?.clear();
            emit({type:'session.status',payload:{sessionId,
                status: stopState === 'verified' ? 'idle' : stopState === 'unverified' ? 'error' : 'running',
                error: stopState === 'unverified' ? errorCode ?? 'SDK_STOP_NOT_VERIFIED' : undefined,
                stopState,stopRequestId}});
        },
    });
}

/**
 * Handle session.delete event
 */
export async function handleDeleteSession(sessionId: string): Promise<void> {
    cancelQueuedConversationTurns(sessionId);

    // Hold later prompts until deletion finishes, then invalidate anything
    // that arrived during deletion so the removed session cannot resurrect.
    let releaseDelete!: () => void;
    const deleteSettled = new Promise<void>((resolve) => {
        releaseDelete = resolve;
    });
    const deleteBarrier = enqueueConversationTurn(sessionId, async () => {
        await deleteSettled;
    });

    try {
        const handle = runnerHandles.get(sessionId);
        if (handle) {
            await handle.abort();
            runnerHandles.delete(sessionId);
        }
        await closeIdleDesktopSdkSessions(sessionId);

        const connectionId = getStoredSessions().find(
            (session) => session.id === sessionId
        )?.lettaConnectionId;
        const lettaClient = createLettaClient(connectionId);
        if (lettaClient && sessionId) {
            try {
                await lettaClient.conversations.delete(sessionId);
            } catch (err) {
                console.error("Failed to delete conversation from Letta:", err);
            }
        }

        deleteSession(sessionId);
        removeStoredSession(sessionId);
        emit({ type: "session.deleted", payload: { sessionId } });
    } finally {
        // Cancel prompts queued behind the deletion barrier before releasing it.
        cancelQueuedConversationTurns(sessionId);
        releaseDelete();
    }

    await deleteBarrier;
}

/**
 * Handle session.list event
 */
export function handleListSessions(): void {
    const storedSessions = getStoredSessions();
    const sessions = storedSessions.map((session: StoredSession) => ({
        id: session.id,
        title: session.title,
        agentName: session.agentName,
        agentId: session.agentId,
        lettaConnectionId: session.lettaConnectionId,
        computerDeviceId: session.computerDeviceId,
        model: session.model,
        status: getSession(session.id)?.status || "idle",
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        isEmailSession: session.isEmailSession ?? false,
    }));
    emit({ type: "session.list", payload: { sessions } });
}

/**
 * Handle session.cancelPending event
 */
export async function handleCancelPending(): Promise<void> {
    debug("session.cancelPending: cancelling all pending runners");
    await cancelAllRunners();
    await abortAllSessions();
    emit({ type: "session.pendingCancelled", payload: {} });
}

/**
 * Handle session.rename event
 */
export function handleRenameSession(sessionId: string, title: string): void {
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 160) return;
    const name = title.trim();
    updateStoredSession(sessionId, { title: name, updatedAt: Date.now() });
    // Renaming is metadata, not a turn transition (especially for remote chats).
    updateSession(sessionId, { title: name });
}

/**
 * Cleanup all sessions on app quit
 */
export function cleanupAllSessions(): void {
    // Quitting is not a remote cancellation request.
    shutdownConversationQueue();
    runnerHandles.clear();
}
