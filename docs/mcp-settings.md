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

Saved tokens, OAuth credentials, headers and environment values are write-only and are never hydrated from sanitized/masked responses. On edit, blank inputs omit those auth properties and preserve stored values for an unchanged credential context. Entering `{}` explicitly clears only the selected header/env map. Vera may still invalidate credentials when endpoint/auth/scope context changes; the form does not bypass that boundary.

OAuth configuration is supported here; browser consent still uses **Connect** in web MCP Settings. The form does not automatically authorize OAuth or call Test/Invoke endpoints. Vera's existing save-time tool discovery may still run; that server behavior is unchanged.

The drawer blocks dismissal and duplicate submissions while saving. Failed/uncertain saves retain the draft without automatic retry. Each opened editor owns its lifecycle, so late results cannot close a different editor or overwrite a new draft. Closing discards the in-memory secret inputs.

## Validation

`bun test test/mcp-settings-form.test.ts` checks defaults, import/manual-edit precedence, write-only credentials, validation and payloads. `node test/mcp-settings.browser.mjs` exercises the real component/theme with in-memory fake saves, including mobile geometry and lifecycle guards. Browser fixtures require an already-installed Playwright/Chrome; they do not use live connector credentials or APIs.

See `.cowork/memory/mcp-settings-parity.md` for the dated implementation receipt. Desktop and web production bundles are validated in temporary output directories rather than overwriting existing generated output.
