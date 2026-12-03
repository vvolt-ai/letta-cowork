// Installed CLI/SDK registration fixture only. Synthetic agent/Git/API, no real
// account/model, memory publication or business writes. Native Read operates only
// on one synthetic local file through the owning permission callback.
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {join} from 'node:path';
import {tmpdir,devNull} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {registerClientTool} from '../dist-electron/services/client-tools/index.js';
import {DesktopSdkSession} from '../dist-electron/libs/runner/sdk/session.js';
import {startDesktopAppServer} from '../dist-electron/services/letta-runtime/native-host.js';
const AUTO=process.argv.includes('--auto');
let customEffects=0;
const unregister=registerClientTool({name:'AutoNativeFixture',description:'Synthetic SDK extra only',parameters:{type:'object',properties:{value:{type:'string'}},required:['value'],additionalProperties:false},run:async args=>{assert.equal(args.value,'fixture');customEffects++;return {output:'SYNTHETIC_COWORK_EXTRA_RESULT_20261203',isError:false};}});
const exec=promisify(execFile),root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'desktop-native-tools-fixture-')));
const A='agent-11111111-1111-4111-8111-111111111111',C='conv-22222222-2222-4222-8222-222222222222',R='run-33333333-3333-4333-8333-333333333333';
const requests=[],bodies=[],patches=[],bindings=[];let session;
const agent={id:A,name:'Synthetic native registration',agent_type:'letta_v1_agent',system:'Synthetic fixture only.',tags:['git-memory-enabled'],tools:[],memory:{blocks:[]},model:'openai/gpt-4.1',llm_config:{model:'gpt-4.1',model_endpoint_type:'openai',model_endpoint:'https://fixture.invalid',context_window:32000},embedding_config:{embedding_endpoint_type:'openai',embedding_model:'text-embedding-3-small',embedding_dim:1536}};
const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HOME:root,USERPROFILE:root,TMPDIR:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_COUNT:'0',GIT_CONFIG_GLOBAL:devNull,GIT_TERMINAL_PROMPT:'0'};
const git=async(...args)=>exec('git',['-c','core.hooksPath='+join(root,'no-hooks'),...args],{env,maxBuffer:1024*1024});
const work=join(root,'work'),bare=join(root,'state.git'),readTarget=join(root,'read-target.txt');
await fs.writeFile(readTarget,'SYNTHETIC_NATIVE_READ_RESULT_20261203\n');
await fs.mkdir(work);await git('init','-b','main',work);await fs.mkdir(join(work,'system'));
await fs.writeFile(join(work,'system','human.md'),'---\ndescription: Synthetic fixture only\nlimit: 1000\n---\nNo real user information.\n');
await git('-C',work,'add','.');await git('-C',work,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Synthetic fixture');await git('clone','--bare',work,bare);await git('-C',bare,'update-server-info');
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://fixture.invalid');requests.push(req.method+' '+url.pathname);
 const json=value=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};
 try{
  const prefix=`/v1/git/${A}/state.git/`;
  if(url.pathname.startsWith(prefix)){
   if(req.method!=='GET'){res.writeHead(405).end();return;}
   const path=url.pathname.slice(prefix.length);if(path.includes('..')){res.writeHead(400).end();return;}
   res.writeHead(200,{'content-type':'text/plain'});res.end(await fs.readFile(join(bare,path)));return;
  }
  if(req.method==='POST'&&url.pathname.endsWith('/messages')){
   let text='';for await(const chunk of req)text+=chunk;bodies.push(JSON.parse(text));
   res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});
   if(bodies.length===1||(AUTO&&bodies.length===2)){
    const nativeExec=AUTO&&bodies.length===1;
    const name=nativeExec?'exec_command':AUTO?(bodies[0].client_tools??[]).find(tool=>tool.name.includes('AutoNativeFixture'))?.name:'Read';
    assert.ok(name,'Supplied SDK extra missing from Auto toolset');
    res.write('data: '+JSON.stringify({id:'fixture-tool-request-'+bodies.length,message_type:'approval_request_message',run_id:R,tool_call:{tool_call_id:'fixture-native-call-'+bodies.length,name,arguments:JSON.stringify(nativeExec?{cmd:"printf '%s\\n' 'SYNTHETIC_NATIVE_AUTO_RESULT_20261203'"}:AUTO?{value:'fixture'}:{file_path:readTarget})}})+'\n\n');
    res.write('data: '+JSON.stringify({message_type:'stop_reason',run_id:R,stop_reason:'requires_approval'})+'\n\n');
   }else{
    res.write('data: '+JSON.stringify({id:'fixture-response',message_type:'assistant_message',run_id:R,content:'Synthetic native read verified'})+'\n\n');
    res.write('data: '+JSON.stringify({message_type:'stop_reason',run_id:R,stop_reason:'end_turn'})+'\n\n');
   }
   res.end('data: [DONE]\n\n');return;
  }
  if(req.method==='PATCH'&&url.pathname===`/v1/agents/${A}`){let text='';for await(const chunk of req)text+=chunk;const patch=JSON.parse(text);patches.push(patch);Object.assign(agent,patch);return json(agent);}
  if(req.method==='GET'&&url.pathname===`/v1/agents/${A}`)return json(agent);
  if(req.method==='GET'&&url.pathname===`/v1/conversations/${C}`)return json({id:C,agent_id:A,model:'openai/gpt-4.1'});
  if(req.method==='GET'&&/\/(?:messages|repositories|archives|sources|tools)$/.test(url.pathname))return json([]);
  if(req.method==='GET'&&url.pathname==='/v1/models')return json([]);
  if(req.method==='GET'&&url.pathname===`/v1/agents/${A}/core-memory/blocks`)return json([]);
  res.writeHead(404,{'content-type':'application/json'}).end('{"error":"Synthetic route unavailable"}');
 }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base=`http://127.0.0.1:${server.address().port}/v1`;let permissions=0;
