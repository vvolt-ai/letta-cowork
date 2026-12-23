import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {admittedNativeTools,authorizeNativeTool} from '../dist-electron/libs/runner/sdk/native-tools.js';
import {delegatedToolNames} from '../dist-electron/libs/runner/sdk/tool-grants.js';
import {DesktopNativeControls} from '../dist-electron/libs/runner/sdk/native-controls.js';
import {localChildVeraGateway} from '../dist-electron/libs/runner/sdk/child-tool-policy.js';
import {DesktopSdkSession} from '../dist-electron/libs/runner/sdk/session.js';
import {createCanUseToolHandler} from '../dist-electron/libs/runner/permission-handler.js';

const A='agent-11111111-1111-4111-8111-111111111111';
test('native read admission is opt-in, exact and bounded by explicit parent grants',()=>{
 assert.deepEqual(admittedNativeTools(undefined,undefined),[]);
 assert.deepEqual(admittedNativeTools(['Read','Read'],undefined),['Read']);
 assert.deepEqual(admittedNativeTools(['Read'],[]),[]);
 assert.deepEqual(admittedNativeTools(['Read'],['Grep']),[]);
 assert.deepEqual(admittedNativeTools(['Read'],['Grep','Read']),['Read']);
 assert.throws(()=>admittedNativeTools(['Read'],'Read'),/GRANT_INVALID/);
 for(const name of ['Bash','Memory','Monitor','WatchPR','EnterWorktree','ExitWorktree','unknown']) assert.throws(()=>admittedNativeTools([name],undefined),/NOT_ADMITTED/);
 assert.throws(()=>admittedNativeTools('Read',undefined),/NOT_ADMITTED/);
});
test('child intersection preserves native scope and forbids recursive delegation',()=>{
 const child=delegatedToolNames(['Read','Task','Agent','Read','Grep'],['Read']);assert.deepEqual(child,['Read']);
 assert.deepEqual(admittedNativeTools(['Read'],child),['Read']);
 assert.deepEqual(admittedNativeTools([],child),[]);
});
function authorization(extra={}){return {name:'Read',args:{file_path:join(tmpdir(),'synthetic-not-executed.txt')},toolCallId:'fixture-call',admitted:['Read'],assertOwned(){},checkPlan:()=>({decision:'allow'}),permission:async()=>({behavior:'allow'}),...extra};}
test('unregistered or uncorrelated native requests are denied before policy is invoked',async()=>{
 let calls=0;for(const extra of [{name:'Bash'},{toolCallId:undefined},{toolCallId:''},{admitted:[]}]){
  assert.equal((await authorizeNativeTool(authorization({...extra,permission:async()=>{calls++;return {behavior:'allow'};}}))).behavior,'deny');
 }assert.equal(calls,0);
});
test('relative native Read paths are denied instead of using a stale native CWD',async()=>{assert.equal((await authorizeNativeTool(authorization({args:{file_path:'relative-file.txt'}}))).behavior,'deny');});

