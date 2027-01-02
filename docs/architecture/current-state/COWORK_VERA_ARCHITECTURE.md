# Cowork and Vera: current-state architecture

**Scope:** source, installed packages, isolated tests and available sanitized development evidence, audited 2027-01-02. This is an implementation audit, not a deployment inventory, security penetration test, or design proposal. See the [source index](SOURCE_CODE_INDEX.md) for repository roots and the [handoff](AI_ARCHITECT_HANDOFF.md) for an external-review narrative.

## Evidence and status conventions

| Evidence label | Meaning |
|---|---|
| Confirmed by source code | An audited revision has an execution path, registration, or enforced condition. It does not establish live use. |
| Confirmed by automated test | An identified automated assertion passed, or a dated test receipt is identified separately. Fixtures only establish the behavior they exercised. |
| Confirmed by runtime observation | An installed package, repository head, local log sequence, or other direct observation; its local scope and date matter. |
| Inferred from source code | A consequence of the examined paths, not a verified outcome. |
| Not verified | Missing deployment state, private model request, provider effect, performance evidence, or source of truth. |

**Pinned source:** Cowork `vvolt-ai/letta-cowork@087f60d25e1936c4d2229b9ca890deb8e03bc38d` (app 2.0.13); Vera `vvolt-ai/ai-platform@43846afbb1bc5731dfd877ca63b93a72b593fd25`, service `services/vera-cowork-server`. Both matched authenticated `origin/main` reads. Vera was inspected from a Git archive, not the dirty primary checkout. The standalone WhatsApp submodule remains pinned to `ec7bac5de5f07b55ca5245184908eca7948e18d3`; the newer private bridge patch was not on that SHA. A source commit is not a deployed worker or installer.

**Product status:** “active path” below means wired into ordinary execution at the pinned revision, not measured production adoption. Cowork source and installed local dependencies were inspected. An older local desktop trace demonstrates an actual turn; the entire production fleet, deployed build revisions, live service flags, user-specific catalog and provider connectivity were not sampled.

## 1. Executive architecture overview

Cowork is an Electron desktop client with a React renderer, a privileged main process, a bundled Letta Code App Server, and an Agent SDK integration. A full desktop build can run an agent turn with local machine tools subject to its configured permissions. Vera is the NestJS control and service plane: identity, organizations/sharing, provider connections and agent targeting, connector policy, channels, remote execution, schedules, knowledge and operational data. Cowork Web and the Zoho widget are separate client surfaces for Vera; they are not Electron renderers and do not inherit local desktop tools. [Source: C `src/electron/main/bootstrap.ts`, `main/index.ts`, `preload.cts`; V `src/main.ts`, `src/app.module.ts`; A `services/cowork-web/nginx.conf` and Compose.]

Letta is the backend authority for Letta agents, conversations, runs and memory APIs. Letta Code is the App Server/harness that owns native message execution, native tools, approvals, and the Letta backend protocol. The JS SDK implements client APIs and streaming. Cowork/Vera decide which account/agent/conversation to bind, which tool surface can be exposed, and where it executes. They add transport projection, result ownership checks, brokered connector calls, admission, artifacts and UI state. A tool being visible to the model does not grant authorization. The model normally chooses actions in a tool loop; there is no evidence of universal task decomposition or effect verification by the product. [Source: C `src/electron/libs/runner/sdk/session.ts`, `native-controls.ts`; V `src/providers/letta/letta.provider.ts`, `letta-responder.service.ts`, `src/agent-execution/agent-execution.service.ts`.]

