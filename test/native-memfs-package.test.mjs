import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {safety,cliVariants,launcherVariants,assertCliLauncher,NODE_HEADER,BUN_HEADER,sha} from './native-memfs-bundles.fixture.mjs';

// Runs before compilation/packaging on every CI OS. All patching is in memory.
for(const name of ['node','bun']){
 test(`pinned CLI ${name} install variant is supported and idempotent`,()=>{
  const source=cliVariants()[name];const prepared=safety.prepareSource(source,safety.VERSION);
  assert(prepared.startsWith(NODE_HEADER));
  assert(launcherVariants()[name].startsWith(name==='bun'?BUN_HEADER:NODE_HEADER));
  assert.equal(safety.prepareSource(prepared,safety.VERSION),prepared);
  assert.equal(sha(source),name==='bun'?safety.BUN_STOCK_SHA256:safety.STOCK_SHA256);
  assert.throws(()=>safety.prepareSource(source+'\nunknown drift',safety.VERSION),/FINGERPRINT/);
  assert.throws(()=>safety.prepareSource(source,'0.34.74'),/VERSION/);
  assert.throws(()=>safety.prepareSource(prepared.replace(safety.VALUE,'await removeRefusedCheckout(agentId, err);'),safety.VERSION),/PATCH_CONTENT/);
 });
 test(`pinned ${name} patch preserves the checkout without granting access on refusal`,async()=>{
  const prepared=safety.prepareSource(cliVariants()[name],safety.VERSION);
  const guard=prepared.slice(prepared.indexOf(safety.START)+safety.START.length,prepared.indexOf(safety.END));
  for(const preserve of [undefined,'1']){
   let deletions=0,unavailable=false;
   await vm.runInNewContext('(async()=>{'+guard+';markMemoryUnavailable(agentId);})()',{
    process:{env:preserve?{VERA_MANAGED_MEMFS_PRESERVE:preserve}:{}},agentId:'synthetic-agent',err:Error('HTTP 403'),
    removeRefusedCheckout:async()=>{deletions++;},markMemoryUnavailable:()=>{unavailable=true;}
   });
   assert.equal(deletions,preserve?0:1);assert.equal(unavailable,true);
  }
 });
}
test('unknown launcher contents are rejected, not normalized into a trusted body',()=>{
 const source=cliVariants().bun;
 assert.throws(()=>assertCliLauncher(launcherVariants().bun.replace('command -v bun','command -v unexpected')),/UNVERIFIED/);
 assert.throws(()=>safety.prepareSource(BUN_HEADER+source.slice(NODE_HEADER.length),safety.VERSION),/FINGERPRINT/);
 assert.throws(()=>safety.prepareSource(source.replaceAll('\n','\r\n'),safety.VERSION),/FINGERPRINT/);
});
