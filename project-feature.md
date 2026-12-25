# Vera Cowork Project Guide

## Purpose

This document is a **full-project technical guide** for `letta-cowork` / **Vera Cowork**.

It is written for agents and developers who need to quickly understand:

- what the app does
- how the main subsystems fit together
- where key code lives
- how the major runtime flows work
- which improvements are safe to make first

For current channel and email setup, see [Messaging channels and automations](docs/vera-workspace-parity.md).

---

## What This Project Is

Vera Cowork is an **Electron desktop app** with a **React renderer** that provides a visual interface for working with **Letta Code agents**.

It combines several capabilities in one app:

1. **Interactive chat sessions with Letta agents**
2. **Persistent conversation/session management**
3. **Vera-managed Zoho Mail channels**
4. **Vera-managed messaging channels**
   - WhatsApp
   - Telegram
   - Discord
   - Slack
5. **Skill download and local agent tooling support**
6. **Configuration management for Letta environment + Vera-managed channels**

At a high level, this project is an **agent operations cockpit** for desktop users.

---

## High-Level Architecture

```text
┌─────────────────────────────────────────────────────────────┐
│                        React Renderer                       │
│                                                             │
│  App.tsx                                                    │
│  Sidebar / Chat UI / Settings / Channel UI       │
│  Hooks: useIPC, useSessionController, useAutoSyncUnread     │
│  Store: Zustand (useAppStore)                               │
└───────────────────────┬─────────────────────────────────────┘
                        │ window.electron (preload bridge)
                        ▼
┌─────────────────────────────────────────────────────────────┐
│                    Electron Main Process                    │
│                                                             │
│  main.ts                                                    │
│  ipc-handlers.ts                                            │
│  envManager.ts / settings.ts                               │
│  runner.ts / runtime-state.ts                              │
│  Vera channel APIs / skill downloader         │
└───────────────┬─────────────────────┬───────────────────────┘
                │                     │
                │                     │
                ▼                     ▼
┌──────────────────────┐   ┌──────────────────────────────────┐
│   Letta Code / SDK   │   │ External Integrations            │
│                      │   │                                  │
│ createSession        │   │ Zoho Mail API                    │
│ resumeSession        │   │ WhatsApp / Telegram / Discord    │
│ stream()             │   │ Vera-managed channel APIs        │
│ agent conversations  │   │ local file uploads / local OAuth │
└──────────────────────┘   └──────────────────────────────────┘
```

---

## System Mental Model

If you need one sentence to orient yourself, use this:

> Vera Cowork is a desktop shell around Letta Code agents that lets users chat with agents, route external messages into agents through Vera Server, and manage agent-adjacent integrations from one Electron/React application.

---

## Main Subsystems

## 1. React renderer

Primary purpose:

- render the desktop UI
- collect user input
- show session history and live agent output
- manage email and channel configuration screens
- trigger IPC calls to the Electron process

Key files:

- `src/ui/App.tsx`
  - application wiring
  - top-level state
- `src/ui/store/useAppStore.ts`
  - global session store via Zustand
  - server-event handling
  - active session, history hydration, UI state
- `src/ui/hooks/useIPC.ts`
  - connects renderer to `window.electron` event stream
- `src/ui/hooks/useSessionController.ts`
  - session start/continue logic
- `src/ui/components/chat/*`
  - chat timeline and streaming message rendering
- `src/ui/components/sidebar/*`
  - session list, integrations, pipeline settings

---

## 2. Electron main process

Primary purpose:

- own privileged desktop/runtime operations
- expose IPC APIs to renderer
- manage Letta sessions and external integrations
- persist app settings and session metadata

Key files:

- `src/electron/main.ts`
  - app boot
  - window creation
  - IPC registration
  - integration initialization
- `src/electron/preload.cts`
  - safe renderer API surface via `window.electron`
- `src/electron/ipc-handlers.ts`
  - routes `session.start`, `session.continue`, `session.stop`, etc.
- `src/electron/libs/runner.ts`
  - creates and streams Letta sessions
- `src/electron/libs/runtime-state.ts`
  - in-memory runtime session state
- `src/electron/settings.ts`
  - electron-store persistence for settings and stored sessions
- `src/electron/envManager.ts`
  - Letta environment configuration

---

## 3. Letta session runtime

Primary purpose:

- create or resume Letta sessions
- stream assistant/tool/reasoning events back to the UI
- translate Letta lifecycle into app session state

Key files:

