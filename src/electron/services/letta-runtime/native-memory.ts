import { createHash } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { abortableSetupRead } from '../../libs/runner/sdk/startup-timing.js';
import type { AgentMemorySnapshot, SessionMemoryAccess, MemoryRevisionEvidence } from '../memfs/scoped-memory.js';
// Exact 0.34.120 runtime payload. Upstream Node/Bun installs change only the
// separate dist/letta.js wrapper. No prologue normalization or hash bypass.
const PREPARED = new Set([
  // Exact pinned payload with MemFS preservation and scoped Codex/child hooks.
  'c56da3f19126641e8f61136b2965df6272c3706cccbf61bfcbefbdbdd87b0b0f',
]);
const START = '/* COWORK_MEMFS_PRESERVE_V1_START */';
const END = '/* COWORK_MEMFS_PRESERVE_V1_END */';
const VALUE = 'if (process.env.VERA_MANAGED_MEMFS_PRESERVE !== "1") await removeRefusedCheckout(agentId, err);';
/** Verify the prepared, pinned local CLI, never patch dependencies on a user turn. */
export async function assertNativeMemoryPrepared(cli: string): Promise<void> {
  const source = await fs.readFile(cli,'utf8'), version = JSON.parse(await fs.readFile(join(dirname(cli),'package.json'),'utf8')).version;
  const start=source.indexOf(START), end=source.indexOf(END);
  if(version!=='0.34.120'||start<0||end<start||source.indexOf(START,start+START.length)>=0||source.indexOf(END,end+END.length)>=0||source.slice(start+START.length,end)!=='\n'+VALUE+'\n')throw Error('SDK_MEMFS_PRESERVATION_NOT_PREPARED');
  if(!PREPARED.has(createHash('sha256').update(source).digest('hex')))throw Error('SDK_MEMFS_BUNDLE_FINGERPRINT_MISMATCH');
}
export async function verifyNativeMemoryDirectory(expected: string, reported: string | null, enabled: boolean | undefined): Promise<string> {
  if(enabled!==true||!reported||resolve(expected)!==resolve(reported))throw Error('SDK_MEMFS_NOT_LOADED');
  const path=resolve(expected), stat=await fs.lstat(path);
  if(stat.isSymbolicLink()||!stat.isDirectory())throw Error('SDK_MEMFS_DIRECTORY_UNSAFE');
  const git=await fs.lstat(join(path,'.git'));
  if(git.isSymbolicLink()||!git.isDirectory())throw Error('SDK_MEMFS_CHECKOUT_UNVERIFIED');
  return fs.realpath(path);
}
const memoryPreparations = new Map<string,Promise<boolean>>();
function prepareMissingOnce(root:string, prepare:()=>Promise<void>, signal:AbortSignal):Promise<boolean> {
  const existing=memoryPreparations.get(root);if(existing)return existing;
  const flight=Promise.resolve().then(async()=>{
    const missing=await fs.lstat(root).then(()=>false,error=>{if(error.code==='ENOENT')return true;throw error;});
    signal.throwIfAborted();if(missing)await prepare();return missing;
  });
  memoryPreparations.set(root,flight);
  void flight.finally(()=>{if(memoryPreparations.get(root)===flight)memoryPreparations.delete(root);}).catch(()=>{});
  return flight;
}
// Leave time for the rest of the runner's 90-second initialization budget.
export const NATIVE_MEMORY_WAIT_MS = 10_000;
export class NativeMemoryWaitTimeout extends Error {
  constructor() { super('SDK_MEMFS_CHECKOUT_TIMEOUT'); }
}

