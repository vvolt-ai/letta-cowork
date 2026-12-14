# letta-cowork testing memory

**Last updated:** 2026-06-23

## Default validation

For Electron/client-tool/runtime changes:

```bash
bun run transpile:electron
bun run build
```

`transpile:electron` is the fastest first check for Electron main-process/client-tool changes.

## Common warnings that are currently non-blocking

- Vite detects `vite-tsconfig-paths`; Vite now supports native `resolve.tsconfigPaths`.
- `markdownRenderer.tsx` is dynamically and statically imported, causing an ineffective dynamic import warning.
- Some chunks exceed 500 kB after minification.

## Tool smoke-test pattern

After changing `src/electron/services/client-tools/runners/coding.ts`, validate compile first, then import from `dist-electron` and run a few tools against the repo:

- `ProjectDetect`
- `CodeFileOutline`
- `CodeSearch`
- `CodeGetDefinition`
- `CodeFindReferences`
- `CodeDiagnostics`

`CodeSearch` should work even when `rg` is unavailable because `coding.ts` includes a JS fallback search path.

## Commit safety

Before commit:

```bash
git status --short
git diff --cached --check
```

Stage only intended files. Known unrelated/dirty files may include `.gitattributes` and `dist-react/index.html`.

## Build-only CI publishing regression (2026-10-23)

Confirmed from GitHub run#83 (607f9e6) and Bhavesh's Linux log: Windows packaging/artifact upload passed; Linux installer packaging reached electron-builder's implicit CI publisher and failed for missing GH_TOKEN. Do not add a release secret to fix build-only CI. All four dist:* scripts must pass --publish never. test/ci-build-workflow.test.mjs validates actual builder CLI parsing and PublishManager.isPublish=false under CI=true without credentials, plus workflow safety/targets. See README GitHub automatic builds section for intended rollout and artifact names. Workflow adds readonly push/PR/manual builds, Bun1.3.9/Node24 frozen install, installer-only artifacts and macos-15 arm64 after Win/Linux success. Unsigned macOS DMG built locally in CI mode; actionlint,124 Node and18 Bun tests passed. Revised Windows/Linux/macOS GitHub execution needs a fresh successful run; source publication or a local macOS build alone does not prove hosted Linux/macOS success.

## macOS damaged-app diagnosis (2026-10-23)

Bhavesh's downloaded Cowork app and the local CI-mode build both failed read-only codesign/spctl with `code has no resources but signature indicates they must be present`: Electron linker signature, Identifier=Electron, Info.plist not bound, no resource seal. A successful DMG build/checksum did NOT prove app signature integrity. Configure mac.identity="-" and notarize=false for a complete ad-hoc bundle seal without credentials; keep default hardened runtime/Electron entitlements. New local build passes deep/strict codesign, has Identifier=com.vera.cowork with4612 sealed resources, DMG checksum valid, and Electron-as-Node smoke passed. Gatekeeper/spctl STILL rejects ad-hoc/unnotarized app: integrity is distinct from Apple trust; do not promise warning-free launch or silently remove quarantine/disable Gatekeeper. CI must run scripts/verify-macos-bundle.mjs and hdiutil verify before upload. Skip macOS artifact generation on PRs rather than overriding electron-builder's PR signing safeguard; Windows/Linux PR validation remains. Fresh hosted artifacts must pass the same integrity gate; ad-hoc signing does not establish Gatekeeper acceptance or notarization.

## Own-user Vera database audit exposure (2026-10-23)

Bhavesh requested the existing server SafetyAuditListOwn reader be usable from Cowork. Added local tool backed only by protected current-session GET /safety-audit-events/me; see docs/own-safety-audit.md. No native MCP or backend changes. Reject user/org overrides, do not use admin fallback, bound body/time, and discard on active API object/user/org/server changes. Remote runner omits the tool and dispatcher rejects it to avoid borrowing remote-owner credentials. Compiled tool's live own-user read verified;137 Node+18 Bun tests and Electron/project TS/Vite builds passed; independent static review found no P0/P1. Rebuild/restart required to mount new catalog. Audit output still may omit stdout/stderr; do not advertise raw console or unrestricted database search. Bhavesh subsequently authorized committing/pushing the pending audit source together with discovery improvements. Deployment/restart remains separate.

