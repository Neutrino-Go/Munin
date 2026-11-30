import * as U from './ui.js';
import {scienceHtml} from './science-text.js';
import {createSelectionTools} from './assistant-selection.js';
import {chatDisplayText,chatRichHtml,chatTitleHtml} from './chat-rich-text.js';
import {encodeComposerFiles,safeThumbnail} from './assistant-files.js';
import {APP_NAME,STATUS,uid} from './config.js';
import {imageIdentity,modelChannelBadge,textTaskIdentity} from './model-channel.js';
import {textReasoningChoices,textRequestOptions,textServiceTierChoices} from './text-request-control.js';
import {groupHistory,historyModelIcon,historyTabId,historyTabs,historyTime,historyTools,nextHistoryTab} from './chat-history-ui.js';
const {h,icon,button:b,combo,field,nav,showDialog,dialogValue,toast}=U;
const statusName={recorded:'已记录',planned:'计划处理',done:'用户标记已完成'};
const assistantModes=['study','product'];
const viewPreferenceKey='munin.assistant-views.v1';
const modelKeyFor=(id,model)=>id&&model?JSON.stringify([id,model]):'';
const legacyModelKey=modelKeyFor('@legacy','早期记录');
const savedModelName=key=>{try{return JSON.parse(key)[1]||'';}catch{return '';}};
const scopeKey=(mode,modelKey)=>`${mode}:${modelKey}`;
const separateMode=(state,mode)=>state[mode==='study'?'conversations':'improvements'];
const threadDate=record=>String(record.messages?.at(-1)?.createdAt||record.updatedAt||record.createdAt||'');
const latestFirst=(a,b)=>threadDate(b).localeCompare(threadDate(a));

function threadModelSource(record,jobs,connections){
 for(const message of record?.messages||[]){
  const job=jobs.get(message.jobId);
  if(!job?.connectionId)continue;
  const matched=job.connectionFingerprint&&connections.get(job.connectionId);
  const model=job.modelIdentity?.model||job.runs?.find(run=>run.requestedModel)?.requestedModel||(matched?.fingerprint===job.connectionFingerprint?matched?.model:'');
  const key=modelKeyFor(job.connectionId,model);
  if(key)return {key,job,model};
 }
 return {key:legacyModelKey};
}
const threadModel=(record,jobs,connections)=>threadModelSource(record,jobs,connections).key;
export function feedbackMessages(record){
 if(record?.messages?.length)return record.messages;
 return record?[{id:record.id+'-original',role:'user',text:record.problem+(record.expected?'\n\n希望：'+record.expected:''),createdAt:record.createdAt,page:record.page},{id:record.id+'-receipt',role:'receipt',text:'历史反馈已保存在本机。',createdAt:record.createdAt}]:[];
}
export function assistantPrompt(kind,label){
 label=String(label).slice(0,500);
 if(kind==='compare')return '请对比“'+label+'”中容易混淆的概念，用简短的话说明区别与联系。';
 if(kind==='quiz')return '请围绕“'+label+'”提出3个复习问题，先不提供答案。';
 return '请解释“'+label+'”的核心含义、适用条件和常见混淆。';
}
function setupPanelResize(panel,handle){
 const storageKey='munin.assistant.panel-width',minWidth=320,maxWidth=760,reserveWidth=480,defaultWidth=440;
 const shell=panel.closest('#app');
 let preferred=defaultWidth,current,min,max,drag;
 try{const saved=Number(localStorage.getItem(storageKey));if(saved>=minWidth&&saved<=maxWidth)preferred=saved;}catch{}
 function layout(){
  min=Math.min(minWidth,innerWidth);
  max=Math.min(maxWidth,Math.max(min,innerWidth-reserveWidth));
  current=Math.round(Math.max(min,Math.min(max,preferred)));
  shell.style.setProperty('--assistant-width',current+'px');
  handle.setAttribute('aria-valuemin',min);
  handle.setAttribute('aria-valuemax',max);
  handle.setAttribute('aria-valuenow',current);
  handle.setAttribute('aria-valuetext',current+' 像素');
 }
 function setWidth(value){
  const next=Math.round(Math.min(max,Math.max(min,value)));
  if(next!==current){preferred=Math.max(minWidth,next);layout();}
 }
 function save(){try{localStorage.setItem(storageKey,String(preferred));}catch{}}
 handle.addEventListener('pointerdown',event=>{
  if(event.button!==0||drag||max<=min)return;
  event.preventDefault();
  handle.focus({preventScroll:true});
  drag={id:event.pointerId,x:event.clientX,width:current,preferred};
  handle.setPointerCapture(event.pointerId);
  shell.classList.add('assistant-resizing');
 });
 handle.addEventListener('pointermove',event=>{if(drag?.id===event.pointerId)setWidth(drag.width+drag.x-event.clientX);});
 handle.addEventListener('pointercancel',event=>{if(drag?.id===event.pointerId){preferred=drag.preferred;layout();}});
 handle.addEventListener('lostpointercapture',event=>{
  if(drag?.id!==event.pointerId)return;
  if(drag.preferred!==preferred)save();
  drag=null;
  shell.classList.remove('assistant-resizing');
 });
 handle.addEventListener('keydown',event=>{
  const step=event.shiftKey?40:12;
  const width={ArrowLeft:current+step,ArrowRight:current-step,Home:min,End:max}[event.key];
  if(width===undefined)return;
  event.preventDefault();
  setWidth(width);
  save();
 });
 handle.addEventListener('dblclick',()=>{preferred=defaultWidth;layout();save();});
 window.addEventListener('resize',layout);
 layout();
 return layout;
}

