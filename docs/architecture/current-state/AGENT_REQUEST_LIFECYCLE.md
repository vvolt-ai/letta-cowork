# Agent request lifecycle — Cowork and Vera

Scope: Cowork `087f60d`, Vera `ai-platform` `43846af`; `C:` is relative to Cowork, `V:` relative to `services/vera-cowork-server` in ai-platform. Flows reconstructed from reachable code paths, not from fabricated production recordings.

## Representative task and correlation boundaries

**Example:** “Find all unpaid customer invoices from Odoo, create a report and save it to my local computer.” This is an architectural walkthrough, **not** a successful live Odoo task. No real invoice, connector credentials, or customer information is used. A configured, enabled and accessible Odoo MCP connector, exact discovered read schemas, and an authorized desktop filesystem destination are preconditions. Tool catalog labels are not credentials or business permission. A connector can legitimately be missing, hidden, read-limited, or return a partial page. Nothing in this path turns `all unpaid` into a guaranteed, complete report independently of the agent's interpretation, query scope, pagination and artifact checks.

Four identities recur: (1) Vera actor and organization/credential scope; (2) provider agent and canonical Letta conversation ID; (3) UI request/turn identity and SDK client turn / runtime run IDs; (4) one exact tool call and any provider-side business object/file receipt. Passing a check at one layer is not proof about the other layers. A host lease, `send()` receipt, assistant draft, final SDK result, and an externally verified report are different states.

## From submit to final result — source map