## Electron45.1.0 / SDK0.8.55 verification (2026-10-28)

Exact trio Electron45.1.0 / SDK0.8.55 / Code0.34.26 is now engine-compatible (actual Electron Node24.22.1/ABI150/ARM64).190 Node+17 Bun tests,12 Electron-native and final12 packaged-path SDK fixtures pass; PTY/Sharp execute in dev and ASAR, isolated sandbox preload/IPC and strict com.vera.cowork ad-hoc resource seal pass. Initial cold parallel packaged cancellation was unverified; isolated and full parallel repeat passed without timeout/guard weakening; cause remains unestablished. Test-only packaged-path support extended to cancellation/delegation for truthful coverage. No new DMG, other-OS physical validation, live provider replay, app restart or release. UI/package validation stages under .letta/validation rather than overwriting the user's pending dist-react output. Keep source publication separate from loaded/live acceptance.

## 2026-11-11 schedule dialog agent picker

Confirmed UI bug: App preloaded scheduleAgents only when showSchedules was true, but Settings -> Schedules mounted SchedulesPanel via showSettings/settingsSection without that flag. Cold settings entry therefore rendered an empty native select. Local fix removes App's schedule agent cache/prop plumbing and reuses the existing self-loading AgentDropdown in CreateScheduleDialog for both create/edit. Preserve the existing scoped listLettaAgents API; no new credential fallback or scheduler execution changes. Shared picker provides loading, search, refresh and error/retry.

Regression: test/scheduler-agent-picker.test.tsx checks create/edit/closed rendering and both App entry points without parent agent-cache dependency. test/scheduler-agent-picker.fixture.html/.tsx use only synthetic agents and read-only fake APIs; browser verified settings and standalone mounts, search/selection and failure/Retry, with no schedule writes. agent-browser skill was loaded but CLI absent, so built-in localhost browser used. Full build passed with --outDir outside the repo to preserve already-dirty generated renderer output;68 Bun UI tests pass. Source is local/uncommitted at this receipt; commit/push and actual app adoption remain separate.

## 2026-11-11 broader dependency maintenance

Current platform is Electron45.3.0 / Node24.22.2 / ABI150; SDK0.8.81/Code0.34.51 unchanged. Compatible direct/dev updates plus reviewed storage/environment/native packaging upgrades and security pins are documented in docs/dependency-maintenance.md. Frozen Bun install, full staged-output build,342 Node/native and68 UI tests pass. New test/dependency-data-compat.test.mjs uses only synthetic JSON/env fixtures and actually executes PTY/Sharp on updated Electron; never open real userData to test a storage migration. TypeScript7 and desktop ESLint10 remain held for concrete peer incompatibilities. Bun1.3.9 does not enforce version-scoped overrides in the controlled probe; inert entries were removed. Remaining multi-major audit chains must not be forced onto one global major. No live business calls, app restart, installer, commit/push or deployment claimed by this local validation.
## 2026-12-13 installer and early startup

- `bun run transpile:electron` and renderer `tsc --noEmit --incremental false`
  passed. Production Vite build passed using a temporary `--outDir`; the existing
  dirty `dist-react/index.html` was verified byte-identical before/after.
- Combined `desktop-startup`, `ci-build-workflow`, `remote-app-only`,
  `macos-packaging`, `native-memfs-package`, and `startup-optimization` suites:
  52 passed. Startup tests include early/hidden activation, duplicate hidden
  invocation, one runtime after
  repeated clicks, main-frame-only readiness, slow/failure feedback, preload
  failure/reload and native-dialog fallback when a splash cannot be created.
- Real isolated Electron 45.3.0 fixtures passed: `electron-startup-smoke.cjs`
  (sandboxed local splash, literal status text, action link) and
  `electron-preload-smoke.cjs` (narrow readiness bridge, real sender/frame identity,
  two paint frames in a hidden window, invalid phase rejected). Use a fresh
  explicit temporary profile; do not start the actual desktop runtime for these.
- Installer configuration passed electron-builder schema validation. Windows CI
  includes startup regressions after packaging. No Windows EXE, install/upgrade
  test, signing verification, or Windows startup benchmark has run for these
  uncommitted changes. macOS local checks are not Windows acceptance.
