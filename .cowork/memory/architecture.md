# letta-cowork architecture memory

## Direct dashboard publication — 2026-12-15

Owner requested backend CRUD and Markdown read/add/update tools through existing
Vera discovery. Normal Cowork/scheduled callers generate with authorized sources,
then publish complete Markdown with starting configurationVersion/contentRevision
CAS. No dashboard runner is restored. Open/reload saved content to see the stored
revision. Delete is nondefault archive, not data/history erasure. Backend rollout
and catalog refresh precede any live availability claim. Existing desktop runtime
and recovery edits remain separate. See docs/personal-dashboard.md.

## Current dashboard scope — 2026-12-15

Owner requested storage/configuration only. Keep table, rows, Markdown, saved
instructions, references and history. Background scheduler hooks/claims/runtime,
result ingestion/staged publication/partial merging and bundled procedure are
removed; no replacement runner is added. Target metadata validation is separate.
Saves never queue work. Legacy refresh/new dashboard sessions return 410. Native
execution tools and desktop execution controls/polling are removed. Legacy
enabled/status fields are inert metadata. Ordinary schedules are unchanged.
This supersedes older maintenance/auth-bootstrap notes below. No live deletion,
cancellation, commit, push or deployment is implied. Plan execution separately.


**Last updated:** 2026-06-23
**Sensitivity:** Level 2 internal. No secrets.

## Runtime shape

Owner-recovery UI fix (2026-12-15, approved): ownership errors must expose the
existing exact-conversation Stop action even when error state hides normal Stop.
Keep ownership/refusal checks; no automatic cancellation, fence reset, success
fabrication or prompt replay. Fixed-code owner diagnostics exclude payloads,
credentials and run IDs. Pending explicit Stop disables duplicate clicks; failed
verification remains retryable through the same scoped path. Build/tests are not
proof the reported live owner has stopped or the running UI has reloaded.
Validated: Node 24 full build (renderer output isolated in a temporary directory
to preserve existing artifacts), 212 Node/native tests and 32 Bun UI tests with
the synthetic browser-storage preload. Actual error-banner SSR includes the Stop
action; rendering itself emits no request. Scoped recovery lint has no errors
(warnings remain). No live Stop, automatic replay, restart, commit or push ran.

Native command secrets handoff (2026-12-15, approved): forward resolved agent-scoped
runtimeEnv into the owned native process, not global process.env or command args.
Filter harness/environment-control variables, snapshot before startup and partition
worker reuse by an in-memory keyed environment signature. Rotate/remove by new
worker acquisition; retire idle older snapshots, never kill active owned turns or
bypass uncertain-run fences. Preserve redaction, account/agent/provider scopes and
native-memory ownership. Validate session/child-process presence with synthetic
fixtures plus rotation/removal/isolation/cancellation tests. No secret values in
logs or docs. No live count, app restart, commit or push is included. See
docs/desktop-agent-sdk-runtime.md for the native runtime contract.
Validated locally: full desktop build and 181 targeted Node/installed-SDK tests
pass, including an actual native exec_command with synthetic token presence and
no value in output/model requests. Scoped runtime lint has 0 errors (warnings
remain); whole-repo lint has 7 errors in unchanged files and format-check reports
existing repository-wide issues. Pre-existing generated index bytes were preserved.
Live secret resolution, app activation and real Shipment Tracker count remain
pending a separately authorized restart/new session; never infer those from tests.

Electron app with React UI, Electron main process services, preload bridge, IPC handlers, and local client tools. It talks to `vera-cowork-server` for auth/channel/email/scheduler/backend runtime features.

## Key areas

- UI: `src/ui/`
- Electron services: `src/electron/services/`
- IPC handlers: `src/electron/ipc/handlers/`
- Preload bridge: `src/electron/preload.cts`
- Letta runtime/session code: `src/electron/libs/runner/ws/session.ts`
- Client tools: `src/electron/services/client-tools/`
- Scheduler client/runtime: `src/electron/services/scheduler/`, `src/electron/api/endpoints/scheduler.ts`, `src/electron/ipc/handlers/scheduler-handlers.ts`

## Tool architecture

`src/electron/services/client-tools/index.ts` registers tool groups:

- Letta-code compatible local tools from `runners/letta_tools/`
- `Skill` / `list_skills`
- Productivity tools from `runners/productivity.ts`
- Coding workflow tools from `runners/coding.ts`
- Direct Odoo MCP tools from `runners/odooMcp.ts`

Use direct Odoo MCP tools for Odoo reads/search/count/group/field/model inspection. Do not route Odoo lookups through Bash/scripts/legacy skills when direct mounted tools are available.

## Coding workflow tools added June 23, 2026

`runners/coding.ts` provides project-aware tools for coding agents:

