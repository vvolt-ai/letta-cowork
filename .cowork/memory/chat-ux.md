# Chat UX first pass — 2026-12-04

## Approved immediate send feedback — 2026-12-14

Bhavesh approved immediate per-composer Sending/Preparing/Queued feedback, exact
native acknowledgment correlation, duplicate prevention, and preservation of newer
drafts/attachments on delayed or failed acceptance. The existing send path clears
input after a fire-and-forget IPC call, before native acceptance. Add an optional
client request ID without changing runtime admission, permissions or SDK ownership.
Only actual native admission consumes a matching draft; timers report uncertainty,
never failed delivery or automatic retries. Clear local progress on account reset.
Validate delayed/failing/late acknowledgments, conversation switching, Stop/queue
and embedded composers with synthetic fixtures. Current branch only; no commit,
push, dependency installation, restart, deployment or live business writes.

Cold-start correction, 2026-12-14: Bhavesh reported the first send after launch
showing Ready for about 20 seconds, despite accepted input and native startup
events. Reproduced `thinking → idle` when automatic `session.history` arrived after
`stream.user_prompt`; a stale history completion could also falsely end the turn.
History hydration must merge messages/cursors without clearing locally observed
live progress, tools, approvals or elapsed baseline. Late session-list metadata
must not demote a locally live turn. Do not infer live activity solely from a
historical backend `running` snapshot. Actual terminal/error/Stop events remain
authoritative. The isolated composer fixture alone cannot validate this lifecycle;
exercise the real workspace header/timeline with delayed startup hydration.

**Owner:** Bhavesh. **Status:** First pass implemented and locally validated; human visual acceptance pending. **Sensitivity:** Internal project context.

Source: Bhavesh requested a message/progress/loader UX plan, provided four screenshots, then authorized starting implementation in the existing checkout. Keep theme/navigation; no worktrees, commits, pushes, restarts or deployments are authorized by this implementation request.

Follow-up authorization, 2026-12-04: Bhavesh explicitly requested committing and pushing the completed changes on the existing branch. Restart/deployment remain separate. Latest presentation trial uses `#EAE6E1`; recognized generated leading runtime reminders hide reversibly even in user/channel-origin history, without hiding any following real question. The email drawer now resolves exact server bindings and opens the verified original agent/conversation; see `docs/agent-workspace-navigation.md`. Additional regression verification: 44 targeted tests and both real-component browser fixtures pass, with no live API/mail calls.

The screenshots exposed concatenated commentary/final text, raw runtime notifications in user bubbles, repeated status copy, a floating history-loader button and oversized composer/attachment controls. Root cause of glued text includes SDK terminal aggregate text and treating turn OTIDs as individual message identity. Preserve real IDs, exact observed result reconciliation and per-session throttled drafts rather than adding arbitrary whitespace between tokens. Subsequent visual correction from Bhavesh on2026-12-04: Activity details and Message content should be compact borderless disclosures, not repeated full-width card frames; retain expandable content and keyboard/focus affordances.

Implemented: separate assistant updates; compact truthful progress with accepted-input elapsed time, explicit tool descriptions and recent milestones; reader-owned activity disclosures; original content retained; non-floating history loading; sans-serif assistant text; bounded composer/chips; explicit interruption confirmation calling the existing stop-and-continue path. Follow-up visual direction: hide automated history and past activity rows from normal chat, reversibly via Show technical history; distinguish genuine user messages using You + a lightly accented right-aligned bubble. Long real requests stay user messages with Read full message, not generic Message content. Whole-record legacy runtime wrappers are a display-only heuristic; never infer sender/trust or delete records from their body. Explicit user/channel messages, mixed prose and ambiguous attachments are protected. Startup console timings are not newly exposed live telemetry.

Contract and repeatable checks: `docs/chat-experience.md`. Verified111 renderer/store/presentation tests,23 Node history/storage tests, frontend/Electron type compilation, temporary frontend production build and targeted formatting. Real workspace browser checks passed at desktop,390px and320px, covering default-hidden technical records, reversible recovery, user sender styling, exact content, retained disclosure choices, explicit interruption confirmation, resize/overflow and reduced motion; no live requests. Screenshots were reviewed. Scoped lint has0 errors; repository-wide lint still has7 errors in5 unchanged mod/security/remote-export files (verified against HEAD), plus legacy warnings. No full unrelated test-suite claim. Human acceptance, commit/push and deployment remain separate/pending. Unrelated generated index, `.claude/` and `test-results/` artifacts were preserved.
