# Dependency maintenance

## Paired runtime upgrade — Code 0.34.140 / SDK 0.8.132

Both dependencies are pinned exactly; the SDK peer is `>=0.34.140 <0.35.0`.
Letta Client 1.12.1, Electron, and Node requirements are unchanged. Registry
metadata matches the upstream tags at Code `eb75b39b05da954e22f654ad314dd7966fd07d7f`
and SDK `59abe71772822aeb137169d50cd8e3b3e30e7a52`.

Stock payload SHA-256: `f41af3671028f31f8106ea525d88f8ef799eea4422d4dd9d356d1094e073273e`.
Prepared payload SHA-256: `60398197c4eaf357ee74b0d8c8d885da853f2de62215c835b6fc62d11ebaca05`.
The MemFS preservation, Codex, and native child hooks still match the published
bundle. The SDK's run-ID accumulation is unchanged by this dependency bump.

Validated with a frozen Bun install, production build and 123 targeted tests
on Node 24.22.3. Electron's embedded Node 24.24.0 ran the prepared CLI and
reported 0.34.140.

## Paired runtime upgrade — 2027-01-01

Letta Code **0.34.139** and Agent SDK **0.8.131** replace 0.34.134 / 0.8.128.
The SDK peer is `>=0.34.139 <0.35.0`. Letta Client 1.12.1, Electron and Node
requirements are unchanged. npm metadata matches upstream tags at Code
`16319126971828c78c88f1857b79cb730001b32f` and SDK
`bcff6fe103c39142b289d66e9d9b8d35d4f7c4e2`.

Stock payload SHA-256: `7564b6afd764371a069a4f3bd3ca21d948ed801cd0a49b4413d5bbd2e04e351e`.
Prepared payload SHA-256: `ebe12ffc508f9432772fd67aa53327f8fd491e3d68d883407ab3a4d116499769`.
The Codex MCP discovery guard now targets upstream's `discoverServers` call.
Cowork-managed Codex still skips upstream discovery; unmanaged execution keeps
the upstream behavior. All other patch anchors matched, and a second preparation
produced the exact same payload. No running app reload or release is implied.

Frozen Bun installation, the production build, and the installed native-memory
and native-tool integrations passed on Node 24.22.3. Electron 45.8.2's bundled
Node 24.24.0 satisfies the published CLI engine range and ran the prepared
CLI's version check. All 151 targeted runtime tests passed serially.

## Paired runtime upgrade — 2026-12-31

Letta Code **0.34.134** and Agent SDK **0.8.128** replace 0.34.130 / 0.8.124.
The SDK peer is `>=0.34.134 <0.35.0`. Letta Client 1.12.1, Electron, and Node
requirements are unchanged. npm metadata matches the upstream Git tags at Code
`901fddd6b81f23c9b67aff6d7ee877c296f7d881` and SDK
`213dfd718109ba1700d4dd1e7c540fcd90908998`.

Stock payload SHA-256: `a59b97d83fcca5fa05d9730a710d41775a90c5abc247751fb1af37b60f705f8d`.
Prepared payload SHA-256: `cc0e731a3eef86c206a63dd072e50d3ff2b59c4e3b53cae98d02f7852b9b5c06`.
Patch anchors and idempotent preparation were verified against the published
bundle. The exact runtime verification remains in force. No running app reload
or installer release is implied.

On Node 24.22.3, a frozen Bun install and the Electron/renderer build passed.
The focused desktop suite passed serially (212 passed, one Windows-only
skip on macOS), and both installed native integrations passed. The parallel
run hit two process-lifecycle fixture failures; both passed on the serial
rerun. The broader UI suite recorded 223 passes and one pre-existing
scheduler source assertion failure, unchanged from the pre-upgrade checkout.

## Paired runtime upgrade — 2026-12-30

Letta Code **0.34.130** / Agent SDK **0.8.124** replace 0.34.128 / 0.8.122.
The SDK peer is `>=0.34.130 <0.35.0`. Letta Client 1.12.1, Electron, and Node
requirements are unchanged. npm integrity and Git tags match Code revision
`02d303efe664c57042e80932614488447a5b8761` and SDK revision
`4606ae5799c8bb8b1d76c675b36afcad99531e97`.

Stock payload SHA-256: `ae0a17bd548d257f14f635602625b509a4f08cdfa77ee39acfed04a1ae0d8ef1`.
Prepared payload SHA-256: `970b9374bfa72d9831f5c06e4f127a127696f7e25401f8f28d1e99ece3bd399f`.
All managed patch anchors match and preparation is idempotent. The Code release
fixes provider-timeout replay and listener eviction during recorded recovery.
Local MCP settings and grants are unchanged by this dependency upgrade.

On Node 24.22.3, a frozen Bun install, Electron and renderer builds, and
136 focused tests passed, with one Windows-only test skipped on macOS. The
running app and registered listener were not restarted.

## Paired runtime upgrade — 2026-12-29

Letta Code **0.34.128** / Agent SDK **0.8.122** replace 0.34.126 / 0.8.120.
The SDK peer is `>=0.34.128 <0.35.0`; Letta Client 1.12.1, Electron, and the
Node requirements are unchanged. The npm artifacts match Code tag revision
`d9219f0e84e1dc3473c92d8b74fcca8df069d5ae` and SDK tag revision
`c5385d59fbfe17857ad9fc4d3aaa9feca9a4a114`.

Stock payload SHA-256: `1e324eada9744b1b5da0a3eb0a067de1f4417bb36227b717f72806a273bd5910`.
Prepared payload SHA-256: `1ca54f135c409aedba5b778f35ef073e8ddb25788bb0502b276e3da160cb5094`.
Existing native patches and the listener’s sign-in and connection markers
match the upgraded bundle. The frozen Bun install, Electron/renderer build,
and 99 focused tests passed on Node 24.22.3; the Windows-only test was skipped
on macOS. This source upgrade does not restart Cowork or verify live Windows
enrollment.

