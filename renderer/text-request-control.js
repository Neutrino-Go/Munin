import {composerModelPicker,h} from './ui.js';
import {activeTextConnection,textModelKey} from './model-channel.js';

const efforts={default:'连接默认',none:'关闭',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最高'};
const tiers={auto:'跟随项目',flex:'Flex · 较慢省费',default:'标准',fast:'Fast · 2 倍费率'};
const connections=state=>state.assistantModel?.requestConnections||[];
const connectionLabel=connection=>connection?.modelDisplayName||connection?.model||connection?.name||'';

function connectionFor(state,taskId,connectionId,activeKey=state.assistantModel?.activeModelKey){
 const rule=state.tasks.find(task=>task.id===taskId);
 if(!connectionId&&(rule?.capability==='text'||activeKey))return activeTextConnection(state,activeKey);
 return connections(state).find(item=>item.id===(connectionId||rule?.connectionId));
}
export function textReasoningChoices(connection){
 const supported=connection?.reasoningOptions||[];
 const lunaDefault=connection?.provider==='OpenAI'&&connection.model==='gpt-6-luna'&&supported.includes('medium');
 if(lunaDefault)return supported.map(value=>value==='medium'?{value:'default',label:'中（默认）'}:{value,label:efforts[value]||value});
 return ['default',...supported].map(value=>({value,label:efforts[value]||value}));
}
export function textServiceTierChoices(connection){
 return ['auto',...(connection?.serviceTierOptions||[])].map(value=>({value,label:tiers[value]||value}));
}
let requestSequence=0;

export function textRequestControl(state,taskId,selection,{activeKey,readPreferences,onSelection}={}){
 const key='text-request-'+(++requestSequence),effortKey=key+'.effort',speedKey=key+'.speed';
 const pool=connections(state),options=pool.map(connection=>{
  const label=connectionLabel(connection);
  return {value:connection.id,label,detail:connection.name!==label?connection.name:'',connection};
 });
 let model=connectionFor(state,taskId,selection?.connectionId,activeKey);
 const initialSelection=connection=>{
  if(!connection)return {};
  return {
   ...readPreferences?.(textModelKey(connection)),connectionId:connection.id,
   shownConnection:connection.id,shownFingerprint:connection.fingerprint
  };
 };
 let selected=selection||initialSelection(model);
 if(selection?.shownFingerprint!==undefined&&selection.shownFingerprint!==model?.fingerprint)model=undefined;

 function readSettings(){
  const reasoning=textReasoningChoices(model),speeds=textServiceTierChoices(model);
  const controls=reasoning.length>1?[{
   key:effortKey,label:'推理强度',value:selected.reasoningEffort,resetValue:'default',options:reasoning
  }]:[];
  const speed=speeds.length>1?{
   key:speedKey,value:selected.serviceTier||'auto',options:speeds
  }:{description:'速度固定'};
  return {controls,speed};
 }
 function renderTrigger(){
  return composerModelPicker({key,value:model?.id,options,readSettings,onChange,disabled:!pool.length});
 }
 function onChange(setting,value){
  const field=document.querySelector('[data-text-request="'+key+'"]');
  if(!field)return;
  if(setting===key){
   model=pool.find(connection=>connection.id===value);
   selected=initialSelection(model);
   field.innerHTML=renderTrigger();
  }else{
   const attribute=setting===effortKey?'reasoningEffort':'serviceTier';
   selected={...selected,[attribute]:value};
  }
  field.dataset.requestSelection=JSON.stringify(selected);
  onSelection?.(selected);
 }
 return '<div class="text-request-control" data-text-request="'+key+'" data-request-selection="'+h(JSON.stringify(selected))+'">'+renderTrigger()+'</div>';
}
export function textRequestSelection(root){
 const field=root?.querySelector('[data-request-selection]');
 return field?JSON.parse(field.dataset.requestSelection):undefined;
}
export function textRequestOptions(state,taskId,selection){
 const effort=selection?.reasoningEffort||'default',serviceTier=selection?.serviceTier||'auto';
 if(!selection?.connectionId&&!selection?.shownConnection&&effort==='default'&&serviceTier==='auto')return undefined;
 const connection=connectionFor(state,taskId,selection?.connectionId);
 const stale=selection.shownConnection&&(connection?.id!==selection.shownConnection||connection?.fingerprint!==selection.shownFingerprint);
 if(!connection||stale||(effort!=='default'&&!connection.reasoningOptions?.includes(effort))||(serviceTier!=='auto'&&!connection.serviceTierOptions?.includes(serviceTier)))throw Error('模型连接或请求选项已更新，请重新选择');
 return {connectionId:connection.id,connectionFingerprint:connection.fingerprint,reasoningEffort:effort,...(serviceTier!=='auto'&&{serviceTier})};
}
