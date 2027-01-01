/** Browser-safe presentation only. Never returns raw server bodies, URLs,
 * credentials or stack traces, and never triggers an automatic retry. */
export const TEMPORARY_SESSION_ERROR = 'A connection or server problem interrupted this request. It may be temporary—please try again in about 5 minutes. If any action may already have run, check its result before retrying.';

/** Keep actionable failure details separately from guidance. Never retain a raw
 * response body, stack, URL, credential or terminal escape sequence in UI state. */
export function sessionErrorDetails(value: unknown): string | undefined {
 let text = typeof value === 'string' ? value : value instanceof Error ? `${value.name}: ${value.message}` : '';
 text = text.slice(0, 16000).split(/\n\s*at\s/)[0];
 const bodyAt = text.indexOf('{');
 if(bodyAt >= 0){
  const prefix=text.slice(0,bodyAt),end=text.lastIndexOf('}');
  try{
   const body=JSON.parse(text.slice(bodyAt,end+1));
   const error=body&&typeof body.error==='object'?body.error:body;
   const fields=[error?.code,error?.message,error?.detail,typeof body?.error==='string'?body.error:undefined,body?.error_description,body?.statusCode,body?.status];
   text=prefix+fields.filter(item=>typeof item==='string'||typeof item==='number').join(': ');
   if(!text.trim())text='Request failed; response body omitted.';
  }catch{text=prefix+'[response body omitted]';}
 }
 if(/<(?:html|body|script)\b/i.test(text))text=text.slice(0,text.indexOf('<'))+'[HTML response body omitted]';
 text=text
  .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-?]*[ -/]*[@-~]`,'g'),'')
  .replace(/\p{Cc}/gu,char=>char==='\n'||char==='\t'?char:'')
  .replace(/(Invalid model\s+["'])([^"']+)(["'])/gi,(all,prefix,id,suffix)=>/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,159}$/.test(id)?all:prefix+'[redacted model identifier]'+suffix)
  .replace(/-----BEGIN[^\n]*PRIVATE KEY-----[\s\S]*/gi,'[REDACTED PRIVATE KEY]')
  .replace(/\b(?:https?|wss?):\/\/[^\s"'<>]+/gi,'[URL redacted]')
  .replace(/\b(?:Bearer|Basic)\s+[^\s,"'<>]+/gi,'[REDACTED authorization]')
  .replace(/\b(?:set-cookie|cookie)\s*[:=]\s*[^\n]*/gi,'Cookie: [REDACTED]')
  .replace(/(["']?\b(?:authorization|proxy-authorization|cookie|set-cookie|password|passwd|api[ _-]?key|access[ _-]?token|refresh[ _-]?token|id[ _-]?token|token|client[ _-]?secret|secret)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&}"'<>]+)/gi,'$1[REDACTED]')
  .replace(/\b(?:sk-[\w-]{8,}|github_pat_[\w]+|gh[pousr]_[\w]+|xox[baprs]-[\w-]+)\b/g,'[REDACTED token]')
  .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g,'[REDACTED token]')
  .trim();
 return text ? text.slice(0,4000) : undefined;
}

export function sessionErrorLabel(details?: string): string {
 const safe=sessionErrorDetails(details);
 if(!safe)return 'Request failed';
 const code=/\b(?:SDK_|AGENT_|MEMORY_|DESKTOP_|ERR_|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)[A-Z0-9_]*\b/.exec(safe)?.[0];
 return code??safe.split('\n')[0].replace(/^Error:\s*/,'').slice(0,160);
}
const MESSAGES = {
 auth:'Authentication failed. Check the selected account connection in Settings, and sign in again if your session has expired.',
 permission:'This account does not have permission to complete the request. Check access to the selected agent, conversation or resource before retrying.',
 scope:'The selected agent or account does not match this conversation. Select the correct conversation/account before retrying. Waiting alone will not fix this mismatch.',
 missing:'The selected agent, conversation or resource is no longer available. Check the selection before retrying.',
 model:'The selected model or request settings are not supported. Check the model and settings before retrying.',
 controller:'No unambiguous local controller is attached to this request. Check its status and the selected account before reconnecting; do not resend actions that may already have run.',
 memory:'Native agent memory could not be verified for the selected agent. Check its MemFS setup, permissions and runtime configuration. Existing checkouts are preserved; do not delete/reset memory or retry business actions blindly.',
 interrupted:'This request was interrupted.',
 ownership:'A previous turn is still active or could not be verified. This attempt did not send a message; no new queue or automatic retry was created. Other conversations remain available.',
 ownershipConflict:'Cowork received conflicting information about which message this run belongs to. The request may have run. Check the conversation and any action results before repeating it. Waiting alone won’t resolve the conflict.',
 completion:'Cowork couldn’t verify that the final reply belonged to this request. The work may have completed. Check the previous outcome before repeating the same action.',
 stop:'The previous request could not be confirmed stopped. Some actions may still be running or may have completed. You can send a new instruction; check the previous outcome before repeating the same business action.',
 unknown:'Something went wrong with this request. You can try again in about 5 minutes; if the problem continues, check your connection or contact support. Check any actions that may already have completed before retrying.',
};
export function sessionErrorMessage(value:unknown):string{
 const text=typeof value==='string'?value:value instanceof Error?`${value.name}: ${value.message}`:'';
 if(text===TEMPORARY_SESSION_ERROR||Object.values(MESSAGES).includes(text))return text;
 // Permission/identity/configuration errors take precedence over incidental
 // timeout words in a wrapped stack. They must not be labelled temporary.
 if(/SDK_MEMFS_/.test(text))return MESSAGES.memory;
 if(/SDK_PREVIOUS_TURN_ACTIVE_OR_UNVERIFIED|SDK_CONVERSATION_ACTIVE/.test(text))return MESSAGES.ownership;
 if(/SDK_INPUT_OWNERSHIP_MIXED/.test(text))return MESSAGES.ownershipConflict;
 if(/SDK_STOP_SCOPE_UNAVAILABLE/.test(text))return MESSAGES.controller;
 if(/SDK_RESULT_SCOPE_UNVERIFIED/.test(text))return MESSAGES.completion;
 if(/SDK_BACKEND_CANCEL_UNVERIFIED|SDK_CONVERSATION_ALREADY_OWNED|SDK_ABORT_SCOPE_UNVERIFIED|SDK_TERMINAL_RESULT_(?:TIMEOUT|NOT_RECEIVED)|SDK_TERMINAL_DRAIN_TIMEOUT|SDK_QUEUE_SCOPE_UNVERIFIED|SDK_STREAM_ENDED_WITHOUT_VERIFIED_RESULT|SDK_STOP|STOP_PROOF|STOP_UNVERIFIED|STOP_NOT_VERIFIED|SDK_UNSETTLED|SDK_UNCERTAIN|SDK_TOOL_EFFECT|SDK_RUN_VERIFICATION_UNAVAILABLE|SDK_RUN_VERIFICATION_TIMEOUT|SDK_OWNED_RUNS_NOT_VERIFIED_TERMINAL|SDK_VERIFICATION_SCOPE_MISMATCH|MEMORY_WRITE_OUTCOME_UNCERTAIN|SDK_TRANSPORT_CLEANUP_UNVERIFIED|SDK_STREAM_ENDED_WITHOUT_TERMINAL_RESULT|INVALID_SDK_TERMINAL_RESULT|tool effects?.*(?:unverified|reconciliation)/i.test(text))return MESSAGES.stop;
 if(/SCOPE_MISMATCH|IDENTITY_MISMATCH|ACTOR_CHANGED|AUTH_STATE_CHANGED|MEMORY_SCOPE_CHANGED|does not belong to|Invalid conversation ID/i.test(text))return MESSAGES.scope;
 if(/\b401\b|unauthori[sz]ed|authentication failed|authentication expired|please login again|invalid api key|expired token|sign.?in required|AUTH_REQUIRED/i.test(text))return MESSAGES.auth;
 if(/\b403\b|forbidden|permission denied|not authorized|access denied/i.test(text))return MESSAGES.permission;
 if(/\b404\b|conversation.*not found|agent.*not found|resource.*not found/i.test(text))return MESSAGES.missing;
 if(/Invalid model|unsupported model|model.*not supported|SDK_MODEL_EFFORT_|reasoning tier found for model|reasoningEffort requires a model from listModels|SDK_WORKER_INCOMPATIBLE|invalid request|validation failed/i.test(text))return MESSAGES.model;
 if(/^(?:Error:\s*)?interrupted\b/i.test(text.trim()))return MESSAGES.interrupted;
 if(/AbortError|timed? ?out|timeout|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|network error|connection.*(?:lost|closed|failed)|socket.*(?:closed|disconnected)|\b(?:429|500|502|503|504)\b|temporarily unavailable|active or queued work/i.test(text))return TEMPORARY_SESSION_ERROR;
 return MESSAGES.unknown;
}
/** Unstamped cleanup is not a successful new turn or user acknowledgement. */
export function preserveSessionFailure(errorMessage:string|undefined,status:string):boolean{
 return Boolean(errorMessage)&&(status==='idle'||status==='completed');
}
/** Reject startup only after its owned cleanup settles; the IPC FIFO must not
 * admit a retry while the failed runtime can still emit terminal events. */
export async function waitForSessionInitialization<T>(identity:Promise<T>,settled:Promise<unknown>):Promise<T>{
 try{return await identity;}catch(error){await settled;throw error;}
}
/** SDK cleanup may set an abort signal after a genuine startup failure. */
export function wasUserCancellation(signalAbortedAtFailure:boolean,_error?:unknown):boolean{
 return signalAbortedAtFailure;
}
