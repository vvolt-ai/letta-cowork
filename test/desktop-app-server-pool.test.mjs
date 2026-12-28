import test from 'node:test';
import assert from 'node:assert/strict';
import {DesktopAppServerPool,desktopPoolBoundary} from '../dist-electron/services/letta-runtime/desktop-app-server-pool.js';
import {DesktopNativeControls} from '../dist-electron/libs/runner/sdk/native-controls.js';
import {DesktopSdkSession,desktopSdkScopeKey} from '../dist-electron/libs/runner/sdk/session.js';
import {veraRuntimeActorIdentity} from '../dist-electron/services/letta-runtime/index.js';
const A='agent-11111111-1111-1111-1111-111111111111';
const cid=n=>'conv-22222222-2222-2222-2222-'+String(n).padStart(12,'0');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
function request(n=1,extra={}){const ctrl=new AbortController(),conversationId=cid(n),controls=new DesktopNativeControls(A,conversationId);return{agentId:A,conversationId,cwd:'/fixture/'+n,scopeKey:'fixture-account',provider:{source:'local',baseURL:'https://fixture.invalid/v1',apiKey:'fixture-not-real'},assertCurrent:()=>{},signal:ctrl.signal,controls,authorizeCancellation:(_agent,ids)=>ids.every(id=>controls.ownedRuns.has(id)),ctrl,...extra};}
function submitted(r,run='run-fixture-'+r.conversationId){r.controls.outgoing(JSON.stringify({type:'input',runtime:r.controls.scope,request_id:'reused-local-request',payload:{kind:'create_message',messages:[{client_message_id:r.controls.messageId}]}}));r.controls.incoming(JSON.stringify({type:'update_loop_status',runtime:r.controls.scope,loop_status:{client_message_ids_by_run_id:{[run]:[r.controls.messageId]}}}));return run;}
function hostFixture(){const calls=[],hosts=[];const launch=async options=>{calls.push(options);const state={closed:0,alive:true};hosts.push(state);return{url:'ws://127.0.0.1:'+hosts.length,authToken:'fixture-capability',isAlive:()=>state.alive,close:async()=>{state.closed++;state.alive=false;}};};return{calls,hosts,launch};}

test('secret rotation and removal launch new isolated workers and retire idle older snapshots',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch,2),env={SHIPMENT_TRACKER_TOKEN:'synthetic-first'};
 const first=await pool.acquire(request(1,{runtimeEnv:env}));env.SHIPMENT_TRACKER_TOKEN='synthetic-mutated';
 assert.equal(f.calls[0].runtimeEnv.SHIPMENT_TRACKER_TOKEN,'synthetic-first');assert(Object.isFrozen(f.calls[0].runtimeEnv));await first.release(true);
 const next=await pool.acquire(request(2,{runtimeEnv:{SHIPMENT_TRACKER_TOKEN:'synthetic-rotated'}}));
 assert.equal(f.hosts[0].closed,1);assert.equal(f.calls.length,2);await next.release(true);
 const removed=await pool.acquire(request(3,{runtimeEnv:{}}));assert.equal(f.hosts[1].closed,1);assert.equal(f.calls[2].runtimeEnv.SHIPMENT_TRACKER_TOKEN,undefined);await removed.release(true);await pool.shutdown();
});
test('active older snapshots stay owned and cannot share secrets with a rotated worker',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),first=await pool.acquire(request(1,{runtimeEnv:{KEY:'synthetic-old'}}));
 const next=await pool.acquire(request(2,{runtimeEnv:{KEY:'synthetic-new'}}));assert.notEqual(first.url,next.url);assert.equal(f.hosts[0].closed,0);
 await first.release(true);await next.release(true);await pool.shutdown();
});
test('secret snapshot cannot change during asynchronous native startup',async()=>{
 const gate=deferred(),f=hostFixture(),pool=new DesktopAppServerPool(async options=>{await gate.promise;return f.launch(options);});
 const env={KEY:'synthetic-before'},work=pool.acquire(request(1,{runtimeEnv:env}));env.KEY='synthetic-after';
 await tick();gate.resolve();const lease=await work;assert.equal(f.calls[0].runtimeEnv.KEY,'synthetic-before');await lease.release(true);await pool.shutdown();
});
test('capacity cannot force reuse or termination of an active different-secret worker',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch,1),first=await pool.acquire(request(1,{runtimeEnv:{KEY:'synthetic-old'}}));
 await assert.rejects(pool.acquire(request(2,{runtimeEnv:{KEY:'synthetic-new'}})),/SDK_POOL_CAPACITY/);
 assert.equal(f.hosts[0].closed,0);assert.equal(f.calls.length,1);await first.release(true);await pool.shutdown();
});

