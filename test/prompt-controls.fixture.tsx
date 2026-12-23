import {createRoot} from 'react-dom/client';
import '../src/ui/index.css';
import {PromptInput} from '../src/ui/features/chat/components/PromptInput';
import {useAppStore} from '../src/ui/store/useAppStore';
import type {ClientEvent} from '../src/ui/types';
const models = [
  {name:'fixture/model-a',display_name:'Fixture model A',provider_type:'openai',provider_name:'Hosted OpenAI',provider_category:'base'},
  {name:'EngineeringChatGPT/gpt-6.1-sol',display_name:'Fixture model B',provider_type:'chatgpt_oauth',provider_name:'EngineeringChatGPT',provider_category:'byok',reasoningEfforts:['low','medium','high','xhigh','max']},
  {name:'chatgpt-plus-pro/gpt-6.1-sol',display_name:'Personal model Sol',provider_type:'openai',provider_name:'chatgpt-plus-pro',provider_category:'byok',reasoningEfforts:['medium']},
];
const calls: string[]=[];
const events: ClientEvent[]=[];
window.electron={
  getLettaEnv:async()=>({LETTA_AGENT_ID:'fixture-agent'}),
  listLettaModels:async()=>models,
  getLettaAgent:async()=>({id:'fixture-agent',model:'fixture/model-a'}),
} as unknown as typeof window.electron;
useAppStore.getState().resetOrganizationState();
useAppStore.setState({activeSessionId:null,newConversationAgentId:'fixture-agent',selectedModel:'fixture/model-a',permissionMode:'unrestricted',showReasoningInChat:true,cwd:'/fixture',prompt:'',pendingStart:false});
const panel=new URLSearchParams(location.search).has('panel');
(window as any).promptFixture={
  snapshot:()=>{const state=useAppStore.getState();return{model:state.selectedModel,permission:state.permissionMode,reasoning:state.showReasoningInChat,prompt:state.prompt,calls};},
  submission:(index:number)=>events[index],
  select:(id:string)=>{const state=useAppStore.getState();state.handleServerEvent({type:'session.status',payload:{sessionId:id,status:'idle',agentId:'fixture-agent'}});state.setActiveSessionId(id,false);},
  receipt:(index:number,phase:'preparing'|'queued'|'dispatched'|'accepted'|'failed')=>{
    const event=events[index];if(!event||!('payload' in event)||!('clientRequestId' in event.payload))throw Error('No correlated fixture submission');
    const clientRequestId=event.payload.clientRequestId!;
    const sessionId='sessionId' in event.payload?event.payload.sessionId as string:'conv-new-fixture';
    const emit=useAppStore.getState().handleServerEvent;
    if(phase==='preparing'||phase==='failed')emit({type:'session.sendProgress',payload:{sessionId,clientRequestId,phase}});
    else if(phase==='accepted')emit({type:'stream.user_prompt',payload:{sessionId,clientRequestId,prompt:'Fixture accepted input'}});
    else emit({type:'session.messageAdmission',payload:{sessionId,clientRequestId,requestId:`native-${clientRequestId}`,state:phase}});
  },
  complete:(id:string)=>useAppStore.getState().handleServerEvent({type:'session.status',payload:{sessionId:id,status:'completed'}}),
};
createRoot(document.getElementById('root')!).render(
  <main style={{padding:16,paddingTop:500,maxWidth:panel?400:1100,margin:panel?0:'auto'}}>
    <PromptInput fullWidth={panel} sendEvent={event=>{calls.push(event.type);events.push(event);}} />
  </main>,
);
