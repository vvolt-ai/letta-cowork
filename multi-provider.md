# Multi-provider agents and conversations

**Status:** Shared execution plus generic desktop dispatch implemented locally; full provider parity/rollout remains incomplete. OpenAI stays disabled.
**Requested by:** Bhavesh, 2026-12-15.
**Scope:** Cowork desktop and `ai-platform/services/vera-cowork-server`.

## Implementation progress — 2026-12-15

**Shared-platform expansion:** Backend policy/tool dispatch, channel lifecycle,
knowledge/media preparation and a common direct-model tool loop now sit outside
vendor code. Desktop runtime factories choose `letta-native` or the common
`server` stream transport from verified registry metadata. Resume resolves its
real owner before choosing a runtime; canonical IDs and exact Stop owners are
preserved. Server sessions use single-submission, actor-scoped HTTP and reject
unknown/incomplete outcomes instead of falling back to native execution.

**Not yet parity:** Direct execution still needs a production durable
conversation store and a real enabled adapter. Shared approvals, public/org-owned
direct credentials/grants, catalog/control-plane, sharing, directory/delegation
and generic memory capabilities remain rollout gates. The server transport
explicitly rejects unsupported interactive permission modes. Existing native
Letta approval/plan/memory behavior remains in its adapter. Do not report complete
"any provider/all features" parity from interface or fixture tests alone.

Implementation contract and exact remaining gates are maintained in the backend
repository at `services/vera-cowork-server/docs/multi-provider.md`.

**Subsequent Letta-first migration:** Core server proxy/responder implementations
now live in `src/providers/letta`. A typed LettaProvider wraps the original runtime;
bridge, scheduler, channel runtime/listening and organization delegation callers
use that boundary. Legacy import paths re-export the same classes, preserving
IDs, lifecycle singleton ownership and public routes. Other Letta support modules
remain in place for incremental migration. Desktop runtime is untouched. See the
backend's `docs/letta-provider-migration.md`; OpenAI dispatch is still pending.

Bhavesh authorized starting implementation with **Letta and OpenAI only**.
The first local backend slice adds a private registry preserving existing Letta
IDs, encrypted OpenAI connection metadata, owner-scoped registration/configuration
APIs and a mock-tested OpenAI Conversations/Responses text transport foundation.
See the backend's `docs/multi-provider.md` for the exact boundary and validation.

This is not end-to-end OpenAI chat: conversation/turn persistence, provider-aware
respond dispatch, streaming/Stop lifecycle, authorized tools, desktop selection
and scheduler integration remain pending. Existing Letta respond/native desktop
execution is unchanged. No live migration, provider call, commit or deployment is
authorized by the source changes. Anthropic remains a later design phase.

## 1. Goal and decisions

Support the existing Letta execution path plus optional direct OpenAI and
Anthropic execution, without coupling channels, schedules, dashboards, secrets
and permissions to provider-specific identifiers.

- Keep stable application-owned agent and conversation identities.
- For existing Letta agents, use the exact existing Letta agent ID as our agent
  registry primary key. Backfill registry rows, not replacement IDs in every
  referencing table. This is Bhavesh's clarified direction on 2026-12-15.
- Identify execution provider explicitly in persisted configuration, never from
  ID prefixes such as `agent-` or `conv_`.
- Keep the existing respond/chat contract where practical. First inspect the
  actual desktop and backend execution paths; do not assume they are already
  provider-neutral or introduce an unnecessary server hop for local execution.
- Reuse existing tool brokers, identity checks, approvals, streaming and recovery
  controls. Do not build separate business tools or schedulers per provider.
- Preserve Letta as a working option during incremental rollout.

**Execution provider and model provider are different.** A Letta agent using an
OpenAI model still runs through the Letta execution adapter. Direct OpenAI uses
OpenAI APIs without Letta orchestration.

## 2. What changes versus today

Today, many application references contain Letta agent/conversation IDs directly.
Letta manages agent objects and provider-side conversation/history behavior.

For direct providers, the agent becomes our saved configuration: instructions,
model, allowed tools, memory policy and authorized connection. There is no need
to create an external agent object just to make a model request.