```mermaid
flowchart LR
  U[User]
  subgraph D[Desktop trust boundary]
    R[React renderer and Zustand]
    E[Electron main and IPC broker]
    LC[Bundled Letta Code App Server]
    P[Local files terminal browser and local MCP]
    R -->|restricted preload and IPC| E
    E -->|per-turn SDK WebSocket| LC
    E --> P
    LC --> P
  end
  subgraph V[Vera service trust boundary]
    W[Cowork Web and Zoho entry points]
    API[NestJS auth access registry and responders]
    A[Managed Letta Code App Server workers]
    M[Native tools and MCP runtime]
    Q[Scheduler channel queues and webhook delivery]
    K[Knowledge and observability]
    PG[(PostgreSQL 16 with pgvector)]
    W --> API
    API --> A
    API --> M
    Q --> API
    A --> M
    API --> PG
    K --> PG
    Q --> PG
    API --> K
  end
  subgraph X[Separate execution and provider boundaries]
    L[Selected Letta backend]
    F[Model provider accounts via Letta]
    T[External MCP connectors such as Odoo and Shipment Tracker]
    H[WhatsApp Meta Slack Discord Telegram Zoho Mail]
    N[(Optional governed Neo4j)]
    O[Optional Ollama embeddings and document search]
    REM[Authorized Vera device runner or Letta Remote]
    FM[File Manager for outbound and legacy references]
    L --> F
  end
  U --> R
  U --> W
  U --> H
  H --> Q
  E -->|JWT and account-bound API| API
  LC -->|scoped HTTP relay| API
  A -->|scoped provider transport| L
  API -->|authorized Letta proxy| L
  M --> T
  M --> N
  K --> O
  API --> REM
  M --> FM
```

### Agents and execution targets

- **Personal/organization connection:** Vera resolves a selected Letta connection under the signed-in actor and organization. `AgentRegistryService.discoverLetta`, `bindVerifiedLetta`, `executionTarget`, and `targetForTurn` distinguish registry identity from backend agent ID and provider connection. An agent/conversation in a different account is not interchangeable. `MasterAgentAccessService` exposes separately granted org-agent operations, including creation and memory configuration; this is not a bypass for ordinary users. [V `src/agent-registry/agent-registry.service.ts:65–140,216–314,350–405`; `src/master-agent-access/master-agent-access.service.ts:439,595,1014`.]
- **Provider reality:** `ChannelsModule` registers one `LettaProvider`. `ProviderAdapterRegistry.registerModelTransport` and `ModelToolLoop` exist, and registry methods for OpenAI-style model rows exist, but audited bootstrap does not register an alternate first-party execution adapter. Endpoints/rows are not proof that an agent can run without Letta. Separate desktop worker/integration surfaces are not Vera provider adapters. [V `src/channels/channels.module.ts:107`, `src/providers/provider-adapter-registry.ts:12–56`, `src/agent-registry/agent-registry.service.ts:452,613,622`; C desktop worker surfaces in source index.]
- **Desktop versus server:** desktop main owns its local App Server/IPC and workspace, and can broker Vera tools through authenticated APIs. Server responders run on Vera with managed worker state and separately scoped tools. Letta Remote and Vera device execution depend on an authorized, reachable target; they are not fallback principals or mounts of the caller’s disk. Model availability is connection-scoped; no static production model list was established. [V `src/letta-bridge/remote-computer.service.ts`, `src/remote-environments/`; C `src/electron/services/remote-access/`, `src/ui/features/chat/components/PromptInput/ComputerPicker.tsx`.]

## 2. Technology stack and deployment

