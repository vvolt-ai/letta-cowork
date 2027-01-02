import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {DesktopSdkSession} from '../dist-electron/libs/runner/sdk/session.js';
import {desktopPoolBoundary} from '../dist-electron/services/letta-runtime/desktop-app-server-pool.js';
import {desktopNativeEnvironment} from '../dist-electron/services/letta-runtime/native-host.js';
import {cliVariants} from './native-memfs-bundles.fixture.mjs';
import {assertNativeMemoryPrepared,verifyNativeMemoryDirectory,waitNativeMemoryDirectory,nativeMemoryAccess} from '../dist-electron/services/letta-runtime/native-memory.js';
const require=createRequire(import.meta.url),safety=require('../scripts/patch-native-memfs-safety.cjs');
const A='agent-11111111-1111-4111-8111-111111111111',C='conv-22222222-2222-4222-8222-222222222222';
async function repo(){const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'cowork-memfs-fixture-')));await fs.mkdir(join(root,'.git'));return root;}
test('lazy native preparation is scoped, once-only, and followed by fresh status proof',async()=>{
 const root=await repo(),expected=join(root,'fresh');let prepared=0,reads=0;
 try{const actual=await waitNativeMemoryDirectory(expected,true,async()=>{reads++;return {memoryDirectory:expected};},new AbortController().signal,async()=>{prepared++;await fs.mkdir(join(expected,'.git'),{recursive:true});});assert.equal(actual,expected);assert.equal(prepared,1);assert.equal(reads,2);}
 finally{await fs.rm(root,{recursive:true,force:true});}
});
test('existing dirty directories are not prepared/resynced and scope mismatches never prepare',async()=>{
 const root=await repo();let prepared=0;const prepare=async()=>{prepared++;};
 try{await fs.writeFile(join(root,'draft.md'),'Unpublished fixture');await waitNativeMemoryDirectory(root,true,async()=>({memoryDirectory:root}),new AbortController().signal,prepare);await assert.rejects(waitNativeMemoryDirectory(join(root,'missing'),true,async()=>({memoryDirectory:'/other-agent'}),new AbortController().signal,prepare),/SCOPE_MISMATCH/);assert.equal(prepared,0);assert.equal(await fs.readFile(join(root,'draft.md'),'utf8'),'Unpublished fixture');}
 finally{await fs.rm(root,{recursive:true,force:true});}
});
test('concurrent leases share one native preparation instead of resyncing a newly populated checkout',async()=>{
 const root=await repo(),expected=join(root,'fresh');let entered,release,prepared=0;
 const started=new Promise(resolve=>{entered=resolve;}),gate=new Promise(resolve=>{release=resolve;});
 const prepare=async()=>{prepared++;entered();await gate;await fs.mkdir(join(expected,'.git'),{recursive:true});};
 try{const a=waitNativeMemoryDirectory(expected,true,async()=>({memoryDirectory:expected}),new AbortController().signal,prepare);await started;const b=waitNativeMemoryDirectory(expected,true,async()=>({memoryDirectory:expected}),new AbortController().signal,prepare);release();await Promise.all([a,b]);assert.equal(prepared,1);}
 finally{release();await fs.rm(root,{recursive:true,force:true});}
});
test('failed preparation is not retried and post-preparation scope changes are rejected',async()=>{
 const root=await repo(),expected=join(root,'fresh');let prepared=0;
 try{await assert.rejects(waitNativeMemoryDirectory(expected,true,async()=>({memoryDirectory:expected}),new AbortController().signal,async()=>{prepared++;throw Error('fixture refusal');}),/fixture refusal/);assert.equal(prepared,1);await assert.rejects(waitNativeMemoryDirectory(expected,true,async()=>({memoryDirectory:prepared===1?expected:'/other-agent'}),new AbortController().signal,async()=>{prepared++;await fs.mkdir(join(expected,'.git'),{recursive:true});}),/SCOPE_MISMATCH/);}
 finally{await fs.rm(root,{recursive:true,force:true});}
});
for(const [enabled,reported] of [[false,'match'],[undefined,'match'],[true,'other'],[true,null]])test('native memory readiness fails closed: '+enabled+'/'+reported,async()=>{
 const root=await repo();try{await assert.rejects(verifyNativeMemoryDirectory(root,reported==='match'?root:reported,enabled),/SDK_MEMFS/);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('memory access reports the verified native primary checkout, not a separate manual cache',async()=>{
 const root=await repo();try{const access=nativeMemoryAccess(A,root,()=>{}),state=await access.snapshot();assert.equal(state.memoryDir,root);assert.equal(state.repositories[0].path,root);assert.equal(state.sharedDiscovery,'unavailable');await assert.rejects(access.withRead('other',async()=>''),/NOT_VISIBLE/);assert.equal(state.capabilities.sync,false);assert.equal(state.capabilities.push,false);assert.equal(access.refresh,undefined);assert.equal(access.push,undefined);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('native MemFS is the default session policy and verified before user input can be sent',async()=>{
 const root=await repo();let options,launch,posts=0;const native={ready:async()=>({agentId:A,conversationId:C}),bootstrapState:async()=>({agentId:A,conversationId:C,memfsEnabled:true}),getDeviceStatus:async()=>({memoryDirectory:root}),send:async()=>{posts++;},close(){},stream:async function*(){}};
 const session=new DesktopSdkSession({agentId:A,conversationId:C,scope:{key:randomUUID(),assertCurrent(){},config:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture'},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'fixture'})}}},inheritedContext:{runtimeEnv:{},signal:new AbortController().signal},tools:[]},{launch:async request=>{launch=request;return{url:'ws://127.0.0.1:1',authToken:'fixture',memoryDirectory:root,close:async()=>{}};},open:async()=>({resumeSession:(_id,input)=>{options=input;return native;},close:async()=>{}})});
 try{const init=await session.initialize();assert.equal(launch.memoryEnabled,true);assert.equal(options.stateless,false);assert.equal(init.memfsEnabled,true);assert.equal(session.runtimeEnv.MEMORY_DIR,root);assert.equal((await session.memoryAccess.snapshot()).memoryDir,root);assert.equal(posts,0);}finally{await session.abort();await fs.rm(root,{recursive:true,force:true});}
});
test('an unanswered native memory preparation times out without blocking the next model send', async () => {
 const root=await repo(),expected=join(root,'missing-checkout'),scopeKey=randomUUID();
 const signal=new AbortController();
 let controls,preparations=0,sent,rejectReply;
 const reply=new Promise((_,reject)=>{rejectReply=reject;});
 // AbortSignal.timeout does not keep Node's event loop alive on its own.
 const keepAlive=setTimeout(()=>{},1000);
 const emit=frame=>controls.incoming(JSON.stringify({runtime:controls.scope,...frame}));
 const run='run-after-memory-timeout';
 const native={
  ready:async()=>({agentId:A,conversationId:C}),getDeviceStatus:async()=>({memoryDirectory:expected}),
  sendCommand:async command=>{assert.equal(command.type,'list_memory');preparations++;return reply;},
  async send(payload,{otid}){
   assert.equal(signal.signal.aborted,false);
   sent=payload;
   controls.outgoing(JSON.stringify({type:'input',runtime:controls.scope,request_id:'fixture-input',payload:{kind:'create_message',messages:[{client_message_id:otid}]}}));
   emit({type:'update_loop_status',loop_status:{active_run_ids:[run],client_message_ids_by_run_id:{[run]:[otid]}}});
  },
  async *stream(){
   emit({type:'turn_finished',turn_id:'fixture-turn',run_id:run,stop_reason:'end_turn'});
   yield {type:'result',success:true,stopReason:'end_turn',conversationId:C,runIds:[run]};
  },close(){},
 };
 const session=new DesktopSdkSession({agentId:A,conversationId:C,tools:[],scope:{key:scopeKey,assertCurrent(){},config:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture'},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'fixture'})}}},inheritedContext:{runtimeEnv:{MEMORY_DIR:'/fixture/unverified'},signal:signal.signal}},{
  nativeMemoryWaitMs:50,
  launch:async()=>({url:'ws://127.0.0.1:1',authToken:'fixture',memoryDirectory:expected,close:async()=>{}}),
  open:async(_binding,value)=>{controls=value;return {resumeSession:()=>native,close:async()=>{}};},
 });
 try {
  const init=await session.initialize();
  assert.equal(init.memfsEnabled,false);
  assert.equal(session.memoryAccess,undefined);
  assert.equal(session.runtimeEnv.MEMORY_DIR,undefined);
  await session.send('Continue after memory setup times out.');
  assert.match(sent,/checkout verification timed out/);
  assert.match(sent,/Continue after memory setup times out/);
  let result;
  for await (const message of session.stream()) if(message.type==='result')result=message;
  assert.equal(result?.success,true);
  assert.equal(preparations,1);
  await assert.rejects(fs.lstat(expected),/ENOENT/);
 } finally {
  clearTimeout(keepAlive);
  rejectReply(Error('Synthetic late SDK rejection'));
  await session.abort();
  await fs.rm(root,{recursive:true,force:true});
 }
});
test('runtime verifies both pinned launcher variants and rejects tampered bytes',async()=>{
 const root=await fs.mkdtemp(join(tmpdir(),'cowork-memfs-launcher-'));const cli=join(root,'letta.js');
 try{await fs.writeFile(join(root,'package.json'),JSON.stringify({version:safety.VERSION}));
 for(const source of Object.values(cliVariants())){const prepared=safety.prepareSource(source,safety.VERSION);await fs.writeFile(cli,prepared);await assertNativeMemoryPrepared(cli);await fs.writeFile(cli,prepared+'unexpected');await assert.rejects(assertNativeMemoryPrepared(cli),/FINGERPRINT/);}
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('memory-on and memory-off hosts have distinct boundaries and the preservation environment is explicit',()=>{
 const request={scopeKey:'scope',agentId:A,conversationId:C,provider:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture'}};
 assert.notEqual(desktopPoolBoundary({...request,memoryEnabled:true}),desktopPoolBoundary({...request,memoryEnabled:false}));
 assert.equal(desktopNativeEnvironment('/fixture','http://127.0.0.1:1','fixture',true).VERA_MANAGED_MEMFS_PRESERVE,'1');assert.equal(desktopNativeEnvironment('/fixture','http://127.0.0.1:1','fixture').VERA_MANAGED_MEMFS_PRESERVE,undefined);
});
test('version-pinned preservation patch leaves refusal marking intact and rejects drift',async()=>{
 const cli=require.resolve('@letta-ai/letta-code'),source=await fs.readFile(cli,'utf8');assert.equal(safety.prepareSource(source,safety.VERSION),source);assert.throws(()=>safety.prepareSource(source+'drift',safety.VERSION),/FINGERPRINT/);assert.throws(()=>safety.prepareSource(source,'0.0.0'),/VERSION/);
 const guard=source.slice(source.indexOf(safety.START)+safety.START.length,source.indexOf(safety.END));let deletions=0,unavailable=false;
 await vm.runInNewContext('(async()=>{'+guard+';markMemoryUnavailable(agentId);})()',{process:{env:{VERA_MANAGED_MEMFS_PRESERVE:'1'}},agentId:A,err:Error('HTTP 403'),removeRefusedCheckout:async()=>{deletions++;},markMemoryUnavailable:()=>{unavailable=true;}});
 assert.equal(deletions,0);assert.equal(unavailable,true);
});
