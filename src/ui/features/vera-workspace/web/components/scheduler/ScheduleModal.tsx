import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { ScheduleInfo } from './ScheduleInfo';
import { JevFlowEditor } from './JevFlowEditor';
import { type JevDraft } from './jev-builder';
import { canEnableJev, parseJevConfig, scheduleDefinitionMatches, type JevStatus } from './jev-flow';
import { useWorkspacePortal, useWorkspaceApi } from '../../api';
import type { LettaAgent } from '../../types';
import { isValidCronExpression, validDateTime } from '../../validation';
import { AgentConversationSelect } from '../AgentConversationSelect';
import { FormValidationSummary } from '../FormValidationSummary';
import { buildCronExpression, DAYS_OF_WEEK, defaultRunAtLocal, frequencyFromCron, TIMEZONES, type ScheduleForm, type ScheduledTask, type ScheduleType, type WebhookCredential, type WebhookStatus } from './types';

const EMPTY_FORM: ScheduleForm = {
  name: '',
  description: '',
  prompt: '',
  agentId: '',
  conversationId: '',
  scheduleType: 'recurring',
  frequency: 'daily',
  time: '09:00',
  dayOfWeek: '1',
  runAt: defaultRunAtLocal(),
  cronExpression: '0 9 * * *',
  timezone: 'UTC',
  enabled: true,
  processingMode:'direct',
  executionTarget: 'server',
};

type ScheduleModalProps = {
  task?: ScheduledTask | null;
  agents: LettaAgent[];
  initialScheduleType?: ScheduleType;
  onClose: () => void;
  onSave: (form: ScheduleForm) => Promise<void>;
};

