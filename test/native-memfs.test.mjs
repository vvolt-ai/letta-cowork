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
 const root=await repo();try{const access=nativeMemoryAccess(A,root,()=>{}),state=await access.snapshot();assert.equal(state.memoryDir,root);assert.equal(state.repositories[0].path,root);assert.equal(state.sharedDiscovery,'unavailable');await assert.rejects(access.withRead('other',async()=>''),/NOT_VISIBLE/);await assert.rejects(access.refresh(),/NOT_SUPPORTED_BY_ADAPTER/);assert.equal(access.push,undefined);}finally{await fs.rm(root,{recursive:true,force:true});}
});
test('native MemFS is the default session policy and verified before user input can be sent',async()=>{
 const root=await repo();let options,launch,posts=0;const native={ready:async()=>({agentId:A,conversationId:C}),bootstrapState:async()=>({agentId:A,conversationId:C,memfsEnabled:true}),getDeviceStatus:async()=>({memoryDirectory:root}),send:async()=>{posts++;},close(){},stream:async function*(){}};
 const session=new DesktopSdkSession({agentId:A,conversationId:C,scope:{key:randomUUID(),assertCurrent(){},config:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture'},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'fixture'})}}},inheritedContext:{runtimeEnv:{},signal:new AbortController().signal},tools:[]},{launch:async request=>{launch=request;return{url:'ws://127.0.0.1:1',authToken:'fixture',memoryDirectory:root,close:async()=>{}};},open:async()=>({resumeSession:(_id,input)=>{options=input;return native;},close:async()=>{}})});
 try{const init=await session.initialize();assert.equal(launch.memoryEnabled,true);assert.equal(options.stateless,false);assert.equal(init.memfsEnabled,true);assert.equal(session.runtimeEnv.MEMORY_DIR,root);assert.equal((await session.memoryAccess.snapshot()).memoryDir,root);assert.equal(posts,0);}finally{await session.abort();await fs.rm(root,{recursive:true,force:true});}
});
test('runtime verifies both pinned launcher variants and rejects tampered bytes',async()=>{
 const root=await fs.mkdtemp(join(tmpdir(),'cowork-memfs-launcher-'));const cli=join(root,'letta.js');
 try{await fs.writeFile(join(root,'package.json'),JSON.stringify({version:'0.34.103'}));
  for(const source of Object.values(cliVariants())){const prepared=safety.prepareSource(source,'0.34.103');await fs.writeFile(cli,prepared);await assertNativeMemoryPrepared(cli);await fs.writeFile(cli,prepared+'unexpected');await assert.rejects(assertNativeMemoryPrepared(cli),/FINGERPRINT/);}
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('memory-on and memory-off hosts have distinct boundaries and the preservation environment is explicit',()=>{
 const request={scopeKey:'scope',agentId:A,conversationId:C,provider:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture'}};
 assert.notEqual(desktopPoolBoundary({...request,memoryEnabled:true}),desktopPoolBoundary({...request,memoryEnabled:false}));
 assert.equal(desktopNativeEnvironment('/fixture','http://127.0.0.1:1','fixture',true).VERA_MANAGED_MEMFS_PRESERVE,'1');assert.equal(desktopNativeEnvironment('/fixture','http://127.0.0.1:1','fixture').VERA_MANAGED_MEMFS_PRESERVE,undefined);
});
test('version-pinned preservation patch leaves refusal marking intact and rejects drift',async()=>{
 const cli=require.resolve('@letta-ai/letta-code'),source=await fs.readFile(cli,'utf8');assert.equal(safety.prepareSource(source,'0.34.103'),source);assert.throws(()=>safety.prepareSource(source+'drift','0.34.103'),/FINGERPRINT/);assert.throws(()=>safety.prepareSource(source,'0.0.0'),/VERSION/);
 const guard=source.slice(source.indexOf(safety.START)+safety.START.length,source.indexOf(safety.END));let deletions=0,unavailable=false;
 await vm.runInNewContext('(async()=>{'+guard+';markMemoryUnavailable(agentId);})()',{process:{env:{VERA_MANAGED_MEMFS_PRESERVE:'1'}},agentId:A,err:Error('HTTP 403'),removeRefusedCheckout:async()=>{deletions++;},markMemoryUnavailable:()=>{unavailable=true;}});
 assert.equal(deletions,0);assert.equal(unavailable,true);
});
