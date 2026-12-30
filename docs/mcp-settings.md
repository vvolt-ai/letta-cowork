# MCP create/edit settings

The desktop editor follows the normal web MCP form in `ai-platform/services/cowork-web/src/components/mcp/McpSettingsPage.tsx`. Both persist through Vera's existing `/mcp/servers` API; renderer code does not connect to MCP providers directly.

## Form contract

- Right-side, scrollable create/edit drawer with a fixed action footer.
- Explicit **Parse pasted config** followed by editable Name, Agent description, Transport and URL. Save uses the reviewed fields, not stale pasted JSON.
- Authentication: None, Static token/headers, or OAuth/OpenID. OAuth exposes scope overrides and optional pre-registered client ID/secret, requires HTTP transport, and de-duplicates scopes.
- Separate custom-header and environment JSON objects; values must be strings. Environment names use uppercase letters, digits and underscores. Stdio configurations and ambiguous multi-server imports are rejected.
- New servers default to **Share with workspace ON** and Enabled ON, matching web. Bhavesh explicitly approved this UI default on2026-12-04. Edit retains the existing values. The backend's omitted-flag/private default is unchanged.
- Server `canManage: false` hides desktop Edit/Delete controls; backend ownership/tenant checks remain authoritative. Super-admin public-access administration remains gated on the web; it is not exposed by this change.

## Credentials and lifecycle

### Local MCP (desktop only)

In **Settings → MCP Servers → Local MCP**, paste a single stdio entry under
`mcpServers`, review the exact command and arguments, then save it. Saving does
not start the process. Enable the entry explicitly; enabling or editing an
enabled command requires local confirmation. Local chats on **This computer**
can discover and invoke it with `LocalMcpListTools` and `LocalMcpCallTool`.
Discovery and invocation follow the chat's normal approval mode. Full Access
does not prompt per call. Standard, Auto-allow edits, and Strict use their
normal prompts and honor tool/session grants; arbitrary Local MCP calls are not
classified as read-only or as built-in edits, and discovery may start a process.
An **Always allow** grant applies to the Cowork gateway (for example,
`LocalMcpCallTool`), not just the specific MCP operation shown in the prompt.
The command runs with your OS account's privileges, not in a sandbox; only
enable software you trust. Prefer a pinned version instead of `@latest`.

Command and argument configuration stays in the local app profile, scoped to
the signed-in Cowork account. Do not put credentials in command arguments.
The process receives a limited OS environment, not Cowork credentials or agent
secrets. There is no env/HTTP import in this local panel. It is not available to
Vera Server, registered computers, background turns, or subagents. Cowork starts
the connection on the first permitted discovery and closes it when the turn is
released; the server may start its own subprocesses under your OS account. Local
MCP results deliberately returned to the agent can be sent to the model provider.
Use **Remove** and confirm the named server to forget its configuration on
this computer. It does not uninstall the program or affect Vera connectors.
Editing, disabling, or removing a server invalidates the current Local MCP
turn grant; it does not undo an operation that has already started. No
automatic call replay.

### My credentials (personal static-token override)

Desktop and web MCP settings offer **My credentials** on every visible connector, including shared rows with `canManage: false`. For HTTPS HTTP/SSE connectors using static/no authentication, a signed-in user can save a write-only personal token for the server's configured authentication header (default `Authorization`), or explicitly remove their override with **Use shared credentials**. Include `Bearer ` when the provider requires it. OAuth still uses the existing per-user Connect flow; trusted Vera runtime identities are not replaceable.

The override is encrypted in Vera, scoped to connector/organization/authenticated user, and never returned to the UI. It does not edit the shared token, URL, transport, header name, sharing or teammates' credentials. Personal authentication replaces the shared secret bundle: shared custom headers/environment and OAuth client secrets are not inherited. The normal provider tool catalog remains shared; personal-auth Refresh tools cannot overwrite it. Use **Test** for the personal connection; remove the override before refreshing the shared catalog. More privileges/private tool schemas are not automatically published to teammates.

Both writes carry an opaque account/target context from a fresh status read. Account, URL, transport, auth mode or configured header changes require review/resaving; stale overrides fail closed rather than silently reverting to shared identity. Provider rejection/storage failure does not fall back to the shared token. Connections are separated by actor/credential version, and removal/rotation closes only that actor's cached connections and rejects old in-flight handshakes. This does not undo or prove cancellation of already-started provider operations. Scoped legacy shell exports use the personal secret on their next construction; existing child processes are not restarted automatically.

**Activation:** apply AI Platform migration `services/vera-cowork-server/migrations/20261207-mcp-personal-auth.sql` through the authorized deployment route **before** deploying the backend. Rebuild/reload web and the desktop preload/main bundle for the new API bridge. No migration, live token save, provider call, deployment or restart is performed by source validation. Existing shared defaults and OAuth records need no migration/copy.

API: `GET /mcp/servers/:id/personal-auth` returns status, `contextId` and the reviewed target URL only. `PUT` accepts `{contextId, authToken, authHeaderName?}`; `DELETE` accepts `{contextId}`. Actor/organization IDs are never accepted from the body. Only interactive user JWTs manage this setting; service/MCP tokens cannot. Management calls do not retry automatically, connect/discover providers or export credentials to the renderer.

`node test/mcp-personal-auth.browser.mjs` exercises both real settings pages with synthetic API/IPC responses, including read-only shared servers, write-only fields, failed-draft preservation, busy guards, removal and mobile layout. Backend personal-auth tests cover encryption, owner/org isolation, ciphertext scope binding, stale account/target approvals and late connection races.

Saved tokens, OAuth credentials, headers and environment values are write-only and are never hydrated from sanitized/masked responses. On edit, blank inputs omit those auth properties and preserve stored values for an unchanged credential context. Entering `{}` explicitly clears only the selected header/env map. Vera may still invalidate credentials when endpoint/auth/scope context changes; the form does not bypass that boundary.

OAuth configuration is supported here; browser consent still uses **Connect** in web MCP Settings. The form does not automatically authorize OAuth or call Test/Invoke endpoints. Vera's existing save-time tool discovery may still run; that server behavior is unchanged.

The drawer blocks dismissal and duplicate submissions while saving. Failed/uncertain saves retain the draft without automatic retry. Each opened editor owns its lifecycle, so late results cannot close a different editor or overwrite a new draft. Closing discards the in-memory secret inputs.

## Validation

`bun test test/mcp-settings-form.test.ts` checks defaults, import/manual-edit precedence, write-only credentials, validation and payloads. `node test/mcp-settings.browser.mjs` exercises the real component/theme with in-memory fake saves, including mobile geometry and lifecycle guards. Browser fixtures require an already-installed Playwright/Chrome; they do not use live connector credentials or APIs.

After Electron compilation, run `node --test test/local-mcp.test.mjs` and
`bun test test/local-mcp-form.test.ts` for the synthetic stdio handshake,
approval modes and grants, revocation, and disabled-by-default import. These tests do
not install or run Desktop Commander.

See `.cowork/memory/mcp-settings-parity.md` for the dated implementation receipt. Desktop and web production bundles are validated in temporary output directories rather than overwriting existing generated output.
