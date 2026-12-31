# Browser sharing in desktop chat

In an existing **This computer** chat with a desktop agent, open the right pane.
Enter an HTTPS address or a local dev URL such as `http://localhost:5173` on
**New tab** and press Enter. The website opens beside
chat, not in a separate Chrome window. Drag the divider to resize it (or use the
arrow keys while the divider is focused). The tab strip can expand or close the
pane and show Activity and permissions. Click, type, scroll and sign in directly
in the page.
Resizing updates only the embedded view bounds; it doesn't navigate or reload.
**Reload** is explicit. URL and loading indicators use browser events, not
screenshot polling.

After the site loads, click **Inspect page** for Chromium DevTools (Elements,
Console, Network, and more) in a separate window. It inspects the embedded site,
not Cowork itself, and does not require sharing the tab with an agent. Hiding or
closing the page closes its DevTools. This does not launch Chrome or expose a
remote debugging port.

Local previews also accept `127.0.0.1` and `[::1]`. The server must already be
running. A preview stays on the exact scheme, host, and port you open, and loads
only same-origin resources and matching hot-reload WebSockets. Another port or
host requires a separate tab opening. The pane does not accept LAN URLs as local
previews, and normal website URL rules are unchanged. Local tabs start unshared
like any other tab; share only an app you intend the agent to inspect.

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

Closing the right pane hides the page. Open the pane again in the same chat to
pick up where you left off. Closing the tab hides it behind **Reopen tab**.
Both preserve the live website session, including sign-in and page state, as
well as the existing share for that exact chat. Hidden tabs are unavailable to
the agent; pending approvals and earlier turns cannot act after reopening.
Choose **Disconnect chat** to revoke access without signing out of the page, or
**End browser session** on the closed-tab card to discard the page and its share.
The session is in memory only. It does not restore after quitting Cowork or
changing accounts/workspaces. The share still binds the account, agent,
conversation, connection and tab; child agents, server turns and registered
remote-computer turns cannot use it.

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
