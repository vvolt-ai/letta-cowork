import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir,devNull} from 'node:os';
import {join} from 'node:path';
import {nativeMemoryAccess,readNativeHeadReference,nativeMemoryNotice} from '../dist-electron/services/letta-runtime/native-memory.js';
import {executeAgentMemory} from '../dist-electron/services/memfs/agent-memory-access.js';

const exec=promisify(execFile), A='agent-11111111-1111-4111-8111-111111111111';
async function fixture(use,{commit=true}={}){
 const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'native-memory-status-fixture-')));
 const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,HOME:root,USERPROFILE:root,TMPDIR:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:devNull,GIT_TERMINAL_PROMPT:'0'};
 const git=async(...args)=>(await exec('git',['-c','core.hooksPath='+join(root,'no-hooks'),'-c','user.name=Fixture','-c','user.email=fixture@example.invalid',...args],{cwd:root,env,timeout:10000})).stdout.trim();
 try{
  await git('-c','init.defaultBranch=main','init','-q');
  if(commit){await fs.writeFile(join(root,'README.md'),'fixture memory only\n');await git('add','README.md');await git('commit','-qm','fixture');}
  await use({root,git,access:nativeMemoryAccess(A,root,()=>{})});
 }finally{await fs.rm(root,{recursive:true,force:true});}
}
const capabilities={status:true,list:true,read:true,search:true,sync:false,commit:false,push:false};

test('native status reports explicit adapter capabilities and local reference without publication claims',()=>fixture(async({root,git,access})=>{
 const expected=await git('rev-parse','HEAD');const state=await executeAgentMemory({action:'status'},access,A);
 assert.deepEqual(state.capabilities,capabilities);assert.equal(state.adapter,'native');assert.equal(state.adapterReadOnly,true);
 assert.equal(state.revision,expected);assert.equal(state.repositories[0].revision,expected);assert.equal(state.memoryDir,root);
 assert.equal(state.revisionStatus,'available');assert.equal(state.revisionSource,'local_git_head');assert.equal(state.revisionVerification,'reference_only');
 assert.equal(state.workingTree,'not_checked');assert.equal(state.remoteFreshness,'not_checked');assert.equal(state.publication,'not_checked');assert.equal(state.compiledContextRevision,'not_checked');
 assert.equal(state.sharedDiscovery,'unavailable');assert.equal(state.state,'cached');assert.equal(access.push,undefined);
 assert.match(nativeMemoryNotice(state),/local HEAD reference only/);assert.match(nativeMemoryNotice(state),/sync, commit and push are unsupported/);
}));

test('packed branch reference and detached HEAD are readable without invoking Git from the adapter',()=>fixture(async({root,git,access})=>{
 const expected=await git('rev-parse','HEAD');await git('pack-refs','--all');await assert.rejects(fs.stat(join(root,'.git','refs','heads','main')),/ENOENT/);
 assert.equal((await access.snapshot()).revision,expected);
 await git('checkout','--detach','--quiet','HEAD');assert.equal((await access.snapshot()).revision,expected);
}));

test('unborn and missing HEAD have distinct bounded states and no guessed revision',()=>fixture(async({root,access})=>{
 let state=await access.snapshot();assert.equal(state.revisionStatus,'unborn');assert.equal(state.revision,undefined);assert.deepEqual(state.capabilities,capabilities);
 await fs.unlink(join(root,'.git','HEAD'));state=await access.snapshot();assert.equal(state.revisionStatus,'unavailable');assert.equal(state.revision,undefined);assert.equal(state.revisionErrorCode,'NATIVE_MEMFS_HEAD_UNAVAILABLE');
},{commit:false}));

test('malformed/traversing metadata cannot disclose another path or fabricate a SHA',()=>fixture(async({root,access})=>{
 for(const value of ['ref: refs/heads/../../outside','ref: /foreign/HEAD','not-a-revision\nfixture-private-text','a'.repeat(40)+'\n'+'b'.repeat(40)]){
  await fs.writeFile(join(root,'.git','HEAD'),value);const state=await access.snapshot();assert.equal(state.revisionStatus,'unavailable');assert.equal(state.revision,undefined);assert.equal(state.revisionErrorCode,'NATIVE_MEMFS_HEAD_MALFORMED');assert.ok(!JSON.stringify(state).includes('fixture-private-text'));
 }
}));

test('oversized HEAD and packed refs are bounded and do not become revisions',()=>fixture(async({root,access})=>{
 await fs.writeFile(join(root,'.git','HEAD'),'x'.repeat(1025));assert.equal((await access.snapshot()).revisionErrorCode,'NATIVE_MEMFS_HEAD_LIMIT');
 await fs.writeFile(join(root,'.git','HEAD'),'ref: refs/heads/unborn\n');await fs.writeFile(join(root,'.git','packed-refs'),'x'.repeat(1024*1024+1));
 assert.equal((await access.snapshot()).revisionErrorCode,'NATIVE_MEMFS_HEAD_LIMIT');
},{commit:false}));