| Step | Reachable implementation | Boundary / evidence |
|---|---|---|
| 1. Submit | `C:src/ui/features/chat/components/PromptInput/hooks/usePromptActions.ts:101–124,188–216` constructs `session.start` / `session.continue` with user text, target/model/connection, selected computer, policy and request metadata. | Submitted fields are requested routing, not the trusted actor. |
| 2. Renderer → main | `C:src/ui/hooks/useIPC.ts:28+` requires desktop transport for send; `src/electron/preload.cts:19,33` exposes event send/receive; `src/electron/ipc/handlers/session/index.ts:73+` dispatches. `handleStartSession` around `session-creation.ts:76–122` opens a fresh turn, `handleContinueSession` in `session-resumption.ts:30–78,161+` validates the ID, admits the send and queues continuations per conversation. | A queued turn can be canceled before dispatch. The renderer cannot use a local process or filesystem by itself. |
| 3. Auth and session scope | `C:src/electron/libs/runner/session-manager.ts:42–55`; `sdk/session.ts:134–158,488–543`; `provider-session.ts:initializeOnce`. Electron snapshots trusted account/provider configuration; managed route asks Vera registry; changes in actor/binding cause rejection. Vera `McpController` authenticates with `AuthGuard('jwt')`; current user is supplied by authentication, not model JSON. | Current local account, provider credential, Odoo connector credential, and remote-device lease are distinct. |
| 4. Agent | `C:session-manager.ts:55–86` selects/validates explicit or allowed scoped agent; managed native route uses registry identity and revision. `V:providers/letta/letta-responder.service.ts:1769–1815,1934–1979` additionally binds channel/managed credential authority. | No silent fallback to another account/agent for a rejected resume. |
| 5. Conversation | `C:sdk/session.ts:545–570` creates via `conversations.create` when needed or reads existing canonical owner; `session-manager.ts:initializeSession` requires canonical agent and conversation and gives them back via `onSessionUpdate`. `V:letta-runtime/agent-sdk/vera-tool-host.ts:322–405` and `providers/letta/letta-responder.service.ts:1514+` resolve hosted/native/channel mappings. | UI pending ID and channel aliases must not serve as a tool authorization identity. |
| 6. Construct input | `C:src/electron/libs/runner/index.ts:184–190` picks text or multimodal content; `sdk/session.ts:1234–1272` adds metadata/reminders and queues input. `V:providers/letta/letta-responder.service.ts:778,1090,2058–2073` builds a hosted prompt and sends text/images with explicit message roles when authorized. | Hosted special system-role path sends only the explicit system instruction, not retrieved/channel text as system. |
| 7. System/prompt | `C:sdk/session.ts:1246–1265` calls `buildSessionCapabilitiesReminder` / plan reminders. `V:letta-runtime/agent-sdk/vera-tool-host.ts:488–569` builds per-message host context. Agent persona/system and history are state on Letta/Code side. | Product input wrappers are not the complete provider system prompt. |
| 8. Memory inclusion | `C:sdk/session.ts:917–981` verifies native MemFS then attaches status/notices; `V:letta-runtime/agent-sdk/worker-pool.ts:32–39,119–125`, `agent-sdk/sdk-session.ts` and `vera-tool-host.ts` scope hosted memory. Letta resolves provider-owned memory/history. | Checkout present, synced, and compiled context fresh are separate evidence states. |
| 9. Capability awareness | `C:sdk/session.ts:585–589,653–668` computes desktop hints and queries actor-scoped Vera hints where applicable. `V:vera-tool-host.ts:408–482,488–569` sets tool context and `agent-sdk/sdk-session.ts:270–304` assembles alias/tool metadata. | Hints are advertizing/routing information, not a claim of actual tool access. |
| 10. Tool registration | `C:sdk/session.ts:590–613,808–820` submits aliased group in SDK resume. `V:letta-runtime/agent-sdk/sdk-session.ts:276–304,411–436` does the hosted equivalent, with selected native set and fixed host wrappers. | Native per-session registration does not promote discovered connector definitions into callable native tools. |
| 11. Skill discovery | `C:sdk/session.ts:807–820,984` passes native-auto defaults or restricted `skillSources:[]` and exposes product skill definitions when admitted; `Skill` / `list_skills` read on demand on their own path. | Skill contents guide calls; they do not grant tools, credentials or model autonomy. |
| 12. First model invocation | `C:src/electron/libs/runner/index.ts:184–190`; `sdk/session.ts:1226–1272`; V hosted `AgentSdkSession.send` (`sdk-session.ts:573+`). SDK compiled `RemoteClientSessionCore.send` (`dist/index.js:14379–14411`) tracks an OTID/runtime turn and calls the controller; Code runs the model loop. | Input queued is not model completion; exact provider invocation bodies are not observable from these APIs. |
| 13. Connector discovery | Desktop `VeraMcpListTools` → `C:src/electron/services/client-tools/runners/veraMcp.ts:79–137` → `src/electron/api/endpoints/mcp.ts:186–199` → V `McpController.fetchVisibleTools(:69)` → `McpRuntimeService.fetchToolsForRuntimeScope(:502)`. Hosted tools use `McpFetchTools` through `VeraToolHost`. | Catalog results are bounded, scope filtered and can require exact connector selection. No result is not automatically a denial. |
| 14. Tool selection | Code/LLM selects an SDK callback (`VeraMcpCallTool`, hosted `McpInvokeTool`, native tool, or desktop `DesktopCallTool` with exact name/schema). `C:sdk/tool-catalog.ts:84–141` validates the current definition; `V:src/mcp/mcp-runtime.service.ts:696+` re-resolves target. | No deterministic invoice-query planner or enforced `all`-result predicate evidenced. |
| 15. Execute | Desktop `DesktopSdkSession.executeTool(:1024+)` resolves alias, verifies scope/liveness, validates input, applies plan and `createCanUseToolHandler`, and dispatches via scheduler to `runClientTool`. Vera caller `McpController.invokeVisibleTool(:88)` / `McpRuntimeService.invokeToolForRuntimeScope(:696+)` resolves live principals/schema/credentials and invokes `client.callTool` (`mcp-runtime.service.ts:170–172`). | Mutations would require applicable permissions/approval; read-only example does not authorize them. Local file tools are governed independently. |
| 16. Tool result | SDK external-tool response returns through owned socket; result typed envelope may include text/images (`V:letta-runtime/agent-sdk/sdk-session.ts`, image validation) or server structured content/attachment refs (`mcp-runtime.service.ts:985+`). Desktop and hosted wrappers format/redact results and return error status. | Transport success and an inner tool/provider failure can coexist. A large or bounded textual result is not proof of upstream exhaustiveness. |
| 17. Subsequent model calls | Code consumes tool result and continues its model loop; SDK accumulates `stream_delta`, tool events, native status and final result. Product bounds some child and hosted execution; it does not reconstruct every model request. | The user can see streamed progress but not all runtime/provider internals. |
| 18. Artifact generation | In a local run the model may serialize rows itself and use an authorized local file tool (e.g. admitted `Write` or another appropriate supported tool); the Report example does not require a built-in invoice report engine. Cloud/server-generated outputs can be owner-scoped files/response attachments via their own path (`V:src/vera-mcp/vera-mcp-artifact.service.ts`, response attachments); browser links and local files are not interchangeable. | Model-written final text is not a validated artifact. |
| 19. Local file save | `C:sdk/session.ts:1024–1115` + `services/client-tools/index.ts` execute a Cowork-owned callback in Electron with scoped CWD, permissions and cancellation, or Code native local tool writes on that same selected host. A server-only model run has no implicit path to the human's laptop. | Prefer authorized explicit save/transfer and verify created file/path/content. No claim that every path/format is available. |
| 20. Final | `C:sdk/session.ts:1344–1375` validates SDK result scope, cleans output and publishes correlated stream events. Hosted `AgentSdkSession` feeds `LettaResponderService` which returns/persists declared response; a Stop/error can still leave earlier tool effects. | SDK completion proves stream/result ownership where verified, not the accounting report's validity. |
| 21. Streaming UI | `C:src/electron/libs/runner/index.ts:210–259`, `ipc/handlers/session/session-creation.ts:64,119–122`; renderer `useAppStore.ts:1312,1529,1837` handles admission, message and prompt. Hosted HTTP route `V:letta-bridge/letta-bridge.controller.ts:286–325` streams through its own delivery observer rather than renderer's native SDK socket. | Permission states and per-turn correlation guard against old completion overriding active UI state. |
| 22. Persistence / reconcile | `C:ipc/handlers/session/history-handler.ts:34–125` reads paged provider history under the selected connection and emits `session.history`; `src/ui/utils/conversation.ts:104` and `store/useAppStore.ts:1250` merge history with live messages. `V:providers/letta/letta-responder.service.ts:689+,1514+` scopes hosted channel mappings/content retention. | Reopened history does not restore an interrupted Electron process, a pending MCP call, or a committed business operation's receipt by itself. |

