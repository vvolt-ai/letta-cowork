# Cowork and Vera: technical handoff for an external AI systems architect

**Purpose:** explain what exists before proposing interventions. This document is self-contained; repository paths are provenance rather than a prerequisite. No code, deployment or tenant state was changed during the audit. This document is for internal review before any separate external disclosure approval; no private prompts, production records, credentials or private reasoning are included.

## 1. Baseline and what was verified

| Component | Source inspected | Versions and limits of verification |
|---|---|---|
| Cowork Desktop | `vvolt-ai/letta-cowork@087f60d25e1936c4d2229b9ca890deb8e03bc38d` | App **2.0.13**, locally installed Electron **45.8.2**, React **19.3.1**, Zustand **5.1.1**, TypeScript **6.0.3**, Code **0.34.140**, SDK **0.8.132**. CI Node **24**, Bun **1.3.9**. Not a census of deployed apps. |
| Vera | `vvolt-ai/ai-platform@43846afbb1bc5731dfd877ca63b93a72b593fd25` / `services/vera-cowork-server` | NestJS **11.2.15**, TypeORM **1.1.4**, `pg` **8.23.1**, Agent SDK **0.8.131**, Code **0.34.139**, MCP SDK **1.32.3**, `ws` **8.23.4** by lock. Deployment image specifies Node **22.23.4**. Repeatable fixture uses pinned dependencies; a primary dev checkout had older packages installed. |
| Web | `ai-platform/services/cowork-web` | React **19.3.1**, Vite **8.4.0**, TypeScript **7.0.2** under Nginx **1.30.8**, separate from Electron. |
| Persistence & providers | `ai-platform/docker-compose.yml`, Vera `src/app.module.ts` | PostgreSQL 16 with pgvector for Vera. Optional embedding/doc search and governed Neo4j. Optional self-hosted Letta `latest` or configured Letta connections. Exact active model, load and provider deployment are unknown. Redis not in audited core manifests. |

**Confidence language:** source = implementation inspected; test = fixture assertion passed; runtime = a direct observed log, package or Git reference; inferred = reasoned consequence; not verified = do not assume. Targeted audit tests were **159 Cowork** and **252 Vera** passing. These are not a live end-to-end success rate; no live business writes or model prompts were run. The published standalone WhatsApp gitlink still points to `ec7bac5…`, before the new direct private binary path. Source publication, worker deployment, installer available, app actually running, exact provider action and user receipt are different observations.

## 2. Components and trust boundaries

```mermaid
flowchart LR
  subgraph Desktop[User device boundary]
    UI[React chat workspace]
    IPC[Electron main IPC and local policy]
    SDK[Agent SDK WsSession]
    AS[Bundled Letta Code App Server]
    LOCAL[Local files shell browser and MCP]
    UI --> IPC --> SDK --> AS
    IPC --> LOCAL
    AS --> LOCAL
  end
  subgraph Control[Vera boundary]
    HTTP[NestJS API and tenant auth]
    TARGET[Agent registry and target binding]
    BROKER[Vera tools and MCP broker]
    SERVER[Managed SDK and App Server workers]
    JOBS[Schedulers webhook and channel queues]
    KNOW[Authorized organizational retrieval]
    PG[(Postgres and pgvector)]
    HTTP --> TARGET --> SERVER
    HTTP --> BROKER
    SERVER --> BROKER
    JOBS --> HTTP
    HTTP --> PG
    JOBS --> PG
    KNOW --> PG
    BROKER --> KNOW
  end
  subgraph Outside[Provider and connector boundaries]
    LT[Selected Letta backend]
    MODEL[Provider and model configured in Letta]
    MCP[Odoo Tracker and other connected MCP servers]
    GRAPH[Governed graph and optional DocMD or embedding services]
    DEV[Authorized remote device]
    FM[File Manager outbound or legacy delivery]
    LT --> MODEL
  end
  Channels[Web Zoho WhatsApp Slack Discord Telegram and email] --> HTTP
  IPC -->|auth and exact requested scope| HTTP
  AS -->|scoped provider relay| HTTP
  HTTP --> LT
  SERVER --> LT
  BROKER --> MCP
  KNOW --> GRAPH
  BROKER --> FM
  HTTP --> DEV
```

