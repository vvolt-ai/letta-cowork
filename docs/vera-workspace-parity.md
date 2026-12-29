# Messaging channels and automations in Cowork

Cowork renders the Vera web screens inside the desktop app. Messaging channels
use Vera’s ownership, sharing, provider configuration, runtime status and Zoho
connection flows. Automations use the server’s recurring, one-off and inbound
webhook tabs, Direct and JEV editors, and linked delivery/run history.
Both screens use Cowork’s theme, including dialogs and editors. The schedule
table keeps search, sort and pagination compact, with Edit, Pause/Resume and
Delete under each schedule’s **More** button.

The desktop-only **Runs on** selector is available for recurring and one-off
tasks. **Server** is the default. **This computer (Cowork)** uses the signed-in
desktop scheduler; Cowork must be running in the selected workspace. Local
one-off tasks use the saved instant rather than registering a cron expression.
The desktop does not replay a one-off missed while it was closed. Inbound
webhooks always belong to Vera Server and aren’t registered as desktop cron jobs.
Before a local timer fires the agent, Cowork reads the current definition and
requires a confirmed history entry. A rejected or uncertain admission is not retried.

## Updating the web UI snapshot

`src/ui/features/vera-workspace/web/UPSTREAM.txt` pins the source revision in the
private `ai-platform` repository. The desktop wrapper reuses that revision’s
components and styles, isolated from the rest of Cowork. The sync script adds
the desktop transport, portal and execution-target adaptations to the snapshot;
make changes to those transformations rather than hand-editing generated files.

```sh
node scripts/sync-vera-workspace.mjs ../ai-platform <ref> > /tmp/vera-workspace.patch
```

Review and apply the generated ApplyPatch input, then run the focused checks
below. The script rejects changed adaptation anchors so a source upgrade cannot
quietly omit the local execution selector or transport bindings.

The Electron bridge allowlists specific existing Vera paths and methods, pins
the authenticated workspace, and does not transfer login tokens to the renderer.
It rejects redirects for authenticated requests and does not replay writes on
authentication failure. Incoming credentials are write-only; the web flow’s new
webhook capability URL is shown only in the current editor. Zoho consent opens
at the verified provider in the system browser. On an owned, disconnected
channel, enter its primary Zoho mailbox address. On a connected channel,
choose **Reconnect…** to reveal the form; **Cancel** discards the draft without
starting consent. Shared channels do not offer a connection form. The desktop
posts the channel ID and mailbox address to Vera Server,
checks the returned channel ID, and opens the returned Zoho consent URL. After
consent, **Refresh** reads each connected channel’s mailbox metadata separately.
Vera Server handles the callback and credentials; there is no local Inbox,
Express listener on port 4321, or desktop OAuth fallback. Existing local data is
not deleted. No channel bridge runs locally.

```sh
bun run transpile:electron
node --test test/vera-workspace-routes.test.mjs test/vera-workspace-zoho.test.mjs test/vera-workspace-local-scheduler.test.mjs
node test/vera-workspace-parity.browser.mjs
```