All flow steps above are **Confirmed by source code** as routes/capabilities; executing the multi-tool example and claiming complete Odoo coverage remain **Not verified**. `session-manager.ts`, `sdk/session.ts`, and other short C paths in the table resolve under `src/electron/libs/runner/` unless another directory is shown.

## Sequence 1 — simple conversational request (native Electron path)

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Cowork Renderer
  participant IPC as Preload and Main
  participant S as DesktopSdkSession
  participant Code as Local Code App Server
  participant L as Letta and model route
  U->>UI: Submit prompt
  UI->>IPC: session.start or session.continue
  IPC->>S: runLetta, authorize scope, admit turn
  S->>L: Create or retrieve provider conversation
  S->>Code: SDK resume with canonical ID and tools
  Code-->>S: Ready with bound identity
  S->>Code: send prompt and scoped reminders
  Code->>L: Execute native model turn
  L-->>Code: Assistant events and terminal result
  Code-->>S: Stream with run evidence
  S-->>IPC: Correlated events after boundary checks
  IPC-->>UI: Render messages and final status
  UI->>IPC: Reload conversation history when needed
  IPC->>L: Read paged history for bound connection
  L-->>UI: Through main, merge authoritative history
```

Entry anchors: C:`usePromptActions.ts`, `session-manager.ts`, `sdk/session.ts:519–573,808–820,1226–1404`, `history-handler.ts`. This is not an illustration of Electron making its own raw model API request.

## Sequence 2 — server-side MCP execution during a Vera-hosted turn

```mermaid
sequenceDiagram
  participant I as Vera channel or HTTP ingress
  participant E as AgentExecutionService
  participant H as LettaResponderService and VeraToolHost
  participant Code as Server Code SDK runtime
  participant M as McpRuntimeService
  participant X as Configured MCP server
  I->>E: Authorized turn with channel or user scope
  E->>H: Resolve provider adapter and bound execution
  H->>Code: Resume canonical chat and register scoped tools
  Code->>H: McpFetchTools with search and selection
  H->>M: Discover within live actor scope
  M-->>Code: Through hosted callback, definitions only
  Code->>H: McpInvokeTool with exact name and arguments
  H->>M: Validate scope, schema and target
  M->>X: MCP call with server-resolved credential
  X-->>M: Result or provider error
  M-->>Code: Through hosted callback, bounded result
  Code-->>H: Assistant and terminal SDK events
  H-->>I: Response events or channel delivery outcome
