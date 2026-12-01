import { toolErrorDetails } from '../tool-error-details.js';
/** Errors reaching this catch are Vera API/transport failures, not provider tool results.
 * Provider diagnostics returned as result.output remain unchanged by the relay. */
export function veraTransportFailure(error: unknown, phase: 'discovery' | 'invocation') {
  const candidate = (error as { httpStatus?: unknown })?.httpStatus;
  const httpStatus = typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : undefined;
  const name = (error as { name?: string })?.name;
  let errorCode: string, message: string;
  if (httpStatus === 401) { errorCode = 'VERA_HTTP_AUTH_REQUIRED'; message = 'The Vera API returned an authentication error. Check the same server/account session and any returned integration diagnostic; do not assume an unrelated provider key is invalid.'; }
  else if (httpStatus === 403) { errorCode = 'VERA_HTTP_ACCESS_DENIED'; message = 'The Vera API denied access or policy. Check the selected resource and sharing; do not switch principal or bypass the boundary.'; }
  else if ([400, 413, 422].includes(httpStatus ?? 0)) { errorCode = 'VERA_HTTP_INVALID_ARGUMENTS'; message = 'The Vera API rejected the request arguments. Check the exact discovered schema and limits.'; }
  else if (httpStatus === 409) { errorCode = 'VERA_HTTP_CONFLICT'; message = 'The request conflicts with current state. Read the current revision/status before another operation.'; }
  else if (httpStatus === 429) { errorCode = 'VERA_HTTP_RATE_LIMITED'; message = 'The Vera API rate limit was reached. Check the limit; no automatic retry was made.'; }
  else if (name === 'AbortError') { errorCode = 'VERA_TRANSPORT_CANCELLED'; message = 'The transport was cancelled. This is not proof that server-side work stopped or was undone.'; }
  else if (name === 'TimeoutError' || [408, 504].includes(httpStatus ?? 0)) { errorCode = 'VERA_TRANSPORT_TIMEOUT'; message = 'The Vera request timed out. Check original status before repeating any operation.'; }
  else { errorCode = 'VERA_TRANSPORT_UNAVAILABLE'; message = 'The Vera API or connection could not return a verified result. Check this server/runtime rather than reinstalling or changing identities blindly.'; }
  const restricted = httpStatus === 401 || httpStatus === 403;
  const rawMessage=(error as {message?:unknown})?.message;
  const structuredHttp=!httpStatus||(typeof rawMessage==='string'&&/^API error:\s*\d{3}\s*-/i.test(rawMessage));
  const details = restricted || !structuredHttp ? undefined : toolErrorDetails(error);
  return {
    errorDetailsStatus: details ? 'provided' : restricted ? 'redacted_for_scope' : 'unsafe_or_not_supplied',
    ...(details ? {errorDetails:details} : {errorDetailsReason:restricted?'Authentication/access response details are restricted; the actual HTTP status is retained.':'The failing layer supplied no safe reason.'}),
    code: phase === 'discovery' ? 'VERA_DISCOVERY_UNAVAILABLE' : 'VERA_TOOL_ACCESS_UNCONFIRMED',
    errorCode, phase, origin: 'vera_api',
    reason: httpStatus === 401 ? 'not_authenticated' : httpStatus === 403 ? 'permission_or_policy_denied' : 'server_or_network_error',
    ...(httpStatus ? { httpStatus } : {}),
    execution: phase === 'discovery' ? 'not_started' : 'unconfirmed',
    ...(phase === 'discovery' ? { executed: false } : {}),
    retried: false, retryable: false,
    message: (details?.message ?? message) + (details && name === 'AbortError' ? ' Transport cancellation is not proof that server-side work stopped or was undone.' : '') + (phase === 'invocation' ? ' An action may already have run; verify its original result before retrying.' : ' No target tool was invoked by this discovery attempt.'),
  };
}
