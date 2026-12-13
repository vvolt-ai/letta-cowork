# Dynamic dashboards with contextual agent interaction

**Status:** Approved for implementation on 2026-12-13; first local slice implemented, activation pending. Later domain integrations remain planned.
**Requested by:** Bhavesh, 2026-12-13.
**Scope:** Cowork desktop and `ai-platform/services/vera-cowork-server`.
**Goal:** Let a user create multiple purpose-specific dashboards and ask an agent
questions or request an authorized action without leaving the dashboard.

## Implementation slice and remaining scope

Agent setup extension approved on 2026-12-13: add paginated owner dashboard listing,
template-kind creation, presentation-only ordering and nondefault archive through
the native Vera MCP catalog. Confirmation, role/owner checks and optimistic
preconditions apply. Scope: backend service/tools/tests and existing documentation;
current branches only, with no live migrations, deployment, commits or pushes.
Local extension receipt: four setup tools implemented; backend build, 110 targeted
tests, native gateway discovery/calls and isolated PostgreSQL concurrency checks
passed. Ordering preserves in-flight maintenance. Deployment/catalog refresh is
pending; this extension introduces no additional schema migration.

The first slice implements private multi-board CRUD, template instructions,
numeric display order, nondefault archive, separate per-board native chat,
one-use approvals, explicit new-conversation recovery and scoped in-memory drafts/
scroll. First Send creates the interaction chat server-side; the client cannot
attach an arbitrary conversation. This replaces the initially suggested client
binding operation, while reusing native chat for actual turns.

Deployed activation is separate: the two staged backend migrations, ID-aware
server/worker deployment, feature enablement and a new-preload desktop restart
are not performed by implementation/builds. Concrete API/rollout details are in
`docs/personal-dashboard.md` and the backend's `docs/personal-dashboards.md`.

Structured source items/live adapters and verified shipment/business action
buttons (phases 4–6) remain pending. No real shipment was closed, invoice posted,
contract approved or email sent. A restore UI, team sharing, per-item threads and
durable business-action deduplication are not part of the first slice.

## 1. Product outcome

Dashboard becomes a collection of private workspaces, not one fixed Markdown page.
Examples: **Contracts**, **Logistics**, **Invoices**, **Email**, and **Custom**.
These are starter templates, not separate hard-coded applications or new grants
of business authority. A user can create multiple dashboards of the same kind.

Each dashboard has its own name, instructions, maintaining agent/connection,
refresh configuration, current content, source freshness, and interaction history.
Users can switch dashboards, rename/reorder them, pause maintenance, and archive
them without deleting conversations or business records.

The important distinction:

- **Maintain:** update the displayed information from authorized evidence.
- **Ask:** answer a user question using the selected dashboard/item context.
- **Request action:** review and perform a specific operation only through the
  existing authorized tool and approval path, then verify its actual result.

Maintenance must never become a hidden business-action loop.

## 2. Baseline reviewed before implementation

- `docs/personal-dashboard.md` describes one private, maintained Markdown workspace.
- Desktop UI: `src/ui/features/dashboard/PersonalDashboardPanel.tsx`.
- Shared declaration-only contract: `src/shared/personal-dashboard.d.ts`.
- API/IPC: `src/electron/api/endpoints/personal-dashboard.ts`,
  `src/electron/ipc/handlers/personal-dashboard-handlers.ts`, preload and UI types.
- Backend: `services/vera-cowork-server/src/personal-dashboards/` inside `ai-platform`.
- Migration `20261211-personal-dashboards.sql` enforces a unique
  `(organizationId, userId)` pair. Multiple dashboards require changing that
  database constraint, not just adding frontend tabs.
- Refresh currently consumes authorized owner-scoped scheduler results, not a
  general live business-data feed. Conversation selection has a separate migration.
- Existing protections include account/org scoping, configuration tokens, refresh
  leases/fencing, stale-response rejection, preservation of unsaved settings and
  previous content on partial coverage, and restricted Markdown rendering.
- Markdown cannot execute business actions. Preserve this boundary.

This proposal does not claim that live shipment closing, contract operations or
invoice actions are already available to the configured agents.

## 3. Proposed user experience

### Dashboard collection

Keep **Dashboards** as one primary navigation destination. Inside it, provide:

- A compact dashboard list/switcher with **New dashboard**.
- A template picker, name, purpose/instructions and existing agent/connection controls.
- The selected dashboard's content, last verified time, source warnings and refresh status.
- Rename, reorder, pause and archive controls; no permanent deletion in the MVP.
- A right-hand **Ask agent** drawer; use a full-height sheet on narrow screens.