- Root lint remains blocked by seven errors in five unmodified files (existing
  secret-redaction/audit/export helpers and mod identity tests); do not change
  them incidentally. New startup modules have zero lint errors/warnings. Renderer
  remote-only policy tests also passed (3 cases). Existing large-bundle warnings
  remain; no unrelated formatting or generated-output cleanup was performed.

## Multi-dashboard tests (2026-12-13)

- `test/dashboard-interaction.test.ts`: target/connection validation, bounded
  untrusted context, no configuration token in prompts, exact question receipts,
  cancelled-admission correlation and nonactivating conversation registration.
- `test/dashboard-collection.browser.mjs`: real collection/panel/viewer controls
  with fake APIs/native events, per-board chat reuse, separate maintenance ID,
  one-use approval routing, preserved settings/questions, no global draft/focus
  changes, owner switch and narrow layout. External requests are blocked; no live
  model/ERP/mail calls. Existing singleton browser fixture remains a regression.
- Paired backend commands and staged migration requirements are documented in
  `docs/personal-dashboard.md`; backend Jest and a disposable Unix-socket-only
  PostgreSQL fixture test owner/default isolation, row-lock chat creation and
  late-publication fencing after archive. This is not production DB validation.
- Do not claim source adapters, structured action buttons, live shipment closure,
  invoice posting, contract approval, email sending or deployment from these tests.
- Local final receipt: 101 backend Jest tests, 39 desktop Bun tests, 38 native
  Node regressions, two browser fixtures and the private PostgreSQL fixture passed.
  Backend/Electron/React builds and a temporary-directory production renderer
  build passed. Changed dashboard modules lint clean; existing generated HTML
  was hash-checked unchanged. Live activation and human acceptance remain pending.

Agent setup extension adds confirmation/default-paused/owner routing and native
gateway discovery/call coverage. The PostgreSQL fixture verifies exactly one
concurrent position update wins and an already staged maintenance result still
publishes after presentation-only reordering. Check `node -v` in the actual command
shell: a login shell selected unsupported Node 18 while the inherited runtime used
supported Node 24. Use the supported installed runtime; do not reinstall packages
to work around that shell mismatch. No live fixture records are created.
Extension receipt: backend build, all 110 targeted tests and private PostgreSQL
checks passed. Focused lint has no errors; synthetic fixture typing warnings
remain. No live setup, deployment, migration, commit or push was performed.

## Immediate send feedback — 2026-12-14

Verified 51 renderer/store regressions and 48 Node native startup/admission/Stop
checks, plus Electron and renderer TypeScript compilation. The real-composer
Chrome fixture exercises delayed native receipts, duplicate clicks/shortcuts,
newer typing, failed-send attachment retention, selective accepted-file removal,
and late acknowledgments after switching conversations without live API/model
calls. Commands and contract: `docs/chat-experience.md`,
`test/send-progress{,-native}.test.*` and `test/send-progress.browser.mjs`.

In Bun 1.3.9, do not construct a pending `.rejects` matcher before the synchronous
reset/cancellation that must reject it: the fixture can wait before reaching its
trigger. Attach a normal Promise catch, trigger the event, then await/assert the
result. Two initial validation runs were interrupted for this fixture issue;
the corrected lifecycle suite passed. No production hang was inferred from it.
Focused submission modules have no lint errors; existing composer attachment
non-null assertions and its component re-export produce warnings. No commit,
push, app restart, deployment or human/live acceptance is implied by these checks.

Cold-start follow-up: four failing-before regressions reproduced history/list
hydration overwriting accepted live state (history idle/running/completed and a
late idle session-list snapshot). Six added cases cover that race, no fake busy
state from history alone, and real terminal settlement. The expanded renderer
suite passes 57 tests. The browser fixture now also uses the real ChatWorkspace
header/timeline with startup hydration and 21 seconds of virtual time without
agent text, not just the isolated composer. This is deterministic lifecycle
coverage, not an observed production startup-speed benchmark.
The full-workspace cold-start browser check passed: Thinking/Preparing remained
visible after late history hydration and 21 seconds of virtual quiet time, then
the real fixture terminal event settled it. Renderer compilation and diff hygiene
passed; store lint has zero errors and legacy style/type warnings. A first browser
assertion was corrected to match Completed plus its counted 'Response finished'
detail, rather than incorrectly requiring that detail text without its tool count.
