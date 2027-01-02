# Per-agent memory in Cowork

Letta Code owns the native MemFS checkout. Cowork no longer clones, synchronizes, or publishes a second checkout for chat or the desktop Memory panel. This change does not move or delete existing on-disk checkouts or memory files.

- **Chat:** verifies the SDK-reported native checkout against the owning agent and connection before exposing it to desktop tools. If verification times out, the same turn can proceed without local memory access. Path/identity mismatches, unsafe paths and cancellation fail closed. Server-side memory is separate.
- **Memory panel:** offers a read-only preview of the primary checkout verified by a desktop turn in the current app process. It rechecks actor, agent, bound connection and native path before returning bounded previews. No directory scan, legacy checkout fallback, model request, or Git refresh. Vera previews use the conversation's concrete connection; a selection without a matching verified connection does not silently borrow one.
- **AgentMemory:** supports `status`, `list`, `read`, and `search`. Native status includes a bounded local HEAD reference when available; this is not evidence of synchronization, publication, a clean working tree, or loaded model context. Adapter sync, commit, push and shared-repo discovery are unsupported. This does not change Letta Code's native behavior or Vera's separate authorized memory operations.
- **Skills and children:** Cowork can find skills in a verified primary checkout. An explicitly different-agent child never inherits the parent's memory; it uses its own native binding if available.

See [native MemFS safeguards](native-memfs.md) for the pinned package preservation patch, device-status verification and native Git transport. No part of the desktop read adapter grants ownership or permission to change managed files.
