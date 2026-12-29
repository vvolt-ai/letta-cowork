# Agent-first workspace navigation

## Conversation shortcuts and agent pictures

- To save an agent, select it and click the star beside its name. Favorites
  appear at the top of the same agent rail, with a star on their avatar. Other
  agents remain below them in recency order. Click the star beside the name
  again to remove the agent from favorites. Only agent IDs are
  saved locally per signed-in workspace and user. Favorites never expose agents
  missing from the loaded catalog and do not sync with Letta's favorites.
- Hover or focus a conversation row to show **Pin/Unpin** and, for locally
  managed chats, **Rename**. Pins keep chats ahead of recent results in the
  current view. They store IDs only, stay local to the signed-in workspace on
  this computer, and never make uncataloged conversations accessible.
- Use the row pencil or the pencil beside the open chat title to rename it.
  Signed-in titles are local to the workspace, survive restart, and do not
  rename the Letta Cloud conversation.
- Visible agents request their Letta profile picture through the same
  authenticated connection as the catalog. Missing, denied, or unsupported
  images retain the initials. No credential or arbitrary image URL is sent to
  the renderer, and no MemFS checkout is synced for a picture.

Source/date: Bhavesh approved the screenshot-based desktop navigation plan on2026-11-16. This is the standalone Electron app, not cowork-web or a backend redesign.

## Layout and entry points

The resizable sidebar has a narrow agent rail and an independently scrolling conversation column. The rail shows favorites first, then recent agents. Settings stays on the rail; workspace selection, logout, inbox and resume dialogs remain reachable. A new installation defaults to 336px total sidebar width; valid saved widths still apply.

Agents are fetched through the current authenticated listLettaAgents IPC. Cached session agents remain available for navigation, and All conversations retains unknown-agent/legacy sessions. Selecting an agent opens that agent's blank composer without creating a server conversation or mutating global environment configuration merely to browse. New chat uses the existing configuration/first-send flow with the correct selected agent. Creating work remains a human send action; an active previous request is not stopped by view selection. Vera Remote Access handles individual tools and is not a chat computer selector. A selectable computer requires a separately validated full-turn transport with approval, Stop, queue, account, and offline behavior preserved.

Fresh installations and empty workspaces open the main chat composer directly.
Use the sidebar or inline picker to choose an agent; the first Send creates the
conversation. Only missing Letta setup opens the existing configuration dialog.
Deleting the last conversation returns to the composer; a failed send preserves
the draft and shows the error there without opening a separate start dialog.

The selected agent's remote non-archived conversation summaries merge with local session metadata by ID. Local names, live status and explicit connection IDs survive; email conversations are included. Opening an uncached conversation reuses openExistingConversation/history hydration rather than creating another session engine. Rename/delete/resume controls are offered once a conversation is locally managed. The current scope's unread/error/status handling remains server-authoritative; no routing, permission or provider grant is fabricated from a UI selector.

Electron conversation listing now follows the installed SDK's public after cursor with one scoped client, descending last-message order and bounded requests. Array and legacy items envelopes remain accepted. Duplicate cursors/no progress, errors and admission/deadline exhaustion fail rather than silently returning a complete-looking truncated list. Limits are100 pages/10000 retained rows/120s; no unbounded loop or model POST/retry is added. Agent/owner changes discard late UI responses; remote snapshots are tagged to their selected agent, and successful data/search remain during same-scope Refresh.

## Recent-first ten-item lists (2026-11-16)

The rail shows 10 agents initially; Load more agents adds up to 10 each time. Catalog favorites are ranked before other agents, with the existing recency order within each group. Recency combines owner-scoped recent selection, cached conversation activity and the provider's last_run_completion when supplied by the existing IPC list; entries without known usage fall back to stable name ordering. Only agent IDs/timestamps are persisted, capped at 500 entries per user/workspace storage key; unavailable/corrupt storage does not block navigation or create agents not returned by the authorized catalog/cache.

The conversation list likewise starts with10 recent rows and Load more conversations adds the next10. Search filters the full loaded metadata before taking the visible batch, so older results remain findable without expanding every page. Query/agent/workspace changes restart the visible count; same-scope Refresh preserves it and existing selection/drafts. This is incremental presentation over the already bounded metadata IPC loader, not a claim of lazy10-row network fetching. Browser fixtures cover25 agents,120 remote chats, exact10/20/page-tail counts, active-agent recency and searching beyond the first page.

## Existing Letta favourites API (separate from Cowork Favorites)

Cowork Favorites always uses the normal catalog plus local preferences. The separate, optional favorites-only IPC remains available for existing callers. It reads the configured Letta connection's verified `GET /v1/metadata/user` identity and exact `favorite:user:<id>` agent tag. This upstream list does not infer ownership from a Vera user UUID/email, the legacy global `view:letta-chat` tag, a different account, or local favorites.

That IPC path requests agent tags, iterates cursor pages, keeps only verified matching tags, and fails closed if identity or tags are unavailable. It does not expose credentials or the user metadata response to the renderer. Cowork does not write Letta tags from the sidebar.

Browser fixtures cover adding, removing, filtering, reload persistence, and workspace isolation without any upstream favorites query. The upstream IPC retains separate mocked identity and tag tests.

## State ownership

The Zustand store still owns active session, prompt, model and execution state. composerDrafts is an in-memory per-conversation/new-agent draft map, not persisted preference data. Switching views restores the correct draft; confirmed startup consumes its new-chat draft, failed startup preserves it, authoritative deletion removes its draft and workspace reset clears all drafts. Existing session hydration and running-request/permission state are not replaced. Startup navigation is guarded while pending. The sidebar has no Memory action. The retained Memory dialog and display identity are also scoped to the current authenticated user/workspace so an old target cannot be opened after switching accounts.

