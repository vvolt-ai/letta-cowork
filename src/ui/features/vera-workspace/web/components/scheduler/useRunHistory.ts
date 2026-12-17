import {useEffect,useLayoutEffect,useRef,useState,type RefObject} from 'react';
import { useWorkspaceApi, ApiError } from '../../api';import type {ScheduledTask,ScheduleRun,WebhookDelivery} from './types';import {newestFirst} from './run-history';
export const HISTORY_PAGE_SIZE=20;
type Page={kind:'webhook'|'schedule';runs:ScheduleRun[];deliveries?:WebhookDelivery[];limit:number;hasMore:boolean;nextCursor:string|null};
type View={scope:string;runs:ScheduleRun[];deliveries:WebhookDelivery[];loading:boolean;refreshing:boolean;loadingMore:boolean;hasMore:boolean;error:string;moreError:string};
const empty=(scope:string):View=>({scope,runs:[],deliveries:[],loading:true,refreshing:false,loadingMore:false,hasMore:false,error:'',moreError:''});
export function validateHistoryPage(value:Page,webhook:boolean,before:string|null){const items=webhook?value.deliveries:value.runs;if(value.kind!==(webhook?'webhook':'schedule')||!Array.isArray(items)||!Array.isArray(value.runs)||items.length>HISTORY_PAGE_SIZE||value.runs.length>HISTORY_PAGE_SIZE||items.some(row=>!row||typeof row.id!=='string'||!row.id||row.id.length>255)||value.runs.some(row=>!row||typeof row.id!=='string'||!row.id)||new Set(items.map(i=>i.id)).size!==items.length||typeof value.hasMore!=='boolean'||value.limit!==HISTORY_PAGE_SIZE||(value.hasMore&&(typeof value.nextCursor!=='string'||!value.nextCursor||value.nextCursor===before||items.length!==HISTORY_PAGE_SIZE||value.nextCursor!==items[items.length-1]?.id))||(!value.hasMore&&value.nextCursor!==null))throw Error('History pagination contract unavailable.');return value;}
type Anchor={id:string;top:number};
function capture(root:HTMLElement|null):Anchor|null{if(!root||root.scrollTop<8)return null;const top=root.getBoundingClientRect().top;const card=[...root.querySelectorAll<HTMLElement>('[data-history-id]')].find(el=>el.getBoundingClientRect().bottom>top+8);return card?{id:card.dataset.historyId!,top:card.getBoundingClientRect().top}:null;}
function restore(root:HTMLElement|null,anchor:Anchor|null){if(!root||!anchor)return;const card=[...root.querySelectorAll<HTMLElement>('[data-history-id]')].find(el=>el.dataset.historyId===anchor.id);if(card)root.scrollTop+=card.getBoundingClientRect().top-anchor.top;}
/** One page =20 evaluations plus only their linked runs (or20 scheduled runs).
 * No legacy unbounded fetch, automatic mutation, or cross-session response reuse. */
