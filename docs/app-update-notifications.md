# App-update notifications

Cowork checks the Vera-managed release feed. On a compatible packaged build, it downloads and verifies approved installers in the background, then shows **Open installer** (macOS/Windows) or **Show downloaded archive** (Linux). Cowork never opens the installer automatically or restarts itself. Browser downloads remain available for compatible releases without background-download metadata or if staging fails.

## Windows manual updates

The restart-to-update pilot is removed. Save your work, then choose **Open installer** or **Download in browser**. Cowork does not prepare a post-exit worker, run NSIS silently, or quit on your behalf.

Existing Windows releases with `windowsRestart: true` still require an edition and checksum. For these releases, Cowork also verifies the registered per-user installation and the matching Authenticode signer before staging and opening locally. If those checks fail, use the browser download. `bun run dist:win:signed` still builds a signed NSIS installer without publishing it.

## Behavior

- Packaged apps check30 seconds after startup, on the authenticated UI mount, then every hour. Background polling and automatic-check throttling share the same one-hour interval. Scheduled ticks bypass that cooldown so startup/auth/manual check timing cannot accidentally skip an hour; authentication, packaged-build and snooze gates still apply. Development builds check only on explicit manual requests. Concurrent checks are coalesced; manual retries have a30-second cooldown.
- Later snoozes that release for24 hours in the local app profile. Newer versions are not suppressed; a manual check can show the snoozed release again.
- Main-process checks pin the existing Vera origin, user and organization. Late results from a previous account/origin are discarded. Pending download approval is cleared on scope changes. No Vera or GitHub token is passed to the renderer or browser URL.
- Background staging requires an exact OS/architecture and explicitly matching `full` or `remote-only` edition plus a valid SHA-256. Full clients can still open legacy unmarked releases in the browser; remote-only clients require an explicit remote-only installer. Older clients do not distinguish editions and should receive a verified edition-specific bootstrap installer through the approved distribution route.
- The main process fetches the exact approved HTTPS URL without Vera credentials or redirects, streams into a private temporary directory, and caps transfers at 2 GiB, 30 seconds idle and 15 minutes total. A changed/revoked release or observed auth scope change invalidates the staged file; normal app shutdown also discards it. Staging is session-local and a closed app does not download; clear temporary files after abnormal shutdown using normal OS maintenance.
- Opening accepts only the approved version and an explicit browser/installer action, never a renderer-supplied URL/path. The app refreshes the feed and, for a staged installer, rechecks the file checksum immediately before opening. Internet-download provenance is applied on macOS (quarantine) and Windows (Mark of the Web); failure prevents built-in opening. Checksums match approved bytes but do not replace OS signing, notarization, or trust checks.
- A missing/older/unconfigured Vera feed is reported distinctly from “up to date.” Errors do not trigger logout, model calls or retries against another server. Update requests have a10-second abort deadline and a32KiB response ceiling; redirects are refused.
- IPC requires the owned live main frame and the existing trusted UI frame validator. Preload exposes only check/status/dismiss/version-bound download operations. No agent tool is registered for updates. Sandboxing, Node integration and context isolation are not weakened.
- The notification sits below settings/dialog overlays and away from the existing bottom-right session notifications.

## Release setup is still required

The authoritative feed schema and operator checklist live in `ai-platform/services/vera-cowork-server/docs/desktop-updates.md`. Vera provides authenticated `GET /desktop-updates/latest`; the super-admin release editor manages approved metadata, and deployment configuration controls exact `VERA_DESKTOP_DOWNLOAD_HOSTS`. Publish an explicitly edition-tagged asset with its real checksum at a durable HTTPS endpoint that serves the bytes directly (no browser login or redirect) to enable background download.

The current build workflow produces14-day GitHub artifacts, not automatically published installer releases. A human release process must bump the **app version**, publish durable platform installers, verify checksums and configure the catalog. No new version, download host, catalog, release upload or server deployment is created by adding this feature. Apps built before the checker need one manual upgrade to receive later notifications.

## Validation

Synthetic tests cover numeric stable-version comparison, platform/OS selection, allowlisted URLs, metadata limits, JWT endpoint restriction, snoozing, in-flight deduplication, account-switch races, downgrade rejection and explicit version-bound download. Real sandboxed Electron preload/IPC is exercised by `test/desktop-update-ipc-smoke.cjs` with fake feed/URL opening and an isolated profile. `test/desktop-updates.fixture.html` renders the actual notification/settings components with mocked IPC, never live accounts or downloads.

Live configured release delivery, real downloads/installs, Windows/Linux execution, OS notification permissions and production rollout are separate states. This feature uses an in-app notice, not a native OS notification requiring new permissions.