try{
 session=new DesktopSdkSession({agentId:A,conversationId:C,cwd:work,...(AUTO?{progressiveTools:false,permissionMode:'unrestricted'}:{nativeTools:['Read'],tools:['Read']}),canUseTool:async(name,input)=>{permissions++;assert.equal(name,AUTO?'AutoNativeFixture':'Read');if(!AUTO)assert.equal(input.file_path,readTarget);return {behavior:'allow'};},scope:{key:randomUUID(),config:{source:'local',baseURL:base,apiKey:'fixture-only'},assertCurrent(){},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'openai/gpt-4.1'})}}},inheritedContext:{runtimeEnv:{},signal:new AbortController().signal}},{launch:async options=>{const binding=await startDesktopAppServer({...options,profileRoot:join(root,'profiles')});bindings.push(binding);return binding;}});
 await session.send('Read only the exact synthetic fixture file requested by the fixture model response, then finish.');
 const results=[];for await(const message of session.stream())results.push(message);
 assert.equal(bodies.length,AUTO?3:2);
 const names=(bodies[0].client_tools??[]).map(tool=>tool.name);
 const nativeNames=names.filter(name=>!name.startsWith('cowork_'));
 if(AUTO){assert.ok(JSON.stringify(bodies[1].messages).includes('SYNTHETIC_NATIVE_AUTO_RESULT_20261203'),'Native Auto execution was not automatic');assert.ok(nativeNames.length>0,'Auto did not expose native tools');assert.equal(customEffects,1);assert.ok(!names.some(name=>/^cowork_.*_(Bash|Read|Write|Edit|MultiEdit|Glob|Grep|Task|Agent)_\d+$/.test(name)),'Copied core tool duplicate exposed');}
 else{assert.ok(names.includes('Read'),'Installed native preset did not expose Read: '+names.join(','));assert.ok(names.every(name=>name==='Read'),'Unexpected native tool expansion: '+names.join(','));}
 assert.equal(permissions,1,AUTO?'SDK extra did not pass through Cowork policy':'Native read did not pass through the owning Cowork policy callback');
 assert.ok(JSON.stringify(bodies[AUTO?2:1].messages).includes(AUTO?'SYNTHETIC_COWORK_EXTRA_RESULT_20261203':'SYNTHETIC_NATIVE_READ_RESULT_20261203'),'Native read result did not reach the original synthetic turn');
 assert.ok(!requests.some(path=>/git-receive-pack/.test(path)));
 console.log(JSON.stringify({verified:AUTO?['installed pinned CLI/SDK selected model-appropriate Auto tools','native exec_command ran automatically without a Cowork approval callback','supplied SDK extra executed through scoped Cowork policy','copied core tools not duplicated','no push requested']:['installed pinned CLI/SDK accepts explicit native Read include','exact native model-facing client-tool allowlist','native Read used the Cowork permission callback and read only its synthetic file','no push requested'],nativeTools:nativeNames,suppliedTools:names.length-nativeNames.length,auto:AUTO,modelRequests:bodies.length}));
}catch(error){console.error(JSON.stringify({failure:error.message,requests,messageKeys:Object.keys(bodies[0]??{}),patches:patches.map(p=>({keys:Object.keys(p),tool_names:p.tool_names,tool_ids:p.tool_ids,tools:Array.isArray(p.tools)?p.tools.map(t=>typeof t==='string'?t:t.name):undefined})),toolNames:(bodies[0]?.client_tools??[]).map(t=>t.name)}));throw error;}
finally{unregister();let stopped=true;try{await session?.abort();}catch{stopped=false;}for(const binding of bindings){try{await binding.close();}catch{stopped=false;}}await new Promise(done=>server.close(done));if(stopped)await fs.rm(root,{recursive:true,force:true});else{console.error('Synthetic fixture shutdown unverified; retained scratch directory: '+root);process.exitCode=1;}}
