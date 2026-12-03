# Required desktop updates

Source/date: Bhavesh's approved flag-only plan, 2026-12-03. Internal project context; implemented and locally validated. Commit/push authorized subsequently; deployment is not authorized.

Existing behavior: the authenticated Vera feed is validated in Electron, scoped by server/account, and projected to renderer display metadata. Optional updates can be snoozed for 24 hours. Browser download is version/digest-revalidated and never installs or restarts the app. See `docs/app-update-notifications.md` and `src/electron/services/desktop-updates/`.

Approved change: release-level boolean `required`, omitted means false. A newer compatible required release must ignore snoozes, reject IPC dismissal and keep a non-dismissible modal visible during checks/errors and after opening the browser. Only a valid subsequent feed response may remove the same-scope requirement. Preserve scope isolation, active work and optional behavior. No minimum supported app-version field.

This increment does not implement the proposed web release editor, anonymous update feed, email-extension/remote updaters or automatic installation. It cannot retrofit old clients or enforce a requirement before a successful feed check. No live release, database schema, dependency or deployment action is authorized.

Validation: 27 desktop service/transport/IPC regressions passed; Electron and renderer TypeScript checks and isolated Vite production build passed. Real sandboxed Electron preload rejected required dismissal and kept the prompt after a mocked download. Visible isolated Chrome verified top-layer modality, Escape/outside/background protection, keyboard focus, download/recheck persistence and optional Later. No live accounts/downloads/installers were used. Scoped lint: zero errors, five existing warnings; changed-code format/diff checks passed.

UI gotcha: native `showModal()` makes the background inert, but Chrome can move keyboard focus out at the end of the tab sequence. The required dialog explicitly wraps Tab/Shift+Tab among its enabled buttons. Preserve this when changing modal actions.
