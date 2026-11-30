import {button,h,icon,providerIcon} from './ui.js';
import {activeTextConnection,textModelKey} from './model-channel.js';
import {textReasoningChoices,textServiceTierChoices} from './text-request-control.js';
import {imageModelKey,imageRequestPreferences} from './image-conversation.js';

export const connectionNames={text:'学习助手 API',image:'图像助手 API'};
const speedLabels={auto:'跟随项目',default:'标准',flex:'Flex · 较慢',fast:'Fast · 加速'};
const textLabel=model=>model.modelDisplayName||model.model||model.name;
const imageLabel=model=>model.label||model.model;

export function textConnectionControls(state,key,getPreferences){
 const model=activeTextConnection(state,key),modelKey=textModelKey(model);
 const choices=(state.assistantModel?.requestConnections||[]).map(connection=>({
  connection,value:textModelKey(connection),label:textLabel(connection),
  detail:connection.name!==textLabel(connection)?connection.name:''
 }));
 if(!model)return {choices,key:''};
 const {reasoningEffort,serviceTier}=getPreferences(modelKey);
 const reasons=textReasoningChoices(model),speeds=textServiceTierChoices(model)
  .map(option=>({...option,label:speedLabels[option.value]||option.label}));
 return {key:modelKey,model,label:textLabel(model),choices,
  reasonLabel:'推理强度',reasons:reasons.length>1?reasons:[],reason:reasoningEffort,
  speeds:speeds.length>1?speeds:[],speed:serviceTier,fixedSpeed:'固定速度'};
}

export function imageConnectionControls(status,key){
 const available=status?.models||[];
 const model=available.find(item=>imageModelKey(item)===key)||
  available.find(item=>imageModelKey(item)===imageModelKey(status?.connection))||available[0];
 const choices=available.map(connection=>({
  connection:{...connection,provider:connection.providerLabel}, value:imageModelKey(connection),label:imageLabel(connection),
  detail:connection.profileName!==imageLabel(connection)?connection.profileName:''
 }));
 if(!model)return {choices,key:''};
 const {thinkingLevel,choices:reasons,label,speedLabel}=imageRequestPreferences(model);
 return {key:imageModelKey(model),model,label:imageLabel(model),choices,reasons,reason:thinkingLevel,
  reasonLabel:label,speeds:[],fixedSpeed:speedLabel};
}

function reasonIndex(controls){
 return Math.max(0,controls.reasons.findIndex(option=>option.value===controls.reason));
}

function reasoningControls(channel,controls){
 const {reasons,reasonLabel}=controls;
 if(!reasons.length){
  return '<div class="model-current-setting"><span>'+icon('BrainCircuit')+h(reasonLabel)+'</span><strong class="muted">由模型决定</strong></div>';
 }
 const index=reasonIndex(controls),max=reasons.length-1,selected=reasons[index];
 return '<div class="model-current-setting"><label for="connection-rail-'+channel+'">'+icon('BrainCircuit')+h(reasonLabel)+
  '</label><strong data-connection-reason-label>'+h(selected.label)+'</strong></div>'+
  '<div class="composer-model-rail" style="--model-position:'+index/max+'"><canvas aria-hidden="true"></canvas>'+
  '<input id="connection-rail-'+channel+'" data-connection-reason type="range" min="0" max="'+max+'" step="1" value="'+index+
  '" aria-valuetext="'+h(selected.label)+'"></div>'+
  '<div class="composer-model-scale" aria-hidden="true"><span>'+h(reasons[0].label)+'</span><span>'+h(reasons[max].label)+'</span></div>';
}

function speedControls(channel,controls){
 const selected=controls.speeds.find(option=>option.value===controls.speed)||controls.speeds[0];
 if(!selected){
  return '<div class="model-current-setting model-current-speed"><span>'+icon('Zap')+'速度</span><strong class="muted">'+h(controls.fixedSpeed)+'</strong></div>';
 }
 const fast=controls.speed==='fast';
 const label='选择速度 · '+selected.label;
 return '<div class="model-current-setting model-current-speed"><span class="composer-model-speed-wrap">'+
  button(icon('Zap'),'connections.speed',channel,{aria:label})
   .replace('<button ','<button aria-haspopup="menu" aria-expanded="false" title="'+h(label)+'"'+(fast?' data-accelerated':'')+' ')+'</span>'+
  '<span>速度</span><strong data-connection-speed-label>'+h(selected.label)+'</strong></div>';
}

export function currentConnectionMarkup(channel,controls){
 const {key,model,label,choices,speed}=controls;
 const heading=connectionNames[channel]+'当前设置';
 if(!model){
  return '<section class="model-current-card" data-connection-current="'+channel+'" data-model-key="" aria-label="'+heading+
   '"><span class="model-current-kicker">当前使用</span><span class="muted">未选择模型</span></section>';
 }
 const connectionLabel=channel==='text'?model.name:model.profileName;
 const details=[...new Set([connectionLabel,model.model].filter(text=>text&&text!==label))];
 const provider=providerIcon(channel==='text'?model:{provider:model.providerLabel},channel==='text'?'BrainCircuit':'Image');
 const switchLabel='切换'+connectionNames[channel]+'模型 · '+label;
 const modelIcon=choices.length>1?button(provider,'connections.model',channel,{cls:'model-provider-button',aria:switchLabel})
  .replace('<button ','<button aria-haspopup="menu" aria-expanded="false" title="'+h(switchLabel)+'" '):provider;
 return '<section class="model-current-card" data-connection-current="'+channel+'" data-model-key="'+h(key)+'" aria-label="'+heading+
  '"'+(speed==='fast'?' data-accelerated':'')+'><span class="model-current-kicker">当前使用</span>'+
  '<div class="model-current-head"><div class="model-current-id">'+modelIcon+
  '<div><strong>'+h(label)+'</strong><small>'+h(details.join(' · ')||model.providerLabel||model.provider)+'</small></div></div>'+
  '</div><div class="model-current-settings">'+reasoningControls(channel,controls)+speedControls(channel,controls)+'</div></section>';
}

export function updateConnectionRail(input,options,index=input.valueAsNumber){
 const label=options[index]?.label;
 if(label===undefined)return;
 input.value=index;
 input.setAttribute('aria-valuetext',label);
 input.parentElement.style.setProperty('--model-position',index/Number(input.max));
 input.closest('[data-connection-current]').querySelector('[data-connection-reason-label]').textContent=label;
}

export function updateConnectionValues(panel,controls){
 const rail=panel.querySelector('[data-connection-reason]');
 if(rail&&controls.reasons.length)updateConnectionRail(rail,controls.reasons,reasonIndex(controls));
 const accelerated=controls.speed==='fast';
 panel.toggleAttribute('data-accelerated',accelerated);
 const speed=panel.querySelector('[data-action="connections.speed"]');
 const chosen=controls.speeds.find(option=>option.value===controls.speed)||controls.speeds[0];
 if(speed&&chosen){
  const label='选择速度 · '+chosen.label;
  speed.setAttribute('aria-label',label);
  speed.title=label;
  speed.toggleAttribute('data-accelerated',accelerated);
  panel.querySelector('[data-connection-speed-label]').textContent=chosen.label;
 }
}