- `src/electron/libs/runner.ts`
- `src/electron/ipc-handlers.ts`
- `src/ui/store/useAppStore.ts`

Key behavior:

- `session.start` starts a new Letta conversation
- streamed messages are forwarded to the renderer as `stream.message`
- session lifecycle is reflected as `session.status`
- UI store updates the session timeline and ephemeral status accordingly

---

## 4. Email integration

Connect the primary Zoho mailbox on its channel card in **Settings → Messaging channels**. Vera Server verifies the owned channel and mailbox, handles the OAuth callback and stores credentials. Use the Zoho extension for email conversation work and Vera tools for authorized mailbox operations. There is no Desktop Inbox, local mail OAuth callback, or local Express listener.

---

## 5. Vera-managed channels

Primary purpose:

- configure authorized channels through Vera's API
- let the Vera server own inbound delivery, agent execution and channel responses
- avoid desktop-owned messaging connections, polling and reconnect timers

Supported channels:

- WhatsApp
- Telegram
- Discord
- Slack

Local Slack, WhatsApp, Telegram and Discord bridges, auto-start and legacy IPC/
preload controls have been removed. Existing local settings/session files are
left untouched, but no longer loaded or used by a desktop channel runtime.

Key files:

- `src/ui/features/channels/`
- `src/electron/ipc/handlers/api-handlers.ts`
- `src/electron/api/`

---

## 6. Skills and external workflows

Primary purpose:

- provide reusable agent skill packs
- support Odoo, PDF, mail, and Neo4j-related workflows

Key directory:

- `skills/`

Current skill sets include:

- `skills/mails`
- `skills/neo4j-email`
- `skills/odoo`
- `skills/pdf-reader`

---

## Project Structure

```text
letta-cowork/
├── src/
│   ├── electron/
│   │   ├── main.ts
│   │   ├── preload.cts
│   │   ├── ipc-handlers.ts
│   │   ├── envManager.ts
│   │   ├── settings.ts
│   │   ├── lettaAgents.ts
│   │   ├── skillDownloader.ts
│   │   └── libs/
│   └── ui/
│       ├── App.tsx
│       ├── components/
│       ├── hooks/
│       ├── store/
│       ├── utils/
│       └── render/
├── skills/
├── assets/
├── README.md
├── project-feature.md
└── package.json
```

---

## Runtime Flows

## Flow 1: starting a normal Letta session

```text
User enters prompt in UI
        │
        ▼
React component / hook builds client event
        │
        ▼
window.electron.sendClientEvent({ type: "session.start" })
        │
        ▼
Electron ipc-handlers.ts receives event
        │
        ▼
runLetta(...) in runner.ts
        │
        ▼
Letta session streams messages/events
        │
        ▼
Electron emits server-event payloads
        │
        ▼
useIPC / useAppStore handle stream.message + session.status
        │
        ▼
Chat timeline updates in renderer
```

### Important notes

- session lifecycle begins in Electron, not directly in React
- the renderer is mostly a state consumer and event initiator
- Zustand is the main client-side source of truth for session view state

---

## Flow 2: continue an existing conversation

```text
User selects existing session
        │
        ▼
Renderer sends session.continue
        │
        ▼
Electron resumes runtime session or Letta conversation
        │
        ▼
runner.ts streams new events
        │
        ▼
useAppStore merges new history/messages into timeline
```

---

## Flow 3: external channel message → Letta response

```text
Channel bridge receives inbound message
        │
        ▼
Attachment normalization / upload (if needed)
        │
        ▼
lettaResponder.ts builds prompt with channel metadata
        │
        ▼
Letta session create/resume
        │
        ▼
Assistant stream is merged into final response text
        │
        ▼
Channel bridge sends response back to platform
```

### Important design note

`lettaResponder.ts` is effectively the adapter between messaging channels and Letta session execution.

---

## Configuration and Persistence

## 1. Renderer localStorage

Used for lightweight renderer preferences. Mailbox configuration and email automation belong to Vera Server.

---

## 2. Electron store

Managed in:

- `src/electron/settings.ts`

Stores:

- cowork UI settings
- persisted session metadata

Examples:

- which integration sections are visible
- stored session list with title, timestamps, and agent metadata

---

## 3. User environment files

Managed in:

- `src/electron/envManager.ts`

Used for:

- Letta API key / base URL / default agent config
- user-level app environment persistence

Notes:

- environment is loaded during Electron startup
- app config is written into user-level environment storage
- agents modifying this subsystem should be careful not to expose secrets in logs or docs