export async function waitNativeMemoryDirectory(expected:string, enabled:boolean|undefined, status:()=>Promise<{memoryDirectory:string|null}>, signal:AbortSignal, prepareMissing?:()=>Promise<void>, timeoutMs=NATIVE_MEMORY_WAIT_MS):Promise<string> {
  if(enabled!==true)throw Error('SDK_MEMFS_NOT_LOADED');
  const timeout=AbortSignal.timeout(timeoutMs);
  const deadline=AbortSignal.any([signal,timeout]);
  let preparationChecked=false;
  try {
    for(;;){
      deadline.throwIfAborted();
      const reported=await abortableSetupRead(status(),deadline);
      if(reported.memoryDirectory&&resolve(reported.memoryDirectory)!==resolve(expected))throw Error('SDK_MEMFS_SCOPE_MISMATCH');
      if(reported.memoryDirectory&&prepareMissing&&!preparationChecked){
        preparationChecked=true;
        // Code0.34.89 no longer warms MemFS at SDK readiness. Never use the
        // explicit preparation command to repair/resync an existing directory.
        deadline.throwIfAborted();
        if(await abortableSetupRead(prepareMissingOnce(resolve(expected),prepareMissing,deadline),deadline))continue;
      }
      if(reported.memoryDirectory){try{return await abortableSetupRead(verifyNativeMemoryDirectory(expected,reported.memoryDirectory,enabled),deadline);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}}
      await new Promise<void>((resolveWait,reject)=>{
        const abort=()=>{clearTimeout(timer);deadline.removeEventListener('abort',abort);reject(deadline.reason);};
        const timer=setTimeout(()=>{deadline.removeEventListener('abort',abort);resolveWait();},100);
        deadline.addEventListener('abort',abort,{once:true});if(deadline.aborted)abort();
      });
    }
  } catch (error) {
    signal.throwIfAborted();
    if (timeout.aborted && (error === timeout.reason || (error instanceof Error && error.message === 'SDK_SETUP_READ_ABORTED')))
      throw new NativeMemoryWaitTimeout();
    throw error;
  }
}
const SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;
/** Passive local-reference inspection. No subprocess, Git config, hook,
 * credential helper, object fetch or remote access is invoked. */