```

Anchors: V:`letta-bridge/letta-bridge.controller.ts:285–325,353–433`, `agent-execution/agent-execution.service.ts:61+`, `providers/letta/letta-responder.service.ts:1974–2073`, `letta-runtime/agent-sdk/vera-tool-host.ts:408–482`, `mcp/mcp-runtime.service.ts:502,696`. This differs from desktop calling the Vera connector API during a native turn: the MCP credential remains on the server in both cases, but the model/Code execution location changes.

## Sequence 3 — Electron tool execution with permission boundary

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Cowork Renderer
  participant S as DesktopSdkSession
  participant Code as Local Code SDK runtime
  participant T as Electron tool executor
  participant FS as Selected local filesystem
  Code->>S: Client callback with tool call ID, alias and input
  S->>S: Resolve exact live schema and check plan and scope
  opt User approval required
    S-->>UI: permission.request
    UI->>U: Render tool and arguments
    U-->>UI: Allow or deny
    UI-->>S: Correlated decision
  end
  alt Authorized
    S->>T: Dispatch validated operation and cancellation signal
    T->>FS: Read or write permitted path
    FS-->>T: Result
    T-->>S: Result metadata or error
  else Denied or stale input
    S->>S: Fail without executor dispatch
  end
  S-->>Code: Return tool result under owning call
```

C:`src/electron/libs/runner/permission-handler.ts:73–132`, `sdk/session.ts:984–1115`, `sdk/tool-scheduler.ts`, `services/client-tools/index.ts`. Code-native tools use a distinct native approval callback; not all calls have a human prompt under all modes.

## Sequence 4 — mixed Odoo and local report task

```mermaid
sequenceDiagram
  actor U as User
  participant Code as Local Code Model Loop
  participant S as Cowork Main Tools
  participant V as Vera HTTP and MCP Runtime
  participant O as Authorized Odoo MCP Connector
  participant F as Local Workspace
  U->>Code: Through Cowork, request invoice report
  Code->>S: VeraMcpListTools with connector intent
  S->>V: Authenticated catalog query
  V-->>Code: Through main, authorized tool schema or ambiguity
  loop Only while query scope and pagination are valid
    Code->>S: VeraMcpCallTool with exact read fields and page
    S->>V: Scoped connector invocation
    V->>O: Read via configured connector
    O-->>Code: Through Vera and main, bounded results
  end
  Code->>S: Request authorized local file write
  S->>F: Save report in selected workspace
  F-->>Code: Through main, write result
  opt Agent/UI requests verification
    Code->>S: Inspect saved file path and content
    S->>F: Authorized read-back
  end
  Code-->>U: Through Cowork, report path and any limitations
```

No separate orchestrator automatically joins the two halves. The same model turn sees the connector result and can call the local executor. For configured connector errors or permissions, do not substitute a raw API, alternate user, or retired Odoo path. A CSV or another supported format depends on what tool is admitted and what the user requested.

## Sequence 5 — failed tool / uncertain effect

```mermaid
sequenceDiagram
  participant Code as Native Code Runtime
  participant T as Product Tool Callback
  participant M as Vera MCP Runtime
  participant X as External Provider
  participant U as User UI
  Code->>T: Call exact discovered tool
  T->>M: Invoke in current scope
  alt Denied or invalid arguments before dispatch
    M-->>T: Safe diagnostic, not executed
    T-->>Code: Error and correction context
  else Provider rejects or transport fails after dispatch
    M->>X: MCP request
    X--xM: Timeout, disconnect or error result
    M-->>T: Bounded diagnostic with execution status
    T-->>Code: Tool failure, outcome may be unknown
  end
  Code-->>U: Error or partial result
  opt Prior side effect uncertain and an authorized receipt exists
    Code->>M: Separate read-only reconciliation
  end
```

`V:src/common/tool-error-feedback.ts` defines `SafeToolDiagnostic`, `SafeToolFailure`, `toolErrorDiagnostic`; `mcp-runtime.service.ts:823–825,967–986` records normalized invocation failures and distinguishes provider errors/result processing. `C:src/electron/libs/runner/index.ts:266–302` maps runner errors to the scoped UI. A fresh model attempt is not a transaction rollback, retry guarantee or permission to duplicate actions. A previously observed terminal stream with rejected result scope establishes neither that the external operation failed nor that it completed; see [failure analysis](AGENT_FAILURE_ANALYSIS.md).