| Component | Audited version or pin | Location and purpose |
|---|---|---|
| Cowork Electron | App 2.0.13, Electron **45.8.2** (installed) | Desktop shell, main process, sandboxed renderer and privileged IPC. |
| Desktop renderer/tooling | React/React DOM **19.3.1**, Zustand **5.1.1**, Vite **8.4.6**, TypeScript **6.0.3**, Playwright **1.66.1** (installed) | UI, state, build system and browser tooling. CI uses Node major **24** and Bun **1.3.9**; observed shell Node **23.10.0** is not the Electron embedded version or deployment runtime. |
| Cowork native agent packages | Code **0.34.140**, SDK **0.8.132** (installed and pinned); WS **8.23.4**; MCP SDK **1.32.2** | Local App Server, typed SDK stream, MCP and loopback transport. |
| Vera API | NestJS Core/Express **11.2.15**, TypeScript **6.0.3**, class-validator **0.15.1**, Node **22.23.4** Docker pin | Service ingress, DTO validation and orchestration. Liveness/version of a deployed instance not read. |
| Vera managed workers | Code **0.34.139**, SDK **0.8.131** (lockfile and isolated fixture); WS **8.23.4**, MCP SDK **1.32.3** | Server App Server and broker. Primary developer checkout packages were **0.34.134/0.8.128**, not the pinned source's dependencies. |
| Authentication | Nest JWT **11.0.2**, Passport JWT **4.0.1** (Vera lockfile) | Bearer session verification and subsequent user/organization/grant claims. Scoped service/bridge credentials are separate from interactive user sessions. |
| App persistence | TypeORM **1.1.4**, Nest TypeORM **11.0.3**, `pg` **8.23.1**; `pgvector/pgvector:pg16` | Server PostgreSQL for accounts/config, connector catalogs, channel routing, jobs, knowledge, events and artifacts metadata. Automatic schema synchronization is configurable; default is false. |
| Letta backend | Optional Compose image `letta/letta:latest`, also configurable user/org Letta connections | API stores Letta objects and mediates model use. Exact backend build/model provider inventory and backend database topology were not verified. Mutable image tags are not version observations. |
| Retrieval extensions | `neo4j-driver` **6.3.2**, configurable Neo4j image default `neo4j:2026.06.0`; Ollama digest-pinned default image and `embeddinggemma:300m` | Governed graph is not the primary knowledge DB. Ollama embedding bootstrap and DocMD Search are profile-gated. Vera's inspected knowledge vector path uses deterministic lexical-hash vectors, not the configured Ollama model. Production indexing/availability and actual model digest were not queried. |
| Cowork Web | React **19.3.1**, Vite **8.4.0**, TypeScript **7.0.2**, build Node **24.22.3**, Nginx **1.30.8** | Browser UI and request routing; distinct from Electron. |
| Channels | Baileys **7.0.0-rc14** on Vera, Discord.js **14.29.0**, Slack Bolt **5.2.1** (Vera lockfile); standalone bridge pinned separately | In-process providers and authenticated standalone WhatsApp intake/delivery. Telegram and Meta use their HTTP APIs; Zoho mailbox and widget are separate routes. |
| Background execution | Postgres entity-backed Vera schedules, audit/job and delivery tables; in-process timers, queues, connection pools and local Electron scheduler | No Redis cache/queue dependency in the audited core app manifests/Compose. This does not rule out external infrastructure outside the repository. |
| External services | Configured MCP servers, Neo4j MCP (Node **20** Compose wrapper), optional Discord MCP image, ngrok, Zoho mail reader, Dropbox service, File Manager, transcription worker, Odoo-assistant services | Services may be bootable or separately configured, not proof that the ordinary chat tool route uses them. Odoo user work in the current policy uses the configured MCP connector, not retired legacy mounts. |

**Evidence:** C `package.json`, `bun.lock`, installed `node_modules/*/package.json`, `.github/workflows/build.yml`; V `package.json`, `package-lock.json`, `Dockerfile`, `src/app.module.ts:327–386`; A `docker-compose.yml:1–67,104–274,370–522`, `services/cowork-web/{package-lock.json,Dockerfile}` and `.gitmodules`. Do not use the sample environment as proof of a provider being enabled. Standard forms of authentication and checksum verification are not substitutes for application-level authorization.

## 3–10 and 14. Detailed architecture chapters

| Requested coverage | Primary chapter |
|---|---|
| Request lifecycle, six sequence diagrams, mixed local/server tools and recovery | [Agent request lifecycle](AGENT_REQUEST_LIFECYCLE.md) |
| SDK versions, WsSession, registration, prompt/turn boundaries, run ownership | [Letta SDK integration](LETTA_SDK_INTEGRATION.md) |
| Native and local tools, catalog, capability manifest, discovery, invocation, skills | [Tool and skill architecture](TOOL_AND_SKILL_ARCHITECTURE.md) |
| Prompt hierarchy, context construction, retrieval, memory reads/writes and evidence limits | [Context and memory architecture](CONTEXT_AND_MEMORY_ARCHITECTURE.md) |

