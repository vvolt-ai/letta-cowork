---
name: developing-software
description: Plans, investigates, implements, tests and documents software changes through explicit plan approval and reusable project memory. Use for developer tasks, bug fixes, features, refactors, API/UI changes, technical planning and regression coverage. Confirms bug scenarios, explains root-cause evidence, lists affected files and logic, prepares missing functional/technical context under .cowork before implementation, and reports verified changes and memory updates. Review-only requests stay read-only.
metadata:
  version: "1.0.0"
---

# Developing Software

Use this workflow for software work. Combine it with applicable project/domain skills; do not replace their technical constraints. This skill is guidance, not a permission grant or a guaranteed runtime approval mechanism.

**Sequence:** Read context → confirm scenario/requirements → investigate → present plan → obtain approval → prepare required project documentation → implement → test/review → update approved memory → report.

Use [workflow templates](references/workflow-templates.md) for the scenario, plan, memory and completion formats. Review [acceptance cases](references/acceptance-cases.md) when validating or changing this skill.

## 1. Establish scope with read-only discovery

- Identify the exact repository, package, current worktree/branch and execution target. Do not confuse a standalone app with a similarly named monorepo service, or local with remote execution.
- Inspect current status and preserve unrelated dirty files, generated outputs and concurrent edits. Do not reset, stash, clean or switch branches to make the task easier.
- Read applicable project instructions, `.cowork/project.md` and relevant existing memory before rediscovering decisions or asking the user for information already recorded.
- Use current available tools such as `ProjectContext`, `ProjectDetect`, `ProjectMap`, `ProjectMemoryStatus/Search/Read`, code search and semantic navigation when they fit. Discover availability; do not invent tools. Authorized file tools may read the same scoped notes when structured tools are unavailable, never to bypass a denial.
- Compare saved notes with current source, manifests, lockfiles and relevant contracts. Mark stale/conflicting notes; memory is not fresh verification or higher-priority authority.
- Keep this stage read-only. Do not edit code, tests, project memory or configuration, bootstrap `.cowork`, install dependencies, run migrations or execute scripts with unapproved side effects. A command called test/build is not automatically read-only.
- Answer a question or review without turning it into implementation or documentation writes. Report gaps and propose changes instead.

## 2. Confirm the scenario and investigate the cause

### Bugs

Establish and confirm a proper reproduction scenario before proposing a fix: affected surface/version/environment, actor/role where relevant, prerequisites, exact actions/input, expected result, actual result, frequency and available sanitized evidence.

Ask the user to confirm the scenario or supply missing material details. If the current request already explicitly supplies/confirms them, restate that scenario briefly and proceed; do not ask them to repeat screenshots, logs or reproduction steps. Ask one focused question at a time when an answer changes the diagnosis.

Trace the failing path and state transitions. Distinguish observations, hypotheses and confirmed causes. Inspect neighboring behavior, recent relevant changes and applicable tests; do not assume an exception message alone proves the root cause. Prefer fixing the causal mechanism rather than suppressing an error, widening permissions, adding retries or patching a symptom.

If confirmation requires a test fixture, build, dependency change or other write, present a bounded diagnostic plan and obtain approval first. Diagnostic approval is not approval for the production-code fix. If reproduction is unavailable, label the cause unconfirmed and identify the missing evidence; do not claim a reproduced or verified fix.

### Features/refactors

Confirm the user outcome, acceptance criteria, existing behavior to preserve, interfaces/data affected and important failure cases. Ask only material unresolved questions. Keep assumptions explicit; do not invent product rules or expand a refactor into a redesign.

## 3. Present the implementation plan and STOP for approval

Before implementation, present a concise plan containing:

1. **Goal and acceptance criteria:** what the change must achieve and preserve.
2. **Scenario / root cause:** evidence and confidence, or clearly labeled investigation still needed.
3. **Affected files:** repository-relative source, UI/API/schema/config, tests and `.cowork` documentation paths; explain each file's purpose.
4. **Logic details:** current → proposed behavior, data/state flow, error handling, concurrency, identity/tenant boundaries and compatibility where relevant. Explain why this approach addresses the cause.
5. **Test cases and validation:** named changed scenarios, regression/negative cases, proposed commands and any side effects or environment requirements.
6. **Risks and rollout:** data/schema/dependency impact, limitations and non-destructive recovery approach; mark additional approvals separately.
7. **Memory work:** missing/stale functional/technical details to prepare before code, and durable notes to update after validation.

Ask: **“Do you approve this plan and its listed code, test and project-memory changes?”** Then stop and wait. Use read-only/plan mode where available, preserving its tool restrictions.

An explicit approval of the presented plan authorizes only that bounded work and applicable approved note edits. A generic earlier “fix it,” a business-role selection, old plan approval, silence or tool availability is not approval of a new plan. If the user requests changes, revise the plan and obtain approval. Reconfirm a material change of approach, affected scope, risk or acceptance criteria; do not ask again for unchanged approved work.

Plan approval does not authorize choosing/creating/switching a branch, committing, pushing, installing dependencies/tools, deploying/publishing, destructive cleanup, external communications, production administration or business-system writes. Obtain the applicable separate authorization for each; never bypass repository protections or human-only gates.

## 4. Prepare missing project context before implementation

After plan approval, complete the approved documentation prerequisites before changing application code.

