# Source code index and evidence map

Source paths in this audit are portable relative references, not claims that both trees are in the same repository. Line numbers refer to the pinned revisions and may drift. A path can appear in a diagram without being activated by the deployed configuration.

| Prefix | Root and audited object |
|---|---|
| **C** | [`vvolt-ai/letta-cowork@087f60d`](https://github.com/vvolt-ai/letta-cowork/tree/087f60d25e1936c4d2229b9ca890deb8e03bc38d) |
| **A** | [`vvolt-ai/ai-platform@43846af`](https://github.com/vvolt-ai/ai-platform/tree/43846afbb1bc5731dfd877ca63b93a72b593fd25) |
| **V** | `A/services/vera-cowork-server/` |
| **W** | `A/services/cowork-web/` |
| **S** | Installed `@letta-ai/letta-agent-sdk/dist/` corresponding to each lock. Cowork 0.8.132 and Vera's pinned fixture 0.8.131; do not substitute a newer docs site or older working install. |
| **B** | `A/services/whatsapp-bridge` gitlink at `ec7bac5de5f07b55ca5245184908eca7948e18d3`; separate private repo. |

## Boot, UX, and desktop execution

| Path | Entry point / responsibility |
|---|---|
| C `package.json`, `bun.lock`, `.github/workflows/build.yml` | Desktop version/pins, Electron entrypoint, separate builds and CI artifacts. |
| C `src/electron/main/bootstrap.ts`, `index.ts`, `window.ts` | `app.whenReady`, main initialization, `registerAllIpcHandlers`, browser window trust boundary. |
| C `src/electron/preload.cts`, `src/electron/ipc/index.ts` | Renderer-facing IPC methods/events and handler composition. |
| C `src/ui/features/chat/components/PromptInput/index.tsx:257`, `src/ui/utils/send-prompt.ts:11` | `handleSubmit`, `sendPrompt`: composer input and renderer dispatch. |
| C `src/electron/ipc/handlers/session/index.ts:36`, `session-creation.ts`, `session-resumption.ts` | `handleSessionEvent`, start/resume routing and event transfer. |
| C `src/electron/ipc/handlers/session/{conversation-turn-queue,permission-handlers,pending-permission-replay,verified-stop,abort-handlers,history-handler}.ts` | Admission/queued prompts, approval decisions/replay conditions, verified stop, canonical history. |
| C `src/electron/libs/runner/index.ts`, `session-manager.ts:27–117` | SDK option construction, runtime choice/session initialization, cleanup and event dispatch. |
| C `src/electron/libs/runner/sdk/session.ts:224,526,819,1070,1245` | `DesktopSdkSession`: binding, UI approval, capability inputs, invoke local/broker tools, scoped input. |
| C `src/electron/libs/runner/sdk/native-controls.ts` | `DesktopNativeControls`, including `projectForSdk`, protected result ownership, child scope and terminal evidence. |
| C `src/electron/libs/runner/sdk/startup-timing.ts`, `session-capabilities.ts` (runner directory) | Safe startup/result milestones, tool/role admission and capability requirements. |
| C `src/electron/services/letta-runtime/{desktop-app-server-pool,native-memory}.ts` | Pool + reachability, per-turn transport, secure forwarding, prepare/check native MemFS. |
| C `src/ui/features/chat/components/{ChatWorkspace,AssistantMessage,ToolBlocks,PlanModePanel,TurnProgress,WorkerActivityPanel,VoiceMode}.tsx` | Chat/approval container, response and tool views, planning, progress and voice. |
| C `src/ui/features/activity/components/{ChatBrowserPanel,ConversationUsage}.tsx`, `src/electron/services/agents/conversation-usage.ts` | Browser panel and bounded provider-reported usage. |
| C `src/electron/services/{chat-browser.ts,voice/,live-discussion/,remote-access/,scheduler/}` | Isolated embedded browser, voice, discussion, file/device targeting and local automation. |

## Vera platform and Letta integration

| Path | Entry point / responsibility |
|---|---|
| A `docker-compose.yml`, V `Dockerfile`, W `Dockerfile`, `nginx.conf` | Declared containers and ingress; profiles and image tags are not runtime proof. |
| V `src/main.ts:33–53,155`, `src/app.module.ts:327–386` | Nest bootstrap/validation, PostgreSQL setup, actual mounted modules. |
| V `src/auth/strategies/jwt.strategy.ts:19`, `src/auth/guards/`, `src/access/access.service.ts` | Authentication, actor and access-scope enforcement. |
| V `src/agent-registry/agent-registry.service.ts:138,216,350,452,622`, `src/agent-execution/agent-target.service.ts` | Discover/bind Letta, execution target, account verification, registry model rows. |
| V `src/master-agent-access/master-agent-access.service.ts:439,595,1014` | Separately authorized org agent inventory, create/update and memory operations. |
| V `src/agent-execution/agent-execution.service.ts:50`, `src/channels/channels.module.ts:107` | Provider-neutral admission and actual Letta adapter bootstrap. |
| V `src/providers/provider-adapter-registry.ts:12–56`, `src/agent-execution/model-tool-loop.ts:76–143` | Registry and generic loop; inspect registrations before claiming live provider support. |
| V `src/providers/letta/{letta.provider,letta-proxy.service,letta-responder.service}.ts` | Letta adapter, scoped provider proxy, conversation/turn orchestration and assistant result. |
| V `src/letta-bridge/letta-bridge.controller.ts:169,235,286,328,517`, `remote-computer.service.ts` | Private multipart, SSE and JSON response routes, remote-target dispatch. |
| V `src/channels/channel-runtime.manager.ts:1607,2448`, `src/letta-bridge/whatsapp-bridge-async-job.service.ts` | Channel intake/batching and durable authenticated bridge lane. |
| V `src/letta-runtime/agent-sdk/{sdk-session,native-controls,worker-pool,vera-tool-host,session-capabilities}.ts` | Runtime handshake, bound input/stream/ownership, pool, Vera client tools, capabilities. |
| V `src/letta-runtime/latest-request-coordinator.ts`, `src/channels/channel-execution.service.ts` | Latest-wins cancellation/ownership and channel generation/stop controls. |
| S `client-base.d.ts`, `tool-registration.{d.ts,js}`, `app-server-session.{d.ts,js}` | Client and actual tool registry contract; compare SDK API to project call sites. |
| V `src/scheduler/{scheduler.service,scheduler-webhook.service}.ts`, `entities/` | Due-run dispatch, persisted schedule/job progress and inbound webhook receipts/leases. |
| V `src/channels/{attachment-model-ingestion,inbound-attachment}.ts`, `src/letta-bridge/whatsapp-inbound-media.ts` | Bounded private bytes, model representations, compatibility reads and temporary job payload. |
| B `src/vera/vera-client.ts`, `src/whatsapp/baileys-client.ts` | At pinned commit, standalone WhatsApp forwarder and legacy media pipeline. |

## Tools, skills, context, and evidence

| Path | Owner / responsibility |
|---|---|
| C `src/electron/services/client-tools/index.ts`, `runners/`; V `src/letta-runtime/client-tools/`, `src/letta-runtime/agent-sdk/vera-tool-host.ts` | Project-controlled tool registries and runner implementations. Native Code toolsets are separate. |
| C `src/electron/services/local-mcp/{session,settings}.ts`, `src/electron/libs/runner/sdk/{desktop-capabilities,vera-capabilities}.ts` | Local connector lifecycle/token scope and host capability descriptions. |
| V `src/mcp/{mcp.controller,mcp.service,mcp-runtime.service}.ts` | Catalog management, connector sync/storage, discovery and runtime invocation. |
| V `src/mcp/entities/{mcp-server-config,mcp-server-tool,mcp-agent-attachment}.entity.ts` | Source connector config, persisted tool definitions and attachment relations. |
| V `src/mcp/{mcp-discovery-search,mcp-capability-manifest}.ts`, `src/vera-mcp/{native-tool-discovery,native-capability-manifest}.ts` | Lexical search, grouping, scoped summaries, native catalog selection. |
| V `src/vera-mcp/vera-mcp.controller.ts`, `tools/`, `src/mcp-oauth/` | Native definitions and execution, artifacts, MCP OAuth. |
| C `skills/`, `src/electron/services/{skills,skill-sync}/`, `mods/letta-code-vera/`; V `src/skills/`, `src/letta-runtime/client-tools/runners/skill-catalog.ts` | Bundled/synchronized skills, actor-scoped catalog, separate mod surface. |
| C `src/electron/services/agent-migration/{buildSystemPrompt.ts,prompts/}`, `src/electron/services/memfs/` | Setup-time prompt templates, checkout/memory hooks/read/write boundaries. |
| V `src/agent-execution/platform-prompt.ts`, `src/knowledge/`, `src/letta-memfs/`, `src/neo4j-mcp/` | Channel prompt and attachment content; tenant retrieval, Git-backed memory, governed graph. |
| V `src/vera-mcp/vera-mcp-artifact.service.ts:55–169`, `src/sandbox/sandbox.entities.ts:63`, `src/letta-runtime/response-attachments.ts` | Scoped temporary downloads, separately persisted sandbox metadata, explicit reply/file publication. |
| V `src/common/tool-error-feedback.ts:33,86,125`; C `src/electron/services/client-tools/tool-error-details.ts` | Safe tool diagnostics and failure text/metadata. |
| V `src/observability/{operational-telemetry.service,operational-event.catalog,observability-retention.service}.ts`, `entities/operational-log-event.entity.ts` | Event sampling, buffering, safe diagnostic receipt, retention and correlation fields. |

## Test and runtime evidence keys

- **T-C**: audit targeted run (159 passing). Cowork Electron contracts, SDK lifecycle/native/pool, local/Vera MCP, context isolation, error display, pending-approval replay. Exact command and scope are in the [Executive summary](EXECUTIVE_SUMMARY.md#validation).
- **T-V**: audit targeted runs (252 passing across 17 distinct suites). MCP/runtime, provider registry, authenticated private multipart, media, diagnostics, native discoverability, SDK session, JWT, knowledge/private learning, and webhooks. Use the exact suite names in the summary rather than assuming every regex matched a suite.
- **R-DEV**: available local development trace, `logs.txt` basename only; last reported SDK ownership case in lines 21896–21906; no raw logfile, absolute workstation paths, credentials, customer data or undisclosed trace identifiers shipped in this audit.
- **Prior receipts**: the earlier 829 Vera tests, six native SDK smokes and 84 standalone bridge tests are historical validation receipts only. The bridge tests refer to a change not pinned by the published monorepo; do not use them as proof of current deployed bridge behavior.
