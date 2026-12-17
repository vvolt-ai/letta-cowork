import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { LettaAgent } from '../../types';
import { useWorkspaceApi } from '../../api';
import {addZohoMailDefaults,ZOHO_MAIL_FIELDS} from './jev-email-presets';
import {JevDecisionContextEditor} from './JevDecisionContextEditor';
import { AgentConversationSelect } from '../AgentConversationSelect';
import { ScheduleInfo } from './ScheduleInfo';
import { jevStatusLabel, type JevConfig, type JevStatus } from './jev-flow';
import { buildJevConfig, createJevDraft, previewDraftMappings, type JevDraft, type LegacyJevTarget, type RouteDraft } from './jev-builder';

type Props = {
  taskId?:string; value?: unknown; agents?: LettaAgent[]; legacyTarget?: LegacyJevTarget; initialDraft?: JevDraft;
  onDraftChange?: (draft: JevDraft) => void; onValidated: (config: JevConfig) => void;
  onValidityChange?: (valid: boolean) => void; status?: JevStatus | null; disabled?: boolean;
};
/** Local builder only: no JEV decision, agent execution or persistence calls. */
export function JevFlowEditor({ taskId, value, agents = [], legacyTarget, initialDraft, onDraftChange, onValidated, onValidityChange, status = null, disabled = false }: Props) {
  const { api, token } = useWorkspaceApi();
  const modelId=useId();
  const [initial] = useState(() => {
    try { return { draft: initialDraft ?? createJevDraft(value, legacyTarget), error: '' }; }
    catch (error) { return { draft: createJevDraft(), error: error instanceof Error ? error.message : 'Invalid saved definition.' }; }
  });
  const [draft, setDraft] = useState(initial.draft);
  const latestDraft=useRef(initial.draft);
  const [sample, setSample] = useState('');
  const [sampleFormat,setSampleFormat]=useState<'body'|'context'>('body');
  const [received,setReceived]=useState<{deliveryId:string;receivedAt:string;definitionRevision:number;inputShape:{truncated:boolean;fields:{path:string;type:string;bytes?:number}[]};mappingDiagnostics?:{mappingOrdinal:number;mappingIssue:string;actualBytes?:number;limitBytes?:number}}|null>(null);
  const [shapeBusy,setShapeBusy]=useState(false),[shapeMessage,setShapeMessage]=useState('');
  const [zohoPreset,setZohoPreset]=useState(false);
  const shapeRequest=useRef<AbortController|null>(null);
  const shapeSession=typeof window==='undefined'?'':token();
  useEffect(()=>{shapeRequest.current?.abort();setZohoPreset(false);setReceived(null);setShapeMessage('');setShapeBusy(false);return()=>shapeRequest.current?.abort();},[shapeSession,taskId]);
  async function loadShape(){
    if(!taskId)return;shapeRequest.current?.abort();const request=new AbortController();shapeRequest.current=request;const session=token();setShapeBusy(true);setShapeMessage('');
    try{const data=await api<any>(`/schedules/${encodeURIComponent(taskId)}/webhook-input-shape`,{signal:request.signal});if(request.signal.aborted||token()!==session)return;
      if(data.available&&Array.isArray(data.inputShape?.fields)){setReceived({...data,inputShape:{...data.inputShape,fields:data.inputShape.fields.slice(0,160).filter((field:any)=>typeof field.path==='string'&&['string','number','boolean','null','object','array'].includes(field.type))}});}
      else{setReceived(null);setShapeMessage('No received field structure is stored yet. Old purged inputs cannot be recovered. Paste an actual sample below or inspect the next already-authorized event; do not trigger a paid test.');}
    }catch{if(!request.signal.aborted&&token()===session)setShapeMessage('Received fields unavailable in this session/server version. No event was replayed.');}
    finally{if(shapeRequest.current===request&&!request.signal.aborted)setShapeBusy(false);}
  }
  const sourceSuggestions=useMemo(()=>{const entries=new Map<string,{path:string;type:string;observed:boolean}>();if(zohoPreset)ZOHO_MAIL_FIELDS.forEach(field=>entries.set(field.path,{...field,observed:false}));received?.inputShape.fields.forEach(field=>entries.set(field.path,{...field,observed:true}));return [...entries.values()];},[zohoPreset,received]);
  const [preview, setPreview] = useState('');
  const [previewError, setPreviewError] = useState('');
  const callbacks = useRef({ onValidated, onValidityChange });
  callbacks.current = { onValidated, onValidityChange };
  const result = useMemo(() => {
    try {
      if (initial.error) throw Error(initial.error);
      const config = buildJevConfig(draft);
      if (draft.routes.some(route => route.action === 'run' && !agents.some(agent => agent.id === route.agentId))) throw Error('Select an available agent for every run route.');
      return { config, error: '' };
    } catch (error) { return { config: null, error: error instanceof Error ? error.message : 'Invalid configuration.' }; }
  }, [draft, agents, initial.error]);
  useEffect(() => {
    callbacks.current.onValidityChange?.(!!result.config);
    if (result.config) callbacks.current.onValidated(result.config);
  }, [result]);
  function update(next: JevDraft) { latestDraft.current=next; callbacks.current.onValidityChange?.(false); setDraft(next); onDraftChange?.(next); setPreview(''); }
  function route(index: number, patch: Partial<RouteDraft>) { const current=latestDraft.current; update({ ...current, routes: current.routes.map((row, i) => i === index ? { ...row, ...patch } : row) }); }
  const review = draft.questions[draft.reviewQuestion];
  return <section aria-label="JEV flow configuration" className="jevBuilder">
    <header className="jevHeader"><div className="jevTitle"><h3>JEV configuration</h3><ScheduleInfo label="About JEV routing">Webhook data is mapped into a typed JEV decision, then follows one saved route: Run agent, Skip or Human review. This editor and mapping preview make no paid decision or agent call. Each run route has its own prompt, agent and conversation; its organization connection is validated and pinned when saved.</ScheduleInfo></div><div className="jevStatus" role="status" aria-label={jevStatusLabel(status)}><span className="jevStatusDot" aria-hidden="true"/>{!status?'Unavailable':!status.configured?'Key missing':!status.enabled?'Disabled':!status.allowed?'Unavailable':'Enabled · unverified'}<ScheduleInfo label="JEV integration status">{jevStatusLabel(status)+'. Configuration status is not a connectivity test or proof of available credits. Manage the key and enablement in Organization settings.'}</ScheduleInfo></div></header>
    <fieldset className="jevFields" disabled={disabled}>
      <div className="jevModel"><div className="jevLabel"><label htmlFor={modelId}>Model</label><ScheduleInfo label="About the JEV model">Pin the JEV model version used for this workflow, for example jev-1.13.0. Changing it does not run a test or spend credits.</ScheduleInfo></div><input id={modelId} value={draft.model} pattern={'jev-\\d+\\.\\d+\\.\\d+'} onChange={e => update({ ...draft, model: e.target.value })} /></div>
      <JevDecisionContextEditor draft={draft} onChange={patch=>update({...latestDraft.current,...patch})}/>
      <section className="jevSection" aria-label="Input mapping"><div className="jevSectionHeading"><h4>Input mapping</h4><ScheduleInfo label="About input mapping">Mapped fields and any explicitly enabled, current saved user background are sent to JEV. Source paths start with body. for your webhook POST payload or query. for URL query parameters; JEV field is the destination path in state.</ScheduleInfo></div>
      <p className="fieldHint">Mappings must match the real webhook. No email fields are inferred, wrapped or fetched automatically.</p>
      <button type="button" className="secondaryButton jevAddButton" onClick={()=>{try{const mappings=addZohoMailDefaults(latestDraft.current.mappings);update({...latestDraft.current,mappings});setZohoPreset(true);setPreviewError('');}catch(error){setPreviewError(error instanceof Error?error.message:'Could not add preset.');}}}>Add Zoho Mail defaults</button>
      {zohoPreset?<details className="jevDisclosure"><summary>Zoho Mail preset fields (names/types only)</summary><p className="fieldHint">Zoho defaults map subject and summary only. HTML is opt-in because it can exceed JEV's size limits. Existing rows are preserved; sources or destinations already in use are skipped. Other supplied Zoho fields are available in Source suggestions. These are preset names, not a newly observed event; confirm your producer sends them. Limited Data can omit content fields. Only selected mappings are sent to JEV; missing values hold for review.</p><ul className="jevReceivedFields">{ZOHO_MAIL_FIELDS.map(field=><li key={field.path}><code>{field.path}</code><span>{field.type} · preset</span></li>)}</ul></details>:null}
      {taskId?<button type="button" className="secondaryButton jevAddButton" disabled={shapeBusy} onClick={()=>void loadShape()}>{shapeBusy?'Loading received fields…':'Load received fields — read only'}</button>:<p className="fieldHint">For a new webhook, use an actual provider sample in Mapping preview before choosing paths.</p>}
      {shapeMessage?<p role="status">{shapeMessage}</p>:null}
      {received?<details className="jevDisclosure" open><summary>Received fields (names/types only)</summary><p className="fieldHint">Delivery {received.deliveryId} · {new Date(received.receivedAt).toLocaleString()} · {received.inputShape.truncated?'Partial field listing':'Complete bounded sanitized field listing'}. Metadata from this event, not a guarantee about future events.</p>{received.mappingDiagnostics?<p role="alert">Saved definition {received.definitionRevision}: mapping {received.mappingDiagnostics.mappingOrdinal||'overall state'} failed: {received.mappingDiagnostics.mappingIssue}{received.mappingDiagnostics.actualBytes!==undefined?` (${received.mappingDiagnostics.actualBytes} bytes; limit ${received.mappingDiagnostics.limitBytes})`:''}. Current draft may differ.</p>:null}<ul className="jevReceivedFields">{received.inputShape.fields.map(field=><li key={field.path}><code>{field.path}</code><span>{field.type}{field.bytes!==undefined?` · ${field.bytes} bytes`:''}</span></li>)}</ul></details>:null}
      <datalist id={modelId+'-sources'}>{sourceSuggestions.map(field=><option key={field.path} value={field.path}>{field.type+' · '+(field.observed?'observed':'Zoho preset; not observed')}</option>)}</datalist>
      <div className="jevMappingHead" aria-hidden="true"><span>Webhook field</span><span/><span>JEV field</span><span/></div>
      {draft.mappings.map((row, index) => <div className="jevMappingRow" key={index}>
        <label><span className="jevSrOnly">Source</span><input aria-label="Source" list={modelId+'-sources'} value={row.source} placeholder="Received path, e.g. body.subject" onChange={e => update({ ...draft, mappings: draft.mappings.map((r, i) => i === index ? { ...r, source: e.target.value } : r) })} />{received&&row.source.trim()?<small className="fieldHint">{received.inputShape.fields.some(field=>field.path===row.source)?'Observed in received event':received.inputShape.truncated?'Not listed (field structure is partial)':'Not found in last received event'}</small>:null}</label>
        <span className="jevMappingArrow" aria-hidden="true">→</span><label><span className="jevSrOnly">JEV field</span><input value={row.target} placeholder="State field, e.g. event.subject" onChange={e => update({ ...draft, mappings: draft.mappings.map((r, i) => i === index ? { ...r, target: e.target.value } : r) })} /></label>
        <button type="button" className="jevRemove" aria-label={`Remove mapping ${index+1}`} title={draft.mappings.length<=1?'At least one mapping is required':'Remove mapping'} disabled={draft.mappings.length <= 1} onClick={() => update({ ...draft, mappings: draft.mappings.filter((_, i) => i !== index) })}><span aria-hidden="true">×</span></button>
      </div>)}
      <button type="button" className="secondaryButton jevAddButton" disabled={draft.mappings.length>=64} onClick={() => update({ ...draft, mappings: [...draft.mappings, { source: '', target: '' }] })}><span aria-hidden="true">＋</span> Add mapping</button></section>
      <label>Decision instructions<textarea rows={2} value={draft.decisionInstructions} onChange={e => update({ ...draft, decisionInstructions: e.target.value })} /></label>
      <section className="jevSection" aria-label="Routes"><div className="jevSectionHeading"><h4>Routes</h4><ScheduleInfo label="About routes">JEV chooses one route using these criteria. Run routes use their saved agent and prompt; Skip and Human review do not run an agent. At least two routes are required.</ScheduleInfo></div>
      {draft.routes.map((row, index) => <section className="jevRoute" key={index} aria-label={`Route ${index + 1}`}>
        <div className="jevRouteHeading"><h5><span className="jevRouteNumber">{String(index+1).padStart(2,'0')}</span>Route {index+1}</h5><button type="button" className="jevRemove" aria-label={`Remove route ${index+1}`} title={draft.routes.length<=2?'At least two routes are required':'Remove route'} disabled={draft.routes.length<=2} onClick={()=>update({...draft,routes:draft.routes.filter((_,i)=>i!==index)})}><span aria-hidden="true">×</span></button></div>
        <div className="twoCols jevRouteIdentity"><label>Route name<input value={row.key} onChange={e => route(index, { key: e.target.value })} /></label>
        <label>Action<select value={row.action} onChange={e => route(index, { action: e.target.value as RouteDraft['action'] })}><option value="run">Run agent</option><option value="skip">Skip</option><option value="review_required">Human review</option></select></label></div>
        <label>Criteria<textarea rows={2} value={row.criteria} onChange={e => route(index, { criteria: e.target.value })} /></label>
        {row.action === 'run' ? <>
          <label>Route prompt<textarea aria-label="Route prompt" rows={3} value={row.prompt} onChange={e => route(index, { prompt: e.target.value })} /></label>
          <AgentConversationSelect agents={agents} agentId={row.agentId} conversationId={row.conversationId} required disabled={disabled} newConversationLabel="New conversation for every run" onAgentChange={agentId => route(index, { agentId, conversationId: '' })} onConversationChange={conversationId => route(index, { conversationId })} />
        </> : null}
      </section>)}
      <button type="button" className="secondaryButton jevAddButton" disabled={draft.routes.length>=32} onClick={() => update({ ...draft, routes: [...draft.routes, { key: '', criteria: '', action: 'run', prompt: '', agentId: '', conversationId: '' }] })}><span aria-hidden="true">＋</span> Add route</button></section>
      <details className="jevDisclosure"><summary>Advanced policy</summary><div className="jevDisclosureBody">
        <label>Minimum route confidence<input type="number" min="0" max="1" step="any" value={draft.minimumConfidence} onChange={e => update({ ...draft, minimumConfidence: e.target.value })} /></label>
        <label className="checkboxLabel"><input type="checkbox" checked={draft.reviewEnabled} onChange={e => update({ ...draft, reviewEnabled: e.target.checked })} />Human-review gate</label>
        {draft.reviewEnabled ? <>
          <p>{review?.type === 'score' ? 'Existing score gate — ordered levels preserved.' : 'NOUL human-review gate (0–1).'}</p>
          <label>Review instructions<textarea value={draft.reviewInstructions} onChange={e => update({ ...draft, reviewInstructions: e.target.value })} /></label>
          <label>Review at or above<input type="number" min="0" max={review?.type === 'score' ? review.criteria.length - 1 : 1} step="any" value={draft.reviewThreshold} onChange={e => update({ ...draft, reviewThreshold: e.target.value })} /></label>
        </> : null}
        <p>Additional saved questions and ordered score criteria are preserved. Unknown or missing answers require review.</p>
      </div></details>
      <details className="jevDisclosure"><summary>Mapping preview</summary><div className="jevDisclosureBody"><label>Sample format<select aria-label="Mapping sample format" value={sampleFormat} onChange={event=>{setSampleFormat(event.target.value as 'body'|'context');setPreview('');}}><option value="body">Actual webhook POST body</option><option value="context">Request context with body and query</option></select></label><label>Webhook sample (local only)<textarea aria-label="JEV synthetic event JSON" rows={6} placeholder="Paste actual provider JSON with private values replaced by placeholders" value={sample} onChange={e => { setSample(e.target.value); setPreview(''); }} /></label>
      <p>Paste the actual POST JSON; the preview wraps it as body automatically. For query mappings select Request context and provide body/query explicitly. Values stay in this browser and are never saved or sent by preview. Omit keys, secrets and private production values.</p>
      <button type="button" className="secondaryButton jevAddButton" disabled={!sample.trim()} onClick={() => {
        try { setPreview(JSON.stringify(previewDraftMappings(draft, sample, sampleFormat), null, 2)); setPreviewError(''); }
        catch (error) { setPreviewError(error instanceof Error ? error.message : 'Invalid sample.'); }
      }}>Validate mapping — no external call</button>
      {preview ? <pre className="jevPreview" aria-label="JEV outbound state preview">{preview}</pre> : null}
      </div></details>
    </fieldset>
    {result.error || previewError ? <p role="alert">{result.error || previewError}</p> : null}
    <details className="jevDisclosure"><summary>Generated JSON (read-only)</summary><textarea aria-label="Generated JEV JSON" readOnly rows={12} value={result.config ? JSON.stringify(result.config, null, 2) : 'Complete valid fields to generate schema version 2.'} /></details>
  </section>;
}