test('many concurrent leases share one startup and later turns reuse the idle process',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch);const leases=await Promise.all(Array.from({length:12},(_,i)=>pool.acquire(request(i+1))));assert.equal(f.calls.length,1);assert.equal(new Set(leases.map(l=>l.url)).size,1);await Promise.all(leases.map(l=>l.release(true)));assert.equal(f.hosts[0].closed,0);const next=await pool.acquire(request(1));assert.equal(f.calls.length,1);await next.release(true);await pool.shutdown();assert.equal(f.hosts[0].closed,1);
});
test('a verified idle lease transfers only to an exact fresh turn and rejects old input, runs and Stop', async () => {
 const f=hostFixture(), pool=new DesktopAppServerPool(f.launch), old=request(), lease=await pool.acquire(old);
 const oldRun=submitted(old,'run-first');
 const frame=(controls,type,rest={})=>controls.incoming(JSON.stringify({type,runtime:controls.scope,...rest}));
 frame(old.controls,'update_loop_status',{loop_status:{status:'WAITING_ON_INPUT',active_run_ids:[]}});
 old.controls.confirmSdkTerminal({success:true,stopReason:'end_turn',runIds:[oldRun]},false);
 const next=request(), relay=f.calls[0].authorizeRelayRequest;
 const input=id=>relay('POST',`/v1/conversations/${old.conversationId}/messages`,Buffer.from(JSON.stringify({messages:[{role:'user',otid:id}]})));
 assert.throws(()=>input(old.controls.messageId),/AFTER_TERMINAL/);
 assert.throws(()=>lease.rebindTurn(request(1,{scopeKey:'other-account'})),/WARM_LEASE_UNAVAILABLE/);
 assert.throws(()=>lease.rebindTurn(request(1,{cwd:'/other'})),/WARM_LEASE_UNAVAILABLE/);
 lease.rebindTurn(next);
 next.controls.bindReusedTransport(new Set([oldRun]),old.controls);
 const newRun=submitted(next,'run-second');
 assert.equal(frame(next.controls,'turn_finished',{run_id:oldRun,turn_id:'old-turn',stop_reason:'end_turn'}),null);
 assert.equal(next.controls.hasTerminalProof(),false);
 assert.throws(()=>input(old.controls.messageId),/WARM_RELAY_INPUT_UNCORRELATED/);
 input(next.controls.messageId);
 assert.throws(()=>input(next.controls.messageId),/WARM_RELAY_INPUT_UNCORRELATED/);
 assert.throws(()=>relay('POST',`/v1/runs/${oldRun}/cancel`,Buffer.from('{}')),/UNOWNED_CANCELLATION/);
 relay('POST',`/v1/runs/${newRun}/cancel`,Buffer.from('{}'));
 await lease.release(true);
 await pool.shutdown();
});
test('one cancelled startup waiter cannot kill the neighbour or its shared startup',async()=>{
 const start=deferred(),f=hostFixture(),pool=new DesktopAppServerPool(async o=>{await start.promise;return f.launch(o);});const a=request(1),b=request(2),first=pool.acquire(a),second=pool.acquire(b);await tick();a.ctrl.abort();await assert.rejects(first,/ACQUIRE_CANCELLED/);start.resolve();const lease=await second;assert.equal(f.calls.length,1);assert.equal(f.calls[0].signal.aborted,false);await lease.release(true);await pool.shutdown();
});
test('account, provider path, direct credential, connection and native-memory-off agent policies partition hosts',()=>{
 const r=request(),base=desktopPoolBoundary(r);for(const changed of [request(2,{scopeKey:'different-actor'}),request(2,{provider:{...r.provider,baseURL:'https://fixture.invalid/other/v1'}}),request(2,{provider:{...r.provider,apiKey:'different-fixture'}}),request(2,{provider:{...r.provider,defaultHeaders:{'x-letta-connection-id':'other'}}}),request(2,{agentId:'agent-99999999-9999-9999-9999-999999999999'})])assert.notEqual(desktopPoolBoundary(changed),base);assert.equal(desktopPoolBoundary(request(2)),base);assert(!base.includes('fixture-not-real'));
});
test('Vera token refresh keeps the same boundary but an auth epoch/instance change does not',()=>{
 const r=request();r.provider={...r.provider,source:'vera'};assert.equal(desktopPoolBoundary(r),desktopPoolBoundary({...r,provider:{...r.provider,apiKey:'rotated-fixture-jwt'}}));
 const api={apiBaseUrl:'https://fixture.invalid',currentUser:{id:'fixture-user',organizationId:'fixture-org'},authContextRevision:1,accessToken:'first'};const first=veraRuntimeActorIdentity(api);api.accessToken='second';assert.equal(veraRuntimeActorIdentity(api),first);api.authContextRevision++;assert.notEqual(veraRuntimeActorIdentity(api),first);assert.notEqual(veraRuntimeActorIdentity({...api}),veraRuntimeActorIdentity(api));
});
test('same runtime cannot be controlled across different process boundaries and unknown input remains fenced',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),r=request(),lease=await pool.acquire(r);submitted(r);await assert.rejects(pool.acquire(request(1,{scopeKey:'another-actor'})),/ALREADY_OWNED/);await lease.release(false);await assert.rejects(pool.acquire(request()),/ALREADY_OWNED/);const neighbour=await pool.acquire(request(2));await neighbour.release(true);assert.equal(f.hosts[0].closed,0);await pool.shutdown();await assert.rejects(pool.acquire(request()),/CLOSED/);
});
test('failed client close fences even a runtime that never submitted model input',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),lease=await pool.acquire(request());await lease.release(false,false);await assert.rejects(pool.acquire(request()),/ALREADY_OWNED/);await pool.shutdown();
});
test('relay rejects stopped/unknown model inputs and mixed or foreign cancellation, without harming B',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),a=request(1),b=request(2),la=await pool.acquire(a),lb=await pool.acquire(b);const ra=submitted(a),rb=submitted(b),relay=f.calls[0].authorizeRelayRequest,bytes=x=>Buffer.from(JSON.stringify(x));
 relay('POST','/v1/conversations/'+b.conversationId+'/messages',bytes({}));a.ctrl.abort();assert.throws(()=>relay('POST','/v1/conversations/'+a.conversationId+'/messages',bytes({})));relay('POST','/v1/conversations/'+b.conversationId+'/messages',bytes({}));assert.throws(()=>relay('POST','/v1/agents/'+A+'/messages',bytes({})),/UNVERIFIED/);assert.throws(()=>relay('POST','/v1/agents/'+A+'/messages/cancel',bytes({run_ids:[ra,rb]})),/DENIED/);assert.throws(()=>relay('POST','/v1/runs/run-foreign/cancel',bytes({})),/DENIED/);relay('POST','/v1/agents/'+A+'/messages/cancel',bytes({run_ids:[ra]}));await la.release(true);assert.throws(()=>relay('POST','/v1/agents/'+A+'/messages/cancel',bytes({run_ids:[ra]})),/DENIED/);relay('POST','/v1/runs/'+rb+'/cancel',bytes({}));await lb.release(true);await pool.shutdown();
});
test('native child admission requires a fresh scoped Agent call and does not authorize cancellation', async () => {
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),parent=request(1),child=request(2);
 const lease=await pool.acquire(parent),run=submitted(parent),relay=f.calls[0].authorizeRelayRequest;
 const startedAt=Date.now(),toolCall='owned-agent-call';
 const emit=(frame,runtime=parent.controls.scope)=>parent.controls.incoming(JSON.stringify({runtime,emitted_at:new Date(startedAt).toISOString(),...frame}));
 const start=(runId,toolArgs={title:'Fixture child'},id=toolCall)=>emit({type:'stream_delta',delta:{
  message_type:'client_tool_start',run_id:runId,tool_call_id:id,tool_name:'Agent',tool_args:JSON.stringify(toolArgs),
 }});
 const report=(extra={},runtime=parent.controls.scope)=>emit({type:'update_subagent_state',subagents:[{
  subagent_id:'subagent-fixture',start_time:startedAt,tool_call_id:toolCall,agent_id:A,
  parent_agent_id:A,parent_conversation_id:parent.conversationId,conversation_id:child.conversationId,status:'running',...extra,
 }]},runtime);
 const model=body=>relay('POST',`/v1/conversations/${child.conversationId}/messages`,Buffer.from(JSON.stringify(body??{})));
 try{
  report();
  assert.throws(()=>model({is_subagent:true}),/SDK_POOL_MODEL_SCOPE_UNVERIFIED/);
  start('run-not-owned');report();
  assert.throws(model,/SDK_POOL_MODEL_SCOPE_UNVERIFIED/);
  start(run,{title:'Resume an existing worker',conversation_id:child.conversationId});report();
  assert.throws(model,/SDK_POOL_MODEL_SCOPE_UNVERIFIED/);
  start(run);
  report({start_time:startedAt-1});report({},child.controls.scope);report({parent_conversation_id:child.conversationId});
  assert.throws(model,/SDK_POOL_NATIVE_CHILD_NOT_REGISTERED/);
  emit({type:'stream_delta',delta:{message_type:'client_tool_end',tool_call_id:toolCall,run_id:run,status:'success'}});
  const pending=f.calls[0].awaitRelayScope('POST',`/v1/conversations/${child.conversationId}/messages`,parent.signal);
  let scopeWaitFinished=false;void pending.then(()=>{scopeWaitFinished=true;});
  await tick();
  assert.equal(scopeWaitFinished,false);
  report();
  await pending;
  assert.throws(()=>model({agent_id:'agent-other'}),/SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH/);
  model();
  await assert.rejects(pool.acquire(child),/SDK_RUNTIME_ALREADY_OWNED/);
  assert.throws(()=>relay('POST',`/v1/conversations/${child.conversationId}/cancel`,Buffer.from('{}')),/SDK_UNOWNED_CANCELLATION_DENIED/);
  emit({type:'turn_finished',run_id:run,turn_id:'turn-parent',stop_reason:'end_turn'});
  assert.throws(()=>relay('POST',`/v1/conversations/${parent.conversationId}/messages`,Buffer.from('{}')),/SDK_POOL_MODEL_AFTER_TERMINAL_DENIED/);
  model();
  parent.ctrl.abort();
  assert.throws(model,/abort/i);
  report({status:'completed'});
  await parent.controls.waitForNativeChildren(AbortSignal.timeout(1000));
  assert.throws(model,/SDK_POOL_NATIVE_CHILD_NOT_ACTIVE/);
 }finally{
  await lease.release(true);
  await pool.shutdown();
 }
});

