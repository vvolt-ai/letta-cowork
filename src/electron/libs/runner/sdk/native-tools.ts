import { isAbsolute } from 'node:path';
import type { CanUseToolResponse } from '@letta-ai/letta-agent-sdk';

/** Availability is independent of permission mode. Explicit grants and budgeted
 * Cowork children retain the restricted executor path; normal top-level sessions
 * use the model-appropriate native Auto preset without an availability filter. */
export function usesNativeAuto(options: {tools?:readonly string[];nativeTools?:readonly string[];maxTurns?:number}):boolean {
  return options.tools===undefined && options.nativeTools===undefined && options.maxTurns===undefined;
}

/** Admission/policy only. Tool implementations remain in the pinned native CLI.
 * Worktree, shell and background-native tools need separate parity verification. */
export const DESKTOP_NATIVE_TOOLS = Object.freeze(['Read'] as const);
export type DesktopNativeTool = (typeof DESKTOP_NATIVE_TOOLS)[number];

export function admittedNativeTools(requested:readonly string[]|undefined, exactGrant:readonly string[]|undefined):DesktopNativeTool[] {
  if(requested===undefined)return [];
  if(exactGrant!==undefined&&(!Array.isArray(exactGrant)||exactGrant.some(name=>typeof name!=='string')))throw Error('SDK_NATIVE_GRANT_INVALID');
  if(!Array.isArray(requested)||requested.length>16||requested.some(name=>typeof name!=='string'||!(DESKTOP_NATIVE_TOOLS as readonly string[]).includes(name)))throw Error('SDK_NATIVE_TOOL_NOT_ADMITTED');
  return DESKTOP_NATIVE_TOOLS.filter(name=>requested.includes(name)&&(!exactGrant||exactGrant.includes(name)));
}

/** Called only by the owning SDK callback; does not implement or dispatch tools. */
export async function authorizeNativeTool(input:{name:string;args:Record<string,unknown>;toolCallId?:string;admitted:readonly string[];assertOwned:()=>void;checkPlan:()=>{decision:'allow'|'deny';reason?:string};permission:()=>Promise<CanUseToolResponse>}):Promise<CanUseToolResponse> {
  if(!input.admitted.includes(input.name)||typeof input.toolCallId!=='string'||!input.toolCallId.trim()||input.toolCallId.length>256)return {behavior:'deny',message:'Only admitted, correlated native tools are available.'};
  if(input.name==='Read'&&(typeof input.args.file_path!=='string'||!isAbsolute(input.args.file_path)))return {behavior:'deny',message:'Native Read requires an absolute file path until CWD parity is verified.'};
  input.assertOwned();
  const before=input.checkPlan();if(before.decision==='deny')return {behavior:'deny',message:before.reason??'Plan mode denied this native tool.'};
  const decision=await input.permission();
  input.assertOwned();
  const after=input.checkPlan();if(after.decision==='deny')return {behavior:'deny',message:after.reason??'Plan mode changed before native tool execution.'};
  if(decision.behavior==='allow'&&decision.updatedInput!=null&&input.name==='Read'&&(typeof decision.updatedInput.file_path!=='string'||!isAbsolute(decision.updatedInput.file_path)))return {behavior:'deny',message:'Corrected native Read input must retain an absolute file path.'};
  return decision;
}
