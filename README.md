<div align="center">

# Vera Cowork

[![Platform](https://img.shields.io/badge/platform-%20macOS%20%7C%20Linux-lightgrey.svg)](https://github.com/letta-ai/letta-cowork/releases)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-45.7.0-blue.svg)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-19.3.1-blue.svg)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8.4.4-blue.svg)](https://vitejs.dev/)

A desktop application for running Letta Code agents with a visual interface.

</div>

## What is Vera Cowork?

Vera Cowork is an Electron desktop GUI for [Letta Code](https://github.com/letta-ai/letta-code) agents, using [`@letta-ai/letta-agent-sdk`](https://www.npmjs.com/package/@letta-ai/letta-agent-sdk) for native execution. It originated as a fork of [Claude-Cowork](https://github.com/DevAgentForge/Claude-Cowork).

See [per-agent memory checkout, shared mounts and freshness](docs/agent-memory-runtime.md) for the current scoped desktop memory behavior and read-only Vera download transport.

### Remote-only build

Set `REMOTE_APP_ONLY=true` at build time to show only **Profile** and **Remote Access**, without mounting the full chat/email workspace or starting local email/channel/scheduler automation. GitHub Actions → **Build Electron App** → **Run workflow** exposes a `remote_app_only` checkbox; unchecked/push/PR builds remain full Cowork. See [build flag, CI artifacts and compatibility](docs/remote-app-only.md).

### Native Agent SDK runtime

The SDK owns chat and delegated-agent model execution, while Cowork preserves its tools, UI approvals, selected account, memory access and remote routing. The copied WS/SSE execution engine is removed; there is no legacy execution fallback.

See [desktop SDK architecture, cancellation, packaging and checks](docs/desktop-agent-sdk-runtime.md).
The [agent-first workspace](docs/agent-workspace-navigation.md) provides a compact agent rail, complete conversation navigation and direct Memory/Schedules/Remote Access/Emails actions.
See [conversation UX and truthful progress](docs/chat-experience.md) for message boundaries, compact activity details and composer behavior.
Discover native Vera, governed graph and configured connector tools with [authenticated catalog coverage and access diagnostics](docs/vera-native-tool-access.md). Authentication does not bypass resource permissions, sharing, confirmation or remote-machine readiness.
Configure MCP servers with the [desktop/web create/edit form contract](docs/mcp-settings.md), including static/OAuth fields and secret-preserving edits.
Manage messaging channels and automations with [the same Vera workflows in Cowork](docs/vera-workspace-parity.md), plus optional local execution for recurring and one-off schedules.
Read your own database-backed Vera audit events with [`SafetyAuditListOwn`](docs/own-safety-audit.md).
Upload explicitly approved workspace deliverables with [`FileManagerUpload`](docs/file-manager-tools.md); download links are returned only after byte/hash verification and are not claimed private or expiring.

**Key concepts:**
- **Agent** (`agentId`): Persistent entity with memory that survives across sessions
- **Conversation** (`conversationId`): A message thread within an agent
- **Session** (`sessionId`): A single execution/connection

Agents remember across conversations (via memory blocks), but each conversation has its own message history. This means you can run multiple concurrent conversations with the same agent - each conversation has its own message history while sharing the agent's persistent memory.

---

## Project Structure

```
letta-cowork/
├── src/
│   ├── electron/                 # Electron main process
│   │   ├── main/bootstrap.ts    # Early lock/splash, then desktop runtime
│   │   ├── preload.cts          # Preload script for IPC
│   │   ├── envManager.ts        # Environment configuration
│   │   ├── ipc-handlers.ts      # IPC communication handlers
│   │   ├── skillDownloader.ts  # Skill download management
│   │   │   ├── whatsappBridge.ts
│   │   │   ├── telegramBridge.ts
│   │   │   ├── discordBridge.ts
│   │   │   └── slackBridge.ts
│   │   ├── emails/              # Email integration
│   │   │   ├── express.ts       # Local OAuth server
│   │   │   ├── fetchEmails.ts   # Email API operations
│   │   │   ├── helper.ts        # Email utilities
│   │   │   ├── types.ts         # Email type definitions
│   │   │   └── zohoApi.ts       # Zoho Mail API
│   │   └── libs/                # Core libraries
│   │       ├── runner/          # Native SDK runner and lifecycle adapter
│   │       └── runtime-state.ts # Runtime state management
│   └── ui/                      # React frontend
│       ├── App.tsx             # Main App component
│       ├── main.tsx            # UI entry point
│       ├── components/         # React components
│       │   ├── Sidebar.tsx
│       │   ├── ChatMainPanel.tsx
│       │   ├── DecisionPanel.tsx
│       │   ├── PromptInput.tsx
│       │   ├── ChannelSetupDialog.tsx
│       │   ├── SkillDownloadDialog.tsx
│       │   └── channel-settings/  # Channel configuration UI
│       ├── hooks/              # Custom React hooks
│       ├── store/              # Zustand state management
│       └── render/             # Rendering utilities
├── skills/                     # Agent skills
│   ├── mails/                  # Zoho Mail operations
│   ├── neo4j-email/            # Neo4j email schema
│   ├── odoo/                   # Odoo ERP integration
│   └── pdf-reader/             # PDF processing
├── assets/                     # Static assets
├── patches/                    # Dependency patches
├── .env.example               # Environment template
├── package.json               # Project dependencies
├── vite.config.ts             # Vite configuration
├── tsconfig.json              # TypeScript config
└── electron-builder.json      # Electron builder config
```

---

## Available Services

### Messaging Platforms

| Service | Description | Port | Configuration |
|---------|-------------|------|---------------|
| **WhatsApp** | Vera-managed channel; no desktop socket | - | [Channels UI](src/ui/features/channels/) |
| **Telegram** | Vera-managed channel; no desktop polling | - | [Channels UI](src/ui/features/channels/) |
| **Discord** | Vera-managed channel; no desktop gateway | - | [Channels UI](src/ui/features/channels/) |
| **Slack** | Vera-managed channel; no desktop Socket Mode | - | [Channels UI](src/ui/features/channels/) |

Local messaging bridges and their auto-start/IPC controls are retired. Existing
local settings/session files remain untouched; channel execution belongs to Vera.

### Email Integration

Agents use [Vera MCP](docs/vera-native-tool-access.md) with an authorized Zoho
email channel for mailbox reads, attachments, and drafts. There is no local
HTTP mailbox API or agent email sending. The existing desktop email UI and its
local OAuth callback on port 4321 are separate.

### Agent Skills

| Skill | Description | Documentation |
|-------|-------------|---------------|
| **mails** | Zoho Mail local operations | [skills/mails/SKILL.md](skills/mails/SKILL.md) |
| **neo4j-email** | Neo4j email schema integration | [skills/neo4j-email/SKILL.md](skills/neo4j-email/SKILL.md) |
| **odoo** | Odoo ERP operations | [skills/odoo/SKILL.md](skills/odoo/SKILL.md) |
| **pdf-reader** | PDF document processing | [skills/pdf-reader/SKILL.md](skills/pdf-reader/SKILL.md) |

### Runtime Extensions

Cowork runtime extensions are trusted local JavaScript plugins that run in Electron's main process. They are disabled by default because extension code has local machine access.

Enable them with:

```env
COWORK_EXTENSIONS_ENABLED=true
# Optional; defaults to ~/.letta/extensions
COWORK_EXTENSIONS_DIR=
```

If `COWORK_EXTENSIONS_DIR` is empty, Cowork loads extensions from `~/.letta/extensions`, matching Letta Code's local extension convention. Supported extension files are `.js`, `.mjs`, and `.cjs` files directly inside the directory. Each file should export `activate(api)` or a default function.

Example:

```js
exports.activate = (cowork) => {
  cowork.tools.register({
    name: 'HelloCoworkExtension',
    description: 'Example Cowork extension tool.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
    run: async ({ args }) => `Hello ${args.name}`,
  });

  cowork.events.on('tool_start', (event) => {
    if (event.toolName === 'Bash' && event.args.command?.includes('rm -rf')) {
      return { deny: true, reason: 'Blocked by Cowork extension policy.' };
    }
  });
};
```

Current extension capabilities:

- register agent client tools
- listen to `tool_start`
- modify tool args from `tool_start`
- deny tool calls from `tool_start`

---

## Prerequisites

- [Bun](https://bun.sh/) or Node.js 22+
- Letta API key from [chat.letta.com/settings](https://chat.letta.com/settings)
- (Optional) [letta-code-sdk](https://github.com/letta-ai/letta-code-sdk) cloned locally at `../letta-code-sdk` (temporary - will be published to npm)

---

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/letta-ai/letta-cowork.git
cd letta-cowork
```

### 2. Install Dependencies

```bash
bun install
```

### 3. Environment Setup

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Sign in to Vera from Cowork to use every active organization connection plus your personal Letta connections. Cowork selects the account and agent per session and sends Letta SDK traffic through Vera's authenticated runtime proxy; the underlying Letta API keys remain server-side.

A local API key is supported only as an offline/self-hosted fallback:

```bash
LETTA_API_KEY=your-local-or-development-key
LETTA_BASE_URL=https://api.letta.com

# Optional local fallback agent
# LETTA_AGENT_ID=agent-xxx
```

If you save a direct Letta connection in **Settings → Vera Environment**, Cowork
reloads its API key and endpoint together on startup. That saved connection takes
precedence over Windows/macOS/Linux environment variables and the project `.env`.
Without a complete saved key and endpoint, the usual environment fallback applies.

**Local Development** (for advanced users running Letta server locally):

```bash
# Uncomment these lines to use a local Letta server instead:
# LETTA_BASE_URL=http://localhost:8283
# LETTA_API_KEY=dummy  # Local server ignores this
```

**Email Server Configuration:**

```bash
EMAIL_SERVER_BASE_URL=http://localhost:8000
```

**Note:** A signed-in Vera account is the normal runtime path. For local development without Vera, see `.env.example` for direct Letta configuration.

---

## Running the Application

### Development Mode

Start the development server with hot reload:

```bash
bun run dev
```

This command runs both the React frontend (Vite) and Electron main process concurrently:
- Frontend: http://localhost:5173 (default Vite port)
- Electron: Main process with IPC handlers

### Building for Production

```bash
# Type checking and build
bun run build
```

### Building Distributables

```bash
# macOS ARM64 (Apple Silicon)
bun run dist:mac-arm64

# macOS x64 (Intel)
bun run dist:mac-x64

# Windows
bun run dist:win

# Linux
bun run dist:linux
```

Windows builds now produce an NSIS installer, not a self-extracting portable app.
Use the installed shortcut after setup. Startup readiness, slow/error feedback,
data preservation and Windows acceptance checks: [Windows startup](docs/windows-startup.md).

### GitHub automatic builds

`.github/workflows/build.yml` runs on pushes and pull requests to `main`, or manually from **Actions → Build Electron App → Run workflow**. Node24 and Bun1.3.9 use the frozen lockfile. Windows/Linux build first; Apple Silicon macOS follows only after both succeed on trusted push/manual runs. Pull requests validate Windows/Linux; macOS artifact generation is skipped rather than overriding electron-builder's PR signing safeguards.

All actions are pinned to reviewed Node24-runtime commits (Checkout/Setup Node/Upload Artifact v7, Setup Bun v2). Bun executable caching and Setup Node's automatic package-manager cache are disabled, avoiding optional GitHub cache-service restore/save failures. This does not suppress installation, packaging, verification or artifact-upload errors. A warning about an action's internal Node runtime is separate from the application's configured Node version. Workflow changes still need a fresh GitHub-hosted run; local policy tests do not certify runner availability or packaging success.

Download the successful run's **Artifacts**: `windows-build` (`.exe`), `linux-build` (`.deb`/`.tar.xz`), and `macos-arm64-build` (`.dmg`). Artifacts are retained for14days. Missing installers fail the upload step rather than reporting an empty artifact as success.

All `dist:*` commands explicitly use `--publish never`. Builds do not create GitHub Releases and need no `GH_TOKEN`. This avoids electron-builder26's implicit CI publishing/token failure. Mac CI builds use an explicit ad-hoc signature (`identity: "-"`) to seal the bundle correctly. CI verifies the bundle with `codesign --verify --deep --strict` and verifies the DMG checksum before uploading. This prevents distributing a broken Electron linker signature, but is **not** Apple Developer ID signing or notarization: Gatekeeper can still block these internal builds. Apple-trusted signing/notarization is a separate setup. Do not disable Gatekeeper or remove quarantine as a packaging fix.

### Other Commands

```bash
# Linting
bun run lint

# Preview production build
bun run preview

# Rebuild native modules (if needed)
bun run rebuild
```

---

## Architecture

Vera Cowork uses [`@letta-ai/letta-code-sdk`](https://www.npmjs.com/package/@letta-ai/letta-code-sdk) to run agents.

### How It Works

1. The app spawns the Letta Code CLI as a subprocess via the SDK
2. Communication happens via stdin/stdout JSON streaming
3. Each task creates a new conversation on the LRU agent (via `createSession()`)
4. Agent memory persists across conversations via memory blocks

### Key Components

- **Electron Main Process**: Handles IPC, window management, native integrations
- **React Frontend**: UI components built with React 19, Zustand for state management
- **Bridge System**: Modular messaging platform integrations (WhatsApp, Telegram, Discord, Slack)
- **Email System**: Local Express server for OAuth and Zoho Mail API operations
- **Skill System**: Downloadable agent skills for specialized tasks

---

## Configuration

### Channel Setup

Each messaging platform can be configured through the UI:
- Open the app and navigate to the channel settings
- Configure bot tokens, auto-start options, and response behaviors
- Settings are persisted locally

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `LETTA_API_KEY` | Optional direct Letta key for offline/local fallback | Not required when signed in to Vera |
| `LETTA_BASE_URL` | Direct fallback Letta endpoint | `https://api.letta.com` |
| `LETTA_AGENT_ID` | Optional direct fallback agent | Selected in Cowork |
| `EMAIL_SERVER_BASE_URL` | Email server URL | `http://localhost:8000` |
| `DEBUG_IPC` | Enable IPC debugging | `false` |
| `LETTA_NO_SYNC` | Disable sync | `false` |

---

## Development

```bash
# Start development server (hot reload)
bun run dev

# Type checking and build
bun run build

# Run linting
bun run lint
```

---

## License

MIT License - See [LICENSE](LICENSE) for details.

---

## Related Links

- [Letta Code SDK](https://github.com/letta-ai/letta-code-sdk)
- [Letta Code](https://github.com/letta-ai/letta-code)
- [Claude-Cowork](https://github.com/DevAgentForge/Claude-Cowork)
- [Zoho Mail API](https://www.zoho.com/mail/help/)
