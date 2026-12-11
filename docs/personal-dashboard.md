# Personal dashboard

The **Dashboard** workspace navigation opens a private current Markdown workspace without selecting a conversation. Configure a maintaining agent and its exact Letta connection, edit the stored maintenance prompt, choose an hourly-or-longer interval and enable background maintenance. Manual refresh is available even when automatic maintenance is paused.

## Source map

- `src/ui/features/dashboard/PersonalDashboardPanel.tsx`: settings, viewer, refresh/status/freshness and visible-page polling.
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

This slice reads existing owner-scoped scheduler results, not live mailbox/ERP sources. Configure daily business jobs separately in **Schedules**. Their permissions do not transfer to dashboard refresh. On partial source coverage the server conservatively retains the prior whole document and reports partial state; per-section partial merging is not implemented. Updates use visible-page polling every 15 seconds rather than new push infrastructure.

## Tests

```bash
bun test --preload ./test/browser-storage.fixture.cjs test/personal-dashboard.test.tsx test/agent-navigation.test.ts
bun run transpile:electron
bunx --no-install tsc -b
node test/personal-dashboard.browser.mjs
```

The Chrome fixture uses mocked IPC only and a disposable browser context; it never calls a live backend or sends mail. Chrome and the repository's existing Playwright package are required. It checks safe Markdown, GFM, unsaved edits, configuration conflicts, stale responses, user switching and narrow layout. Source compilation, fixture tests, live server operation and production approval are separate states.
