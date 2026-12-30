# MCP create/edit parity

## Local stdio MCP scope

The desktop-only Local MCP panel is separate from Vera's HTTP/SSE editor. Its
reviewed command/args stay in the current Cowork account's local app profile.
Only interactive native SDK chats on **This computer** can use the local tools;
Vera Server, registered computers, schedules and children do not inherit them.
After explicit enablement, discovery and invocation follow the chat's normal
approval mode and tool/session grants rather than a separate once-only rule.
See `docs/mcp-settings.md` for the launch and approval boundaries.

Source/date: Bhavesh, 2026-12-04. Level2 internal engineering; confirmed source comparison. Use current checkouts without worktrees; no commit/push/restart/live connector changes authorized.

## Baseline and approved scope

- Architecture: renderer MCP forms -> preload/IPC -> `src/electron/api/endpoints/mcp.ts` -> Vera `/mcp/servers`; backend DTOs/auth encryption and authorization remain authoritative.
- UI reference: `ai-platform/services/cowork-web/src/components/mcp/McpSettingsPage.tsx`. Match its right-side create/edit drawer, explicit paste/parse, description, HTTP/SSE, None/Static/OAuth fields, headers/env JSON, sharing and enabled controls using desktop design tokens.
- Style/structure: feature-owned renderer model/component; mirror wire types in renderer and Electron (separate TypeScript projects). No renderer imports of main-process code; no new dependencies.
- Existing behavior: preserve secret write-only semantics, private/shared ownership on edit, current API routing, agent attachment/tool discovery, and gated public access. No automatic OAuth authorization or MCP test/invocation.
- Security decision: user explicitly approved the web's organization-sharing ON default for new servers. Preserve saved sharing values on edit. Blank secret/header/env edit inputs must not erase stored encrypted credentials. Explicitly entered `{}` may clear a map; never hydrate secret maps from masked responses.
- Validation: pure model/payload regressions; synthetic rendered create/edit flows with no live API/connector calls; desktop type/build checks with renderer output staged externally to preserve dirty `dist-react/index.html`. Web changes limited to fixing blank-edit header/env preservation, tested and built separately.

## Verified implementation — 2026-12-04

- Desktop now uses the web's normal create/edit field set in an accessible, right-side Radix drawer. Separate draft/import/validation/payload logic lives in `mcpForm.ts`; renderer and Electron wire types include description, auth mode, OAuth scopes and registration credentials. Existing IPC forwards payloads unchanged. New workspace-sharing default ON was explicitly approved; edit values are preserved. Edit/Delete obey `canManage`; server permissions/public controls are unchanged.
- Pasted JSON is explicitly parsed and reviewed; later manual fields win. Both clients reject ambiguous multi-server/stdio and non-string-map imports. Missing auth/secret maps in pasted config do not clear existing draft values.
- Fixed a web edit bug: default `{}` maps could clear encrypted headers/env when a saved header name was submitted. Both clients now omit blank edit maps/secrets; explicitly entered `{}` clears only the selected map. Masked responses are never hydrated. Backend credential-context invalidation remains authoritative.
- Desktop editor lifecycle is keyed to each opening/selected server. Pending saves disable dismissal/duplicate submits; failed/uncertain saves retain the draft without automatic retry. Late results cannot close a new editor. OAuth setup fields are supported; actual browser consent still uses web Connect (no new desktop OAuth flow claimed).
- Verified: **43 desktop renderer/model tests**, **4 web credential tests**, **13 backend MCP contract tests**, real desktop/web browser fixtures with synthetic callbacks/API interception, desktop/mobile screenshots and geometry, clean targeted renderer lint/format checks, Electron compilation and both frontend type/production builds. Production bundles were staged externally; the existing dirty generated index was preserved. Large desktop-chunk and deprecated formatter-option warnings remain non-fatal.
- No full unrelated repository suites claimed. No live connector/OAuth/public-access calls, credential changes, restarts or deployments. Bhavesh subsequently authorized commit/push on2026-12-04; remote publication requires ref readback and is not implied by a local commit. Unrelated local artifacts remain untouched. Source/details: `docs/mcp-settings.md`; paired web `services/cowork-web/docs/mcp-settings.md`.
