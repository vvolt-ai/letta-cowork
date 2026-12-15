# Dashboard storage and configuration

Dashboards display saved Markdown and retain owner-scoped configuration. The
dashboard-specific background processor is removed. Agent/job execution will be
planned separately; normal schedules and ordinary chats are unchanged.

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
