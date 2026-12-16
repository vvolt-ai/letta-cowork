# Local Codex worker setup

Codex delegation runs the installed Codex CLI/app-server, not a Letta model-provider
login. This integration is disabled by default and configured separately for each
signed-in Cowork server/user/organization boundary.

## Operator setup

1. Install/sign in through the official Codex CLI in your normal terminal. Verify
   `codex --version` and `codex login status`; never paste tokens or auth.json.
2. Rebuild/restart the paired desktop main/preload after installing this change.
   Renderer hot reload alone cannot register the new IPC handlers. Do not restart
   an active turn without deciding how to handle its work first.
3. Open **Settings → Codex worker**. Set the executable's absolute path, the
   authorized Codex profile directory, and Volta home if the executable is a Volta
   shim. Defaults suggest the current OS user's locations without enabling them.
   Find the executable with `command -v codex`; profile/Volta locations are normally
   `$HOME/.codex` and `$HOME/.volta`. Expand them into absolute paths in Settings.
4. Click **Check version and login** and approve the native desktop confirmation.
   This uses a temporary isolated HOME and fixed
   `--version` / `login status` commands. Only version/authentication enums return
   to the renderer; raw stdout/stderr, tokens and cache contents never do.
5. Review the full-access warning and selected profile, acknowledge it, then enable
   and save; a native desktop confirmation shows the exact executable/profile.
   Renderer flags alone cannot approve either a probe or an enabled profile.
   Changes apply to new desktop SDK host/session acquisitions. Existing
   leases retain their captured configuration until released; disabling does not
   revoke those sessions, stop their work or clear an uncertain-run fence. Use an
   explicit Stop/close for them separately if required.
6. Ask the agent to use **Handoff with `harness: "codex"`** for a specific authorized
   coding task. Status verification alone is not proof a live Handoff task passed.

## Important permission boundary

The pinned upstream adapter requests `approvalPolicy: "never"` and full access.
Cowork's parent approvals are not a per-command approval/sandbox bridge for Codex.
An instruction saying “read-only” is not an enforced sandbox. Account-scoped setup
does not create OS confinement. The selected profile may contain its own Codex
history, MCP connections, plugins and skills. Enabling it authorizes that profile
for this desktop account; review it before enabling, and acknowledge again after
changing its paths. Existing company provider, disclosure, business-write and
email-draft-only restrictions still apply; enabling a worker does not waive them.

No parent Letta/Vera bearer credentials, agent-managed application secrets or
automatic parent cloud-MCP arguments are inherited by this Codex child. That does
not disable the selected Codex profile's own integrations. No secret is copied into
the isolated Letta home, renderer, project or provider registry. Codex itself owns
its normal credential cache/refresh behavior in the explicitly selected profile.

## Runtime contract

- Electron owns configuration. IPC verifies the main window/frame, account scope
  and auth revision across asynchronous save/probe work. Settings contain paths and
  flags only. POSIX diagnostics reject a profile directory owned by another UID.
- A version/fingerprint-checked patch adds a worker bootstrap, Codex preflight and
  transport hooks, selected-profile capture metadata and a parent cloud-MCP-discovery
  guard to the pinned native payload. Stock
  fingerprint verification and MemFS refusal/preservation protections remain.
  The independent runtime verifier checks the exact complete prepared payload.
- The bootstrap captures validated immutable configuration before model input and
  removes bootstrap controls from the child process environment. Agent-managed
  secrets cannot replace Codex/Volta homes or the bootstrap controls.
- Only the managed Codex child receives `CODEX_HOME` and optional `VOLTA_HOME`.
  The parent and worker retain the isolated HOME/USERPROFILE. The executable is an
  absolute path and is invoked without a shell; Windows requires a native `.exe`,
  not an implicitly shell-executed `.cmd`/`.bat`.
- The existing upstream managed-process/abort lifecycle, cwd and pipe ownership
  stay intact. Native host reuse includes the configuration snapshot; changed or
  disabled profiles do not reuse an earlier enabled host. Active work is not killed.
