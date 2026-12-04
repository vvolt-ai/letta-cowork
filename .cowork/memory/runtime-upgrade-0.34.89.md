# Runtime upgrade to Code 0.34.89

Source/date: Bhavesh's approved dependency-installation and security-sensitive patch plan, 2026-12-04. Internal engineering context. Work in this current checkout; no worktrees, commits, pushes, restarts or deployment authorized. Preserve unrelated generated output and user files.

## Verified baseline and reuse

- Architecture: Electron main owns SDK 0.8.90 sessions and pooled local native App Servers; renderer communicates through existing preload/IPC. Read `docs/desktop-agent-sdk-runtime.md` and `docs/desktop-shared-app-server.md`, not the retired WebSocket runner paths in historical notes.
- UI: existing React feature/shared-component architecture and design conventions remain unchanged; this task changes runtime dependencies, not page layouts. Preserve streaming, approval and session state visible through those existing surfaces.
- Structure/style: runtime adapters live in `src/electron/libs/runner/sdk/` and `src/electron/services/letta-runtime/`; preparation belongs in `scripts/`. Follow repository TypeScript/formatter rules and existing fixture ownership, without unrelated refactoring.
- Existing behavior: strict SDK/Code handshake, version-bound pool identity, native Auto tool discovery, scoped MemFS-on/off hosts, and fingerprint-verified refusal preservation must remain. An access refusal must still disable unavailable memory without deleting a managed checkout.
- Upgrade baseline was Code0.34.73/SDK0.8.90. Current exact installation is Code0.34.89/SDK0.8.90; stale front-door declarations are corrected. Upstream tag/npm gitHead is 9958d38164fd838f83bdf0af4ff0713626004bf4. Validation below is distinct from activation.
- Validation/delivery: Bun owns `bun.lock`; do not create an npm lock or run broad updates. Install with lifecycle scripts disabled, then explicitly run reviewed preparation. Use isolated synthetic/native fixtures and private profiles, followed by type/build checks. No live agent-memory/provider/business action, app reload, installer or production claim.

## Approved security scope

Verify the npm artifact's SRI and exact Node/upstream-Bun bundle fingerprints before retargeting guards. Preserve all existing checks; changed bundle bytes or patch sites must fail closed. Review listener/recovery/tool-surface changes. Upgrading files may affect fresh native launches; do not restart or replay active sessions to force adoption. Keep SDK 0.8.90 unless a separately approved compatibility change is required.

## Completion receipt — 2026-12-04

- Changed: exact manifest/Bun lock, strict handshake, pool identity, Node/Bun fingerprints and fixture contracts. SDK0.8.90, client1.12.1 and Electron45.3.0 unchanged. npm SRI and both complete launcher hashes verified; tamper/unknown-version rejection retained. Frozen Bun install made no changes.
- Compatibility fix: upstream startup warmup is now metadata-only. Scoped native `list_memory` preparation is limited to a missing expected directory after device scope proof. Concurrent leases coalesce preparation before its filesystem check; existing/dirty/incomplete directories are not repaired/resynced by the bridge. Fresh status and safe checkout proof still gate input; cancellation/failure does not retry or fall back to memoryless execution. Native preparation can clone/sync; it is not a passive probe.
- Tested: Electron compile, frontend typecheck/production Vite build staged externally, **558 Node passes/2 explicit skips**, **21 renderer passes**, and three actual native integrations (fresh MemFS/dirty-note preservation, explicit Read, Auto execution/scoped SDK extra). Mixed Bun TS/TSX batch: **41 pass/55 fail**, consistent with the documented browser-storage harness limit; not an all-UI-clean claim.
- Paired backend: final build, **2732 Jest tests/292 suites**, **10 installed SDK/native fixtures**, npm lock dry-run and patch check passed. Synthetic local APIs/Git/private homes only; no live provider, real memory, messages or ERP operations.
- Limits: upstream refusal cleanup still lacks a dirty-worktree guard despite new identity/operation locks. Preserve the narrow refusal patch and retained MemFS rollout gate. No forced branch switching, cron enablement or replay. Local source review performed; delegated review failed before tools with provider-relay502, so no independent review result is claimed.
- Delivery: local changes/dependencies/docs verified; unrelated generated index/local artifacts preserved. Bhavesh subsequently authorized commit/push on2026-12-04; remote publication requires separate ref readback and is not implied by a local commit. **No app restart, installer or deployment.** Live activation/production acceptance require separate authorization.

Future action: retain an unseeded real native memory fixture in paired upgrades; pre-created `.git` directories hide initialization regressions. Recheck tagged source and full fingerprints rather than bypassing vanished patch sites. Current implementation: `docs/desktop-agent-sdk-runtime.md`.