**Letta** owns native model execution, backend state, selected models and agent/conversation/run records. **Letta Code** owns the native application-server tool loop, App Server protocol, builtin tool handling and packaged SDK-facing behavior. **Cowork/Vera** own actor/account/target identity, routing, lease and socket/pool management, exposed tool policy, permission UI, connector governance, file intake, scoped artifacts, channel/scheduler state and displayed lifecycle. A separate Electron tab, server worker or remote machine changes which machine and principal can execute a tool. No silent fallback is assumed.

Vera classes: `AgentRegistryService` verifies account and target; `AgentExecutionService` routes admitted requests through an adapter; `ChannelsModule` actually registers only `LettaProvider`, whose `execute` delegates to `LettaResponderService`. `ProviderAdapterRegistry.registerModelTransport()` and `ModelToolLoop` exist, but source bootstrap does not activate an alternate first-party model transport. Generic OpenAI-style registry rows are not proof of an enabled production backend. A UI model name is an account-scoped catalog value, not a durable all-user claim.

## 3. Request and execution flows

### Conversational desktop turn

```mermaid
sequenceDiagram
    participant U as User and React
    participant E as Electron main
    participant S as SDK and App Server
    participant L as Letta backend
    U->>E: Submit prompt and selected agent conversation and computer
    E->>E: Resolve scoped account and session; bind tools and approvals
    E->>S: Resume the conversation and submit one logical turn
    S->>L: Native request and protocol data
    L-->>S: Stream assistant and lifecycle events
    S-->>E: Stream and final SDK result
    E->>E: Validate run, message and terminal ownership
    E-->>U: Render final reply or explicit uncertainty
```

On desktop, composer → `sendPrompt` → `handleSessionEvent` → runner → `DesktopSdkSession`. A logical turn gets a connection while App Server processes can be reused. Binding history and new backend conversation identity are not inferred from text. The app can render provisional data and later reject the final SDK result if ownership was not proven.

### Mixed Odoo and desktop workspace example (hypothetical, not executed against Odoo)

```mermaid
sequenceDiagram
    participant E as Full desktop Agent SDK
    participant H as Letta model loop
    participant B as Vera MCP broker
    participant O as Authorized Odoo connector
    participant F as Desktop local tools
    E->>H: User asks for an unpaid-invoice report on this computer
    H->>B: Discover relevant tools for selected configured connector
    B-->>H: Visible matching names and JSON schemas
    H->>B: Invoke exact name with arguments under current binding
    B->>O: Reauthorize and read using resolved server-side credentials
    O-->>B: Connector response or diagnostic
    B-->>H: Bounded tool result or authorized file reference
    H->>F: Write report within permitted local workspace
    F-->>H: Local write receipt or failure
    H-->>E: Final answer naming verified or unverified result
```

`McpRuntimeService` or the appropriate native tool broker handles server discovery/invoke; model remains in its current session. Local native tools execute in Code; Cowork-owned JS tools execute in Electron main via SDK callbacks and scoped permission handlers. If result routing involves a Vera server conversation, server artifacts do not intrinsically become desktop files; explicit device target/transfer or an authenticated user download is needed. Inspection of the artifact’s existence/output is a separate step from a model claim. Envelope success does not prove invoice completeness, arithmetic or correct local path.

### Separate server and local tool paths

```mermaid
sequenceDiagram
    participant G as Web or channel gateway
    participant V as Vera responder
    participant S as Managed SDK worker
    participant M as Vera connector broker
    G->>V: Authenticated turn or bound channel event
    V->>V: Resolve actor, provider connection and conversation
    V->>S: Admit server turn with scoped gateway tools
    S->>M: Discovery followed by scoped invocation
    M-->>S: Authorized result or safe refusal
    S-->>V: Verified turn result or uncertainty
    V-->>G: SSE, response body or channel delivery handling
```

```mermaid
sequenceDiagram
    participant A as App Server
    participant E as Electron main callback and permission broker
    participant R as React approval UI
    participant P as Owned workspace
    A->>E: Invoke registered desktop tool
    opt Interactive approval required
        E->>R: Display scoped approval request
        R-->>E: Matching live decision
    end
    E->>P: Execute only if admitted
    P-->>E: Result or error
    E-->>A: Report through callback for the originating tool call
```