test('isolated native Agent admits only its verified detached conversation', async () => {
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),parent=request(1),child=request(2);
 const lease=await pool.acquire(parent),run=submitted(parent),relay=f.calls[0].authorizeRelayRequest;
 const startedAt=Date.now(),toolCall='owned-isolated-call';
 const emit=(frame,runtime=parent.controls.scope)=>parent.controls.incoming(JSON.stringify({runtime,emitted_at:new Date(startedAt).toISOString(),...frame}));
 const report=(extra={},runtime=parent.controls.scope)=>emit({type:'update_subagent_state',subagents:[{
  launch_tool:'dispatch',subagent_id:'subagent-isolated',start_time:startedAt,tool_call_id:toolCall,agent_id:null,
  parent_agent_id:A,parent_conversation_id:parent.conversationId,conversation_id:child.conversationId,status:'running',...extra,
 }]},runtime);
 const post=(path,body={})=>relay('POST',path,Buffer.from(JSON.stringify(body)));
 const path=`/v1/conversations/${child.conversationId}/messages`;
 try {
  report();
  assert.throws(()=>post(path),/SDK_POOL_MODEL_SCOPE_UNVERIFIED/);
  emit({type:'stream_delta',delta:{message_type:'client_tool_start',run_id:run,tool_call_id:toolCall,tool_name:'Agent',
    tool_args:JSON.stringify({title:'Isolated child',fork_context:false,model:'fixture/lower-tier'}),
  }});
  report({agent_id:A});
  report({agent_id:'agent-foreign'});
  report({agent_id:undefined});
  report({launch_tool:undefined});
  report({parent_agent_id:'agent-foreign'});
  report({start_time:startedAt-1});
  report({},child.controls.scope);
  assert.throws(()=>post(path),/SDK_POOL_NATIVE_CHILD_NOT_REGISTERED/);
  report();
  assert.throws(()=>post(path,{agent_id:A}),/SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH/);
  assert.throws(()=>post(path,{conversation_id:parent.conversationId}),/SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH/);
  assert.throws(()=>post(`/v1/agents/${A}/messages`,{conversation_id:child.conversationId}),/SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH/);
  assert.throws(()=>post(path+'/stream'),/SDK_POOL_NATIVE_CHILD_SCOPE_MISMATCH/);
  assert.throws(()=>post(`/v1/conversations/${child.conversationId}/cancel`),/SDK_UNOWNED_CANCELLATION_DENIED/);
  post(path,{agent_id:null});
  await assert.rejects(pool.acquire(child),/SDK_RUNTIME_ALREADY_OWNED/);
  parent.ctrl.abort();
  assert.throws(()=>post(path),/abort/i);
  report({status:'completed'});
  await parent.controls.waitForNativeChildren(AbortSignal.timeout(1000));
  assert.throws(()=>post(path),/SDK_POOL_NATIVE_CHILD_NOT_ACTIVE/);
 } finally {
  await lease.release(true);
  await pool.shutdown();
 }
});
test('dead process can be replaced for B while A retains its unknown-backend fence',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),a=request(1),la=await pool.acquire(a);submitted(a);f.hosts[0].alive=false;const lb=await pool.acquire(request(2));assert.equal(f.calls.length,2);assert.equal(f.hosts[0].closed,1);await la.release(false);await assert.rejects(pool.acquire(request(1)),/ALREADY_OWNED/);await lb.release(true);await pool.shutdown();
});
test('idle auth-invalid boundary retires before cache capacity is reused',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch,1);let current=true;const lease=await pool.acquire(request(1,{assertCurrent:()=>{if(!current)throw Error('actor changed');}}));await lease.release(true);current=false;const next=await pool.acquire(request(2,{scopeKey:'new-actor'}));assert.equal(f.hosts[0].closed,1);assert.equal(f.calls.length,2);await next.release(true);await pool.shutdown();
});
test('pool teardown cannot terminate a host while another conversation still leases it',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),a=await pool.acquire(request(1)),b=await pool.acquire(request(2));await a.release(true);await assert.rejects(pool.shutdown(),/ACTIVE_LEASES/);assert.equal(f.hosts[0].closed,0);await b.release(true);await pool.shutdown();assert.equal(f.hosts[0].closed,1);
});
test('capacity counts starting hosts and shutdown handles coalesced startup exactly once',async()=>{
 const gate=deferred(),f=hostFixture(),pool=new DesktopAppServerPool(async o=>{await gate.promise;return f.launch(o);},1),first=pool.acquire(request());await tick();await assert.rejects(pool.acquire(request(2,{scopeKey:'other'})),/CAPACITY/);const stop=pool.shutdown();gate.resolve();await assert.rejects(first,/CLOSED/);await stop;assert.equal(f.hosts[0].closed,1);
});
test('a failed tree cleanup is not treated as capacity or boundary release',async()=>{
 let valid=true;const pool=new DesktopAppServerPool(async()=>({url:'ws://fixture',authToken:'fixture',close:async()=>{throw Error('fixture tree proof failed');}}),1);const lease=await pool.acquire(request(1,{assertCurrent:()=>{if(!valid)throw Error('retired');}}));await lease.release(true);valid=false;await assert.rejects(pool.acquire(request(2,{scopeKey:'other'})),/CAPACITY/);await assert.rejects(pool.shutdown(),/SHUTDOWN_UNVERIFIED/);
});
test('direct model routing still fences changed Cowork tool actors while same-actor JWT refresh is stable',()=>{
 const local={source:'local',baseURL:'https://fixture.invalid',apiKey:'fixture-key'},vera={...local,source:'vera'};assert.notEqual(desktopSdkScopeKey(local,'actor-one'),desktopSdkScopeKey(local,'actor-two'));assert.equal(desktopSdkScopeKey(vera,'same-actor'),desktopSdkScopeKey({...vera,apiKey:'rotated-jwt'},'same-actor'));assert.notEqual(desktopSdkScopeKey(local,'same-actor','first'),desktopSdkScopeKey(local,'same-actor','second'));
});
test('a terminal lease cannot admit another model POST before its client closes',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),r=request(),lease=await pool.acquire(r),run=submitted(r);r.controls.incoming(JSON.stringify({type:'turn_finished',runtime:r.controls.scope,run_id:run,turn_id:'fixture-turn',stop_reason:'end_turn'}));assert.throws(()=>f.calls[0].authorizeRelayRequest('POST','/v1/conversations/'+r.conversationId+'/messages',Buffer.from('{}')),/AFTER_TERMINAL/);await lease.release(true);const next=await pool.acquire(request());assert.equal(next.poolReused,true);await next.release(true);await pool.shutdown();
});
test('released model scope stays denied without affecting a new owned turn', async () => {
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),r=request(),lease=await pool.acquire(r);
 submitted(r);
 const relay=f.calls[0].authorizeRelayRequest;
 const model=id=>relay('POST',`/v1/conversations/${id}/messages`,Buffer.from('{}'));
 await lease.release(true);
 assert.throws(()=>model(r.conversationId),/SDK_POOL_MODEL_LEASE_RELEASED/);
 assert.throws(()=>model(cid(2)),/SDK_POOL_MODEL_SCOPE_UNVERIFIED/);
 const next=request(),nextLease=await pool.acquire(next);
 try {
  assert.throws(()=>model(next.conversationId),/SDK_POOL_INPUT_NOT_REGISTERED/);
  submitted(next);
  assert.doesNotThrow(()=>model(next.conversationId));
 }finally{
  await nextLease.release(true);
  await pool.shutdown();
 }
});
test('stale double release cannot unlock a replacement controller',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),first=await pool.acquire(request());await first.release(true);const second=await pool.acquire(request());await first.release(true);await assert.rejects(pool.acquire(request()),/ALREADY_OWNED/);await second.release(true);await pool.shutdown();
});
test('detached turn gets a fresh host without letting the old relay send or cancel, and its neighbor keeps running', async () => {
 const f=hostFixture(), pool=new DesktopAppServerPool(f.launch), a=request(1), b=request(2);
 const la=await pool.acquire(a), lb=await pool.acquire(b);
 const oldRun=submitted(a), neighborRun=submitted(b), before=f.calls[0].authorizeRelayRequest;
 la.detach();
 const next=request(1), lc=await pool.acquire(next), body=Buffer.from('{}'); submitted(next);
 assert.notEqual(lc.url,la.url);
 assert.throws(()=>before('POST','/v1/conversations/'+a.conversationId+'/messages',body),/SCOPE_UNVERIFIED/);
 assert.throws(()=>before('POST','/v1/runs/'+oldRun+'/cancel',body),/CANCELLATION_DENIED/);
 before('POST','/v1/runs/'+neighborRun+'/cancel',body);
 f.calls[1].authorizeRelayRequest('POST','/v1/conversations/'+a.conversationId+'/messages',body);
 assert.equal(f.hosts[0].closed,0);
 await la.release(true);
 await assert.rejects(pool.acquire(request(1)),/ALREADY_OWNED/);
 await lb.release(true); await lc.release(true); await pool.shutdown();
});
test('a detached host closing slowly does not hold up the next explicit Send', { timeout: 1500 }, async () => {
 const f=hostFixture(), closing=deferred();
 const pool=new DesktopAppServerPool(async options=>{
   const host=await f.launch(options);
   return f.calls.length===1 ? {...host, close:async()=>{await closing.promise; await host.close();}} : host;
 });
 const old=await pool.acquire(request());
 old.detach();
 try {
   const next=await pool.acquire(request());
   assert.notEqual(next.url,old.url);
   assert.equal(f.hosts[0].closed,0);
   await next.release(true);
 } finally { closing.resolve(); await pool.shutdown(); }
});
test('failed cleanup in an unrelated idle boundary does not stop a healthy neighbour',async()=>{
 let oldValid=true,closed=0;const pool=new DesktopAppServerPool(async o=>({url:'ws://fixture',authToken:'fixture',close:async()=>{closed++;if(o.scopeKey==='old')throw Error('old tree unverified');}}));const old=await pool.acquire(request(1,{scopeKey:'old',assertCurrent:()=>{if(!oldValid)throw Error('retired');}}));const healthy=await pool.acquire(request(2,{scopeKey:'healthy'}));await old.release(true);await healthy.release(true);oldValid=false;const next=await pool.acquire(request(3,{scopeKey:'healthy'}));await next.release(true);assert.equal(closed,1);await assert.rejects(pool.shutdown(),/SHUTDOWN_UNVERIFIED/);
});
test('DesktopSdkSession closes its client before releasing the shared runtime lease',async()=>{
 const f=hostFixture(),pool=new DesktopAppServerPool(f.launch),closing=deferred(),r=request(),scope={key:r.scopeKey,config:r.provider,assertCurrent:()=>{},client:{conversations:{retrieve:async()=>({id:cid(1),agent_id:A})}}};let closingStarted=false;
 const session=new DesktopSdkSession({agentId:A,conversationId:cid(1),scope,memoryDisabled:true,inheritedContext:{signal:new AbortController().signal,runtimeEnv:{}},tools:[]},{acquire:o=>pool.acquire(o),open:async()=>({resumeSession:()=>({ready:async()=>({agentId:A,conversationId:cid(1)}),close:()=>{}}),close:async()=>{closingStarted=true;await closing.promise;}})});
 await session.initialize();const stop=session.abort();await tick();assert(closingStarted);await assert.rejects(pool.acquire(request(1)),/ALREADY_OWNED/);closing.resolve();await stop;const next=await pool.acquire(request(1));await next.release(true);assert.equal(f.calls.length,1);await pool.shutdown();
});
