# Actual tool error reasons

Cowork's shared local-tool exception boundary returns the actual sanitized reason in `message` and `errorDetails.message`, with known error type/code and explicit phase/execution evidence. Unexpected framework stacks are not sent to the agent. Existing successful outputs, requested stderr and structured partial receipts are not rewritten merely to fit a generic envelope.

The Vera native/configured relay preserves backend error receipts unchanged. For failed HTTP transport, it unwraps the existing `API error: <status> - <body>` message and selects safe message/detail/reason fields or validation-message arrays, instead of replacing a valid business/field reason with a generic connection message. Local/network errors retain their reason. Full bodies/records, debug, URLs, credentials, headers and framework stack lines are not copied.

`errorDetailsStatus` is `provided`, `redacted_for_scope` or `unsafe_or_not_supplied`. 401/403 preserve the exact status and existing access boundary while withholding private authentication/resource details. HTML/unstructured inaccessible server bodies or absent reasons are explicitly unavailable; no cause or fix is invented. Actual cancellation text is not stop/rollback proof. Failures after invocation stay unconfirmed, and no retry is triggered by display metadata.

The stable legacy Vera transport `code`/`reason` fields remain for client compatibility. Backend diagnostics and specialized JEV/registry/tag/conversation/remote receipts pass through rather than being reclassified as an expired desktop login. No tool, approval, selected account, role, remote target or provider fallback is added.

This does not recover an error an upstream service already discarded, make every diagnostic UUID a database record, or permit business writes to be retried. Verify runtime adoption separately from source/build/tests.
