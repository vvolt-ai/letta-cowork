// Explicit integration fixture: installed CLI/SDK + synthetic agent + local Git.
// No real account, memory repository, model or business-system requests.
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {DesktopSdkSession} from '../dist-electron/libs/runner/sdk/session.js';
import {startDesktopAppServer} from '../dist-electron/services/letta-runtime/native-host.js';
const exec=promisify(execFile),root=await fs.mkdtemp(join(tmpdir(),'native-memory-integration-'));
const A='agent-11111111-1111-4111-8111-111111111111',C='conv-22222222-2222-4222-8222-222222222222';
const requests=[],bindings=[];let session;
const memoryUnavailable=process.argv.includes('--memory-unavailable');
const run='run-33333333-3333-4333-8333-333333333333';
const agent={id:A,name:'Synthetic Memory Fixture',agent_type:'letta_v1_agent',system:'Synthetic fixture only.',tags:['git-memory-enabled'],tools:[],memory:{blocks:[]},model:'openai/gpt-4.1',llm_config:{model:'gpt-4.1',model_endpoint_type:'openai',model_endpoint:'https://fixture.invalid',context_window:32000},embedding_config:{embedding_endpoint_type:'openai',embedding_model:'text-embedding-3-small',embedding_dim:1536}};
const gitEnv={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_COUNT:'0',GIT_CONFIG_PARAMETERS:'',GIT_CONFIG_GLOBAL:join(root,'empty-config'),GIT_TERMINAL_PROMPT:'0'};
const git=async(...args)=>exec('git',args,{env:gitEnv,maxBuffer:1024*1024});
const work=join(root,'work'),bare=join(root,'state.git');
await fs.writeFile(join(root,'empty-config'),'');await fs.mkdir(work);
await git('init','-b','main',work);await fs.mkdir(join(work,'system'));
await fs.writeFile(join(work,'system','human.md'),'---\ndescription: Synthetic user preferences\nlimit: 2000\n---\nSYNTHETIC_MEMFS_PROFILE_VERIFIED: prefer concise evidence-backed answers.\n');
await git('-C',work,'add','.');await git('-C',work,'-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','-m','Synthetic memory fixture');await git('clone','--bare',work,bare);await git('-C',bare,'update-server-info');
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://fixture.invalid');requests.push(req.method+' '+url.pathname);
  const json=value=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(value));};
  try{
    const gitPrefix=`/v1/git/${A}/state.git/`;
    if(url.pathname.startsWith(gitPrefix)){
      if(memoryUnavailable){res.writeHead(403).end();return;}
      if(req.method!=='GET'){res.writeHead(405).end();return;}
      const relative=url.pathname.slice(gitPrefix.length);if(relative.includes('..')){res.writeHead(400).end();return;}
      const bytes=await fs.readFile(join(bare,relative));res.writeHead(200,{'content-type':'text/plain'});res.end(bytes);return;
    }
    if(req.method==='GET'&&url.pathname===`/v1/agents/${A}`)return json(agent);
    if(req.method==='GET'&&url.pathname===`/v1/conversations/${C}`)return json({id:C,agent_id:A,model:'openai/gpt-4.1'});
    if(memoryUnavailable && req.method==='POST'&&url.pathname===`/v1/conversations/${C}/messages`){
      for await (const _chunk of req) { /* Discard the synthetic payload. */ }
      res.writeHead(200,{'content-type':'text/event-stream'});
      for(const event of [
        {id:'fixture-after-timeout',message_type:'assistant_message',run_id:run,content:'Chat reached the provider after memory timeout'},
        {message_type:'stop_reason',run_id:run,stop_reason:'end_turn'},
      ])res.write('data: '+JSON.stringify(event)+'\n\n');
      return res.end('data: [DONE]\n\n');
    }
    if(req.method==='GET'&&/\/(?:messages|repositories|archives|sources|tools)$/.test(url.pathname))return json([]);
    if(req.method==='GET'&&url.pathname==='/v1/models')return json([]);
    if(req.method==='GET'&&url.pathname===`/v1/agents/${A}/core-memory/blocks`)return json([]);
    res.writeHead(404,{'content-type':'application/json'}).end('{"error":"Synthetic route unavailable"}');
  }catch{res.writeHead(404).end();}
});
await new Promise(resolveListen=>server.listen(0,'127.0.0.1',resolveListen));
const base=`http://127.0.0.1:${server.address().port}/v1`,controller=new AbortController();
try{
  session=new DesktopSdkSession({agentId:A,conversationId:C,tools:[],scope:{key:randomUUID(),config:{source:'local',baseURL:base,apiKey:'fixture-api-key'},assertCurrent(){},client:{conversations:{retrieve:async()=>({id:C,agent_id:A,model:'openai/gpt-4.1'})}}},inheritedContext:{runtimeEnv:{},signal:controller.signal}},{nativeMemoryWaitMs:memoryUnavailable?1500:undefined,launch:async options=>{const binding=await startDesktopAppServer({...options,profileRoot:join(root,'profiles')});bindings.push(binding);return binding;}});
  const init=await Promise.race([session.initialize(),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('FIXTURE_MEMORY_STARTUP_TIMEOUT')),45000);timer.unref();})]);
  if(memoryUnavailable){
    assert.equal(init.memfsEnabled,false);
    assert.equal(session.memoryAccess,undefined);
    await session.send('Synthetic chat after local checkout timeout.');
    let result;
    for await (const event of session.stream()) if(event.type==='result')result=event;
    assert.equal(result?.success,true);
    assert.equal(requests.filter(value=>value===`POST /v1/conversations/${C}/messages`).length,1);
    assert(requests.some(value=>value.startsWith(`GET /v1/git/${A}/state.git/`)));
    console.log(JSON.stringify({verified:['pinned SDK continued chat after native checkout timeout','no local memory adapter','one synthetic model request']}));
  }else{
    assert.equal(init.memfsEnabled,true);
    const snapshot=await session.memoryAccess.snapshot();assert.equal(snapshot.agentId,A);assert(snapshot.memoryDir.includes(A));
    const profile=await session.memoryAccess.withRead('memory',state=>fs.readFile(join(state.memoryDir,'system','human.md'),'utf8'));
    assert(profile.includes('SYNTHETIC_MEMFS_PROFILE_VERIFIED'));
    await fs.writeFile(join(snapshot.memoryDir,'unpublished-fixture.md'),'Keep this synthetic uncommitted note.');
    await session.abort();for(const binding of bindings)await binding.close();
    assert.equal(await fs.readFile(join(snapshot.memoryDir,'unpublished-fixture.md'),'utf8'),'Keep this synthetic uncommitted note.');
    assert(!requests.some(value=>/^POST .*\/(?:messages|generate)/.test(value)));
    console.log(JSON.stringify({verified:['installed CLI/SDK native memory enabled','real local Git checkout','scoped user profile readable','uncommitted note preserved after host shutdown','zero model/business requests'],requests}));
  }
}catch(error){console.error(JSON.stringify({failure:error.message,requests}));throw error;}
finally{controller.abort();await session?.abort().catch(()=>{});for(const binding of bindings)await binding.close().catch(()=>{});await new Promise(done=>server.close(done));await fs.rm(root,{recursive:true,force:true});}
