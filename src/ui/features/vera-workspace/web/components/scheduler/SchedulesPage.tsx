import { ScheduleActions, ScheduleTime } from '../../../ScheduleRow';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWorkspaceApi } from '../../api';
import type { LettaAgent } from '../../types';
import { buildCronExpression, conversationIdForSchedule, scheduleExecutionTarget, type ScheduleForm, type ScheduleRun, type ScheduledTask, type ScheduleType, type WebhookRunAccepted } from './types';
import { ScheduleModal } from './ScheduleModal';
import { jevRootFieldsForSave } from './jev-builder';
import {RunsDrawer} from './RunsDrawer';
export {RunsDrawer} from './RunsDrawer';
import { collectionQueryString, DEFAULT_COLLECTION_QUERY, ServerDataTable, type CollectionQuery, type CollectionResponse, type DataTableColumn } from '../ServerDataTable';

type SchedulesPageProps = { agents: LettaAgent[] };

type SchedulePayload = {
  expectedFlowRevision?:number;
  processingMode?:'direct'|'jev';
  jevConfig?:unknown;
  name: string;
  description?: string;
  prompt: string;
  agentId: string;
  conversationId?: string | null;
  scheduleType: ScheduleType;
  webhookCredentialId?: string;
  lettaConnectionId?: string;
  executionTarget: 'server' | 'cowork';
  cronExpression: string;
  timezone?: string;
  enabled: boolean;
};