- repo/package detection;
- project maps;
- code outline/search/definition/reference fallbacks;
- diagnostic/script running;
- repo-local `.cowork` project memory;
- live patch proposal/apply/reject status;
- agent-touched file tracking;
- compact git diff summaries;
- log search.

Important implementation detail: tools store live patch proposals and touched-file records under `~/.letta/cowork-tools/`, not in repo source.

## Session/state lessons

- Emit `session.status: running` immediately when a conversation id arrives; fetch agent names asynchronously so UI does not time out before status updates.
- Treat fetched server history as authoritative after completion.
- Keep truly in-flight id-less local messages only with recency guards.
- Hide streaming bubbles when partial content duplicates the last committed assistant message.
- Preserve `waiting_approval` if permission requests are pending.

## Channel/context metadata

Every channel-originated event should preserve provider-native IDs and routing context, not internal Cowork UUIDs alone:

- platform;
- provider channel/guild/thread/message ids;
- sender id/name;
- timestamp;
- policy mode and reply flag.

## Permission-state identity

For interactive `standard` / `acceptEdits` runs, the runtime session must retain the same `pendingPermissions` map captured by `createCanUseToolHandler`. Replacing that map when the real conversation ID arrives makes renderer approval responses miss the waiting resolver and hangs the turn. Register each resolver in the map before emitting `permission.request` to avoid a fast-response race.
Session approval choices support three scopes: allow once, always allow that tool for the current runtime session, and allow all tools for the current runtime session. Session grants are in-memory, survive later turns in the same runtime session, release matching already-pending parallel requests, and never auto-answer `AskUserQuestion`.

## App-update notifications, 2026-10-26

Bhavesh selected Vera-managed metadata, not automatic installation. New services/desktop-updates core + owner/main-frame IPC expose scoped status/check/snooze/version-bound browser download; renderer notice and Settings→App updates do not touch SDK ownership or active sessions. Main pins Vera origin/user/org, discards late cross-scope responses, never exposes the download URL/token to renderer, revalidates version+SHA before opening HTTPS in browser. Packaged auto checks /24h snooze; dev manual only. Authoritative UI/setup notes: docs/app-update-notifications.md, with server catalog contract in vera-cowork-server/docs/desktop-updates.md. Tests181 Node+18 Bun,169 server suites/1094 tests, browser component actions, real sandboxed and packaged-code IPC, strict signed macOS package and11 SDK fixtures passed locally. No real release published, catalog configured or deployment performed; source publication does not activate the feed. Existing users need one manual updater-capable install; CI14-day artifacts/static1.0.2 alone are not release publication. Pending own-audit edits remain separate.
## Windows startup boundary (2026-12-13)

Local installer/splash implementation: see `docs/windows-startup.md`. Windows now
targets NSIS instead of portable extraction. `main/bootstrap.ts` acquires the
instance lock, prepares a sandboxed splash, then dynamically imports `main/index.ts`.
The shared auth hook reports UI readiness through the preload; only the main
window/main frame is accepted. Essential readiness is separate from optional work.
Preserve hidden launches, auth enforcement, user data and owned-session cleanup.
Windows timing and installer acceptance require separate Windows validation.

## Dashboard collection boundary (2026-12-13, source verified)

See `docs/personal-dashboard.md` and approved `plan.md`. `DashboardWorkspace`
owns board selection and private in-memory drafts; only the selected board polls.
Backend records store per-board Markdown/settings and separate interaction vs
maintenance conversation bindings. First explicit Send prepares the chat under a
server row lock, then uses the existing desktop native SDK. Registration with
the server's concrete `executionConnectionId` pins the validated account even if
the organization default changes between preparation and native dispatch.
`openExistingConversation(...,{activate:false})` preserves the main chat/draft;
embedded session status cannot consume an unrelated main-chat startup.
Exact native prompt acknowledgments clear only the corresponding submitted draft.
Normal chat rendering stays unchanged; the dashboard drawer opts into restricted
Markdown via context. ERP remains configured-connector-only; templates grant no
permissions and no business-action buttons are generated from Markdown.

Collections and contextual chat are enabled by default; the enablement flag was
removed at Bhavesh's explicit request on 2026-12-13. Schema management follows the
deployment's ORM configuration or explicit SQL upgrade process. Do not run old
singleton workers after multiple owner rows exist. No migrations/deployment
are implied by a desktop build. Structured live-source items/actions remain later
work, not a capability of the current slice.

The agent setup catalog also lists/creates/orders/archives owned boards. The
additional-board creation tool defaults to paused; legacy configure without an ID
still means the default only. Presentation ordering compares the previous numeric
position under the board lock without rotating the maintenance token or cancelling
its lease. These setup tools do not add live-source readers or business actions.