- The standalone Letta CLI, without Cowork's trusted bootstrap controls, retains
  its upstream Codex behavior. A signed-out/local-only Cowork runtime receives no
  implicit access to another desktop account's selected profile.
- Packaging unpacks the self-contained worker CJS module for the native child;
  setup uses the same launcher and profile rules as diagnostics, not a global HOME
  replacement or an auth-cache copy.

## Validation

`test/codex-worker.test.mjs` covers immutable configuration, acknowledgment,
credential/control filtering, managed-spawn preservation, MCP exclusion, pool
partitioning, pinned patch tamper rejection, account/auth-revision races and
normalized stderr diagnostics. The existing native SDK/MemFS/lifecycle tests remain
applicable. `test/codex-settings.browser.mjs` exercises real React settings with fake
IPC, no external calls and desktop/mobile screenshots in a disposable directory.

On the requesting Mac, 2026-12-16 non-model diagnostics verified Codex **0.178.0** and
**ChatGPT login** with an isolated HOME, including a minimal GUI PATH. Public
app-server help confirms the pinned `--stdio` transport option. This does not prove
a model task ran, an app restart happened, the operator enabled the setting, or a
production rollout was approved. No live model task is part of these checks.

Local receipt (2026-12-16): production build/types passed using temporary renderer
output; **630 Node tests passed /2 skipped**, **203 UI/state tests passed**, and the
isolated Chrome settings fixture passed with zero live API calls. Desktop/mobile
screenshots were reviewed. Scoped lint has no errors (warnings remain); full-repo
lint/format still report existing debt. Native consent policy is unit-tested;
the running desktop has not been restarted or physically exercised through its
new native confirmation dialog. No model task, installer, commit or push was run.

### First enabled Handoff smoke test

The first enabled Handoff attempt failed before a model turn: upstream's separate
`--version` readiness check still invoked the Volta shim with the isolated default
toolchain. A successful settings diagnostic did **not** prove this path worked.
Both preflight and transport now use the configured absolute executable and the
same sanitized child environment. Parent-side Codex session capture resolves the
selected profile using a local environment copy; parent API authorization remains
available to that capture, never to the Codex child. Tests cover both boundaries.
The loaded native host must be restarted before retrying the actual Handoff test;
an on-disk bundle patch cannot update already-loaded functions. The subsequent
live retry and its model-selection caveat are recorded below.

Corrective validation: Electron/frontend TypeScript checks and **632 Node tests
passed /2 skipped**, including the exact readiness hook and capture-environment
regressions. This is not a successful live Handoff receipt.

### Enabled live verification (2026-12-16)

After restart, Handoff passed executable readiness and authentication. The first
model attempt requested `gpt-5.3-codex`, which the ChatGPT account rejected. The
normal-user Codex `model/list` catalog reported `gpt-6.3-astra` as its default.
A new Handoff with explicit `model: "gpt-6.3-astra"`, `fork_context: false` and
`mcp.inherit: false` completed successfully with exactly `CODEX_CONNECTION_OK`
(7.529 seconds, zero tool uses). This verifies a live model round-trip, not only
login or CLI availability. No repository work was requested or performed by the
worker; Codex may maintain its normal local session/cache files.

The saved Codex profile/default model was not changed. An unspecified-model
Handoff still needs separate default-model correction if it continues selecting
the rejected model. Specify the verified model explicitly until the operator
chooses/authorizes a persistent default change. This receipt does not verify
file-editing, tool approval confinement, MCP/business operations or a release.

A subsequent authorized artifact test used the same explicit model to create
`codex-sample.pdf`: one A4 page, 2,811 bytes, fictional sample text, three bullets
and a three-row table. The Codex task succeeded with two tool uses; parent checks
independently verified page dimensions, extractable text, no PDF JavaScript and a
rendered preview. The worker used dependency-free Python and installed Poppler
tools, with no package installation or existing-file overwrite. This verifies
bounded local artifact creation, not arbitrary editing, sandbox enforcement or
business-tool authorization. The sample remains an uncommitted local artifact.

