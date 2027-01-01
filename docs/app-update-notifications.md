# App-update notifications

Cowork checks the Vera-managed release feed. On a compatible packaged build, it downloads and verifies approved installers in the background, then shows **Quit and install** (Windows), **Open installer** (macOS), or **Show downloaded archive** (Linux). Cowork never opens an installer automatically or relaunches itself. Browser downloads remain available.

## Windows manual updates

Save your work and choose **Quit and install** for a staged installer. Cancel is the default in Cowork's confirmation. After confirmation Cowork refreshes release approval, verifies the exact EXE and matches its Authenticode signer to the registered per-user installation. If the check fails, use **Download in browser**.

Cowork refuses the handoff while chats (including pending starts and tool approvals) or local scheduled runs are active, or when it cannot verify an owned SDK session is safe to close. It pauses new local work while opening the installer. If launch fails, Cowork stays open and resumes accepting work. If Windows accepts the launch, Cowork uses its normal graceful quit path and leaves the EXE available to the wizard. Finish installation in NSIS. There is no silent install, post-exit worker, automatic Cowork relaunch or promise that the wizard completed. Wait for Cowork to exit before advancing if NSIS asks to close it. Local schedules cannot start during the handoff; it does not stop Vera-hosted runs.

Existing Windows releases with `windowsRestart: true` still require an edition and checksum. For these releases, Cowork also verifies the registered per-user installation and the matching Authenticode signer before staging and opening locally. If those checks fail, use the browser download. `bun run dist:win:signed` still builds a signed NSIS installer without publishing it.

### Ship a setup EXE inside a ZIP

- Publish a Windows asset with `format: "zip"`, an explicit edition, the ZIP's `sha256`, and `installer: { "entryName": "Vera Cowork-Setup-<version>-x64.exe", "sha256": "<SHA-256 of the signed EXE>" }`. Use the exact case-sensitive filename from the archive. The ZIP must contain only that top-level setup EXE, not a portable app directory or other files. Sign the EXE before creating the ZIP and computing either hash.
- Use a durable, allowlisted HTTPS URL that serves the ZIP directly, without browser login or redirects. An expiring GitHub Actions artifact URL is not an in-app download endpoint. Publish a separate matching `exe` asset if older Cowork clients still need this release; only ZIP-capable Windows clients advertise `windowsZip=true`.
- Cowork verifies the ZIP before reading it, streams the one approved entry to a private temporary file with an independent size limit, and verifies the extracted EXE's SHA-256, matching Authenticode signer and per-user installation. It applies Mark of the Web to the EXE and discards the ZIP after successful extraction. **Quit and install** uses the same confirmed handoff as a standalone EXE. If staging fails, **Download in browser** opens the approved ZIP URL for manual download.
- Before rollout, test a signed ZIP upgrade on Windows from the supported installed build; local synthetic tests do not verify Authenticode, the registered install, or the NSIS wizard.

## Behavior

- Packaged apps check30 seconds after startup, on the authenticated UI mount, then every hour. Background polling and automatic-check throttling share the same one-hour interval. Scheduled ticks bypass that cooldown so startup/auth/manual check timing cannot accidentally skip an hour; authentication, packaged-build and snooze gates still apply. Development builds check only on explicit manual requests. Concurrent checks are coalesced; manual retries have a30-second cooldown.
- Later snoozes that release for24 hours in the local app profile. Newer versions are not suppressed; a manual check can show the snoozed release again.
- Main-process checks pin the existing Vera origin, user and organization. Late results from a previous account/origin are discarded. Pending download approval is cleared on scope changes. No Vera or GitHub token is passed to the renderer or browser URL.
- Background staging requires an exact OS/architecture and explicitly matching `full` or `remote-only` edition plus a valid SHA-256. Full clients can still open legacy unmarked releases in the browser; remote-only clients require an explicit remote-only installer. Older clients do not distinguish editions and should receive a verified edition-specific bootstrap installer through the approved distribution route.
- The main process fetches the exact approved HTTPS URL without Vera credentials or redirects, streams into a private temporary directory, and caps transfers at 2 GiB, 30 seconds idle and 15 minutes total. A changed/revoked release or observed auth scope change invalidates the staged file before launch. Normal quit discards unlaunched files, but a successful Windows handoff leaves the installer in temporary storage so it can finish. Clear leftover installers with normal OS temporary-file maintenance after setup has closed.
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
