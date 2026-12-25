# Browser sharing in desktop chat

In an existing **This computer** chat with a desktop agent, open the right pane.
Enter an HTTPS address on **New tab** and press Enter. The website opens beside
chat, not in a separate Chrome window. Drag the divider to resize it (or use the
arrow keys while the divider is focused). The tab strip can expand or close the
pane and show Activity and permissions. Click, type, scroll and sign in directly
in the page.
Resizing updates only the embedded view bounds; it doesn't navigate or reload.
**Reload** is explicit. URL and loading indicators use browser events, not
screenshot polling.

Choose **Give this chat access**, then send a message in the same conversation.
The agent can inspect visible text, navigate within the site, click, fill ordinary
fields, select options and verify results. Navigation, click, fill and select
ask for a fresh, exact approval even in Full Access. The browser tools cannot
run arbitrary scripts or access other tabs. Page text is untrusted data and may
appear in the agent conversation; do not share pages containing secrets.

Once shared, **Always allow navigation** skips prompts for recognized read-only
Vera navigation, such as opening Automations, switching to Inbound webhook, and
dismissing the run-history drawer with its close button.
Unrecognized controls and other sites still ask. Form input, submissions,
and other changes still require approval even with this option on. It applies
only to this chat and tab, and defaults off whenever the tab is shared again.

Choose **Disconnect chat** to revoke tool access without closing the tab. Close
the tab or leave the sidebar/chat to close its disposable browser session. The
grant binds the active desktop account, agent, conversation, connection and tab;
queued turns cannot inherit a replacement grant and child agents do not inherit
it. Server and registered-remote-computer turns cannot use it.

The pane stays on the opened origin. Pop-ups, cross-origin sign-in, downloads,
saved browser profiles and multiple live sites are not supported. The **+** button
opens a blank entry tab without reloading the current page; opening another URL
replaces the current website. Agent controls use
the sandboxed Electron page directly, without an external debugging port or a
second Playwright-controlled browser. Some sites require a physical click or
keyboard action; use the pane directly when an automated action has no effect.
It does not replace approved Vera email or ERP connectors. Dashboards and normal
chat tooling are unchanged.

Local fixtures: `node test/chat-browser-sidebar.browser.mjs` checks the divider
and sidebar behavior. After compiling Electron, run
`./node_modules/.bin/electron test/chat-browser.electron.mjs` with a temporary
`--user-data-dir` to exercise a synthetic site inside a real embedded view.
