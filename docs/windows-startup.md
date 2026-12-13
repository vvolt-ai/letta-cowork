# Windows installation and startup

## Approved behavior

- Windows distribution uses an NSIS per-user installer, not a self-extracting
  portable executable. Installation extracts once; the installed shortcut starts
  Electron directly. Preserve the app ID, product name and existing user data.
- A lightweight, local splash appears before importing desktop services. Acquire
  the single-instance lock first. Repeated launches focus startup or the existing
  window rather than initializing another runtime.
- Essential readiness means desktop IPC/services are registered and the React
  authentication/loading gate has settled (workspace **or** login screen). It does
  not mean authentication succeeded or that every remote service is available.
- Skill downloads, bridges and other optional background work do not gate the
  splash. Do not weaken authentication or replay chat/model requests.
- Hidden/login launches remain hidden. A later explicit activation reveals the
  splash or workspace. Slow startup offers the existing app's loading screen;
  a failed interface load can be reloaded. Core initialization is not blindly
  retried because it may have partially registered services.

## Implementation and validation

Entry: `src/electron/main/bootstrap.ts`; startup state and splash live beside it.
The renderer reports readiness through a narrow preload bridge shared by full
and remote-only builds. Only the main window's main frame may report readiness.
Main-process timing logs contain fixed stage names and elapsed milliseconds, not
credentials, mailbox contents or request payloads.

Validate NSIS configuration, hidden launch, repeated activation, out-of-order
readiness, failed/slow startup, and spoofed readiness. Compile Electron and run
the targeted startup tests. A macOS compilation or test is **not** a Windows
installer build, signing check, install/upgrade test or Windows performance result.
Measure installed cold/warm launches and repeated clicks on an authorized Windows
machine before claiming the five-minute delay is resolved there.

## Building and rollout

On Windows, `bun run dist:win` produces
`dist/Vera Cowork-Setup-<version>-x64.exe`. The existing Windows CI job runs this
command and uploads the installer as a build artifact; it does not publish a
release. No version bump, code-signing policy change or automatic update rollout
is implied by this source change.

After installation, use the installed desktop/Start-menu shortcut. Launching an
old portable EXE still uses the old self-extraction behavior. Keep existing user
data; installer removal is configured not to delete it.

The 45-second slow-start message is feedback, not a bypass of authentication or
an assertion that all background work finished. It can expose the existing app
loading screen. Interface failures offer reload; core initialization is not
repeated. Fixed stage timings are logged under `[desktop-startup]`.
