import { redactRuntimeSecrets } from './runners/_shared/runtime-secrets.js';
export interface SafeToolErrorDetails { message?:string; type?:string; code?:string|number; truncated?:boolean; redacted?:boolean; trust:'untrusted_reference'; }
const TYPES=new Set(['Error','TypeError','RangeError','SyntaxError','ReferenceError','AbortError','TimeoutError','HttpException','BadRequestException','ForbiddenException','UnauthorizedException','ConflictException','NotFoundException','ValidationError','ZodError']);
/** Extract a reason, not a complete HTTP body, stack, arguments or record dump. */
export function toolErrorDetails(error:unknown, secrets:readonly string[]=[]):SafeToolErrorDetails|undefined {
  try {
    const item=error as {message?:unknown;name?:unknown;code?:unknown;getResponse?:()=>unknown;response?:{data?:unknown;body?:unknown};body?:unknown};
    let value:unknown=typeof item?.getResponse==='function'?item.getResponse():item?.response?.data??item?.response?.body??item?.body??item?.message??(typeof error==='string'?error:undefined);
    let budget=10;
    const select=(input:unknown,depth=0):string|undefined=>{
      if(--budget<0||depth>4)return;
      if(typeof input==='string'){
        const text=input.slice(0,16384).replace(/^API error:\s*\d{3}\s*-\s*/i,'').trim();
        if(/^[\[{]/.test(text)){try{return select(JSON.parse(text),depth+1);}catch{return;}}
        return text;
      }
      if(Array.isArray(input))return input.every(value=>typeof value==='string')?input.slice(0,12).join('\n'):undefined;
      if(!input||typeof input!=='object')return;
      const object=input as Record<string,unknown>;
      for(const key of ['providerError','errorDetails','error','data'])if(object[key]&&typeof object[key]==='object'){const result=select(object[key],depth+1);if(result)return result;}
      if(Array.isArray(object.message))return object.message.filter(value=>typeof value==='string').slice(0,12).join('\n');
      for(const key of ['message','detail','reason','error'])if(typeof object[key]==='string')return select(object[key],depth+1);
    };
    const raw=select(value);if(!raw||/<(?:!doctype|html|body|script|form|head)\b/i.test(raw))return;
    let message=redactRuntimeSecrets(raw,undefined,secrets)
      .replace(/\b(?:Authorization|Proxy-Authorization|Cookie|Set-Cookie|X-Api-Key)\s*:[^\r\n]*/gi,'[credential header omitted]')
      .replace(/\b(?:Bearer|Basic)\s+[^\s,"'<>]+/gi,'[REDACTED_AUTH]')
      .replace(/https?:\/\/[^\s<>"']+/gi,'[URL omitted]')
      .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,'[REDACTED_SECRET]')
      .replace(/(?:SQL statement:|Request body:|Response body:|(?:DETAIL:\s*)?Failing row contains)[\s\S]*$/i,'')
      .split(/\r?\n/).filter(line=>!/^\s*(?:Traceback|File\s+["']|at\s+|During handling|SQL:|SELECT\s|INSERT\s|UPDATE\s|DELETE\s)/i.test(line)).join('\n').trim();
    if(!message)return;
    const truncated=message.length>2000;message=message.slice(0,2000);
    const code=typeof item?.code==='number'&&Number.isSafeInteger(item.code)?item.code:typeof item?.code==='string'&&/^[A-Z][A-Z0-9_]{1,63}$/.test(item.code)?item.code:undefined;
    return {message,...(typeof item?.name==='string'&&TYPES.has(item.name)?{type:item.name}:{}),...(code!==undefined?{code}:{}),truncated,redacted:message!==raw,trust:'untrusted_reference'};
  }catch{return;}
}
export function localToolFailure(error:unknown, invoked:boolean, secrets:readonly string[]=[]){
  const candidate=(error as {httpStatus?:unknown;status?:unknown})?.httpStatus??(error as {status?:unknown})?.status;
  const httpStatus=typeof candidate==='number'&&candidate>=400&&candidate<=599?candidate:undefined;
  const restricted=httpStatus===401||httpStatus===403;
  const details=restricted?undefined:toolErrorDetails(error,secrets);
  return {...(httpStatus?{httpStatus}:{}),errorCode:'CLIENT_TOOL_FAILED',origin:'local',phase:invoked?'invocation':'validation',execution:invoked?'unconfirmed':'not_started',...(!invoked?{executed:false}:{}),retryable:false,retried:false,errorDetailsStatus:details?'provided':restricted?'redacted_for_scope':'unsafe_or_not_supplied',...(details?{errorDetails:details}:{}),message:details?.message??(restricted?`HTTP ${httpStatus}: authentication/access response details are restricted.`:'The local tool supplied no safe error reason; inspect its status rather than guessing a fix.')};
}
