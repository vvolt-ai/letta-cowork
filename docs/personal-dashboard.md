# Personal dashboard

The **Dashboards** workspace navigation opens private current Markdown workspaces without replacing the main conversation. Configure each maintaining agent and its exact Letta connection, edit the stored maintenance prompt, choose an hourly-or-longer interval and explicitly enable background maintenance. Manual refresh is available even when automatic maintenance is paused.

## Collections and contextual questions

The collection UI is capability-gated. With the paired backend enabled, users can
create multiple Contracts, Logistics, Invoices, Email or Custom boards, including
multiple instances of a kind. Templates supply editable instructions, not extra
access or business tools. New boards start with automatic maintenance **paused**.
Settings support names, kind and numeric display position (lower first). The
compatibility/default board cannot be archived; other boards can be archived
without deleting source records or conversations. A restore UI is not shipped.

**Ask agent** opens an in-place drawer. Opening it validates context but neither
creates a chat nor runs a model. The first explicit Send creates a separate,
server-bound interaction conversation; subsequent questions reuse it. Each turn
pins the concrete authorized connection returned by the server rather than
re-resolving a mutable organization-default selector during native dispatch. It
gets fresh authorized stored content, revision and timestamp, limited to 24,000
characters with an explicit truncation marker. This is not a live ERP/mailbox
snapshot. The separate maintenance conversation remains untouched.

The drawer reuses native SDK streaming/history, approvals and owned stop controls.
It never activates a different main chat or borrows its draft/working directory.
It sends in standard approval mode, not a globally selected unrestricted mode.
Tool confirmations are one-use; a question does not grant business-write rights.
Summary and drawer Markdown use restricted rendering. **New conversation** clears
only the interaction binding after confirmation and a token/previous-ID check;
old history remains. Reset/archive/closing the drawer do not prove an accepted
agent run stopped. Use Request stop and reconcile uncertain outcomes separately.

Settings drafts, question drafts and scroll positions stay in memory while
switching boards within the workspace. The exact native prompt acknowledgment,
not an optimistic click, clears a submitted question. Setup/admission failures retain
the draft; no automatic replay is performed. A later typed draft is not cleared
by an older acknowledgment. Account/org changes dispose this private UI state.

Initial data still comes from authorized scheduled-job results. Chat answers/tool
results do not automatically rewrite the saved dashboard. Structured source items,
live domain readers, verified item-action receipts and business-action buttons are
not shipped in this slice (`structuredActions: false`). Email remains draft-only.

## Source map

- `src/ui/features/dashboard/PersonalDashboardPanel.tsx`: settings, viewer, refresh/status/freshness and visible-page polling.
- `DashboardWorkspace.tsx`: paginated collection, templates, owner-scoped in-memory state and acknowledgment routing.
- `DashboardConversation.tsx` / `dashboard-interaction.ts`: bounded context, exact target checks, separate chat and one-use approvals.
- `src/shared/personal-dashboard.d.ts`: declaration-only serializable IPC contract; no privileged runtime code in the renderer.
- `src/electron/api/endpoints/personal-dashboard.ts` and `src/electron/ipc/handlers/personal-dashboard-handlers.ts`: narrow authenticated server operations.
- `src/ui/render/markdownRenderer.tsx`: restricted dashboard rendering, preserving existing chat behavior.

The IPC checks the expected user/org scope **before** dispatch and the auth epoch after completion. The page is keyed to user/org. Request generations ignore stale responses; unsaved prompt/settings text is not replaced by polling. Conflicting settings edits are preserved for the owner to reconcile. Permission loss clears cached private content. Background updates preserve the existing document and scroll container.

Restricted rendering disables raw HTML and remote images, permits only explicit HTTP(S) links without credentials, and denies arbitrary relative/app/file/data/javascript links. Task checkboxes are display-only. Markdown cannot call Electron bridges or execute business actions. The existing renderer supplies GFM tables, lists, code and theme styling; large table/code regions remain scrollable.

## Backend dependency