Keep navigation state, scroll, open item and unsent question when switching boards.
Do not mount a full polling/chat session for every inactive dashboard.

### Contextual interaction

1. A user clicks **Ask agent** on the dashboard or a specific item.
2. The drawer identifies the dashboard, selected record, agent, connection and
   source timestamp. It previews what context will be shared.
3. The user writes or reviews the prefilled question and clicks **Send**.
4. Reuse Cowork's existing chat streaming, history, tool approvals, cancellation
   and error UI. Opening a drawer alone does not start an agent run.
5. Responses and operation receipts remain associated with this dashboard/item.

No need to navigate away and manually explain which shipment, invoice or contract
the user was viewing. The user can still open the conversation in normal chat.

### Example flows

| Dashboard | Question                                        | Optional requested action                                                                                                             |
| --------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Contracts | What information is missing from this contract? | Prepare a draft checklist or proposed document changes for review. Signing, approval and legal decisions stay with authorized humans. |
| Logistics | Why is this shipment not ready to close?        | Review the exact shipment and propose the supported close operation; execute only after applicable authorization/confirmation.        |
| Invoices  | Why does this invoice differ from the order?    | Prepare corrections for review; posting, payment and other controlled operations are not implied by asking a question.                |
| Email     | What needs my attention in this thread?         | Prepare a reply draft. Never send, schedule or queue email delivery.                                                                  |

“Close shipment” must be defined against the real source record and supported
operation before enabling it. Do not invent a generic ERP state transition.

## 4. Content model: readable summaries plus stable items

Retain safe Markdown for narrative summaries. Add a bounded, versioned structured
content envelope for interactive sections, tables/cards and items.

Suggested item contract:

```text
DashboardItem
  id                         stable within the dashboard
  kind                       contract | shipment | invoice | email | custom
  title / displayStatus      display information, not execution instructions
  sourceRef                  provider/connection + resource type + exact record ID
  sourceVersion              version/updatedAt where the provider supports it
  verifiedAt / freshness     verified | stale | unavailable | unresolved
  evidenceRefs               authorized source/receipt references
  suggestedQuestions         optional plain-text suggestions
```

Treat model-produced IDs, links and action suggestions as untrusted input. A
trusted resolver must establish that the record exists, belongs to the authorized
scope, and is accessible before displaying sensitive details or using it in a run.
Native controls obtain supported capabilities from trusted application code, not
arbitrary tool names, URLs or JavaScript generated inside Markdown.

Legacy Markdown-only dashboards remain readable and support dashboard-level
questions. They do not acquire item-specific write buttons by parsing prose.

## 5. Ownership, conversations and execution

### Dashboard ownership

All list/read/configure/refresh/archive/context operations derive user and org
from the authenticated server principal. A dashboard ID or client-provided scope
string is not authorization. Check resource access again at execution time.

Start with private owner-scoped dashboards. Team sharing and delegated ownership
are a later feature with a separate permission design.
Keep Letta agent/model connections distinct from Vera source-connector and
resource/profile bindings; choosing one does not grant access through the other.

### Separate maintenance and interaction conversations

- Preserve the existing maintaining-agent and refresh-conversation behavior.
- Use a separate persistent interaction conversation per dashboard and exact
  agent/connection binding. Do not inject user operations into a conversation
  concurrently used by the background maintainer.
- MVP: the maintaining agent is also the default interaction agent. An optional
  separately selected interaction agent can follow after the initial flow works.
- Label each user turn with its selected item context; never silently reuse the
  current global chat or a different dashboard's conversation.
- Revalidate conversation ownership, privacy, agent, connection and archived state.
  Changing bindings must not delete old history or silently move its contents.

### Reuse the existing interactive runtime

Use the desktop's native SDK session/controller and current authenticated Vera
tool routing for interactive requests. The server owns dashboard/context access,
content versions and intent correlation; it must not create a second unguarded
business-action executor or duplicate chat transcript store.

ERP operations use the authorized configured Odoo MCP connector only. Do not add
raw Odoo REST calls, retired adapters or alternate-principal fallbacks.

## 6. Action lifecycle and safety

```text
Select item → Send request → Resolve fresh authorized context
  → Agent review/proposed operation → Required human confirmation/approval
  → Existing authorized tool execution → Verify authoritative receipt/read-back
  → Show confirmed, failed or uncertain result → Refresh affected dashboard data
```