**Representative Odoo scenario is a source walkthrough, not a live case.** An authorized connector can read invoices with server-held credentials; a desktop turn can receive bounded results and write a report only through an enabled local tool with an authorized destination. A Vera-only turn cannot assume it can write a local path on the human’s computer. It can return an authenticated artifact or use a separately authorized explicit device transfer. No real invoices, reports, or side effects were created for this audit.

## 11. Planning, state, and asynchronous execution

| Mechanism | Current role and state |
|---|---|
| Ordinary task understanding | Prompt/model handles intent classification, decomposition, next-tool choice and most completion judgment. Envelope parsing and admission code enforce request shape, actor, target and limits; they do not prove the model understood a goal. |
| Plan mode and approvals | Desktop renderer has plan UI and runner propagates plan-state changes. Vera has plan-mode and approval tooling; plan-mode is scoped interaction state, not a transactional workflow engine. Approval events have execution IDs/leases; browser notices are not proof of it being safe or completed. |
| Native children and delegated work | Managed App Server child handling binds child identity/grants under a parent using explicit ownership. Desktop pool and Vera subagent services contain real containment, cancellation/observability paths; not all providers/channels expose the same tools. A parallel subagent is not a transaction; parent cancellation does not imply every external effect stopped. |
| Schedules | `SchedulerService.runDueServerTasks` and `executeServerTask` manage server turns and run rows. Desktop has a separate local scheduler. Scheduler target and state are persisted; the model’s conversational to-do list is not the schedule ledger. Server due-run concurrency cap is **2** in this source, not a platform load limit. |
| Webhook actions | Typed inbound webhook delivery entities, worker service and processing modes exist (`direct`, `jev`, `agent_flow` in creation code). Lease/routing/admission are distinct from effects; after ambiguous execution, callers should inspect the receipt rather than automatically replaying. |
| Channel async jobs | Standalone WhatsApp has durable inbound jobs with idempotent enqueue, leases, delivery status and stop/epoch handling. New worker consumes private media persisted for job lifetime; the pinned standalone sender still uses legacy URLs. During a mixed rollout old workers may claim newer jobs, so do not claim an end-to-end private rollout from the server commit alone. |
| Interruption | Native Stop attempts verified cancellation/settlement; if unproven, the runtime can retain uncertainty, block or quarantine successor work. Stop is not rollback. Arbitrary completed actions during a mixed-tool task are not universally journaled with resumable checkpoints and external receipts. |

**Source:** C `src/electron/libs/runner/index.ts:130–150`, `src/electron/services/letta-runtime/desktop-app-server-pool.ts:66–130,175–308`, `src/electron/services/scheduler/`, `src/ui/features/chat/components/PlanModePanel.tsx`; V `src/letta-runtime/{plan-mode,subagents}/`, `src/scheduler/scheduler.service.ts:67,449–470,640–777,953–1160`, `src/scheduler/scheduler-webhook.service.ts`, `src/letta-bridge/whatsapp-bridge-async-job.service.ts`.

## 12–13. Recovery and completion

Runtime terminal, tool receipt, external side effect, artifact existence, UI rendering and user acceptance are different states. A provider error or ambiguous timeout is not evidence of rejection or successful cancellation; an approval failure is not evidence its side effect was rolled back. Tool-level typed envelopes and safe diagnostics preserve useful classifications without inventing conclusions. Approval/request IDs and durable queues have narrower deduplication semantics than arbitrary connector actions. Model output is not a universal acceptance test. [V `src/common/tool-error-feedback.ts:33–151`, `src/mcp/mcp-runtime.service.ts`, `src/letta-runtime/latest-request-coordinator.ts`; C `src/electron/libs/runner/sdk/native-controls.ts`, `src/electron/services/client-tools/tool-error-details.ts`.] See [failure analysis](AGENT_FAILURE_ANALYSIS.md) for actual traces and failure classifications.

