# Compact desktop request notices

Source/date: desktop source and offline fixtures, 2026-11-28. Baseline `af81c6a`. Local validation is not a running-app reload, release or live-model performance result.

## Scope

`DesktopSdkSession.send()` still sends the same user text/typed content, current memory status and applicable permission/plan/Odoo reminders. This change only reduces Cowork's generated notice text; it does not change tools, actor/environment scope, approvals, agent memory contents, database storage, provider routing or the SDK loop.

- `services/memfs/memory-notice.ts` formats a short local state/shared-discovery/repository-count summary. It omits repeated agent IDs, absolute checkout paths, repository names and revision lists. The unchanged AgentMemory status/list/read/search/sync/push interfaces retain their scoped details and procedures on demand.
- Active notices retain explicit sync-before-local-read, preservation of edits, no automatic Git actions, no compiled/fresh-memory claims from local state, committed own-primary push with confirmation/exact revision, no shared/read-only push and no credentials in shell commands. Disabled memory does not suggest syncing/pushing can enable it.
- Missing owned notices use a short status-not-reported fallback. This does not incorrectly claim inherited subagent memory access is unavailable. Inherited access and its actual guards remain unchanged.
- Plan reminders keep the read-only/no-execution boundary, assigned plan-file exception, exact absolute/relative patch paths, concise plan requirements and ExitPlanMode review. The repeated five-phase tutorial is removed. Path strings are JSON-quoted and reminder delimiters escaped. The notice-only change does not alter write permissions. The subsequent on-demand-tool layer adds read-only DesktopListTools classification while checking every invocation against its actual target; see [On-demand desktop tools](desktop-progressive-tools.md).
- The Odoo routing guard and reminder cadence are unchanged. No conversation-wide once-only cache is introduced: compaction/resume context-presence correctness is separate work.

## Measured sizes

Offline comparison uses the actual old notice formatter extracted from Git and the current formatter against synthetic snapshots. No real agent memory is read, synced or published. The benchmark also checks that the memory tool descriptor/parameters and tool registry/memory-description sources are unchanged; instructions were not merely moved into another always-loaded tool schema. The separate progressive-tool layer now changes metadata discovery classification and tool exposure; that is not part of the notice-only size comparison.

| Component / synthetic case | Before chars | After chars | Reduction |
|---|---:|---:|---:|
| Memory unavailable, no repositories | 888 | 436 | 50.90% |
| Memory ready, one repository | 1,001 | 430 | 57.04% |
| Memory blocked-dirty, one repository | 1,017 | 438 | 56.93% |
| Memory ready, 20 repositories | 3,472 | 431 | 87.59% |
| Memory disabled | 885 | 210 | 76.27% |
| Missing owned-notice fallback | 203 | 196 | 3.45% |
| Plan reminder with fixture paths | 1,898 | 548 | 71.13% |
| Ordinary Cowork injection, unavailable memory + existing Odoo guard | 1,529 | 1,077 | 29.56% |
| Planning injection, unavailable memory + Odoo/mode/plan reminders | 3,546 | 1,744 | 50.82% |

These are character counts for Cowork-added notices/reminders, not whole requests or measured model tokens. Tool schemas (including the unchanged 1,513-character serialized AgentMemory descriptor/parameters), agent/system memory, SDK-generated context, conversation history and user data remain separate costs. No new mandatory discovery step or SDK round trip is added. A task needing omitted paths/revisions may request AgentMemory status, potentially adding a tool/model round trip. Lower injected text is verified; actual latency/billing improvement is not measured and depends on provider caching/workload.

Reproduce after Electron transpilation:

```sh
bun run transpile:electron
node test/desktop-prompt-size.bench.mjs af81c6a
node --test test/compact-runtime-context.test.mjs
```

Validation covers state variants, no path/revision dumps, disabled/inherited access, no implicit sync, publication restrictions, scope isolation, exact user input and one logical SDK submission, fallback, path delimiters, permission denials and Odoo/mode reminder cadence. Memory/Git integration fixtures use temporary repositories and loopback servers, not real agent memory or business systems.

Rebuild/reload Electron main deliberately when work is safely settled to adopt this source. No database migration, server deployment, app restart, installer or release is performed by this change. Tool-loading work is a separate local layer documented in [On-demand desktop tools](desktop-progressive-tools.md). Existing generated renderer output is preserved using an isolated validation build.