### Failed or uncertain turn

```mermaid
sequenceDiagram
    participant H as Model or user
    participant B as Broker or session driver
    participant P as Provider or local tool
    H->>B: Invoke approved operation
    B->>P: Dispatch only if scope and arguments are admitted
    alt Failure before dispatch is known
        B-->>H: Safe diagnostic with a specific correction
    else Timeout or disconnect after possible dispatch
        B-->>H: Outcome unknown; do not blindly resend
        Note over H,P: Inspect authoritative receipt or external state when available
    else Terminal data does not prove current ownership
        B-->>H: Reject as unverified; work may already have run
    end
    Note over B,P: Reconnection does not prove cancellation or execution
```

Server inputs include JSON/SSE and private multipart endpoints plus execution from channels, schedules and webhooks. Scoped workers return events and results; desktop UI is not the sole consumer. Inbound channel binary handling now uses inline images/PDF page renders/extracted text/audio transcripts for supported inputs. It is not arbitrary file upload to Letta. Persisted channel history excludes raw model buffers. The new standalone WhatsApp route authenticates before multipart intake, bounds media, stores it only during the durable async lifecycle and leaves outbound publication untouched; deployed sender rollout is unverified. The sender on the pinned gitlink remains legacy.

```mermaid
sequenceDiagram
    participant UI as Desktop client
    participant S as Bound SDK connection
    participant B as Native backend and persisted history
    UI->>S: Submit owned request
    S->>B: Native turn begins
    S--xUI: Transport disconnects
    Note over UI,B: No conclusion about completion or Stop follows from disconnect
    UI->>B: Read scoped conversation history when reachable
    alt Prior work is unresolved
        B-->>UI: History and available receipts only
        Note over UI: Reconcile unknown effect before retrying
    else Next distinct turn is admitted
        UI->>S: Fresh connection for the same bound conversation
    end
```

## 4. The installed SDK contract versus product use

- **Library API:** installed SDK `client-base.d.ts` exposes `registerTools(options)`. `tool-registration.d.ts/.js` define conversations, tool objects, allowlist/toolset, `update(partial)` and `close()`. Its long-lived registry routes callbacks by conversation and republishes after reconnect. Inheritance is not an entitlement boundary. Declarations and implementation do not prove newly added tools are visible to a model request already submitted or that a removed callback should cancel an in-flight external action.
- **Product integration:** desktop/verifier and Vera server open native SDK sessions with broker/host tools and runtime-specific definitions. Display/discovery wrappers can change descriptions and model hints at runtime boundaries, but search results are not dynamically promoted into per-connector native tool registrations through `registerTools()/update()`. Existing generic invokers remain the execution surface. Inspect emitted SDK entries, active native policy and backend tool “seen by next invocation” separately.
- **Cancellation and ownership:** App Server handshakes and inspections of native status/lifecycle provide identity. A raw authenticated frame and SDK-facing projection serve different purposes. Cowork filters already-known foreign frames from SDK assembly while preserving raw ownership/Stop checks. Scoped backend/native stop controls and verified settlement are not equivalent to cancelling a local JavaScript promise. After restart, history and persisted queue receipts can be recovered, but arbitrary model/business work is not automatically resumed or rolled back.
- **Version reality:** desktop and server have different pins. A newer SDK declaration is not a claim about server feature support, and a stale installed client with the same application version can differ by source commit or release artifact. Reproduce against both pairs plus a real compatible App Server before making mid-turn behavior claims.

SDK type excerpt, from installed `dist/tool-registration.d.ts` (shortened):

```ts
interface ToolRegistration extends AsyncDisposable {
  readonly conversations: readonly string[];
  update(options: Partial<RegisterToolsOptions>): Promise<void>;
  close(): Promise<void>;
}
```

The narrow policy layer remains project owned: an agent or model does not choose connector credentials, actor scope or tenant solely by text. Session-level approval callbacks are different from persistent registration and from generic in-process “client tools” which call a server.

## 5. Tool, connector and skills lifecycle

### Catalog to invocation

