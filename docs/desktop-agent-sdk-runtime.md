# Desktop Agent SDK execution

Local Codex delegation now has a disabled-by-default, account-scoped executable/
profile setup. See [Codex worker setup](codex-worker.md) for Volta resolution,
isolated-home authentication, activation and the upstream full-access warning.
This is separate from the Letta model-provider login; no Codex token is imported.

## Per-turn capability reminder

Cowork adds a short runtime reminder before the user input for local SDK turns
and turns routed to a registered Letta computer. It describes the execution
target and effective SDK approval mode. Local turns describe only their exposed
discovery routes and a currently shared browser tab, if any; native `Agent`
availability in Auto mode is conditional on the toolset the harness exposes.
Registered computers use their own toolset; Cowork does not copy local grants to
them. Server-managed agent sessions keep their existing server-side context.

The reminder is hidden in normal chat, available in technical history, and never
changes the agent's persistent prompt, memory, permissions, or tool grants.

## Vera-managed native chat routing

Cowork passes the dispatcher’s verified Vera target into the native session
instead of querying the registry again during setup and send. A previously
verified native chat on an explicit Letta connection can also skip the dispatch
lookup: the required conversation read checks the live route in Vera and returns
an acknowledgement. Cowork still requires the exact conversation and agent from
Letta before sending. This does not change the direct Letta or registered-computer
paths, server-managed providers, or permissions.

The route hint is main-process only, account- and conversation-scoped, and expires
after five minutes. The mutable organization default, unknown routes and older
Vera servers still use one dispatch lookup. A denied or unacknowledged read fails
the current send without retrying it through a different provider or connection.

## Direct Letta conversation lookup

For a named conversation already verified in the current direct Letta account,
Cowork skips its separate metadata GET on repeat sends for up to five minutes.
The native SDK still reads Letta and verifies both the agent and conversation
before submitting input. An explicit model override is compared with the live
conversation in the native startup response; only a real change is written and
read back. Unknown conversations and explicit reasoning-effort settings keep the
full metadata check. Previous-turn ownership, memory checks, and Vera-managed
routes are unchanged.

## Direct Letta SDK socket isolation

With Letta Code 0.34.139, each turn opens a fresh SDK socket and takes a fresh
scoped lease. Cowork can still reuse the App Server **process** and its verified
conversation routing hint. There is no change to the account, conversation, or
agent, and a previous turn's Stop controller cannot cancel the new turn.

Cross-turn socket parking and lease transfer are removed. Letta Code can add
generated user-role context or queued input to a tool continuation, which the
old warm-only request check could reject locally as HTTP 502. Tools, approvals,
and Stop remain scoped to the current turn; no failed or uncertain turn is
replayed. Startup timing `pool_reused` reports process reuse, not socket reuse.

## Continue after a failed local turn — 2026-12-17

A native desktop stream failure no longer triggers automatic Stop verification.
When the user sends a new message after an abandoned local turn, Cowork detaches
the old consumer and revokes its relay lease without reading or cancelling the
old backend run. The next send uses a fresh SDK host for the same verified
account, agent and conversation. Other leases on the old host keep running.
Letta still decides whether to accept the new input; a busy response is not
retried automatically. No old prompt is replayed, and already started effects
are not undone. A live consumer or unresolved Cowork tool work is not detached
to admit another local send.

Explicit **Stop** still requires proof before it reports success. **Quit** closes
local transports and workers on a bounded deadline without requesting or waiting
for backend Stop proof. An earlier remote turn may continue.

## Historical previous-owner recovery action — 2026-12-15

`SDK_PREVIOUS_TURN_ACTIVE_OR_UNVERIFIED` / `SDK_CONVERSATION_ACTIVE` reject a new
request before submission when the earlier conversation owner cannot be released
safely. UI `error` state is not proof that the previous model/tools stopped. The
chat error banner now offers **Stop previous turn**, even though normal running
controls are hidden. This calls only the existing conversation-scoped Stop path
after an explicit click. Pending verification disables duplicate clicks; a failed
stop offers **Retry Stop verification**. Verified stop permits a new explicit user
instruction; nothing automatically replays the failed prompt or business action.

Owner checks, terminal readback, pending tool/child checks and unknown-run fences
are unchanged. Missing controllers remain unverified, not silently reset. Fixed
`[sdk-owner-recovery]` reason codes distinguish active local consumers/streams,
missing run identity, scope/terminal mismatches and read/cleanup failures without
logging run IDs, prompts, payloads, credentials or raw exceptions. A trace ID is
included only when it is a UUID. These diagnostics explain refusal; they do not
grant cancellation authority or assert that work has stopped.

## Scoped secrets for native commands — 2026-12-15

