import { createRoot } from 'react-dom/client';
import '../../src/ui/index.css';
import { SettingsWorkspace } from '../../src/ui/features/settings/components/SettingsWorkspace';
import { InnerPageLayout } from '../../src/ui/features/layout/components/InnerPageLayout';
import { VeraWorkspace } from '../../src/ui/features/vera-workspace/VeraWorkspace';

const owned = 'b0000000-0000-4000-8000-000000000001';
const shared = 'b0000000-0000-4000-8000-000000000002';
const inbound = 'b0000000-0000-4000-8000-000000000003';
const local = 'b0000000-0000-4000-8000-000000000004';
const delivery = 'b0000000-0000-4000-8000-000000000005';
const run = 'b0000000-0000-4000-8000-000000000006';
const draft = 'b0000000-0000-4000-8000-000000000007';
const connectedMail = 'b0000000-0000-4000-8000-000000000008';
const sharedMail = 'b0000000-0000-4000-8000-000000000009';
const agent = { id: 'agent-fixture', name: 'Fixture assistant' };
const now = new Date().toISOString();
const task = { id: inbound, name: 'Fixture inbound', scheduleType: 'inbound_webhook', executionTarget: 'server', processingMode: 'jev', agentId: agent.id, cronExpression: '', enabled: true };
const localTask = { ...task, id: local, name: 'Fixture local', scheduleType: 'recurring', executionTarget: 'cowork', processingMode: 'direct', cronExpression: '0 9 * * *', prompt: 'Fixture prompt', timezone: 'UTC', lastRunAt: now, nextRunAt: new Date(Date.now()+3600000).toISOString() };
const add = (value: unknown) => ({ ok: true, value });
const calls: { method: string; path: string; body?: unknown }[] = [];
const globals = window as unknown as { electron: Partial<Window['electron']>; parityCalls: typeof calls };
globals.parityCalls = calls;
globals.electron = {
  veraWorkspaceScope: async (user, org) => {
    if (user !== 'fixture-user' || org !== 'fixture-org') throw Error('Wrong identity');
    return 'fixture-session';
  },
  veraWorkspaceConnectZoho: async (session, channelId, mailboxEmail) => {
    if (session !== 'fixture-session') throw Error('Wrong session');
    calls.push({ method: 'OPEN', path: 'zoho', body: { channelId, mailboxEmail } });
  },
  veraWorkspaceRequest: async (session, method, path, json) => {
    if (session !== 'fixture-session') return { ok: false, status: 401, message: 'Wrong session' };
    calls.push({method, path, body: json ? JSON.parse(json) : undefined});
    const url = new URL(path, 'https://fixture.invalid');
    if (url.pathname === '/letta/agents') return add([agent]);
    if (url.pathname === '/channels/accessible') return add([
      {id: owned, name: 'Fixture Discord', provider: 'discord', config: {defaultAgentId:agent.id}, hasCredentials: true, access: {owner:true}},
      {id: shared, name: 'Shared Telegram', provider: 'telegram', config: {defaultAgentId:agent.id}, access: {owner:false,permission:'read'}},
      {id: draft, name: 'Fixture mail', provider: 'email', config: {}, hasCredentials: false, access: {owner:true}},
      {id: connectedMail, name: 'Other connected mailbox', provider: 'email', config: {}, hasCredentials: true, access: {owner:true}},
      {id: sharedMail, name: 'Shared Zoho mailbox', provider: 'email', config: {}, hasCredentials: true, access: {owner:false,permission:'read'}},
    ]);
    if (url.pathname === '/channels/runtime/status') return add({channels:[{channelId:owned,status:'connected'}]});
    if (url.pathname === `/channels/${connectedMail}/credentials`) return add({ channelId: connectedMail, email: 'connected@example.invalid', hasCredentials: true });
    if (['/channels/organization','/users/organization','/channels/whatsapp-business/senders','/letta/connections','/letta/conversations',`/channels/${owned}/shares`].includes(url.pathname)) return add([]);
    if (url.pathname === '/schedules' && method === 'GET') {
      const type = url.searchParams.get('scheduleType');
      const items = type === 'inbound_webhook' ? [task] : type === 'recurring' ? [localTask] : [];
      return add({ items, total: items.length, totalPages: 1 });
    }
    if (url.pathname === '/schedules' && method === 'POST') return add({id: draft});
    if (url.pathname === '/schedules/jev/status') return add({available: true});
    if (url.pathname === `/schedules/${inbound}/history`) return add({kind:'webhook', limit:20, nextCursor:null, hasMore:false,
      deliveries:[{id:delivery,status:'completed',method:'POST',createdAt:now,completedAt:now,runId:run,reason:null,processingMode:'jev',flowOutcome:'run'}],
      runs:[{id:run,taskId:inbound,status:'completed',startedAt:now,completedAt:now,output:'Synthetic result',error:null,conversationId:null,createdAt:now}],
    });
    if (url.pathname === `/schedules/${local}/run-now`) return add({status:'completed'});
    if (url.pathname === `/schedules/${local}/history`) return add({kind:'schedule', limit:20, nextCursor:null, hasMore:false,runs:[]});
    if (url.pathname === '/schedules/webhook-credentials') return add({id:draft,url:'https://fixture.invalid/private-marker',active:false,draftExpiresAt:new Date(Date.now()+3600000).toISOString()});
    return {ok:false,status:404,message:'Unexpected fixture request'};
  },
};

const isChannelPage = new URLSearchParams(location.search).has('channels');
createRoot(document.getElementById('root')!).render(
  <SettingsWorkspace activeSection={isChannelPage ? 'communication' : 'schedules'} onSectionChange={() => undefined} onClose={() => undefined}>
    <InnerPageLayout title={isChannelPage ? 'Messaging channels' : 'Automations'} contentWidthClassName="max-w-none" onClose={() => undefined}>
      <VeraWorkspace mode={isChannelPage ? 'channels' : 'schedules'} user={{ id:'fixture-user', email:'fixture@example.invalid', organizationId:'fixture-org',role:'member' }} />
    </InnerPageLayout>
  </SettingsWorkspace>,
);