```mermaid
flowchart TD
  CONF[Connector configuration and credential binding] --> SYNC[Server tools list and persisted enabled rows]
  SYNC --> AUTH[Actor connector visibility and enabled state]
  AUTH --> MAN[Bounded capability summary]
  AUTH --> SEARCH[Exact and substring catalog search]
  MAN --> MODEL[Model sees broker and hints]
  MODEL --> SEARCH
  SEARCH --> DEF[Text response with tool name and JSON schema]
  DEF --> INV[Generic invocation with exact name and arguments]
  INV --> CHECK[Live schema scope share and credential checks]
  CHECK --> UP[Exact configured server transport]
  UP --> RES[Bounded structured content artifact or safe error]
```

`McpServerConfig`, `McpServerTool` and `McpAgentAttachment` persist configuration, catalog metadata and attachment relationships. Discovery checks scope; credentials resolve server-side for invocation. Inline binary args, protected references and bounded artifact outputs are not equivalent transports. Native Vera and graph catalogs have distinct selection rules and auth; local MCP runs in the local desktop with its own settings/lifetime and can be absent from the server. Narrow user-specific exposure is intentional. One runtime catalog observation listed **91 native Vera** definitions and **5 graph** definitions; Shipment Tracker explicit connector selection returned **21** definitions. Counts are snapshot-specific and do not declare access, entitlement or tool registration totals for every agent.

Configured search actual ranking core (V `mcp-discovery-search.ts`, shortened):

```ts
const rank = original && full.toLowerCase() === original ? 0
  : original && native === original ? 1
  : term && native === term ? 2
  : term && native.includes(term) ? 3 : 4;
// Rank 4 requires a substring in the combined tool/connector metadata.
// Disabled rows and rows not in the authorized config map are excluded.
```

Ranking is lexical, with namespace parsing and deterministic sorting, not semantic search across connector capabilities. A catalog row can match a `slug__tool` request and still need connector selection. An authorization mismatch must not be repaired by trying an alternate connector or account. “Who owes us money?” as a full query can produce no substring match; search a permitted accounting connector for `invoice` or `receivable`, inspect the exact returned schema, and only then invoke a read. Similar operational keywords: inventory/components, mail/search, shipment/tracking, project/knowledge, financial/report (or read data + a local report tool). Keyword examples are not confirmed production connector names.

Capability manifests are summaries, not the catalog or a native registration. Vera uses bounded in-process cache/version fingerprints keyed to scope and current metadata; desktop native Vera hints use a short deadline, choose first-party names from a fixed list, and omit the hint if unsuccessful instead of failing the whole turn. Supplemental discovery can see newer data through the current broker; a cached or already sent reminder is not a mid-inference schema update.

Skills are content: `SKILL.md` with front matter and optional references/scripts. Bundled desktop skills, synchronized/installed skills, trusted server catalog and the separate Vera mod have different distribution and runtime responsibilities. Discovery metadata and actually loaded instructions are separate; full contents are not evidence of all turns injecting them. Instructions can guide calls or request a script, but they do not grant tool, shell, connector or sharing authority. Skill presence/version is not proof a capability was registered or reachable. Examples in the tool dossier trace catalog discovery and actual call surfaces.

## 6. Prompts, context and memory

Layers include persisted Letta agent/system instructions (some created through migration templates), native Code runtime instructions, developer/org/agent memory/instructions where attached, turn reminders and permitted schemas, conversation state managed by Letta, and current user input plus tool or attachment representations. Channel responders may add metadata and bounded context. Documentation and design claims are not a substitute for actual model request visibility. The product generally sees a controlled SDK payload, tool registration, output stream and backend usage, not full ordered provider context. Global role precedence, compaction algorithms and exact token distribution are **not verified** across deployments.

Actual desktop send composition (C `src/electron/libs/runner/sdk/session.ts:1245–1270`, abridged):

```ts
const context = [capabilitiesReminder, memoryNotice, turnReminders]
  .filter(Boolean).join('\n\n');
const payload = typeof message === 'string'
  ? context + '\n\n' + message
  : [{ type: 'text', text: context }, ...message];
await native.send(payload, { otid: controls.messageId });
```