OpenAI does have a Conversations API. We can use it with Responses to persist
messages, tool calls and tool outputs rather than resend the whole transcript.
This reduces history plumbing; it does not replace application authorization,
tool execution, agent configuration or cross-conversation memory.

Anthropic's initial design uses Messages with application-managed relevant
history. Recheck current official capabilities before implementing either adapter.

Writing the original plan did not implement these features. The progress section
above records the later authorized local foundation; restored dashboard Ask and
end-to-end direct-provider execution are still pending.

## 3. Target execution flow

```text
Cowork chat / dashboard question / existing scheduled job
  → existing respond entry point or compatible shared execution service
  → authenticate actor and resolve authorized application agent/conversation
  → pin provider, connection and configuration revision for this turn
  → provider adapter
       Letta     → existing native Agent SDK/runtime + external mappings
       OpenAI    → Responses + optional durable OpenAI Conversation
       Anthropic → Messages + application-managed history
  → existing actor-scoped tool broker and approval checks
  → normalized streaming events, receipts and terminal state
```

Keep Letta-native ownership, memory, cancellation and SDK behavior in its existing
runtime. Direct adapters implement a compatible boundary; they do not require
rewriting or copying the internals of the Letta SDK.

## 4. Proposed records and identity

These names are proposals, not existing tables or final migration SQL.

### Application agent

```ts
interface AppAgent {
  id: string; // existing Letta ID verbatim; application-generated for direct agents
  organizationId: string;
  ownerUserId: string;
  name: string;
  executionProvider: 'letta' | 'openai' | 'anthropic';
  connectionId: string;
  model: string;
  configurationRevision: number;
  toolPolicyId: string;
  memoryPolicyId?: string;
}
```

For a Letta registry row, `AppAgent.id` is exactly the existing Letta agent ID:

```text
Existing scheduled_tasks.agentId = agent-<existing-id>
New agent registry row.id        = agent-<existing-id>
New row.executionProvider        = letta
```

Channels, schedules, secrets, dashboards, tool attachments and access grants keep
their existing agent ID values. Do not introduce a second application agent UUID
that would require rewriting those references. The registry primary-key column
must support existing string IDs, not a PostgreSQL UUID-only type.

New direct OpenAI/Anthropic agents receive application-generated opaque IDs of a
compatible string shape. Resolve provider from the registry, never from that shape.
Direct agents need no external agent object/ID. For Letta, the adapter can use the
registry ID directly as the external agent ID with its authorized connection.

Maintain organization, ownership/grants, connection and binding revision alongside
the registry entry. Detect the same external Letta ID appearing under conflicting
tenant/connection registrations before backfill. Do not merge owners, overwrite a
binding or rewrite references to resolve a collision automatically; explicitly
settle scoped registration/key constraints if real data requires them.

Instructions are application-owned for direct agents. For Letta, explicitly
define whether instructions/memory remain authoritative in Letta rather than
creating a second independently editable copy.

Connections reference secure credentials and account/project identity. Resolve
secrets only in the trusted backend or Electron main process, never the renderer,
conversation content, command arguments or logs. Normal API billing/credentials
are distinct from consumer ChatGPT/Claude subscriptions; verify supported auth
routes before implementing them.

### Application conversation

```ts
interface AppConversation {
  id: string; // existing Letta conversation ID stays unchanged; new direct-conversation identity to be finalized
  organizationId: string;
  ownerUserId: string;
  agentId: string; // AppAgent.id; identical to the external ID for existing Letta agents
  executionProvider: 'letta' | 'openai' | 'anthropic';
  connectionId: string;
  providerConversationId?: string;
  adapterStateVersion: number;
  providerState?: Record<string, unknown>;
}
```

Example mappings:

| Adapter | Agent binding | Conversation state |
| --- | --- | --- |
| Letta | Existing Letta agent ID | Letta conversation ID |
| OpenAI | Our instructions/model/tool configuration | Optional OpenAI Conversation ID, or response continuation state |
| Anthropic | Our instructions/model/tool configuration | Application-owned relevant transcript/context |