## Compatible dependency refresh — 2026-12-28

Cowork uses Electron **45.8.2**, `node-abi` **4.45.0**, Playwright **1.66.1**,
Vite **8.4.6**, and the matching React plugin **6.4.0**. The Bun lock also
updates Radix dialog/dropdown, node-cron, Zustand, Undici **7.30.5**, ws **8.23.4**
(including its override), lint tooling, and compatible browser-target/IP overrides.

TypeScript and its LSP alias remain on **6.0.3** because typescript-eslint 8.77.0
requires `<6.1.0`. ESLint stays on 9 for eslint-plugin-import. The ONNX Web pin
matches Transformers' exact WASM/JS dependency; upgrading the standalone pin would
split those assets. Undici 8 and other override major changes are separate
migrations, including the known tar 8 incompatibility with node-gyp's extractor.

Frozen Bun install and production build passed, with 121 runtime checks, 50 UI
tests, and 4 macOS arm64 Electron checks (Node 24.24.0 / ABI 150, including PTY
and Sharp). The synthetic voice fixture passed in Chrome and the Chromium build
matched to Playwright 1.66.1. Isolated validation did not restart the installed app.

## Paired runtime upgrade — 2026-12-28

Letta Code **0.34.126** / Agent SDK **0.8.120** replace 0.34.125 / 0.8.118.
The SDK peer is `>=0.34.126 <0.35.0`; Letta Client 1.12.1, Electron, and Node
requirements are unchanged. The npm artifacts match Code tag revision
`4fd9905d8db8e0c82cb7eaabbd58d681eaeec744` and SDK tag revision
`016b3d34b7addeb03468ea4913dfa9fb669349dc`.

Stock payload SHA-256: `c8bcb86ff27e85fb826ffa8f8503c646700c5a386969662357fc2a22402f4ccf`.
Prepared payload SHA-256: `60fe65b54ba94f7677bdd1912af3d60c151bf1bc5289ec141d7ae6422c3fb7bf`.
The Codex spawn hook uses upstream's new argument list. All patch sites remain
exact, preparation is idempotent, and Node/Bun launcher fingerprints are unchanged.
The frozen Bun install, Electron/renderer build, and 137 focused checks passed
on Node 24.22.3, including the default stdio regression. The app was not restarted.

## Paired runtime upgrade — 2026-12-27

Letta Code **0.34.125** and Agent SDK **0.8.118** replace 0.34.121 / 0.8.115.
SDK peer: `>=0.34.124 <0.35.0`. Letta Client 1.12.1, Electron and Node
requirements are unchanged. Bun lock changes cover the pair and Code's
Pi AI dependencies. The npm artifacts identify Code
`a2b767bf75687bb11e22e4ddc46c8cb87a463bd6` and SDK
`3a41a59c62aba7807fe5ab82743c30a29520a9b8`.

