/**
 * Reminders engine — simplified port of letta-code's src/reminders/*.
 *
 * Upstream ships 9 reminder providers (agent-info, secrets-info,
 * session-context, permission-mode, plan-mode, reflection-step-count,
 * reflection-compaction, command-io, toolset-change). We only need:
 *
 *   • plan-mode  — injected every turn while in plan mode, tells the
 *     agent the rules and points at the plan file path.
 *   • permission-mode — one-shot when mode changes, summarises the
 *     new mode.
 *
 * Reminders are returned as text blobs that ws-session.ts prepends
 * to the user's message content for the upcoming agent turn.
 */

import { relative } from "node:path";

import type { PermissionMode, PlanModeManager } from "./mode-manager.js";

const SYSTEM_REMINDER_OPEN = "<system-reminder>";
const SYSTEM_REMINDER_CLOSE = "</system-reminder>";

const PERMISSION_MODE_DESCRIPTIONS: Record<PermissionMode, string> = {
    plan: "Read-only mode. Focus on exploration and planning.",
    unrestricted: "All tools auto-approved. Bias toward action.",
};

const ODOO_OPERATIONS_REMINDER = `${SYSTEM_REMINDER_OPEN}
Odoo/ERP operations routing: use only the authorized configured Odoo MCP connector through VeraMcpListTools and VeraMcpCallTool, using exact discovered tool names and schemas. Legacy mounted bare odoo_* tools and OdooAttachPdf are retired; do not call /odoo/run-tool. An empty Letta MCP list does not prove Vera connectors are unavailable. Discovery is not proof of successful execution or business-write permission. Do not substitute Bash, raw credentials, Task/subagents, or legacy Odoo skills for the configured MCP route. Business writes require explicit authorization; do not perform test creates.
${SYSTEM_REMINDER_CLOSE}`;

export interface ReminderState {
    /** Last permission mode we told the agent about, so we only emit on changes. */
    lastNotifiedPermissionMode: PermissionMode | null;
    /** Odoo routing guard only needs to be injected once per session. */
    odooRoutingReminderSent: boolean;
}

export function createReminderState(): ReminderState {
    return { lastNotifiedPermissionMode: null, odooRoutingReminderSent: false };
}

/**
 * Build the plan-mode reminder if plan mode is active.
 * Ported with minor tweaks from upstream's planModeReminder.ts.
 */
export function buildPlanModeReminder(
    mode: PermissionMode,
    planFilePath: string | null,
    workingDirectory: string,
): string | null {
    if (mode !== "plan") return null;

    const applyPatchRelativePath = planFilePath
        ? relative(workingDirectory, planFilePath).replace(/\\/g, "/")
        : null;

    const quotePath = (value: string) => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
    return `${SYSTEM_REMINDER_OPEN}
Plan mode: READ ONLY. Do not execute the plan, edit code/config, commit/push, run non-readonly tools, or make other changes. Only the assigned plan file may be edited.
${planFilePath
        ? `Plan file: ${quotePath(planFilePath)}.\n${applyPatchRelativePath ? `ApplyPatch relative path: ${quotePath(applyPatchRelativePath)}.` : ""}`
        : "No plan file assigned: call EnterPlanMode before writing."}
Explore read-only; ask a focused question if needed. Keep the final recommended approach, rationale, affected files and validation in the plan. End by asking a necessary question or calling ExitPlanMode for review; do not assume approval to execute.
${SYSTEM_REMINDER_CLOSE}`;
}

/**
 * Build the permission-mode reminder if mode just changed.
 * One-shot — fires only when current mode differs from last-notified.
 */
export function buildPermissionModeReminder(
    currentMode: PermissionMode,
    state: ReminderState,
): string | null {
    const previousMode = state.lastNotifiedPermissionMode;
    state.lastNotifiedPermissionMode = currentMode;

    const shouldEmit =
        previousMode === null
            ? currentMode !== "unrestricted" // First turn: only remind if not default
            : previousMode !== currentMode;

    if (!shouldEmit) return null;

    const description = PERMISSION_MODE_DESCRIPTIONS[currentMode];
    const prefix = previousMode === null ? "Permission mode active" : "Permission mode changed to";
    return `${SYSTEM_REMINDER_OPEN}${prefix}: ${currentMode}. ${description}${SYSTEM_REMINDER_CLOSE}\n\n`;
}

/**
 * Build all reminders for the upcoming turn. Mutates `state` to track
 * one-shot delivery (e.g. permission-mode change reminder only fires once).
 */
export function buildTurnReminders(args: {
    planMode: PlanModeManager;
    state: ReminderState;
    workingDirectory: string;
}): string {
    const parts: string[] = [];

    if (!args.state.odooRoutingReminderSent) {
        parts.push(ODOO_OPERATIONS_REMINDER);
        args.state.odooRoutingReminderSent = true;
    }

    const permReminder = buildPermissionModeReminder(args.planMode.getMode(), args.state);
    if (permReminder) parts.push(permReminder);

    const planReminder = buildPlanModeReminder(
        args.planMode.getMode(),
        args.planMode.getPlanFilePath(),
        args.workingDirectory,
    );
    if (planReminder) parts.push(planReminder);

    return parts.join("\n");
}
