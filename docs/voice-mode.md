# Voice mode

**Discuss live** is available in the desktop chat header without a feature flag. Opening it does not turn on the mic.

Open **Discuss live** in a Cowork desktop chat, then **Enable mic**. Spoken instructions send after **5 seconds of silence**, once transcription is ready. The dock shows **Sending in …s** and **Send now** when the draft is ready. **Send now** skips the remaining wait, and speaking again resets the wait. **Cancel send**, muting the mic or editing the transcript keeps the draft unsent; send it manually from **Transcript**, or clear it to start over. End, switching chats and hiding the window cancel the pending send. If the agent is already working, Cowork still verifies that exact turn stopped before sending the new instruction. An unverified stop or independently queued message leaves the new instruction unsent. Stopping does not undo work already done.

The agent, conversation, model, execution target and permissions are the same ones used by the normal composer. In a new chat, the first confirmed instruction creates the normal conversation. Replies appear in chat; Voice mode speaks the final reply to a confirmed voice instruction or a normal Send in the open chat. Playback works even with the mic muted, and uses only local voices. On macOS it falls back to the built-in Samantha voice if Electron cannot start playback. Use **Test voice** to check the speaker and **Play reply** to replay the latest answer. Mic input is suspended during playback. **Stop speaking** stops audio without affecting the agent.

Audio is transcribed on the computer; only text goes to the chat. The old companion settings and `~/.letta/live-discussion-bindings.json` are not used. There is no separate voice agent or history. **Mute mic**, **End voice mode**, changing chats, hiding the window, or the mic idle timeout stop capture. Ending Voice mode does not stop coding.

## Apple Silicon whisper.cpp

For an Apple Silicon development checkout with Xcode Command Line Tools and Homebrew `whisper.cpp` installed:

```sh
bun run voice:prepare-whisper
bun run dev
```

Preparation builds a helper against the installed library and downloads a pinned, SHA-256-verified English `tiny.en` quantized model (about 32 MB) to the ignored `.cowork-whisper.local/` folder. Enabling the mic starts the helper and loads the model once; clips go through local IPC and pipes only, with no audio files, service port, or network transcription. The helper stops when the mic stops. **Transcript** identifies the native backend when active.

**Discuss live** automatically uses whisper.cpp when the helper and model are prepared. No environment flag is needed. Starting Cowork does not install or download the native assets. Unprepared checkouts, packaged builds, and other platforms use the browser backend. The Vite dev server pre-bundles that backend's worker dependency so it doesn't trigger a reload on first mic use.

After preparing and compiling Electron, run `node test/whisper-native.smoke.mjs` to exercise two synthetic speech clips and cancellation with the actual local model.

## Spoken progress

For turns sent with Voice mode open, Cowork adds [per-turn agent guidance](../src/electron/libs/runner/voice-progress.ts). It asks for up to two separate public `Voice update:` messages: before a tool lookup and, if useful, after a verified milestone. For example: “I’ll check Odoo for the latest confirmed sales order,” then “I found the order and I’m checking its status.” The final answer follows normally. Quick questions can skip the updates.

Voice mode plays these public messages in order without reading hidden reasoning, tool calls, or raw results. It does not repeat progress included in the SDK’s final aggregate. The guidance does not change the agent’s permanent prompt or its permissions.
