# Voice mode

Open **Discuss live** in a Cowork desktop chat, then **Enable mic**. The bar above the composer shows mic status and your latest words. Speak an instruction, pause, and say **“send it”** by itself. Open **Transcript** to edit or send the draft, test the voice, or replay the last reply. When a turn is active, confirmation requests a verified stop for that exact turn before sending only the new instruction. If the turn changes, Stop cannot be verified, or another message is queued, Cowork leaves the new instruction unsent. Stopping does not undo changes the previous turn already made.

The agent, conversation, model, execution target and permissions are the same ones used by the normal composer. In a new chat, the first confirmed instruction creates the normal conversation. Replies appear in chat; Voice mode speaks the final reply to a confirmed voice instruction or a normal Send in the open chat. Playback works even with the mic muted, and uses only local voices. On macOS it falls back to the built-in Samantha voice if Electron cannot start playback. Use **Test voice** to check the speaker and **Play reply** to replay the latest answer. Mic input is suspended during playback. **Stop speaking** stops audio without affecting the agent.

Audio is transcribed on the computer. Only confirmed text is submitted. The old companion settings and `~/.letta/live-discussion-bindings.json` are not used. There is no separate voice agent or history. **Mute mic**, **End voice mode**, changing chats, hiding the window, or the mic idle timeout stop capture. Ending Voice mode does not stop coding.

## Spoken progress

For turns sent with Voice mode open, Cowork adds [per-turn agent guidance](../src/electron/libs/runner/voice-progress.ts). It asks for up to two separate public `Voice update:` messages: before a tool lookup and, if useful, after a verified milestone. For example: “I’ll check Odoo for the latest confirmed sales order,” then “I found the order and I’m checking its status.” The final answer follows normally. Quick questions can skip the updates.

Voice mode plays these public messages in order without reading hidden reasoning, tool calls, or raw results. It does not repeat progress included in the SDK’s final aggregate. The guidance does not change the agent’s permanent prompt or its permissions.