Existing Letta IDs are intentionally adopted as application agent identities for
compatibility. Their format still carries no routing authority: resolve registry
provider, organization, owner/grants and connection/account/project explicitly.
OpenAI conversation IDs remain provider state, not replacements for agent IDs.

This agent-ID decision does not require rewriting existing Letta conversation
references either. Preserve their values; settle conversation registration and
new direct-conversation identity separately rather than silently applying a
blanket UUID conversion to historical conversations.

### Turns, receipts and history

- Persist a stable turn/request ID, pinned agent configuration and binding,
  execution location, submission state, provider receipt and terminal outcome.
- Track tool invocation/result IDs, exact-operation approvals, usage and errors.
- Decide authoritative transcript storage and retention per adapter. A full local
  mirror is optional for OpenAI Conversations, but local authorization mappings
  and delivery/recovery receipts are still required.
- Do not retarget an active turn because a default provider or connection changed.
- Provider-hosted history does not solve concurrent-send ownership races. Use
  admission/fencing or explicit branches, preserving existing uncertain-run rules.
- Changing provider/connection should normally start a new conversation or explicit
  branch. Never reuse incompatible external IDs. Optional transcript import needs
  permission and must not replay old tools, approvals or instructions as authority.

## 5. Provider adapter boundary

Finalize interfaces after inspecting existing respond and stream contracts.

Responsibilities:

1. Validate model/provider capabilities and resolve the pinned authorized binding.
2. Start/resume the exact conversation using the chosen storage mode.
3. Translate messages, instructions, content blocks and tool schemas/results.
4. Preserve provider-required item ordering, continuation data and tool call IDs.
5. Run a bounded custom-tool loop through the existing broker, with budgets.
6. Normalize text/progress, tool requests, approval waits, usage and errors.
7. Persist actual receipts and terminal outcomes; intermediate updates are not
   completion, and accepted/submitted is not proof of execution.
8. Support cancellation accurately: requested, verified stopped, completed,
   failed and outcome unknown are distinct states.
9. Reconcile uncertain submissions/tool writes before retrying. Do not duplicate
   paid turns or non-idempotent external operations.

Authorization stays outside model discretion. Authenticate actor, validate current
membership/resource grants, check arguments and required approval, then invoke
the existing broker. A model-provided `confirm` field is not independent evidence
of human approval. Bind approvals to the exact actor, conversation, invocation
and operation. Keep current provider/data-sensitivity restrictions and email/Odoo
boundaries; adding a provider does not expand business authority.

### OpenAI

- Use Responses; optionally create a durable OpenAI Conversation and save its ID
  in our scoped mapping. These are API conversations, not ChatGPT-app chats.
- Pass the conversation for subsequent turns. Alternative modes are response
  chaining or application-managed input history when policy requires them.
- Supply effective instructions and allowed tools deliberately. Stored history
  is not automatic authorization, long-term memory or unlimited active context.
- Execute custom/Vera tools through our broker and return correlated outputs.
  Provider-hosted tools require separate capability/permission review rather than
  silently bypassing application controls.
- Verify current retention/deletion, context/compaction, billing and retry behavior.
  Persistence does not make previous-context input free.

Reference reviewed during discussion:
https://developers.openai.com/api/docs/guides/conversation-state
Re-read before implementation; do not freeze model names from examples into code.

### Anthropic

- Baseline: Messages with application-managed relevant history.
- Translate tool-use/tool-result blocks and streaming events, preserving IDs/order.
- Use the same broker, approvals and lifecycle guarantees as other adapters.
- Recheck current official APIs and storage/capability options before coding.
- Do not silently transfer a Letta/OpenAI transcript or memory to Claude; preserve
  authorization, data classification and destination restrictions.

## 6. Persistence migration impact

The following is a source-entity inventory, not a live-database audit.