export async function readNativeHeadReference(memoryDir: string): Promise<MemoryRevisionEvidence> {
  const evidence = { revisionSource: 'local_git_head' as const, workingTree: 'not_checked' as const };
  const unavailable = (code: string): MemoryRevisionEvidence => ({...evidence,revisionStatus:'unavailable',revisionErrorCode:code});
  async function metadata(parts: string[], max: number): Promise<string> {
    let path = join(memoryDir, '.git');
    const git = await fs.lstat(path);
    if (!git.isDirectory() || git.isSymbolicLink()) throw Error('NATIVE_MEMFS_HEAD_UNSAFE');
    for (const [index, part] of parts.entries()) {
      path = join(path, part);
      const stat = await fs.lstat(path);
      if (stat.isSymbolicLink() || (index === parts.length-1 ? !stat.isFile() : !stat.isDirectory())) throw Error('NATIVE_MEMFS_HEAD_UNSAFE');
    }
    if (await fs.realpath(path) !== path) throw Error('NATIVE_MEMFS_HEAD_UNSAFE');
    const handle = await fs.open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw Error('NATIVE_MEMFS_HEAD_UNSAFE');
      if (stat.size > max) throw Error('NATIVE_MEMFS_HEAD_LIMIT');
      const buffer = Buffer.alloc(max+1);
      let bytesRead = 0;
      while (bytesRead < buffer.length) {
        const next = await handle.read(buffer,bytesRead,buffer.length-bytesRead,bytesRead);
        if (!next.bytesRead) break;
        bytesRead += next.bytesRead;
      }
      if (bytesRead > max) throw Error('NATIVE_MEMFS_HEAD_LIMIT');
      if (await fs.realpath(path) !== path || (await fs.lstat(path)).isSymbolicLink()) throw Error('NATIVE_MEMFS_HEAD_UNSAFE');
      return buffer.subarray(0,bytesRead).toString('utf8');
    } finally { await handle.close(); }
  }
  const available = (value: string): MemoryRevisionEvidence => {
    const revision = value.trim();
    return SHA.test(revision) ? {...evidence,revision,revisionStatus:'available',revisionVerification:'reference_only'} : unavailable('NATIVE_MEMFS_HEAD_MALFORMED');
  };
  try {
    const head = (await metadata(['HEAD'],1024)).trim();
    if (SHA.test(head)) return available(head);
    const ref = /^ref: (refs\/(?:heads|tags|remotes)\/[A-Za-z0-9_/-][A-Za-z0-9._/-]*)$/.exec(head)?.[1];
    if (!ref || ref.includes('..') || ref.split('/').some(part => !part || part.startsWith('.') || part.endsWith('.') || part.endsWith('.lock'))) return unavailable('NATIVE_MEMFS_HEAD_MALFORMED');
    try { return available(await metadata(ref.split('/'),1024)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    let packed: string;
    try { packed = await metadata(['packed-refs'],1024*1024); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {...evidence,revisionStatus:'unborn'};
      throw error;
    }
    const matches = packed.split(/\r?\n/).filter(line => !line.startsWith('#') && !line.startsWith('^')).map(line => /^(\S+) (\S+)$/.exec(line)).filter(row => row?.[2] === ref);
    if (!matches.length) return {...evidence,revisionStatus:'unborn'};
    if (matches.length !== 1) return unavailable('NATIVE_MEMFS_HEAD_MALFORMED');
    return available(matches[0]![1]);
  } catch (error) {
    const code = (error as Error).message;
    return unavailable(['NATIVE_MEMFS_HEAD_UNSAFE','NATIVE_MEMFS_HEAD_LIMIT'].includes(code) ? code : 'NATIVE_MEMFS_HEAD_UNAVAILABLE');
  }
}

/** The native checkout is the readable source, not a second manual-cache clone.
 * Publication requires a separate explicitly supported capability; never pretend a GET
 * status refresh synchronized Git, or bypass the protected push protocol. */
export function nativeMemoryNotice(snapshot: AgentMemorySnapshot): string {
  return '<agent_memory>Native MemFS is active for this agent; mounted repositories: ' + snapshot.repositories.length + '. The runtime-reported primary checkout was verified on disk. AgentMemory status/list/read/search inspect that same checkout; it does not need preparation through the separate legacy cache. Git remote freshness and compiled-context revision are not independently certified by a directory check. Do not automatically refresh, commit or push. This AgentMemory adapter supports status/list/read/search only; sync, commit and push are unsupported here. A reported revision is a local HEAD reference only, not remote publication, clean working-tree or compiled-context proof. Check status capabilities rather than inferring support from a missing/present revision. Native-cache sync/publication are separate capabilities; do not bypass unsupported operations with raw credentials, another agent or shared/read-only repositories. Preserve local changes and never put credentials in shell commands.</agent_memory>';
}
export function nativeMemoryAccess(agentId: string, memoryDir: string, assertCurrent: () => void): SessionMemoryAccess {
  const snapshot=async():Promise<AgentMemorySnapshot>=>{
    assertCurrent();
    const root = await verifyNativeMemoryDirectory(memoryDir,memoryDir,true);
    const head = await readNativeHeadReference(root);
    if (await verifyNativeMemoryDirectory(memoryDir,memoryDir,true) !== root) throw Error('SDK_MEMFS_SCOPE_MISMATCH');
    assertCurrent();
    return {agentId,state:'cached',memoryDir,adapter:'native',adapterReadOnly:true,
      capabilities:{status:true,list:true,read:true,search:true,sync:false,commit:false,push:false},
      verification:'runtime_bound_checkout_revalidated',remoteFreshness:'not_checked',publication:'not_checked',compiledContextRevision:'not_checked',
      ...head,sharedDiscovery:'unavailable',sampledAt:new Date().toISOString(),
      repositories:[{name:'memory',isPrimary:true,path:memoryDir,readOnly:false,state:'cached',...head}]};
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
