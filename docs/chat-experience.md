# Conversation progress and message presentation

## On-device dictation

In **Composer settings**, choose English, Hindi, Gujarati, Spanish, French, or German, then press
**Speak to write**. Stop to transcribe
(recordings are limited to one minute), then edit or send the resulting draft
yourself. Cancel, switching conversations, or hiding the window discards the
in-progress recording. Cowork does not attach or upload the audio.

Transformers.js runs Whisper Tiny in a dedicated renderer worker using WebGPU
when available or CPU/WASM otherwise. The approximately 41 MB model downloads
from a pinned Hugging Face revision on first use and is cached in the desktop
profile. The ONNX runtime is bundled with the UI; neither the Vera service nor a
platform-specific Whisper executable is needed. If cache data is cleared, the
model must be downloaded again.

The chat uses one card for live turn status and activity. While there’s no reply, it acknowledges receipt and switches to “Taking a little longer” after a quiet interval. Between actions, it shows the latest tool result and its label rather than guessing what is happening next. It shows freshness only after an observed update. The card’s chevron reveals the actual agent notes and actions, without a second disclosure in the timeline. Historical activity stays under technical history. `TurnProgress` uses accepted-input timestamps and existing SDK states; it does not invent percentages, completion estimates, startup milestones or connection health.

## Immediate send acknowledgment

The composer footer keeps the model, execution computer, and reasoning effort
visible. Open **Composer settings** for tool approval mode, reasoning visibility,
dictation language, and multiline mode. Shift+Enter always inserts a line break.

The composer shows **Sending your message…** synchronously before native IPC
admission. An optional `clientRequestId` follows start/continue/stop-and-continue
through native preparation, queue admission and the actual user-prompt receipt.
These are local transport/admission states, not claims that a model is thinking
or executing a tool. Existing SDK turn progress remains authoritative afterward.

Only exact admission consumes a matching composer revision and the submitted
attachment IDs. A later receipt cannot clear newer typing, newly selected files,
another conversation or an embedded composer's main-chat draft. Native admission
prevents a second unacknowledged dispatch; explicitly queued intent remains
supported. Account reset drops local trackers without replay. A slow receipt
shows uncertainty after 30 seconds, never automatic failure or a blind resend.
Explicit rejection retains input and permits a deliberate retry. Accepted work
that is subsequently cancelled is distinguished from a pre-admission failure.

## Queued messages

While a response is running, **Queue message** or Enter adds a message to that
conversation's FIFO. The composer shows accepted messages above the input, in
send order. Edit a waiting message in place (or press ↑ with an empty composer to
edit the last one), or remove it without interrupting the agent. Text edits keep
the original attachments, model and approval settings. Saving or removing a
message only works while it is still waiting; a turn already dispatched cannot
be changed from the queue. Empty Enter doesn't stop a running turn; use Stop.

The queue is owned by the desktop runtime, not the composer, and is not replayed
after a restart. Stop and conversation deletion still invalidate waiting turns.
Queue previews do not persist in renderer preferences or change chat history.
The queue can be tested with `test/chat-message-queue.test.ts` and the
`test/prompt-controls.browser.mjs` composer fixture.

## Multiline input

By default, Enter sends or queues and Shift+Enter inserts a line break. Turn on
**Multiline** to use Enter for line breaks and Cmd/Ctrl+Enter to send or queue.
The buttons work in either mode, and toggling the mode does not change the draft.

## Open an existing Zoho conversation

In the Zoho Mail extension, use **Open in Cowork** to continue the same saved chat in
the full desktop app. The browser's **CHAT** link still works independently. One
desktop launch can be buffered until the window is ready and the user has signed
in. The link uses the specified connection or the signed-in workspace default,
without prompting or trying other accounts.

`veracowork://open-conversation?agentId=…&conversationId=…` takes only the exact
agent/conversation IDs and an optional concrete `connectionId`. The link doesn't
carry credentials, grant access, or contain email text or mailbox IDs. Cowork
uses its existing authenticated Letta runtime reads and verifies the conversation
and agent before switching to the normal chat workspace. Opening the chat only
loads history. The regular composer resumes the same conversation through
Cowork’s standard send path. Chat prompts are not email sends. No Vera server
change is required.

For release validation, test the installed full app from an actual Zoho widget
on macOS and Windows, both cold and already running. Check sign-in, a missing or
wrong connection, and repeated clicks. Local fixtures do not verify browser or
OS protocol registration.