- **Provider or WebSocket loss:** app distinguishes disconnect, cancellation and settled output. Pooled worker, fresh connection, and history synchronization are separate concepts. No generic automatic replay after ambiguous effects should be inferred; older and newer Code package behavior differs. [SDK chapter](LETTA_SDK_INTEGRATION.md).
- **Discovery or connector failure:** an empty query can mean no matching visible tool, not unavailable server; connector identity, schema and live access still gate execution. Safe failures guide retry only when justified. Business receipt/status should be consulted before retrying a possibly accepted action. [Tool chapter](TOOL_AND_SKILL_ARCHITECTURE.md).
- **Artifacts:** runtime supports file/response attachment markers and scoped artifact storage/downloads. A completed artifact write can be evidenced by a record/readback or local path stat if supported; `assistantText`, ANSI markers and “uploaded” are not independent verification that a user received it. [V `src/letta-runtime/response-attachments.ts`, `src/vera-mcp/vera-mcp-artifact.service.ts:77–169`, `src/vera-mcp/vera-mcp.controller.ts:85–102`, `src/sandbox/sandbox.entities.ts:63`.]
- **Email and ERP:** distinguish draft creation from send; draft-only is governed policy, not a universal assertion about every external integration. Audit did not send mail or write Odoo. A connector’s reported success must be distinguished from a separate provider readback. A universal validator for arbitrary connector output/business acceptance was not found in `AgentExecutionService` or the desktop SDK completion path.

## 15. Interaction and UI truth

| Surface | Implementation and limits |
|---|---|
| Composer and conversations | `PromptInput.handleSubmit` and chat workspace resolve user selections; queued messages, model/computer picker, attachments and slash suggestions are explicit UI features. Operations must not assume a conversation ID is interchangeable between accounts/agents. |
| Live output | Timeline, AssistantMessage, ToolBlocks, TurnProgress and WorkerActivityPanel display shaped events. ReasoningBlock is an activity presentation surface; this audit neither captures nor reproduces private reasoning. UI timing/progress labels are not proof of effects. |
| Pause/correction/resume | Stop/permission UI can interrupt active work; a new user instruction can alter subsequent behavior. Persistent chat history is not proof of arbitrary task resumption from the exact completed step. A failed final scope check can occur after underlying work emitted a terminal event. |
| Approval experience | `ChatWorkspace` renders permission requests; UI forwards a tool-use ID/result via the scoped IPC path. Correct task completion depends on the matching live runtime request, not on whether a modal disappeared. |
| Voice and collaboration | VoiceMode, dictation hooks/worker, local Whisper preparation and playback handlers exist. Channel audio transcription is separate. Live-discussion code exists alongside desktop tool UI; presence alone is not evidence every agent/edition or deployed surface supports it. |
| Artifacts and previews | Inline images, attachment previews, project explorer, browser/activity panel and downloaded files have distinct origins. No general file-delivery or user-visible preview guarantee exists for every connector payload. |

**Source:** C `src/ui/features/chat/components/PromptInput/index.tsx:257–338`, `components/ChatWorkspace.tsx:310–333`, `components/{ChatTimeline,AssistantMessage,ReasoningBlock,ToolBlocks,TurnProgress,WorkerActivityPanel,VoiceMode,InlineChatImages,ProjectExplorerPanel}.tsx`, `src/ui/features/activity/components/`, `src/electron/services/{voice,live-discussion}/`.

## 16. Observability and evidence available for reconstruction

- **Desktop:** performance milestones use a per-run trace, plus native runtime logs and renderer lifecycle/approval state. The supplied development trace shows input, idle, terminal, and result-ownership rejection. It does not contain authenticated joins to a provider receipt or a full sanitized wire/model trace. [C SDK `startup-timing.ts`, native controls and session; [failure analysis](AGENT_FAILURE_ANALYSIS.md).]
- **Vera:** `OperationalTelemetryService` defaults **off** unless configured; the constructor defaults to queue **10,000**, batch **100**, flush interval **1,000 ms**, HTTP success sample rate **0.1**. The class buffers ordinary operational records; application shutdown flushes as designed, while abrupt loss and sampling can make evidence incomplete. `persistToolDiagnostic` has an explicit receipt distinction (`recorded`, `not_recorded`, `unconfirmed`). `OperationalLogEvent` has nullable request/trace/agent/conversation/principal fields, not universal writes for every model invocation/tool/artifact. The event catalog sets retention by type (examples **14/90/365 days**); retention service operates on registered events, not on all logs or provider memory. [V `src/observability/operational-telemetry.service.ts:70–111,125,201,227`, `entities/operational-log-event.entity.ts:15–74`, `operational-event.catalog.ts`, `observability-retention.service.ts`.]
- **Usage:** Cowork renders provider-reported token counts from recent runs and explicitly notes incomplete results. This is not a prompt token breakdown, complete model-call trace, or cost ledger. No measured end-to-end task cost or fully joined run→tool→artifact dataset was available. [C `src/ui/features/activity/components/ConversationUsage.tsx:4–40`.]

