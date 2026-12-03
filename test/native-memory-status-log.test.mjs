import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DesktopSdkSession} from '../dist-electron/libs/runner/sdk/session.js';

const A='agent-11111111-1111-4111-8111-111111111111';
async function fixture(disabled,readStatus,use){
 const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'native-status-log-fixture-'))),C='conv-'+randomUUID();await fs.mkdir(join(root,'.git'));
 const lines=[];const original=console.info;console.info=(...args)=>{if(String(args[0]).startsWith('[native-memfs-status] '))lines.push(JSON.parse(String(args[0]).slice('[native-memfs-status] '.length)));else original(...args);};
 let reads=0;
 const native={ready:async()=>({agentId:A,conversationId:C}),getDeviceStatus:async()=>readStatus(root,++reads),send:async()=>{},close(){},stream:async function*(){}};
 const session=new DesktopSdkSession({agentId:A,conversationId:C,memoryDisabled:disabled,tools:[],scope:{key:randomUUID(),assertCurrent(){},config:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture-provider-secret-value'},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'fixture'})}}},inheritedContext:{runtimeEnv:{},signal:new AbortController().signal}},{launch:async()=>({url:'ws://127.0.0.1:1',authToken:'fixture-auth-secret-value',memoryDirectory:root,close:async()=>{}}),open:async()=>({resumeSession:()=>native,close:async()=>{}})});
 try{await session.initialize();await use({root,lines,reads});}finally{console.info=original;await session.abort();await fs.rm(root,{recursive:true,force:true});}
}
test('status log comes from the actual SDK getter, whitelists metadata and deduplicates null polls',()=>fixture(false,(root,read)=>({memoryDirectory:read<3?null:root,unknownSecret:'fixture-device-private-value'}),async({root,lines,reads})=>{
 assert.equal(reads,3);assert.equal(lines.length,2);
 assert.equal(lines[0].source,'sdk.getDeviceStatus');assert.equal(lines[0].memoryDirectory,null);assert.equal(lines[0].requestedStateless,false);assert.equal(lines[0].memoryDisabled,false);
 assert.equal(lines[1].memoryDirectory,root);assert.equal(lines[1].directoryMatchesExpected,true);assert.equal(lines[1].sdkStatusQueried,true);
 for(const value of ['fixture-device-private-value','fixture-provider-secret-value','fixture-auth-secret-value'])assert.ok(!JSON.stringify(lines).includes(value));
 assert.equal(lines[1].agentId,undefined);assert.equal(lines[1].conversationId,undefined);assert.equal(lines[1].unknownSecret,undefined);
}));
test('disabled memory logs only requested mode and does not pretend an SDK status was queried',()=>fixture(true,()=>{throw Error('must not query disabled memory');},async({lines,reads})=>{
 assert.equal(reads,0);assert.equal(lines.length,1);assert.equal(lines[0].source,'cowork.session-options');assert.equal(lines[0].requestedStateless,true);assert.equal(lines[0].memoryDisabled,true);assert.equal(lines[0].sdkStatusQueried,false);assert.equal(lines[0].memoryDirectory,undefined);
}));
