import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const source=fs.readFileSync(new URL('../src/electron/services/scheduler/run-scheduled-prompt.ts',import.meta.url),'utf8');
function load(runLetta){
 const module={exports:{}};
 const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',js)(id=>{assert.equal(id,'../../libs/runner/index.js');return{runLetta};},module,module.exports);
 return module.exports.runScheduledPrompt;
}
const stream=(options,message)=>options.onEvent({type:'stream.message',payload:{sessionId:'fixture',message}});
const status=(options,value,error)=>options.onEvent({type:'session.status',payload:{sessionId:'fixture',status:value,error}});
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};}
async function bounded(promise){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Scheduled adapter never settled')),1000);})]);}finally{clearTimeout(timer);}}
const handle=done=>({sessionId:'conv-fixture',done,abort:()=>{throw Error('Test must never abort/replay work');}});

test('successful SDK result completes headless scheduling without a legacy completed status',async()=>{
 let calls=0;
 const run=load(async options=>{calls++;stream(options,{type:'assistant',id:'message-a',content:'Fixture output'});stream(options,{type:'result',success:true});return handle(Promise.resolve());});
 const result=await bounded(run('agent-fixture',null,'Synthetic no-tools prompt'));
 assert.equal(result.error,null);assert.equal(result.output,'Fixture output');assert.equal(result.conversationId,'conv-fixture');assert.equal(calls,1);
});
test('terminal result does not release scheduler completion before owned runner cleanup',async()=>{
 const drain=deferred();let settled=false;
 const run=load(async options=>{stream(options,{type:'result',success:true});return handle(drain.promise);});
 const pending=run('agent-fixture',null,'Synthetic').then(value=>{settled=true;return value;});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);
 drain.resolve();assert.equal((await bounded(pending)).error,null);
});
test('SDK failed result preserves its actual error without relying on a status event',async()=>{
 const run=load(async options=>{stream(options,{type:'result',success:false,error:'Fixture permission requires human review.'});return handle(Promise.resolve());});
 const result=await bounded(run('agent-fixture',null,'Synthetic'));assert.equal(result.error,'Fixture permission requires human review.');
});
test('legacy error status without a reason does not erase the detailed SDK error',async()=>{
 const run=load(async options=>{stream(options,{type:'result',success:false,errorDetail:'Fixture underlying error'});status(options,'error');return handle(Promise.resolve());});
 assert.equal((await bounded(run('agent-fixture',null,'Synthetic'))).error,'Fixture underlying error');
});
test('legacy completion remains supported and assistant streaming duplicates stay deduplicated',async()=>{
 const run=load(async options=>{stream(options,{type:'assistant_message',id:'one',content:[{text:'Partial'}]});stream(options,{type:'assistant_message',id:'one',content:[{text:'Final'}]});stream(options,{type:'assistant',id:'two',content:'Second'});status(options,'completed');return handle(Promise.resolve());});
 const result=await bounded(run('agent-fixture',null,'Synthetic'));assert.equal(result.error,null);assert.equal(result.output,'Final\n\nSecond');
});
test('runner ending without terminal evidence reports uncertainty rather than hanging or claiming success',async()=>{
 const run=load(async()=>handle(Promise.resolve()));const result=await bounded(run('agent-fixture',null,'Synthetic'));assert.match(result.error,/SCHEDULE_RUN_OUTCOME_UNCONFIRMED/);assert.match(result.error,/before retrying/);
});
test('initialization and cleanup failures retain actual errors, without retrying',async()=>{
 for(const phase of ['init','cleanup']){let calls=0;
 const run=load(async options=>{calls++;if(phase==='init')throw Error('Fixture initialization failed');stream(options,{type:'result',success:true});return handle(Promise.reject(Error('SDK_STOP_NOT_VERIFIED: fixture cleanup failed')));});
 const result=await bounded(run('agent-fixture',null,'Synthetic'));assert.match(result.error,/Fixture initialization failed|SDK_STOP_NOT_VERIFIED/);assert.equal(calls,1);
 }
});
test('a late legacy completed status cannot erase a failed terminal result',async()=>{
 const run=load(async options=>{stream(options,{type:'result',success:false,error:'Fixture failure must remain visible'});status(options,'completed');return handle(Promise.resolve());});assert.equal((await bounded(run('agent-fixture',null,'Synthetic'))).error,'Fixture failure must remain visible');
});
test('cancelled result is not recorded as successful business completion',async()=>{
 const run=load(async options=>{stream(options,{type:'result',success:false,cancelled:true});return handle(Promise.resolve());});const result=await bounded(run('agent-fixture',null,'Synthetic'));assert.match(result.error,/cancelled/);
});