export function createAssistant({rpc,getState,getRoute,navigate,onDirty,onApplied,getTextModelKey,setTextModelKey,onRequestPreferenceChange,renderAnswerPlan}){
 let initialized=false,open=false,mode='study',text='',product={page:'',problem:'',expected:'',threadId:''},conversationId='',materialId='',chapterId='',includeHistory=true,historyOpen=false,historyQuery='',timer,saving=false,sending=false,unsaved=false,queue=Promise.resolve(),editingStatus='recorded',sourceStamp=null,suggestedTarget='',lastSuggestedText='',sourceIssue=null,scopePicker=null,quotes=[],archivedView=false,attachmentIds=[],picking=false,attachmentMenu=false,dragging=false;
 let historyModel='',historySelection='',historyScroll=0,resetHistoryScroll=false;
 let resetChatScroll=false,pendingModelSync=false,draftSaveAttempt=0,previewRevision=0;
 let indexedJobs,jobIndex,chatState,chatRoute,chatPreviewRevision,historyIndex;
 const feedbackIndexes=new WeakMap();
 const imagePreviews=new Map(),transfers=new Map(),selectedModels=new Map(),modelViews=new Map(),requestViews=new Map(),chatViews=new Map();
 const models=s=>s.assistantModel?.requestConnections||[];
 const configuredModel=s=>{
  const key=getTextModelKey?.();
  return s.connections.find(c=>key&&modelKeyFor(c.id,c.model)===key)||s.connections.find(c=>c.id===s.tasks.find(t=>t.id==='assistant')?.connectionId);
 };
 const defaultModelKey=s=>{const c=configuredModel(s)||models(s)[0];return modelKeyFor(c?.id,c?.model);};
 const activeModelKey=(m=mode,s=getState())=>selectedModels.get(m)||defaultModelKey(s);
 const modelFor=(key,s=getState())=>models(s).find(connection=>modelKeyFor(connection.id,connection.model)===key);
 const currentModel=(s=getState())=>modelFor(activeModelKey(mode,s),s);
 const requestReady=s=>{
  const model=currentModel(s);
  return !!model&&(model.id!==s.assistantModel?.connectionId||s.assistantModel?.connected);
 };
 const activeView=()=>modelViews.get(scopeKey(mode,activeModelKey()));
 const requestView=(key=activeModelKey())=>requestViews.get(key)||modelViews.get(scopeKey(mode,key))||
  modelViews.get(scopeKey(mode==='study'?'product':'study',key))||{};
 function readRequestPreferences(key,model){
  const {reasoningEffort,serviceTier,previousServiceTier}=requestView(key);
  const reasons=textReasoningChoices(model),speeds=textServiceTierChoices(model);
  const validSpeed=value=>speeds.some(option=>option.value===value);
  return {
   reasoningEffort:reasons.some(option=>option.value===reasoningEffort)?reasoningEffort:'default',
   serviceTier:validSpeed(serviceTier)?serviceTier:'auto',
   ...(previousServiceTier!=='fast'&&validSpeed(previousServiceTier)&&{previousServiceTier})
  };
 }
 function requestPreferences(key){
  if(!getState())return {reasoningEffort:'default',serviceTier:'auto'};
  init();
  const target=key||getTextModelKey?.()||activeModelKey();
  return readRequestPreferences(target,modelFor(target));
 }
 const host=document.getElementById('assistant-panel'),sidebarParent=host.parentElement,sidebarNext=host.nextSibling,threadDrafts=new Map();
 const resizeHandle=document.getElementById('assistant-resizer');
 let wide=false,pendingFocus='';
 const visible=()=>wide||open;
 const selectionTools=createSelectionTools(host,{
  available:()=>visible()&&!historyOpen&&!getState()?.closedRound&&!U.dialogOpen(),
  canQuote:()=>!isArchived()
 });
 function place(mount,focused){
  if(wide||mount)chatViews.clear();
  wide=!!mount;
  host.classList.toggle('assistant-workflow-wide',wide);
  if(mount){if(host.parentElement!==mount)mount.append(host);}
  else if(host.parentElement!==sidebarParent)sidebarParent.insertBefore(host,sidebarNext);
  if(focused&&host.contains(focused))focused.focus({preventScroll:true});
 }
 const requestPanelWidth=setupPanelResize(host,resizeHandle);
 const threadKey=(m,id,modelKey=activeModelKey(m))=>JSON.stringify([m,id||'',id?'':modelKey]);
 const activeId=()=>mode==='study'?conversationId:product.threadId,threadTitle=(record,m=mode)=>record?.title||(m==='study'?'新对话':record?.problem||'新反馈'),activeThread=()=>separateMode(getState(),mode).find(x=>x.id===activeId()),isArchived=()=>!!activeThread()?.archivedAt,emptyDraft=d=>!d.text.trim()&&!d.quotes?.length&&!d.attachmentIds?.length;
 function setActiveThread(id){if(mode==='study')conversationId=id;else product.threadId=id;}
 function jobLookup(s=getState()){
  if(indexedJobs!==s.jobs){indexedJobs=s.jobs;jobIndex=new Map(s.jobs.map(job=>[job.id,job]));}
  return jobIndex;
 }
 function modelLookup(s=getState()){
  const choices=new Map(models(s).map(connection=>[connection.id,connection]));
  for(const c of s.connections)if(!choices.has(c.id)&&c.testedFingerprint)choices.set(c.id,{model:c.model,fingerprint:c.testedFingerprint});
  return choices;
 }
 function rememberView(){
  const modelKey=activeModelKey();
  const {reasoningEffort='default',serviceTier}=requestView();
  if(modelKey)modelViews.set(scopeKey(mode,modelKey),{mode,modelKey,threadId:activeId(),reasoningEffort,...(serviceTier&&serviceTier!=='auto'&&{serviceTier})});
 }
 function saveViewPreferences(){
  rememberView();
  try{window.localStorage.setItem(viewPreferenceKey,JSON.stringify({mode,views:[...modelViews.values()],requests:[...requestViews]}));}catch{}
 }
 function setRequestPreference(key,field,value,{fromComposer=false}={}){
  if(!getState()||getState().closedRound)return false;
  init();
  const model=modelFor(key);
  if(!model)return false;
  const choices=field==='reasoningEffort'?textReasoningChoices(model):field==='serviceTier'?textServiceTierChoices(model):[];
  if(choices.length<2||!choices.some(option=>option.value===value))return false;
  const previous=readRequestPreferences(key,model);
  if(previous[field]===value)return false;
  requestViews.set(key,{
   ...previous,[field]:value,
   ...(field==='serviceTier'&&value==='fast'&&{previousServiceTier:previous.serviceTier})
  });
  saveViewPreferences();
  if(fromComposer)onRequestPreferenceChange?.(key);
  else if(key===activeModelKey())U.closeComposerModelMenu('assistant.model');
  return true;
 }
 function restoreViewPreferences(){
  try{
   const saved=JSON.parse(window.localStorage.getItem(viewPreferenceKey)||'null');
   if(!saved)return mode;
   for(const view of saved.views||[])modelViews.set(scopeKey(view.mode,view.modelKey),view);
   for(const [key,options] of saved.requests||[])requestViews.set(key,options);
   return assistantModes.includes(saved.mode)?saved.mode:mode;
  }catch{return mode;}
 }
 function stampFor(id,chapter){const m=getState().materials.find(x=>x.id===id);return m&&chapter&&Number.isSafeInteger(m.version)&&m.version>0&&typeof m.hash==='string'&&m.hash?{materialId:id,chapterId:chapter,materialVersion:m.version,sourceHash:m.hash,sourceTopic:m.topic}:null;}
 function selectRange(id,chapter,stamp){sourceIssue=null;materialId=id||'';chapterId=materialId?chapter||'':'';const raw=materialId?stamp||stampFor(materialId,chapterId):null;sourceStamp=raw?{materialId:raw.materialId,chapterId:raw.chapterId,materialVersion:raw.materialVersion,sourceHash:raw.sourceHash,...(raw.sourceTopic?{sourceTopic:raw.sourceTopic}:{})}:null;}
 function validRange(stamp){const m=stamp&&getState().materials.find(x=>x.id===stamp.materialId);return !!(m&&!m.needsRebind&&m.status!=='missing'&&m.version===stamp.materialVersion&&m.hash===stamp.sourceHash&&(!stamp.sourceTopic||m.topic===stamp.sourceTopic)&&m.chapters?.some(ch=>ch.id===stamp.chapterId));}
 function clearRange(){materialId='';chapterId='';sourceStamp=null;sourceIssue=null;}
 function markSourceIssue(reason='index-changed',detail={}){const m=getState().materials.find(x=>x.id===(detail.materialId||materialId));sourceIssue={materialId:detail.materialId||materialId,materialName:detail.materialName||m?.name||'所选资料',reason,...(detail.message?{message:detail.message}:{})};}
 function currentTopic(){const s=getState(),r=getRoute(),source=currentSource(),topic=r.topic||source?.material.topic||s.materials.find(m=>m.id===(r.name==='material'?r.id:r.materialId))?.topic;return topic&&s.knowledge?.[topic]?{id:topic,name:s.knowledge[topic]}:null;}
 function scopeMaterials(topic){return getState().materials.filter(m=>m.topic===topic&&m.chapters?.length&&!m.needsRebind&&m.status!=='missing');}
 function scopePickerBody(){const candidates=scopeMaterials(scopePicker.topic),m=candidates.find(x=>x.id===scopePicker.materialId);return '<p class="muted">当前主题：'+h(scopePicker.name)+'。选择本次要附的资料与章节，问题仍保留在草稿中。</p>'+combo('资料','assistant.scope.material',scopePicker.materialId,[{value:'',label:'请选择资料'},...candidates.map(m=>({value:m.id,label:m.name}))])+combo('章节','assistant.scope.chapter',scopePicker.chapterId,[{value:'',label:'请选择章节'},...(m?.chapters||[]).map(ch=>({value:ch.id,label:ch.title}))],{disabled:!m});}
 function sourceNotice(){if(!sourceIssue)return '';const issue=sourceIssue,message=({'index-changed':'索引版本或归属已更新，请重新选择资料与章节。',changed:'原文件与当前索引不一致，更新索引后可据新版提问。',missing:'原文件暂不可读取，请检查文件位置或重新绑定。',rebind:'原文件需要重新绑定，请重新关联资料。'})[issue.reason]||issue.message||'请先核对所选资料的当前版本。',rebind=['missing','rebind'].includes(issue.reason);return '<section class="assistant-source-issue" role="alert"><strong>'+h(issue.materialName)+'</strong><p>'+h(message)+'</p><p class="subtle">本次未发送问题；草稿与历史已保留。</p><div>'+(rebind?nav('重新绑定资料',{name:'material',id:issue.materialId,returnLocation:{...getRoute()}},{cls:'assistant-text-action'}):b('更新索引','assistant.source.update',issue.materialId,{cls:'assistant-text-action'}))+b('改为一般问答','assistant.general','',{cls:'assistant-text-action'})+'</div>'+(!rebind?'<p class="subtle">更新入口仅创建本地预览，不自动分析。</p>':'')+'</section>';}
 function canStoreDraft(m=mode,id=activeId()){return threadDrafts.has(threadKey(m,id))||threadDrafts.size<100||[...threadDrafts.values()].some(emptyDraft);}
 const currentTransfers=()=>[...transfers.values()].filter(t=>t.threadKey===threadKey(mode,activeId()));
 function capacityNotice(){toast('已保留100份未发送草稿，请先发送或清空一份；历史仍可查看。',true);}
 function remember(){
  rememberView();
  const value={mode,threadId:activeId()||'',...(!activeId()?{modelKey:activeModelKey()}:{}),text:mode==='study'?text:product.problem+(product.expected?'\n\n希望：'+product.expected:''),page:mode==='product'?product.page:'',quotes:structuredClone(quotes),attachmentIds:[...attachmentIds]};if(mode==='study'){Object.assign(value,{includeHistory,suggestedTarget});if(!materialId)Object.assign(value,{materialId:'',chapterId:''});else if(sourceStamp)Object.assign(value,sourceStamp);}
  const key=threadKey(mode,activeId());if(!threadDrafts.has(key)&&threadDrafts.size>=100){const empty=[...threadDrafts].find(([,draft])=>emptyDraft(draft));if(empty)threadDrafts.delete(empty[0]);else if(emptyDraft(value))return;else throw Error('草稿容量已满，当前输入仍保留，请先发送或清空现有草稿。');}threadDrafts.set(key,value);
 }
 function init(){
  const s=getState();if(initialized||!s)return;
  const d=s.assistantDraft||{};
  text=d.text||'';
  try{product=JSON.parse(d.product||'{}');if(!product||typeof product!=='object'||Array.isArray(product))product={problem:d.product||''};}catch{product={problem:d.product||''};}
  product=Object.fromEntries(['page','problem','expected','threadId'].map(key=>[key,typeof product[key]==='string'?product[key]:'']));
  conversationId=d.conversationId||'';
  mode=d.mode==='product'?'product':'study';
  const jobs=jobLookup(s),connections=modelLookup(s);
  for(const m of assistantModes){
   const id=m==='study'?conversationId:product.threadId;
   const legacy=separateMode(s,m).find(item=>item.id===id);
   selectedModels.set(m,d.modelScopes?.selected?.[m]||(legacy?threadModel(legacy,jobs,connections):defaultModelKey(s)));
  }
  for(const view of d.modelScopes?.views||[])modelViews.set(scopeKey(view.mode,view.modelKey),view);
  for(const item of d.threadDrafts||[]){
   const modelKey=item.modelKey??activeModelKey(item.mode,s);
   threadDrafts.set(threadKey(item.mode,item.threadId,modelKey),item.threadId?item:{...item,modelKey});
  }
  materialId=d.materialId||'';chapterId=d.chapterId||'';
  sourceStamp=d.sourceStamp?.materialId===materialId&&d.sourceStamp?.chapterId===chapterId?d.sourceStamp:stampFor(materialId,chapterId);
  includeHistory=d.includeHistory!==false;
  quotes=structuredClone(d.quotes||[]);attachmentIds=[...(d.attachmentIds||[])];
  const inactive=mode==='study'?'product':'study';
  const inactiveId=inactive==='study'?conversationId:product.threadId,inactiveText=inactive==='study'?text:product.problem+(product.expected?'\n\n希望：'+product.expected:'');
  const inactiveKey=threadKey(inactive,inactiveId);
  if(inactiveText&&!threadDrafts.has(inactiveKey)){
   const legacyDraft={mode:inactive,threadId:inactiveId,text:inactiveText};
   if(!inactiveId)legacyDraft.modelKey=activeModelKey(inactive,s);
   if(inactive==='product')legacyDraft.page=product.page;
   else Object.assign(legacyDraft,sourceStamp||{},{includeHistory});
   if(threadDrafts.size<100)threadDrafts.set(inactiveKey,legacyDraft);
  }
  if(threadDrafts.has(threadKey(mode,activeId())))restoreDraft(activeId());
  else if(canStoreDraft())remember();
  const savedMode=restoreViewPreferences();
  const sharedKey=getTextModelKey?.();
  if(savedMode!==mode){mode=savedMode;restoreDraft(activeId());}
  const key=sharedKey||activeModelKey(),view=activeView();
  if(key!==activeModelKey()||view&&view.threadId!==activeId())switchModel(key);
  initialized=true;
 }
 const draft=()=>{
  remember();
  return {text,product:JSON.stringify(product),conversationId,materialId,chapterId,mode,includeHistory,quotes:structuredClone(quotes),attachmentIds:[...attachmentIds],...(sourceStamp?{sourceStamp}:{}),threadDrafts:[...threadDrafts.values()],modelScopes:{selected:Object.fromEntries(assistantModes.map(m=>[m,activeModelKey(m)])),views:[...modelViews.values()]}};
 };
 function draftStatus(){onDirty();const status=host.querySelector('#assistant-draft-state');if(status)status.textContent=unsaved?'草稿等待保存':saving?'草稿保存中':'草稿已保存';}
 function schedule(){if(!unsaved){unsaved=true;draftStatus();}clearTimeout(timer);timer=setTimeout(()=>flush().catch(e=>toast('草稿尚未保存：'+e.message,true)),750);}
 async function flush(){
  clearTimeout(timer);
  if(!unsaved)return queue;
  const d=draft(),attempt=++draftSaveAttempt;
  unsaved=false;saving=true;draftStatus();
  const operationKey=uid();
  queue=queue.catch(()=>{}).then(()=>rpc('assistant.draft',{draft:d,operationKey,compactDraft:true}));
  try{await queue;}catch(error){if(attempt===draftSaveAttempt)unsaved=true;throw error;}finally{
   if(attempt===draftSaveAttempt){saving=false;draftStatus();}
  }
 }
 function currentSource(){const s=getState(),r=getRoute(),node=s.galaxy?.nodes?.find(n=>n.id===r.nodeId),q=s.questions.find(q=>q.id===(r.id||r.questionId)),m=s.materials.find(m=>m.id===(r.name==='reader'?r.id:r.materialId||node?.materialId||q?.sourceId)),chapter=r.chapterId||node?.references?.[0]?.chapterId||q?.anchorId;if(m?.chapters?.some(ch=>ch.id===chapter))return {material:m,chapterId:chapter,label:node?.title||q?.displayTitle||q?.title||m.chapters.find(ch=>ch.id===chapter).title};return null;}
 function restoreDraft(id){
  sourceIssue=null;const d=threadDrafts.get(threadKey(mode,id));quotes=structuredClone(d?.quotes||[]);attachmentIds=[...(d?.attachmentIds||[])];if(mode==='study'){
    text=d?.text||'';suggestedTarget=d?.suggestedTarget||'';lastSuggestedText=suggestedTarget?text:'';includeHistory=d?.includeHistory!==false;
   if(d&&Object.hasOwn(d,'materialId')){if(!d.materialId)clearRange();else if(validRange(d))selectRange(d.materialId,d.chapterId,d);else selectRange(d.materialId,d.chapterId,d);}
    else {const last=getState().conversations.find(x=>x.id===id)?.messages.at(-1),binding=last?.binding;if(binding?.materialId)selectRange(binding.materialId,binding.chapterId,{materialId:binding.materialId,chapterId:binding.chapterId,materialVersion:binding.materialVersion,sourceHash:binding.sourceHash,sourceTopic:binding.topic});else clearRange();}
  }else{product.problem=d?.text||'';product.page=d?.page||getState().improvements.find(x=>x.id===id)?.page||document.querySelector('#main h1')?.textContent||getRoute().name;product.expected='';}
 }
 function switchModel(key,threadId){
  const s=getState();
  const storedView=modelViews.get(scopeKey(mode,key));
  remember();
  selectedModels.set(mode,key);
  const records=separateMode(s,mode),jobs=jobLookup(s),connections=modelLookup(s);
  const storedId=storedView?.threadId,storedRecord=records.find(item=>item.id===storedId);
  const restoredId=storedId===''||storedRecord&&threadModel(storedRecord,jobs,connections)===key?storedId:undefined;
  let latest;
  if(restoredId===undefined){
   for(const record of records){
    if(!record.archivedAt&&threadModel(record,jobs,connections)===key&&(!latest||latestFirst(record,latest)<0))latest=record;
   }
  }
  setActiveThread(threadId??restoredId??latest?.id??'');
  restoreDraft(activeId());
  attachmentMenu=false;resetChatScroll=true;
 }
 function openModel(key,threadId){
  if(sending||picking||key===activeModelKey()&&threadId===undefined)return;
  switchModel(key,threadId);
  if(models(getState()).some(model=>modelKeyFor(model.id,model.model)===key))setTextModelKey?.(key);
  saveViewPreferences();render();
 }
 function syncTextModel(){
  init();
  if(sending||picking){pendingModelSync=true;return;}
  const key=getTextModelKey?.();
  if(key&&key!==activeModelKey()){switchModel(key);saveViewPreferences();render();}
 }
 function modelPicker(s){
  const key=activeModelKey(mode,s),current=currentModel(s),pool=models(s);
  const options=pool.map(connection=>{
   const label=connection.modelDisplayName||connection.model;
   return {value:modelKeyFor(connection.id,connection.model),label,detail:connection.name===label?'':connection.name,connection};
  });
  if(!current)options.unshift({value:key,label:savedModelName(key)||'未选择模型',connection:key?connectionForKey(s,key):configuredModel(s),disabled:true});
  return U.composerModelPicker({key:'assistant.model',value:key,options,disabled:!pool.length||sending||picking,fallback:'Bot',
   readSettings:()=>{
    const {reasoningEffort,serviceTier,previousServiceTier}=readRequestPreferences(key,current);
    const reasoning=textReasoningChoices(current),tiers=textServiceTierChoices(current);
    const controls=reasoning.length>1?[{key:'assistant.effort',label:'推理强度',resetValue:'default',value:reasoningEffort,options:reasoning}]:[];
    const speed=tiers.length>1?{key:'assistant.serviceTier',value:serviceTier,previousValue:previousServiceTier,options:tiers}:{description:'速度固定'};
    return {controls,speed};
   }});
 }
 function connectionForKey(s,key){return s.connections.find(connection=>modelKeyFor(connection.id,connection.model)===key);}
 function requestSelection(s){
  const model=currentModel(s);
  if(!model)return undefined;
  const {reasoningEffort,serviceTier}=readRequestPreferences(activeModelKey(),model);
  return {
   connectionId:model.id,reasoningEffort,
   ...(model.serviceTierOptions?.includes(serviceTier)&&{serviceTier}),
   shownConnection:model.id,shownFingerprint:model.fingerprint
  };
 }
 function sourceLabel(binding,s){if(!binding)return '一般问答';if(binding.mode==='retrieval'){const sources=binding.sources||[],old=sources.some(item=>{const m=s.materials.find(m=>m.id===item.materialId);return !m||m.version!==item.materialVersion||m.hash!==item.sourceHash;});return '自动检索 · '+binding.paragraphs.length+'处片段'+(old?'（历史版本依据）':'');}const m=s.materials.find(m=>m.id===binding.materialId),stale=!m||m.version!==binding.materialVersion||m.hash!==binding.sourceHash||m.topic!==binding.topic;return (m?.name||'历史资料')+' / '+binding.chapterTitle+' · 索引v'+binding.materialVersion+(stale?'（旧版来源）':'');}
 function connectionButton(label,id,options){return b(label,'text.connection.open',id?{id}:{assistant:true},options);}
 function firstConnectionHint(connection){
  const state=connection?.hasCredential||connection?.provider==='本地模型';
  return '<div class="assistant-connection-hint assistant-first-connection" role="status"><span>'+
   (state?'先测试文本 API，连接通过后即可发送。':'添加并测试文本 API 后即可问答。')+'</span>'+
   b(icon('Settings')+'配置文本 API','assistant.connection.configure','',{cls:'assistant-text-action'})+'</div>';
 }
 function prepareConnectionReturn(){
  const s=getState();
  if(requestReady(s))return;
  const model=models(s).find(item=>item.id!==s.assistantModel?.connectionId||s.assistantModel.connected);
  if(!model)return;
  const key=modelKeyFor(model.id,model.model);
  // Keep the open conversation and its draft when the first usable model is selected.
  selectedModels.set(mode,key);
  setTextModelKey?.(key);
  saveViewPreferences();
  schedule();
 }
  function connectionHint(s,connection){const reason=connection?.id===s.assistantModel?.connectionId?s.assistantModel?.health?.reason:null,message=({'credential-unavailable':'凭据服务暂不可用，恢复后可重试原问题。','credential-recovery':'密钥需要恢复，原问题已保留。','auth-failed':'当前服务未接受密钥，请核对后完成文本测试。','text-test-required':'请先完成此连接的文本测试。'})[reason]||(connection?connection.hasCredential||connection.provider==='本地模型'?'请先完成此连接的文本测试。':'请保存此连接的密钥，再完成文本测试。':'请选择可用模型。'),id=connection?.id;return '<div class="assistant-connection-hint" role="status"><span>'+h(message)+'</span>'+connectionButton(reason==='text-test-required'?'去文本测试':reason==='auth-failed'?'核对连接密钥':'处理连接',id,{cls:'assistant-text-action'})+'</div>';}
 function jobConnectionIssue(job){const error=job?.error;if(!error)return null;if(error.code==='CREDENTIAL_UNAVAILABLE'||error.code==='CREDENTIAL'&&['temporary','unavailable'].includes(error.details?.reason))return {label:'凭据服务暂不可用'};if(error.code==='CREDENTIAL')return {label:'密钥需要恢复'};if(error.code==='AUTH'||error.details?.httpStatus===401||error.code==='HTTP'&&/HTTP\s*401\b/.test(error.message||''))return {label:'服务身份验证失败',requiresTest:true};if(error.code==='CAPABILITY')return {label:'需要完成文本测试',requiresTest:true};return null;}
 function retryAvailable(job,s,issue){if(!issue?.requiresTest)return true;return job.textRequestOptions?!!s.assistantModel?.requestConnections?.some(c=>c.id===job.connectionId):!!s.assistantModel?.connected;}
 function retrievalWarnings(job){const warnings=job?.retrievalInfo?.warnings||[];return warnings.length?'<div class="assistant-retrieval-warning" role="status"><p>以下资料与索引未同步，已跳过相关片段：</p>'+warnings.map(w=>'<div><span>'+h(w.materialName)+'</span>'+(w.reason==='missing'||w.reason==='rebind'?nav('重新绑定',{name:'material',id:w.materialId,returnLocation:{...getRoute()}},{cls:'assistant-message-action'}):b('更新索引','assistant.source.update',w.materialId,{cls:'assistant-message-action'}))+'</div>').join('')+'</div>':'';}
 function citationLinks(result,binding){const seen=new Set(),groups=new Map();for(const c of result.citations||[]){const p=binding?.mode==='retrieval'?binding.paragraphs.find(p=>p.index===c.paragraph):null,id=p?.materialId||binding?.materialId,chapterId=p?.chapterId||binding?.chapterId,version=p?.materialVersion||binding?.materialVersion,paragraph=p?.sourceIndex??c.paragraph,key=[id,version,chapterId,paragraph].join(':');if(!id||seen.has(key))continue;seen.add(key);const groupKey=[id,version,chapterId].join(':'),item={paragraph,table:p?.table,route:{name:'reader',id,version,chapterId,paragraphIndex:paragraph,returnLocation:{...getRoute(),returnLocation:undefined}}};if(!groups.has(groupKey))groups.set(groupKey,{key:groupKey,label:p?p.materialName+' · '+p.chapterTitle:binding?.chapterTitle||'原文依据',items:[]});groups.get(groupKey).items.push(item);}return [...groups.values()].map(group=>group.items.length===1?nav(h(group.label),group.items[0].route):'<details class="assistant-source-group" data-assistant-details="'+h('source-'+group.key)+'"><summary>'+h(group.label)+'<span>'+group.items.length+'处依据</span>'+icon('ChevronDown')+'</summary><div>'+group.items.map(item=>nav(item.table?'表格第'+(item.table.row+1)+'行 · 第'+(item.table.col+1)+'列':'原文第'+(item.paragraph+1)+'段',item.route)).join('')+'</div></details>').join('');}
 function quoteCards(items,editable=false){return (items||[]).map(q=>'<div class="assistant-quote-card"><details data-assistant-details="'+h('quote-'+q.id)+'"><summary>'+icon('BookOpen')+'<span><strong>引用 · '+h(q.sourceLabel||'对话内容')+'</strong><small>'+h(q.text.replace(/\s+/g,' ').slice(0,76))+'</small></span>'+icon('ChevronDown')+'</summary><blockquote>'+h(q.text)+'</blockquote></details>'+(editable?b(icon('X'),'assistant.quote.remove',q.id,{aria:'移除此引用',cls:'assistant-message-action'}):'')+'</div>').join('');}
 function previewKey(item){return item.id+':'+(item.sourceHash||'');}
 function loadPreview(item,retry=false){if(item?.kind!=='image'||item.status==='unavailable'||getState()?.closedRound)return;const key=previewKey(item);if(imagePreviews.has(key)&&!retry)return;imagePreviews.set(key,{status:'pending'});Promise.resolve().then(async()=>{try{const result=await rpc('assistant.attachments.preview',{id:item.id});if(!safeThumbnail(result))throw Error('缩略图暂不可用');if(getState()?.closedRound)return;imagePreviews.set(key,{status:'ready',...result});}catch{if(getState()?.closedRound)return;imagePreviews.set(key,{status:'failed'});}while(imagePreviews.size>32)imagePreviews.delete(imagePreviews.keys().next().value);previewRevision++;if(visible())render();});}
 function attachmentCards(ids,editable=false){if(!ids?.length)return '';const records=ids.map(id=>getState().assistantAttachments?.find(x=>x.id===id)||{id,name:'附件暂不可用',warning:'请移除此附件并重新选择。'}),items=(editable?[...records].sort((a,b)=>Number(b.kind==='image')-Number(a.kind==='image')):records).map(item=>{if(editable)loadPreview(item);const preview=imagePreviews.get(previewKey(item)),visual=item.kind==='image'?'<span class="assistant-image-preview">'+(preview?.status==='ready'?'<img src="'+h(preview.dataUrl)+'" alt="'+h(item.name)+'缩略图" width="48" height="48">':icon('Image'))+'</span>':icon('FileText');return '<div class="assistant-attachment-chip">'+visual+'<span><strong title="'+h(item.name)+'">'+h(item.name)+'</strong><small>'+h(item.warning||[item.extension?.replace(/^\./,''),item.size?Math.max(1,Math.ceil(item.size/1024))+' KB':''].filter(Boolean).join(' · '))+'</small>'+(editable&&preview?.status==='pending'?'<small>正在生成缩略图…</small>':editable&&preview?.status==='failed'?'<button type="button" data-assistant-preview-retry="'+h(item.id)+'">重试缩略图</button>':'')+'</span>'+(editable?b(icon('X'),'assistant.attachment.remove',item.id,{aria:'移除附件“'+item.name+'”',cls:'assistant-message-action'}):'')+'</div>';}).join('');return '<details class="assistant-attachments" data-assistant-attachments="'+h(JSON.stringify(ids))+'" data-assistant-details="'+h((editable?'draft':'message')+'-files-'+ids.join('-'))+'"'+(editable||ids.length<=3?' open':'')+'><summary>'+icon('Folder')+'已附 '+ids.length+' 个文件'+icon('ChevronDown')+'</summary><div>'+items+'</div></details>';}
 function transferCards(){return currentTransfers().map(t=>'<div class="assistant-transfer '+(t.status==='failed'?'has-error':'')+'" role="status">'+(t.status==='pending'?'<span class="spinner" aria-hidden="true"></span>':icon('CircleAlert'))+'<span><strong>'+h(t.files.map(f=>f.name||'粘贴图片').join('、'))+'</strong><small>'+h(t.status==='pending'?'正在添加附件…':t.error)+'</small></span>'+(t.status==='failed'?'<button type="button" data-assistant-transfer-retry="'+h(t.id)+'">重试</button><button type="button" data-assistant-transfer-remove="'+h(t.id)+'" aria-label="移除未完成的附件">'+icon('X')+'</button>':'')+'</div>').join('');}
 function mergeAttachments(result){const added=[...new Set((result.attachments||[]).map(item=>item.id))].filter(id=>!attachmentIds.includes(id));if(attachmentIds.length+added.length>24)throw Error('附件超过24个，请移除部分附件后重试。');attachmentIds.push(...added);if(result.skipped?.length||result.truncated)toast((result.skipped?.length?'已跳过 '+result.skipped.length+' 个不支持或无法读取的文件。':'')+(result.truncated?'文件较多，仅添加本次读取的前24个。':''),true);return added;}
 async function ingestFiles(files,existing){if(!visible()||historyOpen||getState()?.closedRound||isArchived()||picking||sending)return;if(!canStoreDraft()){capacityNotice();return;}const transfer=existing||{id:uid(),threadKey:threadKey(mode,activeId()),files:[...files]};transfer.status='pending';transfer.error='';transfers.set(transfer.id,transfer);attachmentMenu=false;picking=true;onDirty();render();try{const payload=await encodeComposerFiles(transfer.files);if(transfer.cancelled)return;const result=await rpc('assistant.attachments.ingest',{files:payload});if(transfer.cancelled)return;if(!result.attachments?.length&&result.skipped?.length)throw Error(result.skipped[0].reason||'附件添加失败，请重试。');mergeAttachments(result);schedule();await flush();transfers.delete(transfer.id);}catch(error){transfer.status='failed';transfer.error=error.message||'附件添加未完成，请重试。';}finally{picking=false;onDirty();render();}}
 function copiedMessage(message){return (message?.text||'')+(message?.quotes?.length?'\n\n'+message.quotes.map(q=>'引用「'+(q.sourceLabel||'对话内容')+'」：\n'+q.text).join('\n\n'):'')+(message?.attachmentIds?.length?'\n\n附件：'+message.attachmentIds.map(id=>getState().assistantAttachments?.find(x=>x.id===id)?.name||'附件暂不可用').join('、'):'');}
 function messageBlock({id,role,content,quoteLabel,quoteRef,tools='',meta=''}){return '<article class="assistant-message assistant-chat-message is-'+role+'" data-message-id="'+h(id)+'"><div class="assistant-message-label">'+(role==='user'?'我':role==='receipt'?'本机记录':h(APP_NAME))+'</div><div class="assistant-selectable" data-quote-source="'+h(quoteLabel||'对话内容')+'"'+(quoteRef?' data-quote-ref="'+h(JSON.stringify(quoteRef))+'"':'')+'>'+content+'</div>'+meta+'<div class="assistant-message-tools">'+tools+'</div></article>';}
 function studyMessages(c,s){const jobs=jobLookup(s),retryConnection=configuredModel(s);return (c?.messages||[]).map(message=>{
  const job=jobs.get(message.jobId),result=job?.status==='succeeded'?job.result:null,binding=message.binding,issue=jobConnectionIssue(job),switchedConnection=!!(!job?.textRequestOptions&&job?.connectionId&&retryConnection&&job.connectionId!==retryConnection.id),source=sourceLabel(binding,s),label=(c?.title||'问答')+' · '+source,base={mode:'study',threadId:c.id,messageId:message.id};
  const user=messageBlock({id:message.id,role:'user',content:scienceHtml(message.text)+quoteCards(message.quotes),meta:attachmentCards(message.attachmentIds),quoteLabel:label,quoteRef:{...base,role:'user'},tools:b(icon('Copy'),'assistant.copy.message',{...base,role:'user'},{aria:'复制提问',cls:'assistant-message-action'})});
  const answer=result?chatRichHtml(result.answer):'<p class="assistant-job-state" role="status">'+h(issue?.label||STATUS[job?.status]||'等待处理')+'</p>'+(job?.error?'<p class="muted">'+h(job.error.message)+'</p>':'')+(job?.rawResult?'<details><summary>查看待复核输出</summary><div class="read-only">'+h(job.rawResult)+'</div></details>':'');
  const tools=result?b(icon('Copy'),'assistant.copy.message',{...base,role:'assistant'},{aria:'复制回答',cls:'assistant-message-action'})+(!wide&&result.workflowProposal?b(icon('FileText')+'整理入库','workflow.fromAnswer',{name:'knowledgeWorkflow',step:'chat',threadId:c.id,messageId:message.id,rootId:result.workflowProposal.rootId},{cls:'assistant-message-action'}):''):job&&['failed','blocked','uncertain','cancelled','needsReview'].includes(job.status)?(issue&&s.connections.some(c=>c.id===job.connectionId)?connectionButton(issue.requiresTest?'核对密钥与文本测试':'处理此连接密钥',job.connectionId,{cls:'assistant-message-action'}):'')+b('重试','assistant.retry',job.id,{cls:'assistant-message-action',disabled:!!c.archivedAt||!retryAvailable(job,s,issue),aria:switchedConnection?'使用当前问答连接“'+retryConnection.name+'”重试原问题':'重试原问题'})+(switchedConnection?'<span class="assistant-message-source">重试将使用“'+h(retryConnection.name)+'”</span>':''):'';
  const identity=job&&textTaskIdentity(s,'assistant',job);
  const meta=(identity?modelChannelBadge('text',identity):'')+(result?'<div class="source-links">'+citationLinks(result,binding)+'</div><p class="assistant-message-source">'+h(source)+'</p>':'')+retrievalWarnings(job)+(wide&&result?.workflowProposal?renderAnswerPlan?.(c,message,job)||'':'');
  return user+messageBlock({id:message.id+'-answer',role:'assistant',content:answer,quoteLabel:label,quoteRef:result?{...base,role:'assistant'}:null,tools,meta});
 }).join('');}
 function feedbackIndex(record){
  const messages=record?.messages;
  if(!messages?.length)return null;
  const cached=feedbackIndexes.get(messages);
  if(cached)return cached;
  const questions=new Map(),replies=new Map();
  for(const message of messages){
   if(message.role==='user')questions.set(message.id,message);
   else if(message.role==='assistant'&&!replies.has(message.replyTo))replies.set(message.replyTo,message);
  }
  const index={questions,replies};
  feedbackIndexes.set(messages,index);
  return index;
 }
 function feedbackJob(record,message){const job=jobLookup().get(message?.jobId),question=feedbackIndex(record)?.questions.get(message?.replyTo);return question&&job?.kind==='feedback'&&job.improvementId===record.id&&job.assistantMessageId===message.id&&job.messageId===question.id?job:null;}
 function feedbackUserJob(record,message){const answer=feedbackIndex(record)?.replies.get(message.id);return answer?feedbackJob(record,answer):null;}
 function feedbackModelBadge(job,isAnswer){
  const identity=isAnswer&&job&&textTaskIdentity(getState(),'assistant',job);
  return identity?modelChannelBadge('text',identity):'';
 }
 function feedbackDesignCard(result){
  const design=result?.assetDesign,s=getState(),route=getRoute();
  if(!design||typeof design.prompt!=='string'||!design.prompt.trim()||design.prompt.length>300||
     !['cover','topic-icon'].includes(design.kind)||!Object.keys(s.knowledge||{}).length)return '';
  const isCover=design.kind==='cover',topic=Object.hasOwn(s.knowledge,route.topic)?route.topic:undefined;
  const target=isCover
   ?nav('打开首页图片生成',{name:'assets',category:'home',imageGeneration:{topic,prompt:design.prompt}},{cls:'assistant-text-action'})
   :b('打开主题图标定制','assistant.feedback.designIcon',{topic,prompt:design.prompt},{cls:'assistant-text-action'});
  return '<section class="assistant-proposal"><strong>'+(isCover?'首页图片设计建议':'主题图标设计建议')+
   '</strong><p>'+h(design.prompt)+'</p><div>'+modelChannelBadge('image',imageIdentity(s))+
   '</div><div>'+target+'</div></section>';
 }
 function attachmentsMatch(record,message,job){const ids=message?.attachmentIds||[],sent=job?.attachmentIds||[],files=job?.attachmentContext?.files;if(!job)return !feedbackIndex(record)?.replies.has(message?.id);return ids.length===sent.length&&ids.every(id=>sent.includes(id))&&(!files||files.length===sent.length&&files.every(item=>sent.includes(item.id))&&ids.every(id=>files.some(item=>item.id===id)));}
 function feedbackAttachmentCards(record,message,job){return attachmentsMatch(record,message,job)?attachmentCards(message.attachmentIds):message.attachmentIds?.length?'<p class="assistant-message-source" role="status">附件关联待核对，请重新添加后发送。</p>':'';}
 function proposalCards(record,message,job){if(message.role!=='assistant'||job?.status!=='succeeded')return '';return (record.proposals||[]).filter(p=>p.jobId===job.id&&p.assistantMessageId===message.id&&p.messageId===message.replyTo&&(message.proposalIds||[]).includes(p.id)&&(job.result?.proposalIds||[]).includes(p.id)).map(p=>'<section class="assistant-proposal"><strong>'+h(p.title)+'</strong><span class="assistant-proposal-status">'+h(({pending:'待审核',applied:'已应用',reverted:'已撤回',rejected:'未采用'})[p.status]||p.status)+'</span>'+(p.reason?'<p>'+h(p.reason)+'</p>':'')+'<div>'+((p.status==='pending')?b('审核方案','assistant.feedback.approve',{id:record.id,proposalId:p.id},{cls:'assistant-text-action'}):p.status==='applied'?b('撤回修改','assistant.feedback.revert',{id:record.id,proposalId:p.id},{cls:'assistant-text-action'}):'')+'</div></section>').join('');}
 function feedbackThread(record){return feedbackMessages(record).map(message=>{const base={mode:'product',threadId:record.id,messageId:message.id},isAnswer=message.role==='assistant',job=isAnswer?feedbackJob(record,message):feedbackUserJob(record,message),issue=jobConnectionIssue(job),result=job?.status==='succeeded'?job.result:null,answer=isAnswer?(result?.answer||''):message.text,content=isAnswer&&!answer?'<p class="assistant-job-state" role="status">'+h(job?issue?.label||STATUS[job.status]||'等待处理':'回复关联信息已变化，请重新发送。')+'</p>'+(job?.error?'<p class="muted">'+h(job.error.message)+'</p>':''):(isAnswer?chatRichHtml(answer):scienceHtml(answer))+quoteCards(message.quotes),tools=isAnswer?job&&['failed','blocked','uncertain','cancelled','needsReview'].includes(job.status)?(issue?connectionButton('处理此连接',job.connectionId,{cls:'assistant-message-action'}):'')+b('重试','assistant.retry',job.id,{cls:'assistant-message-action',disabled:!!record.archivedAt||!retryAvailable(job,getState(),issue)}):answer?b(icon('Copy'),'assistant.copy.message',{...base,role:'assistant'},{aria:'复制反馈回答',cls:'assistant-message-action'}):'':message.role==='user'?b(icon('Copy'),'assistant.copy.message',{...base,role:'user'},{aria:'复制反馈',cls:'assistant-message-action'}):'';return messageBlock({id:message.id,role:message.role,content,quoteLabel:(record?.title||record?.page||'反馈')+' · 改进讨论',quoteRef:!isAnswer||job?.status==='succeeded'?{...base,role:message.role}:null,meta:(!isAnswer?feedbackAttachmentCards(record,message,job):'')+(message.page?'<p class="assistant-message-source">'+h(message.page)+'</p>':'')+feedbackModelBadge(job,isAnswer)+proposalCards(record,message,job)+(isAnswer?feedbackDesignCard(result):''),tools});}).join('');}
 function historyEntries(s){
  const records=separateMode(s,mode);
  if(historyIndex?.records===records&&historyIndex.mode===mode&&
     historyIndex.jobs===s.jobs&&historyIndex.connections===s.connections&&historyIndex.models===s.assistantModel?.requestConnections)return historyIndex;
  const jobs=jobLookup(s),connections=modelLookup(s),configuredConnections=new Map(s.connections.map(c=>[c.id,c]));
  const choices=new Map(models(s).map(c=>[modelKeyFor(c.id,c.model),{connection:c,label:c.modelDisplayName||c.model,detail:c.name}]));
  const entries=records.map(record=>{
   const source=threadModelSource(record,jobs,connections);
   const configured=configuredConnections.get(source.job?.connectionId);
   const connection=source.job?{model:source.model,provider:source.job.modelIdentity?.provider||configured?.provider}:null;
   const model=source.model||'早期记录',title=threadTitle(record);
   if(!choices.has(source.key))choices.set(source.key,{connection,label:model,detail:connection?.provider||''});
   return {record,key:source.key,connection,title,model,search:[title,record.page,model,connection?.provider].filter(Boolean).join(' ').toLowerCase()};
  }).sort((a,b)=>latestFirst(a.record,b.record));
  for(const choice of choices.values()){
   if(choice.detail===choice.label)choice.detail='';
  }
  historyIndex={records,mode,jobs:s.jobs,connections:s.connections,models:s.assistantModel?.requestConnections,entries,choices};
  return historyIndex;
 }
 function historyPreview(entry,placement){
  if(!entry)return '';
  const {record,title,model,connection}=entry;
  const jobs=jobLookup();
  const messages=record.messages||[];
  const answer=messages.findLast(message=>jobs.get(message.jobId)?.status==='succeeded'&&jobs.get(message.jobId)?.result?.answer);
  const displayText=jobs.get(answer?.jobId)?.result?.answer||
   messages.findLast(message=>message.text&&(mode==='study'||message.role==='user'))?.text||record.problem||'';
  const excerpt=(answer?chatDisplayText(displayText).replace(/^ {0,3}#{1,6}[ \t]+/gm,''):displayText).replace(/\s+/g,' ').trim();
  const summary=excerpt.length>220?excerpt.slice(0,219)+'…':excerpt;
  const when=historyTime(threadDate(record),true);
  return '<section class="assistant-history-preview assistant-history-preview-'+placement+'" aria-label="对话预览"><p class="assistant-history-preview-label">对话预览</p><h3>'+h(title)+
   '</h3><div class="assistant-history-preview-meta">'+U.providerIcon(connection,historyModelIcon)+h(model)+(when?' · '+h(when):'')+'</div>'+
   (summary?'<p class="assistant-history-preview-summary">'+(answer?chatTitleHtml(summary):h(summary))+'</p>':'')+'<div class="assistant-history-preview-actions">'+
   b('打开对话','assistant.history.select',record.id,{primary:true,disabled:sending||picking})+'</div></section>';
 }
 function historyRow(entry){
  const {record,title,connection}=entry,ref={mode,id:record.id},selected=historySelection===record.id;
  const details=mode==='study'?(record.messages?.length||0)+' 轮问答':[record.page,statusName[record.status]||'改进讨论'].filter(Boolean).join(' · ');
  const time=historyTime(threadDate(record));
  const actionButton=(glyph,action,label,extra='')=>b(icon(glyph),'assistant.thread.'+action,ref,
   {aria:label+'“'+title+'”',cls:'assistant-message-action '+extra}).replace('<button ','<button title="'+h(label)+'" ');
  const controls=record.archivedAt
   ?actionButton('RotateCcw','restore','恢复对话')+actionButton('Trash2','delete','彻底删除','assistant-history-delete')
   :'<details class="assistant-history-row-menu"><summary class="assistant-message-action" aria-label="对话操作" title="对话操作">'+icon('Ellipsis')+
     '</summary><div class="assistant-history-row-menu-items">'+b(icon('Pencil')+'重命名','assistant.thread.rename',ref)+
     b(icon('Folder')+'归档','assistant.thread.archive',ref)+'</div></details>';
  return '<div class="assistant-history-row'+(selected?' is-active':'')+'">'+b('<span class="assistant-history-model-icon">'+U.providerIcon(connection,historyModelIcon)+
   '</span><span class="assistant-history-item-main"><strong class="assistant-history-item-title">'+h(title)+
   '</strong><small class="assistant-history-item-meta">'+h(details)+'</small></span>'+
   (time?'<time class="assistant-history-item-time">'+h(time)+'</time>':''),
   'assistant.history.peek',record.id,{cls:'assistant-history-item',aria:title+' · '+entry.model}).replace('<button ','<button aria-pressed="'+selected+'" title="'+h(title)+'" ')+
   '<div class="assistant-history-actions">'+controls+'</div></div>'+(selected?historyPreview(entry,'inline'):'');
 }
 function historyResults(s){
  const query=historyQuery.trim().toLowerCase(),items=historyEntries(s).entries.filter(entry=>
   (!historyModel||entry.key===historyModel)&&!!entry.record.archivedAt===archivedView&&(!query||entry.search.includes(query)));
  const selected=items.find(entry=>entry.record.id===historySelection)||items.find(entry=>entry.record.id===activeId())||items[0];
  historySelection=selected?.record.id||'';
  const groups=groupHistory(items,entry=>threadDate(entry.record));
  const rows=[...groups].map(([label,entries])=>'<section class="assistant-history-group"><h3 class="assistant-history-group-label">'+h(label)+
   '</h3><div class="assistant-history-group-list">'+entries.map(historyRow).join('')+'</div></section>').join('');
  const empty=query?'没有匹配的对话':archivedView?'暂无已归档对话':'暂无历史对话';
  return '<div class="assistant-history-list">'+(rows||'<p class="assistant-history-empty">'+empty+'</p>')+'</div>'+
   (selected?'<div class="assistant-history-preview-wide">'+historyPreview(selected,'side')+'</div>':'');
 }
 function historyBrowser(s){
  const {entries,choices}=historyEntries(s);
  if(historyModel&&!choices.has(historyModel))historyModel='';
  const archivedCount=entries.filter(entry=>entry.record.archivedAt&&(!historyModel||entry.key===historyModel)).length;
  const options=[{value:'',label:models(s).length?'全部模型':'未接入模型'},...[...choices].map(([value,choice])=>({value,...choice}))];
  const tools=historyTools({query:historyQuery,inputKey:'assistant.historyQuery',value:historyModel,options,
   modelKey:'assistant.historyModel',clearAction:'assistant.history.clear'});
  return '<section class="assistant-history-browser" aria-label="'+(mode==='study'?'问答历史':'反馈历史')+
   '">'+historyTabs('assistant-history',archivedView,archivedCount,'assistant.archived')+tools+
   '<div class="assistant-history-body" id="assistant-history-results" role="tabpanel" aria-labelledby="assistant-history-tab-'+
   (archivedView?'archived':'history')+'">'+historyResults(s)+'</div></section>';
 }
 function assistantNavigation(){
  const modes=assistantModes.map((value,index)=>'<button type="button" data-action="assistant.mode" data-value="'+value+'" aria-pressed="'+(mode===value)+'">'+['问答','反馈'][index]+'</button>').join('');
  const history=b(icon('Clock'),'assistant.history','',{cls:'assistant-icon',aria:'选择'+(mode==='study'?'问答':'反馈')+'历史'})
   .replace('<button ','<button aria-expanded="'+historyOpen+'" title="历史" ');
  const newLabel=mode==='study'?'新对话':'新反馈';
  const create=b(icon('Plus'),'assistant.new','',{aria:newLabel,cls:'assistant-icon'})
   .replace('<button ','<button title="'+newLabel+'" ');
  return '<nav class="assistant-navigation" aria-label="对话导航"><div class="assistant-tabs" role="group" aria-label="沟通方式">'+modes+
   '</div><div class="assistant-navigation-actions">'+history+create+'</div></nav>';
 }
 function assistantWelcome(){
  const study=mode==='study';
  const quick=(glyph,label,value)=>b(icon(glyph)+label,'assistant.suggest',value);
  const suggestions=study?quick('BookOpen','解释要点','explain')+quick('Layers','对比概念','compare')+quick('NotebookPen','复习提问','quiz'):
   b(icon('FileText')+'使用当前页面','assistant.page.current')+b(icon('Paperclip')+'附上截图','assistant.attachments.pick','files');
  return '<div class="assistant-welcome"><span class="assistant-welcome-mark">'+icon(study?'BookOpen':'NotebookPen')+'</span>'+
   '<h3>'+(study?'开始一次问答':'提交改进建议')+'</h3><div class="assistant-suggestions">'+suggestions+'</div></div>';
 }

 function render(){
  const s=getState();
  selectionTools.clear();
  if(s?.closedRound){attachmentMenu=false;imagePreviews.clear();chatViews.clear();chatState=null;historyIndex=null;host.innerHTML='';host.hidden=true;resizeHandle.hidden=true;document.getElementById('app').classList.remove('assistant-open');return;}
  if(!s)return;
  init();
  if(pendingModelSync&&!sending&&!picking){
   pendingModelSync=false;
   const key=getTextModelKey?.();
   if(key&&key!==activeModelKey()){switchModel(key);saveViewPreferences();}
  }
  host.hidden=!visible();resizeHandle.hidden=wide||!open;
  document.getElementById('app').classList.toggle('assistant-open',open&&!wide);
  if(open&&!wide)requestPanelWidth();
  const toggle=document.getElementById('assistant-toggle'),model=currentModel(s);
  if(toggle){
   toggle.setAttribute('aria-expanded',String(visible()));
   toggle.setAttribute('aria-label','学习助手 · '+(model?.modelDisplayName||model?.model||'未连接模型'));
   toggle.innerHTML=model?U.providerIcon(model):icon('MessageCircle');
  }
  if(!visible())return;
  const focused=host.contains(document.activeElement)?document.activeElement:null,key=focused?.dataset.field||focused?.dataset.comboKey,pos=focused&&typeof focused.selectionStart==='number'?[focused.selectionStart,focused.selectionEnd]:null,scroller=historyOpen||resetChatScroll?null:host.querySelector('.assistant-chat-scroll'),top=scroller?.scrollTop||0,atEnd=scroller?scroller.scrollHeight-top-scroller.clientHeight<70:true;
  const previousHistory=host.querySelector('.assistant-history-list');
  if(resetHistoryScroll)historyScroll=0;
  else if(previousHistory)historyScroll=previousHistory.scrollTop;
  resetHistoryScroll=false;
  const c=s.conversations.find(c=>c.id===conversationId),feedback=s.improvements.find(x=>x.id===product.threadId);
  if(!c)conversationId='';if(!feedback)product.threadId='';
  const busy=s.jobs.find(j=>(mode==='study'?j.conversationId===conversationId:j.kind==='feedback'&&j.improvementId===product.threadId)&&['queued','running'].includes(j.status)),connection=connectionForKey(s,activeModelKey()),ready=requestReady(s),expanded=resetChatScroll?[]:[...host.querySelectorAll('details[data-assistant-details]')].filter(d=>d.open).map(d=>d.dataset.assistantDetails);
  const needsFirstConnection=!models(s).length;
  const setupOptions={aria:'配置学习助手 API',cls:'assistant-icon'};
  let body='<div class="assistant-heading"><div class="assistant-heading-content"><h2 id="assistant-title">学习助手</h2></div><div class="assistant-heading-tools">'+
   (needsFirstConnection?b(icon('Settings'),'assistant.connection.configure','',setupOptions):connectionButton(icon('Settings'),connection?.id,setupOptions))+
   (wide?'':b(icon('ChevronRight'),'assistant.toggle','',{aria:'收起学习助手',cls:'assistant-icon'}))+'</div></div>'+assistantNavigation();
  if(historyOpen){
   body+='<section class="assistant-history-page" aria-label="对话历史"><header>'+
    b(icon('ArrowLeft'),'assistant.history','',{aria:'返回对话',cls:'assistant-icon'}).replace('<button ','<button title="返回对话" ')+
    '<h3>对话历史</h3></header>'+historyBrowser(s)+'</section>';
   host.innerHTML=body;
   host.querySelector('.assistant-history-list').scrollTop=historyScroll;
   const restore=key==='assistant.historyQuery'?'[data-field="assistant.historyQuery"]':key==='assistant.historyModel'?
    '[data-combo-key="assistant.historyModel"]':focused?.getAttribute?.('role')==='tab'?'[role="tab"][aria-selected="true"]':'';
   if(restore){
    const control=host.querySelector(restore);
    control?.focus({preventScroll:true});
    if(pos)control?.setSelectionRange?.(...pos);
   }
   return;
  }
  const thread=mode==='study'?c:feedback;
  if(thread){const title=h(threadTitle(thread));body+='<div class="assistant-thread-bar"><strong title="'+title+'">'+title+'</strong></div>';}
  if(thread?.archivedAt)body+='<div class="assistant-archived-state">已归档'+b('恢复对话','assistant.thread.restore',{mode,id:activeId()},{cls:'assistant-text-action'})+'</div>';

  const route=getRoute();
  if(chatState!==s||chatRoute!==route||chatPreviewRevision!==previewRevision){
   chatViews.clear();chatState=s;chatRoute=route;chatPreviewRevision=previewRevision;
  }
  const chatKey=threadKey(mode,activeId()),retained=chatViews.get(chatKey);
  const messages=retained?'':mode==='study'?studyMessages(c,s):feedbackThread(feedback);
  const hasMessages=retained?.hasMessages??!!messages;
  body+='<div class="assistant-chat-scroll" aria-label="'+(mode==='study'?'问答消息':'反馈消息')+'">'+(retained?'':messages||assistantWelcome())+'</div>';
  const value=mode==='study'?text:product.problem,capacityFull=!canStoreDraft(),archived=isArchived(),composeLabel=mode==='study'?'你的问题':'继续补充',transferPending=currentTransfers().length>0;body+='<div class="assistant-compose"><div class="assistant-compose-heading"><label for="assistant-composer">'+composeLabel+'</label><span class="subtle" id="assistant-draft-state">'+(saving?'草稿保存中':unsaved?'草稿等待保存':'草稿已保存')+'</span>'+(mode==='product'&&hasMessages?b('使用当前页面','assistant.page.current','',{cls:'assistant-text-action'}):'')+'</div><div class="assistant-composer-shell'+(dragging?' is-dragover':'')+'"><div class="assistant-drop-hint">松开以添加图片或文档</div><div class="assistant-compose-context">'+attachmentCards(attachmentIds,true)+transferCards()+'<div class="assistant-compose-quotes">'+quoteCards(quotes,true)+'</div></div><textarea id="assistant-composer" data-field="'+(mode==='study'?'assistant.text':'assistant.problem')+'" aria-label="'+composeLabel+'"'+(capacityFull||archived?' disabled':'')+' maxlength="4000" placeholder="'+(mode==='study'?'提问，或粘贴图片…':'讨论改进，或附上截图…')+'">'+h(value)+'</textarea><div class="assistant-send"><div class="assistant-plus-wrap"><button type="button" class="assistant-plus" data-assistant-menu aria-label="添加附件" aria-haspopup="menu" aria-expanded="'+attachmentMenu+'"'+(capacityFull||archived||picking?' disabled':'')+'>'+icon('Plus')+'</button>'+(attachmentMenu?'<div class="assistant-attachment-menu" role="menu" aria-label="添加附件">'+b(icon('FileText')+'添加文件','assistant.attachments.pick','files',{cls:'assistant-file-menu-item'})+b(icon('Folder')+'添加文件夹','assistant.attachments.pick','folder',{cls:'assistant-file-menu-item'})+'</div>':'')+'</div>'+(picking?'<span class="assistant-upload-state" role="status">正在添加…</span>':'')+((value||quotes.length||attachmentIds.length||transferPending)?b('清空','assistant.clear','',{cls:'assistant-compose-clear'}):'')+modelPicker(s)+(busy?b(icon('Square'),'assistant.stop',busy.id,{aria:'停止回答',cls:'assistant-send-circle'}):b(icon('ArrowUp'),'assistant.send','',{primary:true,cls:'assistant-send-circle',aria:'发送',disabled:capacityFull||archived||picking||transferPending||!value.trim()&&!quotes.length&&!attachmentIds.length||!ready}))+'</div></div>'+(!ready?(needsFirstConnection?firstConnectionHint(connection):connectionHint(s,connection)):'')+(capacityFull?'<p class="assistant-local-receipt" role="status">已保留100份未发送草稿，先发送或清空一份后继续。历史仍可查看。</p>':'')+'</div>';


  host.innerHTML=body;
  let next=host.querySelector('.assistant-chat-scroll');
  if(retained){next.replaceWith(retained.element);next=retained.element;}
  chatViews.delete(chatKey);
  chatViews.set(chatKey,{hasMessages,element:next});
  while(chatViews.size>4)chatViews.delete(chatViews.keys().next().value);
  for(const name of expanded){const d=host.querySelector('details[data-assistant-details="'+name+'"]');if(d)d.open=true;}
  next.scrollTop=resetChatScroll||atEnd?next.scrollHeight:top;resetChatScroll=false;
  if(wide&&pendingFocus){
   const answer=next.querySelector('[data-message-id="'+CSS.escape(pendingFocus)+'-answer"]');
   if(answer){next.scrollTop+=answer.getBoundingClientRect().top-next.getBoundingClientRect().top-12;pendingFocus='';}
  }
  if(key){const el=host.querySelector('[data-field="'+CSS.escape(key)+'"],[data-combo-key="'+CSS.escape(key)+'"]');if(el){el.focus({preventScroll:true});if(pos&&el.setSelectionRange)el.setSelectionRange(...pos);}}
 }
 function input(key,value){
  if(!key.startsWith('assistant.'))return false;
  init();
  if(key==='assistant.historyQuery'){
   if(historyQuery!==value){
    historyQuery=value;
    historySelection='';historyScroll=0;
    const results=host.querySelector('.assistant-history-body');
    if(results){
     results.innerHTML=historyResults(getState());
     host.querySelector('.assistant-history-clear').hidden=!historyQuery;
    }
   }
   return true;
  }
  const field=key.slice(10);
  if((field==='text'?text:product[field])===value)return true;
  const archived=isArchived();
  if(['text','problem'].includes(field)&&archived){render();return true;}
  if(['text','problem'].includes(field)&&value.trim()&&!canStoreDraft()){capacityNotice();render();return true;}
  if(field==='text'){text=value;if(value!==lastSuggestedText){suggestedTarget='';lastSuggestedText='';}}else product[field]=value;
  const send=host.querySelector('[data-action="assistant.send"]');
  if(send)send.disabled=picking||currentTransfers().length>0||archived||(!(mode==='study'?text:product.problem).trim()&&!quotes.length&&!attachmentIds.length)||!requestReady(getState());
  schedule();
  return true;
 }
 function setField(key,value){
  if(key==='assistant.historyModel'){
   if(value&&!historyEntries(getState()).choices.has(value))return true;
   historyModel=value;historySelection='';resetHistoryScroll=true;render();
   host.querySelector('[data-combo-key="assistant.historyModel"]')?.focus({preventScroll:true});
   return true;
  }
  if(!key.startsWith('assistant.'))return false;
  if(key==='assistant.model'){
   if(models(getState()).some(model=>modelKeyFor(model.id,model.model)===value))openModel(value);
   return true;
  }
  if(key==='assistant.effort'){
   setRequestPreference(activeModelKey(),'reasoningEffort',value,{fromComposer:true});
   return true;
  }
  if(key==='assistant.serviceTier'){
   setRequestPreference(activeModelKey(),'serviceTier',value,{fromComposer:true});
   return true;
  }
  if(key==='assistant.editstatus'){editingStatus=value;return true;}if(key.startsWith('assistant.scope.')){if(!scopePicker)return true;if(key==='assistant.scope.material'){scopePicker.materialId=scopeMaterials(scopePicker.topic).some(m=>m.id===value)?value:'';scopePicker.chapterId='';}else if(key==='assistant.scope.chapter'){const m=scopeMaterials(scopePicker.topic).find(m=>m.id===scopePicker.materialId);scopePicker.chapterId=m?.chapters.some(ch=>ch.id===value)?value:'';}const body=scopePicker.layer?.querySelector('.dialog-body');if(body)body.innerHTML=scopePickerBody();return true;}if(key==='assistant.material'){selectRange(value,getState().materials.find(m=>m.id===value)?.chapters[0]?.id||'');suggestedTarget='';}else if(key==='assistant.chapter'){selectRange(materialId,value);suggestedTarget='';}else if(key==='assistant.conversation'){action('history.select',value).catch(e=>toast(e.message,true));return true;}schedule();render();return true;}
 async function copyText(value){try{try{await rpc('assistant.copyText',{text:value});}catch(error){if(error.code!=='DESKTOP_ONLY')throw error;await navigator.clipboard.writeText(value);}toast('已复制。');}catch{showDialog({title:'复制对话',body:field('可选中后复制','assistant-copy',value,{area:true}),confirm:'关闭',cancel:false});}}
 async function action(name,value){
  if(getState()?.closedRound){render();return;}init();if((sending||picking)&&['mode','new','history.select','send','attachments.pick'].includes(name))return;if(name==='toggle'){if(typeof value==='boolean')open=value;else if(!wide)open=!open;render();if(visible())(host.querySelector('textarea')||host.querySelector('[data-field="assistant.historyQuery"]'))?.focus({preventScroll:true});return;}
  if(name==='mode'){
   if(mode===value||!assistantModes.includes(value))return;
   remember();mode=value;restoreDraft(activeId());
   const key=getTextModelKey?.();
   if(key&&(key!==activeModelKey()||!activeId()&&!activeView()))switchModel(key);
   historyQuery='';archivedView=false;historyModel='';historySelection='';resetHistoryScroll=true;
   attachmentMenu=false;resetChatScroll=true;saveViewPreferences();render();return;
  }
  if(name==='history'){
   attachmentMenu=false;historyOpen=!historyOpen;resetChatScroll=true;render();
   const focus=historyOpen?'[role="tab"][aria-selected="true"]':'[data-action="assistant.history"]';
   host.querySelector(focus)?.focus({preventScroll:true});return;
  }
  if(name==='archived'){
   if(!['history','archived'].includes(value))return;
   archivedView=value==='archived';historySelection='';resetHistoryScroll=true;render();
   host.querySelector('[role="tab"][aria-selected="true"]')?.focus({preventScroll:true});return;
  }
  if(name==='history.clear'){
   historyQuery='';historySelection='';resetHistoryScroll=true;render();
   host.querySelector('[data-field="assistant.historyQuery"]')?.focus({preventScroll:true});return;
  }
  if(name==='history.peek'){
   historySelection=value;render();
   const row=[...host.querySelectorAll('[data-action="assistant.history.peek"]')].find(control=>control.dataset.value===value);
   row?.focus({preventScroll:true});
   const list=host.querySelector('.assistant-history-list'),preview=host.querySelector('.assistant-history-preview-inline');
   if(row&&preview?.getClientRects().length){
    const card=preview.getBoundingClientRect(),viewport=list.getBoundingClientRect();
    if(card.bottom>viewport.bottom)list.scrollTop+=Math.min(card.top-row.getBoundingClientRect().top+card.height,card.bottom-viewport.bottom+8);
   }
   return;
  }
  if(name==='feedback.designIcon'){
   const topics=getState().knowledge||{},entries=Object.entries(topics),prompt=typeof value?.prompt==='string'?value.prompt.trim():'';
   if(!entries.length||!prompt||prompt.length>300)return;
   let topic;
   const returnLocation={...getRoute()};
   showDialog({
    title:'选择要设计图标的主题',
    body:'<label class="field"><span>主题</span><select id="feedback-icon-topic">'+entries.map(([id,label])=>'<option value="'+h(id)+'"'+(id===value?.topic?' selected':'')+'>'+h(label)+'</option>').join('')+'</select></label>',
    confirm:'进入图标定制',
    onConfirm:layer=>{
     const selected=layer.querySelector('#feedback-icon-topic')?.value;
     if(!Object.hasOwn(getState().knowledge,selected))return false;
     topic=selected;
    },
    onClose:()=>{
     if(topic)void navigate({name:'iconstudio',topic,custom:true,generateIcon:true,iconDesignPrompt:prompt,returnLocation}).catch(error=>toast(error.message,true));
    }
   });
   return;
  }
  if(name==='thread.rename'){const targetMode=value.mode||mode,record=getState()[targetMode==='study'?'conversations':'improvements'].find(x=>x.id===value.id);if(!record)throw Error('对话不存在');const version=record.version||1;showDialog({title:'重命名对话',body:field('名称','assistant-thread-title',threadTitle(record,targetMode),{attrs:'maxlength="120"'}),confirm:'保存名称',onConfirm:async layer=>{await flush();await rpc('assistant.thread.update',{mode:targetMode,id:record.id,expectedVersion:version,title:dialogValue(layer,'assistant-thread-title')});render();return true;}});return;}
  if(name==='thread.archive'){await flush();const targetMode=value.mode||mode,record=getState()[targetMode==='study'?'conversations':'improvements'].find(x=>x.id===value.id);if(!record)throw Error('对话不存在');await rpc('assistant.thread.update',{mode:targetMode,id:record.id,expectedVersion:record.version||1,archived:true});render();return;}
  if(name==='thread.restore'){await flush();const targetMode=value.mode||mode,record=getState()[targetMode==='study'?'conversations':'improvements'].find(x=>x.id===value.id);if(!record)throw Error('对话不存在');await rpc('assistant.thread.update',{mode:targetMode,id:record.id,expectedVersion:record.version||1,archived:false});render();return;}
  if(name==='thread.delete'){
   const targetMode=value.mode||mode,record=separateMode(getState(),targetMode).find(item=>item.id===value.id);
   if(!record?.archivedAt)throw Error('此对话未归档或已移除。');
   showDialog({title:'彻底删除对话？',body:'<p><strong>'+h(threadTitle(record,targetMode))+'</strong></p><p>删除后无法恢复。</p>',
    confirm:'彻底删除',onConfirm:async()=>{
     await flush();
     await rpc('assistant.thread.delete',{mode:targetMode,id:record.id,expectedVersion:record.version||1});
     const key=threadKey(targetMode,record.id);
     threadDrafts.delete(key);chatViews.delete(key);
     for(const view of modelViews.values())if(view.mode===targetMode&&view.threadId===record.id)view.threadId='';
     if(targetMode===mode&&activeId()===record.id){setActiveThread('');restoreDraft('');}
     else if(targetMode==='study'&&conversationId===record.id)conversationId='';
     else if(targetMode==='product'&&product.threadId===record.id)product.threadId='';
     saveViewPreferences();render();toast('已彻底删除对话。');return true;
    }});
   return;
  }
  if(name==='attachments.pick'){attachmentMenu=false;if(isArchived()){toast('恢复对话后可添加附件。');return;}if(!canStoreDraft()){capacityNotice();return;}if(attachmentIds.length>=24){toast('每次最多附24个文件。');return;}picking=true;render();try{const result=await rpc('assistant.attachments.pick',{kind:value});const added=mergeAttachments(result);if(added.length){schedule();await flush();}}finally{picking=false;render();}return;}
  if(name==='attachment.remove'){attachmentIds=attachmentIds.filter(id=>id!==value);schedule();render();return;}
  if(name==='quote.remove'){quotes=quotes.filter(q=>q.id!==value);schedule();render();return;}
  if(name==='history.toggle'){includeHistory=!includeHistory;schedule();render();return;}
  if(name==='new'){
   attachmentMenu=false;remember();if(!canStoreDraft(mode,'')){capacityNotice();render();return;}
   setActiveThread('');restoreDraft('');historyOpen=false;resetChatScroll=true;saveViewPreferences();render();host.querySelector('textarea')?.focus();return;
  }
  if(name==='history.select'){
   const record=separateMode(getState(),mode).find(item=>item.id===value);if(!record)throw Error('对话不存在');
   historyOpen=false;
   openModel(threadModel(record,jobLookup(),modelLookup()),record.id);
   return;
  }
  if(name==='general'){await flush();clearRange();schedule();await flush();render();return;}
  if(name==='source.update'){const id=value||sourceIssue?.materialId||materialId;await flush();const result=await rpc('assistant.source.stage',{materialId:id});if(result.batchId)await navigate({name:'batch',id:result.batchId,autoAnalyze:false,returnLocation:{...getRoute()}});return;}
  if(name==='scope.current'){const topic=currentTopic();if(!topic||!scopeMaterials(topic.id).length){toast('当前主题没有可附的资料，请先导入或更新索引。');return;}const picker={topic:topic.id,name:topic.name,materialId:'',chapterId:''};scopePicker=picker;const body=scopePickerBody(),layer=showDialog({title:'选择当前主题资料',body,confirm:'使用所选章节',onConfirm:async()=>{const m=scopeMaterials(picker.topic).find(m=>m.id===picker.materialId);if(!m?.chapters.some(ch=>ch.id===picker.chapterId))throw Error('请明确选择资料与章节');selectRange(m.id,picker.chapterId);schedule();await flush();render();return true;},onClose:()=>{if(scopePicker===picker)scopePicker=null;}});picker.layer=layer;scopePicker=picker;return;}
  if(name==='current'){const source=currentSource();if(source){selectRange(source.material.id,source.chapterId);suggestedTarget='';schedule();render();}return;}
  if(name==='suggest'){if(!canStoreDraft()){capacityNotice();render();return;}const r=getRoute(),s=getState(),source=currentSource(),node=s.galaxy?.nodes?.find(n=>n.id===r.nodeId),q=s.questions.find(q=>q.id===(r.id||r.questionId)),m=s.materials.find(m=>m.id===materialId),typed=text.trim(),label=source?.label||node?.title||q?.displayTitle||q?.title||suggestedTarget||(typed&&typed!==lastSuggestedText&&typed.length<=80?typed:'')||m?.chapters?.find(ch=>ch.id===chapterId)?.title||'你想学习的概念';suggestedTarget=String(label).slice(0,500);text=assistantPrompt(value,suggestedTarget);lastSuggestedText=text;schedule();render();host.querySelector('textarea')?.focus();return;}
  if(name==='context'){if(materialId&&sourceStamp&&!validRange(sourceStamp)){markSourceIssue();render();return;}const m=getState().materials.find(m=>m.id===materialId),r=await rpc('material.read',{id:materialId,chapterId,version:m.version});showDialog({title:'所选索引正文 · '+r.section.title,body:'<div class="read-only">'+h(r.section.paragraphs.map(p=>'第'+(p.index+1)+'段 · '+p.text).join('\n\n'))+'</div>',confirm:'关闭',cancel:false,wide:true});return;}
  if(name==='send'){if(currentTransfers().length||isArchived()||(!(mode==='study'?text:product.problem).trim()&&!quotes.length&&!attachmentIds.length)||!requestReady(getState())||getState().jobs.some(j=>(mode==='study'?j.conversationId===conversationId:j.kind==='feedback'&&j.improvementId===product.threadId)&&['queued','running'].includes(j.status))){render();return;}const requestOptions=textRequestOptions(getState(),'assistant',requestSelection(getState())),sentQuotes=structuredClone(quotes),sentAttachmentIds=[...attachmentIds],consumeQuotes=()=>{quotes=quotes.filter(q=>!sentQuotes.some(sent=>sent.id===q.id&&sent.text===q.text));};sending=true;try{
   if(mode==='product'){const question=product.problem,oldId=product.threadId,old=getState().improvements.find(x=>x.id===oldId),message=question+(product.expected?'\n\n希望：'+product.expected:'');await flush();const result=await rpc('improvement.append',{id:oldId||undefined,expectedVersion:old?.version,requestAI:true,...(requestOptions?{requestOptions}:{}),page:product.page||document.querySelector('#main h1')?.textContent||getRoute().name,text:message,...(sentQuotes.length?{quotes:sentQuotes}:{}),...(sentAttachmentIds.length?{attachmentIds:sentAttachmentIds}:{})});consumeQuotes();if(!oldId)threadDrafts.delete(threadKey('product',''));product.threadId=result.id;if(product.problem===question)product.problem='';product.expected='';saveViewPreferences();schedule();await flush();render();return;}
   const question=text,oldId=conversationId,workflowRootId=wide?host.parentElement.dataset.workflowRoot:undefined;await flush();const result=await rpc('assistant.send',{text:question,conversationId,retrieval:'auto',...(workflowRootId?{workflowRootId}:{}),...(requestOptions?{requestOptions}:{}),...(sentQuotes.length?{quotes:sentQuotes}:{}),...(sentAttachmentIds.length?{attachmentIds:sentAttachmentIds}:{})});consumeQuotes();sourceIssue=null;conversationId=result.conversationId;if(!oldId)threadDrafts.delete(threadKey('study',''));if(text===question){text='';suggestedTarget='';lastSuggestedText='';}saveViewPreferences();schedule();await flush();render();return;
  }catch(error){if(mode==='study'&&['FILE_CHANGED','REBIND','FILE_MISSING'].includes(error.code)){toast(error.message,true);render();return;}throw error;}finally{sending=false;render();}}
  if(name==='stop'){await rpc('job.cancel',{id:value});render();toast('已停止等待回答；已发出的请求可能仍产生费用。');return;}
  if(name==='retry'){const job=getState().jobs.find(j=>j.id===value);if(getState().conversations.find(c=>c.id===job?.conversationId)?.archivedAt||getState().improvements.find(c=>c.id===job?.improvementId)?.archivedAt){toast('恢复对话后可重试。');return;}const retry=async()=>{await rpc('job.retry',{id:value,confirmUncertain:job.status==='uncertain'});render();};if(job.status==='uncertain')showDialog({title:'重试可能重复计费',body:'<p>上次请求结果不确定，请先核对供应商用量，再确认是否重试。</p>',confirm:'已核对，重试',onConfirm:retry});else await retry();return;}
  if(name==='clear'){quotes=[];attachmentIds=[];for(const t of currentTransfers()){t.cancelled=true;transfers.delete(t.id);}if(mode==='study'){text='';suggestedTarget='';lastSuggestedText='';}else{product.problem='';product.expected='';}schedule();render();return;}
  if(name==='page.current'){product.page=document.querySelector('#main h1')?.textContent||getRoute().name;schedule();render();toast('已附当前页面：'+product.page);return;}
  if(name==='selection.copy'){const selected=selectionTools.current();if(selected){selectionTools.clear();await copyText(selected.text);}return;}
  if(name==='selection.quote'){
   const selected=selectionTools.current();
   if(!selected?.mode||!selected.threadId||!selected.messageId||!selected.role||isArchived())return;
   if(!canStoreDraft()){capacityNotice();render();return;}
   const {text,source,mode,threadId,messageId,role}=selected;
   if(text.length>3000||quotes.length>=5||quotes.reduce((n,q)=>n+q.text.length,0)+text.length>6000)throw Error('最多附 5 段引用，单段 3,000 字、合计 6,000 字。');
   if(!quotes.some(q=>q.text===text&&q.messageId===messageId&&q.threadId===threadId)){
    quotes.push({id:uid(),text,sourceLabel:source,mode,threadId,messageId,role});
    schedule();
   }
   render();host.querySelector('textarea')?.focus();return;
  }

  if(name==='copy.message'){const s=getState();let content='';if(value.mode==='product'){const record=s.improvements.find(x=>x.id===value.threadId),message=feedbackMessages(record).find(m=>m.id===value.messageId);if(message?.role==='assistant'){const job=feedbackJob(record,message);content=job?.status==='succeeded'?chatDisplayText(job.result?.answer):'';}else if(message)content=copiedMessage(attachmentsMatch(record,message,feedbackUserJob(record,message))?message:{...message,attachmentIds:[]});}else{const c=s.conversations.find(x=>x.id===value.threadId),message=c?.messages.find(x=>x.id===value.messageId),job=s.jobs.find(j=>j.id===message?.jobId);content=value.role==='user'?copiedMessage(message):job?.status==='succeeded'?chatDisplayText(job.result?.answer):'';}if(content)await copyText(content);return;}
  if(name==='feedback.approve'){await flush();const preview=await rpc('improvement.proposal.preview',value),proposal=preview.proposal,labels={'home.learningAdvice':'今日复习 · 学习建议','home.heroSubtitle':'今日复习 · 标题说明'},body='<p>'+h(proposal.reason||proposal.title)+'</p>'+proposal.operations.map(op=>'<section class="assistant-proposal-change"><h3>'+h(labels[op.key]||'界面文字')+'</h3><div><small>修改前</small><p>'+h(op.before)+'</p></div><div><small>修改后</small><p>'+h(op.after)+'</p></div></section>').join('')+(!preview.canApply?'<p role="alert">当前内容或方案状态已变化，请重新讨论后再审核。</p>':'');showDialog({title:'审核改进方案',body,confirm:preview.canApply?'批准并应用':'关闭',cancel:preview.canApply?'继续讨论':false,onConfirm:async()=>{if(preview.canApply){await rpc('improvement.proposal.apply',{...value,expectedVersion:proposal.version});await onApplied?.();}render();return true;},secondary:proposal.status==='pending'?{label:'不采用',onClick:async()=>{await rpc('improvement.proposal.reject',{...value,expectedVersion:proposal.version});render();return true;}}:undefined});return;}
  if(name==='feedback.revert'){await flush();const preview=await rpc('improvement.proposal.preview',value),proposal=preview.proposal;showDialog({title:'撤回此改进',body:proposal.operations.map(op=>'<section class="assistant-proposal-change"><small>将恢复为</small><p>'+h(op.before)+'</p></section>').join('')+(!preview.canRevert?'<p role="alert">当前内容已被后续修改，不能覆盖撤回。</p>':''),confirm:preview.canRevert?'确认撤回':'关闭',cancel:preview.canRevert?'保留修改':false,onConfirm:async()=>{if(preview.canRevert){await rpc('improvement.proposal.revert',{...value,expectedVersion:proposal.version});await onApplied?.();}render();return true;}});return;}
  if(name==='product.save'){await action('send');return;}
  if(name==='product.edit'){const x=getState().improvements.find(x=>x.id===value);editingStatus=x.status;showDialog({title:'反馈信息',body:'<p class="muted">仅编辑反馈摘要、期望与处理状态；原始对话消息会保留。</p>'+field('所在页面','page',x.page,{attrs:'maxlength="120"'})+field('反馈摘要','problem',x.problem,{area:true,attrs:'maxlength="4000"'})+field('期望效果','expected',x.expected,{area:true,attrs:'maxlength="4000"'})+combo('处理状态','assistant.editstatus',editingStatus,Object.entries(statusName).map(([value,label])=>({value,label}))),confirm:'保存信息',onConfirm:async layer=>{await rpc('improvement.save',{id:x.id,expectedVersion:x.version,page:dialogValue(layer,'page'),problem:dialogValue(layer,'problem'),expected:dialogValue(layer,'expected'),status:editingStatus});return true;},onClose:render});return;}
  if(name==='copy'){await rpc('improvement.copy',{id:value});toast('反馈已复制。');return;}
  if(name==='export'){const r=await rpc('improvement.export',value?{id:value}:{});if(!r.cancelled)toast('已导出 '+r.name);return;}
 }
 host.addEventListener?.('click',event=>{const summary=event.target.closest?.('.assistant-attachments>summary');if(summary){const details=summary.parentElement;setTimeout(()=>{if(details?.open){let ids=[];try{ids=JSON.parse(details.dataset.assistantAttachments||'[]');}catch{}for(const id of ids){const item=getState().assistantAttachments?.find(i=>i.id===id);if(item)loadPreview(item);}}},0);}const plus=event.target.closest?.('[data-assistant-menu]'),retry=event.target.closest?.('[data-assistant-transfer-retry]'),remove=event.target.closest?.('[data-assistant-transfer-remove]'),preview=event.target.closest?.('[data-assistant-preview-retry]');if(plus){event.preventDefault();attachmentMenu=!attachmentMenu;render();if(attachmentMenu)host.querySelector('.assistant-attachment-menu button')?.focus();return;}if(retry){const transfer=transfers.get(retry.dataset.assistantTransferRetry);if(transfer)return ingestFiles(transfer.files,transfer);}if(remove){transfers.delete(remove.dataset.assistantTransferRemove);onDirty();render();return;}if(preview){const item=getState().assistantAttachments?.find(i=>i.id===preview.dataset.assistantPreviewRetry);if(item){loadPreview(item,true);render();}return;}});
 const fileDrag=event=>[...(event.dataTransfer?.types||[])].includes('Files'),setDragging=value=>{dragging=value;host.querySelector('.assistant-composer-shell')?.classList.toggle('is-dragover',value);};
 host.addEventListener?.('dragover',event=>{if(!visible()||historyOpen||getState()?.closedRound||!fileDrag(event))return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect=isArchived()||picking?'none':'copy';setDragging(!isArchived()&&!picking);});
 host.addEventListener?.('dragleave',event=>{if(!event.relatedTarget||!host.contains(event.relatedTarget))setDragging(false);});
 host.addEventListener?.('drop',event=>{if(!fileDrag(event))return;event.preventDefault();setDragging(false);if(!visible()||historyOpen||getState()?.closedRound||isArchived()||picking)return;const directory=[...(event.dataTransfer?.items||[])].some(item=>item.webkitGetAsEntry?.()?.isDirectory);if(directory){toast('文件夹请通过“+ → 添加文件夹”选择。',true);return;}return ingestFiles([...(event.dataTransfer?.files||[])]);});
 host.addEventListener?.('paste',event=>{if(!visible()||historyOpen||getState()?.closedRound||isArchived()||picking)return;const images=[...(event.clipboardData?.items||[])].filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter(Boolean);if(!images.length)return;event.preventDefault();return ingestFiles(images);});
 document.addEventListener('click',event=>{
  if(historyOpen){
   for(const menu of host.querySelectorAll('.assistant-history-row-menu[open]'))if(!menu.contains(event.target))menu.open=false;
   const menu=event.target.closest?.('.assistant-history-row-menu > summary')?.parentElement;
   if(menu&&!menu.open){
    const viewport=host.querySelector('.assistant-history-list').getBoundingClientRect(),bounds=menu.getBoundingClientRect();
    menu.classList.toggle('opens-up',viewport.bottom-bounds.bottom<94&&bounds.top-viewport.top>viewport.bottom-bounds.bottom);
   }
  }
  if(!attachmentMenu||event.target.closest?.('.assistant-plus-wrap'))return;
  attachmentMenu=false;
  host.querySelector('.assistant-attachment-menu')?.remove();
  host.querySelector('[data-assistant-menu]')?.setAttribute('aria-expanded','false');
 });
 host.addEventListener?.('keydown',event=>{
  const tab=event.target.closest?.('.assistant-history-tab');
  const next=tab&&nextHistoryTab(event.key,tab.dataset.value);
  if(next){
   event.preventDefault();
   const target=host.querySelector('#'+historyTabId('assistant-history',next));
   target?.focus();target?.click();
  }
  const menu=event.target.closest?.('.assistant-history-row-menu[open]');
  if(menu&&event.key==='Escape'){event.preventDefault();menu.open=false;menu.querySelector('summary')?.focus();}
 });
 host.addEventListener?.('keydown',event=>{if(!attachmentMenu)return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation?.();attachmentMenu=false;render();host.querySelector('.assistant-plus')?.focus();}else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){event.preventDefault();event.stopPropagation?.();const items=[...host.querySelectorAll('.assistant-attachment-menu button')],index=items.indexOf(document.activeElement),next=event.key==='Home'?0:event.key==='End'?items.length-1:event.key==='ArrowDown'?(index+1)%items.length:(index-1+items.length)%items.length;items[next]?.focus();}});
 return {render,place,input,setField,action,flush,syncTextModel,requestPreferences,setRequestPreference,prepareConnectionReturn,
  focusAnswer(threadId,messageId){
   init();
   const record=getState()?.conversations.find(item=>item.id===threadId);
   if(!record||sending||picking)return;
   if(mode!=='study'){remember();mode='study';restoreDraft(activeId());}
   historyOpen=false;
   pendingFocus=messageId||'';
   openModel(threadModel(record,jobLookup(),modelLookup()),threadId);
  },
  isDirty:()=>unsaved||saving||picking||transfers.size>0};
}
