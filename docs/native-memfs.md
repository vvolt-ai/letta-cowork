# Native MemFS in Cowork

## Policy

Trusted desktop sessions use native MemFS by default: managed agent settings enable it and the SDK session is not stateless. Explicit internal `memoryDisabled:true` remains a memory-off compatibility/worker path. Host boundaries include actor/account, selected connection, agent, CLI version and memory policy; old memory-off hosts cannot serve an enabled request.

Before any model input is sent, initialization verifies the canonical agent/conversation, then requests fresh native device status. Its active memory directory must match the managed host's expected agent directory and contain a real non-symlink directory and `.git`. Startup waits boundedly for native checkout warmup, not indefinitely. Missing/denied/mismatched memory fails with a memory-specific error rather than silently sending a memoryless turn.

SDK0.8.90 declares `bootstrapState().memfsEnabled` but its installed implementation does not populate it. Do not use that optional typed flag as readiness proof. The verified startup emits Cowork's own `memfsEnabled` result after device/disk verification.

## Preservation and transport

The 0.34.73 package has two explicitly pinned full-bundle fingerprints: the pristine Node launcher and the exact Bun polyglot launcher produced by its own `scripts/postinstall-patches.js` on non-Windows installs with Bun available. The second fingerprint was derived from the lockfile-SRI-verified npm artifact, not accepted from an arbitrary failing install. Build/runtime guards preserve that header and reject all other bundle drift, unsupported versions and modified preservation-patch bodies. `test/native-memfs-package.test.mjs` verifies both variants before packaging on Windows, Linux and macOS without launching the CLI or mutating dependencies.

`transpile:electron` prepares the pinned0.34.73 CLI with a version/fingerprint-checked managed-memory preservation guard. In managed hosts only, access refusal still marks native memory unavailable, but no longer deletes the checkout. The host verifies the prepared bundle before launching memory-enabled CLI processes. Guard drift fails closed; stock CLI behavior outside managed hosts is unchanged.

Memory-enabled private homes are created beneath the user's `.letta/cowork-native` directory and are retained on normal/error shutdown, including uncommitted notes. Memory-off scratch homes retain their existing cleanup behavior. Retention does not mean Git publication, merging or automatic recovery of notes from an earlier home. Do not delete old homes or migrate dirty memory as routine cleanup.

Native Git uses Basic authentication and binary packets, not ordinary REST JSON. The private relay accepts its capability only for the selected agent's Git namespace and substitutes the selected provider credential internally. For Vera accounts, the existing actor-scoped fetch/JWT route retains the selected connection; Vera handles upstream Git credentials and bounded raw packets server-side. No provider key is exposed to the renderer/agent and no endpoint/identity fallback is added.

## Agent-visible memory

The runtime sets `MEMORY_DIR` and the scoped `AgentMemory` read/status capability to the verified native primary checkout, not a separate manual-cache clone. `system/` files are native pinned context; progressive files remain on-demand. The notice distinguishes available native memory from independently verified remote freshness/compiled revision. Shared discovery is not fabricated from local directories.

The native adapter supports status/list/read/search of that primary checkout. Its separate manual-cache `sync`/`push` operations are not silently redirected: unsupported native publication/refresh is reported explicitly. This does not authorize automatic commits, pushes, shared-repository changes or bypasses with credentials. Existing approved Vera native memory-writer capabilities are a separate server feature.

Memory belongs to an **agent**, not automatically to the currently signed-in person. Local actor isolation does not create a different remote repository for each person using the same agent. Keep private user profiles in authorized per-user background context, or a genuinely dedicated personal agent; do not pin every user's details to a shared agent.

## Activation and verification

Build/reload the desktop and deploy the matching Vera runtime Git transport for Vera-backed accounts. The selected agent needs authorized Git memory access and a valid MemFS setup. No real memory Git sync, user profile write, publication or installation is performed by the source change itself.

Synthetic checks: unit/native SDK fixtures, exact directory/actor isolation, missing-memory refusal, malformed Basic/Git routes and preservation. Run the real installed CLI/SDK fixture with `node test/native-memfs.integration.mjs`: it uses a temporary synthetic Git repo and local API, verifies a real profile checkout/read plus retention of an uncommitted note, and makes zero model/business requests. Compilation/configuration, successful fixture execution and live production use are separate states.