That is **turn input**, not proof it becomes an independent system-message role. Representative sanitized shapes—not actual prompts or exact wording:

```text
Simple: [runtime permissions & tool availability] [memory projection notice]
        [workdir/plan reminder if applicable] User: Explain a scheduling status.
MCP task: [same scoped hints] User: Read unpaid invoices for example org.
          [later tool reply: synthetic invoice rows or safe receipt]
Channel: [bound provider/account/thread routing metadata] [supported image/text file blocks]
         User: Review the example attachment.
Long / compacted: [current wrapper] [backend history and/or summary not observable here]
                  User: Continue the previously discussed report.
```

```mermaid
flowchart LR
  subgraph Read[Read flow]
    INPUT[Admitted turn and connection] --> LETTA[Backend attached blocks and history]
    INPUT --> MF[Scoped MemFS projection if available]
    INPUT --> RE[Authorized retrieval or graph tools]
    LETTA --> PROMPT[Prompt composition at runtime and backend]
    MF --> PROMPT
    RE --> PROMPT
  end
  subgraph Write[Write flow]
    ACTION[Explicit memory tool or configured learning surface] --> SCOPE[Policy actor and storage-specific checks]
    SCOPE --> LB[Letta block or private learning state]
    SCOPE --> GIT[Authorized MemFS commit push or sync where supported]
    SCOPE --> KB[Knowledge or graph mutation where authorized]
    LB --> CHECK[Read back the intended destination]
    GIT --> CHECK
    KB --> CHECK
  end
```

Core/agent blocks, native MemFS, shared memory projection, private learning, Vera knowledge and graph are not one write-through datastore. Availability evidence for a MemFS dir is not proof of sync, current backend compilation or write permission. Desktop native memory access is read-only; Vera has a distinct guarded native writer with bounded scope and receipts. Project files and artifacts only enter a model through admitted read/retrieval routes; permissions to access them don't automatically inject contents. Vera's `KnowledgeSearch` calls the search API in `hybrid` mode, but candidates come from one vector or lexical branch, not fused rankings. Its inspected pgvector path uses deterministic 1,536-dimensional lexical hashes rather than remote provider embeddings. The optional Ollama service/DocMD configuration is separate; presence is not evidence it drives this search. Model-reported usage is partial and generally not attributable to these individual layers. No raw or hidden model reasoning is captured here.

## 7. Work state, verification and recovery

- **Planning:** the LLM performs ordinary intent/decomposition. Product enforces request scope, approvals, plan interactions, turn limits and some long-lived workflows. Some tasks have persistent application run IDs (schedule, webhook and channel jobs); ordinary plans/history do not prove typed receipts and resumable checkpoints across all external effects.
- **Completion:** distinguish action accepted, provider accepted, independently verified effect, final SDK result, displayed UI and user acceptance. The system often trusts tool-specific response semantics and model interpretation at the final summary. Structured tool output should be retained for reasoning; it is not a generic proof of completion. For write actions that may have happened, read back the same scoped target or receipt before retrying.
- **Failures:** `toolErrorDiagnostic` classifies safe failure context; `SafeToolFailure` wraps sanitized class/code/message and diagnostic metadata. The broker can identify invalid args before dispatch, permission restriction, provider timeout and admission absence; not all provider failures prove no effect. Desktop has its own tool-error presentation/adaptation, not necessarily the same complete receipt.
- **Interruption:** UI can Stop or respond to pending approvals; a lost UI window/connection is not proof of native cancellation or rollback. Confirmed outcomes, unknown outcomes and blocked successor turns must remain distinct. Dedicated queue workers use idempotency/leases on their own scope, not arbitrary output-state transactions.

### Sanitized representative trace

```text
development trace, one older build and one logical turn
+3.837 s  input_queued / first_stream_event
+9.805 s  native_idle_received
+9.805 s  native_terminal_received
+9.908 s  sdk_result_run_foreign
           SDK_RESULT_SCOPE_UNVERIFIED
```

Observed: rejection occurred after terminal activity. Not established: who produced the foreign frame, exact body or prompt, which route/tools were selected, whether a provider accepted a write, whether user-visible work was produced. Related fixtures prove bounded projection/approval/retry behavior, not this task’s outcome. The incident was from a build before the latest projection fix; no post-fix recurrence for that session was demonstrated. Detailed failure matrix distinguishes runtime incidents, reported adjacent release/bridge incidents, and synthetic examples.