## Live worker activity

After rebuilding and restarting the paired desktop main/native runtime and
renderer, the owning chat can show real Codex queued/running task status,
command/file/search/web/MCP activity, result receipts, elapsed observation time
and final worker status. These are native events, not assistant narration or
invented percentages. Tool results do not finish a worker or the parent turn.
A command returning a background-job handle is not proof of physical completion.

Native task-log and subagent-state callbacks project controlled metadata to a
separate owned pipe (FD 3). No arguments, command text, paths, raw output, free-text
messages or private reasoning cross it. The pipe control is removed before model
input and is not inherited by Codex. Main bounds/validates frames and admits them
only after observing the parent Handoff/legacy Task call ID under its exact SDK
input owner. Early events have a bounded 30-second admission buffer; uncorrelated
events are dropped rather than assigned to a guessed chat. Connection, agent and
conversation identity remain attached through rendering, even if raw IDs coincide
across connections.

Read-only observers can outlive the parent stream/lease for background tasks.
They do not retain execution ownership, issue cancellation or clear queue/Stop
fences. Worker activity does not rewrite parent status, errors, timestamps or
latest-input identity. Duplicate/late updates cannot revive a finished worker or
steal another input's task. A closed pipe displays **task status unverified**,
not failed/completed/stopped. Silence displays **no new tool/status event**, not
a fabricated heartbeat or proof of a hang.

Activity is bounded and ephemeral, not reconstructed from transcripts or saved in
preferences. UI shows up to eight recent cards and four recent action receipts
per card. Controlled labels intentionally avoid revealing scripts/output; the
ordinary final Handoff report is unchanged. Launches without an observed parent
call identity, including uncorrelated nested launches, get no speculative routing.
The bridge does not change Codex's full-access limitation or business authority.

Validation covers metadata filtering/private-pipe delivery, actual SDK Handoff-call
admission, pool observation after parent release, account/connection isolation,
duplicates/terminal handling, parent-state preservation and real-browser parallel
task/chat-switch/channel-loss behavior. Browser fixtures use synthetic events and
no provider calls. Live Codex-to-UI verification requires a fresh desktop restart;
no automatic restart or paid test is part of this implementation validation.

Activity-bridge receipt (2026-12-16): production build/types passed with temporary
renderer output; **639 Node tests passed /2 skipped**, **209 UI tests passed**,
and isolated Chrome desktop/mobile checks passed. Screenshots were reviewed;
fixtures made zero live model calls. New progress modules have no lint errors;
repository-wide lint/format retain existing debt (7 errors /433 formatting files).
The original generated renderer HTML and sample PDF were preserved. No commit,
push, installer, automatic restart or post-restart live UI acceptance is claimed.

### Completion correction (2026-12-16)

The user confirmed live updates during `codex-test.docx` creation, but a screenshot
showed its card still waiting after a successful final receipt. Native completion
uses `completeSubagent()`, bypassing `updateSubagent()`. The bridge now also hooks
that authoritative terminal path; a regression executes the actual pinned
function for success and failure. Successfully completed cards are removed from
the live panel; active, failed and unverified tasks remain visible. This is not a
timeout or inference from parent completion. Historical reports/files remain
unchanged. The corrected native hook requires another desktop restart; previously
missed terminal events are not fabricated or recovered from free-text history.
Correction validation: Electron/types passed, 640 Node tests passed (2 skipped),
210 UI tests passed, and Chrome confirmed that only the successfully completed
card disappears while an unverified parallel task remains visible.

Live acceptance (2026-12-16): after restart, Codex appended the second dummy
section to the existing sample Word document in one tool invocation. Independent
ZIP/XML checks and the original text fingerprint confirmed content preservation.
The user explicitly confirmed both live activity visibility during execution and
card disappearance on completion. The sample files remain local test artifacts,
not part of the implementation commit; the saved default model remains unchanged.