---

## Main Files by Responsibility

## App shell and orchestration

- `src/ui/App.tsx`
- `src/ui/components/Sidebar.tsx`
- `src/ui/components/layout/WorkspaceLayout.tsx`

## Session state and event handling

- `src/ui/store/useAppStore.ts`
- `src/ui/hooks/useIPC.ts`
- `src/ui/hooks/useSessionController.ts`
- `src/electron/ipc-handlers.ts`
- `src/electron/libs/runner.ts`

## Vera-managed channel subsystem

- `src/ui/features/channels/`
- `src/electron/ipc/handlers/api-handlers.ts`
- `src/electron/api/`

## Skills and downloads

- `src/electron/skillDownloader.ts`
- `skills/**/SKILL.md`

## Settings and configuration

- `src/electron/settings.ts`
- `src/electron/envManager.ts`
- `src/ui/hooks/useCoworkSettings.ts`
- `src/ui/components/CoworkSettingsDialog.tsx`

---

## Session Status Lifecycle

The app uses session status values like:

- `running`
- `completed`
- `error`
- `idle`

Conceptual flow:

```text
session.start
   │
   ▼
running
   │
   ├──► completed   (successful run)
   │
   ├──► error       (runner/session failure)
   │
   └──► idle        (abort / stop / no active execution)
```

Renderer store responsibilities:

- update titles and metadata
- track live streamed content
- maintain assistant draft / reasoning / tool execution state
- show chat history and errors to the user

---

## Where Agents Should Start Reading

If an agent is dropped into this project and needs to move fast, read in this order:

1. `README.md`
2. `project-feature.md`
3. `src/ui/App.tsx`
4. `src/ui/store/useAppStore.ts`
5. `src/electron/main.ts`
6. `src/electron/ipc-handlers.ts`
7. subsystem-specific files for the task
   - channels: `src/ui/features/channels/`, `src/electron/ipc/handlers/api-handlers.ts`
   - sessions: `src/electron/libs/runner.ts`

---

## Safe Change Zones

## Safe-ish UI-only changes

Usually limited to:

- `src/ui/components/**`
- presentation updates
- labels, layout, visual state

## Medium-risk orchestration changes

Usually involve:

- `src/ui/App.tsx`
- `src/ui/store/useAppStore.ts`
- `src/ui/hooks/useSessionController.ts`

These affect user workflows and runtime coordination.

## Higher-risk infrastructure changes

Usually involve:

- `src/electron/ipc-handlers.ts`
- `src/electron/libs/runner.ts`
- `src/electron/main.ts`
- `src/electron/envManager.ts`
- `src/electron/api/`

These can affect cross-process behavior, credentials, external integrations, or session lifecycle.

---

## Known Limitations / Technical Debt

## Cross-project limitations

1. Session and integration behavior is split across renderer + Electron, which increases coordination complexity.
2. Some settings are localStorage-based while others use electron-store, so persistence is split.

## Operational caution areas

1. environment configuration handling
2. session title / session metadata consistency
3. attachment upload flows
4. bridge-specific platform auth/config

---

## Recommended Next Improvements

## Sessions

1. normalize session title handling across start/running/completed states
2. improve explicit status mapping for user-visible workflows
3. expose better session completion hooks to automation flows

## Channels

1. unify channel bridge status events and UI visibility
2. add per-channel troubleshooting surfaces
3. improve agent routing / per-channel agent selection

## Docs / onboarding

1. keep `AGENT-README.md` in sync with architecture changes

---

## Quick Reference Cheatsheet

### If the task is about chat/session bugs
Read:

- `src/ui/store/useAppStore.ts`
- `src/electron/ipc-handlers.ts`
- `src/electron/libs/runner.ts`

### If the task is about Zoho Mail login
Read [Messaging channels and automations](docs/vera-workspace-parity.md) and `src/electron/ipc/handlers/vera-workspace-handlers.ts`.

### If the task is about channel bots
Read:

- `src/ui/features/channels/`
- `src/electron/ipc/handlers/api-handlers.ts`
- `src/electron/api/`

### If the task is about environment/config
Read:

- `src/electron/envManager.ts`
- `src/electron/settings.ts`
- `src/ui/components/ChangeEnv.tsx`
- `src/ui/components/CoworkSettingsDialog.tsx`

---

## Last Updated

This document was expanded into a full-project guide and now includes:

- architecture overview
- subsystem map
- text diagrams / flowcharts
- runtime flow descriptions
- change-risk guidance for future agents