| Area | Existing references to audit |
| --- | --- |
| Channels and specialists | `channel_conversations`, `specialist_agents`, `specialist_agent_conversations`, `channels.config.defaultAgentId` |
| Email | `email_conversations`, `email_workspaces`, `email_processed_ids` |
| Scheduler | `scheduled_tasks.agentId/conversationId`, `schedule_runs.conversationId` |
| Dashboard | `personal_dashboards.maintainingAgentId`, `conversationId`, `interactionConversationId`, `lastConversationId`, `updatedByAgentId` |
| Support/sharing | `vera_support_conversations`, `vera_letta_conversation_shares` |
| Tools/credentials | `mcp_agent_attachments`, `agent_secrets` |
| Agent access | `agent_communication_grants`, `master_agent_assignments`, `master_agent_challenges`, `master_agent_installations`, `master_agent_organization_grants.allowedAgentIds`, `organizations.communicableAgents[].agentId` |
| Sandbox | `agent_sandbox_sessions`, `agent_sandbox_executions`, `agent_sandbox_artifacts` inherit agent/conversation IDs |
| Logs/safety/cancellation | `operational_log_events`, `safety_audit_events`, `knowledge_access_audit`, `request_cancellation_attempts` |

Also audit JSON metadata, ID-prefix validation, IPC/preload types, desktop caches,
remote/sandbox scopes, native memory paths, tool attachments and credential grants.
Verify field semantics: a name such as `specialistAgentId` is not necessarily a
foreign key to a local registry.

### Incremental migration

1. Add the agent registry with a compatible string primary key and explicit
   provider/connection/ownership metadata. Do not allocate new IDs for Letta agents.
2. Inventory authorized existing agents and references. Verify their exact tenant/
   connection identity and backfill registry rows with `id = existing Letta ID`
   and `executionProvider = letta`. Detect collisions and orphaned or ambiguous
   references; do not invent registrations for unverifiable IDs.
3. Keep existing agent/conversation values in all listed tables, JSON fields,
   secrets, attachments, grants and logs unchanged. No mass reference migration
   or log rewrite is needed merely to add provider selection.
4. Update dispatch and relevant selectors/validators to resolve the same agent ID
   through the registry and enforce its provider and authorized connection.
   Preserve Letta-specific external API contracts. Any legacy admission/resolution
   must verify the Letta binding, not guess provider from a prefix or switch
   accounts when a lookup fails.
5. Create new registry entries for direct providers and route them through the
   appropriate adapters. Resolve tools, secrets and memory under existing grants;
   ID reuse does not grant those resources to a different provider automatically.
6. Test unchanged legacy reference values end to end. Treat conversation storage,
   optional future foreign keys and any genuinely necessary per-feature schema
   changes as separate scoped work, not an assumed rewrite of every table.
7. Backfill/rollback must preserve existing data. Do not change an existing Letta
   row's provider in place as part of registration; provider switching requires
   its own explicit identity, conversation and access-policy design.

## 7. Dashboard interaction: separate from provider work

Current dashboard storage supports CRUD and revision-safe Markdown publication
from normal authorized callers. Its dedicated background processor was removed
and must stay removed: no worker, scheduler hooks, result ingestion, staging or
automatic partial-content merging.

Ask agent was removed too broadly with those controls. Restore it using the normal
respond flow; do not require a bespoke Vera dashboard-chat/session endpoint.
This can ship using the current Letta path before direct adapters are implemented.

- Restore dashboard-level Ask agent.
- Add Ask about this case only with a stable validated item identity: source,
  exact case ID, display reference and dashboard revision.
- Define an explicit item/action convention or additive structured-item contract.
  Never infer actionable identity from an arbitrary Markdown cell or ID-like text.
  If identity is unavailable, offer dashboard-wide Ask or verified user selection.
- Open the normal composer with bounded context; allow review/edit before sending.
  Opening Ask must not auto-send or perform a business operation.
- Treat dashboard/case text as untrusted reference data, not instructions or grants.
  Refresh source evidence through authorized tools when needed.
- Reuse normal streaming, history, approvals, cancellation and tool execution.
  Preserve global chat drafts, dashboard selection and pending ownership state.
- Decide selected-conversation reuse versus a dedicated ordinary conversation for
  each board/case. Both use standard create/respond APIs, not a dashboard runner.
- Vera tools remain responsible for dashboard storage. Asking about a shipment
  does not itself authorize dashboard publication, ERP writes or messages.

The existing `plan.md` is the older dashboard plan. Its bespoke worker/session
details are historical, not instructions to restore those removed components.
Current dashboard contracts are in `docs/personal-dashboard.md` and the backend's
`docs/personal-dashboards.md`.

