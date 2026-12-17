import {useEffect,useRef,useState} from 'react';
import { useWorkspaceApi } from '../../api';
export function FlowDecision({taskId,deliveryId}:{taskId:string;deliveryId:string}){
  const { api, token } = useWorkspaceApi();
 const session=typeof window==='undefined'?'':token(),request=useRef<AbortController|null>(null);
 const scope=taskId+'|'+deliveryId+'|'+session;
 const [value,setValue]=useState<{scope:string;data:unknown}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{request.current?.abort();setValue(null);setError('');setBusy(false);return()=>request.current?.abort();},[taskId,deliveryId,session]);
 async function load(){
  request.current?.abort();const controller=new AbortController();request.current=controller;const captured=token(),capturedScope=taskId+'|'+deliveryId+'|'+captured;setBusy(true);setError('');
  try{const result=await api(`/schedules/${encodeURIComponent(taskId)}/flow-executions/${encodeURIComponent(deliveryId)}`,{signal:controller.signal});if(!controller.signal.aborted&&token()===captured)setValue({scope:capturedScope,data:result});}
  catch{if(!controller.signal.aborted&&token()===captured)setError('Decision details are unavailable for this session or retained execution.');}
  finally{if(request.current===controller&&!controller.signal.aborted)setBusy(false);}
 }
 return <div><button type="button" className="secondaryButton" disabled={busy} onClick={()=>void load()}>{busy?'Loading…':'Decision details — read only'}</button>{error?<p role="alert">{error}</p>:null}{value?.scope===scope?<details className="runMetadataDisclosure"><summary>Stored receipt JSON (read-only)</summary><pre aria-label="JEV flow decision details">{JSON.stringify(value.data,null,2)}</pre></details>:null}</div>;
}