export function ScheduleModal({ task, agents, initialScheduleType = 'recurring', onClose, onSave }: ScheduleModalProps) {
  const portal = useWorkspacePortal();
  const { api } = useWorkspaceApi();
  const [form, setForm] = useState<ScheduleForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const mode = task ? 'edit' : 'create';
  const [jevStatus,setJevStatus]=useState<JevStatus|null>(null);
  const [jevLoading,setJevLoading]=useState(task?.scheduleType === 'inbound_webhook');
  const [jevValid,setJevValid]=useState(false);
  const [jevDraft, setJevDraft] = useState<JevDraft>();
  const isJev = form.scheduleType === 'inbound_webhook' && form.processingMode === 'jev';
  const [definitionUnavailable,setDefinitionUnavailable]=useState(false);
  useEffect(()=>{let current=true;const request=new AbortController();
    void api<JevStatus>('/schedules/jev/status',{signal:request.signal}).then(value=>{if(current)setJevStatus(value);}).catch(()=>{if(current)setJevStatus(null);});
    if(task?.scheduleType==='inbound_webhook'){
      setJevLoading(true);setDefinitionUnavailable(false);
      void api<ScheduledTask>(`/schedules/${encodeURIComponent(task.id)}`,{signal:request.signal}).then(value=>{
        if(!current)return;
        if(!scheduleDefinitionMatches(task,value))throw Error('stale_definition');
        if(value.jevConfig===null||value.jevConfig===undefined){setForm(previous=>({...previous,jevConfig:null,flowRevision:value.flowRevision}));setJevValid(value.processingMode!=='jev');}
        else{const config=parseJevConfig(JSON.stringify(value.jevConfig));setForm(previous=>({...previous,jevConfig:config,flowRevision:value.flowRevision}));setJevValid(true);}
      }).catch(()=>{if(current){setJevValid(false);setDefinitionUnavailable(true);setError('The saved definition changed or could not be verified. Close and refresh the schedule list before editing; no fields were overwritten.');}}).finally(()=>{if(current)setJevLoading(false);});
    }else{setJevLoading(false);setJevValid(true);setDefinitionUnavailable(false);}
    return()=>{current=false;request.abort();};
  },[task?.id]);
  // Secret material stays inside this mounted modal, never in task/cache/storage.
  const [credential, setCredential] = useState<WebhookCredential | null>(null);
  const credentialRef = useRef<WebhookCredential | null>(null);
  const draftRequest = useRef<Promise<WebhookCredential> | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<WebhookStatus | null>(null);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [showUrl, setShowUrl] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const existingWebhook = task?.scheduleType === 'inbound_webhook';
  const expired = !!credential?.draftExpiresAt && new Date(credential.draftExpiresAt).getTime() <= now;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!existingWebhook || !task) return;
    let current = true;
    setWebhookBusy(true);
    api<WebhookStatus>(`/schedules/${task.id}/webhook`).then((status) => {
      if (current) setWebhookStatus(status);
    }).catch(() => {
      if (current) setWebhookError('Could not load webhook status. Reopen this editor to retry.');
    }).finally(() => { if (current) setWebhookBusy(false); });
    return () => { current = false; };
  }, [existingWebhook, task?.id]);

  async function ensureDraft() {
    const previous = credentialRef.current;
    if (previous && (!previous.draftExpiresAt || new Date(previous.draftExpiresAt).getTime() > Date.now())) return;
    setWebhookBusy(true);
    setWebhookError(null);
    // Reuse the request even across StrictMode effect replay or repeated selection.
    const request = draftRequest.current ?? api<WebhookCredential>('/schedules/webhook-credentials', { method: 'POST' });
    draftRequest.current = request;
    try {
      const draft = await request;
      credentialRef.current = draft;
      setCredential(draft);
      setShowUrl(false);
      setCopied(false);
    } catch {
      setWebhookError('Could not generate a draft URL. Retry generation; no task has been triggered.');
    } finally {
      if (draftRequest.current === request) draftRequest.current = null;
      setWebhookBusy(false);
    }
  }

  // Automatic first generation is safe under StrictMode: ensureDraft shares one promise.
  useEffect(() => {
    if (form.scheduleType === 'inbound_webhook' && !existingWebhook) void ensureDraft();
  }, [form.scheduleType, existingWebhook]);

  async function manageWebhook(action: 'rotate' | 'revoke') {
    if (!task || webhookBusy) return;
    if (!window.confirm(action === 'rotate'
      ? 'Rotate webhook URL? The old URL stops immediately. Copy the new secret URL before closing. This will not run the task.'
      : 'Revoke webhook URL? The current URL stops immediately. This will not run the task.')) return;
    setWebhookBusy(true);
    setWebhookError(null);
    try {
      if (action === 'rotate') {
        const next = await api<WebhookCredential>(`/schedules/${task.id}/webhook/rotate`, { method: 'POST' });
        credentialRef.current = next;
        setCredential(next);
        setWebhookStatus({ id: next.id, active: true, revoked: false, enabled: webhookStatus?.enabled ?? task.enabled });
      } else {
        await api<{ revoked: true }>(`/schedules/${task.id}/webhook`, { method: 'DELETE' });
        credentialRef.current = null;
        setCredential(null);
        setWebhookStatus((previous) => previous ? { ...previous, active: false, revoked: true } : { id: '', active: false, revoked: true, enabled: task.enabled });
      }
      setShowUrl(false);
      setCopied(false);
    } catch {
      setWebhookError('Webhook change could not be verified. Reopen the editor to check status before retrying.');
    } finally {
      setWebhookBusy(false);
    }
  }

  async function copyUrl() {
    if (!credential || expired) return;
    try {
      await navigator.clipboard.writeText(credential.url);
      setCopied(true);
    } catch {
      setWebhookError('Clipboard unavailable. Use Show URL and copy it manually.');
    }
  }

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [onClose]);

  useEffect(() => {
    setForm(task ? {
      ...EMPTY_FORM,
      name: task.name,
      description: task.description || '',
      prompt: task.prompt,
      agentId: task.agentId,
      conversationId: task.conversationId || '',
      lettaConnectionId: task.lettaConnectionId,
      scheduleType: task.scheduleType,
      frequency: task.scheduleType === 'recurring' ? frequencyFromCron(task.cronExpression) : 'daily',
      runAt: task.scheduleType === 'one_off' && task.cronExpression ? toLocalDateTime(task.cronExpression) : defaultRunAtLocal(),
      cronExpression: task.cronExpression,
      timezone: task.timezone || 'UTC',
      enabled: task.enabled,
      processingMode:task.processingMode??'direct',
      executionTarget: task.executionTarget ?? 'server',
      flowRevision:task.flowRevision,
      jevConfig:task.jevConfig,
    } : { ...EMPTY_FORM, scheduleType: initialScheduleType, runAt: defaultRunAtLocal() });
    setError(null);
    setJevDraft(undefined);
    setValidationErrors([]);
  }, [task, initialScheduleType]);

  const cronPreview = useMemo(() => {
    try { return buildCronExpression(form); } catch { return ''; }
  }, [form]);

  function set<K extends keyof ScheduleForm>(key: K, value: ScheduleForm[K]) {
    setForm((previous) => ({ ...previous, [key]: value,...(key==='scheduleType'&&value!=='inbound_webhook'?{processingMode:'direct' as const}:{}) }));
    setValidationErrors([]);
  }

  function handleAgentChange(agentId: string) {
    setForm((previous) => ({ ...previous, agentId, conversationId: '' }));
    setValidationErrors([]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const errors: string[] = [];
    if (!form.name.trim()) errors.push('Task name is required.');
    else if (form.name.trim().length > 255) errors.push('Task name must be 255 characters or fewer.');
    if (!isJev) {
    if (!form.prompt.trim()) errors.push('Prompt is required.');
    if (!form.agentId) errors.push('Select an agent.');
    else if (!agents.some((agent) => agent.id === form.agentId)) errors.push('Select an available agent.');
    if (form.conversationId.length > 255) errors.push('Conversation ID must be 255 characters or fewer.');
    }
    if (form.scheduleType === 'one_off') {
      if (!validDateTime(form.runAt)) errors.push('Choose a valid run date and time.');
      else if (mode === 'create' && new Date(form.runAt).getTime() <= Date.now()) errors.push('One-off run time must be in the future.');
    } else if (form.scheduleType === 'recurring' && form.frequency === 'custom' && !isValidCronExpression(form.cronExpression)) {
      errors.push('Enter a valid five-field cron expression.');
    } else if (form.scheduleType === 'recurring' && !cronPreview) {
      errors.push('Schedule time is invalid.');
    }
    if (form.scheduleType !== 'inbound_webhook' && !form.timezone) errors.push('Select a timezone.');
    if (form.scheduleType === 'inbound_webhook' && !existingWebhook && (!credential || expired || webhookBusy)) {
      errors.push('Generate an unexpired webhook URL before saving.');
    }
    if(form.scheduleType==='inbound_webhook'&&form.processingMode==='jev'){
      if(!jevStatus||typeof jevStatus.configured!=='boolean'||typeof jevStatus.enabled!=='boolean'||typeof jevStatus.allowed!=='boolean'||jevStatus.verified!==false)errors.push('The backend JEV configuration contract is unavailable. Direct mode remains usable; no JEV draft will be silently downgraded.');
      if(jevLoading||!jevValid)errors.push('Load and validate the JEV definition before saving.');
      try{if(parseJevConfig(JSON.stringify(form.jevConfig)).schemaVersion !== 2) throw Error('Upgrade required');}catch{errors.push('A valid schema version 2 JEV configuration is required.');}
      if(form.enabled&&!canEnableJev(jevStatus))errors.push('JEV is disabled or missing its key in Organization settings. Ask an organization admin or save a disabled draft; Direct mode remains available.');
    }
    if(existingWebhook&&(jevLoading||definitionUnavailable))errors.push('Wait for the saved definition or close and reload the schedule before saving.');
    setValidationErrors(errors);
    if (errors.length) return;

    setSaving(true);
    setError(null);
    try {
      await onSave({ ...form, cronExpression: cronPreview,
        webhookCredentialId: form.scheduleType === 'inbound_webhook' && !existingWebhook ? credential?.id : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save schedule');
    } finally {
      setSaving(false);
    }
  }

  return createPortal((
    <div
      className="channelDrawerBackdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form className="channelDrawer scheduleDrawer" role="dialog" aria-modal="true" aria-labelledby="scheduleDrawerTitle" onSubmit={submit} noValidate>
        <div className="modalHeader">
          <div><h2 id="scheduleDrawerTitle">{mode === 'edit' ? 'Edit scheduled task' : 'New scheduled task'}</h2><p>Server schedules run from Vera even when Cowork desktop is closed.</p></div>
          <button className="iconButton" type="button" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="modalBody form">
          {error ? <p className="message error">{error}</p> : null}
          <FormValidationSummary errors={validationErrors} title="Fix these schedule details" />
          <div className="segmentedControl scheduleTypeSegments" aria-label="Schedule type">
            <button type="button" className={form.scheduleType==='recurring'?'activeSegment':''} onClick={()=>set('scheduleType','recurring')}>Recurring</button>
            <button type="button" className={form.scheduleType==='one_off'?'activeSegment':''} onClick={()=>set('scheduleType','one_off')}>One-off</button>
            <button type="button" className={form.scheduleType==='inbound_webhook'?'activeSegment':''} onClick={()=>set('scheduleType','inbound_webhook')}>Inbound webhook</button>
          </div>
          {form.scheduleType !== 'inbound_webhook' ? <label>Runs on<select value={form.executionTarget} onChange={event => set('executionTarget', event.target.value === 'cowork' ? 'cowork' : 'server')}><option value="server">Server</option><option value="cowork">This computer (Cowork)</option></select><span className="fieldHint">{form.executionTarget === 'cowork' ? 'Cowork must be open and signed into this workspace when the schedule runs.' : 'Runs even when Cowork is closed.'}</span></label> : null}
          {form.scheduleType==='inbound_webhook'?<label>Processing mode<select aria-label="Webhook processing mode" value={form.processingMode??'direct'} disabled={saving||jevLoading} onChange={event=>set('processingMode',event.target.value as 'direct'|'jev')}><option value="direct">Direct webhook → Letta</option><option value="jev">Webhook → JEV → route agent / Skip / Review</option></select></label>:null}
          <div className="twoCols"><label>Name<input value={form.name} placeholder="Daily summary" maxLength={255} required aria-invalid={validationErrors.length > 0 && !form.name.trim()} onChange={(event) => set('name', event.target.value)} /></label><label>Description<input value={form.description} placeholder="Optional" onChange={(event) => set('description', event.target.value)} /></label></div>
          {!isJev?<><label>Prompt<textarea aria-label="Prompt" value={form.prompt} placeholder="What should the agent do on this schedule?" required aria-invalid={validationErrors.length > 0 && !form.prompt.trim()} onChange={(event) => set('prompt', event.target.value)} /></label>
          <AgentConversationSelect agents={agents} agentId={form.agentId} conversationId={form.conversationId} required invalid={validationErrors.length > 0 && !form.agentId} newConversationLabel={form.scheduleType === 'inbound_webhook' ? 'New conversation for every run' : 'New conversation'} hint={form.scheduleType === 'inbound_webhook' ? 'Choose New to create a fresh conversation for every webhook execution, or select an existing conversation to reuse it.' : 'New clears the saved conversation selection. After the next successful run its conversation is reused. This does not cancel previous work or create a fresh conversation every run.'} onAgentChange={handleAgentChange} onConversationChange={(conversationId) => set('conversationId', conversationId)} /></>:null}
          {form.scheduleType === 'inbound_webhook' ? (
            <section className="webhookDetails" aria-label="Inbound webhook settings">
              {isJev?(jevLoading?<p role="status">Loading private JEV configuration…</p>:definitionUnavailable?<p role="alert">Reload the saved definition before editing routes.</p>:<div><JevFlowEditor key={task?.id??'new'} taskId={task?.id} value={form.jevConfig??undefined} agents={agents} legacyTarget={{prompt:form.prompt,agentId:form.agentId,conversationId:form.conversationId,lettaConnectionId:form.lettaConnectionId}} initialDraft={jevDraft} onDraftChange={setJevDraft} status={jevStatus} disabled={saving} onValidated={config=>set('jevConfig',config)} onValidityChange={setJevValid}/><p className="fieldHint">Enabled JEV events send mapped data to TypeSafe and may use credits.</p></div>):null}
              <div className="webhookEndpointHeading">Webhook endpoint<ScheduleInfo label="About webhook security">Anyone with the secret URL can trigger this workflow; GET link scanners can trigger it too. Prefer POST and keep the URL out of logs, analytics and public documents. The server binds it to your owner/organization, uses fresh owner-scoped credentials, and treats query/body content as untrusted data. Payloads cannot override the saved identity, target or permissions. Use an Idempotency-Key for retries.</ScheduleInfo></div>
              <p className="fieldHint">Secret URL — keep private. Prefer POST.</p>
              {existingWebhook ? <p role="status">URL: •••••••• · {webhookStatus ? webhookStatus.revoked ? 'Revoked — public trigger disabled' : !webhookStatus.enabled ? 'Paused — public trigger disabled' : webhookStatus.active ? 'Active' : 'Inactive — public trigger disabled' : 'Status not loaded'}. Existing raw URLs cannot be retrieved; rotate if lost. Pause/enabled changes apply on Save.</p> : <p>Draft is inactive until Save and expires after 1 hour. Copy/store the URL now; it cannot be retrieved after closing. Switching tabs preserves this draft.</p>}
              {webhookError ? <p className="message error" role="alert">{webhookError}</p> : null}
              {webhookBusy ? <p role="status">Updating webhook…</p> : null}
              {credential ? <>
                <p role="status">{expired ? 'Draft expired. Generate a new URL before saving.' : credential.draftExpiresAt ? `Inactive draft · expires ${new Date(credential.draftExpiresAt).toLocaleString()}` : 'New active URL — copy/store it now.'}</p>
                <label>Secret webhook URL<input className="webhookSecret" type={showUrl ? 'text' : 'password'} value={credential.url} readOnly autoComplete="off" spellCheck={false} /></label>
                <div className="buttonRow"><button type="button" className="secondaryButton" onClick={() => setShowUrl((value) => !value)}>{showUrl ? 'Hide URL' : 'Show URL'}</button><button type="button" className="secondaryButton" disabled={expired || webhookBusy} onClick={copyUrl}>{copied ? 'Copied' : 'Copy URL'}</button></div>
              </> : null}
              {!existingWebhook && (!credential || expired) ? <button type="button" className="secondaryButton" disabled={webhookBusy} onClick={() => void ensureDraft()}>Generate draft URL</button> : null}
              {existingWebhook ? <div className="buttonRow"><button type="button" className="secondaryButton" disabled={webhookBusy || !webhookStatus} onClick={() => void manageWebhook('rotate')}>Rotate URL</button><button type="button" className="dangerButton" disabled={webhookBusy || !webhookStatus || webhookStatus.revoked} onClick={() => void manageWebhook('revoke')}>Revoke URL</button></div> : null}
              <details className="jevDisclosure webhookExamples"><summary>Request examples</summary><p className="fieldHint">Replace the URL placeholder locally. Never use your login token.</p>
              <pre className="webhookExample">{'# Recommended POST (use a fresh event ID; reuse it only on retry)\ncurl -X POST "$WEBHOOK_URL" -H "Content-Type: application/json" -H "Idempotency-Key: event-123" -d \'{"event":"updated"}\'\n# GET query data (beware link scanners)\ncurl "$WEBHOOK_URL&event=updated" -H "Idempotency-Key: event-124"'}</pre></details>
            </section>
          ) : form.scheduleType === 'one_off' ? (
            <label>Run at<input type="datetime-local" value={form.runAt} required aria-invalid={validationErrors.length > 0 && !validDateTime(form.runAt)} onChange={(event) => set('runAt', event.target.value)} /></label>
          ) : (
            <>
              <div className="twoCols"><label>Frequency<select value={form.frequency} onChange={(event) => set('frequency', event.target.value as ScheduleForm['frequency'])}><option value="every_5_minutes">Every 5 minutes</option><option value="every_10_minutes">Every 10 minutes</option><option value="every_15_minutes">Every 15 minutes</option><option value="every_30_minutes">Every 30 minutes</option><option value="hourly">Hourly</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="custom">Custom cron</option></select></label><label>Timezone<select value={form.timezone} onChange={(event) => set('timezone', event.target.value)}>{TIMEZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}</select></label></div>
              {form.frequency === 'daily' || form.frequency === 'weekly' || form.frequency === 'monthly' ? <label>Time<input type="time" value={form.time} onChange={(event) => set('time', event.target.value)} /></label> : null}
              {form.frequency === 'weekly' ? <label>Day of week<select value={form.dayOfWeek} onChange={(event) => set('dayOfWeek', event.target.value)}>{DAYS_OF_WEEK.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}</select></label> : null}
              {form.frequency === 'custom' ? <label>Cron expression<input value={form.cronExpression} placeholder="0 9 * * *" maxLength={100} required aria-invalid={validationErrors.length > 0 && !isValidCronExpression(form.cronExpression)} onChange={(event) => set('cronExpression', event.target.value)} /></label> : null}
            </>
          )}
          <label className="checkboxLabel"><input type="checkbox" checked={form.enabled} onChange={(event) => set('enabled', event.target.checked)} /> Enabled</label>
          {form.scheduleType !== 'inbound_webhook' ? <p className="fieldHint">Saved schedule value: <code>{cronPreview || 'Invalid'}</code></p> : <p className="fieldHint">Triggered by inbound request; no cron, timezone, or next run time.</p>}
        </div>
        <div className="modalFooter"><button className="secondaryButton" type="button" onClick={onClose} disabled={saving}>Cancel</button><button className="primarySmall" type="submit" disabled={saving || webhookBusy || (isJev && (jevLoading || !jevValid || definitionUnavailable)) || (form.scheduleType === 'inbound_webhook' && !existingWebhook && (!credential || expired))}>{saving ? 'Saving…' : 'Save schedule'}</button></div>
      </form>
    </div>
  ), portal);
}

function toLocalDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return defaultRunAtLocal();
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}
