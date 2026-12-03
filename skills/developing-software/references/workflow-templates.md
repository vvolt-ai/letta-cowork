# Developer workflow templates

Adapt these to the task. Keep the plan and receipt readable; use details only where they affect implementation, risk or approval. Never fill unknown fields with plausible guesses.

## Bug scenario

```markdown
### Scenario to confirm
- Surface/version/environment:
- Actor/role and prerequisites (no credentials):
- Steps and exact relevant input:
- Expected behavior:
- Actual behavior/error:
- Frequency and when it started:
- Evidence already supplied:
- Reproduction: reported / reproduced / not reproducible yet
- Root cause: hypothesis / confirmed, with source/evidence
- One material clarification needed:
```

If the current request already confirms this scenario, summarize it instead of asking for the same information again. For missing details ask the next useful question, not a questionnaire of every possible field. When a test cannot be written/run read-only, propose a diagnostic-only plan and wait for approval before that work. Do not present a planned assertion as an observed failure.

## Plan approval

```markdown
## Proposed plan — awaiting approval
**Goal / acceptance criteria:** ...
**Scenario and cause:** ... [reported/reproduced/hypothesis/confirmed]
**Current → proposed logic:** ...

| File / bounded path scope | Planned change | Why needed |
|---|---|---|
| src/... | ... | ... |
| tests/... | ... | ... |
| .cowork/... | ... | ... |

**Documentation prerequisites:** Missing functional/technical details to prepare
from verified sources before application code changes; list unknowns separately.
**Behavior to preserve / non-goals:** ...
**Validation:** Scenarios, regression checks, commands and relevant side effects.
**Risks / compatibility / recovery:** ...
**Separate approvals still required:** Branch, dependency installation, commit,
push, deployment, destructive/data/business-system operations, as applicable.

Do you approve this plan and its listed code, test and project-memory changes?
```

Stop after asking. If the approved scope is diagnostic-only, return the findings and a separate implementation plan. An ambiguous response needs clarification. An explicit approval of this plan is not approval of an expanded plan, release, branch decision or live-data test.

## Minimal project-memory contract

Reuse existing owners and equivalent filenames. Create only files with useful content; do not copy this whole tree into every project.

```text
.cowork/
  project.md                  # compact front door and links
  memory/
    functional.md             # what the relevant system must do
    technical.md              # how the verified system is structured
    decisions.md              # durable choices and rationale, when needed
    testing.md                # validated commands and coverage, when needed
    gotchas.md                # repeatable failures/prevention, when needed
```

### Functional notes: required information when missing

- Purpose, intended users and relevant workflow.
- Inputs, expected outputs and confirmed business/behavioral rules.
- Acceptance criteria and behavior that must not change.
- Important edge/failure cases and external dependencies.
- Source paths/date, confidence and explicitly unresolved product questions.

### Technical notes: required information when missing

- Verified stack/package versions and source/manifest links.
- Scoped component boundaries, entrypoints and data/state flow.
- Relevant API/interface/schema contracts and identity/tenant boundaries.
- Dependency/configuration references without copying secret values.
- Test/build commands with their execution directory and verification date.
- Local/source/deployed state distinction and significant unknowns.

If canonical project docs already cover this, save a concise source-linked summary and the task-specific gap, not another competing specification. For greenfield work, label approved design as planned until implemented and tested. For monorepos, name the service/package explicitly and preserve shared parent context.

Example note metadata:

```markdown
# Scheduler completion behavior
Scope: services/example-api
Source/date: src/runtime/example.ts; test/example.spec.ts; YYYY-MM-DD
Confidence: Confirmed by named local tests; production behavior not checked

- Fact / current behavior: ...
- Decision and reason: ...
- Reuse / prevention: ...
- Validation command and result: ...
- Open limitation and owner/source to verify: ...
```

An uncommitted note is saved locally, not committed, pushed or synced. A successful write acknowledgment alone is not proof of remote publication. Keep private agent MemFS separate and do not automatically place principal-restricted source data into shareable notes.

## Scenario-driven validation matrix

| Scenario | Expected result | Test / evidence | Actual outcome |
|---|---|---|---|
| Original failing case / required new behavior | ... | Regression test | Failed before / passed after / not demonstrated |
| Neighboring unchanged workflow | ... | Existing or added test | ... |
| Applicable invalid/empty/boundary input | ... | Negative/boundary test | ... |
| Applicable user/org/permission boundary | ... | Isolation/denial test | ... |
| Applicable concurrency, cancellation or uncertain operation | ... | Race/error recovery test | ... |

Use only applicable rows. Test the mechanism and externally observable result. Do not count a static source-string assertion as a runtime interaction test or a fake API success as actual persistence/physical validation. Keep production endpoints and credentials out of fixtures.

## Completion receipt

```markdown
## Result: complete / partial / blocked
**Summary:** ...

| Changed file / area | What changed | Why |
|---|---|---|
| ... | ... | ... |

**Scenario / root cause:** ... [confidence and evidence]
**Tests:** Commands/scenarios and actual results; distinguish mocked, unit,
integration, browser and live checks. List failures/skips and residual risks.
**Project memory updated:**
- .cowork/... — one-sentence durable update; source/confidence where material.
[Or: no durable update needed; or exact blocked/pending note writes.]

**Delivery state:** Local source ...; tested ...; committed ...; pushed ...;
deployed/reloaded ...; human-visible/live acceptance ... [only applicable states].
**Remaining work / next action:** ...
```

Provide a complete file/area account and meaningful rationale without dumping diffs, raw logs or a conversation transcript. Keep memory updates as a short summary. Do not hide a failed check behind “implemented,” or claim a state not verified by the relevant receipt.