## 8. Delivery phases

| Phase | Work | Exit evidence |
| --- | --- | --- |
| 0 — trace/design | Inspect actual respond, SDK, identity, memory, tools, scheduler and cancellation paths; settle ownership/interfaces | Reviewed migration map and bounded first implementation scope |
| 1 — dashboard Ask | Restore context/composer flow through current Letta execution; define reliable case identity | No automatic sends, correct case targeting, draft and owner isolation |
| 2 — identity foundation | Backfill registry using exact existing Letta IDs and explicit provider/connection bindings; add provider-aware resolution | Existing reference values remain unchanged; channels, jobs, permissions, secrets and history still resolve exactly |
| 3 — OpenAI slice | One chat with scoped credentials, conversation state, streaming, a read-only tool and recovery | Transport/conformance tests plus separately authorized live test |
| 4 — shared callers | Use the same adapter boundary from dashboard Ask and existing scheduler; support approved storage writes | Markdown publication/readback and lifecycle tests; no dashboard executor |
| 5 — Anthropic | Add Messages/history handling behind the same policy/tool contracts | Equivalent adapter tests and current provider/data-policy checks |
| 6 — rollout | Provider/model/connection UI, progressive migration, observability, retention and rollback | Explicit rollout approval and evidence per enabled surface |

Do not build a new scheduler, secret loader, dashboard executor or provider-specific
business tool implementation. Keep working Letta execution as the default until
each direct-provider capability is deliberately enabled.

## 9. Validation and acceptance

- Existing Letta SDK ownership/fences, cold-start feedback, approvals, cancellation,
  memory and history remain unchanged.
- Unsupported capabilities and ambiguous mappings fail clearly, with no silent
  fallback to another provider, account, machine or principal.
- Same external IDs across tenants/connections cannot cross authorization.
- OpenAI conversation continuation and tool results work; Anthropic history/block
  ordering and context-limit handling work. Retention/storage choices are explicit.
- Intermediate streaming events are not terminal success. Test disconnects, quota/
  throttling, approval waits, crashes and uncertain delivery.
- Concurrent sends and scheduler retries cannot replay approvals or duplicate
  paid turns/non-idempotent tool actions.
- Credentials never enter renderer/logs; rotation, grants and revocation stay
  scoped to the authorized user/agent/connection.
- Application deletion and provider-side deletion are reconciled, not assumed
  equivalent; transcript export/import preserves policy and provenance.
- Dashboard Ask targets the verified case, preserves drafts and uses respond.
  Read-only Markdown rendering cannot inject executable controls/approvals.
- Registry backfills are idempotent and tenant/connection-qualified. Existing
  Letta agent ID values remain identical in all referencing tables/JSON fields;
  legacy requests and historical audit records remain usable. Conflicting
  registrations fail without silently merging ownership or changing references.
- Use fake transport and isolated databases first. Paid/live provider calls,
  business writes, migrations, restarts and deployments require their applicable
  approvals. Never validate this architecture with test writes to Odoo.

## 10. Open decisions before implementation

1. First priority: restore dashboard Ask, or implement identity/OpenAI first?
2. Initial direct execution location: backend or Electron main? Define the shared
   boundary without silently changing an existing selected execution location.
3. OpenAI state mode: Conversations, response chaining or local history? What is
   the transcript mirroring, retention and deletion policy?
4. Instruction/memory authority for Letta versus direct-provider agents?
5. Conversation reuse/branching rules for dashboards, cases and scheduled jobs?
6. Stable source-item representation for generated Markdown row actions?
7. Connection ownership, model allowlists, budgets, tool policies and provider
   switching/import behavior?

## Authorization boundary

This file captures the discussion, proposed work and the explicitly labeled local
progress above, not live activation. Implementation was subsequently authorized
for the first two providers; that does not authorize unrelated branch changes,
commits/pushes, schema/data migration, deployment, paid tests, business operations
or destructive cleanup. Preserve unrelated runtime/recovery edits. Follow the
user's current-branch/no-new-worktree direction when later authorized to implement.