## 8. Security, observability, and scalability boundaries

- **Security model:** JWT, tenant/account/agent routing, server-owned connector credentials, exact schema and permission checks, scoped workspaces/artifacts, and local action admission. Do not equate system prompt policy with enforcement. External tool descriptions, files and results remain untrusted inputs to the model. No exploit testing, private user data or credential inspection was required by this audit.
- **Observability:** Vera operational log rows support nullable trace/request/organization/user/agent/conversation fields; public behavior depends on enablement/sampling/retention. The service defaults off; when enabled defaults to queue 10k, batch 100, 1-second interval and 10% HTTP success sampling. Correlation is not a complete joined chain from model, tool, side effect and user-visible artifact. Desktop performance logs add time boundaries. Cowork Usage only reports available recent provider usage, not a complete prompt/cost ledger.
- **Capacity:** Vera worker cap default 32 (configuration up to 64), server due-run scheduler concurrency 2, bounded attachments and connector calls. Desktop pools native App Servers and uses fresh scoped SDK connections. These are implementation limits, not evidence of concurrent user capacity or of what bottlenecks in production.
- **Evaluation:** repository has targeted type/protocol, integration, memory, connector schema, permission, browser and packaging tests. Audit tests cover selected contracts. No measured fleet metrics of correct decisions, tool discovery recall, expansion of context, intervention, task-level correctness/recovery or cost. Define fixtures and expected effects independently of LLM summaries before treating throughput/quality trends as facts.

## 9. Findings to carry forward

1. **Trust boundaries are useful and should be kept.** Do not weaken native result ownership, transactional uncertainty semantics, tenant filtering or scoped credential use to improve perceived success.
2. **The diagnosed old failure was a scoping problem, not proof of bad reasoning.** The active code change mitigates known foreign projection; inspect both source revision and live process identity before claiming a regression.
3. **Discovery is an intermediate task requiring its own evaluation.** Lexical search, catalog metadata, optional manifest and selected account all affect recall; catalog visibility is not legal/access permission.
4. **Task completion is wider than runtime final.** Channel/scheduler-specific ledgers do not solve arbitrary multi-tool action recovery. An external receipt may be the only evidence of effect.
5. **Many unknowns are observability questions.** Needed evidence includes sanitized deployed version map; controlled fake connector end-to-end tasks; SDK update tests across boundary conditions; exact provider usage and quiescent vs ambiguous effect sequences. These are proposed investigation inputs, not implemented changes.
6. **Deployment discrepancies can masquerade as agent behavior.** Desktop version bump and CI artifacts do not make a fresh signed installed app or a staged update; standalone bridge senders have their own repository and rollout contract.

## 10. Guide to full evidence

| Document | Why consult it |
|---|---|
| [Current state architecture](COWORK_VERA_ARCHITECTURE.md) | Full stack, architectural accountability, planning, UX, testing, security and scaling. |
| [Agent lifecycle](AGENT_REQUEST_LIFECYCLE.md) | Six sequences with source hooks, including reconnection and tool failures. |
| [SDK integration](LETTA_SDK_INTEGRATION.md) | Installed JS implementation and client/runtime registration distinctions. |
| [Tool and skill architecture](TOOL_AND_SKILL_ARCHITECTURE.md) | Catalog schema, discovery and invocation detail, tool types and examples. |
| [Context and memory architecture](CONTEXT_AND_MEMORY_ARCHITECTURE.md) | Prompt entry points, memory/knowledge lifecycle and evidence gaps. |
| [Agent failure analysis](AGENT_FAILURE_ANALYSIS.md) | Sanitized and classified evidence, actual utility contracts and no-replay boundaries. |
| [Gap register](ARCHITECTURE_GAP_REGISTER.md) | Severity and confidence levels; evidence/experiments to close gaps. |
| [Source index](SOURCE_CODE_INDEX.md) | Precise file and method navigation across both audited trees. |
| [Executive summary](EXECUTIVE_SUMMARY.md) | Concise status and audited test commands. |
