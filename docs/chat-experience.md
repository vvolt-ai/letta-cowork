# Conversation progress and message presentation

The chat keeps the existing workspace theme/navigation, with one primary turn-progress card and compact, opt-in activity details. Activity details and Message content use borderless, content-width disclosure buttons with hover/focus affordances, rather than full-width boxed cards. `TurnProgress` uses accepted-input timestamps and existing SDK states; it does not invent percentages, completion estimates, startup milestones or connection health.

## Message boundaries

- API assistant message IDs identify individual messages. OTIDs identify lineage/turns and must not concatenate distinct API messages.
- Same-message tokens still accumulate in the per-session external draft store, with 50ms publication and no per-token global session/persistence updates. Known SDK counter-ID fallbacks retain their original lineage behavior.
- A tool call retains the preceding assistant update at its original timestamp. A new assistant message retains the previous one instead of discarding it.
- SDK0.8.90 terminal `result` text may be every observed assistant message joined without separators. `finalAssistantText` splits only an exact observed aggregate belonging to that client input. A different authoritative result, result-only answer or another turn's content is not stripped or guessed.
- History keeps valid transport `origin` values when supplied. Normal chat hides automated records and non-live activity rows; **Show technical history** restores them without deleting/changing records. Known whole-record legacy runtime wrappers are a reversible presentation filter, never an inferred sender/trust decision. Explicit user/channel origins, mixed XML/prose, ordinary JSON, attachments of ambiguous origin and long real requests remain conversational messages. Expansion preserves the original string, including duplicate JSON keys and number spelling.
- Genuine user messages have a right-aligned **You** label and neutral background (`#EAE6E1`, current visual trial). Only the user-bubble tint is customized via `--color-chat-user-bg` (with a neutral dark-theme variant); the New messages button retains its original orange, and error/Stop colors are unchanged. Assistant responses stay open on the left. Long user text has its own **Read full message** control instead of being mislabeled Message content. Technical-history visibility is local to each conversation, not a global history mutation.

Known generated leading runtime reminders (including Vera execution budgets/tool context) are removed from normal display even when upstream stores them as user/channel messages. Reminder-only rows hide; any following real question and attachments remain visible. Only complete, balanced leading blocks with recognized generated headers are projected out, never quoted examples, arbitrary inline XML or malformed wrappers. **Show technical history** restores the original text. This shared presentation applies to the main chat and embedded email conversation viewer; it never changes stored history, prompts or authorization.

## Progress and interaction

- Preparing, running tools, responding, approval, verification and stopping are distinct. A successful tool return alone does not claim that answer text is streaming.
- The accepted-input timer is not reconstructed from old history. Historical completed sessions do not acquire a new completion receipt/duration merely by being opened.
- Recent completed actions and tool-supplied descriptions survive display-input formatting. Descriptions are explicit metadata; commands, URLs and arbitrary outputs are not summarized into default progress labels.
- Failed attempts remain visible in counts/details. Completion verification is nonterminal; approval and stop states retain their existing authority. An unverified stop is never shown as completed.
- Activity details start collapsed. Incoming events/completion do not reopen, close or force-scroll a reader's disclosure. The existing conversation follow/latest behavior remains authoritative.
- Earlier-history loading stays at the history boundary, not sticky over newer messages. The duplicated generic Current state banner is removed outside actionable approval states; error feedback is rendered once in the workspace.
- Assistant prose uses the app's sans-serif font; code remains monospace. The composer has bounded growth that remeasures on column/viewport width changes, compact removable attachment chips, an explicit Queue message action and an interruption explanation/confirmation before the existing stop-and-continue callback. Backend stop/queue/approval behavior is unchanged. Progress/cursor motion respects reduced-motion preferences.

The new card does not implement finer native-initialization telemetry. Existing console timing traces are not proof those phases have reached the renderer. That bridge remains a separate follow-up if needed.

## Validation

```sh
bun test --preload ./test/fixtures/renderer-storage.ts \
  test/assistant-live-draft.test.ts test/completion-verification.test.ts \
  test/verified-stop-ui.test.ts test/session-error-feedback.test.ts \
  test/chat-message-boundaries.test.ts test/chat-progress.test.tsx
node test/chat-ux.browser.mjs
```

The storage preload is explicit and in-memory, not a production workaround for missing browser APIs. The browser fixture mounts the real workspace, reducer and draft hook, with synthetic events/fake IPC and every external/API request blocked. It exercises message separation, progress/approval/stop states, disclosure behavior, original content, interruption confirmation and desktop/mobile geometry. No live agent, connector, upload, approval, cancellation or provider call is performed.

Type-check the frontend and Electron and build frontend assets to a fresh temporary `--outDir` when preserving existing generated output. Source changes, synthetic validation, human visual acceptance, commit/push and deployment are separate states.