No permissions, approval mode, runtime ownership, model selection or backend API
changes are implied. Update/restart the paired desktop runtime to load the additive
Electron receipt handling; renderer hot reload alone is not a native upgrade.

Cold app-start hydration is not a terminal event. A history response can arrive
after accepted input but before the first reasoning/tool/text update. Merge its
messages and pagination without resetting a locally active turn to Ready or
Completed, and do not demote it using late session-list metadata. Preserve the
accepted-input elapsed baseline and current activity. Conversely, historical
backend `running` metadata alone must not create a spinner. Real terminal/error
and verified Stop events still settle the turn. This protects feedback during
initialization; it does not claim to eliminate the SDK's cold-start latency.

Repeatable checks: `test/send-progress.test.ts`,
`test/send-progress-native.test.mjs` (after Electron compilation), and
`node test/send-progress.browser.mjs` using the isolated real-composer fixture.

## Image attachments

Choosing, dropping, or pasting a PNG, JPEG, GIF, or WebP prepares it locally.
Cowork sends its bytes as a native Letta image block when you send the message;
it does not upload chat images to File Manager or substitute a URL. Images can
be sent without a caption. Limits are five images, 5 MB each and 10 MB total
per message. Non-image files still use the existing File Manager link flow.

Draft images use a composer-owned blob thumbnail. Sent images use inline
bytes or a usable reference returned by history, not the revoked draft blob. Click
an image to open its full preview in the chat; Escape closes it. Image clicks do
not navigate to download links. If history has only a file ID, no usable image
data, or an expired link, the UI shows **Preview unavailable** rather than a
zero-byte download. Non-image attachment links keep their normal behavior.

## Message boundaries

- Finished assistant responses show a **Copy link address** button next to each rendered web link. It copies the destination, including the query and fragment, without opening the link. Clicking an HTTP(S) link opens it in the system's default browser, not in a new Cowork window. Links are not parsed during streaming or when the large-response plain-text fallback applies.
- Typed raster images present in assistant or tool history open in an inline
  preview, without revealing technical history. This does not recover images
  an SDK or tool adapter reduced to text. URLs inside tool text do not fetch.
- **Activity → Model usage → Load usage** reads recorded input and output tokens
  by model for up to ten recent conversation runs (up to 50 steps per run).
  Missing fields and incomplete reads are disclosed; this is not billing or
  account-wide usage and never asks the model to estimate token counts.
- API assistant message IDs identify individual messages. OTIDs identify lineage/turns and must not concatenate distinct API messages.
- Same-message tokens still accumulate in the per-session external draft store, with 50ms publication and no per-token global session/persistence updates. Known SDK counter-ID fallbacks retain their original lineage behavior.
- A tool call retains the preceding assistant update at its original timestamp. A new assistant message retains the previous one instead of discarding it.
- SDK0.8.90 terminal `result` text may be every observed assistant message joined without separators. `finalAssistantText` splits only an exact observed aggregate belonging to that client input. A different authoritative result, result-only answer or another turn's content is not stripped or guessed.
- History keeps valid transport `origin` values when supplied. Normal chat hides automated records and non-live activity rows; **Show technical history** restores them without deleting/changing records. Known whole-record legacy runtime wrappers are a reversible presentation filter, never an inferred sender/trust decision. Explicit user/channel origins, mixed XML/prose, ordinary JSON, attachments of ambiguous origin and long real requests remain conversational messages. Expansion preserves the original string, including duplicate JSON keys and number spelling.
- Genuine user messages have a right-aligned **You** label and neutral background (`#EAE6E1`, current visual trial). Only the user-bubble tint is customized via `--color-chat-user-bg` (with a neutral dark-theme variant); the New messages button retains its original orange, and error/Stop colors are unchanged. Assistant responses stay open on the left. Long user text has its own **Read full message** control instead of being mislabeled Message content. Technical-history visibility is local to each conversation, not a global history mutation.

Known generated leading runtime reminders (including Vera execution budgets/tool context) are removed from normal display even when upstream stores them as user/channel messages. Reminder-only rows hide; any following real question and attachments remain visible. Only complete, balanced leading blocks with recognized generated headers are projected out, never quoted examples, arbitrary inline XML or malformed wrappers. **Show technical history** restores the original text. This shared presentation applies to the main chat and embedded email conversation viewer; it never changes stored history, prompts or authorization.