Stock payload SHA-256: `167fac9ffacdc2b901fbf3a52bc56d4c4183cf5e6d716bebd0f4ba3140a3034f`.
Prepared payload SHA-256: `3bc48e80d298af9c1b3333827462f50262e394990e4e6444dff15d55f9f516c3`.
The existing managed patch anchors apply unchanged and preparation is idempotent.
The native handshake and pool identity move with the pin. See the
[runtime contract](desktop-agent-sdk-runtime.md#current-pair--2026-12-27-activation-separate).
The frozen Bun install, Electron/renderer build, and 124 focused runtime
checks passed on Node 24.22.3. The running app was not restarted.

## Paired runtime upgrade — 2026-12-25

Letta Code **0.34.121** and Agent SDK **0.8.115** replace 0.34.120 / 0.8.114.
SDK peer: `>=0.34.121 <0.35.0`. Letta Client 1.12.1 and Node requirements are
unchanged. The upgrade is independent of the pending Desktop Inbox cleanup.
Registry SHA-512 integrity and stable tags match Code
`1fed254b5c6534726644c1bbfbb7c5e1f35537fe` and SDK
`6352f0fecebdd0fd051df2a72abd09117624574a`.

Stock payload SHA-256: `4e6743496ca476635fe663a5db44668da9bb290d3db899dfb37c9235b7a183e8`.
Prepared payload SHA-256: `b57e7a1bd3906332197bc666e730ebeeae2949723044b7e378e1cae29e8fa2b5`.
The existing native patch anchors apply and preparation is idempotent. See the
[runtime contract](desktop-agent-sdk-runtime.md#current-pair--2026-12-25-activation-separate).
The isolated Electron and renderer build passed on Node 22.23.4 using the frozen
Bun lock. Serial runtime checks passed 163 of 166, including native child turns
and cancellation. The three MemFS readiness/status failures also reproduce with
the previous Code/SDK pair and existing checkout edits. The running app and
registered listener were not restarted.

## Paired runtime upgrade — 2026-12-24

Letta Code **0.34.120** and Agent SDK **0.8.114** replace 0.34.117 / 0.8.111.
The SDK requires Code `>=0.34.120 <0.35.0`. Bun lock changes are limited to
the pair. Letta Client 1.12.1, Electron and Node requirements are unchanged.
Registry SHA-512 integrity and the stable tags match Code
`60363f7d9977e62ea963f8188efa354aafd00b40` and SDK
`12f7f5c1f0fef1e9a127f6723daba0f7c2e88022`.

Stock payload SHA-256: `7079560302ad8f7519b908845e7e104282e248d6007f1b6e80017c929d26bf7c`.
Prepared payload SHA-256: `c56da3f19126641e8f61136b2965df6272c3706cccbf61bfcbefbdbdd87b0b0f`.
Existing patch anchors still apply exactly once and preparation is idempotent.
See the [runtime contract](desktop-agent-sdk-runtime.md#previous-pair--2026-12-24-historical-receipt).
Electron and renderer checks and the isolated Vite build passed. All 120 focused
Node tests passed with the upgrade on top of the committed session behavior.
The current checkout retains separate local changes to session readiness; with
those present, two MemFS readiness tests fail (118 of 120 pass).
This upgrade does not verify live MemFS sync or activate the installed app.

## Paired runtime upgrade — 2026-12-23

Exact Letta Code **0.34.117** / Agent SDK **0.8.111** replace 0.34.110 / 0.8.104.
The SDK peer requires Code `>=0.34.117 <0.35.0`. Bun lock changes are limited to
the two package records and pins. Direct Letta Client 1.12.1 and Node engines
are unchanged. Published tarball integrity and source tags match Code
`46f561cd6711cdc8222be509e1bc80c8ecb77c9c` and SDK
`1f8086c9d3ef3a3897d69440eba52227569439fa`.

Stock payload SHA-256: `c1de8796e231630daf8ce640bd0ae01ebc2bd65fb22cba7daefe6479f851794a`.
Prepared payload SHA-256: `5097dd1cddb7b5726bf7e78437ead331536bfc9507750fe1a6a9af13e8fafbe7`.
All existing MemFS/Codex patch anchors still match exactly once. See the
[runtime contract](desktop-agent-sdk-runtime.md#previous-pair--2026-12-23-historical-receipt)
for changes and product limits. Installing dependencies does not restart Cowork.

Electron/renderer build and the composer browser fixtures passed. The staged
runtime passed 88 focused Node tests, including MemFS readiness and startup.
The wider UI suite still has the pre-existing schedule-picker source assertion
failure; no broader clean-suite result is claimed.

## Paired runtime upgrade — 2026-12-20

Exact Letta Code **0.34.110** and Agent SDK **0.8.104** replace 0.34.105 and
0.8.100. The SDK peer requires Code `>=0.34.110 <0.35.0`. The Bun lock changes
only the two direct package records and pins. Letta Client 1.12.1, Electron,
Node engine requirements, and the direct Undici dependency are unchanged.
Published revisions: Code `e5055585ab275dc00cd48cf2c78f9c5ac3e666c2`,
SDK `4806ce4ff18c3c90d3f4930311052da66206698b`.

Stock runtime SHA-256: `7e6e05b3567d7dd5dccf6083dc85be92f699c040693c137938c277b36a8e4af3`.
Prepared MemFS/Codex SHA-256: `9094c0cc82cae8a26913934c9689242fadf5e1bdb962ba4e1e0c64b7ef293013`.
Both upstream launcher fingerprints and all managed patch sites are unchanged.
Registry SHA-512 integrity and the stable Code tag matched the published artifacts.
Electron TypeScript and an isolated renderer build passed; Node tests: **669 passed,
2 skipped**. UI tests: **220 passed, 1 pre-existing failure** in the schedule-picker
source assertion. See the [runtime contract](desktop-agent-sdk-runtime.md). Local
source validation does not rebuild an installer or activate a running app.

## Packaged desktop startup — Undici

The Zoho desktop module imports `undici` while desktop services load. A
development install happened to provide it transitively, but the macOS production
bundle omitted it and stopped after `splash_prepared` with `ERR_MODULE_NOT_FOUND`.
Keep `undici` as a direct production dependency; the Bun lock retains the existing
7.30.2 resolution. No mail API behavior changes.

Before uploading the macOS installer, CI now runs
`node scripts/smoke-packaged-desktop.mjs "dist/mac-arm64/Vera Cowork.app"`.
It imports the desktop services from the actual ASAR in Electron with a temporary
profile and no inherited account environment. It does not initialize services,
register login items, or establish that the full UI or a live account connects.

## Paired runtime upgrade — 2026-12-18

Exact Code **0.34.105** / SDK **0.8.100** replace 0.34.103 / 0.8.98. The Bun
lock changes only the two package pins and their records; client1.12.1 and
Electron are unchanged. The Code Node26 floor advances to 26.15.1; supported
Node22/24 floors are unchanged. Registry tarball SRI was checked against both
downloaded artifacts. Verified upstream revisions: Code
`25351cbc27d9e5d416ad4faacb5ba49fd8da35e1` (`v0.34.105`), SDK
`a22eb0d5cb59b2bd472160380e62ea5c84f636d7`.

Stock SHA-256: `492e2ce456ed778c6d27dfa4979f9c8ce05fbadabe7d030b3766c125d861a628`.
Prepared MemFS/Codex SHA-256:
`325e696f8949d86df53365e392ba2142da93aa72cb1928a238ca754170bbb56d`.
Both launcher fingerprints are unchanged; all existing guarded patch sites remain
unique and idempotent. See [runtime contract](desktop-agent-sdk-runtime.md).

Local Electron/project TypeScript and isolated renderer builds passed. Node
regressions and native fixtures: **659 passed, 2 skipped**. UI/state: **220 passed,
1 pre-existing failure**: the schedule-picker source assertion still expects
`SchedulesPanel` in `App.tsx` after workspace parity replaced it. No unrelated
source or generated renderer output was changed. No live provider request,
running-app restart, packaging, deployment, commit or push.

## Paired runtime upgrade — 2026-12-17

Exact Code0.34.103 / SDK0.8.98 replace0.34.101 /0.8.96. npm stable metadata,
tarball SRI and Code's stable tag were checked; SDK's Code peer floor advances to
`>=0.34.103 <0.35.0`. The Bun lock changes only these two package records/pins.
Client1.12.1 and the Electron/Node engine floor are unchanged.

Stock payload SHA-256: `4da17e15c26fdc47d16c18c76fade0130144d9a45f9efa205480a4f3d15c8cce`.
Prepared MemFS/Codex payload SHA-256:
`e3b33d563ff72f542561aa4be912f4e6a445e651a15647acd1f86044e1840b04`.
Updated strict handshake/pool identity, exact Node/Bun launcher fingerprints and
the two changed Codex patch sites. Keep upstream async managed spawning and reject
automatic parent cloud/browser MCP imports for configured desktop workers. Do not
bypass version/hash/site-count checks or re-enable checkout removal on refusals.

Installed from the locked graph with scripts disabled, followed by reviewed native
preparation. See [runtime contract](desktop-agent-sdk-runtime.md). Validation uses
synthetic APIs/private profiles; installation does not update the running app.
No global CLI update, production request, restart, deployment, commit or push.

Validation: desktop/project TypeScript and isolated renderer builds pass;
**655 Node tests** pass (**2 skipped**) with bounded native-worker concurrency,
and **216 UI/state tests** pass. This includes actual native SDK approval, memory,
worker progress/completion, async managed Codex launch and combined-patch integrity.
Changed native integration lint has0 errors; existing warnings remain.

## Local desktop channel retirement — 2026-12-17

Removed the unused local Slack bridge, auto-start, status events and IPC/preload
controls after the packaged Slack Socket Mode/Undici error-disconnect recursion
caused an idle/reconnect main-process stack overflow. Removed direct Slack Bolt
and its exclusive transitive dependencies from the Bun graph. After retiring all
four bridges, the remaining graph hoists Undici7.30.2. Shared HTTP/WebSocket
dependencies remain for their other consumers; the recursive Slack caller is gone.

The same retirement now includes local WhatsApp, Telegram and Discord, their
shared responder/upload helpers, the config loader/writer, startup hooks and
legacy IPC/preload controls. Removed direct Baileys, Discord.js, Pino and
qrcode-terminal dependencies. Shared `qrcode` remains for Vera channel QR UI;
shared networking dependencies remain. Vera/server-managed channels are unchanged.
Existing local settings and WhatsApp session files are neither read nor erased.

Clean Windows CI exposed an implicit type dependency: native controls and the
remote runner still import `ws`, but Discord had supplied `@types/ws` transitively.
Declare `@types/ws`8.18.2 directly as a dev dependency and lock it. Local leftover
declarations can mask this failure; validate with a fresh dependency fixture as
well as desktop TypeScript compilation. Do not replace the missing types with
`any` declarations or suppress strict checking.

The build prunes every named retired bridge/helper/handler output and source map
so incremental packaging cannot retain a local runtime. Tests assert that local
startup/IPC/dependencies are absent, Vera channel UI/API remains, and stale outputs
are pruned. Source validation does not update the installed application;
a new build and normal restart are required. No installed app/profile was changed.

## Compatible/security dependency refresh — 2026-12-16

Fresh registry metadata was checked for every direct package and override, not
only Bun's cached outdated table (which missed Electron45.7.0). Bun remains the
only lock owner; no npm lock was created. Code0.34.101 / SDK0.8.96, Letta
client1.12.1, compiler/typescript-lsp6.0.3 and installer26.18.0 peers are unchanged.

### Applied locally

| Group | Updates |
|---|---|
| Desktop/native | Electron45.3.0 → **45.7.0**, actual embedded Node24.23.0 / ABI150 on darwin-arm64; node-abi4.40.0 →4.43.0; Sharp0.35.5 →0.35.6 |
| Runtime/UI | Radix dialog1.3.4/dropdown2.2.4; Slack Bolt5.2.0; highlight.js11.13.0; ws8.23.2 |
| Build/types | Vite8.4.4/plugin-react6.3.1; concurrently10.1.0; Node types26.6.12/React types19.3.4 |
| Supported lint/format | typescript-eslint8.76.0; Prettier3.10.3; eslint-config-prettier10.2.0; TS resolver4.4.6; globals17.15.0; ESLint stays9.39.5 |
| Compatible overrides | baseline-browser-mapping2.11.44, browserslist4.29.6, Hono4.13.27, form-data4.0.7, ip-address10.7.7, qs6.17.2 |
| Security overrides | cross-spawn7.1.2 (all inspected consumers already use7.x); tar7.5.24, not8.x; ws8.23.2 |

Lifecycle scripts were disabled. Only the reviewed Electron binary installer and
strict existing Letta MemFS preparation were explicitly run; no native rebuild,
browser download, app restart or installer release was performed. The new graph
hoists Undici7, which no longer exports `File`: attachment construction now uses
Node's built-in File/FormData together with ArrayBuffer-backed copied bytes.
Synthetic multipart metadata/content tests exercise this without any email send.

### Security findings and rejected unsafe fixes

Fresh advisory records changed from **1 critical /24 high /5 moderate /1 low** to
**0 critical /21 high /5 moderate /1 low**. These are advisory records, not proven
exploits or distinct vulnerable-package counts. **This is not a clean audit or
production security approval.** Remaining packages are tar, glob, minimatch and
semver, including the packager's restricted semver7.7.x branch.

Audit coverage is the installed package graph, not all embedded code. The pinned
native CLI also contains bundled cross-spawn code; a package override does not
rewrite that fingerprint-protected payload. Its Windows security behavior was
not established here. Do not equate zero critical package-graph records with a
verified fix for every bundled dependency or an all-platform clean bill of health.

Tar8.1.9 was inspected and trialed because it clears the reported archive
advisories. It is **not compatible with the current node-gyp consumer**:
`tar.extract(options)` no longer returns its required streaming writable and
throws `extract needs input or file`. The trial was reverted to the newest
compatible7.5.24 patch before final validation. Do not force tar8 globally just
to produce a green audit. An upstream rebuild/packager migration or separately
reviewed adapter is required; the remaining archive advisories are an explicit
release risk, not silently waived.

TS7 stays held because typescript-eslint supports `<6.1.0`; ESLint10/@eslint/js10
stay held because eslint-plugin-import declares support through9. Baileys7.2.3
needs a prerelease-to-stable auth/session migration review. Playwright1.66 needs
browser-binary/protocol validation; it stays1.65.1 without downloading browsers.
The node-cron types stub and unrelated override major families are not forced
across consumers. Newest does not automatically mean compatible or necessary.

### Validation and delivery boundary

Electron/renderer types and production builds pass; renderer output was directed
to a fresh temporary build directory, preserving the already-dirty generated
index. **619 Node tests pass /2 skip**, **190 UI/state tests pass**, **3 installed
native SDK integrations pass**, and **15 real Electron45.7 checks pass**. These cover
legacy JSON retention, PTY execution, Sharp processing,
multipart bytes, app-builder archive creation and node-gyp file/stream header
extraction. These use synthetic files, private profiles and local APIs, not live
customer settings, memory/model access or business writes.

Frozen Bun installation passes without changes. Repository lint remains at its
prior **7 errors /1216 warnings** and formatting still reports **429 files**;
there was no bulk rewrite. The separate pending environment/Stop work and dirty
renderer were fingerprinted and preserved. No commit, push, app activation,
other-platform physical validation or release is included in this work.

## Paired runtime upgrade — 2026-12-16

Desktop-only: exact Code **0.34.101** / SDK **0.8.96** replace 0.34.98 / 0.8.93.
Registry `latest` was checked for both packages. Code's stable tag and npm gitHead
agree on `13eea2da134dc0ec546989c4b601031071ca5e17`; SDK gitHead is
`7eb0aee911760ab71e15c62fbea1564249e20ef8`. Both downloaded tarballs passed
SHA-512 SRI verification. SDK's peer floor is `>=0.34.101 <0.35.0`; its source
delta changes package/version metadata only. Node/Electron requirements and all
other dependency resolutions are unchanged.

The stock native payload SHA-256 is
`1b4aa1d82b018fea77580521106d4ae6f272a0553e0a879809564b5784bf5c2a`.
The install hook and Node/Bun launcher fingerprints are unchanged. The single
access-refusal cleanup site was reviewed before updating the strict preservation
fingerprint, handshake, pooled-host boundary and regression pins. Refusal marking,
scope/ownership checks, approvals and cancellation were not relaxed. Installed
SDK entry bytes match the verified artifact. Install used `--ignore-scripts`,
followed only by Cowork's reviewed strict preparation; frozen Bun installation
reports no changes. No broad dependency/audit update or advisory-count claim.

Validation: Electron compilation and renderer/types production build pass; the
renderer was built to a temporary directory to preserve the existing dirty
`dist-react/index.html`. **613 Node tests pass / 2 skipped**, **190 UI/state
tests** and **3 installed-runtime integrations** pass, including synthetic MemFS and explicit/Auto native tool
registration. The initial full Node run exposed three pre-existing stale fixture
checks in unchanged source: the conversation wrapper VM lacked registry/config
dependencies, and the gateway fixture allowed 2000 bytes despite its current
2028-byte payload. Tests now include registry admission/denial and retain the exact
gateway schema fingerprint, safety wording and a 2-KiB payload budget.

Repository-wide static checks are not clean: lint reports **7 errors / 1216
warnings**, with all seven errors in files unchanged since HEAD; formatting
reports **429 files**. No bulk lint/format rewrite was applied. `git diff --check`
passes. Pre-existing session/pool edits and the dirty renderer/architecture files
were verified preserved, not reset.

Scope: current desktop checkout only. No backend/global CLI upgrade, app restart,
installer, real-provider/customer-memory operation, GUI/nut.js installation,
commit, push or deployment. Already-running sessions are not activated by changing
the installed files; reload/restart and live acceptance remain separate actions.

## Paired runtime upgrade — 2026-12-09

Desktop app version is **2.0.2**, per Bhavesh's release-version request. This changes packaged app/update-check identity, not the embedded Code/SDK version numbers. It does not create an installer, tag or published release-feed entry.

Commit and push of this migration were separately authorized on2026-12-09; deployment and live reload remain separate actions.

Changed-source desktop lint has0 errors (150 warnings). Server release-contract lint is clean, but `sdk-session.ts` still reports55 errors/3 warnings; a read-only lint of committed HEAD has the same rule/location counts. This existing formatting/lint debt was not mass-rewritten as part of the upgrade.

Code **0.34.98** / SDK **0.8.93** replace0.34.97 /0.8.92 together. Exact registry artifacts passed SHA-512 SRI verification; SDK peer floor is now `>=0.34.98 <0.35.0`. Native stock payload fingerprint is `0991275b5174beb31c498c95edeca9a178f5427628b82eb1a51a4ab4d9ab9275`; the launcher hash and Node/Electron engines are unchanged. Install used `--ignore-scripts`, followed only by reviewed strict preparation. Frozen Bun resolution reports no changes. No broad dependency/audit update or new advisory-count claim.

Validation: desktop build, **562 Node tests passed /2 skipped**, **159 UI/state tests** using the committed in-memory Storage fixture, and **2 installed native integrations** pass. Vera paired build, **2,789 Jest tests /295 suites** and **10 installed SDK/native fixtures** pass. Local fixtures use synthetic services/private profiles; no live provider/customer memory operation. The unrelated tracked renderer artifact was preserved byte-for-byte. Repository-wide lint/format debt from the prior receipt is not claimed fixed. No installer, global CLI upgrade, live reload, commit/push or deployment. [Feature/activation boundaries](desktop-agent-sdk-runtime.md).

## Paired runtime upgrade — 2026-12-08

Exact Code **0.34.97** / SDK **0.8.92** replace Code0.34.93 / SDK0.8.90. Registry `latest`, the stable tag and npm gitHead agree on Code `c91d44d89f0b0f582a73ae35f0520c71ae30d0ba`; SDK gitHead is `73ac4d930d0a6d09b8cfce4bcf9b9accff1bccf1`. SHA-512 tarball integrity checks passed before installation. The new SDK requires Code `>=0.34.97 <0.35.0`. Bun install used `--ignore-scripts`; only the reviewed native-preservation preparation was run. Runtime and separate Node/Bun wrapper fingerprints remain strict. No global CLI update or native binary/framework upgrade.

Bun lock changes are confined to the selected pair and the runtime's nested SDK/React graph. Handshake, private-host pool version key and regression pins are aligned. Full desktop build and **562 Node tests pass / 2 explicit skips**; Vera paired build, **2,777 Jest tests** and **10 installed native fixtures** also pass. The pre-existing tracked renderer artifact was preserved byte-for-byte around the build. Existing dirty files, dependencies outside the intended runtime subtree and active processes were not reset. No fresh audit/advisory-count claim, release installer, running-app reload, commit/push or deployment is implied.

[Migration scope and upstream-only/design-required features](desktop-agent-sdk-runtime.md) distinguish embedded native behavior from new product APIs. In particular, no Google Workspace access, arbitrary sandbox setting or additional server tools are enabled by changing the pin. Hosted MemFS Git429 remains a separate issue.

Additional desktop checks: **159 Bun UI/state tests** pass with `bun test --preload ./test/browser-storage.fixture.cjs test/*.test.ts test/*.test.tsx`; the unprepared Bun invocation fails because it lacks browser `localStorage`, not because a new runtime was requested. The fixture is in-memory and never loads user application storage. **2 installed native integration fixtures** and frozen Bun installation also pass. Repo-wide lint/format are not clean: lint reports7 errors in unchanged files and formatting reports420 files; no broad formatting cleanup is included.

## Code-only runtime upgrade — 2026-12-07

Exact Code0.34.93 replaces0.34.89; SDK0.8.90 remains the current compatible SDK. The published npm artifact's SHA-512 SRI and upstream gitHead `b644248009b968dc7460c0c1065465f5c132bfe8` were verified before installation. Bun installed with lifecycle scripts disabled; strict preparation and runtime fingerprints remain required. Node/Electron engines, other direct dependencies and global CLI installs are unchanged. No broad audit fix or fresh advisory-count claim.

The exported runtime payload remains root `letta.js`, while the upstream CLI/Bun launcher moved to `dist/letta.js`. Tests now verify both wrapper variants and one common runtime-payload fingerprint, rejecting invented root-header variants. The paired backend retains replay/cron/MemFS guards with its scoped recovery callback adapted to the tagged source. Validation/activation receipts are separate; see [current runtime pair](desktop-agent-sdk-runtime.md).

Verified locally: Electron compilation, renderer typecheck/temporary production build, **561 Node passes/2 explicit skips**, **44 targeted renderer/store passes**, and three installed native fixtures (fresh MemFS/dirty-note preservation, explicit Read, Auto tools/scoped extra). Frozen Bun install reports no changes; backend npm CI dry-run passes. Scoped runtime lint has0 errors with existing style warnings; no all-repository lint/audit claim. Tests use synthetic local APIs/Git/profiles, not real providers or agent memory. No commit/push, restart, installer or deployment is implied.

## Code-only runtime upgrade — 2026-12-04

Exact Code0.34.89 replaces0.34.73; SDK0.8.90, Electron45.3.0 and engine requirements remain unchanged. Bun installed with lifecycle scripts disabled; reviewed preparation verifies artifact/launcher fingerprints and rejects drift. The handshake, pool identity and contract fixtures use the new exact version. No broad audit fix or fresh vulnerability-count claim.

Real native MemFS fixtures exposed upstream's metadata-only startup warmup. A bounded, scoped, fresh-directory-only native memory-list preparation retains checkout-before-input safety. Concurrent leases coalesce preparation; existing/dirty directories are not resynced by the bridge. No memoryless fallback, forced branch change or adapter authorization relaxation. See [current pair and rollout limits](desktop-agent-sdk-runtime.md).

Verified: Electron/renderer type and production build checks, **558 Node passes/2 skips**, **21 renderer passes**, three installed native integrations and unchanged frozen Bun install. Mixed Bun TS/TSX remains **41 pass/55 fail**, consistent with its documented browser-storage harness limit; not an all-UI-clean result. Renderer output was staged externally, preserving the existing generated index. Details: `.cowork/memory/runtime-upgrade-0.34.89.md`. No live provider/memory/business operation, restart, installer or deployment. Commit/push subsequently authorized2026-12-04; publication requires remote ref verification.

## Code-only runtime upgrade — 2026-11-30

Exact Letta Code0.34.73 replaces0.34.63; SDK0.8.90, Electron and other direct pins are unchanged. Bun lock and native handshake/pool identity match the installed Code package. Full build,45 targeted runtime tests, broad Node suite448 pass/2 explicit skips and frozen Bun installation pass. No fresh audit count, all-UI-tests claim, app reload or release is inferred. See [current runtime pair and retained backend MemFS rollout gate](desktop-agent-sdk-runtime.md).

## Applied compatible updates — 2026-11-26

Bun-owned package.json/bun.lock now include compatible updates: ws8.23.0 (direct pin/override aligned), Playwright1.65.1 (no browser installation), @types/node26.6.11, @types/react19.3.3, react-refresh lint plugin0.5.8, typescript-eslint8.74.0 and explicit Prettier3.10.1. Compatible fresh transitive resolution removed the reported Undici/brace-expansion/Hono high/low findings without forcing one major across their consumers. An interrupted partial lock needed re-resolution; final frozen Bun install passes without changes. No npm lock was introduced.

Fresh Bun audit: **2 moderate,0 high/critical/low** advisory records, remaining in glob/minimatch. The previous17-high/24-moderate/6-low record below is pre-update, not current. These remaining majors were not forced. Electron45.3.0/embedded Node24.22.2/ABI150, SDK0.8.90/Code0.34.63, TypeScript6.0.3 and its LSP alias remain exact; Electron45.5/Code0.34.71 and held framework/lint majors are not claimed adopted.

Validation: full TypeScript/Vite build staged outside the existing generated renderer; supported shell Node24.22.3 broad suite **412 pass,2 skip**; selected Electron-native dependency/PTy/Sharp/auth/isolation tests **25 pass**; renderer TSX tests **18 pass**; frozen Bun install passes. A monolithic all-tests run under Electron timed out and was not counted as passing; no remaining test process was observed. The mixed Bun TS/TSX invocation produced55 failures, dominated by absent browser localStorage in store helpers (38 pass); no unrelated persistence/test-harness refactor is included. Do not advertise all UI tests clean or infer exploitation/production acceptance from advisory counts. Native model/process fixtures use temporary data only; no app restart, installer, real provider/message/ERP action or live memory change occurred.

## Pre-update review — 2026-11-26

Source: current manifest/installed graph, read-only npm outdated (metadata comparison only), Bun audit and fresh registry peer/version queries. Bun remains the authoritative installer/lock owner. No npm lock was created; no packages, overrides, lockfiles or global runtimes were changed. Older install/test receipts below are historical, not validation of new candidates.

### Verified baseline and corrections

- Exact SDK **0.8.90**, Code **0.34.63**, Letta client **1.12.1** remain declared/installed. Fresh registry queries report SDK latest0.8.90 and Code latest **0.34.71**. The outdated command initially returned Code latest0.34.23, inconsistent with fresh `npm view ... --prefer-online` version/dist-tags. Never downgrade the verified pair to the older tag or blindly replace it from one outdated report.
- SDK0.8.90's Code peer interval is `>=0.34.60 <0.35.0`. Candidate0.34.71 fits that interval but still needs the pair's native-version/diagnostic patch and installed SDK tests; it is not adopted by this review.
- Actual Electron binary reports **45.3.0 / Node24.22.2 / ABI150 / darwin-arm64**. This establishes that local binary only, not a running packaged app or other OS. The shell Node **22.22.3** is below Code's `^22.23.4 || ^24.22.1 || ^26.12.1` requirement; use the supported embedded/project runtime for release checks rather than suppressing engines.
- Compiler and typescript-lsp alias remain **6.0.3**. Do not migrate just because registry latest is7.0.2.
- `format` and `format:check` invoke Prettier, but this desktop manifest has no direct Prettier dependency and no repository-local executable was found. Tooling repair is a separate candidate change; do not claim those formatting commands passed or silently download a formatter.

### Update candidates

| Dependency/group | Installed → registry candidate | Qualification |
|---|---|---|
| Electron | Exact45.3.0 → 45.5.0 | Outside exact pin; verify embedded Node/ABI, PTY/Sharp, packaging/signing and platform acceptance |
| ws | Exact8.22.2 → 8.23.0 | Direct dependency and override must stay aligned; transport regressions required |
| Playwright | 1.65.0 → 1.65.1 | Browser installation/download is not implicit |
| @types/node / @types/react | 26.6.6 → 26.6.11 / 19.3.0 → 19.3.3 | Types are not runtime upgrades |
| eslint-plugin-react-refresh | 0.5.7 → 0.5.8 | Check current lint configuration |
| typescript-eslint | 8.72.2 → 8.74.0 | Candidate still declares TypeScript `<6.1.0` |
| ESLint / @eslint/js | 9.39.5 → 10.15.0 / 10.0.1 | Held: eslint-plugin-import2.32.0 peers stop at ESLint9 |
| TypeScript / typescript-lsp | Exact6.0.3 → 7.0.2 | Held by current lint peers; update compiler and alias together only after a validated migration |

A candidate being semver-compatible is not proof it is safe to install. Keep Bun lock ownership, native-binary state, existing app data and the SDK pair intact until an approved upgrade/validation workstream. No application restart or installer release occurred in this review.

### Current security: unresolved high-priority transitive paths

Fresh `bun audit --json` reports **17 high, 24 moderate, 6 low, 0 critical** advisory records across `@hono/node-server`, `brace-expansion`, `glob`, `minimatch` and `undici`. The previous17-high/22-moderate/6-low receipt is historical; it must not be reused as a current audit. Advisory counts are not distinct package counts and are not directly comparable with npm's server vulnerability entries. Reachability/exploitability was not established by this review.

Representative installed paths, checked with a read-only installed dependency-tree query:

| Path | Installed affected versions |
|---|---|
| Code → pi-ai → OpenAI SDK → Undici | 6.28.0 |
| Slack Bolt → socket-mode → Undici | 7.29.0 |
| Discord/REST and WebSocket nested REST → Undici | 6.28.0 and6.24.1 |
| Electron download/rebuild toolchain → Undici | 7.29.0 and6.28.0 |
| Builder/ESLint/minimatch → brace-expansion | 1.1.12,1.1.18,2.0.2,2.1.4,5.0.9 across different branches |

Prioritize these paths before cosmetic latest-version updates. Reported Undici ranges include TLS-option propagation, redirects/cache disclosure and WebSocket/response denial-of-service issues. Newest reported fixes require appropriate **6.29.1 / 7.30.1** family versions; verify actual current advisories/upstream constraints before adopting any target. Brace-expansion fixes span distinct1.x/2.x/5.x branches. Never force a single Undici/brace-expansion major across incompatible consumers or assume a manifest override changed the installed graph. See representative advisories [Undici TLS options](https://github.com/advisories/GHSA-2m5v-pch6-74hx), [Undici cross-origin redirects](https://github.com/advisories/GHSA-4w7w-5xrc-9h26), [brace recursion](https://github.com/advisories/GHSA-qhr7-859c-m2p7). Bun1.3.9's previously observed version-scoped override limitation remains a validation concern; it was not retested or fixed here.

Next approved work: resolve compatible upstream/parent updates or proven scoped overrides, verify exact installed paths and frozen Bun install, then run native ABI/PTY/Sharp, auth/context/tool-discovery, shared-server SDK and packaging tests under supported Node. Do not use an audit-fix force operation, fabricate a clean security status, install browsers, overwrite app settings or infer live adoption from changed source.

## 2026-11-16 paired SDK migration

Direct exact pins are now SDK0.8.90 / Code0.34.63; Bun lock and installed package/peer/handshake checks agree. The old latest-tag downgrade warning below is historical, not the current registry state. Code's required pi-ai1.5.2 brings its matching pi-schema/pi-telemetry and Anthropic SDK0.129.0 transitives; other desktop dependencies, Electron45.3.0 and TypeScript6.0.3 are unchanged. Full build,342 Node/native checks,68 Bun UI tests and frozen Bun install pass. No global runtime installation or live app activation. See [current runtime pair and MemFS-enabled backend rollout gate](desktop-agent-sdk-runtime.md).

## Historical 2026-11-11 dependency sweep

Bun is the authoritative package manager; package.json and bun.lock move together. No npm lockfile is generated. Existing Letta SDK0.8.81/Code0.34.51 and TypeScript6.0.3 are preserved. The registry's Code latest tag pointed to older0.34.23; do not downgrade the verified pair.

| Group | Previous | Updated |
|---|---|---|
| Electron | 45.1.0 / Node24.22.1 | 45.3.0 / Node24.22.2; ABI150 unchanged |
| electron-builder / app-builder-lib | 26.15.3 | 26.18.0, with exact matching dmg-builder/Squirrel peers |
| electron-store | 11.0.2 | 12.0.0 |
| dotenv | 17.4.2 | 18.0.10 |
| React / React DOM | 19.2.8 | 19.3.1 |
| Vite / React plugin | 8.2.1 / 6.0.5 | 8.3.8 / 6.3.0 |
| Tailwind / Vite plugin | 4.3.3 | 4.3.5 |
| Playwright | 1.62.1 | 1.65.0 |
| Zustand | 5.0.14 | 5.1.0 |
| WebSocket | 8.21.3 | 8.22.2, direct dependency and override aligned |

Other compatible updates include Radix, Discord/Slack libraries, Pino, type definitions, lint integration and development tooling. Reviewed electron-store12's Conf16/Node22 requirement and preserved defaults/location; no real app settings were opened. Dotenv18 retains explicit process-env precedence; its optional fast parser/CLI are not enabled. Native package lifecycle scripts were skipped except explicitly downloading the new Electron binary. No global Node/Bun/CLI installation or app restart.

### Security pins and remaining findings

Update stale overrides rather than assuming direct updates remove vulnerable transitives. Compatible pins updated for xmldom0.8.15, body-parser2.4.0, fast-uri3.1.9, ip-address10.7.6, js-yaml4.3.2, qs6.17.1, Sharp0.35.5 and ws8.22.2. Compatible single-major graph overrides also cover proxy-addr2.0.8, humanfs/node0.16.8, baseline-browser-mapping2.11.35, browserslist4.29.5, Hono4.13.18, music-metadata11.16.0 and Zod4.6.7.

Final Bun audit:0 critical,17 high,22 moderate,6 low advisories (not package counts). Remaining high reports are in multi-major brace-expansion/Undici chains. Moderate reports remain in Hono's Node server, glob and minimatch as well. Do not force one major across those graphs. The installed Bun1.3.9 silently retained versions when a version-scoped override was tested; unsupported/inert selector entries were removed. Any future scoped override must be proved against installed versions and frozen install, not merely its appearance in the lockfile. These findings still require follow-up; this is not a clean security audit.

### Deferred incompatible majors

- TypeScript7: current typescript-eslint8.72.2 supports TypeScript >=4.8.4 <6.1.0. Keep both compiler and typescript-lsp alias on6.0.3 pending migration.
- ESLint10/@eslint/js10: eslint-plugin-import2.32.0 declares support only through ESLint9. Preserve the supported9.39.5 pair rather than forcing peers.

### Validation / activation

Full Electron TypeScript/renderer build passes (output staged outside the repository to preserve existing generated HTML).342 Node/native checks pass:328 under actual Electron45.3.0's Node24.22.2 plus14 ordinary-Node process/shebang checks.68 Bun UI tests pass. test/dependency-data-compat.test.mjs checks synthetic legacy JSON retention, dotenv precedence, actual PTY execution and Sharp image processing. Frozen Bun installation passes and installer peer packages are aligned.

Tests use fake APIs, temporary files and synthetic settings. No actual agent memory, email/ERP operation, schedule, provider prompt, app reload, installer/ASAR rebuild, other-OS physical validation or production deployment was performed. Commit/push and activation remain separate authorizations.
