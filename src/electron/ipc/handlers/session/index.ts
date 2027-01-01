/**
 * Session IPC handlers - Main entry point
 * Handles session lifecycle events: start, stop, continue, delete, list, history
 */

import { handleAbortSession, handleAbortAllSessions } from "./abort-handlers.js";
import { handleGetSessionHistory } from "./history-handler.js";
import { handlePermissionResult, recoverPendingApprovalsForSession, cancelRecoveredRun } from "./permission-handlers.js";
import { handleStartSession, runnerHandles, runnerRequestIds } from "./session-creation.js";
import { findCanonicalStopHandle } from './verified-stop.js';
import { captureDesktopSdkScope } from '../../../libs/runner/sdk/session.js';
import {
    handleStopSession,
    handleDeleteSession,
    handleListSessions,
    handleCancelPending,
    handleRenameSession,
    cleanupAllSessions,
} from "./session-lifecycle.js";
import { handleContinueSession } from "./session-resumption.js";
import { snapshotChatBrowserGrant } from '../../../services/chat-browser.js';
import { debug } from "./utils.js";
import { emitSendProgress } from './send-progress.js';
import { assertChatImageInputs } from '../../../libs/chat-image-input.js';
import { updateWorkAdmission } from '../../../services/desktop-updates/work-admission.js';

import type { ClientEvent } from "../../../types.js";
import type { CanUseToolResponse } from "@letta-ai/letta-agent-sdk";

// Re-export for external use
export { cleanupAllSessions, recoverPendingApprovalsForSession, cancelRecoveredRun };

/**
 * Handle session-related client events
 */
export async function handleSessionEvent(event: ClientEvent, fromWorkspace = false): Promise<void> {
    if (event.type === 'session.start' || event.type === 'session.continue' || event.type === 'session.stopAndContinue') {
        let release: () => void;
        try { release = updateWorkAdmission.begin(); }
        catch (error) { emitSendProgress(event.payload, 'failed'); throw error; }
        try { await dispatchSessionEvent(event, fromWorkspace); }
        finally { release(); }
        return;
    }
    await dispatchSessionEvent(event, fromWorkspace);
}

async function dispatchSessionEvent(event: ClientEvent, fromWorkspace: boolean): Promise<void> {
    // Prompt payloads can include private inline images; never log them.
    debug(`handleClientEvent: ${event.type}`);
    if (event.type === 'session.start' || event.type === 'session.continue' || event.type === 'session.stopAndContinue') {
        try { assertChatImageInputs(event.payload.content); }
        catch (error) { emitSendProgress(event.payload, 'failed'); throw error; }
    }

    if (event.type === "session.list") {
        handleListSessions();
        return;
    }

    if (event.type === "session.history") {
        const { sessionId, limit, before, lettaConnectionId } = event.payload as {
            sessionId: string;
            limit?: number;
            before?: string;
            lettaConnectionId?: string;
        };
        await handleGetSessionHistory(sessionId, limit, before, lettaConnectionId);
        return;
    }

    if (event.type === "session.start") {
        emitSendProgress(event.payload, 'preparing');
        await handleStartSession(event.payload as Parameters<typeof handleStartSession>[0], fromWorkspace);
        return;
    }

    if (event.type === "session.continue") {
        emitSendProgress(event.payload, 'preparing');
        await handleContinueSession(event.payload as Parameters<typeof handleContinueSession>[0],
            fromWorkspace ? snapshotChatBrowserGrant(event.payload.sessionId) : undefined, fromWorkspace);
        return;
    }

    if (event.type === "session.stopAndContinue") {
        emitSendProgress(event.payload, 'preparing');
        const payload = event.payload as Parameters<typeof handleContinueSession>[0];
        const chatBrowserGrant = fromWorkspace ? snapshotChatBrowserGrant(payload.sessionId) : undefined;
        try {
            const expected = event.payload.replaceRequestId;
            const handle = expected === undefined ? undefined : findCanonicalStopHandle(runnerHandles, payload.sessionId);
            if (expected !== undefined && (!fromWorkspace || typeof expected !== 'string' || !handle || runnerRequestIds.get(handle) !== expected))
                throw Error('SDK_STOP_SCOPE_UNAVAILABLE');
            const scope = handle ? captureDesktopSdkScope(payload.lettaConnectionId || undefined) : undefined;
            await handleStopSession(payload.sessionId, handle);
            scope?.assertCurrent();
        }
        catch (error) { emitSendProgress(payload, 'failed'); throw error; }
        await handleContinueSession(payload, chatBrowserGrant, fromWorkspace);
        return;
    }

    if (event.type === "session.stop") {
        const { sessionId } = event.payload as { sessionId: string };
        await handleStopSession(sessionId);
        return;
    }

    if (event.type === "session.delete") {
        const { sessionId } = event.payload as { sessionId: string };
        await handleDeleteSession(sessionId);
        return;
    }

    if (event.type === "session.cancelPending") {
        await handleCancelPending();
        return;
    }

    if (event.type === "session.rename") {
        const { sessionId, title } = event.payload as { sessionId: string; title: string };
        handleRenameSession(sessionId, title);
        return;
    }

    if (event.type === "permission.response") {
        const { sessionId, toolUseId, result, scope } = event.payload as {
            sessionId: string;
            toolUseId: string;
            result: CanUseToolResponse;
            scope?: "once" | "tool" | "session";
        };
        handlePermissionResult(sessionId, toolUseId, result, scope);
        return;
    }

    if (event.type === "session.abort") {
        const { sessionId } = event.payload as { sessionId: string };
        await handleAbortSession(sessionId);
        return;
    }

    if (event.type === "session.abortAll") {
        await handleAbortAllSessions();
        return;
    }
}