- **Ask** defaults to read-only investigation. A generic question or dashboard
  refresh does not authorize a write.
- For a proposed write, show the exact record, intended operation and relevant
  changes. Preserve role, provider, agent and tool-confirmation requirements.
- The dashboard never supplies credentials or expands an agent's tools/permissions.
- Recheck record state/version just before mutation. If it changed or became
  inaccessible, stop and ask the user to review fresh context.
- Deduplicate repeated clicks/reconnect submissions using an owner-scoped intent
  ID/client request key. Reuse existing run/approval/audit receipts where possible.
  Verify that the tool path can enforce this correlation before enabling actions.
- If the provider lacks idempotency, do not claim exactly-once execution. An
  uncertain response requires reconciliation against the original receipt/current
  record, not an automatic retry.
- “Cancellation requested” is not proof execution stopped. Reconcile owned work
  and possible business-side completion before offering another attempt.
- A client-written status or an agent saying “done” is not authoritative success.
  Never hide a shipment or mark an invoice resolved solely from assistant prose.
- Background maintenance stays read-only with respect to business systems.
  Email remains draft-only through every interaction route.

## 7. Backend and database changes

### Dashboard records

Preserve existing row IDs, owner/org, prompts, Markdown, connection bindings,
conversation choices, timestamps and refresh history. Add only needed fields:

- Dashboard kind/template, sort order and `archivedAt`.
- Stable default-dashboard mapping for old clients.
- Content revision independent of configuration tokens.
- Optional structured content and source/item metadata.
- Interaction-conversation binding, separate from the maintenance conversation.

Replace the owner singleton index with owner-scoped listing indexes. Keep an
explicit single default per owner/org; do not use “first row returned” as default.
Migration must preserve the existing dashboard as that default. Legacy singular
endpoints continue to target it. Archiving that default requires an explicitly
selected replacement while old clients remain supported.

Refactor **all** singleton assumptions, including refresh claiming, staging,
conversation validation and maintenance procedure/context helpers—not only GET.
Lease/configuration/content fencing must identify the exact dashboard. Archive,
permission revocation or settings changes must prevent a late run from publishing.

### Target API shape — collection endpoints implemented; interaction intents remain planned

