# On-demand desktop tools

Source/date: local desktop implementation and offline fixtures, 2026-11-28. Source/build/test results are not a running-app reload or release.

## Behavior

A broad desktop toolset is registered with exactly four gateways: `DesktopListTools`, `DesktopCallTool`, `VeraMcpListTools` and `VeraMcpCallTool` (subject to the caller's enabled tools). Read, ProjectContext, AgentMemory, questions, skills, planning and todo tools are all on demand. Vera gateways stay directly visible: configured Odoo/native Vera access does not need a redundant desktop gateway hop and never gains a shell/raw-API fallback.

The session-private catalog snapshots only the caller-enabled definitions. Thin catalogs of at most four tools remain direct, since two wrappers add little value there. A trusted caller can set `progressiveTools:false` for compatibility; the setting is inherited by SDK children. No UI preference, database, shared cache, dependency update or dynamic mid-run tool registration is introduced.

`DesktopListTools` searches the original enabled names/descriptions. Exact-name matches are ranked first. A focused query returns schemas by default; empty queries return summaries unless includeSchemas=true. Results are paginated and bounded to 24,000 encoded characters, below the tool-result limit. Oversized schemas appear explicitly in schemaUnavailable and are never silently truncated. Discovery is metadata, not execution permission. Removed/changed definitions disappear from discovery; newly registered tools cannot expand an already-open session's grant.

On broad Desktop turns, the registered `DesktopListTools` description summarizes
what enabled tools can help with in plain language, such as inspecting code or
running tests. It is not an inventory. Use the existing discovery query and
pagination for exact names and schemas. The summary uses no network lookup and
does not start Local MCP servers. SDK-native tools remain separate. The summary
is not included in chat history, and native children retain their scoped
discovery gateway without the parent's summary.

`DesktopCallTool` accepts `{toolName,args}`. It resolves only a real enabled target, validates arguments against that target's captured/current JSON schema with the existing pinned Zod dependency, and preserves submitted arguments without applying defaults/coercion/stripping. Unsupported schemas fail closed. Current built-in schemas are covered by a compile/validation regression. Neither wrapper can recursively invoke itself or the other wrapper.

There is no additional repeated gateway instruction injected into chat: the two tool descriptions explain discovery. This complements, rather than replaces, [compact memory and plan notices](desktop-prompt-context.md).

## Approval/execution boundary

The wrapper is not an approval proxy. The SDK callback requests permission for the **actual target name and actual args**, not DesktopCallTool. A generic invocation grant does not approve Write/Bash/upload/other operations. Standard/strict/full-access behavior and always-human protected actions retain their existing policy. Metadata-only DesktopListTools is explicitly read-only in the permission and plan-mode classifiers; this grants no underlying action.

Human updatedInput is validated and rewrapped under the same fixed target. The original decision object is retained for exact single-use approvals; it is not reconstructed from model data. Receipts bind the original SDK call ID to the alias and full invocation input, preserving duplicate-effect suppression and changed-input rejection, including wrapper key-order and human-edited argument cases.

Execution uses the same owned-run checks, signals, runtime actor/environment/memory context, actual-tool scheduler/file locks, runClientTool dispatch and trace recording. Target availability/schema and actual plan permissions are rechecked before dispatch after async approval/scheduling. Actor switches, stop/terminal state, absent tools, malformed args and schema changes fail without alternate identities/routes or blind retries. Actual executions are traced under the target name. Live SDK tool-call events project the actual name/args when resolvable; invalid calls remain rejected gateway events. Stored raw SDK RPC history can still contain wrapper calls, while target trace/approval data remains authoritative for execution attribution.

The trusted extensions' existing lifecycle is unchanged; schema checks do not claim to detect a trusted handler implementation replacement with identical metadata.

## Measured payload

Offline baseline for the base gateway definitions, before per-turn hints and
with no real tool handlers/model/provider requests:

| Component | Before | After |
|---|---:|---:|
| Initial exposed definitions | 83 | 4 |
| Serialized definition bytes (current descriptions) | 47,884 | 1,766 |
| Reduction versus current full catalog | | **96.31%** |
| Focused Write discovery response | | 546 bytes |
| Bootstrap plus that discovery response | 47,884 | 2,312 (**95.17% smaller**) |

The earlier 14-tool intermediate bootstrap was 10,211 bytes. Its initial four-gateway replacement was 3,550 bytes; shorter descriptions reduce that further to 1,766 bytes (50.25% smaller). Only description text/fields changed in this last step: a regression fingerprints all names and non-description schema structure against the pre-edit value. Verbose redundant parameter descriptions were removed, while types, enums, limits, required fields, handlers and execution checks remain unchanged. The measured description-free schema/name floor is 1,164 bytes; deleting all useful descriptions still would not remove that necessary structure. SDK regressions specifically cover deferred AskUserQuestion human answers under Full Access and deferred scoped AgentMemory status without implicit sync.

The raw serialized desktop-definition payload is measured, not full SDK wire framing, model tokens or the entire prompt. Extensions and enabled-tool restrictions change these numbers. Agent memory, history, user data and SDK-generated context remain separate costs.

In a 50-sample local metadata-only run, median catalog/bootstrap setup was about0.76ms, focused discovery0.11ms, and first target schema validation0.058ms. No target handler was executed. These are not end-to-end timings or a before/after startup comparison. A first-use discovery can add a model/tool round trip; cache behavior and task complexity determine whether total latency/billing improve. No live-model speed gain is established.

Reproduce:

```sh
bun run transpile:electron
node test/desktop-tool-loading.bench.mjs
node --test test/desktop-progressive-tools.test.mjs
```

SDK loopback regressions exercise real callbacks, target approvals/updates, single-use protected decisions, duplicate receipts, stale schemas, metadata discovery and plan-mode denial. Existing memory scope, child delegation, stop/lifecycle and native SDK fixtures are retained. No real ERP operation, mailbox send, remote machine or agent memory mutation is authorized by these fixtures.

Rebuild/reload Electron main deliberately after current work safely settles. Do not hot-swap active runtime toolsets, replay an uncertain request, or infer activation from transpilation alone. No app restart, commit/push, installer or release is included in the local implementation.
