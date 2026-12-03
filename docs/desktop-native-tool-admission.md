# Desktop native Auto tools

Source/date: Bhavesh's explicit native Auto/default unrestricted request, 2026-12-03. Local implementation; no production deployment or live memory publication claimed.

## Default top-level sessions

Normal desktop SDK sessions without an explicit `tools` grant, legacy selected-native request or headless `maxTurns` budget use:

```ts
{
  toolset: {base:'auto'},
  // allowedTools and skillSources omitted
  permissionMode: selectedMode ?? 'unrestricted',
}
```

The selected model's native Auto preset controls builtin availability; this is not every provider-specific preset simultaneously. All supplied SDK extras remain available subject to existing registration policy. Default native skill discovery runs inside the private profile/project/agent roots; this does not magically mount the user's real HOME. Cowork's custom skill loader remains for its approved bundle roots.

Availability is independent of permission mode: unrestricted, standard, acceptEdits and strict receive the same default Auto selection. Unrestricted automatically permits native operations not requiring user input. It does not grant ERP/provider access, waive governance or authorize arbitrary communications/publication. Cowork UI questions remain human-input operations; SDK native AskUserQuestion remains excluded.

`getClientToolsForWire({nativeAuto:true})` excludes copied `lettaCodeTools` ports (except Cowork's UI-backed question) plus Cowork Bash/Agent/SetWorkingDirectory. Native tools own those implementations. Historical/restricted registry behavior is retained; source files are not deleted. Cowork-specific code/project tools, memory inspection, browser, Vera, audit and other integrations remain SDK extras, through progressive gateways or direct exposure as configured. The named Skill/Wake application helpers are distinct Cowork integrations, not copied native implementations.

Native names are resolved by the harness, not the experimental Read-only name list. Guarded native callbacks still validate current scope, submitted/owned run and terminal state, then consult Cowork policy. Unknown/foreign `cowork_` aliases never fall back to native execution. In unrestricted mode many native calls intentionally do not invoke canUseTool; do not claim per-call Cowork approval in that mode. Supplied Cowork extras always enforce their own execution guard and permission policy even if the SDK skipped its callback.

## Explicitly narrowed sessions

A provided exact `tools` grant (including `[]`), headless budget or legacy `nativeTools` selection retains the restricted executor path: `base:'none'`, exact SDK availability and explicit skill suppression. Cowork-managed children inherit only the parent's actually exposed Cowork executors, not hidden port fallbacks or automatic native expansion. These boundaries do not depend on the permission-mode value. The earlier selected-native Read/strict transport fixture remains a limited diagnostic path; it does not restrict normal Auto sessions. Its headless callback gap remains blocked, not silently bypassed.

## Memory and lifecycle boundaries

This change does not enable dreaming, change generated reflection settings, widen the read-only AgentMemory inspector, or add publication capabilities. Native MemFS readiness/private profiles/provider relay/shared-host partitioning and original-run stop proof are preserved.

Availability is not comprehensive feature certification. Native tools own native working-directory, planning, worktree and background semantics. Full UI mirroring, mid-turn Cowork helper CWD/environment parity, native touched-file tracing, secret-redaction equivalence and advanced background/cancellation behavior require separate validation. Cowork-specific helpers should use explicit target paths when native CWD changes; the application workspace is not silently inferred from a native tool result.

## Evidence

Installed baseline: SDK 0.8.90, Code 0.34.73. `test/desktop-auto-toolset.test.mjs` verifies mode-independent Auto selection, omitted availability/skill filters, explicit-grant boundaries, copied-port exclusion and guarded-call scope denial. Existing SDK/lifecycle tests cover unchanged custom tool boundaries.

`node test/desktop-native-tools.integration.mjs --auto` uses a synthetic agent, private HOME, local API/Git and synthetic working directory. It checks the actual model-facing Auto manifest, executes a benign native exec_command and a supplied SDK fixture extra, and confirms original-turn output without copied core duplicates. For synthetic openai/gpt-4.1, Auto selects Codex-style exec_command/write_stdin rather than Read/Bash; do not hardcode that preset for other models. The fixture makes no real model/provider request, memory write, push, upload or business operation.

`node test/desktop-native-tools.integration.mjs` retains the earlier exact Read/strict callback experiment. Native device-status logs remain separately documented in agent-memory-runtime.md. Compilation/tests do not restart a running Electron main process or prove live rollout.