| Correlation | What can be reconstructed |
|---|---|
| User / org / agent / conversation | Server entities and logs have selected IDs; nullable and scope-sensitive. Desktop has account-bound session identity, but a portable console trace is not necessarily globally joinable. |
| Turn / run / SDK | Native input/run/terminal state is tracked for ownership; sanitized trace tells order and duration without revealing foreign run IDs. |
| Model invocation / provider effect | Not generally observable from offered logs; no complete dispatched prompt or cross-provider effect chain. |
| Tool / result / external effect | Tool-specific IDs and safe diagnostics sometimes join calls and results. Business effect requires a provider receipt or readback, often absent. |
| Task / artifact / acceptance | Schedules and WhatsApp use specific persistent job IDs; artifacts may get IDs. No general link across every multi-step chat and final user acceptance. |

## 17. Testing and evaluation

Source contains unit and integration suites, synthetic backend/WebSocket/App Server protocol tests, browser fixtures, and selected packaged CI smokes. Coverage includes session ownership and replay/cancel, permissions, native approvals, context boundaries, MCP schema/search/authorization, artifact ingestion, memory and webhook queues. Sources: C `.github/workflows/build.yml:29–70,75–122,131–185`; `test/{desktop-sdk-lifecycle,desktop-sdk-native,desktop-app-server-pool,local-mcp,runtime-context-isolation,permission-handler}.test.mjs` and skills tests; V `package.json` test scripts, Jest specs, and `test/{agent-sdk-smoke,agent-sdk-native-approval,agent-sdk-memory,application-startup.integration,scheduler-webhook.integration,sandbox.integration}.mjs`.