Session initialization resolves the authenticated agent's Vera runtime environment
after ownership validation. Both Cowork custom tools and the owned native SDK
worker now receive that snapshot. This uses the process-scoped spawn environment
(also the installed SDK's local-server mechanism), not global `process.env`,
command arguments, settings files, model instructions or renderer state. The
external-server SDK connection does not itself inject a session environment.

Native launch freezes a bounded application-only snapshot. Harness controls and
memory/identity, executable search paths, shell preload hooks, Node/Electron/Git
controls and proxy/loader overrides cannot be replaced by secret entries. Invalid
names, NUL values, ambiguous case aliases or snapshots above 64 KiB fail with a
generic code, not key names or values. Existing ambient credential isolation stays
intact. Do not fetch/copy credentials into chat to compensate for a load failure.

On macOS, the local SDK worker uses the OS account's home for `HOME` and
`USERPROFILE`, independent of a caller's environment. `LETTA_CONFIG_DIR`
still points at the private worker profile for Letta settings, memory and
other Letta state. Startup CWD, cleanup, scoped relay credentials and worker
Git global configuration remain private. This changes home resolution, not
filesystem permissions or which Vera secrets a remote listener can use.

Pool reuse now also requires identical effective environment contents. The
signature is process-private/keyed and never logged. Secret rotation/removal on a
new session/lease acquisition creates a different worker; idle older snapshots for
the same actor/agent boundary retire without consuming pool capacity indefinitely.
Active turns and uncertain-run fences are not silently stopped or cleared. This
does not hot-reload an already active session's secrets: its existing snapshot is
retained until that session ends. Existing secret-cache invalidation and account,
agent, connection, provider and native-memory boundaries remain in effect.

Values remain covered by output/error redaction, including native worker values.
`runtime_env_applied` identifies a successful resolver step;
`native_runtime_env_bound` identifies the native lease handoff. These logs expose
no environment names/values. A bound empty snapshot does not prove a particular
secret exists; check `runtime_env_unavailable` / `skipped_no_vera_session` and
perform a presence-only command in a freshly activated session if needed.

Local tests/build do not activate the running app or verify a real Tracker token.
After a separately authorized app restart/new session, check only
`SHIPMENT_TRACKER_TOKEN` presence, then use the approved `logistic-shipment` helper
for an authorized read-only count. No real credentials, production reads, memory
cleanup, restart, commit, push or deployment are part of the source tests.

## Current pair — 2027-01-01 (activation separate)

Cowork pins Letta Code **0.34.140** and Agent SDK **0.8.132** (Code peer
`>=0.34.140 <0.35.0`). The native handshake, pool key, and guarded MemFS,
Codex, and child-tool patch fingerprints use this exact Code release.
See [dependency maintenance](dependency-maintenance.md).

## Previous pair — 2026-12-29 (historical receipt)

Cowork pins Letta Code **0.34.128** and Agent SDK **0.8.122** (Code peer
`>=0.34.128 <0.35.0`). The native handshake, pooled host identity, and managed
patch fingerprint use this exact Code release. See [dependency maintenance](dependency-maintenance.md).

## Previous pair — 2026-12-28 (historical receipt)

Cowork pins Letta Code **0.34.126** and Agent SDK **0.8.120** (Code peer
`>=0.34.126 <0.35.0`). The managed Codex launcher follows upstream's default
stdio transport (`codex app-server` without `--stdio`) while preserving Cowork's
scoped executable and environment selection. See [dependency maintenance](dependency-maintenance.md).

## Previous pair — 2026-12-27 (historical receipt)

Cowork pins Letta Code **0.34.125** with Agent SDK **0.8.118** (Code peer
`>=0.34.124 <0.35.0`). The [Code delta](https://github.com/letta-ai/letta-code/compare/v0.34.121...v0.34.125)
includes sandbox file-policy hardening and nonterminal progress for long native
tools. Cowork still requires its existing scoped tool admission and exact Stop
receipt; upstream progress is not completion or verified cancellation. See
[dependency maintenance](dependency-maintenance.md) for the package receipt.

## Previous pair — 2026-12-25 (historical receipt)

Cowork pins Letta Code **0.34.121** and Agent SDK **0.8.115** together. The
[Code release delta](https://github.com/letta-ai/letta-code/compare/v0.34.120...v0.34.121)
adds opt-in external tool preservation during listener startup. Cowork keeps its
explicit per-session registration and scope checks; it does not opt into reuse.
The exact-version handshake, pool identity and native patch checks move together.

## Previous pair — 2026-12-24 (historical receipt)

Cowork pins Letta Code **0.34.120** and Agent SDK **0.8.114** together. The
exact-version handshake, pooled host boundary, and native patch checks remain.
The [Code release delta](https://github.com/letta-ai/letta-code/compare/v0.34.117...v0.34.120)
includes native permission checks, listener approval and metadata handling,
and task notification changes. It has no targeted fix for the hosted Git 429.
Cowork's relay and credential boundary are unchanged by this dependency upgrade.

## Previous pair — 2026-12-23 (historical receipt)

Cowork pins Letta Code **0.34.117** and Agent SDK **0.8.111**. The native
handshake, pool identity and bundle fingerprints have moved together. See the
[release delta](https://github.com/letta-ai/letta-code/compare/v0.34.110...v0.34.117).

- **Native only:** permission/trust checks and nested script scope fixes run
  where Cowork delegates to Letta. Organization file restrictions supplied by
  Letta's connected-computer registration are not a policy feed for Cowork's
  local app server or for tools executed through Cowork/Vera callbacks.
- **Intentionally restricted:** Cowork registers external desktop callbacks
  with `auto_background: false`. The upstream background-after-cancel fix does
  not turn those callbacks into detached jobs. Native child activity is still
  displayed only for verified parent/child ownership; the version does not add
  a Cowork reconnect or browser takeover UI.
- **Unchanged:** no supported SDK Recent-model history. The SDK convenience
  effort type still omits `max`; Cowork retains the scoped native command for
  catalog-advertised tiers. No local Recent tracker.

## Previous pair — 2026-12-20 (historical receipt)

Cowork pins Letta Code **0.34.110** and Agent SDK **0.8.104**. The SDK requires
Code `>=0.34.110 <0.35.0`; the direct Letta client remains **1.12.1**. The strict
SDK handshake, pooled-host identity and stock/prepared fingerprints move together.
MemFS preservation, scoped Codex hooks and Node/Bun launcher checks remain in place.

The [native release delta](https://github.com/letta-ai/letta-code/compare/v0.34.105...v0.34.110)
includes shell policy fixes, refusal-retry stream handling, and bounded/background
secret refresh. These follow the embedded runtime and do not change Cowork's
approval, credential or tool-routing contracts. Updating source dependencies does
not reload an already-running app. See [dependency maintenance](dependency-maintenance.md).

## Previous pair — 2026-12-18 (historical receipt)

Cowork pins Letta Code **0.34.105** and Agent SDK **0.8.100**. The SDK requires
Code `>=0.34.105 <0.35.0`; the direct Letta client remains **1.12.1**. Exact
SDK handshake, desktop host-pool identity, and stock/prepared runtime fingerprints
move together. The Node/Bun launcher fingerprints and all existing Codex and
MemFS patch sites are unchanged. The SDK's root and app-server session
declarations are unchanged, and the existing MemFS readiness checks still apply.

The [stable release delta](https://github.com/letta-ai/letta-code/compare/v0.34.103...v0.34.105)
includes bounded stream retries, Electron self-launches in Node mode, and
tighter native shell and organization-policy-file protections. These changes
travel with the selected native runtime; they do not widen Cowork approvals,
worker MCP grants, or file access. See [validation](dependency-maintenance.md).
Installing the dependency does not reload an already-running app.

## Previous pair — 2026-12-17 (historical receipt)

Exact Code **0.34.103** / SDK **0.8.98** are installed and locked together.
The SDK requires Code `>=0.34.103 <0.35.0`. Registry artifact SRI, stable Code tag,
the exact runtime-preservation fingerprint, native handshake and pooled-host
identity were verified together. SDK0.8.98 still omits the typed bootstrap
`memfsEnabled` field at runtime; fresh device-status/directory verification remains
required. See [dependency validation and activation limits](dependency-maintenance.md).

The [Code delta](https://github.com/letta-ai/letta-code/compare/v0.34.101...v0.34.103)
changes managed Codex spawning to an awaited operation and consolidates external
worker cloud/browser MCP discovery. Cowork's exact native adapter preserves that
await while retaining the configured executable, private environment and progress
hooks. Configured Cowork Codex workers still do not automatically import parent
cloud/browser MCP grants. Stock/prepared payloads and Node/Bun launcher variants
remain fingerprint-pinned; all patch sites remain unique.

The SDK's root declaration file is unchanged; its published runtime includes
denied-executable sandbox enforcement changes and updated native client identity.
No sandbox setting, tool selection, parallel-safety grant or permission is widened.
Verified upstream revisions: Code `86cedd7f68e9d6e2d7ec4cf448e38f08ac8afce1`
(stable tag `v0.34.103`), SDK `5a0ff44f8a284179fa184a7557ce39b011300f99`.
Client1.12.1 and Electron/Node requirements remain unchanged.

Validation uses synthetic local services and private temporary profiles. No live
provider, production memory, GUI automation, backend/global CLI, running-app
reload, release or deployment was performed. Existing dialogs, pending turns and
unrelated dirty files were preserved. New native behavior needs a separately
authorized app restart/new session and live acceptance; dependency installation
alone does not hot-replace the already-loaded app runtime.

## Previous pair — 2026-12-09 (historical receipt)

Exact Code **0.34.98** (stable tag/npm gitHead `17026e2fb2f4b04127477230577a0d5ad11e155d`) / SDK **0.8.93** (gitHead `0c97b25cd698cb5bca90884ab9c7c944b4028dd0`). Both tarballs passed SHA-512 SRI checks. The SDK now requires Code `>=0.34.98 <0.35.0`; pins, Bun lock, handshake, memory verifier and pooled-host identity move together. Node/Electron floors are unchanged. SDK0.8.93 still omits the typed bootstrap memory-enabled field at runtime, so the existing fresh-status compatibility check remains necessary.

The [stable delta](https://github.com/letta-ai/letta-code/compare/v0.34.97...v0.34.98) contains native agent file/image sending (`file_paths`), background report/cloud-option persistence, external trace and Antigravity fixes, paused-computer output, WatchPR inaccessible-PR fallback, and best-effort headless per-command PID isolation. Auto-preset native sessions inherit supported harness behavior; availability, file-read checks, target/backend support and existing approvals still apply. This does not add file forwarding to Vera's copied delegation tools or prove live cloud transfers, external-provider behavior or Linux sandbox operation on this Mac.

All existing managed-patch sites were checked against the new stock payload SHA-256 `0991275b5174beb31c498c95edeca9a178f5427628b82eb1a51a4ab4d9ab9275`. The separate launcher fingerprint is unchanged. Refusal marking, genuine busy checks, scoped ownership and recovery preservation remain intact. Both builds and all migration regressions pass; see [dependency receipt](dependency-maintenance.md). No global CLI upgrade, running-app reload, commit/push or deployment is implied.

## Previous pair — 2026-12-08 (historical receipt)

Exact Code **0.34.97** (stable tag/npm gitHead `c91d44d89f0b0f582a73ae35f0520c71ae30d0ba`) / SDK **0.8.92**. The new SDK peer floor is `>=0.34.97 <0.35.0`; upgrading the SDK alone against the previous Code0.34.93 is unsupported. Both published tarballs passed SHA-512 SRI checks before installation. Bun lock, native handshake, memory-preservation fingerprint and pool identity move together. Node/Electron requirements and unrelated direct dependencies are unchanged.

The embedded native runtime brings resumable/typed CodeMode and CodeModeWait, nested script approval routing, per-conversation background capacity, parent-scoped detached external tools, worker credential inheritance/redaction, startup-buffer improvements, packaging fixes and the new sandbox/confinement implementation. Auto-preset desktop sessions inherit the harness tool selection; explicit restricted selections stay restricted. Existing Cowork approval callbacks, tool ownership, cancellation and private HOME/account scopes remain in force. No new Google Workspace credential setup, headless sandbox UI setting, server tool grant or external-worker account is configured by this update. Source inclusion is not live feature acceptance.

All six server managed-patch sites and the desktop checkout-preservation site were checked against the new stock runtime SHA-256 `0dc68af8ea2f8efce34aacfbcb772f3eb3c1c71fb64d04d08598368c6d44a381`. Strict fingerprint rejection, access-refusal marking, queued-work busy checks and retained recovery files are unchanged. Existing bootstrap memory-status compatibility logic remains necessary in SDK0.8.92. This upgrade does not resolve the separately observed hosted Git HTTP429 or enable unsupported MemFS writes.

Validation and remaining release gates are recorded in [dependency maintenance](dependency-maintenance.md). No running-app reload, global CLI update, commit, push or deployment is implied.

Source: [stable release delta](https://github.com/letta-ai/letta-code/compare/v0.34.93...v0.34.97), verified npm artifacts and installed native fixtures.

## Previous pair — 2026-12-07 (historical receipt)

Exact Code **0.34.93** (upstream `b644248009b968dc7460c0c1065465f5c132bfe8`, published 2026-12-06) / unchanged SDK **0.8.90**. npm artifact SRI, Bun lock, strict native handshake, memory verifier and version-bound pool identity are aligned. SDK peer range (`>=0.34.60 <0.35.0`), Node engines and Electron45.3.0 are unchanged. See [dependency validation and limits](dependency-maintenance.md).

Upstream now exposes the command wrapper at `dist/letta.js`; SDK imports still resolve the full root `letta.js` payload. Bun postinstall changes only the wrapper, so the runtime payload has one stock fingerprint in both install environments. Wrapper Node/Bun fingerprints are tested separately; a synthetic Bun rewrite of the runtime root is rejected. Existing managed checkout-preservation, startup replay/cron opt-outs and genuine busy-work rejection remain in force. The server's scoped recovery callback patch is adapted to the new upstream signature, not bypassed. No running app/global CLI update, real memory operation, restart or deployment is implied.

Source: [Code delta](https://github.com/letta-ai/letta-code/compare/v0.34.89...v0.34.93), tagged startup-recovery/package source and SRI-verified npm artifact.

## Previous pair — 2026-12-04 (historical receipt)

Exact Code **0.34.89** (upstream `9958d38164fd838f83bdf0af4ff0713626004bf4`) / unchanged SDK **0.8.90**. Bun lock, strict native handshake, stock Node/Bun fingerprints and shared-host version key are aligned. SDK peer/Node engine requirements and Electron45.3.0 are unchanged. See [dependency validation and limits](dependency-maintenance.md).

Code now warms metadata, not MemFS, at SDK readiness. For memory-enabled sessions, fresh device scope proof permits one coalesced native `list_memory` preparation only if the expected directory does not exist. Existing/dirty/incomplete directories are not repaired or resynced by this bridge. Fresh post-preparation status plus real non-symlink checkout proof are still required before user input. Failure/timeout/cancellation does not enable a memoryless fallback or retry preparation. Native preparation may clone/sync the new private checkout; it is not a passive status query. No memory policy/path change, forced branch switch, cron/reflection enablement or live memory operation is part of this upgrade.

The managed refusal patch still skips only checkout removal, not refusal marking. Upstream added bounded Git/operation locking but still has no dirty-worktree guard on refusal removal; do not infer that MemFS rollout restrictions below are resolved. No running-app restart, installer, global CLI update or deployment. Commit/push subsequently authorized2026-12-04; publication requires remote ref verification.

Source: [Code delta](https://github.com/letta-ai/letta-code/compare/v0.34.73...v0.34.89), reviewed tagged warmup/recovery/memory-command source and SRI-verified npm artifact.

## Current native memory policy — 2026-12-01 (source, activation separate)

Native MemFS is now the default for trusted desktop sessions, with explicit internal memory-off compatibility paths retained. Startup verifies the fresh scoped native memory directory and real checkout before sending model input. Managed refusal handling preserves dirty checkouts while still disabling denied memory; memory-enabled homes survive shutdown. The scope-versioned pool cannot reuse old memory-off hosts as enabled ones. No native cron scheduler or automatic reflection is enabled. The prior memory-off notes below describe earlier validations, not the current source policy.

See [native MemFS policy, preservation, supported access and activation evidence](native-memfs.md). This does not deploy code, synchronize real memory, migrate old dirty homes or prove a user's profile is in current compiled context.

## Historical stale conversation ownership recovery — 2026-12-01

A new turn no longer rejects every retained unverified owner as `SDK_CONVERSATION_ALREADY_OWNED`. It makes one recovery attempt bounded to five seconds, then claims the same canonical account/conversation normally. No new ownership queue, polling loop, expanded initialization deadline, automatic Stop, prompt replay, conversation replacement or identity fallback is added. Existing active-turn IPC serialization is unchanged.

Recovery can release an abandoned never-submitted owner, reconcile a consumed SDK terminal result with late native terminal evidence, or verify every known original run as terminal through exact agent/conversation/run readback after a failed consumer. Approval-dependent, mismatched, missing or active evidence cannot release ownership. Local tool/permission work and children must settle; ownership is checked again before claiming it to prevent concurrent takeover. A cleanup-only handoff does not fabricate an SDK success/Stop receipt, and its worker is not returned as verified/reusable. Failed local disposal can be attempted again instead of permanently caching a rejected cleanup promise.

Genuinely active or still-unverifiable execution fails promptly with an explicit not-sent notice, rather than hanging or displaying an unrelated authentication/retry-five-minutes message. Other conversations retain independent ownership. This is not permission to overlap active work or assume an earlier business operation failed. Activating new code does not itself stop remote work.

Validation: Electron compilation, synthetic real-SDK lifecycle regressions for new-turn dispatch after abandoned/late-terminal recovery, scoped terminal-readback/approval/tool-effect tests and the full Node suite. No live conversation/model, business system, credentials or agent-memory operations were used for testing. Source/tests do not imply installation, release or live acceptance.

## Historical pair — 2026-11-30 (validation at that date)

Exact Code **0.34.73** (upstream tag `70b7b2b594c372f92be07462c49a4a97a9b39324`) with unchanged SDK **0.8.90**. Published SDK peer range `>=0.34.60 <0.35.0` and Code Node engine requirements remain compatible with Electron45.3.0/embedded Node24.22.2. Package/Bun lock, strict handshake, lifecycle fixture and versioned shared-pool key are aligned. No global CLI update, running-app reload or release is implied.

Validated: full desktop build,45 targeted runtime/lifecycle/shared-pool tests and broad Node suite448 pass/2 explicit skips; frozen Bun install passes unchanged; paired Vera build,210 targeted Jest tests and10 actual installed SDK/native fixtures. Synthetic/local fixture validation only, no live model or agent-memory operation. Upstream MemFS403 removal still lacks a dirty-worktree check at0.34.73, so the backend rollout gate below remains. Desktop native-memory-off policy is unchanged. Upstream Antigravity/ListAgents/WatchPR/model additions are not a claim that every optional feature has a Cowork UI integration.

Source: [Code delta](https://github.com/letta-ai/letta-code/compare/v0.34.63...v0.34.73), reviewed tagged source and npm package metadata.

## Historical pair — 2026-11-16 (validation at that date)

Exact pins: SDK **0.8.90** (`088b1585d6d8065f80311214863e42bd87185031`) / Code **0.34.63** (`eadef1c6c3594d1bf81517efd4b68fce54644ad4`). Registry latest metadata, Git tags and SDK peer range `>=0.34.60 <0.35.0` were verified. Electron45.3.0 / embedded Node24.22.2 is unchanged and supported; no global CLI/Node/Electron installation. Package/Bun lock, strict handshake, lifecycle fixture and versioned shared-pool identity move together. The CLI's nested SDK0.8.38 is its own upstream dependency, not the desktop adapter's direct SDK pin.

Reviewed SDK local config-directory isolation and Cloud single-use WebSocket tickets; Code listener handshake cleanup, parallel runtime identity retrieval, external-tool turn timestamp and memory/approval/subagent updates. Existing explicit loopback/header transport and manual scoped host ownership remain; no cloud query-token fallback, optional native Monitor/Cron/subagent feature port, new retry loop or fresh-server settings workaround is enabled. SDK-managed local spawning uses its isolated config root; Cowork's manually hosted pool keeps its existing private HOME and native-memory-off policy.

Validated: full Electron/renderer build,328 tests under supported embedded Node +14 ordinary-Node process/shebang fixtures (342 total),68 Bun UI tests; paired Vera build +1828 unit tests/221 suites +10 actual installed SDK/native fixtures. Unit/native tests use fake APIs and temporary data, not live conversations, business writes or real agent memory. Install lifecycle scripts were disabled; frozen Bun installation passes. Existing generated dist-react/index.html and test-results stay outside source scope. Source validation is not a running-app reload, installer or production acceptance. Changed desktop runtime files pass scoped lint; whole-repo lint still has5 existing errors and format:check retains existing parser/style failures. No broad cleanup was applied.

**Paired backend rollout gate:** Code0.34.63 listener `memfs-sync.ts` can remove a scoped checkout on explicit HTTP403 without an explicit dirty-worktree check. Agent retrieval happens before Git sync checks, so do not assume dirty drafts protect that path. Desktop's forced native-memory-off policy is unchanged, but MemFS-enabled Vera workers need an approved preservation/guard decision before activation. No real memory cleanup was run and this migration does not silently disable memory or relocate existing drafts.

Sources: [SDK delta](https://github.com/letta-ai/letta-agent-sdk/compare/v0.8.81...v0.8.90), [Code delta](https://github.com/letta-ai/letta-code/compare/v0.34.51...v0.34.63), upstream403 cleanup commit `7febb30154d7ee14a0faa4386e190b54678714ae`. No commit/push, app reload, production worker restart, event replay or deployment is implied.

## Historical pair — 2026-11-11 (validation at that date)

Exact pins: SDK **0.8.81** (`05c91862453eb6023666b81e2f43d37a57f9ced4`) / Code **0.34.51** (`0aed9a613f647debd881d0b033ecfc5c1450e69a`). SDK peer range is `>=0.34.51 <0.35.0`. Existing Electron45.1.0 / embedded Node24.22.1 remains compatible. Package/Bun lock, strict handshake, fixtures and versioned local pool identity are aligned; no global CLI/Node/Electron upgrade.

Reviewed runtime tool-policy negotiation and external callback changes, SDK unsolicited server-turn results, activity-based turn timeout handling, and native stop/background/memory updates. The request adapter excludes unsolicited result origins and foreign run-ID content instead of relabelling them as the active UI turn. Per-input ownership, permission/plan checks, exact Stop proof and selected execution routes remain. Optional shared registerTools/registerComputer, conversation-wide Stop and extra background execution are not enabled merely by upgrading. No fresh-server conflict workaround or previous-prompt replay is introduced.

Validated:338 Node/native tests (324 on supported Electron Node24.22.1 +14 ordinary-Node CI/process fixtures),65 Bun UI tests and full build. The two process/shebang suites cannot run under an Electron executable substituted for plain Node; the correctly partitioned run passes. Vera's paired validation is1808 unit tests/220 suites +10 installed SDK/native tests and build. npm backend reports48 advisories including2 critical; no unrelated audit fix. Dependency lifecycle scripts were disabled. Desktop build regenerates dist-react/index.html; that already-dirty generated file and existing test-results remain outside source publication scope. No live model/business action, app reload, installer, deployment or claimed repair of the previous settings conflict.

[SDK source comparison](https://github.com/letta-ai/letta-agent-sdk/compare/v0.8.70...v0.8.81); [Code comparison](https://github.com/letta-ai/letta-code/compare/v0.34.41...v0.34.51). Historical version/count sections below reflect prior work, not the current dependency pair. Build/tests are not app activation, provider acceptance, installer publication or proof that the previous Vera startup conflict is fixed.

## Historical paired SDK upgrade — 2026-11-05 (local validation at that date)

Current exact pair: SDK0.8.70 (f34cb1f9a2840523d87ac8313319ff57afb57d17) / Code0.34.41 (233c0034492b9782c9bec01002226b891e514745), verified against latest stable GitHub releases and npm integrity/peer metadata. SDK0.8.68→0.8.70 changes manifests/peer floor only; the public lifecycle API is unchanged. Code's engine floor is unchanged, so existing Electron45.1.0/Node24.22.1 remains supported. Package/Bun-lock pins, strict host-info check, fixtures and versioned shared-pool identity are updated together. No global CLI, Node or Electron upgrade.

Upstream reviewed: named-run/same-OTID busy recovery; explicit/default permission persistence; attached-skill last-good fallback; unsupported ChatGPT model plan rotation; optional harness/fork_context delegation; managed sandbox exposure. Current SDK-owned stream/abort/queued-removal, scoped native callbacks, permissions and Task isolation remain. No automatic history sharing, external coding-worker routing, managed port publication, new model loop or extra approval/retry layer is added. Native mode_is_default is optional; we preserve the explicit requested Cowork mode rather than replacing it with an inherited default.

One compatibility correction aligns backend terminal-state recognition with upstream: expired can settle exact owned Stop/cleanup verification without changing the authoritative SDK result into success. Regression includes an interrupted SDK result plus an expired backend run; pending/running/unknown work is not treated as terminal.

Verified332 Node/native tests (318 supported embedded-Node fixtures plus14 ordinary-Node process-shim unit checks),62 Bun UI tests and full build. The existing whole-repo lint5 errors/format parser+style baseline remains, outside this focused upgrade. Source/build/native fixtures do not activate the running app or establish live provider/Windows/Linux/installer acceptance. Existing generated dist-react/index.html and test-results are preserved and excluded. Backend npm audit old/new lock counts are identical at49 (including2 critical); no unrelated force fix. No restart, real conversation/tool action, release, commit/push or deployment performed as part of this update.

Sources: [SDK comparison](https://github.com/letta-ai/letta-agent-sdk/compare/v0.8.68...v0.8.70), [Code comparison](https://github.com/letta-ai/letta-code/compare/v0.34.39...v0.34.41). Rebuild/reload main only after current work is safely settled; do not replay an uncertain prior prompt.

## Publication validation — 2026-11-05 (pre-upgrade snapshot)

Current source validation supersedes the older baseline counts below:317 Node/native fixtures pass under Electron's supported embedded Node24.22.1,14 process-shim/CI unit checks pass under ordinary Node,62 Bun UI/source tests pass, and the complete desktop build passes. The two unit-only suites use process.execPath in generated shebangs or sanitized child environments and are not valid under an Electron executable substituted as plain Node. The obsolete email fast-path assertions now check the canonical configured-MCP/no-shell-fallback contract, not retired mounted Odoo/curl wording. The late raw-hint result test injects its control hint deterministically rather than racing socket disposal; no production delay or outcome rewrite was added.

Bundled email-processing1.3.2 matches the complete canonical VerivoltDev/Skills package fingerprint at ebd912655534b8afffe689648eae5c02eb279f3d. Its contract checks report19 passed/1 skipped and8 PDF helper fixtures passed; no actual customer document was processed. Whole-repo lint remains blocked by5 errors in unchanged files and formatting checks retain existing parser/style failures; no broad rewrite was applied. Generated dist-react/index.html and test-results artifacts are excluded. These are source/fixture receipts, not Windows/Linux/live-account/provider acceptance, an app reload, package/release/signing or deployment.

## Current architecture

Electron main runs **Letta Agent SDK 0.8.90 with Letta Code 0.34.73**, using a pooled local native App Server's **API harness**. The main-owned pool persists hosts per trusted provider/account/connection and agent-scoped disabled-memory policy; conversations and later turns reuse them. See [local shared App Server design](desktop-shared-app-server.md). The SDK owns model turns, tool continuations, streaming and native retry policy. There is no custom REST/SSE model pump or legacy execution fallback.

`libs/runner/session-manager.ts` selects the SDK adapter; `libs/runner/sdk/session.ts` supplies Cowork's UI/tool lifecycle and owns a per-turn SDK client plus shared-host lease. `services/letta-runtime/desktop-app-server-pool.ts` owns process lifetime, runtime admission and fences. Chat, continuation and existing background callers continue through `runLetta`. Task/Agent use a protected parent capability to create another SDK session; the delegated manager supplies policy, not another model loop.

The SDK's `backend: 'remote'` means its authenticated **loopback App Server transport**, not a selection of a Vera Remote computer. The native server's provider backend is `api`. Existing tool-specific local/remote execution selection remains authoritative.

For compact memory/plan notices and measured sizes, see [Desktop prompt context](desktop-prompt-context.md). For session-scoped discovery/invocation and actual-target approval checks, see [On-demand desktop tools](desktop-progressive-tools.md). Provider/credential routing is unchanged.

## Electron runtime baseline

As of2026-10-28 the desktop is exact-pinned to Electron45.1.0 (embedded Node24.22.1, native ABI150). The pinned node-abi4.40.0 mapping and Bun-local rebuild command support that ABI. Removed login-item hidden-state fields are replaced with the macOS wasOpenedAtLogin signal plus the existing --hidden argument; Linux does not call unsupported login-item settings. Manual launches remain visible. macOS13 or later is now required; the supported installer targets remain64-bit.

The SDK/CLI pair is explicitly upgraded together to0.8.68/0.34.39 on2026-11-03. SDK0.8.68 requires Code>=0.34.39 <0.35.0; that CLI requires Node^22.23.4 || ^24.22.1 || ^26.12.1. Electron45.1.0 now meets the embedded Node floor that blocked45.0.0. The App Server handshake still rejects any CLI version other than the exact pin. Bun lock and runtime contracts verify the trio. No nightly Electron or global CLI/Node upgrade is used.

Historical October28 verification of the prior SDK0.8.55/Code0.34.26 pair used actual Electron45.1.0 against fixture APIs/private homes, including approvals, vision/slow turns, delegation and correlated cancellation.190 Node tests,17 Bun tests,12 actual-Electron native fixtures and12 final packaged SDK/CLI fixtures passed. An isolated sandboxed renderer tested real preload/contextBridge/IPC without app accounts/services/login items. PTY/Sharp executed from development and the validation ASAR. The isolated ad-hoc-signed macOS ARM64 .app passed deep/strict resource-seal verification; no new DMG or release was generated. One first cold parallel packaged cancellation returned SDK_NATIVE_TREE_CLEANUP_UNVERIFIED; isolated and final full parallel checks passed without weakening cleanup guards. Its initial cause is not established; do not treat that as a fixed cancellation race or live acceptance. Windows/Linux, real OS-login and live-provider acceptance remain separate. Ad-hoc integrity is not notarization/Gatekeeper trust.

## November3 paired upgrade validation

SDK0.8.68 / Code0.34.39 exact package/Bun-lock pins and strict native handshake/release fixtures are aligned; Electron45.1.0/Node24.22.1/ABI150 and the canonical lookup cancellation fix remain unchanged. Registry peer/integrity metadata and upstream source reviewed. SDK0.8.67→0.8.68 changes manifests/lock only; CLI fixes live-duplicate recovery-consumer attachment, terminal transfer/replay during recovery/handoffs, conversation-ID-only agent messaging and destination attribution from the enqueue receipt. These do not prove a fix for a normal post-answer desktop finalisation wait or intermittent direct conversation GET stall.

Current local validation:268 Node tests (including installed-client abort, actual Electron/native approval, vision, delegation and correlated cancellation),28 UI tests, Electron/project TypeScript and isolated Vite build pass. Changed integration lint has0 errors/91 warnings; existing whole-repo lint/format findings are not rewritten. UI build output is isolated under ignored .letta/validation/sdk-0868, preserving pre-existing dist-react/index.html/test-results. New installer/ASAR signing, Windows/Linux/live-provider and live completion-delay acceptance were not run. No global CLI/Node update, active-run replay/cancellation, agent-memory/business mutation, app restart, commit/push or deployment. A controlled main-process reload/rebuild is required to adopt the new pair.

## Historical November2 paired upgrade validation

SDK0.8.67 / Code0.34.38 are exact-pinned in package.json and bun.lock; strict host-info and version-pair fixtures match the new CLI without relaxing backend/protocol/ownership checks. Electron45.1.0/Node24.22.1 and ABI150 remain unchanged. Source comparison shows SDK0.8.55→0.8.67 changes manifests/lock and the peer runtime floor; underlying CLI updates include queued inbound delivery, failed-approval result preservation and external-tool reconnect handling. These are upstream changes, not proof a particular live busy conversation recovered.

November2 local checks:255 Node tests (including actual Electron/native cancellation, delegation, approvals, vision and slow-turn fixtures),28 UI tests, Electron/project TypeScript and isolated Vite build pass. Full lint remains blocked by5 errors in unmodified files; full format checking also fails on existing formatting/parser issues, including the unmodified vite.config.ts inline type import. This upgrade did not rerun installer/ASAR signing or Windows/Linux/live-provider validation; prior packaged receipts do not certify the new pair. Existing modified dist-react/index.html and test-results remain untouched by the isolated UI output. No global CLI/Node update, running app restart, live agent/message/memory mutation or deployment was performed. Bhavesh separately authorized source commit/push on2026-11-02. Sheilon's standalone CLI installation is a separate update.

## Canonical lookup cancellation, November2

Existing-conversation lookup and post-model-update confirmation reads have a20s deadline and the owning session's AbortSignal. Phase-specific errors are SDK_CONVERSATION_LOOKUP_TIMEOUT and SDK_CONVERSATION_CONFIRMATION_TIMEOUT; existing SDK_SESSION_CLOSED cancellation semantics remain. The read wrapper observes late failures/results even if a transport ignores abort, so failed initialization settles without the old60s outer-watchdog plus30s cleanup wait and cannot launch a late native runtime or retain pre-input capacity slots. Scope is validated before/after the read. Conversation creation/model writes are not replayed by this helper; model/tool/approval execution deadlines and stop/ownership verification are unchanged.

Vera's fetch adapter propagates either Request- or init-carried cancellation into the auth probe, stops waiting when that reader is cancelled and checks before any401 retry. Shared refresh may continue for other readers; caller cancellation does not cancel their work or bypass auth-generation/actor fences. This hardens a confirmed cancellation gap, not proof that the original network/auth/provider lookup stall is repaired. Tests use synthetic APIs and a hung loopback GET through the installed Letta client, not a replay of the user's prompt. Running Electron main must be safely rebuilt/reloaded to adopt source changes; no automatic restart or live run mutation.

## Startup deadlines, December17

Session initialization (`SDK_SESSION_INITIALIZATION_TIMEOUT`) and native process
startup (`SDK_NATIVE_STARTUP_TIMEOUT`) now each use 90,000ms. The native launch is
inside initialization, so these are overlapping budgets, not a guaranteed180s
allowance. Phase-specific read deadlines, response/stream handling, cancellation
and cleanup deadlines are unchanged. This allows slower startup; it does not
establish the cause of a failed request or automatically replay one. A running
main process must load the updated build for these values to apply.

## Specific failure visibility, December17

The conversation store now keeps a separate, redacted `errorDetails` value for
the current turn rather than discarding the runtime reason into generic guidance.
Header/sidebar error badges show the actual code or first-line message; hover
shows the fuller safe diagnostic. The bottom-of-chat failure alert receives the
error and diagnostic explicitly, so a failed send remains visible next to the
latest messages instead of only in an offscreen workspace banner. Existing stop
recovery actions remain attached to that alert; pending approval keeps its status.

Error details survive cleanup/history refresh, clear on a new accepted turn or
verified completion/stop, and remain scoped to their conversation. URLs, common
credential/token fields, raw JSON/HTML response bodies, stack frames and terminal
escapes are removed/redacted; diagnostics are bounded to4,000 characters. Safe
HTTP statuses and provider/runtime messages remain visible. Existing friendly
guidance and stop/ownership fences remain separate and unchanged. Failures that
never supplied details show Request failed; old discarded details cannot be
reconstructed from the generic status. No automatic replay is introduced.

## Conversation HTTP diagnostics, November3

`createLettaRuntimeClient` now observes only GET `/v1/conversations/<id>` metadata requests through the already selected direct/Vera fetch adapter. `[runtime-http]` records client correlation ID, attempt sequence, UUID-only conversation identifier (other/default IDs are classified without arbitrary text), source, start/headers/abort/error phase, elapsed milliseconds and HTTP status. No URL/query/header/key/body/prompt or arbitrary exception text is emitted; responses are returned untouched without cloning/reading their body. Each fetch call is observed, not retried by diagnostics. Sink failure cannot change request behavior.

This is a diagnostic patch, not a repair or proof of the recurring live HTTP stall. Direct fresh-process/Electron metadata checks can succeed while the running app times out. After a controlled main-process reload, collect the original lookup phase plus its runtime-http events: start with no headers isolates a response wait; retryable HTTP statuses followed by attempts expose SDK recovery; headers200 followed by lookup timeout points to body/parsing or subsequent SDK handling. Header arrival alone is not successful parsing, turn completion or ownership proof. No source/credential fallback, dispatcher replacement, deadline increase, prompt replay or automatic app restart is introduced. The post-answer settlement/readback wait is a separate pending investigation.

## SDK lifecycle and Stop, November3

SDK `result` is the authoritative terminal outcome, not send() completion, assistant fragments, loop status or native hints. Preserve SDK success/errorCode/errorDetail (with normal secret redaction); native hints cannot rewrite the result. UI final text prefers result.result ?? accumulated assistant text, supports result-only answers and deduplicates repeated same-client receipts. Failure presentation uses errorCode and errorDetail before legacy error; typed interrupted is not a five-minute retry diagnosis. Subsequent result-contract validation:38/38 SDK/native tests,54/54 UI tests and build pass; the full-suite baseline below predates these small result-presentation additions.

The App Server can project a child's `stream_delta` onto the parent runtime
before publishing child state. Cowork drops explicitly tagged child deltas at
the SDK socket boundary so their IDs cannot enter the parent result. The
separate child lifecycle and exact client-message ownership checks still apply.
For same-conversation traffic, the pinned SDK can also add run IDs from active
status, deltas, and terminals before checking which input they belong to.
Cowork observes the original native frames for Stop and settlement, then
filters already-proven foreign runs from the SDK-facing frames. A wholly
foreign active status is withheld rather than rewritten as an empty status.
The `sdk_foreign_*_isolated` timing stages identify the filtered frame kinds
without recording IDs or content. Unknown runs still require exact evidence;
mixed ownership and final results that still reference foreign runs fail closed.
An unverified normal result reports that its final reply could not be verified,
not that Stop failed. Fixed timing labels distinguish missing input ownership,
a wrong conversation, and an unowned run without recording their IDs or text.
If the SDK result arrives before its exact run-to-client-message mapping,
Cowork holds the original result for up to one second for the same socket's
scoped status frames. Every result run must be linked to this request; foreign
or still-unverified runs fail closed. This wait does not sync the runtime,
invoke tools, query the backend, or resend the input.

The pinned SDK session that sends a turn is also the session that owns cancellation. `send()` starts one internal `session.stream()` consumer; UI subscriptions read its recorded events and do not create competing SDK consumers. Tool cancellation does not terminate that consumer. Keep consuming the original SDK stream through its terminal result, drain owned callbacks/children, then close transport and release the client lease. `close()` is not cancellation; the adapter refuses to quietly abort an unverified owner from cleanup.

Active Stop uses public `session.abort()`, including the SDK's abort-request tracking. Raw `abort_message` loops with hand-picked run IDs are removed. Before invoking public abort, the private socket/relay boundaries still validate canonical runtime scope and OTID-correlated active run ownership. The relay refuses broad or unrelated backend cancellation, and new model submissions are blocked once stopped. If natural completion wins a Stop race, preserve the actual SDK result rather than fabricate an interruption.

For a queued-only input, select the SDK queue item whose `clientMessageId` matches this turn's own OTID and call `removeQueuedMessage(item.id)`. A successful exact-item acknowledgement is a queued-cancellation receipt, not a synthetic model result. If removal loses the start race, recheck ownership before public abort. Foreign queued/active inputs are never selected. Main-process turns not yet sent are invalidated in their local FIFO separately.

Ordinary SDK completion no longer performs Cowork's redundant run-status GET/polling, timeout retry or cached-result replay. Those implementations caused a completed SDK result to become a permanent UI error after a transient readback timeout and are removed, including obsolete generated helper output. An original SDK terminal result, correlated scope/run IDs, local drain and stable ownership are the normal gate. API status alone, reader EOF, expired timeout and `requires_approval` are not terminal proof. A native frame can trail an SDK failure result; retain the original result and await scoped local correlation rather than discard it or resend input. Fixed timing milestones distinguish SDK receipt, owned drain and final delivery.

For `SDK_INPUT_OWNERSHIP_MIXED`, look for the first `sdk_ownership_*` milestone on the same performance trace. `shared_run` means the native snapshot associates this input and another ID with the same run; `mapping_changed` means snapshots disagree on its ownership; `rejection_conflict` means the input rejection disagrees with a run mapping. A separate historical run is not a conflict. These labels contain no input or run IDs and do not establish whether a tool completed. Check prior outcomes rather than replaying the input or relaxing cancellation scope.

**Stop-only delivery check:** Native0.34.39 acknowledges local abort before its fire-and-forget backend-cancel task settles. Real native-process fixtures proved that immediately closing the host can cut off that cancellation HTTP request. After public abort and SDK terminal drain, keep the owned transport/lease alive for bounded10s read-only verification of the exact observed run IDs and account/agent/conversation. This is not a second cancel mechanism, uses a signal independent of tool Stop, and never gates ordinary successful results. API/auth/ownership/nonterminal failure retains the fence instead of claiming stopped. Shared App Servers remain alive; closing one client does not terminate neighbouring runtimes.

UI Stop state is **Stopping** until owned SDK completion/queued removal and cleanup settle; then Idle. **Nov5 admission rule:** Stopping/unverified diagnostics never permanently lock the composer or reject independent new messages. New intent is acknowledged as queued and still waits for the previous handle/FIFO plus the SDK's actual ownership checks—no controller force-clear, concurrent submission or automatic replay. Stop failure does not invalidate requests accepted after Stop. Backend-stamped `afterStop` dispatch starts a fresh UI turn while retaining prior uncertainty as a separate dismissible warning; stale old prompt/status events do not clear a pending Stop. A subsequent Stop after new intent captures the current validated controller rather than reusing an old failed target. Retrying Stop without new intent retains the original exact target. This fixes admission/UI lockup; it does not claim the underlying scoped provider-relay502 was repaired. Stop-and-continue cannot send on failed Stop. `stopState`/`stopRequestId` reject stale cleanup/results. Permission cards are not cleared optimistically. Received text and typed drafts survive failure; a failed stop-and-continue restores its typed addition only to the same still-empty selected composer. Ownership/no-controller errors no longer advise a blind five-minute resend. IPC fire-and-forget and runner-finally promises are observed.

A failed real controller remains the captured retry target. A missing/ambiguous controller produces SDK_STOP_SCOPE_UNAVAILABLE and a fenced, explicit diagnostic; it is never replaced by an invented always-failing target or a fresh SDK/model session. If the original initializing controller becomes visible, a later explicit Stop may capture that existing exact owner. No historical controller is invented, no lock is force-cleared, and old unknown executions still require reconciliation. Source changes are not evidence an already-running old controller was recovered.

Final local validation:326/328 Node tests pass under strict unhandled-rejection mode; only the2 unchanged committed email-skill wording expectations fail. All49 UI tests, Electron/project TypeScript and isolated Vite build pass; scoped lint has0 errors/warnings remain. Validation uses installed public SDK APIs, private loopback/native processes and fixture backends; live provider/account acceptance and controlled main reload remain separate. Tests cover interruption tracking, natural-completion race, one SDK consumer, callback drain, no premature close, ACK without terminal, late-terminal retry, exact queued removal/start race, foreign-input isolation and actual scoped backend cancellation delivery. The two committed email-skill wording failures remain an unrelated baseline issue. No live prompt replay/cancel, app restart, commit/push or deployment is implied.

## Scope and credentials

- Resource identity includes provider, authenticated account/workspace, explicit organization-default or selected Letta connection, and canonical conversation/agent. A different model/account or process-global active session is never a recovery target.
- A private child HOME contains non-secret settings only. The child receives a restricted environment, an ephemeral relay key and `ELECTRON_RUN_AS_NODE=1`; provider credentials and rotating Vera tokens remain in Electron main.
- The fixed-origin, authenticated HTTP relay pins connection headers, checks actor continuity before/after requests, bounds request bodies at 32 MiB and refuses redirects/path escapes. It does not expose a general proxy to the renderer.
- SDK callbacks supply the existing Cowork tools. Native built-ins are disabled. Per-session names prevent dispatch collisions/interactive-tool filtering; canonical names remain in descriptions and UI events.
- User permission modes and grants stay in Cowork's existing policy. SDK transport permissions are not business authorization. Approval updates are preserved. Plan mode is enforced again immediately before effects.
- A repeated tool-call ID returns its receipt; changed input cannot execute a second effect. A shared callback scheduler preserves file-write contention across independently arriving RPCs and child work.

## Memory, skills and tools

Native sessions use SDK **`stateless: true`**: agents/conversations remain persistent in the API, but native MemFS, mods and reflection do not compete with Cowork's existing scoped memory service. Read-only repository metadata discovery can still occur. This does not mean the agent forgets its persisted API memory.

The existing primary/shared checkout access, AgentMemory tool, memory dialog, scoped Skill roots, dirty work and credential invalidation remain in use. No checkout, shared mount or governance file is reset, moved or automatically committed/pushed by this migration. See [scoped memory behavior](agent-memory-runtime.md).

Cowork tools retain trusted agent/conversation/account/CWD context, runtime secrets, patches, extensions and explicit remote routing. Children cannot recursively call Task/Agent or widen their parent's tool subset. Different-agent children do not inherit the parent's secret environment. Existing blocking-only Task behavior and its concurrency/time limits remain.

The native `Agent` launch path is separate from that older managed-child path.
On the current pinned runtime it launches a separate CLI process; the parent App Server's
callbacks are not a child tool catalog. For Vera-managed sessions, Electron
obtains a parent grant from Vera and has Vera create the exact fork or detached
child and bind an expiring child grant. The native process receives only the
provider creation receipt. Its first input is built after it retrieves the
child's admitted Cowork definitions through the authenticated loopback relay.
Desktop discovery and dispatch share the same filtered parent tool catalog. The
child can load skills through the parent's approved project, bundled, and memory
skill roots when those tools are enabled. Skill text is not a tool or credential
grant. The child does not inherit approvals, recursive delegation, direct memory
administration, or Electron tools that launch an unscoped subprocess.

A local Letta model connection is not a managed Vera registry target. When the
parent is signed in to Vera and has the Vera gateway tools, Cowork brokers the
child's allowed native, governed graph, and configured MCP calls through the same
Vera sign-in and exact discovered tool name, without switching model providers.
Vera still checks each resource and operation. Owner-only operations such as
recursive execution, raw remote/sandbox execution and email delivery are excluded.
Without the Vera sign-in and parent gateway, the local child gets no Vera tools.

Raw agent runtime secrets are removed before the native child process starts.
Credential-backed Vera tools resolve their credentials in the existing broker.
A shell-only helper that needs a secret (for example the Tracker helper) needs
its own scoped execution route; loading the skill is not a substitute.

For a mailbox check, discover `vera_list_channels` and `vera_list_email_accounts`
through `VeraMcpListTools`, then invoke the exact returned names through
`VeraMcpCallTool` using an accessible email channel ID. Missing gateway tools
mean the child could not make the request; they do not indicate a Zoho denial.

Electron keeps both grants outside the native process and renderer. A child call
uses its own conversation, approval decision, cancellation signal and receipt
key. Stopping local work does not prove an accepted external action stopped.
Missing endpoints, stale grants and account changes fail closed without switching
routes or replaying a possibly executed call. Roll out the Vera server endpoints
before distributing a Desktop build that uses them.

## Startup latency and request-local profiling

Source update2026-10-29: low-risk first wave, not a claim about production latency. Canonical conversation/agent/account validation still happens before setup. An explicitly requested model equal to the retrieved conversation model causes no redundant PATCH/confirmation read; real changes retain update+readback validation.

Policy supersession requested later2026-10-29: after ownership validation, the memory step only constructs explicit-sync capability and marks memory_checkpoint as skipped. No automatic local Git/API refresh, background download or8s foreground wait runs on chat/delegation startup. Existing files are preserved, explicit AgentMemory sync/read/push remain, and unsynced local paths require explicit preparation. Server-side agent memory is not disabled. Secret loading has a dedicated10s read deadline plus owning cancellation signal, not an SDK-wide logical-turn deadline. Failed/late reads do not apply environment data or borrow another actor's credentials; inherited context and unavailable-secret behavior remain. Token refresh is generation-fenced across logout/login/org changes and API-client retirement, with same-generation deduplication; a cancelled reader cannot restore old auth state through a later refresh. Tests stub persistence/credential IO.

Display-name lookup uses the captured SDK account and a bounded scope+agent label cache, and does not block stream consumption. Late name completion does not emit a terminal/running UI status or change a closed turn. Native processes/private homes still launch per logical turn: there is no warm-host pool, cross-turn memory-state cache or weakened settlement/ownership policy in this wave.

`[performance]` events contain only a random traceId, fixed stage/event/outcome names and monotonic elapsedMs/durationMs. They never include prompt/text, account/agent/conversation IDs, URLs, keys, environment contents or error bodies. Continuation queue wait and runner/SDK stages share a trace; delegated SDK sessions get separate traces. Inspect conversation_lookup, previous_cleanup, model_update/model_confirm or model_unchanged, memory_checkpoint (skipped; deferred belongs to earlier traces), runtime_env, native_launch/connect/ready and input_queued. The first_stream_event milestone can be protocol metadata; first_assistant_text means nonempty assistant text received by the main process, not renderer first paint (renderer batching remains separate). Input queueing does not measure model completion. Old module-uptime timing was removed, and the object-created log no longer implies initialization finished.

Use cold/subsequent-turn live traces to identify the remaining critical path before adding scoped host pooling or broader caching. Synthetic overlap/cancellation/refresh tests and native local-API fixtures validate behavior, not savings on a live provider or the previously observed21.94s initialization gap. Rebuild/reload is required; no live model request is sent as a performance test.

### Runtime-secret RAM cache — 2026-11-17

Successful runtime environments, including empty environments, are reused across chat turns in Electron main-process RAM. The cache is private to the Vera API-client instance and scoped by server, authentication epoch, user, organization and known role/membership snapshot; entries additionally separate agent and selected Letta connection. No values are logged, injected into global `process.env`, or added to agent memory. At most128 entries are retained with LRU eviction; there is no periodic refresh or time-based expiry of successful entries.

On macOS, Cowork also saves a freshly fetched, validated application-secret
snapshot to the login Keychain. Vera remains authoritative: the Keychain item
is a write-only replica, not a cache read or offline fallback. The item is
scoped to the Vera HTTPS server, user and organization. Only environment keys
eligible for local worker injection are included. The native helper receives
values over stdin and has no read command. Cowork does not send them to Letta
Vault, the renderer, the listener or another computer. Non-macOS behavior is
unchanged and a locked or unavailable Keychain does not block a chat turn.

Fresh Vera responses replace the snapshot (an empty response removes it).
Auth invalidation and local secret writes/deletes queue removal of the affected
snapshot. Uncertain or failed Keychain operations are logged using fixed codes
without names or values. No live cross-device revocation is implied; a saved
snapshot is not proof of current access. A future listener lookup must verify
the caller and current permissions independently before using any secret.

Concurrent first reads share one bounded10s transport read. A cancelled caller stops waiting without cancelling another reader; if it was the only reader, the read may finish and fill this same authenticated cache. Auth/cache invalidation and the shared deadline still reject late data. Failed, malformed and timed-out reads never populate the cache and can be tried again on the next explicit chat turn. Existing per-turn actor validation, empty-environment degradation and child inheritance remain.

Login/logout, API-client retirement/replacement and known account/organization changes invalidate reuse. Local secret create/update/delete attempts clear before and after settlement, even on uncertain failures. Opening/refreshing Secret settings also clears values. **Edits/revocations from the web or another device are not pushed into this cache:** refresh Secret settings or restart/re-authenticate Cowork before relying on those changes. Active turns retain their original environment snapshot; this is not a retroactive cancellation/revocation mechanism or proof of current upstream permission.

`runtime_env_cache_hit`, `runtime_env_cache_miss` and `runtime_env_cache_joined` are fixed, value-free performance milestones under the existing `runtime_env` phase. Fixtures in `test/runtime-secret-cache.test.mjs` exercise actual API-client caching with synthetic requests, not credential files or live services. Rebuild/restart is required for activation; no live latency savings are claimed from fixture timings.

### Confirm cache reuse in the desktop terminal

The value-free `[runtime-secrets]` prefix now logs `cache_created`, `cache_miss`, `fetch_started`, `fetch_succeeded` (durationMs), then `runtime_env_applied` for a successful first load. A later turn should show `cache_hit` followed by `runtime_env_applied`, **without another fetch_started**. `cache_joined` means the caller waited on an existing shared read. Random cacheId/entryId values identify the in-process cache and anonymous slot; the request traceId correlates with `[performance]`. They are not account/agent/secret identifiers.

`cache_cleared` gives a fixed reason: auth_context_changed, actor_context_changed, settings_refresh, secret_write or secret_delete; capacity eviction has cache_evicted. Different cacheId values can indicate a new API-client cache/process. `inherited_env` means the parent supplied the environment; `skipped_no_vera_session` means no fetch was attempted; cache_bypassed/missing_verified_context means the authenticated identity is insufficient for caching. `fetch_failed` and runtime_env_unavailable report no raw error details. Logs contain no environment names/values, lookup keys, principal IDs, URLs or credential material. Logging failures cannot change caching behavior.

## Progressive renderer updates

Typed SDK assistant deltas are accumulated once in a per-conversation draft store. Chat views subscribe with `useSyncExternalStore`; publication is batched at50ms without replacing Zustand's global sessions tree for every token. The main chat and embedded conversation viewer use the same snapshot, including when mounted mid-turn. OTID lineage preserves chunks across fallback UUID changes without merging distinct API runs. Final results commit canonical text once and clear transient publication/timers.

Regression fixtures: `test/assistant-live-draft.test.ts`, the existing render-churn test, and `test/assistant-streaming-fixture.html` served by local Vite. The browser fixture exercises the actual hook/message component before any final result, without authentication or live model calls.

## Completion and cancellation

Completion requires the original SDK terminal result correlated to this logical input, scoped terminal evidence, settled local callbacks/children and stable ownership. There is no redundant run-status polling on normal completion. `requires_approval`, SDK reader EOF, UI removal and an expired timeout are not success or stop proof.

Cancellation blocks new local effects, waits for pending input/context work, calls public abort() on the same SDK session, consumes its terminal result, and verifies local drain plus stop-only backend cancellation delivery before closing its client transport. Queued-only work uses removeQueuedMessage for the exact own item instead. The native API backend currently uses the agent messages-cancel endpoint with an explicit run_ids body; the relay validates every ID and rejects broad cancellation. New model submissions after stop are denied. Closing a client does not tear down a pooled host; host process-group cleanup belongs to actual host shutdown.

Failed Stop retains the real control path for explicit retry. Missing control paths are diagnosed, never replaced with a fake always-failing controller. Unverified execution/cleanup keeps the conversation fenced; it is not replayed, relabelled completed or silently handed to another account. Loss of the control path or unresolved process cleanup can require reconciliation rather than a forced reset. Normal successors may await cleanup only after prior execution is already verified terminal.

The UI result callback is observational: it never sends a direct REST recovery message or claims an orphan approval was cleared. App quit waits for owned SDK cleanup; a failed verification pauses graceful quit.

## User-visible request failures

Startup/continuation/session failures must produce a visible notice, not only terminal output. Connection/server failures (including `conversation_retrieve` timeouts) show fixed guidance that the interruption may be temporary and suggest waiting about five minutes. The text does not promise recovery. Authentication, permissions, missing/mismatched agent/account/conversation, invalid model and unverified-stop failures use corrective guidance instead; an uncertain stop must not be replaced by advice to resend. Raw stacks, URLs, credential-bearing bodies and arbitrary quoted model names are not presentation text. Detailed diagnostics remain in runtime logs.

SDK cleanup can request abort after initialization fails; that is not proof the user selected Stop. Only the trusted stop callback or owning abort signal suppresses failure feedback. The failed initialization's owned cleanup settles before its IPC turn releases ownership, so an older terminal status cannot overtake a queued retry. A failure is displayed before potentially slow cleanup. Pre-initialize errors reject the awaited identity instead of leaving startup pending; no fake pending conversation is exposed.

The renderer retains terminal feedback across cleanup idle/completed statuses and history refresh, preserves failed optimistic prompts and the new-session draft, and clears it when the user explicitly starts another attempt. Pending approvals remain visible; their cancellation applies a pending terminal result rather than leaving the chat thinking. Error notices render independently of display status. Recoverable SDK/tool errors can show recovery feedback while work remains active. There is no automatic five-minute timer, resubmission or business-write retry; users must inspect already-completed actions before retrying an uncertain request.

Validation uses synthetic store event sequences, deferred ownership/stop fixtures, and server-rendered notice markup. These are not a live-user acceptance receipt. Rebuild/reload is needed to adopt the updated main process and UI. This feedback change is independent of the scheduler's agent/conversation binding validation.

## Native boundaries

- **SDK timeout distinction (verified 2026-10-23):** `LettaAgentClient.requestTimeoutMs` also arms the complete model-turn timer in SDK0.8.50, including tool/human waits. Do not set it to the 10-second handshake deadline. Production leaves that turn deadline unset; individual probe/control requests retain explicit bounded deadlines. A 12-second native fixture reproduces the previous failure and passes with this separation.
- The UI reconnect/recovery endpoint only replays live approval cards. It never auto-approves/cancels backend runs or emits a false idle state. SDK failures retain their original diagnostic if execution settlement cannot be verified.

- Native external callbacks are inline (`auto_background=false`) with a 300-second native timeout. A longer requested host-tool timeout cannot extend that native ceiling; cancellation remains subject to actual tool/process settlement.
- Native provider retries are SDK behavior, not an application replay loop. Tests verify terminal errors remain errors and are not treated as a resumable stream tail.
- Secret retrieval and shared resources still require existing server authorization; SDK installation grants no resource access.
- The seven retired WS/SSE engine files and old pump-specific tests are removed. Live plan helpers and terminal-reason classification were retained outside the retired directory. A build step prunes only their named stale generated artifacts.

## Packaging and validation

Electron Builder includes SDK/Code/search dependencies, unpacks executable assets, and unpacks Sharp's worker-side JavaScript/native dependencies. Unpacking only the `.node` files is insufficient: the separate native image worker must resolve `sharp`, `@img`, `detect-libc` and `semver` outside ASAR.

Relevant checks:

```sh
bun run transpile:electron
# Use a CLI-compatible host Node for non-Electron tests (e.g.22.23.4/24.22.1).
node --test test/*.test.mjs
bun test test/*.test.ts
bun run build
bun run lint
```

Native fixtures use only isolated local API servers/profiles. They exercise installed SDK execution, human approval/denial/correction, plan mode, vision, delegation, exact-run cancellation, receipt deduplication, retry/fencing and Electron-as-Node launch. Packaged tests can select a private validation bundle with `COWORK_SDK_TEST_PACKAGED_CLI` and `COWORK_SDK_TEST_PACKAGED_SDK`; they do not install or release it.

A macOS arm64 unsigned validation bundle is not Windows/Linux validation, a deployment, a live-provider/remote-machine test or human acceptance. Preserve those distinctions in delivery receipts. Existing worktree changes are not part of a commit unless explicitly reviewed and authorized.