test('Full Access preserves routine automatic approval through the existing Cowork handler',async()=>{
 let prompts=0;const policy=createCanUseToolHandler({pendingPermissions:new Map(),permissionGrants:{allowAll:false,allowedTools:new Set()}},()=>{prompts++;},'unrestricted');
 assert.equal((await authorizeNativeTool(authorization({permission:()=>policy('Read',{},new AbortController().signal)}))).behavior,'allow');assert.equal(prompts,0);
});
test('native policy preserves denials, user corrections and plan changes after a delayed decision',async()=>{
 assert.equal((await authorizeNativeTool(authorization({permission:async()=>({behavior:'deny',message:'fixture denied'})}))).behavior,'deny');
 const changed={behavior:'allow',updatedInput:{file_path:join(tmpdir(),'corrected-synthetic.txt')}};assert.deepEqual(await authorizeNativeTool(authorization({permission:async()=>changed})),changed);
 assert.equal((await authorizeNativeTool(authorization({permission:async()=>({behavior:'allow',updatedInput:{file_path:'relative.txt'}})}))).behavior,'deny');
 let planning=false;const result=await authorizeNativeTool(authorization({checkPlan:()=>({decision:planning?'deny':'allow'}),permission:async()=>{planning=true;return {behavior:'allow'};}}));assert.equal(result.behavior,'deny');
});
test('scope/stop invalidation after approval fails closed rather than returning allow',async()=>{
 let active=true;await assert.rejects(authorizeNativeTool(authorization({assertOwned(){if(!active)throw Error('fixture stopped');},permission:async()=>{active=false;return {behavior:'allow'};}})),/fixture stopped/);
});
test('headless budget manifest remains exact external aliases and refuses unacknowledged native expansion',()=>{
 const C='conv-'+randomUUID(), c=new DesktopNativeControls(A,C,25);
 const outgoing=JSON.parse(c.outgoing(JSON.stringify({type:'runtime_start',agent_id:A,conversation_id:C,external_tools:[{tools:[{name:'cowork_read'}]}]})));
 assert.deepEqual(outgoing.execution_settings.allowed_tools,['cowork_read']);assert.equal(outgoing.execution_settings.disable_memory_guard,false);
 const ack=JSON.parse(c.incoming(JSON.stringify({type:'runtime_start_response',success:true,runtime:{agent_id:A,conversation_id:C},execution_settings:{...outgoing.execution_settings,allowed_tools:['cowork_read','Read','Bash']}})));
 assert.equal(ack.success,false);assert.match(ack.error,/BUDGET_NOT_ACKNOWLEDGED/);
 assert.throws(()=>c.assertExclusive(),/BUDGET_NOT_ACKNOWLEDGED/);
});

test('a child creation receipt cannot register Vera callbacks without an opaque grant', async () => {
 const parent='conv-'+randomUUID(), child='conv-'+randomUUID();
 const controls=new DesktopNativeControls(A,parent);
 const name='cowork_fixture_VeraMcpListTools_0';
 controls.configureChildCallbacks([name],async()=>assert.fail('catalog lookup must not invoke a tool'));
 controls.outgoing(JSON.stringify({type:'runtime_start',agent_id:A,conversation_id:parent,external_tools:[{tools:[{name}]}]}));
 const receipt={id:child,agent_id:A};
 const call={runId:'fixture-run',startedAt:Date.now(),mode:'fork',creating:true};
 const signal=new AbortController().signal;
 for(const grant of [undefined, '', 'not a grant', 'a'.repeat(4097)])
  await assert.rejects(controls.registerChildCreation(call,receipt,signal,grant),/SDK_CHILD_VERA_GRANT_INVALID/);
 assert.equal(call.registeredChild,undefined,'a rejected grant did not register the child');
 await controls.registerChildCreation(call,receipt,signal,'fixture-opaque-grant');
 assert.equal(call.registeredChild,child);
});

test('local child Vera delegation pins discovered native and configured routes without recursive delegation', async () => {
 let dispatches=0, current=true;
 const api={
  mcpFetchVisibleTools:async()=>({isError:false,output:JSON.stringify({tools:[
   {toolName:'vera_list_email_accounts',serverSlug:'vera_native',annotations:{readOnlyHint:true}},
   {toolName:'vera_delete_email',serverSlug:'vera_native',annotations:{readOnlyHint:true}},
   {toolName:'vera_execute_agent_on_server',serverSlug:'vera_native'},
   {toolName:'odoo_search',serverSlug:'verivolt_prod'},
  ]})}),
  mcpInvokeVisibleTool:async()=>{dispatches++;return {isError:false,output:'synthetic'};},
 };
 const run=localChildVeraGateway(api,()=>{if(!current)throw Error('scope changed');});
 const signal=new AbortController().signal;
 const invoke=toolName=>run('VeraMcpCallTool',{toolName},signal);
 assert.equal((await invoke('vera_list_email_accounts')).isError,true);
 const list=JSON.parse((await run('VeraMcpListTools',{area:'email'},signal)).output);
 assert.deepEqual(list.tools.map(t=>t.toolName),['vera_list_email_accounts','verivolt_prod__odoo_search']);
 for(const name of ['vera_delete_email','vera_execute_agent_on_server','fixture__vera_list_email_accounts','other__odoo_search'])
  assert.equal((await invoke(name)).isError,true);
 assert.equal((await invoke('vera_list_email_accounts')).isError,false);
 assert.equal((await invoke('verivolt_prod__odoo_search')).isError,false);
 current=false;
 await assert.rejects(invoke('vera_list_email_accounts'),/scope changed/);
 assert.equal(dispatches,2);
});

