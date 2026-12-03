import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {usesNativeAuto} from '../dist-electron/libs/runner/sdk/native-tools.js';
import {getClientToolsForWire} from '../dist-electron/services/client-tools/index.js';
import {DesktopSdkSession} from '../dist-electron/libs/runner/sdk/session.js';

const A='agent-11111111-1111-4111-8111-111111111111';
test('Auto availability is independent of permission mode; explicit grants/budgets remain restricted',()=>{
 for(const permissionMode of [undefined,'unrestricted','standard','acceptEdits','strict'])assert.equal(usesNativeAuto({permissionMode}),true);
 assert.equal(usesNativeAuto({tools:[]}),false);assert.equal(usesNativeAuto({tools:['Read']}),false);assert.equal(usesNativeAuto({maxTurns:25}),false);assert.equal(usesNativeAuto({nativeTools:['Read']}),false);
});
test('Auto custom catalog removes copied native ports without removing Cowork integrations or UI questions',()=>{
 const all=getClientToolsForWire(),extras=getClientToolsForWire({nativeAuto:true}),names=extras.map(t=>t.name);
 for(const name of ['Bash','Read','Write','Edit','MultiEdit','Glob','Grep','LS','ApplyPatch','Task','Agent','TodoWrite','EnterPlanMode','ExitPlanMode','SetWorkingDirectory']){assert.ok(all.some(t=>t.name===name));assert.ok(!names.includes(name),name);}
 for(const name of ['AskUserQuestion','ProjectContext','ProjectMemoryRead','ProjectMemoryWrite','CodeSearch','VeraMcpListTools','VeraMcpCallTool','FileManagerUpload','AgentMemory','Skill'])assert.ok(names.includes(name),name);
 assert.equal(getClientToolsForWire().length,all.length,'Legacy registry was mutated');
});
async function fixture(permissionMode,use){
 const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'desktop-auto-tools-'))),C='conv-'+randomUUID();await fs.mkdir(join(root,'.git'));
 let captured;
 const native={ready:async()=>({agentId:A,conversationId:C}),getDeviceStatus:async()=>({memoryDirectory:root}),send:async()=>{},close(){},stream:async function*(){}};
 const session=new DesktopSdkSession({agentId:A,conversationId:C,permissionMode,scope:{key:randomUUID(),assertCurrent(){},config:{baseURL:'https://fixture.invalid/v1',apiKey:'fixture-only'},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'fixture'})}}},inheritedContext:{runtimeEnv:{},signal:new AbortController().signal},canUseTool:async()=>({behavior:'allow'})},{launch:async()=>({url:'ws://127.0.0.1:1',authToken:'fixture-only',memoryDirectory:root,close:async()=>{}}),open:async()=>({resumeSession:(_id,options)=>{captured=options;return native;},close:async()=>{}})});
 try{await session.initialize();await use({captured,session});}finally{await session.abort();await fs.rm(root,{recursive:true,force:true});}
}
for(const mode of [undefined,'unrestricted','standard','acceptEdits','strict'])test('Auto SDK session preserves permission selection: '+String(mode),()=>fixture(mode,async({captured})=>{
 assert.deepEqual(captured.toolset,{base:'auto'});assert.equal(Object.hasOwn(captured,'allowedTools'),false);assert.equal(Object.hasOwn(captured,'skillSources'),false);assert.equal(captured.permissionMode,mode??'unrestricted');
 assert.equal((await captured.canUseTool('cowork_foreign_Read',{}, {toolCallId:'fixture'})).behavior,'deny');
 assert.equal((await captured.canUseTool('Read',{}, {toolCallId:'before-owned-input'})).behavior,'deny');
}));