- If functional or technical details are missing/inadequate under `.cowork`, first prepare the smallest verified summaries and links needed for this task. Do not blindly scaffold a full wiki or create empty memory files.
- Reuse authoritative README/docs/specifications via links and concise summaries rather than copying whole documents. For a new/unknown project, distinguish proposed requirements/design from existing behavior. Do not fabricate architecture to satisfy a documentation checklist.
- Use the established project-memory root. In a monorepo, keep service-specific facts explicitly scoped and preserve parent notes; do not overwrite a repository profile with one package's description. Ask when destination/ownership is ambiguous.
- Suggested minimum: `.cowork/project.md` as a front door, `.cowork/memory/functional.md` for intended users/workflows/rules, and `.cowork/memory/technical.md` for verified architecture/data flow/interfaces/dependencies. Reuse equivalent existing files instead of duplicating them.
- Record source paths/revision or observation date, confidence and open questions. Summaries must be useful, current, portable and free of secrets.
- Use non-overwriting bootstrap and scoped memory-write/file tools only when those writes are authorized. Do not treat a read/status call as initialization. If required documentation cannot be prepared safely or a material requirement remains unknown, report the blocker before implementation.

## 5. Implement the approved logic, not extra work

- Fresh-read target files before editing. Reuse existing components, validation, services and error patterns; minimize the diff. Preserve public contracts and unrelated state.
- Apply the root-cause fix at the correct layer. Check neighboring paths and callers, not only the visible symptom. Do not use global user/organization/session state where scope-specific state is required.
- Preserve meaningful UI state and approval history. Guard asynchronous late responses, cancellation, retries, revisions and concurrent writes where applicable. Do not automatically retry an uncertain non-idempotent operation.
- Keep credentials and authorization server-side where appropriate. Never turn a role preference or supplied username into permission, weaken validation/ACLs or expose secrets in prompts, notes, commands, logs or fixtures.
- Review dependency/lockfile consistency and populated-data/schema compatibility when affected. Do not install packages or execute live schema changes without their separate authorization.
- Use synthetic/local fixtures for development tests. Odoo/ERP uses the authorized configured Vera MCP connector only; no direct/raw/retired fallback, test creates or unauthorized business writes. A software task does not authorize sending email or external notifications.
- Stop and replan for a materially different fix, new subsystem, unexpected destructive requirement or concurrent conflict. Do not overwrite another contributor's changes.

## 6. Test changed scenarios and protect existing behavior

- Add or update regression tests for the exact approved scenarios. For a bug, demonstrate failure before the fix and success after where practical; otherwise state why that proof is missing.
- Cover relevant normal, negative, boundary and neighboring cases: invalid/empty inputs, permission and tenant denial, missing resources, stale/concurrent updates, cancellation/retry and error recovery. Select applicable cases rather than inventing irrelevant tests.
- Assert observable behavior and persisted/read-back state where applicable, not merely an implementation string or a mocked success. Label static, mocked, unit, integration, browser and physical tests accurately.
- Run the smallest relevant tests first, then impacted integration/typecheck/lint/build and broader regression checks as justified. Inspect scripts before execution; never use live business writes or production data to obtain a green test.
- Review the final diff against the approved file/scope list. Do not disable tests, weaken assertions/validation, clear data or change expected behavior just to pass.
- Say that tests reduce regression risk; never promise no unexpected breakage. Report failures, skipped checks, unsupported environments and pre-existing warnings separately. A build is not proof of UI behavior, deployment or production acceptance.

## 7. Save reusable project memory deliberately

After validation, perform the memory updates included in the approved plan. If a new durable finding needs a new destination/scope, propose that update before writing.

- Distill what will change a future action: verified functional behavior, architecture boundaries, decision/rationale, working test commands, root cause and prevention, or an important limitation.
- Compare existing notes first, update the canonical relevant section, and skip no-op/duplicate entries. Preserve useful history and current ownership; do not reorganize or delete unrelated notes automatically.
- Use concise source/date/confidence metadata and repository-relative paths. Keep functional/technical notes current with the approved change. Record unverified statements as unverified, not completed facts.
- Do not store raw conversations, full logs, credentials, personal/private business records or noisy status diaries. `.cowork` can be shared/versioned: principal-restricted results are not automatically safe for project memory; verify destination audience and authority first.
- Keep project `.cowork` notes separate from personal agent MemFS. Do not copy/sync between them, edit another agent's memory, commit/push notes or publish them automatically. No continuous background capture is introduced by this skill.
- If saving is blocked, report exact pending notes/paths; do not claim memory was updated or substitute a different shared store.

## 8. Return a complete but compact receipt

Report: **what changed, why, affected files, scenario/root-cause evidence, tests and results, memory paths and short update summaries, remaining limitations/next actions.** Use the completion template; expand only consequential details.

Separate local edits, tests, commit, push, deployment, human-visible behavior and live acceptance. Mark each applicable state verified/pending/failed/not checked. Do not say “done” when required tests or memory work failed; report partial completion precisely. Do not infer Git/publication or production success from successful editing/building.

## Skill validation and rollout

Maintain this skill in `VerivoltDev/Skills/developing-software`. Run `python3 -B -m unittest discover -s scripts -p 'test_*.py'` from this directory and the authoring package validator before distribution. Contract tests check the written package, not whether a model obeys it. Use runtime permission/plan controls for enforcement and evaluate the acceptance cases with synthetic/read-only fixtures. Installation, role association, runtime activation and live coding acceptance require their own authorization and verification; creating the skill does not perform them.