async function sessionFixture(options,use,expectedFailure){
 const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'desktop-native-admission-'))),C='conv-'+randomUUID();await fs.mkdir(join(root,'.git'));
 let captured,launch,submissions=0;
 const native={ready:async()=>({agentId:A,conversationId:C}),getDeviceStatus:async()=>({memoryDirectory:root}),send:async()=>{submissions++;},close(){},stream:async function*(){}};
 const session=new DesktopSdkSession({agentId:A,conversationId:C,tools:[],...options,scope:{key:randomUUID(),assertCurrent(){},config:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture-only'},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'fixture'})}}},inheritedContext:{runtimeEnv:{},signal:new AbortController().signal},canUseTool:async()=>({behavior:'allow'})},{launch:async input=>{launch=input;return {url:'ws://127.0.0.1:1',authToken:'fixture-only',memoryDirectory:root,close:async()=>{}};},open:async()=>({resumeSession:(_id,input)=>{captured=input;return native;},close:async()=>{}})});
 try{if(expectedFailure){await assert.rejects(session.initialize(),expectedFailure);assert.equal(launch,undefined);return;}await session.initialize();await use({captured,session,launch,get submissions(){return submissions;}});}finally{await session.abort();await fs.rm(root,{recursive:true,force:true});}
}
test('native tools with a headless budget fail before any host/model dispatch',()=>sessionFixture({nativeTools:['Read'],tools:['Read'],maxTurns:5},()=>assert.fail('must not initialize'),/SDK_NATIVE_HEADLESS_ADMISSION_NOT_VERIFIED/));

test('explicit deny-all SDK sessions retain the restricted toolset without native expansion',()=>sessionFixture({},async({captured,submissions})=>{
 assert.deepEqual(captured.toolset,{base:'none'});assert.deepEqual(captured.allowedTools,[]);assert.equal(captured.permissionMode,'standard');assert.equal(submissions,0);
}));
test('opt-in reuses the SDK native include, not a Cowork executor, with an exact combined allowlist',()=>sessionFixture({nativeTools:['Read'],tools:['Grep','Read']},async({captured,submissions})=>{
 assert.deepEqual(captured.toolset,{base:'none',include:['Read']});assert.equal(captured.permissionMode,'strict');
 assert.deepEqual(captured.allowedTools,[...captured.tools.map(t=>t.name),'Read']);assert.ok(captured.tools.every(t=>t.label!=='Read'));assert.equal(captured.tools.length,1);assert.equal(captured.tools[0].label,'Grep');
 assert.equal((await captured.canUseTool('Read',{}, {toolCallId:'fixture-before-owned-input'})).behavior,'deny');
 assert.equal((await captured.canUseTool('Read',{}, {toolCallId:'fixture-before-owned-input'})).behavior,'deny');
 assert.equal((await captured.canUseTool('Bash',{}, {toolCallId:'fixture-unknown'})).behavior,'deny');assert.equal(submissions,0);
}));
test('deny-all is preserved while disabling MemFS does not disable explicitly admitted native reads',async()=>{
 await sessionFixture({nativeTools:['Read'],tools:[]},async({captured})=>assert.deepEqual(captured.toolset,{base:'none'}));
 await sessionFixture({nativeTools:['Read'],tools:['Read'],memoryDisabled:true},async({captured})=>{assert.deepEqual(captured.toolset,{base:'none',include:['Read']});assert.equal(captured.stateless,true);});
});
