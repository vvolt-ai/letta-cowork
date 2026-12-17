import {FlowDecision} from './FlowDecision';
import type {JevEvaluationSummary,ScheduleRun,WebhookDelivery} from './types';
export function policyExplanation(e:JevEvaluationSummary|undefined|null):string {
 if(!e)return 'Evaluation summary is unavailable in this response. Inspect the retained decision details or verify the backend version.';
 if(e.status==='not_recorded')return 'No validated JEV decision is recorded. This alone does not prove whether a request reached the provider.';
 if(e.status==='unreadable')return 'The saved decision or definition cannot be interpreted safely. Inspect the retained receipt.';
 if(e.matchesRecordedOutcome===false)return 'The saved delivery outcome differs from the policy projected from its snapshot. Inspect the receipt; no work was replayed.';
 switch(e.policyReason){
  case 'route_confidence_below_threshold':return `Route confidence ${e.confidence??'unavailable'} is below the required ${e.minimumConfidence??'unavailable'}; automatic agent execution was held for review.`;
  case 'route_confidence_missing':return 'JEV did not supply route confidence; automatic execution was held for review.';
  case 'review_threshold_met':return `The human-review gate value ${e.reviewGate?.value??'unavailable'} met or exceeded ${e.reviewGate?.threshold??'unavailable'}.`;
  case 'route_requires_review':return 'The selected route is configured for human review, not agent execution.';
  case 'route_run':return 'The selected Run route passed the saved decision policy. See the agent receipt for actual execution.';
  case 'route_skip':return 'The selected route is configured to skip; no agent execution is needed.';
  case 'invalid_or_missing_answer':case 'invalid_review_answer':case 'unknown_route':return 'The saved answer could not satisfy the routing/review policy; human review is required.';
  default:return 'A detailed policy reason is unavailable for this historical receipt.';
 }
}
export function agentExecutionLabel(delivery:WebhookDelivery,run?:ScheduleRun):string {
 if(delivery.status==='uncertain')return 'Agent outcome unverified';
 if(!delivery.runId&&['skip','review_required','review_expired'].includes(delivery.flowOutcome??''))return 'Agent not run';
 if(run?.status==='failed')return 'Agent attempt failed — inspect its result';
 if(run?.status==='running')return 'Agent attempt in progress';
 if(run?.status==='completed'||(delivery.runId&&delivery.status==='completed'))return 'Agent run completed';
 if(delivery.runId)return 'Agent attempt recorded';
 if(delivery.status==='queued')return 'Agent not started — queued';
 if(delivery.status==='running')return 'Agent execution not yet confirmed';
 return 'No agent run recorded';
}
const outcomeLabel=(d:WebhookDelivery)=>({review_required:'Review required',review_expired:'Review expired',skip:'Skipped',run:'Run route'}[d.flowOutcome??'']??d.status);
export function WebhookEvaluation({delivery:d,taskId,run}:{delivery:WebhookDelivery;taskId:string;run?:ScheduleRun}){
 const e=d.evaluation,jev=d.processingMode==='jev';
 return <article className="runCard webhookEvaluation" data-history-id={d.id} aria-label={`Webhook evaluation ${d.id}`}>
  <h4 className="webhookEmailSubject" title="Subject supplied by the webhook; not verification of email identity.">{d.emailSubject?.trim()||'Email subject unavailable'}</h4>
  <div className="panelTitleRow"><strong>{new Date(d.createdAt).toLocaleString()} · {jev?'JEV evaluation':'Direct webhook'}</strong><span className={`statusPill ${['review_required','review_expired'].includes(d.flowOutcome??'')?'isReview':d.status==='failed'?'failed':d.status==='completed'?'active':''}`}>{outcomeLabel(d)}</span></div>
  <p className="webhookAgentState"><strong>{agentExecutionLabel(d,run)}</strong><span>Delivery: {d.status}{d.flowStage?` · ${d.flowStage}`:''}</span></p>
  {jev?<><dl className="webhookEvaluationFacts"><div><dt>Model</dt><dd>{e?.model??'Not recorded'}{e?.provider?` · ${e.provider}`:''}</dd></div><div><dt>JEV choice</dt><dd>{e?.chosenRoute??d.routeKey??'Not recorded'}</dd></div><div><dt>Confidence / minimum</dt><dd>{e?.confidence===null||e?.confidence===undefined?'Unavailable':String(e.confidence)} / {e?.minimumConfidence===undefined?'Unavailable':String(e.minimumConfidence)}</dd></div></dl>
  <p className="webhookPolicyReason">{policyExplanation(e)}</p>{e?.reviewGate?<p className="fieldHint">Review gate ({e.reviewGate.type}): {e.reviewGate.value} · threshold {e.reviewGate.threshold}</p>:null}
  {e?.status==='recorded'?<p className="fieldHint">Policy explanation uses the validated decision and saved definition, not a live re-evaluation.</p>:null}</>:null}
  {d.decisionContext?<div className="fieldHint"><strong>Decision background: {d.decisionContext.status}{d.decisionContext.code?' — held for review':''}</strong><p>{d.decisionContext.kind==='saved_user_background'?`Saved background · version ${d.decisionContext.profileRevision??'unavailable'}`:d.decisionContext.sourceId+(d.decisionContext.path?' · '+d.decisionContext.path:'')} · retrieved {new Date(d.decisionContext.retrievedAt).toLocaleString()}</p>{d.decisionContext.contentHash?<p>Hash: {d.decisionContext.contentHash} · commit: {d.decisionContext.commit??'not provided'} · text {d.decisionContext.textRetained?'retained privately':'purged'}</p>:null}{d.decisionContext.code?<p>{d.decisionContext.code}: required background could not be used; no new decision or agent submission was made by this hold.</p>:null}</div>:null}
  {d.reason?<p className="fieldHint">Receipt reason: {d.reason}</p>:null}
  <details className="runMetadataDisclosure"><summary>Receipt and timeline</summary><p className="fieldHint">Delivery: <code>{d.id}</code>{d.runId?<> · Run: <code>{d.runId}</code></>:null}</p>
   <ol className="webhookTimeline"><li>Webhook admitted · {new Date(d.createdAt).toLocaleString()}</li>{d.requestStartedAt?<li>JEV attempt reserved · {new Date(d.requestStartedAt).toLocaleString()} (not proof of provider acceptance)</li>:null}{e?.status==='recorded'?<li>Validated JEV decision stored</li>:null}{run?<li>Agent attempt · {new Date(run.startedAt).toLocaleString()} · {run.status}</li>:null}{d.completedAt?<li>Delivery settled · {new Date(d.completedAt).toLocaleString()} · {outcomeLabel(d)}</li>:null}</ol>
   {jev?<FlowDecision taskId={taskId} deliveryId={d.id}/>:null}
  </details>
  {run?.output||run?.error?<details className="runMetadataDisclosure"><summary>Agent result</summary>{run.output?<pre>{run.output}</pre>:null}{run.error?<p className="message error">{run.error}</p>:null}</details>:null}
 </article>;
}