Main chat, model/CWD controls, permission/Stop/queue flows, email processing, settings and remote-only build guard remain existing implementations. The empty composer greets the selected agent and omits redundant large pickers once the rail has selected an agent; the old configuration/agent fallback remains when no agent is selected. Schedules/Remote Access/Emails are shortcuts to existing views, not new business-system operations. Unknown/remote conversation access still requires the owning IPC/backend checks.

The sidebar no longer has the legacy Recent/Favourites dropdown or the Memory shortcut. The Favorites star does not change the selected conversation, draft, or running request.

## Composer controls placement (2026-11-17)

At Bhavesh's screenshot-based request, the composer footer keeps its approval selector on the left and places Reasoning immediately before the model selector on the right, outside the rounded input box. The model popup opens upwards, right-aligned to and width-bounded by the footer so narrow/full-width embedded composers remain in the viewport. Model/provider selection, reasoning visibility, approval state, draft and Send/Stop handlers are unchanged. `test/prompt-controls.browser.mjs` renders the actual PromptInput with mocked metadata to verify ordering, state callbacks, draft preservation, BYOK selection, Escape and320/380/600/1440px plus embedded-width layout; it sends no live model/provider request.

### Model account/provider groups (2026-11-17)

At Bhavesh's follow-up screenshot request, models are presented under expandable configured-provider/account headings with counts. Groups use the existing catalog's provider name and qualified handle namespace, with category included to avoid combining Hosted and BYOK routes. These are provider instances within the already selected Letta connection—not a new cross-account catalog or permission grant. Generic provider-type labels cannot merge distinct account namespaces; missing metadata falls back to the namespace/provider type without inventing an account.

The selected model's group opens by default (otherwise the first matching group); users can expand/collapse groups. Search includes account labels and model names/handles, reveals matching groups, and keyboard Enter only selects a currently expanded matching option. Hosted/BYOK/All filters, full runtime handles, the agent-default option and missing-current-model fallback remain. No quota percentages, reset times, credit balances or loading spinners are fabricated; verified quota data is not present in this picker payload. Tests: `test/model-account-groups.test.ts` and the actual-composer browser fixture cover same-provider/same-bare-model account separation, counts, expansion, search, exact-handle selection, filter behavior, draft preservation and narrow layouts with no live model calls.

## Files and validation

### Exact email conversation lookup (2026-12-04)

The inbox header checks the selected account/folder/message with `GET /channels/email/processed-ids/{accountId}/{folderId}/{messageId}` through typed preload/IPC. The older folder-wide snapshot is not authoritative for this control. Selection, Refresh and locally reported newly-created bindings trigger a new read; older replies cannot enable a different email, a closed/reopened inbox, or a superseded refresh. Only a typed `404 Processed email not found` means missing. Network/auth/route failures and incomplete agent/conversation pairs show a lookup error and block Send instead of recommending reprocessing. A saved binding is not proof that an agent review completed.

View Conversation rechecks the source and verifies the returned conversation's ID and `agent_id` through Vera before opening the original pair. A changed binding requires Refresh. The existing `openExistingConversation` path hydrates uncached conversation history without sending a prompt, replacing the configured agent, or starting another run. Registry reads use Vera's organization-default connection; conflicting local agent/connection metadata is rejected rather than overwritten. Existing titles, model selections and live session state are retained. Viewer history requests carry the session's explicit connection scope.

Regression checks: `bun test --preload ./test/fixtures/renderer-storage.ts test/email-binding.test.ts test/email-identity.test.ts` and `node test/email-binding.browser.mjs`. The browser fixture renders the real inbox modal/store with fake Zoho navigation and deferred IPC; it exercises found/missing/error states, stale-folder data, refresh, selection/close races and original-agent history hydration without live mailbox/API traffic. A running desktop needs its Electron/preload process restarted to activate the new IPC method; renderer-only hot reload is insufficient. No restart or live acceptance is implied by these checks.

Feature code: src/ui/features/sidebar/navigation.ts, components/AgentWorkspaceNavigation.tsx, agent-workspace.css and Sidebar/index.tsx. App/layout entry callbacks, ConversationList management gating, useSessionController selected-agent handling and narrow draft-state changes in useAppStore complete the integration. Legacy SessionsTab/AgentGroup sources are not destructively cleaned up by this work.

Initial redesign validation passed build plus370 Node/native checks (356 supported embedded-Node +14 plain-Node process fixtures) and75 Bun state/UI checks. The ten-item/recency follow-up passes the build,77 Bun checks, targeted shared-agent/pagination tests and updated browser batch/search/owner-isolation scenarios; default-ten.png captures the initial collapsed-size lists. Tests include >100 conversation pagination, malformed/repeated cursors, exact query scope, no partial-list success, metadata merge, cached connection retention, draft restoration/consumption/deletion and active-request preservation. The local mocked-IPC Chrome fixture checks flat action order, an agent with no local sessions, all120 remote chats, new-chat targeting/no premature creation, selected-agent Memory callback, feature actions, stale replies, workspace isolation, failure/retry/empty states and900/1440px layout. Screenshots are generated under ignored test-results/agent-navigation; the browser fixture main chat is a synthetic presentation, not a running authenticated Electron/provider acceptance test.

No live mailbox/model write, agent memory operation, global runtime/configuration update, app restart, commit/push or deployment is performed by validation. Existing generated dist-react/index.html and test-results remain outside source publication scope. Native/provider/other-OS physical acceptance and activating the human's running desktop are separate steps. Earlier SDK MemFS403 cleanup rollout concerns remain unchanged by this renderer redesign.