The Letta connection selector appears only when the selected organization has more than one active organization connection. With zero or one available connection it stays hidden and the agent control fills the row; the saved/default binding is preserved rather than silently switching accounts. Personal/inactive connections do not count toward this choice.

Settings reuse the common `AgentDropdown` and `ConversationDropdown` (also used by session setup), and the existing `listLettaAgents` / `listLettaConversations` bridges. Their existing SDK helpers follow pagination; agent search uses the established server search path. There is no dashboard-specific listing endpoint or lookup IPC. Changing connection clears agent/conversation; changing agent clears the conversation. The default is **New conversation every refresh**. **Reuse selected conversation** chooses a chat whose exact agent/connection, private status and nonarchived state are revalidated by the dashboard backend before saving/running. To recover from corruption, switch to fresh and save; prompt, document and old chats are retained. Reusing a chat puts dashboard context in its history; avoid a chat concurrently used for other work. Pending lookups cannot overwrite a changed identity/target.

Conversation selection additionally requires `services/vera-cowork-server/migrations/20261211-personal-dashboards_conversations.sql` before deploying the updated backend. Upgrade the backend before using the new settings UI; a missing capability must fail visibly rather than silently ignore the selected conversation.

Requires the server's personal-dashboard module and authorized application of `services/vera-cowork-server/migrations/20261211-personal-dashboards.sql`. No database migration or deployment is performed by desktop builds. The server owns access checks, settings tokens, durable queue/lease fencing, saved prompts and successful Markdown timestamps.

Collections additionally require the two **staged** `20261213-personal-dashboards-multiple-*`
migrations in the backend repository. Stage A adds fields while retaining owner
uniqueness; apply it before deploying the updated server, even with the feature
flag off. After **all API/worker replicas** are ID-aware, separately authorize Stage
B, then enable `PERSONAL_DASHBOARDS_MULTI_ENABLED=true`. Keep production schema
synchronization disabled. Do not run old singleton workers after Stage B. A safe
rollback keeps the ID-aware read/worker implementation and all user rows; never
delete boards or restore the old singleton index over populated multi-board data.

Restart the updated desktop to load the new preload/IPC methods. Missing/disabled
capabilities show an explicit notice and retain the legacy default workspace.
Generic Vera dashboard helpers now accept an optional exact `dashboardId`;
omission still targets the default only. Always inspect discovered schemas and
verify the returned ID rather than substituting another board.

Agents can also discover `vera_list_personal_dashboards`, create additional boards
with `vera_create_personal_dashboard`, change presentation with
`vera_set_personal_dashboard_order`, and archive nondefault boards with
`vera_archive_personal_dashboard`. Use the exact catalog-returned names (channel
gateways may prefix them). Creation needs explicit instructions and agent/connection
selection and defaults to paused. Mutations require confirmation; order/archive
need current tokens, and ordering also needs the previous position. Reordering
does not call a provider, start a refresh or invalidate an active maintenance run.
These tools require the updated backend/catalog; local source is not deployment.
Use **Reload list** to see agent-created, reordered or archived boards when the
workspace is already open; the agent does not steal the currently selected board.

This slice reads existing owner-scoped scheduler results, not live mailbox/ERP sources. Configure daily business jobs separately in **Schedules**. Their permissions do not transfer to dashboard refresh. On partial source coverage the server conservatively retains the prior whole document and reports partial state; per-section partial merging is not implemented. Updates use visible-page polling every 15 seconds rather than new push infrastructure.

## Tests

```bash
bun test --preload ./test/browser-storage.fixture.cjs test/personal-dashboard.test.tsx test/agent-navigation.test.ts
bun test --preload ./test/browser-storage.fixture.cjs test/dashboard-interaction.test.ts
bun run transpile:electron
bunx --no-install tsc -b
node test/personal-dashboard.browser.mjs
node test/dashboard-collection.browser.mjs
```

The Chrome fixture uses mocked IPC only and a disposable browser context; it never calls a live backend or sends mail. Chrome and the repository's existing Playwright package are required. It checks safe Markdown, GFM, unsaved edits, configuration conflicts, stale responses, user switching and narrow layout. Source compilation, fixture tests, live server operation and production approval are separate states.