## Sequence 6 — disconnect and later continuation

```mermaid
sequenceDiagram
  actor U as User
  participant UI as Cowork UI
  participant S as Bound Desktop SDK Controller
  participant Code as Code App Server
  participant L as Letta History
  S->>Code: Send one owned turn
  alt Idle socket disconnect, SDK recovery enabled
    Code--xS: Transport closed before next send
    S->>Code: Restore idle transport before next send
  else Disconnect during in-flight turn
    Code--xS: Transport closes with active run
    S-->>UI: Error or unverified settlement
    UI->>L: Through main, reload canonical conversation history
    U->>UI: Check previous outcome and submit new intent
    UI->>S: Re-admit same conversation with a new owned turn
    S->>Code: Establish fresh bound lease and socket
  end
  Note over S,Code: Restore transport or history is not replay of prior side effects
```

SDK `dist/index.js:14752–14813`; C:`session-resumption.ts:30–78,161+`, `sdk/session.ts:1277–1404,1499–1506`, `history-handler.ts:78+`. Stale callbacks and running responses remain guarded; not every disconnect is resumable in place. For an explicitly selected registered computer, `ComputerSession` checks online status, stable `deviceId` and current connection lease; it will not silently switch back to this device or start a second turn for a prior unresolved chat.

## Execution locations and artifact paths

| Target | Where model execution runs | Local effect and data paths |
|---|---|---|
| Cowork native on this computer | Local Code App Server drives Letta/model over the configured route; model may be external. | Electron/Code-local tools run on this computer with validated CWD/policy; Vera server connectors can serve data back as tool results. Web frontend has no direct disk or process access. |
| Vera-hosted turn | NestJS picks a provider adapter and server Code worker for its Letta route. | Server tools execute server-side; configured remote runner/library handoff and owner-scoped artifact transfer are explicit capabilities, not a way to pass a laptop path into a server tool. HTTP bridge `streamRespond` selects `streamOnRemoteComputer` only when requested and admitted. |
| Letta registered computer | `C:computer-session.ts` selects a Letta computer connection and starts/resumes via SDK; no arbitrary automatic target substitution. | Work occurs on the selected remote machine. Local desktop filesystem paths cannot be interpreted as that machine's paths. Device availability, ownership/lease and approvals are rechecked. |
| Vera remote runner or artifact transfer | Separately authenticated, tool-specific runtime(s); Vera remote-target authorization is not SDK registered-computer selection. | `C:src/electron/services/remote-access/remoteRunnerClient.ts:148`, `remoteToolDispatcher.ts`, `remoteFileExport.ts` have explicit route/target and restrictions; `V:src/vera-mcp/vera-mcp-artifact.service.ts:55+` provides owner-scoped storage surface. A successful remote file write does not save it onto the user's local machine unless the authorized transfer and local save also succeed. |

## Completion and evidence limits

- For the example, good end evidence would contain the actual connector scope and pagination exhaustion, report path, read-back (counts/columns and optionally checksum), and clear partial outcomes. That is an evidence checklist, **not** an implemented generic task-state verifier.
- Cowork and Vera confirm certain transport, identity and authorization events; they do not discover arbitrary business success from a model's assertion. Channel delivery, provider write, file creation and UI final text are separately observable.
- Automated test sources include `C:test/desktop-sdk-lifecycle.test.mjs`, `desktop-sdk-native.test.mjs`, `send-progress.test.ts`, `verified-stop-ui.test.ts`; V `src/letta-runtime/agent-sdk/sdk-session.spec.ts` and `test/agent-sdk-smoke.mjs`. The earlier retained 158 desktop test run and six Vera smoke checks support tested native lifecycle paths; no new live Odoo or external report task was executed.
- Read [Letta SDK integration](LETTA_SDK_INTEGRATION.md), [tools and skills](TOOL_AND_SKILL_ARCHITECTURE.md), and [context and memory](CONTEXT_AND_MEMORY_ARCHITECTURE.md) for source ownership and prompt/context limitations.
