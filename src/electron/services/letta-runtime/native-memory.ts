import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { abortableSetupRead } from '../../libs/runner/sdk/startup-timing.js';
import type { AgentMemorySnapshot, SessionMemoryAccess } from '../memfs/scoped-memory.js';
// Exact package bodies: pristine Node launcher and the upstream install-time
// Bun polyglot launcher. No arbitrary prologue normalization or hash bypass.
const STOCK = new Set([
  'f1450dd7df2c5eed2417aa7e908131029eb529ec5c8d5b02e0b0a93644e29f86',
  '7ca37816050f674966cfb53d2957cd44b7909dcf13ea660b7a89513a01a50033',
]);
const START = '/* COWORK_MEMFS_PRESERVE_V1_START */';
const END = '/* COWORK_MEMFS_PRESERVE_V1_END */';
const NEEDLE = 'await removeRefusedCheckout(agentId, err);';
const VALUE = 'if (process.env.VERA_MANAGED_MEMFS_PRESERVE !== "1") await removeRefusedCheckout(agentId, err);';
/** Verify the prepared, pinned local CLI, never patch dependencies on a user turn. */
export async function assertNativeMemoryPrepared(cli: string): Promise<void> {
  const source = await fs.readFile(cli,'utf8'), version = JSON.parse(await fs.readFile(join(dirname(cli),'package.json'),'utf8')).version;
  const start=source.indexOf(START), end=source.indexOf(END);
  if(version!=='0.34.73'||start<0||end<start||source.indexOf(START,start+START.length)>=0||source.indexOf(END,end+END.length)>=0||source.slice(start+START.length,end)!=='\n'+VALUE+'\n')throw Error('SDK_MEMFS_PRESERVATION_NOT_PREPARED');
  const original=source.slice(0,start)+NEEDLE+source.slice(end+END.length);
  if(!STOCK.has(createHash('sha256').update(original).digest('hex')))throw Error('SDK_MEMFS_BUNDLE_FINGERPRINT_MISMATCH');
}
export async function verifyNativeMemoryDirectory(expected: string, reported: string | null, enabled: boolean | undefined): Promise<string> {
  if(enabled!==true||!reported||resolve(expected)!==resolve(reported))throw Error('SDK_MEMFS_NOT_LOADED');
  const path=resolve(expected), stat=await fs.lstat(path);
  if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('SDK_MEMFS_DIRECTORY_UNSAFE');
  const git=await fs.lstat(join(path,'.git'));
  if(git.isSymbolicLink()||!git.isDirectory())throw Error('SDK_MEMFS_CHECKOUT_UNVERIFIED');
  return fs.realpath(path);
}
export async function waitNativeMemoryDirectory(expected:string, enabled:boolean|undefined, status:()=>Promise<{memoryDirectory:string|null}>, signal:AbortSignal):Promise<string> {
  if(enabled!==true)throw Error('SDK_MEMFS_NOT_LOADED');
  const deadline=AbortSignal.any([signal,AbortSignal.timeout(30000)]);
  for(;;){
    deadline.throwIfAborted();
    const reported=await abortableSetupRead(status(),deadline);
    if(reported.memoryDirectory&&resolve(reported.memoryDirectory)!==resolve(expected))throw Error('SDK_MEMFS_SCOPE_MISMATCH');
    if(reported.memoryDirectory){try{return await verifyNativeMemoryDirectory(expected,reported.memoryDirectory,enabled);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
    await new Promise<void>((resolveWait,reject)=>{
      const abort=()=>{clearTimeout(timer);deadline.removeEventListener('abort',abort);reject(Error('SDK_MEMFS_CHECKOUT_UNAVAILABLE'));};
      const timer=setTimeout(()=>{deadline.removeEventListener('abort',abort);resolveWait();},100);
      deadline.addEventListener('abort',abort,{once:true});if(deadline.aborted)abort();
    });
  }
}
/** The native checkout is the readable source, not a second manual-cache clone.
 * Publication requires a separate explicitly supported capability; never pretend a GET
 * status refresh synchronized Git, or bypass the protected push protocol. */
export function nativeMemoryNotice(snapshot: AgentMemorySnapshot): string {
  return '<agent_memory>Native MemFS is active for this agent; mounted repositories: ' + snapshot.repositories.length + '. The runtime-reported primary checkout was verified on disk. AgentMemory status/list/read/search inspect that same checkout; it does not need preparation through the separate legacy cache. Git remote freshness and compiled-context revision are not independently certified by a directory check. Do not automatically refresh, commit or push. Native-cache sync/publication are separate capabilities; do not bypass unsupported operations with raw credentials, another agent or shared/read-only repositories. Preserve local changes and never put credentials in shell commands.</agent_memory>';
}
export function nativeMemoryAccess(agentId: string, memoryDir: string, assertCurrent: () => void): SessionMemoryAccess {
  const snapshot=async():Promise<AgentMemorySnapshot>=>{
    assertCurrent();await verifyNativeMemoryDirectory(memoryDir,memoryDir,true);assertCurrent();
    return {agentId,state:'cached',memoryDir,sharedDiscovery:'unavailable',sampledAt:new Date().toISOString(),repositories:[{name:'memory',isPrimary:true,path:memoryDir,readOnly:false,state:'cached'}]};
  };
  return {
    snapshot,
    refresh: async()=>{throw Error('NATIVE_MEMFS_SYNC_NOT_SUPPORTED_BY_ADAPTER');},
    withRead: async(repository,read)=>{
      if(repository!=='memory')throw Error('MEMORY_REPOSITORY_NOT_VISIBLE');
      const current=await snapshot();const result=await read(current);assertCurrent();return result;
    },
  };
}