export function useRunHistory(task:ScheduledTask,root:RefObject<HTMLDivElement|null>){
  const { api, token } = useWorkspaceApi();
 const session=typeof window==='undefined'?'':token(),scope=task.id+'|'+session,webhook=task.scheduleType==='inbound_webhook';
 const [view,setView]=useState<View>(()=>empty(scope));const anchor=useRef<Anchor|null>(null),actions=useRef<{loadMore:()=>void;refresh:()=>void}|null>(null);
 useLayoutEffect(()=>{restore(root.current,anchor.current);anchor.current=null;},[view,root]);
 useEffect(()=>{
  const abort=new AbortController(),runs=new Map<string,ScheduleRun>(),deliveries=new Map<string,WebhookDelivery>(),pages=new Map<string|null,string[]>();
  let live=true,busy=false,denied=false,timer:ReturnType<typeof setTimeout>|undefined,next:string|null=null,hasMore=false,error='',moreError='';
  const valid=()=>live&&!abort.signal.aborted&&token()===session;
  function invalidate(){if(live&&!abort.signal.aborted&&token()!==session)setView(empty(''));}
  const primary=()=>webhook?deliveries:runs;
  function publish(flags:Partial<View>={}){if(!valid())return;anchor.current=capture(root.current);setView(previous=>({...previous,...flags,scope,runs:newestFirst([...runs.values()],r=>r.startedAt),deliveries:newestFirst([...deliveries.values()],d=>d.createdAt),hasMore,error,moreError}));}
  async function fetchPage(before:string|null,ids?:string[]){const params=new URLSearchParams({limit:String(HISTORY_PAGE_SIZE)});if(before)params.set('before',before);if(ids)params.set('ids',ids.join(','));return validateHistoryPage(await api<Page>(`/schedules/${encodeURIComponent(task.id)}/history?${params}`,{signal:abort.signal}),webhook,before);}
  async function load(mode:'initial'|'poll'|'refresh'|'more'){
   if(!valid()){invalidate();return;}if(busy||denied||(mode==='more'&&!hasMore))return;busy=true;clearTimeout(timer);
   if(mode==='more')moreError='';if(mode==='refresh'){error='';moreError='';}
   publish({loading:mode==='initial',loadingMore:mode==='more',refreshing:mode==='refresh'});
   const targets=mode==='initial'?[null]:mode==='more'?[next]:[null,...(mode==='refresh'?[...pages.keys()].filter(before=>before!==null):[])];
   let failed=false,head:Page|undefined,rebase=false;
   try{
    // Bound manual refresh concurrency even after many pages have been loaded.
    for(let i=0;i<targets.length&&valid();i+=3){const chunk=targets.slice(i,i+3),results=await Promise.allSettled(chunk.map(before=>fetchPage(before)));if(!valid()){invalidate();return;}
     for(let j=0;j<results.length;j++){const result=results[j],before=chunk[j];if(result.status==='rejected'){failed=true;if(result.reason instanceof ApiError&&[401,403,404].includes(result.reason.status)){runs.clear();deliveries.clear();pages.clear();hasMore=false;denied=true;break;}if(result.reason instanceof ApiError&&result.reason.status===400&&before){pages.delete(before);rebase=true;}continue;}
      const page=result.value,items=webhook?page.deliveries!:page.runs;
      if(before===null){head=page;if(primary().size&&items.length&&!items.some(row=>primary().has(row.id)))rebase=true;if(!items.length){runs.clear();deliveries.clear();pages.clear();}else if(webhook){const old=[...deliveries.values()];deliveries.clear();for(const row of page.deliveries!)deliveries.set(row.id,row);for(const row of old)if(!deliveries.has(row.id))deliveries.set(row.id,row);}else{const old=[...runs.values()];runs.clear();for(const row of page.runs)runs.set(row.id,row);for(const row of old)if(!runs.has(row.id))runs.set(row.id,row);}}
      for(const row of page.runs)runs.set(row.id,row);for(const row of page.deliveries??[])deliveries.set(row.id,row);pages.set(before,items.map(row=>row.id));
      if(mode==='initial'||mode==='more'){next=page.nextCursor;hasMore=page.hasMore;}
     }if(denied)break;
    }
    // Refresh exact already-loaded pending IDs: a former head-tail record may
    // fall outside every current cursor page after new admissions arrive.
    if(!denied&&valid()&&(mode==='poll'||mode==='refresh')){const fresh=new Set((webhook?head?.deliveries:head?.runs)?.map(row=>row.id)??[]),pending=[...primary().values()].filter(row=>!fresh.has(row.id)&&(row.status==='running'||row.status==='queued')).map(row=>row.id);const batches=Array.from({length:Math.ceil(pending.length/HISTORY_PAGE_SIZE)},(_,i)=>pending.slice(i*HISTORY_PAGE_SIZE,(i+1)*HISTORY_PAGE_SIZE));for(let i=0;i<batches.length&&valid();i+=3){const results=await Promise.allSettled(batches.slice(i,i+3).map(ids=>fetchPage(null,ids)));if(!valid()){invalidate();return;}for(const result of results){if(result.status==='fulfilled'){for(const row of result.value.runs)runs.set(row.id,row);for(const row of result.value.deliveries??[])deliveries.set(row.id,row);}else{failed=true;if(result.reason instanceof ApiError&&[401,403,404].includes(result.reason.status)){runs.clear();deliveries.clear();pages.clear();hasMore=false;denied=true;break;}}}if(denied)break;}}
    if(!denied&&head&&(rebase||(!primary().size))){next=head.nextCursor;hasMore=head.hasMore;}
    if(failed){if(denied){error='History access is unavailable. Close and verify the current account/task.';moreError='';}else if(mode==='more')moreError='Could not load more history. Loaded records are preserved; retry explicitly.';else error='Could not refresh all history pages. Previously loaded records may be stale; refresh to retry.';}else if(mode!=='more')error='';
   }finally{busy=false;if(valid()){publish({loading:false,refreshing:false,loadingMore:false});if(!denied&&(webhook||[...runs.values()].some(row=>row.status==='running')))timer=setTimeout(()=>void load('poll'),3000);}else invalidate();}
  }
  actions.current={loadMore:()=>void load('more'),refresh:()=>void load('refresh')};setView(empty(scope));void load('initial');
  return()=>{live=false;abort.abort();clearTimeout(timer);actions.current=null;anchor.current=null;};
 },[task.id,webhook,session,scope,root]);
 return{...(view.scope===scope?view:empty(scope)),loadMore:()=>actions.current?.loadMore(),refresh:()=>actions.current?.refresh()};
}