For results actually obtained, see [Executive summary](EXECUTIVE_SUMMARY.md#validation). Targeted tests prove contract examples, not fleet-level reliability. No audited dataset quantified end-to-end task success, recall, selection accuracy, false capability denials, argument failure rate, repeated context cost, false completion rate, intervention rate or cost per task. Fixture assertions cover individual behaviors but are not measurements of those rates. No load benchmark or latency percentile can be derived from one development trace.

## 18. Security and authorization

| Boundary | Code-enforced controls | What is not implied |
|---|---|---|
| Renderer → Electron main | Restricted preload and sandbox/context isolation, IPC sender validation, explicit action handlers and guarded permission routing. | Page text/chat content grants no filesystem, terminal or connector access. |
| User → Vera | JWT plus scope/role/membership checks and DTO validation; account/agent/conversation bindings are verified; separate controls for share/owner/system operations. | A user having a role or seeing a listing does not authorize a tool write. |
| Runtime → connector | Broker resolves exact namespace/account, permissions, schemas and current credentials. Secret storage and path-specific resolution are separate from what the model sees. | A textual tool name or result cannot grant access. Prompt injection defenses are not a proof that a model will make the right choice among authorized actions. |
| Native workers and remote devices | Scoped process/lease/network boundaries, per-target selection, established connection/identity, and owned run controls. | Engine or remote failures cannot silently authorize a different backend, computer or principal. |
| Artifact/file/memory | Scoped protected Vera artifacts and separate File Manager publishing, authenticated memory/graph/knowledge paths, workspace and local execution permission modes. | Public/link-accessible artifacts are not private MCP artifacts. Multi-tenant code tests are not a production credential or retention audit. |

**Source:** C `src/electron/main/window.ts`, `src/electron/preload.cts`, `src/electron/ipc/`, `src/electron/api/client/runtime-secret-keychain.ts`, `src/electron/services/chat-browser.ts:96–130`; V `src/auth/{guards,strategies}/`, `src/access/access.service.ts`, `src/agent-execution/agent-target.service.ts`, `src/mcp/mcp-runtime.service.ts`, `src/agent-secrets/agent-secrets.service.ts`, `src/vera-mcp/vera-mcp-artifact.service.ts`, `src/neo4j-mcp/`. Security findings are defensive engineering observations only; no exploit reproduction or live permission probing was performed.

## 19. Performance and scalability

- Electron pools App Server processes by scoped configuration, not by unbounded user count; per-turn sockets and released scope bookkeeping are distinct. `MAX_RELEASED_SCOPES=64` is a history bound, not concurrency capacity. Vera `SdkWorkerPool` defaults max **32** workers (config range 1–64), idle **0 ms** default (range 0–900,000); neither number is a proven throughput/SLA. Desktop local MCP limits configurations to **12** and sets a **15 s** request timeout in its session service. [C `desktop-app-server-pool.ts:34,175–308`, `local-mcp/{settings,session}.ts:30,66`; V `src/letta-runtime/agent-sdk/worker-pool.ts:146–238,505–516`.]
- Server queues, Postgres indexes and bounded pages reduce unbounded work; connector discovery remains catalog-dependent and scoped. One worker-per-run, local vs remote eligibility, endpoint provider latencies and database contention affect concurrency. No measured active-agent/connection capacity. [V `src/mcp/mcp-discovery-search.ts`, `src/scheduler/scheduler.service.ts:67,730–775`, WhatsApp job entities and service.]
- Inbound channel media limits are explicit (current combined in-process byte limit **20 MiB**; constrained PDF rendering and text extraction). Standalone jobs avoid materializing media in status/candidate scans and remove it in terminal updates. This reduces payload load but does not establish backup erasure or sustainable queue throughput. [V `src/channels/inbound-attachment.ts`, `src/channels/attachment-model-ingestion.ts`, `src/channels/channel-runtime.manager.ts:2453–2549`, `src/letta-bridge/whatsapp-bridge-async-job.service.ts`.]
- Long conversations depend on Letta/backend compaction and rendered/history pagination; a schema manifest or tool result budget is not the exact model context size. Cross-account caching must preserve principal and lease boundaries. No latency, cache-hit or per-model context distribution measured. [Context chapter](CONTEXT_AND_MEMORY_ARCHITECTURE.md).

## 20–22. Failures, gaps and requests for evidence

- [Agent failure analysis](AGENT_FAILURE_ANALYSIS.md): observed vs synthetic cases, trace evidence, mitigation and remaining uncertainty.
- [Architecture gap register](ARCHITECTURE_GAP_REGISTER.md): findings with severity/confidence and measurements needed next.
- [External architect handoff](AI_ARCHITECT_HANDOFF.md): consolidated architecture and review checklist; proposed experiments are not implemented features.

### Functional status quick reference

| Classification | Examples |
|---|---|
| Implemented and wired | Desktop native SDK, Vera Letta adapter, authenticated broker, desktop and server scheduler paths, scoped artifacts, native stream and permission UI. |
| Implemented but configuration-gated | Operational telemetry defaults off; embeddings/DocMD Compose profiles gated; connector/graph/remote features require explicit scope and availability. |
| Partial | Provider-neutral interfaces plus generalized model loop, but no alternate Vera runtime adapter bootstrapped; standalone bridge sender is not updated to the server’s new private multipart endpoint at the pinned Git link; plugin marketplace inventory does not implement artifact installation. |
| Legacy | Older inbound attachment references remain readable, compatibility `ProviderRouterService` re-export, existing legacy channel services and previously retired Odoo routes are not proof of active execution. |
| Experimental or limited evidence | Live discussion and alternate/worker surfaces have specific source/UI paths; use and completion cannot be generalized to all channel or model routes. |
| Planned/unimplemented in audit scope | Universal cross-tool resumable task ledger, task-wide effect reconciliation, continuous end-to-end evaluation and model-context/cost tracing were not found; the audit does not assert a roadmap commitment. |
| Not verified | Production flags, deployed binary/container mix, live access for a particular connector, complete user prompt or provider request, numeric load or task-success statistics. |