test('HEAD and parent-ref symlinks do not read foreign metadata',()=>fixture(async({root,access})=>{
 const outside=join(root,'outside');await fs.mkdir(outside);await fs.writeFile(join(outside,'HEAD'),'f'.repeat(40));
 await fs.unlink(join(root,'.git','HEAD'));await fs.symlink(join(outside,'HEAD'),join(root,'.git','HEAD'));
 let state=await access.snapshot();assert.equal(state.revision,undefined);assert.equal(state.revisionErrorCode,'NATIVE_MEMFS_HEAD_UNSAFE');
 await fs.unlink(join(root,'.git','HEAD'));await fs.writeFile(join(root,'.git','HEAD'),'ref: refs/heads/main\n');
 await fs.rm(join(root,'.git','refs','heads'),{recursive:true});await fs.symlink(outside,join(root,'.git','refs','heads'),'dir');
 state=await access.snapshot();assert.equal(state.revision,undefined);assert.equal(state.revisionErrorCode,'NATIVE_MEMFS_HEAD_UNSAFE');
}));

test('dirty and untracked memory remains untouched and is never reported clean or published',()=>fixture(async({root,git,access})=>{
 const head=await git('rev-parse','HEAD');await fs.appendFile(join(root,'README.md'),'uncommitted fixture change\n');await fs.writeFile(join(root,'draft.md'),'unsaved remote fixture rule\n');
 const before=await git('status','--porcelain=v1','--untracked-files=all');const state=await access.snapshot();
 assert.equal(state.revision,head);assert.equal(state.workingTree,'not_checked');assert.equal(state.publication,'not_checked');
 assert.equal(await git('status','--porcelain=v1','--untracked-files=all'),before);assert.equal(await git('rev-parse','HEAD'),head);assert.equal(await fs.readFile(join(root,'draft.md'),'utf8'),'unsaved remote fixture rule\n');
}));

test('a syntactically valid SHA-256 reference does not claim object verification',()=>fixture(async({root,access})=>{
 await fs.writeFile(join(root,'.git','HEAD'),'b'.repeat(64)+'\n');const state=await access.snapshot();assert.equal(state.revision,'b'.repeat(64));assert.equal(state.revisionVerification,'reference_only');assert.equal(state.capabilities.push,false);
}));

test('scope changes fail closed and status for a different agent is refused',()=>fixture(async({root,access})=>{
 let calls=0;const changed=nativeMemoryAccess(A,root,()=>{if(++calls>1)throw Error('FIXTURE_SCOPE_CHANGED');});
 await assert.rejects(changed.snapshot(),/FIXTURE_SCOPE_CHANGED/);
 await assert.rejects(executeAgentMemory({action:'status'},access,'agent-other'),/MEMORY_IDENTITY_MISMATCH/);
 await assert.rejects(access.withRead('another-repository',async()=>''),/MEMORY_REPOSITORY_NOT_VISIBLE/);
}));

test('an advertised unavailable publication capability prevents callback dispatch even with a revision',()=>fixture(async({access})=>{
 let pushes=0;const augmented={...access,push:async()=>{pushes++;throw Error('must not execute');}};
 const state=await access.snapshot();await assert.rejects(executeAgentMemory({action:'push',confirm:true,expectedRevision:state.revision},augmented,A),/MEMORY_PUSH_UNAVAILABLE/);
 assert.equal(pushes,0);await assert.rejects(access.refresh(),/NATIVE_MEMFS_SYNC_NOT_SUPPORTED_BY_ADAPTER/);
}));

test('legacy push-capable adapters without new metadata retain the protected explicit callback contract',async()=>{
 let calls=0;const sha='a'.repeat(40);const access={snapshot:async()=>({agentId:A,state:'cached',repositories:[],sharedDiscovery:'unavailable'}),refresh:async()=>{throw Error('unused');},push:async request=>{calls++;assert.equal(request.confirm,true);assert.equal(request.expectedRevision,sha);return {verified:true};}};
 assert.deepEqual(await executeAgentMemory({action:'push',confirm:true,expectedRevision:sha},access,A),{verified:true});assert.equal(calls,1);
});

test('direct metadata inspection is bounded for a fake empty Git directory',async()=>{
 const root=await fs.realpath(await fs.mkdtemp(join(tmpdir(),'native-memory-empty-fixture-')));
 try{await fs.mkdir(join(root,'.git'));const value=await readNativeHeadReference(root);assert.equal(value.revisionStatus,'unavailable');assert.equal(value.revision,undefined);}finally{await fs.rm(root,{recursive:true,force:true});}
});