| Endpoint                                            | Purpose                                                                                   |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /personal-dashboards`                          | Paginated summaries; do not return every board's complete content.                        |
| `POST /personal-dashboards`                         | Create from a selected template and explicit configuration.                               |
| `GET /personal-dashboards/:id`                      | Read one owned dashboard and its current content/revision.                                |
| `PATCH /personal-dashboards/:id`                    | Optimistic configuration changes, including ordering.                                     |
| `POST /personal-dashboards/:id/refresh`             | Coalesced, dashboard-specific refresh.                                                    |
| `POST /personal-dashboards/:id/archive`             | Archive without deleting documents/conversations.                                         |
| `POST /personal-dashboards/:id/interaction-intents` | Validate/bind the selected context and request correlation; not a business-action bypass. |

Inventory existing conversation/run/audit APIs before adding intent persistence or
new endpoints. Persist only missing dashboard-to-run/record associations and
minimal approved context, not duplicate transcripts or entire raw mailboxes.

Add capability negotiation so new desktop UI fails visibly against an older
backend. Deploy additive migrations/backend compatibility before enabling the new
desktop UI. Do not auto-apply production migrations from a desktop build.

Use a staged rollout: first add fields and deploy dashboard-ID-aware server/workers
with multi-create disabled and the singleton constraint still intact. After all
replicas are compatible, authorize the index/default-mapping migration, then enable
multiple dashboards and the new UI. Do not let old singleton workers coexist with
multiple rows per owner. Once users have multiple boards, rollback must preserve
them: disable new capabilities and keep the compatible read path, rather than
restoring the old unique index or deleting/merging user dashboards.

## 8. Desktop changes and state preservation

Affected areas, subject to implementation review:

- Dashboard feature: collection/switcher, individual view/settings, contextual
  drawer and structured item controls; split the current large panel by ownership.
- Shared declarations, API client, scoped IPC, preload and renderer types: explicit
  dashboard IDs and typed context contracts end-to-end.
- Existing agent/conversation dropdowns: reuse, including paginated agent lookup
  and exact connection selection; no parallel picker implementation.
- Existing session/chat machinery: reusable presentation/controller integration,
  retaining approvals, cancellation, stream/history reconciliation and errors.
- Restricted Markdown renderer: keep passive; interactive controls live outside it.

Key async state by **user + org + dashboard ID**, plus item/intent/conversation
where relevant. Late results must not replace another board or user's content.
Polling must preserve unsaved settings, unsent questions, selection and scroll.
Use existing visible-page polling initially, with per-board coalescing and bounded
requests. Add push updates only if measurements justify another transport.
Polling reads stored content/status; it must not trigger live source queries or
billable agent refreshes every 15 seconds.

After a verified operation, refresh the affected item/source and dashboard rather
than rebuilding every open board. Preserve unrelated or unavailable sections and
label their evidence stale; do not erase unresolved items on partial coverage.
Until structured per-section/item merging is implemented and tested, retain the
existing conservative whole-document fallback on partial refresh, with a warning.

## 9. Delivery phases

1. **Contract inventory and UX approval:** confirm record sources, real supported
   actions, permissions and relevant domain-owner rules. Inventory session/approval/
   audit reuse, agree the item schema, and resolve the decisions below.
2. **Multiple dashboards:** additive migration, owner-scoped CRUD/list/default
   compatibility, desktop switcher/settings, independent refresh and archive.
   Existing Markdown content keeps working.
3. **Ask agent inside a dashboard:** contextual drawer, separate conversation,
   streaming/history and read-only question flows. No fabricated action buttons.
4. **Structured items and live evidence:** validate source references and add
   authorized domain readers incrementally. Initial examples use fixtures before
   any live mailbox/ERP access. Existing scheduled-result mode stays supported.
5. **One complete action pilot:** start with logistics if an authorized close
   operation is available and defined. Deliver preview, confirmation, dispatch,
   uncertainty handling and verified refresh end-to-end before adding other writes.
6. **Additional templates and hardening:** contract/invoice/email workflows,
   quotas, accessibility, large lists, compatibility and operational monitoring.

Do not call the feature complete after only adding dashboard tabs or an unscoped
chat input. Conversely, do not block the multiple-dashboard/read-only slices on
every future domain integration.

## 10. Acceptance and regression checks

- Create two boards of the same/different kinds; configure and refresh them
  independently. Switch rapidly while requests complete; content never crosses.
- Existing singleton migrates with the same ID/content/configuration. Old clients
  still operate on its default. Archive does not delete source records or chats.
- Two users/orgs using the same title cannot read, chat with or mutate each
  other's dashboard, items, conversations or intents. Tampered IDs fail closed.
- Ask about one selected contract and obtain a streamed contextual answer without
  leaving the dashboard or borrowing another conversation.
- A logistics action targets the exact source record, obtains required approval,
  and changes the UI only after verified execution/read-back.
- Stale records, revoked permissions, wrong agent/connection, unknown action,
  partial data and forged success receipts cannot authorize or fabricate a write.
- Repeated clicks, two windows, disconnect/reconnect and an uncertain tool result
  do not silently repeat a business mutation.
- Background refresh never executes actions; simultaneous refresh and chat cannot
  overwrite each other or an unsaved form. Archived/in-flight runs are fenced.
- Markdown/record text cannot invoke IPC, choose tools, inject instructions with
  authority, load unsafe links or bypass confirmations.
- Email flows produce drafts only. Contract signing, banking/payment, legal and
  other controlled decisions are not implicitly enabled by a template.
- Visible-page polling and large dashboards stay bounded; navigating to another
  board does not start every board's refresh or a new agent run.

Use unit and API/database-isolation tests, migration compatibility tests, mocked
UI/browser fixtures and existing runtime/approval regressions. Live business
writes, production migration, deployment, commits and pushes require their
applicable separate approvals and exact test targets.

## 11. Decisions to confirm before implementation

1. Approve the recommended MVP: private multi-dashboard workspaces, then in-place
   questions, then a single fully verified logistics action pilot.
2. Confirm the real system/record type and authorized meaning of “close shipment”;
   identify the domain owner and available configured connector/tool.
3. Which sources populate each initial template: existing schedule results,
   explicitly granted live integrations, or both? Required freshness differs.
4. Is one interaction agent per dashboard sufficient initially? Recommendation:
   yes; separate specialist routing later, with explicit context disclosure.
5. Confirm default-board compatibility/archive behavior and configurable limits
   on boards, source reads and concurrent refreshes. Do not invent unlimited runs.
6. Select safe fixtures and separately approve any live integration acceptance
   tests. No real shipment closure, invoice posting or email sending is part of
   preparing or approving this plan.
