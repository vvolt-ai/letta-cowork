# Executive summary: Cowork and Vera

The system has two principal execution planes. **Cowork Desktop** runs a local Letta Code App Server through the Letta Agent SDK and can use tools on the user’s computer. **Vera** owns authentication, organizations, scoped provider connections, channels, tool brokering, automation, knowledge and operational state; it can also run an agent with a server-side Letta Code worker. The Letta backend owns Letta agent/conversation/run objects and the model protocol. The local, server and remote-device experiences do not have identical tools or permissions.

Audit basis: Cowork **2.0.13**, `087f60d`; Vera `43846af`; Cowork installed Code/SDK **0.34.140/0.8.132**, Vera committed Code/SDK **0.34.139/0.8.131**. These are pinned revisions, not the software version on every user device or the running production service. Full [architecture report](COWORK_VERA_ARCHITECTURE.md) · [architect handoff](AI_ARCHITECT_HANDOFF.md).

## What holds up

- **Execution ownership is explicit.** Electron renderer/main separation, actor and connection binding, conversation checks, tool authorization and native-run ownership prevent common classes of accidental cross-scope work. Selected regression tests cover these paths; live rollout remains unverified.
- **Large tool catalogs need not be blindly injected.** Conversation-scoped manifests summarize capabilities; the agent can discover exact names/schemas, and a generic broker enforces access at execution time. The current catalog search is not an intent model or an entitlement oracle.
- **Some workloads have durable state and refusal semantics.** Scheduler and WhatsApp jobs record phases; Stop and unknown outcomes can fail closed rather than assume the action ended. This is materially safer than replaying a failed turn.
- **Memory and attachments have explicit representations.** Letta memory, local MemFS, organizational pgvector knowledge and governed graph coexist as separate systems. Supported inbound formats are converted to model-read content rather than represented by a link in the new channel paths.

## What the evidence says about user difficulties

1. **Final-answer safety can look like failure after work ran.** A local trace shows native idle and terminal followed by `sdk_result_run_foreign` / `SDK_RESULT_SCOPE_UNVERIFIED`. The known-foreign frame fix is on audited Cowork `main`; the last observed occurrence came from an older build. It is not evidence that every failure is resolved or that the work either succeeded or failed.
2. **Discovering a capability is not permission, correctness or completion.** Visibility can change with connector account, context and catalog freshness. The user can see a valid tool result without independent external-effect or whole-task verification. Generic chat does not expose a durable, resumable ledger for arbitrary multi-tool work.
3. **The execution surface matters.** A local report request may be possible with both authorized Odoo and workspace capabilities. A Vera-only task cannot write an arbitrary desktop path without an explicitly authorized device transfer. Provider-neutral scaffolding is broader than the provider actually registered in Vera.
4. **Status is not end-to-end telemetry.** Operational telemetry is configuration-gated and sampled; desktop/provider/connector events are not universally joinable. The available data cannot distinguish every discovery, selection, prompt, approval or provider failure.
5. **Publishing code, deploying components and enabling capabilities are different.** The pinned standalone WhatsApp sender is older than the compatible Vera intake change. For Windows, a CI artifact and source bump do not prove a downloadable, compatible installer or updater handoff.

## Major unknowns

- Actual models/provider build versions, model-input visibility and token budgets for each deployment, and reproducible multi-turn task completion on real configured connector surfaces.
- Complete audit trail for a failed turn (dispatch plus provider receipts), deployment flags, optional graph/vector readiness, remote devices, and production worker/container/build SHA composition.
- Rates of tool discovery recall, incorrect tool selection/arguments, false capability denials, duplicate effects, false completion claims, human correction, and task cost. No reliable fleet metrics were available.

## Validation

Read-only source review and local fixture tests only. **Cowork: 159 passed, no failures/skips**, Node 24.22.3; shell/package reading observed separately. **Vera: 252 passed across 17 distinct suites** across two runs using the pinned SDK fixture in the isolated snapshot. No real provider calls, customer records, deployment changes or installer tests were performed as part of this audit.

```text
# Cowork root, existing compiled Electron test fixture
node --test --test-concurrency=1 test/electron-runtime-contract.test.mjs \
  test/desktop-sdk-lifecycle.test.mjs test/desktop-sdk-native.test.mjs \
  test/desktop-app-server-pool.test.mjs test/local-mcp.test.mjs \
  test/vera-mcp-discovery.test.mjs test/runtime-context-isolation.test.mjs \
  test/session-error-display.test.mjs test/pending-permission-replay.test.mjs

# Vera root with dependencies matching lockfile
node_modules/.bin/jest --runInBand mcp-discovery-search mcp-runtime \
  provider-adapter-registry whatsapp-inbound-media.http attachment-model-ingestion \
  external-audio-attachment-transcription operational-telemetry
node_modules/.bin/jest --runInBand mcp-capability-manifest native-tool-discovery \
  schedule-discovery jwt.strategy sdk-session tool-error-feedback private-learning \
  platform-knowledge.service scheduler-webhook
```

Vera suites matched: `mcp-runtime.service`, `attachment-model-ingestion`, `whatsapp-inbound-media.http`, `external-audio-attachment-transcription`, `provider-adapter-registry`, `operational-telemetry.service`, `sdk-session`, `scheduler-webhook`, `scheduler-webhook.http`, `schedule-discovery`, `jwt.strategy`, `tool-error-feedback`, `private-learning`, `vera-mcp-private-learning`, `native-tool-discovery`, `mcp-capability-manifest`, and `platform-knowledge.service`. Jest's command terms are selectors, not asserted suite names.

Use the [gap register](ARCHITECTURE_GAP_REGISTER.md) to prioritize evidence gathering rather than infer that a system rewrite is necessary. [Source index](SOURCE_CODE_INDEX.md) traces claims to implementations; [failure analysis](AGENT_FAILURE_ANALYSIS.md) separates observed incidents from synthetic regressions.