export function SchedulesPage({ agents }: SchedulesPageProps) {
  const { api } = useWorkspaceApi();
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ScheduleType>('recurring');
  const [query, setQuery] = useState<CollectionQuery>(DEFAULT_COLLECTION_QUERY);
  const [collectionMeta, setCollectionMeta] = useState({ total: 0, totalPages: 1 });
  const [modalTask, setModalTask] = useState<ScheduledTask | null | undefined>(undefined);
  const [runsTask, setRunsTask] = useState<ScheduledTask | null>(null);
  const [runNotice, setRunNotice] = useState<string | null>(null);
  const [runningId, setRunningId] = useState<string | null>(null);

  const loadRevision = useRef(0);
  const loadTasks = useCallback(async () => {
    const request = ++loadRevision.current;
    setLoading(true);
    setError(null);
    try {
      const result = await api<CollectionResponse<ScheduledTask>>(`/schedules?${collectionQueryString(query, { scheduleType: activeTab })}`);
      if (request !== loadRevision.current) return;
      setTasks(result.items);
      setCollectionMeta({ total: result.total, totalPages: result.totalPages });
    } catch (err) {
      if (request === loadRevision.current) setError(err instanceof Error ? err.message : 'Failed to load schedules');
    } finally {
      if (request === loadRevision.current) setLoading(false);
    }
  }, [activeTab, api, query]);

  const refreshCurrentPage = useRef(loadTasks);
  useEffect(() => {
    refreshCurrentPage.current = loadTasks;
    void loadTasks();
    return () => { loadRevision.current += 1; };
  }, [loadTasks]);

  async function saveSchedule(form: ScheduleForm) {
    const payload: SchedulePayload = {
      processingMode:form.scheduleType==='inbound_webhook'?(form.processingMode??'direct'):'direct',
      jevConfig:form.jevConfig,
      expectedFlowRevision:modalTask?form.flowRevision:undefined,
      name: form.name.trim(),
      description: form.description.trim() || undefined,
      prompt: form.prompt.trim(),
      agentId: form.agentId,
      conversationId: conversationIdForSchedule(form),
      scheduleType: form.scheduleType,
      executionTarget: scheduleExecutionTarget(form.scheduleType, form.executionTarget),
      cronExpression: buildCronExpression(form),
      timezone: form.scheduleType === 'inbound_webhook' ? undefined : form.timezone || 'UTC',
      webhookCredentialId: form.scheduleType === 'inbound_webhook' ? form.webhookCredentialId : undefined,
      lettaConnectionId: form.lettaConnectionId || undefined,
      enabled: form.enabled,
      ...(form.scheduleType==='inbound_webhook'&&form.processingMode==='jev'?jevRootFieldsForSave(form):{}),
    };
    if (modalTask) {
      await api<ScheduledTask>(`/schedules/${modalTask.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    } else {
      await api<ScheduledTask>('/schedules', { method: 'POST', body: JSON.stringify(payload) });
    }
    await refreshCurrentPage.current();
  }

  async function toggleTask(task: ScheduledTask) {
    if(task.processingMode==='jev'&&!task.enabled&&!window.confirm('Enable this JEV flow? Admitted events send mapped data to JEV and can consume credits and execute the configured agent under existing permissions.'))return;
    try {
      await api<ScheduledTask>(`/schedules/${task.id}/toggle`, { method: 'PATCH' });
      await refreshCurrentPage.current();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not update the schedule.'); }
  }

  async function deleteTask(task: ScheduledTask) {
    if (!window.confirm(`Delete schedule "${task.name}"?`)) return;
    try {
      await api<void>(`/schedules/${task.id}`, { method: 'DELETE' });
      await refreshCurrentPage.current();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not delete the schedule.'); }
  }

  async function runNow(task: ScheduledTask) {
    setRunningId(task.id);
    try {
      setRunNotice(null);
      const result = await api<ScheduleRun | WebhookRunAccepted>(`/schedules/${task.id}/run-now`, { method: 'POST' });
      if (task.scheduleType === 'inbound_webhook' && result && 'status' in result && result.status === 'accepted') {
        setRunNotice(`Run accepted asynchronously · delivery ${result.deliveryId}. This is not completion; check delivery and run history.`);
      }
      await refreshCurrentPage.current();
      openRuns(task);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request run.');
    } finally {
      setRunningId(null);
    }
  }

  function openRuns(task: ScheduledTask) {
    setRunsTask(task);
  }

  return (
    <div className="channelsPanel infoPanel schedulesPanel">
      <div className="scheduleToolbar">
        <h2>Schedules</h2>
        <div className="buttonRow"><button className="secondaryButton" onClick={loadTasks} disabled={loading}>Refresh</button><button className="primarySmall" onClick={() => setModalTask(null)}>+ Create</button></div>
      </div>
      {error ? <p className="message error">{error}</p> : null}
      {runNotice ? <p className="helpBox" role="status">{runNotice}</p> : null}
      <div className="pageTabs compactTabs" aria-label="Schedule type">
        <button type="button" aria-pressed={activeTab === 'recurring'} className={activeTab === 'recurring' ? 'activePageTab' : ''} onClick={() => { setActiveTab('recurring'); setQuery((previous) => ({ ...previous, page: 1 })); }}>Recurring</button>
        <button type="button" aria-pressed={activeTab === 'one_off'} className={activeTab === 'one_off' ? 'activePageTab' : ''} onClick={() => { setActiveTab('one_off'); setQuery((previous) => ({ ...previous, page: 1 })); }}>One-off</button>
        <button type="button" aria-pressed={activeTab === 'inbound_webhook'} className={activeTab === 'inbound_webhook' ? 'activePageTab' : ''} onClick={() => { setActiveTab('inbound_webhook'); setQuery((previous) => ({ ...previous, page: 1 })); }}>Inbound webhook</button>
      </div>
      <ServerDataTable rows={tasks} rowKey={(task) => task.id} query={query} total={collectionMeta.total} totalPages={collectionMeta.totalPages} loading={loading} onQueryChange={setQuery} tableClassName="scheduleTable" searchPlaceholder="Search schedules…" emptyMessage={`No ${activeTab === 'recurring' ? 'recurring' : activeTab === 'inbound_webhook' ? 'inbound webhook' : 'one-off'} schedules found.`} columns={[
        { key: 'name', header: 'Name', sortKey: 'name', render: (task) => <><strong>{task.name}</strong>{task.scheduleType==='inbound_webhook'?<span className="statusPill">{task.processingMode==='jev'?'JEV decision flow':'Direct webhook'}</span>:null}<small>{task.description || task.prompt}</small></> },
        { key: 'status', header: 'Status', sortKey: 'status', render: (task) => <span className={task.enabled ? 'statusPill active' : 'statusPill'}>{task.enabled ? 'Active' : 'Paused'}</span> },
        { key: 'schedule', header: 'Schedule', sortKey: 'cronExpression', render: (task) => task.scheduleType === 'inbound_webhook' ? 'Inbound webhook' : task.scheduleType === 'one_off' ? <ScheduleTime value={task.cronExpression} /> : <code>{task.cronExpression}</code> },
        { key: 'nextRun', header: 'Next run', sortKey: 'nextRunAt', render: (task) => task.scheduleType === 'inbound_webhook' ? 'On request' : <ScheduleTime value={task.nextRunAt} /> },
        { key: 'lastRun', header: 'Last run', sortKey: 'lastRunAt', render: (task) => <ScheduleTime value={task.lastRunAt} /> },
        { key: 'runsOn', header: 'Runs on', render: (task) => task.executionTarget === 'cowork' ? 'This computer (Cowork)' : 'Server' },
        { key: 'actions', header: 'Actions', render: (task) => <ScheduleActions task={task} isRunning={runningId === task.id} onRuns={() => openRuns(task)} onRun={() => void runNow(task)} onEdit={() => setModalTask(task)} onToggle={() => void toggleTask(task)} onDelete={() => void deleteTask(task)} /> },
      ] satisfies DataTableColumn<ScheduledTask>[]} />
      {modalTask !== undefined ? <ScheduleModal task={modalTask} initialScheduleType={activeTab} agents={agents} onClose={() => setModalTask(undefined)} onSave={saveSchedule} /> : null}
      {runsTask ? <RunsDrawer key={runsTask.id} task={runsTask} onClose={() => setRunsTask(null)} /> : null}
    </div>
  );
}