## Progress and interaction

- Accepted request, running tools, waiting for another event, responding, approval, verification and stopping are distinct. A successful tool return alone does not claim that answer text is streaming or a background job has completed.
- The accepted-input timer is not reconstructed from old history. Historical completed sessions do not acquire a new completion receipt/duration merely by being opened.
- Recent completed actions and tool-supplied descriptions survive display-input formatting. Descriptions are explicit metadata; commands, URLs and arbitrary outputs are not summarized into default progress labels.
- Failed attempts remain visible in counts/details. Completion verification is nonterminal; approval and stop states retain their existing authority. An unverified stop is never shown as completed.
- Activity details start collapsed. Incoming events/completion do not reopen, close or force-scroll a reader's disclosure. The existing conversation follow/latest behavior remains authoritative.
- Earlier-history loading stays at the history boundary, not sticky over newer messages. The duplicated generic Current state banner is removed outside actionable approval states; error feedback is rendered once in the workspace.
- Assistant prose uses the app's sans-serif font; code remains monospace. The composer has bounded growth that remeasures on column/viewport width changes, compact removable attachment chips, an explicit Queue message action and an interruption explanation/confirmation before the existing stop-and-continue callback. Stop and approval behavior is unchanged. Progress/cursor motion respects reduced-motion preferences.

The new card does not implement finer native-initialization telemetry. Existing console timing traces are not proof those phases have reached the renderer. That bridge remains a separate follow-up if needed.

### Composer model and effort

The effort menu uses the tiers Letta advertises for the exact selected model.
If the catalog omits an effort list for `gpt-6.2-sol`, Cowork offers Low, Medium,
High, Extra High, and Max. An explicitly advertised list takes precedence in
both the menu and runtime validation. **Keep current effort** does
not make an effort override. The **Reasoning** toggle still only controls
activity display. Cowork sends the selection through Letta's native app-server
protocol and verifies the settings on the named conversation before sending the
message. It never updates the agent default or substitutes a tier.

The supported model catalog does not expose the web app's Recent list. Cowork
does not compute, persist, or substitute its own model history.

### Live activity rather than generic preparation — 2026-12-16

The primary card uses real tool descriptions and invocation start/return times.
Concurrent calls remain individually visible (up to three, with the remainder in
Activity details). A returned invocation is labeled **Result received**, not a
claim that a submitted background process or the user's overall task is done.
Late argument fragments do not resurrect a returned invocation as running.

Before any native activity, the card says **Starting your request**. Between
actions it says **Waiting for the next agent update**, preserving recent results.
After twenty seconds without another observed event it reports **No new activity
reported**, or retains the still-unconfirmed running action. It never invents
percentages, failure, connection health, model thoughts or a completed answer.
Approval, explicit Stop and native completion verification keep their authority.

Freshness uses current-turn content, init, tool and approval receipts. Queue/loop
messages and history hydration cannot refresh it. Assistant text uses the existing
conversation-scoped throttled draft store; its timestamp does not introduce
per-token global-store/persistence updates. Accepted input clears the previous
turn's freshness, and switching chats reads only that conversation's draft clock.

Optional agent-summary rows remain separate from execution evidence. Adjacent
streamed Markdown headings are split for display without modifying source history
or prompts. The disclosure counts **actions**, **running calls** and **agent notes**
separately; notes do not pulse as if an operation is still executing. Tool headers use explicit descriptions/friendly tool labels, with raw
inputs and outputs kept behind their existing disclosure. The reader still owns
activity expansion and conversation scrolling. No private reasoning is added to
the progress card. Sub-command milestones require actual structured runtime
events; arbitrary stdout is not converted into invented progress.

Checks: `test/live-activity-progress.test.ts`, the existing draft-churn/lifecycle
suites and both real-workspace browser fixtures. Screenshots use disposable
temporary directories, not the already-existing `test-results` artifacts.

Local receipt: **203 UI/state tests**, **619 Node tests /2 skips**, type/build
checks and both isolated Chrome fixtures pass. Desktop/mobile screenshots were
reviewed; no live agent, business API or existing browser profile was used. Scoped
lint has no errors (warnings remain); repository-wide lint still has its seven
pre-existing errors. This is source/synthetic validation, not human acceptance,
a production rollout, a commit or a push.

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
