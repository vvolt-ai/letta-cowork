# Dashboard storage and configuration

## Direct generation from Cowork or an existing scheduled agent

The backend exposes direct CRUD and read/add/update Markdown tools through normal
Vera discovery. Generate using the caller's existing authorized source tools, then
publish a complete document with the starting configurationVersion and
expectedContentRevision. No separate dashboard worker or agent runner is used.
Conflicts require review/regeneration, not silently swapping in new versions.
Delete means archive of a nondefault board; stored data/history remain intact.
Open the board or Reload saved content to display the new revision. A save receipt
is not source verification or proof that a live UI has displayed it.

Markdown is database content, not an arbitrary filesystem file. Writes are full
replacement, bounded to 128 KiB UTF-8. Read pages are pinned to a content revision.
The backend guide below lists exact tools and REST contracts. Backend rollout and
native catalog refresh are required before claiming live tool availability.

Dashboards display saved Markdown and retain owner-scoped configuration. The
dashboard-specific background processor stays removed. Normal schedules and
ordinary chats perform any generation; dashboard storage never runs an agent.

Keep board list/create/settings/order/archive, configured agent/connection, saved
conversation references, instructions and safe Markdown/table rendering.
Reload saved content is an authenticated GET only, never a model invocation.

Ask agent, Refresh now and automatic-refresh/interval controls are removed. There
is no periodic 15-second poll or active execution/partial job status banner.
Settings explicitly state that configuration is stored only. Old warnings in
saved Markdown remain historical content; saved times are not fresh source reads.

The backend retains tables, rows, content, ownership/CAS and history. Capabilities
and board metadata report backgroundProcessing=false and interactiveChat=false.
Legacy refresh and new interaction-session requests return HTTP 410. Refresh and
enable/pause MCP tools are retired. Legacy enabled/interval/status fields are
inert compatibility metadata; saving never queues work or regenerates content.

Backend guide: services/vera-cowork-server/docs/personal-dashboards.md in
ai-platform. No replacement runner is included. Deployment, older-worker shutdown
and live UI acceptance remain separate authorized steps.
