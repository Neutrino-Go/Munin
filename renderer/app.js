import {createMaterialUpdateController} from './material-update-workspace.js';
import {canSelectGalleryAsset,mountAssetLibraryMedia,resolveAssetLibrary} from './asset-library.js';
import {canBindTopicAsset,coverBindingSnapshot,hasPreviousTopicBinding,openTopicAssetBinding} from './asset-topic-binding.js';
import {assetCapabilities,LIBRARY_REPLACE_ASSETS} from './asset-capabilities.js';
import {canSaveAssetDraft,createAssetDraft,draftSetColor,draftSetLibraryAsset,draftSetCoverCandidate,draftRestoreDefault,isAssetDraftDirty,validateDraftForSave} from './asset-draft.js';
import {buildAssetSavePlan,executeAssetSavePlan} from './asset-save.js';
import {galaxyDirectoryNavigation,galaxyParentLocation,isGalaxyOverview,restoredGalaxyScope,sameGalaxyScope,topicOverviewRoute} from './galaxy-navigation.js';
import {hierarchyLegend,hierarchyTargetId} from './galaxy-hierarchy.js';
import {applyGalaxyViewReceipt} from './galaxy-view-receipt.js';
import {mountHomeCarousel} from './home-carousel.js';
import {mountHomeDonut} from './home-donut.js';
import {isExampleChoice} from './onboarding-example.js';
import {activeTopicOptions} from './topic-scope.js';
import {relationExplanation} from './relation-copy.js';
import {activeTextConnection,connectionStatus,imageConnectionProfiles,imageIdentity,modelChannelBadge,textModelKey,IMAGE_TEST_HINT} from './model-channel.js';
import {connectionNames,currentConnectionMarkup,imageConnectionControls,textConnectionControls,updateConnectionRail,updateConnectionValues} from './model-connection-controls.js';
import {mountComposerParticles} from './composer-model-particles.js';
import {iconImageStudio,iconImageTarget,iconImageTargets,iconImageChoices} from './icon-image-studio.js';
import {createImageChatWorkspace,findImageHistorySession,imageChatSelection,imageConversation,imageHistoryResults,imageRequestPreferences,setImageThinkingLevel,updateImageChatRequest} from './image-conversation.js';
import {nextHistoryTab} from './chat-history-ui.js';
import {scienceHtml} from './science-text.js';
import {galaxySceneKey} from './galaxy-scene-key.js';
import {mountGalaxy,disposeGalaxy,captureGalaxy,captureGalaxyNavigation,captureGalaxyPreview,clearGalaxyFocus,focusGalaxyBody,resetGalaxy,updateGalaxy} from './galaxy-3d.js';
import {queueGalaxyPrecompute,replaceGalaxy} from './galaxy-reference-workspace.js';
import {graphConfig,scopeQuestions,fromMap,mapRoute} from './galaxy-workspace.js';
import {COMPONENTS} from './scene-studio.js';
import {knowledgeSelection} from './knowledge-map.js';
import {questionLibraryData,questionScopeRoute} from './question-library.js';
import {loadQuestionDetailEvidence} from './question-detail.js';
import {questionDirectoryDraft,questionDirectoryPatch} from './question-directory.js';
import {mountGlobalSearch,searchReturnState,restoreGlobalSearch} from './search-media.js';
import {renderTermStudy} from './term-study.js';
import {openManualTermEditor} from './manual-term-editor.js';
import {openGeneratedPoint,openManualPoint,openManualGroup,openManualTopic} from './manual-knowledge.js';
import {chapterGroupDialog,filterChapterGroupSections,readChapterGroupDialog} from './chapter-groups.js';
import {createWordOrganizer,supportsWordOrganizer} from './word-organizer.js';
import {reportCategoryNames,reportScopeIcon,reportTermPageSize,reportTermStatusNames} from './learning-report.js';
import {showReportDateRange} from './report-date-range.js';
import {topicIdentity,mountTopicIcon} from './topic-icon-picker.js';
import {safeThumbnail} from './assistant-files.js';
import {topicIcon,iconLibrary,ICON_LIBRARY} from './topic-icons.js';
import {createTopicManager,topicAssignmentFields,mountTopicAssignmentFields} from './topic-manager.js';
import {savedDirectoryGroups} from './knowledge-directory-groups.js';
import {directoryCreateActions,directoryRowActions,directoryScopeKind} from './knowledge-directory-actions.js';
import {openSubjectAssignment,openSubjectEditor,openSubjectMenu} from './galaxy-subject-editor.js';
import {topicScopeIdentity} from './sync-review-scope.js';
import {bindGalaxyTreeDrag} from './galaxy-topic-drag.js';
import {groupOrderKey,orderGalaxyTreeItems,pointOrderKey,readGalaxyTreeOrder,saveGalaxyTreeOrder,topicParentOrderKey} from './galaxy-topic-order.js';
import {createAssistant} from './assistant.js';
import {createKnowledgeWorkflowController} from './knowledge-workflow.js';
import {openTextConnectionEditor} from './text-connection-editor.js';
import {textRequestControl,textRequestOptions,textRequestSelection} from './text-request-control.js';
import api from './bridge.js';
import * as U from './ui.js';
import {backupScopeText,renderView,topicOptions,planPreview,questionMaterialHtml,renderQuestionEditor} from './views.js';
import {reminderStatus} from './settings-preview.js';
import {aiTaskEnabled,aiTaskReadiness,hasAiTaskSwitch} from './ai-task-switches.js';
import {APP_NAME,TYPES,TOPIC_ICONS,STATUS,clone,uid,localDate,materialRoot} from './config.js';
const {h,icon,button:b,nav,field,combo,note,pill,row,empty,showDialog,closeDialog,toast,dialogValue}=U;
const main=document.getElementById('main'),app=document.getElementById('app');
let appVersion='';
const saveStateLabel=document.getElementById('save-state');

let homeDonut=null,homeCarousel=null,galaxySignature=null,renderedOrbitScope=null;let galaxyViewTimer,lastGalaxyView=null;const galaxyReviewDrafts=new Map(),galaxyTreeState={expanded:new Map(),scrollTop:0,currentKey:''};
let orbitInputsKey=null,orbitLayoutKey=null;
const galaxyReturns=new Map();
const termSessionState={};
let disposeTermStudy;
let lastReportView='A';
let pollErrorShown=false,customSaveTimer,customUnsaved=false,customSaving=false,pendingCustomSaves=0,customQueue=Promise.resolve();
async function flushCustom(){clearTimeout(customSaveTimer);if(!customUnsaved||!aux.customSources)return customQueue;const topic=route.topic,draft=clone(aux.customSources);customUnsaved=false;pendingCustomSaves++;customSaving=true;customQueue=customQueue.catch(()=>{}).then(()=>rpc('icon.custom.draft',{topic,...draft}));try{await customQueue;}catch(e){customUnsaved=true;throw e;}finally{pendingCustomSaves--;customSaving=pendingCustomSaves>0;updateDirty();}}
function scheduleCustom(){customUnsaved=true;updateDirty();clearTimeout(customSaveTimer);customSaveTimer=setTimeout(()=>flushCustom().catch(reportError),500);}
let state=null,capabilities={},route={name:'home'},form=null,dirty=false,formOperation=uid(),navigation=0,menuValues={},aux={},assetDraft=null,editor=null,undoEdit=null,answerCache=new Map(),pendingAnswers=new Map(),saveQueue=Promise.resolve(),saveTimer,backgroundTimer,revisionSeen=-1;
const modelSelections={text:{},image:{}};
const connectionRails=new Map();
const getTextModelKey=()=>textModelKey(activeTextConnection(state,modelSelections.text.pending?.key));
const getImageModelKey=()=>modelSelections.image.pending?.key||state?.system?.activeImageModel;
const assistant=createAssistant({rpc,getState:()=>state,getRoute:()=>route,navigate,onDirty:()=>updateDirty(),onApplied:()=>render(true),
 renderAnswerPlan:(record,message,job)=>knowledgeWorkflow.answerPlan(record,message,job),
 getTextModelKey,setTextModelKey:key=>{
  if(saveActiveModel('text',key))syncConnectionPanel('text');
 },
 onRequestPreferenceChange:key=>{if(key===getTextModelKey())syncConnectionPanel('text');}});
const knowledgeWorkflow=createKnowledgeWorkflowController({rpc,getState:()=>state,getRoute:()=>route,navigate,render:()=>render(true),canWrite:()=>capabilities.desktop});
async function openTopicEditorArtwork(id,open){
 const origin=route;
 const back={...clone(origin),scrollTop:main.scrollTop,resumeTopicEditor:id};
 try{if(await open(back))return;}catch(error){reportError(error);}
 if(route===origin&&!U.dialogOpen())await Promise.resolve(topicManager.resume(id)).catch(reportError);
}
const topicManager=createTopicManager({rpc,getState:()=>state,onClose:()=>render(),
 customize:id=>openTopicEditorArtwork(id,returnLocation=>
  navigate({name:'iconstudio',topic:id,custom:true,generateIcon:true,returnLocation})),
 generateCover:id=>openTopicEditorArtwork(id,returnLocation=>
  navigate({name:'assets',category:'home',imageGeneration:{topic:id},returnLocation})),
 uploadIcon:id=>openTopicEditorArtwork(id,async returnLocation=>{
  const iconTarget={scope:'topic',key:id};
  const result=await rpc('icon.image.import',{target:iconTarget});
  if(result.cancelled)return false;
  toast('图标已导入，可先预览再采用。');
  return navigate({name:'iconstudio',iconTarget,imageId:result.id,returnLocation});
 }),
 afterAssign:async id=>{
  await openDirectoryScope(route,{topic:id});
  for(const material of state.materials)if(material.topic===id)galaxyReviewDrafts.delete(material.id);
 },
 afterDelete:(id,targetId)=>{
  if(route.name!=='questions')return navigate({name:'map',topic:targetId||Object.keys(state.knowledge)[0]});
  const selected=route.topic||state.galaxy?.nodes.find(node=>node.id===route.nodeId)?.topic||mById(route.sourceId)?.topic;
  if(selected===id)return navigate(questionScopeRoute(route,targetId?{topic:targetId}:{}));
  render();
 },
 bind:(topic,category,onClose)=>openTopicAssetBinding({getState:()=>state,rpc,category,topic,onClose})
});
const materialUpdateController=createMaterialUpdateController({rpc,getState:()=>state,getRoute:()=>route,navigate,render:()=>render(),toast,readPreferences:key=>assistant.requestPreferences(key)});
const activeActions=new Set();
let assetSaving=false;
let assetBatchSelection=null;
let coverConversation=null,imageChatPending=false,lastImageConnectionStatus=null;
const coverImageChats=new Map(),iconImageChats=new Map(),renderedImageChats=new WeakMap();
const qById=id=>state.questions.find(q=>q.id===id),mById=id=>state.materials.find(m=>m.id===id),sessionById=id=>state.sessions.find(s=>s.id===id);
function context(){const session=sessionById(route.sessionId);const q=session?.questions.find(q=>q.id===(route.readonly&&route.questionId?route.questionId:session.questions[session.position]?.id));const attempt=state.attempts.find(a=>a.id===session?.attemptIds[q?.id]);return {session,question:q,attempt};}
function localAnswer(){const {attempt}=context();if(!attempt)return null;if(!answerCache.has(attempt.id))answerCache.set(attempt.id,clone(attempt.draft));return answerCache.get(attempt.id);}
const isReadOnly=()=>!!route.readonly||['submitted','abandoned'].includes(context().session?.status);
let sentDirty;
function updateDirty(){
 const assetDirty=isAssetDraftDirty(assetDraft),unsaved=dirty||customUnsaved||customSaving||pendingAnswers.size>0||assistant.isDirty()||assetDirty;
 if(sentDirty!==unsaved){api.setDirty(unsaved);sentDirty=unsaved;}
 const label=pendingAnswers.size?'回答等待保存':dirty||assetDirty?'有未保存修改':'本地数据';
 if(saveStateLabel.textContent!==label)saveStateLabel.textContent=label;
}
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
let appliedFontSize,appliedTheme;
function appearanceSettings(){return route.name==='general'&&form?form:state.settings;}
function applyAppearance(){
 const settings=appearanceSettings();
 const theme=settings.theme==='深色'||settings.theme==='跟随系统'&&systemTheme.matches?'dark':'light';
 const fontSize=Number(settings.fontSize);
 if(appliedFontSize!==fontSize){
  document.documentElement.style.setProperty('--font',fontSize+'px');
  document.documentElement.style.setProperty('--small',(fontSize-2)+'px');
  appliedFontSize=fontSize;
 }
 if(appliedTheme!==theme){document.documentElement.style.colorScheme=theme;app.dataset.theme=theme;appliedTheme=theme;}
}
systemTheme.addEventListener('change',()=>{
 if(state&&appearanceSettings().theme==='跟随系统')applyAppearance();
});
function orbitSceneState(value,{directory=false}={}){
 const galaxy=value.galaxy||{},nodes=galaxy.orbitNodes??galaxy.nodes??[],relations=galaxy.orbitRelations??galaxy.relations;
 const published={...value,galaxy:{...galaxy,nodes,relations}};
 if(directory)return published;
 // Catalog topics can be created when choosing where to import a document.
 // They remain available in the directory before they contain published bodies.
 const topics=new Set(nodes.map(node=>node.topic));
 return {...published,knowledge:Object.fromEntries(Object.entries(value.knowledge).filter(([topic])=>topics.has(topic))),
  materials:value.materials.filter(material=>topics.has(material.topic))};
}
function observeOrbitGraph(previous){
 if(state.closedRound||orbitLayoutKey!==null&&previous?.revision===state.revision)return;
 const {orbitNodes,nodes:currentNodes,assignments={}}=state.galaxy||{};
 const nodes=orbitNodes??currentNodes??[],topics=new Set(nodes.map(node=>node.topic));
 const inputs=JSON.stringify([
  Object.keys(state.knowledge).filter(topic=>topics.has(topic)),
  nodes.map(node=>[node.id,node.topic,node.group,node.referenceOnly,node.fieldId,node.domain,node.adopted]),
  [...topics].map(topic=>{const item=assignments[topic];return [topic,item?.fieldId,item?.domain,item?.status];}),
 ]);
 if(inputs===orbitInputsKey)return;
 orbitInputsKey=inputs;
 const config=graphConfig({state:orbitSceneState(state),route:{name:'map'}});
 const key=JSON.stringify(config.bodies.map(body=>[body.id,body.parentId,body.type,body.importance,body.anchored,body.hierarchyRadius]));
 if(key===orbitLayoutKey)return;
 const schedule=orbitLayoutKey!==null;
 orbitLayoutKey=key;
 queueGalaxyPrecompute(config,{schedule});
}
async function rpc(action,input={},options={}){
 const payload={...input};if(!['state.get','search','search.media.preview','manual.knowledge.demo.list','report.get','material.read','material.organizer.get','backup.preview'].includes(action)&&!payload.operationKey)payload.operationKey=uid();
 const response=await api.command(action,payload,options.reuseState?state?.revision:undefined);if(!response.ok){const error=new Error(response.error?.message||'操作未完成');error.code=response.error?.code;error.details=response.error?.details;throw error;}
 if(action==='assistant.draft'&&Number.isSafeInteger(response.result?.baseRevision)&&state?.revision===response.result.baseRevision){
  state.assistantDraft=payload.draft;
  revisionSeen=state.revision=response.result.revision;
 }
 if(response.state&&(!state||response.state.revision>=state.revision)){const previous=state;state=response.state;revisionSeen=state.revision;observeOrbitGraph(previous);}if(action==='galaxy.view.save')applyGalaxyViewReceipt(state,response.result);if(response.capabilities)capabilities=response.capabilities;if(response.result?.warning)toast(response.result.warning,{kind:'warn'});if(options.render)render();return response.result;
}
function blankQuestion(type='单选'){const q={id:uid(),code:null,version:0,type,topic:state.knowledge[route.topic]?route.topic:Object.keys(state.knowledge)[0]||'',title:'',sourceId:'',anchorId:'',explanation:'',reason:''};setQuestionType(q,type);return q;}
function setQuestionType(q,type){for(const key of ['options','correctIds','correctOrder','orderMode','parameters','correctNumber','unit','tolerance','toleranceMode','term','fullName','rubric'])delete q[key];q.type=type;if(['单选','多选','判断','排序'].includes(type)){q.options=(type==='判断'?['正确','错误']:['','']).map(text=>({id:uid(),text}));q.correctIds=[];if(type==='排序'){q.correctOrder=[];q.orderMode='linear';}}if(type==='计算')Object.assign(q,{parameters:'',correctNumber:'',unit:'nm',tolerance:'',toleranceMode:'absolute'});if(type==='简答')q.rubric='';if(type==='名词解释')Object.assign(q,{term:'',fullName:'',rubric:''});}
function initializeForm(){
 aux.wordOrganizer?.unmount();
 form=null;dirty=false;undoEdit=null;editor=null;formOperation=uid();menuValues={};aux={};
 if(route.name==='iconstudio'){
  const target=iconImageTarget(state,route);
  if(target){
   aux.imageChatWorkspace=imageChatWorkspace(iconImageChats,target.targetKey);
   if(typeof route.iconDesignPrompt==='string'){
    aux.imageChatWorkspace.prompt=route.iconDesignPrompt.slice(0,300);
    aux.imageChatWorkspace.history.open=false;
   }
   if(route.imageId){
    aux.imageChatWorkspace.selectedId=route.imageId;
    aux.imageChatWorkspace.history.open=false;
   }
  }
  delete route.iconDesignPrompt;
 }
 if(route.name==='edit'){
  form=route.new?blankQuestion():qById(route.id)?clone(qById(route.id)):null;
  if(route.new&&route.questionDirectoryScope)Object.assign(form,questionDirectoryDraft(state,route.questionDirectoryScope));
 }
 if(route.name==='setup')form={topic:route.topic||'',types:[...TYPES],count:route.count||state.settings.maxQuestions,mode:'practice'};
 if(['general','plan','reminders','backup'].includes(route.name))form=clone(state.settings);
 if(route.name==='task'){form=state.tasks.find(t=>t.id===route.id)?clone(state.tasks.find(t=>t.id===route.id)):null;aux.taskSource={materialId:route.materialId||state.materials.find(m=>m.chapters?.length&&!m.needsRebind&&(!route.returnLocation?.topic||m.topic===route.returnLocation.topic))?.id||'',questions:true};}
 if(route.name==='proposal'){
  const proposal=state.proposals.find(p=>p.id===route.id);if(proposal)form=clone(proposal);else{const material=mById(route.materialId);if(material)form={id:null,version:0,materialId:material.id,chapterId:route.chapterId||material.chapters[0]?.id||'',paragraphIndex:route.paragraphIndex??0,text:route.text||'',reason:'',citation:''};}
 }
 if(route.name==='batch'){aux.importAI=route.autoAnalyze!==false;const batch=state.batches.find(b=>b.id===route.id);aux.selectedIds=batch?.items.filter(i=>i.change!=='unchanged').map(i=>i.id)||[];aux.decisions=Object.fromEntries((batch?.items||[]).map(i=>[i.id,i.decision]));aux.materialTopics=Object.fromEntries((batch?.items||[]).map(i=>[i.id,i.topic]));}
 updateDirty();
}
function isIconContext(topic,token){return navigation===token&&route.name==='iconstudio'&&route.custom&&route.topic===topic;}
async function hydrateIconReferencePreviews(token=navigation){
 const topic=route.topic,previews={...(aux.iconAttachmentPreviews||{})};for(const id of aux.customSources?.attachmentIds||[]){const item=state.assistantAttachments?.find(a=>a.id===id);if(item?.kind!=='image'||item.status!=='ready'||safeThumbnail(previews[id]))continue;try{const result=await rpc('assistant.attachments.preview',{id});if(!isIconContext(topic,token))return;if(safeThumbnail(result))previews[id]=result;else previews[id]={error:true};}catch{if(!isIconContext(topic,token))return;previews[id]={error:true};}}
 if(isIconContext(topic,token))aux.iconAttachmentPreviews=previews;
}
async function loadContext(token=navigation,{renderMap=true}={}){
 const read=(action,input)=>rpc(action,input,{reuseState:true});
 const savedRoute=clone(route);try{
  if(route.name==='manualKnowledge'&&route.selected&&
     state.system?.manualKnowledge?.points?.some(point=>point.id===route.selected)){
   try{
    const sources=await read('knowledge.sources',{nodeId:route.selected});
    if(token!==navigation)return;
    aux.nodeSources=sources;
   }catch(error){
    if(token!==navigation)return;
    aux.nodeSourcesError=error.message;
   }
  }else if(route.name==='terms'){
   const result=await read('terms.list');if(token!==navigation)return;aux.termStudy=result;aux.termError=null;
  }else if(route.name==='materialUpdate'){await materialUpdateController.load();if(token!==navigation)return;}else if(route.name==='map'&&route.view==='tasks'){const scope={};for(const key of ['fieldId','domain','topic','materialId','group','nodeId'])if(route[key])scope[key]=route[key];const result=await read('material.sync.review',{scope});if(token!==navigation)return;aux.syncReview=result;aux.syncReviewError=null;}else if(route.name==='map'&&route.view==='detail'&&route.nodeId){const result=await read('knowledge.sources',{nodeId:route.nodeId});if(token!==navigation)return;aux.nodeSources=result;}else if(route.name==='map'){if(!renderMap)return;
  }else if(route.name==='answer'||route.name==='question'||isQuestionEditModal()){
   const answering=route.name==='answer',q=answering?context().question:qById(route.id);
   aux.questionMaterial=null;aux.questionMaterialError=null;
   if(!q||answering&&!q.materialView)return;
   const [material,evidence]=await Promise.allSettled([
    q.materialView?read('question.material',{questionId:q.id,...(answering?{sessionId:route.sessionId}:{review:false})}):null,
    answering?null:loadQuestionDetailEvidence(state,q,read)
   ]);
   if(token!==navigation)return;
   if(material.status==='fulfilled')aux.questionMaterial=material.value?.material;
   else aux.questionMaterialError=material.reason.message;
   if(evidence.status==='fulfilled')aux.questionDetailEvidence=evidence.value;
   }else if(route.name==='reader'||route.name==='material'){
   const material=mById(route.id),chapterId=route.chapterId||material?.chapters[0]?.id;
   if(!material||!chapterId)return;
   if(route.name==='material'&&route.chapterOutline!=='groups'&&supportsWordOrganizer(material,route)){
    const history=route.wordHistory;
    const organizerVersion=history?.layoutHash||material.version;
    if(!aux.wordOrganizer||aux.organizerVersion!==organizerVersion){
     const data=await read('material.organizer.get',{id:material.id,version:history?.materialVersion,layoutHash:history?.layoutHash});
     if(token!==navigation)return;
     aux.wordOrganizer?.unmount();
     aux.wordOrganizer=createWordOrganizer({material:{...material,chapters:data.chapters||material.chapters},data,rpc,
      notify:(message,error)=>toast(message,error),location:route,
      onChapter:id=>{if(token===navigation&&route.id===material.id)route.chapterId=id;},
      onHistory:item=>handlers['word.organizer.history'](item).catch(reportError)});
     aux.organizerVersion=organizerVersion;
    }
   }else{
    const result=await read('material.read',{id:material.id,chapterId,version:route.version});
    if(token!==navigation)return;
    aux.reader=result;
   }
   aux.readerError=null;
  }else if(route.name==='proposal'&&form){
   const m=mById(form.materialId);if(!m||!form.chapterId)return;const result=await read('material.read',{id:m.id,chapterId:form.chapterId,version:m.version});if(token!==navigation)return;aux.reader=result;aux.readerError=null;if(!result.section.paragraphs.some(p=>p.index===Number(form.paragraphIndex)))form.paragraphIndex=result.section.paragraphs.at(-1)?.index??0;
  }else if(route.name==='report'){const result=await read('report.get',{topic:activeTopicOptions(state).some(t=>t.id===route.topic)?route.topic:undefined,start:route.start,end:route.end,days:route.days||30});if(token!==navigation)return;aux.report=result;aux.reportError=null;}
  else if(route.name==='connections'||route.name==='iconstudio'){const result=await read('cover.image.status');if(token!==navigation)return;aux.imageConnectionStatus=lastImageConnectionStatus=result;}
  else if(route.name==='usage'){const result=await read('usage.get');if(token!==navigation)return;aux.billing=result;}
  else if(route.name==='search'){const result=await read('search',{query:route.query});if(token!==navigation)return;aux.search=result;aux.searchError=null;}
  else return;
  render();if(route.name==='reader'){const target=Number.isInteger(route.paragraphIndex)?document.getElementById('paragraph-'+route.paragraphIndex):main.querySelector('.reader-text mark');if(target){const scroller=main.querySelector('.reader-scroll')||main,top=scroller.getBoundingClientRect().top+16;scroller.scrollTo({top:scroller.scrollTop+target.getBoundingClientRect().top-top,behavior:'instant'});}}
  }catch(error){if(token!==navigation)return;aux.readerError=error.message;if(savedRoute.name==='report'){aux.reportError=error.message;render();}else if(savedRoute.name==='search'){aux.searchError=error.message;render();}else if(savedRoute.name==='terms'){aux.termError=error.message;render();}else if(savedRoute.name==='map'){if(savedRoute.view==='tasks')aux.syncReviewError=error.message;aux.knowledgeSourceError=error.message;aux.nodeSourcesError=error.message;render();}else if(savedRoute.name==='material'){render();}else if(['reader','proposal','answer','question'].includes(savedRoute.name)){aux.questionMaterialError=error.message;render();}else toast(error.message,true);}
}
function confirmLeave(){return new Promise(resolve=>{
 let settled=false;const finish=value=>{settled=true;resolve(value);};showDialog({title:'尚有未保存的修改',body:'<p>保存后离开，或放弃本页修改？</p>',confirm:'放弃修改',cancel:'',onConfirm:()=>{dirty=false;finish(true);return true;},secondary:{label:'保存并离开',onClick:async()=>{if(!await saveForm())return false;finish(true);return true;}},onClose:()=>{if(!settled)finish(false);}});
});}

function assetDraftIsDirty(){return isAssetDraftDirty(assetDraft);}
function clearAssetDraft(){assetDraft=null;updateDirty();}
function hasKnowledgeTree(){return !!main.querySelector('.galaxy-tree-scroll');}
function confirmAssetLeave(){return new Promise(resolve=>{
 let settled=false;const finish=value=>{settled=true;resolve(value);};
 showDialog({title:'尚有未保存的素材修改',body:'<p>放弃本次素材库修改，或继续编辑？</p>',confirm:'放弃修改',cancel:'继续编辑',onConfirm:()=>{clearAssetDraft();finish(true);return true;},onClose:()=>{if(!settled)finish(false);}});
});}
function captureGalaxyUi(){
 const scroller=main.querySelector('.galaxy-tree-scroll');if(scroller){galaxyTreeState.scrollTop=scroller.scrollTop;for(const d of scroller.querySelectorAll('[data-tree-key]'))galaxyTreeState.expanded.set(d.dataset.treeKey,d.open);}
 const reviewRoot=main.querySelector('[data-review-material]');if(reviewRoot&&main.querySelector('[data-galaxy-node]'))galaxyReviewDrafts.set(reviewRoot.dataset.reviewMaterial,{nodes:[...main.querySelectorAll('[data-galaxy-node]:checked')].map(e=>e.dataset.galaxyNode),relations:[...main.querySelectorAll('[data-galaxy-relation]:checked')].map(e=>e.dataset.galaxyRelation),fieldId:document.getElementById('galaxy-review-field')?.value,domain:document.getElementById('galaxy-review-domain')?.value});
}
function pruneGalaxyReturns(){
 const retained=new Set();
 for(let location=route;location;location=location.returnLocation)if(location.galaxyResume)retained.add(location.galaxyResume);
 for(const id of galaxyReturns.keys())if(!retained.has(id))galaxyReturns.delete(id);
}
let renderedMaterialRoute=null;
let stopMaterialScrollRestore;
function materialDetailPosition(){
 const body=main.querySelector('[data-material-content-ready]');
 const scroller=main.querySelector('#material-detail-scroll');
 const outline=main.querySelector('#material-detail-chapters');
 return {
  materialScrollTop:body&&scroller?scroller.scrollTop:route.materialScrollTop||0,
  materialOutlineScroll: outline?.scrollTop ?? route.materialOutlineScroll ?? 0,
  materialOutlineOpen:route.materialOutlineOpen||false,
  chapterQuery:route.chapterQuery||''
 };
}
function filterMaterialChapters(){
 const list=main.querySelector('#material-detail-chapters');
 if(!list)return;
 const query=(route.chapterQuery||'').trim().toLocaleLowerCase();
 const chapters=[...list.querySelectorAll('[data-chapter-title]')];
 let visible=0;
 for(const chapter of chapters){
  chapter.hidden=!chapter.dataset.chapterTitle.toLocaleLowerCase().includes(query);
  if(!chapter.hidden)visible++;
 }
 filterChapterGroupSections(list,query);
 const count=main.querySelector('#material-detail-chapter-count');
 const emptyMatch=main.querySelector('#material-detail-no-results');
 const clear=main.querySelector('[data-action="material.detail.clear"]');
 if(count)count.textContent=query?visible+' / '+chapters.length:chapters.length+' 章';
 if(emptyMatch)emptyMatch.hidden=visible>0||!query;
 if(clear)clear.hidden=!route.chapterQuery;
}
function restoreMaterialDetail(position, searchSelection){
 filterMaterialChapters();
 const outline=main.querySelector('#material-detail-chapters');
 if(outline)outline.scrollTop=position.materialOutlineScroll||0;
 const input=main.querySelector('#material-detail-search');
 if(input&&searchSelection){
  input.focus({preventScroll:true});
  input.setSelectionRange(...searchSelection);
 }
 const scroller=main.querySelector('#material-detail-scroll');
 const body=scroller?.querySelector('[data-material-content-ready]');
 if(!body||!position.materialScrollTop)return;
 const restore=()=>{scroller.scrollTop=position.materialScrollTop;};
 restore();
 if(![...body.querySelectorAll('img')].some(img=>!img.complete))return;
 // Indexed pictures can change the document height after the reader returns.
 const observer=new ResizeObserver(restore);
 const controls=new AbortController();
 const stop=()=>{observer.disconnect();controls.abort();};
 observer.observe(body);
 for(const type of ['wheel','pointerdown','keydown','touchstart']){
  scroller.addEventListener(type,stop,{capture:true,once:true,signal:controls.signal});
 }
 stopMaterialScrollRestore=stop;
}
async function navigate(target,{discard=false,focusBody=null,resetFocus=false,rememberGalaxy=false}={}){
 const origin=route;
 if(route.name==='home'&&homeCarousel){const position=homeCarousel.capture();Object.assign(route,position);if(target?.name==='home'&&Object.hasOwn(target,'homeProgressPage'))target={...target,...position};if(target?.returnLocation?.name==='home')target={...target,returnLocation:{...target.returnLocation,...position}};}
 // Both home pagers keep their sibling page and the current workspace position.
 if(route.name==='home'&&target?.name==='home'&&(Object.hasOwn(target,'homeProgressPage')||Object.hasOwn(target,'homePlanPage')))target={...target,scrollTop:main.scrollTop};
 captureGalaxyUi();await flushCustom();
 if(typeof target==='string')target={name:target};if(target?.name==='reader'){const material=mById(target.id),candidate=state.galaxy?.nodes.find(n=>n.id===(target.nodeId||route.nodeId)&&n.materialId===target.id);if(material)target={...target,topic:material.topic,materialId:material.id,...(candidate?{nodeId:candidate.id}:{} )};}if(state.closedRound&&!(target?.name==='home'||target?.name==='answer'&&target.sessionId===state.closedRound.id)){toast('本轮尚未交卷，来源与解析交卷后开放。',true);return false;}if(!target?.name)throw Error('缺少页面目标');
 if(assetSaving)return false;
 if(target.name==='report')target={...target,reportView:target.reportView||lastReportView};
 if(target.name==='connection'||target.name==='task'&&target.id==='assistant'){
  handlers['text.connection.open'](target.name==='connection'?{id:target.id,add:target.new}:{assistant:true});
  return true;
 }
 if(target.name==='tasks'||target.name==='task'&&hasAiTaskSwitch(target.id)&&(!target.tab||target.tab==='rules')){
  target={name:'connections',returnLocation:target.returnLocation};
 }
 if(target.name==='iconlibrary'||target.name==='task'&&['cover','icons'].includes(target.id)){
  const oldLibrary=target.name==='iconlibrary';
  const category=!oldLibrary&&target.id==='cover'?'home':'topic';
  let back=target.returnLocation;
  if(back?.name==='task'&&['cover','icons'].includes(back.id))back=back.returnLocation;
  target={name:'assets',category,returnLocation:back||{name:oldLibrary?'map':'connections'}};
 }
 if(target.name==='cover'){
  const topic=target.topic;
  const activeId=state.topicCovers?.[topic]?.activeId;
  const assetId=topic&&(activeId&&activeId!=='approved'?'home-cover:'+activeId:'home-approved:'+topic);
  target={...target,name:'assets',category:'home',assetId,tab:'preview'};
 }
 let preparedAssets;
 const assetState=state;
 if(target.name==='assets'){
  preparedAssets=resolveAssetLibrary(state,target);
  target={...target,category:preparedAssets.category,deleted:preparedAssets.deleted,assetId:preparedAssets.selectedRaw?.id??null};
 }
 const sameAsset=target.name==='assets'&&route.name==='assets'&&target.category===route.category&&target.assetId===route.assetId;
 if(!sameAsset&&assetDraftIsDirty()&&!discard&&!await confirmAssetLeave())return false;
 if(dirty&&!discard&&!await confirmLeave())return false;
 if(target.name==='home'&&target.todayReviewTopic){
  try{
   await assistant.flush();
   const result=await rpc('session.startToday',{topic:target.todayReviewTopic});
   return navigate({name:'answer',sessionId:result.id,returnLocation:{name:'home'}},{discard:true});
  }catch(error){
   if(!['ROUND_LOCKED','TODAY_PLAN_GONE'].includes(error.code))throw error;
   await rpc('state.get');
   toast(error.code==='ROUND_LOCKED'?'已有一轮复习未交卷，请先继续本轮。':'该主题已不在今日复习计划中。');
   if(error.code==='ROUND_LOCKED'&&route.name==='answer'&&route.sessionId===state.closedRound?.id)return false;
   target={name:'home'};
  }
 }
 if(route.name==='answer'&&!isReadOnly())await flushAnswers();
 const preview=state.batches?.find(batch=>batch.id===route.id&&['materials','materialUpdate'].includes(batch.kind));if(preview&&((route.name==='materialUpdate'&&!(target.name==='materialUpdate'&&target.id===route.id))||(route.name==='batch'&&!(target.name==='batch'&&target.id===route.id))))await rpc('material.preview.abandon',{batchId:preview.id});
 const galaxyResume=galaxyReturns.get(target.galaxyResume);
 if(target.galaxyResume){target={...target};delete target.galaxyResume;}
 if(rememberGalaxy){
  if(route!==origin)return false;
  const snapshot=captureGalaxyNavigation();
  if(snapshot){const id=uid();galaxyReturns.set(id,snapshot);target={...target,returnLocation:{...route,scrollTop:main.scrollTop,galaxyResume:id}};}
 }
 if(!galaxyResume&&target.returnLocation?.name===route.name){
  const position=route.name==='material'?materialDetailPosition():route.name==='search'?searchReturnState(main,route):{};
  target={...target,returnLocation:{...target.returnLocation,...position,scrollTop:main.scrollTop}};
 }
 const resumed=target.name==='answer'&&!target.readonly?sessionById(target.sessionId):null;if(resumed&&['active','paused'].includes(resumed.status)&&(resumed.status==='paused'||state.closedRound?.id!==resumed.id))await rpc('session.resume',{sessionId:resumed.id});
 if((route.name==='map'||route.mapWorkspace)&&target.returnLocation&&['map','library','reader','material','questions','question','edit','batch','report','task','job','jobs'].includes(target.name))target={...target,mapWorkspace:true};
 const imageGeneration=target.name==='assets'&&target.category==='home'?target.imageGeneration:null;
 if(imageGeneration){target={...target};delete target.imageGeneration;}
 const generateIcon=target.name==='iconstudio'&&target.generateIcon;
 if(generateIcon){target={...target};delete target.generateIcon;}
 const resumeTopicEditor=target.resumeTopicEditor;
 if(resumeTopicEditor){target={...target};delete target.resumeTopicEditor;}
 const resumeAssistant=target.resumeAssistantPanel;
 if(resumeAssistant){target={...target};delete target.resumeAssistantPanel;}
 if(target.name!=='assets'||origin.name!=='assets'||target.category!==origin.category||!!target.deleted!==!!origin.deleted){
  assetBatchSelection=null;
 }
 homeCarousel?.dispose();homeCarousel=null;if(!sameAsset&&assetDraft)clearAssetDraft();route=clone(target);const token=++navigation;initializeForm();render(true,galaxyResume,assetState===state?preparedAssets:undefined);
 if(focusBody)focusGalaxyBody(focusBody);
 else if(!galaxyResume&&resetFocus)clearGalaxyFocus();
 pruneGalaxyReturns();
 main.scrollTo({top:route.scrollTop||0,behavior:'instant'});if(!isQuestionEditModal())main.focus({preventScroll:true});await loadContext(token,{renderMap:false});
 if(token===navigation&&route.name==='search')restoreGlobalSearch(main,route);
 if(token===navigation&&target.name==='report'&&target.reportTermStatus&&origin.name==='terms')
  main.scrollTo({top:route.scrollTop||0,behavior:'instant'});
 if(imageGeneration&&token===navigation)await openImageGeneration(imageGeneration);
 if(generateIcon&&token===navigation){
  const iconTarget=iconImageTarget(state,route),status=aux.imageConnectionStatus;
  if(iconTarget&&status&&!status.models?.length){
   const destination=clone(route);
   return openImageSetup('icon',route.returnLocation||origin,{name:iconTarget.name,destination});
  }
 }
 if(resumeTopicEditor&&token===navigation)await topicManager.resume(resumeTopicEditor);
 if(resumeAssistant&&token===navigation)await assistant.action('toggle',true);
 return true;
}
function openGalaxyScope(target){
 if(sameGalaxyScope(state,route,target))return;
 return navigate(fromMap(route,target),{rememberGalaxy:true});
}
let sidebarGroup,sidebarRoundId;
function sidebar(){const group=route.name==='questions'?'questions':route.mapWorkspace||['map','manualKnowledge'].includes(route.name)?'map':['general','plan','reminders','backup','connections','task','jobs','job','usage','cover','assets'].includes(route.name)?'general':['questions','question','edit','setup','answer','result','mistakes'].includes(route.name)?'questions':['library','material','reader','batch','proposal','materialUpdate','materialOrganization'].includes(route.name)?'library':['iconstudio','iconlibrary'].includes(route.name)?'map':route.name==='onboardingExample'?'home':route.name;
 const locked=state.closedRound;
 if(group===sidebarGroup&&locked?.id===sidebarRoundId)return;
 sidebarGroup=group;sidebarRoundId=locked?.id;
 document.getElementById('sidebar').innerHTML=[['今日复习','home','House'],['知识地图','map','Network'],['词条','terms','BookOpen'],['题库','questions','NotebookPen'],['学习报告','report','ChartNoAxesColumn'],['整理入库','knowledgeWorkflow','KnowledgeIntake'],['资料库','library','Folder'],['设置','general','Settings']].map(([label,name,asset])=>`<button type="button" data-action="navigate" data-value="${h(JSON.stringify(locked&&name==='questions'?{name:'answer',sessionId:locked.id}:{name}))}"${group===name?' aria-current="page"':''}${locked&&!['home','questions'].includes(name)?' disabled title="本轮交卷后恢复"':''}>${icon(asset)}<span>${label}</span></button>`).join('');
}
let bannerDemo,bannerDesktop;
function isQuestionEditModal(){
 return route.name==='edit'&&route.questionEditModal===true&&route.returnLocation?.name==='question'&&route.returnLocation.id===route.id;
}
function renderQuestionEditModal(view){
 const detail=renderView({...view,route:route.returnLocation,form:null});
 const close=b(icon('X'),'question.detail.edit.close','',{cls:'question-edit-close icon-button',aria:'关闭编辑题目'});
 return `<div inert>${detail}</div><div class="question-edit-layer">
  <section class="question-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="question-edit-title" tabindex="-1">
   <header class="question-edit-heading"><h2 id="question-edit-title">编辑题目</h2>${close}</header>
   ${renderQuestionEditor(view,{dialog:true})}
  </section></div>`;
}
function render(force=false,galaxyResume=null,preparedAssets){
 if(!state)return;
 applyAppearance();updateDirty();sidebar();
 const lock=!!state.closedRound;
 app.dataset.roundLocked=String(lock);
 const search=document.getElementById('global-search');
 search.disabled=lock;
 search.placeholder=lock?'交卷后可搜索':'搜索知识点、资料、题目或视觉内容';
 const assistantButton=document.getElementById('assistant-toggle');
 assistantButton.disabled=lock;
 assistantButton.title=lock?'本轮交卷或放弃后恢复学习助手':'';
 assistantButton.classList.add('assistant-model-toggle');
 if(lock){
  assistantButton.setAttribute('aria-expanded','false');
  if(!assistantButton.firstChild)assistantButton.innerHTML=icon('MessageCircle');
 }
 if(bannerDemo!==capabilities.demo||bannerDesktop!==capabilities.desktop){
  bannerDemo=capabilities.demo;bannerDesktop=capabilities.desktop;
  const mode=document.getElementById('mode-banner');
  mode.hidden=!bannerDemo;
  mode.innerHTML=bannerDemo?
  '<div class="top-notice" data-notice-kind="info">'+icon('CircleInfo','top-notice-icon')+
  '<div class="top-notice-copy" role="status"><strong>示例体验库</strong><p>使用独立的示例数据，API 请求为模拟。</p></div>'+
   (bannerDesktop?'<div class="top-notice-actions">'+b('退出示例库','app.exitDemo','',{cls:'quiet'})+'</div>':'')+'</div>':'';
  const windowControls=document.querySelector('.window-controls');
  windowControls.hidden=!bannerDesktop;
  for(const control of windowControls.querySelectorAll('button'))control.innerHTML=icon({minimize:'Minus',maximize:'Square',close:'X'}[control.dataset.value]);
 }
 if(U.dialogOpen()&&!force)return;
 if(route.name==='iconstudio')aux.iconImageChat=imageChatContext('icon');
 disposeTermStudy?.();disposeTermStudy=null;
 for(const dispose of connectionRails.values())dispose();
 connectionRails.clear();
 let assetSelection;
 if(route.name==='assets'){
  assetSelection=preparedAssets||resolveAssetLibrary(state,route);
  const {category,selectedRaw}=assetSelection;
  const assetId=selectedRaw?.id??null;
  if(assetDraftIsDirty()&&assetDraft.assetId!==assetId)return;
  route.category=category;
  route.assetId=assetId;
  if(!assetDraftIsDirty())assetDraft=createAssetDraft(selectedRaw);
  if(assetBatchSelection){
   assetBatchSelection=new Set(assetSelection.rawItems.filter(item=>
    assetBatchSelection.has(item.id)&&canSelectGalleryAsset(item,assetSelection.deleted)).map(item=>item.id));
   assetSelection={...assetSelection,batch:assetBatchSelection};
  }
 }
 if(route.name==='home'&&homeCarousel)Object.assign(route,homeCarousel.capture());homeCarousel?.dispose();homeCarousel=null;homeDonut?.dispose();homeDonut=null;
 const retainedMapScroll=route.name==='map'&&main.querySelector('.galaxy-canvas')?main.scrollTop:null;
 if(route.name==='iconstudio'&&!route.custom){const a=state.iconAnalyses.filter(a=>route.custom?a.binding.mode==='topic'&&a.topic===route.topic:a.binding.materialId===route.materialId&&a.binding.chapterId===route.chapterId);const current=a.find(a=>a.id===route.analysisId)||a.at(-1);if(current&&form?.id!==current.id&&!dirty)form={...clone(current),changed:false};}
 const focused=document.activeElement,fieldKey=focused?.dataset?.field,comboKey=focused?.dataset?.comboKey,selection=typeof focused?.selectionStart==='number'?[focused.selectionStart,focused.selectionEnd]:null;
 const questionEditBody=main.querySelector('.question-edit-body'),questionEditScroll=questionEditBody?.scrollTop||0;
 const questionEditAction=questionEditBody?.contains(focused)?focused?.dataset?.action:null;
 const noticeButton=main.contains(focused)&&focused.matches('.top-notice button[data-action]')?focused:null;
 const assetSearchFocused=route.name==='assets'&&focused?.id==='asset-library-query';
 const materialPosition=route.name==='material'&&renderedMaterialRoute===route?materialDetailPosition():route;
 const materialSearchSelection=route.name==='material'&&focused?.id==='material-detail-search'?selection:null;
 stopMaterialScrollRestore?.();stopMaterialScrollRestore=null;
 captureGalaxyUi();app.classList.toggle('galaxy-fullscreen',route.name==='map'&&!!route.fullscreen);
 main.classList.toggle('has-question-tree',route.name==='questions');

 const physicalMap=route.name==='map'&&!['review','questions','tasks','study','report','palette'].includes(route.view);
 const renderedState=physicalMap?orbitSceneState(state,{directory:true}):state;
 main.dataset.reading=route.name==='reader'?'true':'false';main.dataset.materialUpdate=route.name==='materialUpdate'?'true':'false';main.dataset.assetLibrary=route.name==='assets'?'true':'false';main.dataset.workbench=['task'].includes(route.name)||route.name==='iconstudio'&&route.custom||route.name==='map'||route.mapWorkspace?'true':'false';main.classList.toggle('has-galaxy',route.name==='map'||!!route.mapWorkspace);U.resetCombos();const homeProgressPageSize=main.clientWidth<950?2:4;main.dataset.homeProgressSize=String(homeProgressPageSize);const view={state:renderedState,route,form,dirty,capabilities,appVersion,workflow:route.name==='knowledgeWorkflow'?knowledgeWorkflow.snapshot(state,route):null,textModelKey:getTextModelKey(),assetDraft,assetSelection,...aux,...(route.name==='connections'?{modelConnectionControls:{text:connectionControls('text'),image:connectionControls('image')}}:{}),...(route.name==='materialUpdate'?{materialUpdate:materialUpdateController.context()}:{}),homeProgressPageSize,sceneForm:route.name==='iconstudio'&&route.custom?form:null,iconForm:route.name==='iconstudio'?form:null,customDraft:aux.customSources,undoEdit,answerPending:route.name==='answer'&&pendingAnswers.has(context().attempt?.id),answerDraft:route.name==='answer'?localAnswer():null};
 const markup=(route.assetLibraryReturn?'<div class="asset-library-return">'+nav(icon('ArrowLeft')+'返回图标与图片',route.assetLibraryReturn,{cls:'quiet'})+'</div>':'')+(isQuestionEditModal()?renderQuestionEditModal(view):renderView(view));
 const nextGraph=physicalMap&&markup.includes('id="galaxy-canvas"')?graphConfig({state:orbitSceneState(state),route}):null;
 const nextSignature=nextGraph?galaxySceneKey(nextGraph):null,oldCanvas=document.getElementById('galaxy-canvas');
 const sameScope=!!(nextGraph&&oldCanvas&&renderedOrbitScope===nextGraph.key);
 const reuseCanvas=sameScope&&galaxySignature===nextSignature;
 const stageCanvas=sameScope&&!reuseCanvas&&!!oldCanvas.querySelector('canvas');
 const retainCanvas=reuseCanvas||stageCanvas;
 const transitionPreview=!retainCanvas&&nextGraph&&oldCanvas?captureGalaxyPreview():'';
 if(!retainCanvas)disposeGalaxy();
 aux.wordOrganizer?.unmount();
 main.innerHTML=markup;
 aux.wordOrganizer?.mount(main.querySelector('[data-word-host]'));
 const questionDialog=main.querySelector('.question-edit-dialog');
 document.querySelector('#sidebar').inert=!!questionDialog;
 document.querySelector('.titlebar').inert=!!questionDialog||U.dialogOpen();
 const nextEditBody=questionDialog?.querySelector('.question-edit-body');
 if(nextEditBody)nextEditBody.scrollTop=questionEditScroll;
 if(questionDialog&&!U.dialogOpen()&&!fieldKey&&!comboKey){
  const retained=questionEditAction?questionDialog.querySelector(
   `[data-action="${CSS.escape(questionEditAction)}"][data-value="${CSS.escape(focused.dataset.value||'')}"]:not(:disabled)`):null;
  (retained||questionDialog.querySelector('[data-field="title"]')||questionDialog).focus({preventScroll:true});
 }
 if(retainCanvas)document.getElementById('galaxy-canvas').replaceWith(oldCanvas);
 else if(transitionPreview){const host=document.getElementById('galaxy-canvas');if(host){host.style.backgroundImage='url('+transitionPreview+')';host.style.backgroundSize='100% 100%';}}
 galaxySignature=nextSignature;renderedOrbitScope=nextGraph?.key??null;
 assistant.place(document.getElementById('kw-assistant-host'),focused);
 renderedMaterialRoute=route.name==='material'?route:null;
 if(renderedMaterialRoute)restoreMaterialDetail(materialPosition,materialSearchSelection);
 const drawer=main.querySelector('.appearance-drawer');if(drawer)drawer.style.maxHeight=Math.max(260,innerHeight-drawer.getBoundingClientRect().top-34)+'px';
 if(route.name==='report')U.mountReportScopeIcons(main);
 const readerTitlebar=main.querySelector('.reader-titlebar');main.style.setProperty('--reader-top',readerTitlebar?readerTitlebar.getBoundingClientRect().height+'px':'0px');
 if(fieldKey){const field=main.querySelector(`[data-field="${CSS.escape(fieldKey)}"]`);if(field){field.focus({preventScroll:true});if(selection&&typeof field.setSelectionRange==='function')try{field.setSelectionRange(...selection);}catch{}}}
 else if(comboKey)main.querySelector(`[data-combo-key="${CSS.escape(comboKey)}"]`)?.focus({preventScroll:true});
 else if(noticeButton){
  const {action,value}=noticeButton.dataset;
  main.querySelector(`.top-notice button[data-action="${CSS.escape(action)}"][data-value="${CSS.escape(value||'')}"]:not(:disabled)`)?.focus({preventScroll:true});
 }
 else if(assetSearchFocused){
  const query=main.querySelector('#asset-library-query');
  if(query.defaultValue===focused.defaultValue)query.value=focused.value;
  query.focus({preventScroll:true});
 }
 if(route.name==='map'){const config=nextGraph,parentRoute=galaxyParentLocation(renderedState,route);if(config){config.savedView=state.galaxy?.views?.[config.key];const graphOptions={...config,parentRoute,onOpenParent:()=>parentRoute&&navigate(parentRoute).catch(reportError),onFullscreen:()=>dispatch('galaxy.fullscreen',!route.fullscreen),onOpenBody:item=>{
 if(item.kind==='starship')return dispatch('galaxy.relation',item.relationId);
 const target=item.scopeRoute||(item.kind==='topic'?{name:'map',topic:item.topic}:item.kind==='group'?{name:'map',topic:item.topic,group:item.group,view:'chapter',...(route.materialId?{materialId:route.materialId}:{})}:
 item.kind==='point'?{name:'map',topic:item.topic,materialId:item.materialId,nodeId:item.nodeId,view:'detail'}:null);
 if(target)openGalaxyScope(target).catch(reportError);
 },onPlanError:(_error,{retained}={})=>{if(retained)toast('新轨道未通过校验，当前星系仍可使用。',{kind:'warn'});},onReady:()=>{const host=document.getElementById('galaxy-canvas');if(host)host.style.backgroundImage='';},onTopic:topic=>navigate(fromMap(route,{name:'map',topic})).catch(reportError),onGroup:group=>navigate(fromMap(route,{name:'map',topic:route.topic,group,view:'chapter'})).catch(reportError),onSelect:id=>navigate({...route,search:false,nodeId:id,summary:true}).catch(reportError),onRelation:id=>dispatch('galaxy.relation',id),onEscape:()=>dispatch(route.summary?'galaxy.closeSummary':'galaxy.fullscreen',false),onViewChange:v=>{lastGalaxyView=v;clearTimeout(galaxyViewTimer);galaxyViewTimer=setTimeout(()=>rpc('galaxy.view.save',{key:v.key,value:v}).catch(reportError),600);}};if(reuseCanvas)updateGalaxy(graphOptions,galaxyResume);else if(stageCanvas)replaceGalaxy(oldCanvas,graphOptions,galaxyResume);else mountGalaxy(document.getElementById('galaxy-canvas'),graphOptions,galaxyResume);}const draft=galaxyReviewDrafts.get(route.materialId);if(draft){for(const e of main.querySelectorAll('[data-galaxy-node],[data-galaxy-relation]'))e.checked=(e.dataset.galaxyNode?draft.nodes:draft.relations).includes(e.dataset.galaxyNode||e.dataset.galaxyRelation);if(draft.fieldId&&document.getElementById('galaxy-review-field'))document.getElementById('galaxy-review-field').value=draft.fieldId;if(draft.domain&&document.getElementById('galaxy-review-domain'))document.getElementById('galaxy-review-domain').value=draft.domain;}}
 const scroller=main.querySelector('.galaxy-tree-scroll');if(scroller){for(const d of scroller.querySelectorAll('[data-tree-key]'))if(galaxyTreeState.expanded.has(d.dataset.treeKey))d.open=galaxyTreeState.expanded.get(d.dataset.treeKey);const selected=scroller.querySelector('.galaxy-tree-row.selected');for(let p=selected?.parentElement;p&&p!==scroller;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;scroller.scrollTop=galaxyTreeState.scrollTop;const currentKey=scroller.closest('[data-tree-current-key]')?.dataset.treeCurrentKey;if(selected&&currentKey!==galaxyTreeState.currentKey){const box=selected.getBoundingClientRect(),viewport=scroller.getBoundingClientRect();if(box.top<viewport.top)scroller.scrollTop+=box.top-viewport.top-4;else if(box.bottom>viewport.bottom)scroller.scrollTop+=box.bottom-viewport.bottom+4;}galaxyTreeState.currentKey=currentKey||'';}
 if(route.name==='home'){homeCarousel=mountHomeCarousel(main,{position:route,onChange:position=>{if(route.name==='home')Object.assign(route,position);}});homeDonut=mountHomeDonut(main);}
 if(route.name==='terms'&&aux.termStudy){
  const {terms}=aux.termStudy;
  const targetCard=typeof route.termSenseId==='string'
   ?terms.find(card=>(card.questionTermId||card.id)===route.termId&&(card.questionSenseId||'')===route.termSenseId)
   :terms.find(card=>card.id===route.termId);
  const initialListQuery=targetCard?undefined:terms.find(card=>card.questionTermId===route.termId&&card.questionTermId)?.term;
  disposeTermStudy=renderTermStudy(main.querySelector('#term-study'),{
   ...aux.termStudy,topics:state.knowledge,materials:state.materials,termsPerRound:state.settings.termsPerRound,
   sessionState:termSessionState,initialTermId:targetCard?.id,initialListQuery,
   initialTermView:route.termView,onCreate:()=>handlers['terms.manual.edit'](),onEdit:term=>handlers['terms.manual.edit']({term}),
   onRate:async(termId,rating)=>{
    const termStudy=aux.termStudy;
    const {progress,undoKey}=await rpc('terms.rate',{termId,rating,withUndo:true},{reuseState:true});
    termStudy.progress[termId]=progress;
    return {progress,undoKey};
   },
   onUndo:async(termId,undoKey)=>{
    const termStudy=aux.termStudy;
    const {progress}=await rpc('terms.undo',{termId,undoKey},{reuseState:true});
    if(progress===null)delete termStudy.progress[termId];
    else termStudy.progress[termId]=progress;
    return progress;
   },
   onSource:source=>navigate({name:'reader',id:source.materialId,chapterId:source.chapterId,
    paragraphIndex:source.paragraphIndex,paragraphIndexes:source.paragraphIndexes,version:source.version,returnLocation:clone(route)}).catch(reportError),
   onQuestions:termId=>{
    const card=terms.find(entry=>entry.id===termId);
    const scope=card?{termScope:card.questionTermId||card.id,termSenseId:card.questionSenseId||''}:{termScope:'all'};
    return navigate({name:'questions',...scope,returnLocation:clone(route)}).catch(reportError);
   }
  });
 }
 if(route.name==='assets'){
  mountAssetLibraryMedia(main);
  main.querySelector('.asset-library-page').inert=assetSaving;
 }
 if(route.name==='iconstudio')rememberRenderedImageChat(main,aux.iconImageChat);
 if(route.name==='connections')for(const panel of main.querySelectorAll('[data-connection-current]'))mountConnectionRail(panel);
 mountGlobalSearch(main,{route,read:(action,input)=>rpc(action,input,{reuseState:true}),navigate,showDialog,search:aux.search});
 assistant.render();
 if(retainedMapScroll!==null)main.scrollTop=retainedMapScroll;
}
async function saveForm(){
 if(!form){toast('本页没有可保存的表单。',true);return false;}
 const operation = formOperation;
 const questionEditReturn=isQuestionEditModal()?route.returnLocation:null;
 const isSettings = ['general','plan','reminders','backup'].includes(route.name);
 const settingsSnapshot = isSettings ? JSON.stringify(form) : null;
 try{
  if(route.name==='map'&&route.view==='palette'){
   await rpc('galaxy.appearance.save',{targetKey:form.targetKey,expectedVersion:form.version,color:form.color,asset:form.asset,scene:form.scene,jobId:form.jobId,operationKey:formOperation});const t=[...state.galaxy.fields,...state.galaxy.subjects].find(t=>t.key===form.targetKey);form={...clone(t),targetKey:t.key,description:form.description,custom:form.custom};
  }else if(route.name==='iconstudio'&&route.custom){
   await rpc('icon.scene.draft',{topic:route.topic,scene:form,jobId:form.sceneJobId,expectedVersion:form.draftVersion});Object.assign(form,clone(state.iconScenes[route.topic]));form.draftVersion=state.iconScenes[route.topic].version;
  }else if(route.name==='iconstudio'){
   const result=await rpc('icon.review',{id:form.id,expectedVersion:form.version,summary:form.summary,points:form.points.map(p=>p.text),motif:form.motif,visualReason:form.visualReason,operationKey:formOperation});form={...clone(state.iconAnalyses.find(a=>a.id===result.id)),changed:false};
  }else if(route.name==='edit'){
   const result=await rpc('question.save',{question:form,isNew:!!route.new,expectedVersion:form.version,operationKey:formOperation});route={...route,id:result.id,new:false};form=clone(qById(result.id));
  }else if(isSettings){
   await rpc('settings.save',{patch:form,expectedVersion:form.version||1,operationKey:formOperation});form=clone(state.settings);
  }else if(route.name==='task'){
   await rpc('task.save',{id:form.id,connectionId:form.connectionId,maxTokens:Number(form.maxTokens),runMode:form.runMode,expectedVersion:form.version,operationKey:formOperation});form=clone(state.tasks.find(t=>t.id===form.id));
  }else if(route.name==='proposal'){
   const result=await rpc('proposal.save',{...form,paragraphIndex:Number(form.paragraphIndex),expectedVersion:form.version||0,operationKey:formOperation});route={...route,id:result.id};form=clone(state.proposals.find(p=>p.id===result.id));
  }else{toast('此页面没有保存命令。',true);return false;}
  dirty=false;undoEdit=null;formOperation=uid();updateDirty();
  if(questionEditReturn)await navigate(questionEditReturn,{discard:true});else render();
  toast('已保存。');return true;
 }catch(error){
  if(error.code==='VALIDATION'){
   toast(error.message,{kind:'warn'});
  }else{
   const action=error.code==='INTERNAL'&&isSettings ? {label:'重试',run:()=>{
    if(formOperation===operation&&JSON.stringify(form)===settingsSnapshot)return dispatch('form.save','');
    toast('请在当前页面重新保存。',{kind:'info'});
   }} : undefined;
   toast('保存失败',{kind:'error',detail:error.message,action});
  }
  updateDirty();
  return false;
 }
}
async function persistAnswer(attemptId){
 const edit=pendingAnswers.get(attemptId);
 if(!edit)return;
 const answer=clone(answerCache.get(attemptId)),attempt=state.attempts.find(a=>a.id===attemptId);
 if(!attempt||!answer)throw Error('找不到当前作答，未覆盖你的输入。');
 const result=await rpc('session.saveDraft',{
  sessionId:attempt.sessionId,questionId:attempt.questionId,answer,expectedVersion:attempt.draftVersion,compactDraft:true
 });
 const current=state.attempts.find(a=>a.id===attemptId);
 if(current && current.draftVersion<=result.version){
  Object.assign(current,{draft:answer,draftVersion:result.version,savedAt:result.savedAt});
 }
 if(state.revision===result.revision-1)revisionSeen=state.revision=result.revision;
 if(pendingAnswers.get(attemptId)===edit)pendingAnswers.delete(attemptId);
 updateDirty();
 document.getElementById('save-state').textContent=pendingAnswers.size?'新输入等待保存':'回答已保存';
 const roundSave=document.getElementById('round-save-status');
 if(roundSave)roundSave.innerHTML=pendingAnswers.size?'正在保存…':icon('CircleCheck')+'已保存';
}
function scheduleAnswerSave(){
 clearTimeout(saveTimer);
 saveTimer=setTimeout(()=>flushAnswers({drain:false}).catch(error=>toast(error.message,true)),700);
}
function queueAnswerSave(attempt=context().attempt,{composing=false}={}){
 if(!attempt)return;
 const wasPending=pendingAnswers.has(attempt.id);
 pendingAnswers.set(attempt.id,Symbol());
 if(!wasPending){
  updateDirty();
  const status=document.getElementById('round-save-status');
  if(status)status.textContent='正在保存…';
 }
 if(composing)clearTimeout(saveTimer);
 else scheduleAnswerSave();
}
async function flushAnswers({drain=true}={}){
 if(drain)clearTimeout(saveTimer);
 if(!pendingAnswers.size)return;
 const next=saveQueue.catch(()=>{}).then(async()=>{
  do{
   for(const attemptId of [...pendingAnswers.keys()])await persistAnswer(attemptId);
  }while(drain&&pendingAnswers.size);
 });
 saveQueue=next;
 await next;
}
function updateAnswerInput(element,{composing=false}={}){
 const {session,attempt}=context();
 if(!attempt||route.readonly||!['active','paused'].includes(session?.status))return;
 if(!answerCache.has(attempt.id))answerCache.set(attempt.id,clone(attempt.draft));
 const answer=answerCache.get(attempt.id),key=element.dataset.field.slice(7);
 if(answer[key]!==element.value){
  answer[key]=element.value;
  queueAnswerSave(attempt,{composing});
 }else if(!composing&&pendingAnswers.has(attempt.id))scheduleAnswerSave();
}
function rememberEditor(element){if(route.name!=='edit'||!form||element.closest('.dialog')||!element.dataset.field||!['text','textarea'].includes(element.type))return;editor={draftId:form.id,key:element.dataset.field,start:element.selectionStart??0,end:element.selectionEnd??0};}
function setField(key,value,{multiple=false,create=false}={}){
 if(create){handlers['topic.new'](key);return;}
 if(key.startsWith('imageChat.')){
  const [,kind,field]=key.split('.'),context=imageChatContext(kind);
  if(context&&field==='historyModel'){
   const history=context.workspace.history;
   Object.assign(history,{modelKey:value,selection:null,confirming:null,scrollTop:0});
   refreshImageChat(kind,'[data-combo-key="'+key+'"]');
   return;
  }
  if(context&&updateImageChatRequest(context,field,value)){
   if(context.choices.some(choice=>choice.key===value&&choice.connection))saveActiveModel('image',value);
   refreshImageChat(kind);
  }
  return;
 }
 if(key.startsWith('knowledgeWorkflow.')){knowledgeWorkflow.field(key,value);return;}
 if(key.startsWith('materialUpdate.')&&materialUpdateController.setField(key,value))return;
 if(key==='dialog.assetHomeTopic'||key==='dialog.assetAddAsset'||key==='dialog.assetReplaceAsset'){menuValues[key.slice(7)]=value;return;}if(assistant.setField(key,value)||topicManager.setField(key,value))return;
 if(key==='knowledge.topic'){navigate({...route,topic:value,materialId:undefined,cardId:undefined,group:undefined,groupId:undefined});return;}
 if(key==='knowledge.group'){navigate({...route,group:value,cardId:undefined});return;}
 if(key==='import.ai'){aux.importAI=value===true;render();return;}
 if(key.startsWith('taskSource.')){aux.taskSource[key.slice(11)]=value;if(key==='taskSource.materialId'){aux.taskSource.chapterId=mById(value)?.chapters[0]?.id;aux.taskSource.explicit=true;}render();return;}
 if(key.startsWith('scene.')){const prop=key.slice(6);if(prop==='element'){aux.sceneElement=Number(value);render();return;}if(!form)return;if(prop==='customStyle'){form.customStyle=value===true;if(!form.customStyle)form.style={color:'#684bff',stroke:2,followTheme:true};else form.style.followTheme=false;}else if(prop==='color')form.style.color=value;else if(prop==='stroke')form.style.stroke=Number(value);else{const e=form.elements[aux.sceneElement||0];if(e){e[prop]=prop==='label'?value:Number(value);if(prop==='size'){e.x=Math.min(e.x,24-e.size);e.y=Math.min(e.y,24-e.size);}}}dirty=true;updateDirty();for(const canvas of main.querySelectorAll('.scene-canvas,.icon-result-canvas,.scene-size-preview figure>div,.icon-result-sizes figure>div'))canvas.innerHTML=U.sceneIcon(form);if(['element','customStyle'].includes(prop))render();return;}
 if(key.startsWith('custom.')&&aux.customSources){aux.customSources[key.slice(7)]=value;scheduleCustom();return;}
 if(key==='studio.material'){const m=mById(value);navigate({name:'iconstudio',topic:route.topic,materialId:value,chapterId:m?.chapters[0]?.id});return;}
 if(key==='studio.chapter'){navigate({...route,chapterId:value,analysisId:undefined});return;}
 if(key.startsWith('studio.')&&form){if(key.startsWith('studio.point.'))form.points[Number(key.slice(13))].text=value;else form[key.slice(7)]=value;form.changed=true;dirty=true;updateDirty();if(key==='studio.motif')render();return;}
 if(key==='dialog.imageTopic'&&coverConversation){
  coverConversation.topic=value;
  refreshImageChat('cover');
  return;
 }
 if(key.startsWith('dialog.')){menuValues[key.slice(7)]=clone(value);return;}
 if(key.startsWith('materialTopic.')){aux.materialTopics[key.slice(14)]=value;return;}
 if(key.startsWith('decision.')){aux.decisions[key.slice(9)]=value;return;}
 if(!form)return;
 if(route.name==='edit'&&key==='questionDirectory'){
  Object.assign(form,questionDirectoryPatch(state,form,value));dirty=true;updateDirty();render();return;
 }
 if(route.name==='edit'&&key==='topic'&&value!==form.topic)Object.assign(form,questionDirectoryPatch(state,{...form,topic:value},''));
 if(route.name==='edit'&&key==='type'&&value!==form.type){showDialog({title:'切换题型',body:'<p>不兼容的选项与答案字段将清空。已保存的历史版本保留。</p>',confirm:'确认切换',onConfirm:()=>{setQuestionType(form,value);dirty=true;editor=null;undoEdit=null;return true;},onClose:()=>render()});return;}
 if(key.startsWith('option.')){const option=form.options?.find(o=>o.id===key.slice(7));if(option)option.text=value;}else form[key]=clone(value);
 if(key==='sourceId'){form.anchorId=mById(value)?.chapters[0]?.id||'';}
 dirty=route.name!=='setup';updateDirty();if(route.name==='plan'){const preview=document.getElementById('plan-preview');if(preview)preview.textContent=planPreview(form);}
 if(route.name==='proposal'&&['materialId','chapterId'].includes(key)){if(key==='materialId')form.chapterId=mById(value)?.chapters[0]?.id||'';form.paragraphIndex=0;form.previewHash=null;aux.reader=null;render();loadContext().catch(reportError);return;}
 if(route.name==='setup'){const available=state.questions.filter(q=>q.status==='approved'&&(!form.topic||q.topic===form.topic)&&form.types.includes(q.type));const count=document.getElementById('setup-count');if(count)count.textContent=`范围内有${available.length}题可用，本轮实际${Math.min(form.count,available.length)}题。`;const start=main.querySelector('[data-action="session.start"]');if(start)start.disabled=!available.length||!form.types.length;}
 if(multiple)return;
 if(['sourceId','type','provider','theme','fontSize','reminderCycle','minutes','count','topic','mode','paragraphIndex','backupMode','backupRetention'].includes(key))render();
}
function saveActiveModel(channel,key){
 const slot=modelSelections[channel];
 const isText=channel==='text';
 const current=isText?getTextModelKey():getImageModelKey();
 if(key===current)return false;
 const save={key};
 slot.pending=save;
 slot.queue=(slot.queue||Promise.resolve()).catch(()=>{}).then(async()=>{
  try{
   await rpc('model.'+channel+'.select',{key},{reuseState:true});
   if(isText)state.assistantModel.activeModelKey=key;
   else state.system.activeImageModel=key;
  }catch(error){
   if(slot.pending===save){
    slot.pending=null;
    if(isText){
     assistant.syncTextModel?.();
    }else{
     const kind=coverConversation?'cover':route.name==='iconstudio'?'icon':null;
     const context=kind&&imageChatContext(kind);
     if(context?.workspace.activeKey===key){
      context.workspace.activeKey=null;
      refreshImageChat(kind);
     }
    }
    syncConnectionPanel(channel);
    reportError(error);
   }
  }finally{
   if(slot.pending===save)slot.pending=null;
  }
 });
 return true;
}
function connectionControls(channel){
 return channel==='text'?textConnectionControls(state,getTextModelKey(),key=>assistant.requestPreferences(key)):
  imageConnectionControls(aux.imageConnectionStatus,getImageModelKey());
}
function mountConnectionRail(panel){
 if(panel.querySelector('[data-connection-reason]')){
  connectionRails.set(panel.dataset.connectionCurrent,mountComposerParticles(panel));
 }
}
function syncConnectionPanel(channel){
 if(route.name!=='connections')return;
 const section=main.querySelector('[data-model-connection-channel="'+channel+'"]');
 const current=section?.querySelector('[data-connection-current]');
 if(!current)return;
 const controls=connectionControls(channel);
 const taskStatus=section.querySelector('[data-ai-task-readiness]');
 if(taskStatus){
  const readiness=aiTaskReadiness(state,controls.key);
  if(taskStatus.textContent!==readiness)taskStatus.textContent=readiness;
 }
 if(current.dataset.modelKey===controls.key){updateConnectionValues(current,controls);return;}
 const next=document.createElement('template');
 next.innerHTML=currentConnectionMarkup(channel,controls);
 const panel=next.content.firstElementChild;
 connectionRails.get(channel)?.();
 connectionRails.delete(channel);
 current.replaceWith(panel);
 mountConnectionRail(panel);
 for(const row of section.querySelectorAll('[data-active-connection-key]')){
  row.querySelector('[data-current-connection-badge]').hidden=!controls.key||row.dataset.activeConnectionKey!==controls.key;
 }
}
main.addEventListener('input',event=>{
 const input=event.target;
 if(route.name==='material'&&input.id==='material-detail-search'){
  route.chapterQuery=input.value;
  filterMaterialChapters();
  return;
 }
 const panel=input.closest?.('[data-connection-current]');
 if(!panel||!input.hasAttribute('data-connection-reason'))return;
 updateConnectionRail(input,connectionControls(panel.dataset.connectionCurrent).reasons);
});
main.addEventListener('change',event=>{
 const input=event.target;
 const panel=input.closest?.('[data-connection-current]');
 if(!panel||!input.hasAttribute('data-connection-reason'))return;
 const channel=panel.dataset.connectionCurrent,controls=connectionControls(channel);
 const selected=controls.reasons[input.valueAsNumber];
 if(!selected||controls.key!==panel.dataset.modelKey)return;
 if(channel==='text')assistant.setRequestPreference(controls.key,'reasoningEffort',selected.value);
 else setImageThinkingLevel(controls.model,selected.value);
 syncConnectionPanel(channel);
});
function reportError(error){toast(error.message||'操作未完成',true);updateDirty();}
const handlers=Object.create(null);
handlers['connections.model']=(channel,trigger)=>{
 if(route.name!=='connections'||!connectionNames[channel])return;
 const {choices,key}=connectionControls(channel);
 U.openActionMenu(trigger,choices.map(choice=>({...choice,selected:choice.value===key})),{
  label:'切换'+connectionNames[channel]+'模型',preferredWidth:300,onSelect:({value})=>{
   if(!saveActiveModel(channel,value))return;
   if(channel==='text')assistant.syncTextModel();
   syncConnectionPanel(channel);
   main.querySelector('[data-model-connection-channel="'+channel+'"] [data-action="connections.model"]')?.focus({preventScroll:true});
  }
 });
};
handlers['connections.speed']=(channel,trigger)=>{
 if(route.name!=='connections'||channel!=='text')return;
 const controls=connectionControls(channel);
 U.openActionMenu(trigger,controls.speeds.map(choice=>({...choice,selected:choice.value===controls.speed})),{
  label:'选择速度',onSelect:({value})=>{
   assistant.setRequestPreference(controls.key,'serviceTier',value);
   syncConnectionPanel(channel);
  }
 });
};
handlers['connections.task.toggle']=async(id,trigger)=>{
 const task=state.tasks.find(item=>item.id===id);
 if(route.name!=='connections'||!hasAiTaskSwitch(id)||!task)return;
 const enabled=task.enabled===false;
 trigger.setAttribute('aria-checked',String(enabled));
 try{
  const result=await rpc('task.toggle',{id,enabled,expectedVersion:task.version,compact:true});
  if(state.revision===result.baseRevision&&task===state.tasks.find(item=>item.id===id)){
   task.enabled=result.enabled;
   task.version=result.version;
   revisionSeen=state.revision=result.revision;
  }else if(Number.isSafeInteger(result.revision)&&result.revision>state.revision){
   await rpc('state.get',{}, {reuseState:true});
  }
 }catch(error){
  if(error.code==='CONFLICT')await rpc('state.get',{}, {reuseState:true});
  throw error;
 }finally{
  const current=main.querySelector('[data-action="connections.task.toggle"][data-value="'+id+'"]');
  current?.setAttribute('aria-checked',String(aiTaskEnabled(state,id)));
  if(current===trigger&&document.activeElement===document.body){
   trigger.disabled=false;
   trigger.focus({preventScroll:true});
  }
 }
};
handlers['connections.task.gradingMode']=(_value,trigger)=>{
 const grading=state.tasks.find(item=>item.id==='grading');
 if(route.name!=='connections'||!grading)return;
 const selected=grading.runMode==='manual'?'manual':'on-finish';
 U.openActionMenu(trigger,[
  {label:'交卷后批阅',icon:'Clock',value:'on-finish',selected:selected==='on-finish'},
  {label:'手动发起',icon:'Play',value:'manual',selected:selected==='manual'}
 ],{label:'批阅时机',contextLabel:'批阅时机',preferredWidth:166,onSelect:({value})=>{
  if(value===selected)return;
  rpc('task.save',{id:grading.id,connectionId:grading.connectionId,maxTokens:grading.maxTokens,runMode:value,expectedVersion:grading.version})
   .then(()=>{
    if(route.name!=='connections')return;
    render();
    main.querySelector('[data-action="connections.task.gradingMode"]')?.focus({preventScroll:true});
   }).catch(reportError);
 }});
};
handlers['settings.choice']=({key,value},button)=>{
 const allowed={general:['theme','fontSize'],plan:['minutes','maxQuestions','termsPerRound','reminderDays']};
 if(!form||!allowed[route.name]?.includes(key))return;
 if(key==='reminderDays'){
  const selected=form.reminderDays||[];
  setField(key,selected.includes(value)?selected.filter(day=>day!==value):[...selected,value],{multiple:true});
  button.setAttribute('aria-pressed',String(form.reminderDays.includes(value)));
  return;
 }
 const updateQuantity=key==='maxQuestions'||key==='termsPerRound';
 setField(key,value);
 if(updateQuantity)render();
 main.querySelectorAll('[data-action="settings.choice"]').forEach(control=>{
  if(control.dataset.value===button.dataset.value)control.focus({preventScroll:true});
 });
};
handlers['topic.new']=(key,afterCreate,assignmentScope)=>{
 let createdId=null;
 U.closeMenu(false);const itemId=key?.startsWith('materialTopic.')?key.slice(14):null,item=itemId?state.batches.find(batch=>batch.id===route.id)?.items.find(item=>item.id===itemId):null;
 const operationKey=uid(),suggested='';let iconDraft,assignmentEditor;
 const layer=showDialog({title:'新增知识主题',body:topicIdentity(state,null,suggested)+topicAssignmentFields()+note(item?'创建后选中当前资料；其他资料的勾选与归属保持不变。主题会独立保存，取消本批导入不会删除已创建主题。':'主题会保存到本地知识目录，可用于资料、题目和复习。'),confirm:item?'创建并选中':'创建主题',onConfirm:async layer=>{
  const assignment=assignmentEditor.value();
  const result=await rpc('topic.create',{name:dialogValue(layer,'topic-name'),icon:iconDraft.asset,...(assignment&&{assignment}),...(item?{batchId:route.id,itemId}:{}),operationKey});
  createdId=result.id;if(item)aux.materialTopics[itemId]=result.id;else if(key==='topic'&&form){
   if(route.name==='edit'&&form.topic!==result.id)Object.assign(form,questionDirectoryPatch(state,{...form,topic:result.id},''));
   form.topic=result.id;dirty=route.name!=='setup';updateDirty();
  }else if(route.name==='map'&&!afterCreate)route={...route,topic:result.id};
  toast('已创建主题“'+result.name+'”。');return true;
 },onClose:()=>{render();if(createdId&&iconDraft.customize)navigate({name:'iconstudio',topic:createdId,custom:true,generateIcon:true,returnLocation:clone(route)}).catch(reportError);else if(createdId&&afterCreate)Promise.resolve(afterCreate(createdId)).catch(reportError);}});
 iconDraft=mountTopicIcon(layer,{state});
 assignmentEditor=mountTopicAssignmentFields(layer,state,assignmentScope);
};
async function openTopicActions({id,point}){
 if(!hasKnowledgeTree()||U.dialogOpen()||!Object.hasOwn(state.knowledge,id))return;
 // Opening another theme's menu must not carry a node/material from the old theme.
 // Keep the canvas scope until the user explicitly chooses an action.
 const button=main.querySelector('[data-topic-menu="'+CSS.escape(id)+'"]');if(!button)return;
 U.openActionMenu(button,directoryRowActions('topic'),{label:'主题操作',contextLabel:state.knowledge[id],point,onSelect:({id:action})=>
  action==='group'?createDirectoryEntry('group',route,{topic:id}):dispatch(action==='edit'?'topic.manage':'topic.remove',id)});
}
handlers['topic.menu']=value=>openTopicActions(typeof value==='object'?value:{id:value});

function treeGroupNodes(topic,group){
 return state.galaxy.nodes.filter(n=>n.topic===topic&&n.group===group);
}
function orderedTreeIds(key,ids){
 return orderGalaxyTreeItems(ids,readGalaxyTreeOrder()[key],id=>id);
}
function updateTreeOrder(key,ids){
 try{saveGalaxyTreeOrder(key,ids);}catch(error){reportError(error);}
}
async function onSubjectChanged({action,fieldId,id,name,previousName,destinationSubjectId}){
 const branchKey='field:'+fieldId;
 const field=main.querySelector(`[data-tree-key="${CSS.escape(branchKey)}"]`);
 if(field)field.open=true;
 galaxyTreeState.expanded.set(branchKey,true);
 const subject=state.galaxy.subjects.find(item=>item.id===(action==='delete'||action==='assign'?destinationSubjectId:id));
 if(action==='create'&&subject){
  galaxyTreeState.expanded.set('subject:'+subject.id,true);
  if(['map','questions'].includes(route.name))return openDirectoryScope(route,{fieldId,domain:subject.name,subjectId:subject.id});
 }
 if(action==='rename'||action==='delete'){
  const oldKey=topicParentOrderKey(fieldId,previousName||(action==='delete'?name:''));
  const newKey=topicParentOrderKey(fieldId,subject?.name||'');
  const order=readGalaxyTreeOrder(),previous=order[oldKey];
  if(oldKey!==newKey&&Array.isArray(previous))updateTreeOrder(newKey,[...new Set([...(order[newKey]||[]),...previous])]);
  for(let current=route;current;current=current.returnLocation){
   if(current.subjectId!==id&&!(current.fieldId===fieldId&&current.domain===(previousName||name)))continue;
   if(subject){current.subjectId=subject.id;current.domain=subject.name;}
   else{delete current.subjectId;delete current.domain;}
  }
 }
 render(true);
}
const subjectContext=()=>({state,rpc,showDialog,toast,onChanged:onSubjectChanged,
 onCreateTopic:subject=>createDirectoryEntry('topic',route,{fieldId:subject.fieldId,domain:subject.name,subjectId:subject.id})});
handlers['galaxy.subject.new']=input=>openSubjectEditor(subjectContext(),input);
handlers['galaxy.subject.assign']=input=>openSubjectAssignment(subjectContext(),input);
handlers['galaxy.subject.menu']=({id},trigger)=>openSubjectMenu(subjectContext(),id,trigger);
function treeGroupBranch(topic,group){
 return main.querySelector(`[data-tree-topic="${CSS.escape(topic)}"] [data-tree-group="${CSS.escape(group)}"]`);
}
async function moveTreePoint({topic,nodeId,fromGroup,toGroup,targetId,side}){
 const origin=route;
 const result=await rpc('galaxy.point.move',{topic,nodeId,fromGroup,toGroup});
 if(!result.changed)return;
 const key=pointOrderKey(topic,toGroup);
 const ids=orderedTreeIds(key,treeGroupNodes(topic,toGroup).map(n=>n.id)).filter(id=>id!==nodeId);
 const index=ids.indexOf(targetId);
 ids.splice(index===-1?ids.length:index+Number(side==='after'),0,nodeId);
 updateTreeOrder(key,ids);
 if(!treeGroupNodes(topic,fromGroup).some(node=>!node.manual))updateEditedTreeRoute(topic,fromGroup,null);
 if(route===origin){const branch=treeGroupBranch(topic,toGroup);if(branch)branch.open=true;}
 render();
 toast('已移至「'+toGroup+'」。');
}

function updateEditedTreeRoute(topic,group,title,removed,groupId){
 for(let current=route;current;current=current.returnLocation){
  if(current.topic===topic&&group!==undefined&&current.group===group&&(groupId?current.groupId===groupId:!current.groupId)){
   if(title)current.group=title;
   else{delete current.group;delete current.groupId;delete current.groupKind;if(current.view==='chapter')delete current.view;}
  }
  if(removed?.has(current.nodeId)){
   delete current.nodeId;
   if(current.name==='map'&&current.view==='detail'){
    delete current.materialId;
    delete current.view;
   }
  }
 }
}
function openDirectoryScope(origin,patch){
 if(origin.name==='questions')return navigate(questionScopeRoute(origin,patch));
 const {nodeId,group,fieldId,topic}=patch;
 return navigate({...patch,name:'map',...(nodeId?{view:'detail'}:group?{view:'chapter'}:fieldId&&!topic?{view:'domain'}:{})});
}
function directoryContext(origin,onCreated){
 return {state,route,rpc,navigate,showDialog,toast,onSaved:()=>render(),onCreated:onCreated||
  (({id,topic})=>openDirectoryScope(origin,{topic,nodeId:id}))};
}
function resolveDirectoryEntry(scope){
 const node=state.galaxy?.nodes.find(item=>item.id===scope.nodeId);
 const topic=node?.topic||scope.topic;
 const records=savedDirectoryGroups(state).filter(item=>item.topic===topic);
 const groupId=node?.manualGroupId||scope.groupId;
 const title=node?node.group:scope.group;
 const byTitle=records.filter(item=>item.title===title);
 const group=groupId?records.find(item=>item.id===groupId):
  !node&&scope.groupKind!=='generated'&&byTitle.length===1?byTitle[0]:undefined;
 return {node,topic,group,title};
}
function createDirectoryEntry(kind,origin,scope){
 const {node,topic,group,title}=resolveDirectoryEntry(scope);
 const assignmentScope={fieldId:scope.fieldId,domain:scope.domain,subjectId:scope.subjectId};
 if(kind==='subject')return openSubjectEditor(subjectContext(),{fieldId:scope.fieldId});
 if(kind==='topic')return handlers['topic.new']('',id=>openDirectoryScope(origin,{topic:id}),assignmentScope);
 const topicIds=!topic&&(scope.fieldId||scope.subjectId)?Object.keys(state.knowledge).filter(id=>{
   const identity=topicScopeIdentity(state,id);
   if(scope.subjectId)return identity.subjectId===scope.subjectId;
   if(scope.domain)return identity.fieldId===scope.fieldId&&identity.domain===scope.domain;
   if(scope.fieldId==='unknown'||scope.fieldId==='unclassified')return identity.fieldId==='unclassified';
   return identity.fieldId===scope.fieldId;
 }):undefined;
 if((kind==='group'||kind==='question')&&(topicIds?.length===0||!Object.keys(state.knowledge).length)){
  return handlers['topic.new']('',id=>createDirectoryEntry(kind,origin,{...scope,topic:id}),assignmentScope);
 }
 if(kind==='question'){
  const target=topic||topicIds?.[0];
  return navigate({name:'edit',new:true,topic:target,
   questionDirectoryScope:{...scope,topic:target,...(group&&{group:group.title,groupId:group.id})},returnLocation:origin});
 }
 if(kind==='group'){
  const onCreated=({id,topic})=>{
   const saved=state.system.manualKnowledge.groups.find(item=>item.id===id);
   return openDirectoryScope(origin,{topic,group:saved.title,groupId:id});
  };
  return openManualGroup(directoryContext(origin,onCreated),{topic,topicIds});
 }
 const generatedGroup=!group&&title&&(!node||!node.manual||node.manualGeneratedGroup)?title:undefined;
 return openManualPoint(directoryContext(origin),{...assignmentScope,topic,groupId:group?.id,generatedGroup});
}
function editDirectoryRecord(kind,record,origin){
 const onCreated=kind==='group'?({id,topic})=>{
  const saved=state.system.manualKnowledge.groups.find(item=>item.id===id);
  updateEditedTreeRoute(topic,record.title,saved.title,null,id);
  return openDirectoryScope(origin,{topic,group:saved.title,groupId:id});
 }:undefined;
 const edit=kind==='group'?openManualGroup:openManualPoint;
 return edit(directoryContext(origin,onCreated),{id:record.id,rename:kind==='group'});
}

function renameDirectoryRecord(kind,record,onSave){
 const group=kind==='group',title=group?'重命名分组':'重命名知识点';
 const limit=record.titleLimit||(group?80:120);
 return showDialog({title,body:field(group?'分组名称':'知识点名称','directory-record-title',record.title,{attrs:`maxlength="${limit}"`}),
  confirm:'保存名称',onConfirm:async layer=>{
   const name=dialogValue(layer,'directory-record-title').trim();
   if(!name)throw Error('请填写名称。');
   await onSave(name);
   return true;
  },onClose:()=>render()});
}
function removeDirectoryRecord(kind,record,origin){
 const group=kind==='group',title=group?'删除分组':'删除知识点';
 const summary=group?'组内知识点会移回主题。':'直接子知识点会移到此知识点原来的上级或分组。';
 return showDialog({title:title+'？',body:'<p>'+h(record.title)+'</p><p>'+summary+'关联资料、题目和历史作答会保留。</p>',
  confirm:title,onConfirm:async()=>{
   const result=await rpc(group?'manual.knowledge.group.remove':'manual.knowledge.remove',
    {id:record.id,expectedVersion:record.version,confirmed:true});
   updateEditedTreeRoute(result.topic,group?record.title:undefined,null,group?null:new Set([record.id]),group?record.id:undefined);
   const parent=result.parentId&&state.galaxy.nodes.find(node=>node.id===result.parentId);
   const previousGroup=result.groupId&&savedDirectoryGroups(state).find(item=>item.id===result.groupId);
   const destination=parent?{nodeId:parent.id}:previousGroup?{group:previousGroup.title,groupId:previousGroup.id}:{};
   await openDirectoryScope(origin,{topic:result.topic,...destination});
   return true;
  }});
}
function updateGeneratedDirectory({node,topic,title:group},action){
 const items=treeGroupNodes(topic,group).filter(item=>!item.manual),name=node?.title||group,kind=node?'知识点':'分组';
 if(action==='edit')return dispatch('knowledge.edit',{nodeId:node.id});
 if(action==='rename'){
  const parentKey=groupOrderKey(topic);
  const groups=orderedTreeIds(parentKey,[...new Set(state.galaxy.nodes.filter(n=>n.topic===topic&&n.group).map(n=>n.group))]);
  const points=orderedTreeIds(pointOrderKey(topic,group),treeGroupNodes(topic,group).map(n=>n.id));
  return renameDirectoryRecord(node?'point':'group',{title:name,titleLimit:node?100:80},async title=>{
   const result=await rpc(node?'galaxy.point.rename':'galaxy.group.rename',node?{topic,nodeId:node.id,title,expectedTitle:name}:{topic,group,title});
   if(result.changed&&!node){
    const next=result.title||title;
    updateTreeOrder(parentKey,groups.map(id=>id===group?next:id));
    updateTreeOrder(pointOrderKey(topic,next),points);
    galaxyTreeState.expanded.set('group:'+topic+':'+next,true);
    updateEditedTreeRoute(topic,group,next);
   }
  });
 }
 const expectedRevision=state.revision;
 const removal=node?'将从目录移除这个知识点。':'将从目录移除这个分组及其中的 '+items.length+' 个分析知识点。手动新增的知识点会保留在主题下。';
 return showDialog({title:'删除'+kind+'？',body:'<p>'+h(name)+'</p><p>'+removal+'原文和已有题目会保留。</p>',confirm:'删除'+kind,onConfirm:async()=>{
  const result=await rpc(node?'galaxy.point.delete':'galaxy.group.delete',
   {topic,confirm:true,expectedRevision,...(node?{nodeId:node.id}:{group})});
  if(result.changed)updateEditedTreeRoute(topic,node&&items.length>1?undefined:group,null,new Set(node?[node.id]:items.map(n=>n.id)));
  return true;
 },onClose:()=>render()});
}
function openDirectoryItem(scope,trigger,point){
 if(!trigger?.isConnected||U.dialogOpen())return;
 const origin=route,entry=resolveDirectoryEntry(scope),{node,group,title}=entry;
 if(scope.kind==='point'&&!node||scope.groupId&&!group)return;
 const pointRecord=node?.manual?state.system.manualKnowledge?.points.find(item=>item.id===node.id):null;
 if(node?.manual&&!pointRecord)return;
 const record=pointRecord||group;
 const kind=node?'point':'group';
 const actions=directoryRowActions(kind).map(action=>action.id==='edit'&&node?.needsSync&&!pointRecord?
  {...action,disabled:true,detail:'旧版分析条目可查看，更新资料后可编辑。'}:action);
 U.openActionMenu(trigger,actions,{label:'目录操作',contextLabel:node?.title||group?.title||title,point,onSelect:({id:action})=>{
  if(action==='point')return createDirectoryEntry('point',origin,scope);
  if(!record)return updateGeneratedDirectory(entry,action);
  if(group?.materialId&&(!node||!pointRecord)){
   const material=mById(group.materialId);
   if(!material)return;
   const onChanged=result=>{
    updateEditedTreeRoute(record.topic,record.title,action==='delete'?null:result.title,null,record.id);
    return openDirectoryScope(origin,action==='delete'?{topic:record.topic}:{topic:record.topic,group:result.title,groupId:record.id});
   };
   if(action==='delete')return removeChapterGroup(material,record,onChanged);
   return renameDirectoryRecord(kind,record,async title=>onChanged(await rpc('chapter.groups.rename',{
    materialId:material.id,groupId:record.id,expectedGroupVersion:record.version,title
   })));
  }
  if(action==='delete')return removeDirectoryRecord(kind,record,origin);
  if(kind==='point'&&action==='rename')return renameDirectoryRecord(kind,record,title=>rpc('manual.knowledge.save',{
   id:record.id,expectedVersion:record.version,title,displayTitle:'',conclusion:record.conclusion
  }));
  return editDirectoryRecord(kind,record,origin);
 }});
}
function openTreeItemActions(target,point){
 const subject=target.closest?.('[data-subject-row]');
 const subjectTrigger=subject?.querySelector(':scope > [data-subject-menu]');
 if(subjectTrigger&&!U.dialogOpen()){
  openSubjectMenu(subjectContext(),subject.dataset.subjectRow,subjectTrigger,point);
  return true;
 }
 const row=target.closest?.('[data-directory-row]');
 const trigger=row?.querySelector(':scope > [data-directory-menu]');
 if(!trigger||U.dialogOpen())return false;
 openDirectoryItem(JSON.parse(trigger.dataset.value),trigger,point);
 return true;
}
handlers['knowledge.directory.item']=(scope,trigger)=>openDirectoryItem(scope,trigger);
handlers['knowledge.directory.pointEdit']=(scope)=>editDirectoryRecord('point',scope,route);
bindGalaxyTreeDrag(main,{
 canMove:()=>!U.dialogOpen()&&!U.hasMenu(),
 onReorder:(key,ids)=>{
  const [kind,fieldId]=JSON.parse(key);
  return kind==='subjects'?rpc('galaxy.subject.reorder',{fieldId,subjectIds:ids,expectedRevision:state.revision}):saveGalaxyTreeOrder(key,ids);
 },onMovePoint:moveTreePoint,onError:reportError,
});
handlers['topic.manage']=id=>topicManager.manage(id);
handlers['topic.remove']=id=>topicManager.remove(id);
handlers.navigate=target=>navigate(target,{resetFocus:target==='map'||isGalaxyOverview(target)});
handlers['galaxy.drill']=openGalaxyScope;
handlers['galaxy.hierarchyGuide']=()=>showDialog({title:'层级图例',body:`<dl class="galaxy-hierarchy-legend">${hierarchyLegend.map(([sky,knowledge])=>`<dt>${h(sky)}</dt><dd>${h(knowledge)}</dd>`).join('')}</dl>`,confirm:'关闭',cancel:'',onConfirm:()=>true});
handlers['galaxy.breadcrumb']=target=>navigate(restoredGalaxyScope(state,route,target));
handlers['galaxy.focusScope']=target=>{
 const focusBody=hierarchyTargetId(state,target);
 if(focusGalaxyBody(focusBody))return;
 if(main.querySelector('#galaxy-canvas')){
  const next=galaxyDirectoryNavigation(state,route,target);
  if(next)return navigate(restoredGalaxyScope(state,route,next.scope),{focusBody:next.focusId});
  return;
 }
 if(target.nodeId)return navigate(target);
 if(target.topic)return navigate(fromMap(route,topicOverviewRoute(state,target.topic)),{focusBody});
 if(isGalaxyOverview(target))return navigate(target,{resetFocus:true});
 return openGalaxyScope(target);
};
handlers['workflow.fromAnswer']=async target=>{
 if(await navigate(target)!==false)assistant.focusAnswer(target.threadId,target.messageId);
};
handlers['assistant.toggle']=value=>{if(state.closedRound){toast('本轮交卷后恢复学习助手。');return;}return assistant.action('toggle',value);};
handlers['assistant.connection.configure']=async(_value,trigger)=>{
 const origin=route;
 const wide=!!trigger?.closest('#kw-assistant-host');
 await assistant.flush();
 if(route!==origin)return;
 const returnLocation={...clone(origin),scrollTop:main.scrollTop,...(!wide&&{resumeAssistantPanel:true})};
 await assistant.action('toggle',false);
 try{
  const opened=await navigate({name:'connections',assistantConnectionGuide:wide?'workflow':'sidebar',returnLocation});
  if(opened){
   const heading=main.querySelector('[data-model-connection-channel="text"] h2');
   heading?.scrollIntoView({block:'nearest'});
   heading?.focus({preventScroll:true});
  }
 }finally{
  if(!wide&&route===origin)await assistant.action('toggle',true);
 }
};
handlers['assistant.connection.resume']=async()=>{
 if(route.name!=='connections'||!route.assistantConnectionGuide||
    !state.assistantModel?.requestConnections?.length)return;
 assistant.prepareConnectionReturn();
 await navigate(route.returnLocation);
};
handlers['assistant.mode']=value=>assistant.action('mode',value);
handlers['assistant.current']=value=>assistant.action('current',value);
handlers['assistant.general']=value=>assistant.action('general',value);
handlers['assistant.source.update']=value=>assistant.action('source.update',value);
handlers['assistant.scope.current']=value=>assistant.action('scope.current',value);
handlers['assistant.suggest']=value=>assistant.action('suggest',value);
handlers['assistant.new']=value=>assistant.action('new',value);
handlers['assistant.history']=value=>assistant.action('history',value);
handlers['assistant.history.clear']=value=>assistant.action('history.clear',value);
handlers['assistant.history.peek']=value=>assistant.action('history.peek',value);
handlers['assistant.history.select']=value=>assistant.action('history.select',value);
handlers['assistant.history.toggle']=value=>assistant.action('history.toggle',value);
handlers['assistant.thread.rename']=value=>assistant.action('thread.rename',value);
handlers['assistant.thread.archive']=value=>assistant.action('thread.archive',value);
handlers['assistant.thread.restore']=value=>assistant.action('thread.restore',value);
handlers['assistant.thread.delete']=value=>assistant.action('thread.delete',value);
handlers['assistant.archived']=value=>assistant.action('archived',value);
handlers['assistant.quote.remove']=value=>assistant.action('quote.remove',value);
handlers['assistant.attachments.pick']=value=>assistant.action('attachments.pick',value);
handlers['assistant.attachment.remove']=value=>assistant.action('attachment.remove',value);
handlers['assistant.feedback.approve']=value=>assistant.action('feedback.approve',value);
handlers['assistant.feedback.revert']=value=>assistant.action('feedback.revert',value);
handlers['assistant.feedback.designIcon']=value=>assistant.action('feedback.designIcon',value);
handlers['assistant.selection.copy']=value=>assistant.action('selection.copy',value);
handlers['assistant.selection.quote']=value=>assistant.action('selection.quote',value);
handlers['assistant.copy.message']=value=>assistant.action('copy.message',value);
handlers['assistant.send']=value=>assistant.action('send',value);
handlers['assistant.stop']=value=>assistant.action('stop',value);
handlers['assistant.retry']=value=>assistant.action('retry',value);
handlers['assistant.context']=value=>assistant.action('context',value);
handlers['assistant.clear']=value=>assistant.action('clear',value);
handlers['assistant.page.current']=value=>assistant.action('page.current',value);
handlers['assistant.product.save']=value=>assistant.action('product.save',value);
handlers['assistant.product.edit']=value=>assistant.action('product.edit',value);
handlers['assistant.copy']=value=>assistant.action('copy',value);
handlers['assistant.export']=value=>assistant.action('export',value);

function addSceneElement(asset){if(!U.iconNames().includes(asset))throw Error('请选择有效组件');if(form.elements.length>=16)throw Error('每个图标最多16个组件');form.elements.push({id:uid(),asset,label:COMPONENTS.find(x=>x[0]===asset)?.[1]||iconLibrary(state).find(x=>x.asset===asset)?.label||asset,x:6,y:6,size:12,rotation:0});aux.sceneElement=form.elements.length-1;dirty=true;render();}
handlers['scene.add']=asset=>{if(asset){addSceneElement(asset);return;}menuValues.sceneAsset='Layers';showDialog({title:'添加图形组件',body:combo('组件库','dialog.sceneAsset','Layers',U.iconNames().map(value=>({value,label:(COMPONENTS.find(x=>x[0]===value)?.[1]||iconLibrary(state).find(x=>x.asset===value)?.label||value)})))+field('组件名称','scene-label','',{attrs:'maxlength="30"'})+note('组件来自本地真实图标库。可通过位置、大小、旋转组合，不限于原先八类方向。'),confirm:'添加组件',onConfirm:layer=>{addSceneElement(menuValues.sceneAsset);const label=dialogValue(layer,'scene-label').trim();if(label)form.elements.at(-1).label=label;return true;},onClose:()=>render()});};
handlers['scene.remove']=()=>{form.elements.splice(aux.sceneElement||0,1);aux.sceneElement=Math.max(0,Math.min(aux.sceneElement||0,form.elements.length-1));dirty=true;render();};
handlers['scene.duplicate']=()=>{const element=clone(form.elements[aux.sceneElement||0]);if(!element)return;addSceneElement(element.asset);form.elements[aux.sceneElement]={...element,id:uid(),x:Math.min(24-element.size,element.x+1),y:Math.min(24-element.size,element.y+1)};render();};
handlers['scene.candidate']=index=>{const job=state.jobs.filter(j=>j.kind==='iconComposition'&&j.topic===route.topic&&j.status==='succeeded').at(-1),candidate=job?.result?.scenes[index];if(!candidate)throw Error('构图不存在');form={...clone(candidate),sceneJobId:job.id,draftVersion:state.iconScenes?.[route.topic]?.version||0,customStyle:candidate.style.followTheme===false||candidate.style.color!=='#684bff'||candidate.style.stroke!==2};aux.sceneElement=0;dirty=true;render();};
handlers['scene.zoom']=delta=>{aux.sceneZoom=delta?Math.max(200,Math.min(800,(aux.sceneZoom||400)+Number(delta))):400;render();};
handlers['scene.background']=value=>{if(value!=='light'&&value!=='dark')return;aux.iconPreviewBackground=value;render();};
handlers['scene.adopt']=()=>showDialog({title:'保存并采用这个主题图标？',body:'<p>当前组件构图会作为本主题图标，原图标保留，可恢复上一版。</p>',confirm:'保存并采用',onConfirm:async()=>{if(!await saveForm())return false;await rpc('icon.scene.adopt',{topic:route.topic,draftVersion:form.draftVersion,expectedVersion:state.topicIcons[route.topic]?.version||0});toast('主题图标已更新。');return true;},onClose:()=>render()});

handlers['knowledge.analyze']=materialId=>{
 const material=mById(materialId);
 if(!material)throw Error('资料不存在');
 menuValues.knowledgeQuestions=true;
 return showTextRequestDialog('summary',{
  title:'分析资料中的知识要点',
  body:'<p>'+h(material.name)+'</p>'+combo('完成知识提炼后','dialog.knowledgeQuestions',true,[{value:true,label:'使用出题任务连接生成待审题'},{value:false,label:'仅提炼知识卡片'}])+note('发送这份资料的提取正文。长文会分块分析并显示覆盖范围，后续出题使用出题任务连接。'),
  confirm:'确认范围并分析',
  onConfirm:async(_layer,requestOptions)=>{
   await rpc('knowledge.analyze',{materialId,questions:menuValues.knowledgeQuestions===true,requestOptions});
   await navigate({name:'map',topic:material.topic,materialId,returnLocation:clone(route)});
   return true;
  },onClose:()=>render()
 });
};
handlers['material.organize.configure']=async()=>{
 if(!organizingMaterial())return;
 const origin={...clone(route),...materialDetailPosition()};
 const opened=await navigate({name:'connections',materialOrganizationOrigin:true,returnLocation:origin});
 if(opened)main.querySelector('[data-model-connection-channel="text"] h2')?.focus({preventScroll:true});
};
handlers['word.organizer.reload']=async()=>{
 if(!supportsWordOrganizer(organizingMaterial(),route))return;
 aux.wordOrganizer?.unmount();
 aux.wordOrganizer=null;
 aux.readerError=null;
 render();
 await loadContext();
};
handlers['word.organizer.history']=item=>{
 if(route.name!=='material')return Promise.resolve();
 return navigate({...route,wordHistory:item||undefined,chapterId:undefined,paragraphIndex:undefined,
  paragraphIndexes:undefined,chapterOutline:'source',materialScrollTop:0});
};
handlers['word.organizer.start']=async()=>{
 if(route.wordHistory||!supportsWordOrganizer(organizingMaterial(),route))return;
 if(route.chapterOutline==='groups'){
  route={...route,chapterOutline:'source'};
  if(!aux.wordOrganizer)await loadContext();
  else render();
 }
 if(!aux.wordOrganizer)await handlers['word.organizer.reload']();
 aux.wordOrganizer?.start();
};
handlers['material.organize.request']=materialId=>{
 const material=mById(materialId);
 const origin=route.name==='connections'&&route.materialOrganizationOrigin?route.returnLocation:null;
 if(origin?.name!=='material'||origin.id!==materialId||!material)return;
 const chapterId=origin.chapterId||material.chapters[0]?.id;
 menuValues.materialOrganizeScope='chapter';
 return showTextRequestDialog('summary',{
  title:'确认整理范围',
  body:`<p>${h(material.name)}</p>`+combo('分析范围','dialog.materialOrganizeScope','chapter',[
   {value:'chapter',label:'当前章节'},{value:'document',label:'整份资料'}
  ])+note('确认后仅发送所选范围内的索引正文给本次选择的文本模型。分组、知识点和词条须勾选确认后才会纳入本地知识库。'),
  confirm:'生成整理建议',
  onConfirm:async(_layer,requestOptions)=>{
   const {analysisKey}=await rpc('material.organize.request',{materialId,chapterId,scope:menuValues.materialOrganizeScope,expectedVersion:material.version,requestOptions});
   await navigate({name:'materialOrganization',materialId,analysisKey,returnLocation:origin});return true;
  }
 });
};
handlers['material.organize.adopt']=async analysisKey=>{
 if(route.name!=='materialOrganization'||route.analysisKey!==analysisKey)return;
 const ids=(route.organizeSelected||[]).slice();
 if(!ids.length)return;
 const result=await rpc('material.organize.adopt',{analysisKey,ids});
 const word=supportsWordOrganizer(mById(route.materialId),route.returnLocation||{});
 route={...route,organizeSelected:[],...(route.returnLocation&&(word||result.groups)?{
  returnLocation:{...route.returnLocation,chapterOutline:word?'source':'groups'}}:{})};
 render();
 toast(`已纳入 ${result.groups} 个分组、${result.points} 条知识点、${result.terms} 条词条${result.skipped?`，${result.skipped} 项已存在或章节已分组`:''}。`);
};
handlers['material.organize.source']=({chapterId,paragraphIndex})=>{
 if(route.name!=='materialOrganization'||!Number.isSafeInteger(paragraphIndex)||!mById(route.materialId)?.chapters.some(chapter=>chapter.id===chapterId))return;
 return navigate({name:'material',id:route.materialId,chapterId,paragraphIndex,returnLocation:clone(route)});
};
main.addEventListener('change',event=>{
 const check=event.target.closest?.('[data-organize-suggestion]');
 if(route.name!=='materialOrganization'||!check)return;
 const current=new Set(route.organizeSelected||[]);
 if(check.checked)current.add(check.dataset.organizeSuggestion);else current.delete(check.dataset.organizeSuggestion);
 route.organizeSelected=[...current];
 const button=main.querySelector('[data-action="material.organize.adopt"]');
 if(button)button.disabled=!current.size;
});

function organizingMaterial(){
 const material=mById(route.id);
 return route.name==='material'&&material?.status==='indexed'&&!material.needsRebind&&(!route.version||route.version===material.version)?material:null;
}
function showChapterGroups(){route={...route,...materialDetailPosition(),chapterOutline:'groups'};render(true);}
handlers['chapter.outline']=async value=>{
 if(!organizingMaterial()||!['source','groups'].includes(value))return;
 route={...route,...materialDetailPosition(),chapterOutline:value};render();
 if(supportsWordOrganizer(organizingMaterial(),route))await loadContext();
};
function editChapterGroup(material,groupId,onChanged){
 const config=chapterGroupDialog({state,material,groupId});
 if(!config)return;
 return showDialog({title:config.title,body:config.body,confirm:'保存分组',onConfirm:async layer=>{
  const result=await rpc('chapter.groups.save',{materialId:material.id,groupId:groupId||undefined,expectedVersion:config.expectedVersion,
   expectedGroupVersion:config.expectedGroupVersion,...readChapterGroupDialog(layer)});
  await onChanged(result);
  toast('分组已保存。');return true;
 }});
}
handlers['chapter.groups.edit']=groupId=>{
 const material=organizingMaterial();
 if(material)return editChapterGroup(material,groupId,showChapterGroups);
};
handlers['chapter.groups.move']=async({groupId,direction})=>{
 const material=organizingMaterial(),group=state.system.chapterGroups?.find(item=>item.id===groupId&&item.materialId===material?.id);
 if(!group)return;
 await rpc('chapter.groups.move',{materialId:material.id,groupId,direction,expectedGroupVersion:group.version});
 if(route.name==='material'&&route.id===material.id)showChapterGroups();
};
handlers['chapter.groups.remove']=groupId=>{
 const material=organizingMaterial(),group=state.system.chapterGroups?.find(item=>item.id===groupId&&item.materialId===material?.id);
 if(group)return removeChapterGroup(material,group,showChapterGroups);
};
function removeChapterGroup(material,group,onChanged){
 return showDialog({title:'删除这个知识分组？',body:'<p>该组章节会回到未分组目录，组内知识点会保留在主题下。</p>',confirm:'删除分组',onConfirm:async()=>{
  const result=await rpc('chapter.groups.remove',{materialId:material.id,groupId:group.id,expectedGroupVersion:group.version});
  await onChanged(result);return true;
 }});
}
main.addEventListener('toggle',event=>{
 const group=event.target.dataset?.chapterGroup;
 if(!group||route.name!=='material'||route.chapterQuery||!event.target.isConnected)return;
 const collapsed=new Set(route.collapsedChapterGroups||[]);
 if(event.target.open)collapsed.delete(group);else collapsed.add(group);
 route.collapsedChapterGroups=[...collapsed];
},true);

handlers['terms.manual.edit']=({term,source,topic}={})=>{
 const origin=clone(route);
 return openManualTermEditor({showDialog,rpc,term,source,topic,topics:state.knowledge,
  onSaved:({id})=>navigate({name:'terms',termId:id,termView:'list',returnLocation:origin.name==='terms'?origin.returnLocation:origin})});
};
for(const [action,open] of [['new',openManualPoint],['group',openManualGroup],['topic',openManualTopic]]){
 handlers['manual.knowledge.'+action]=input=>open({state,route,rpc,navigate,showDialog,toast,onSaved:()=>render()},input||{});
}
handlers['knowledge.directory.add']=({route:origin,scope,questionBank},trigger)=>{
 if(!trigger?.isConnected)return;
 const focused=!questionBank&&trigger.closest('.galaxy-tree')?.querySelector('[data-tree-location][aria-pressed="true"]');
 if(focused){
  const selected=JSON.parse(focused.dataset.value);
  scope={...selected,kind:directoryScopeKind(selected)};
 }
 const {node,topic,group,title}=resolveDirectoryEntry(scope);
 const kind=scope.kind||directoryScopeKind(scope);
 const label=kind==='root'?'全部知识':node?.title||group?.title||title||state.knowledge[topic]||scope.label||scope.domain||
  (['unknown','unclassified'].includes(scope.fieldId)?'归属待确认':state.galaxy?.fields?.find(field=>field.id===scope.fieldId)?.name)||'全部知识';
 U.openActionMenu(trigger,directoryCreateActions(kind,questionBank),{
  label:'新增操作',contextLabel:label,onSelect:({id})=>createDirectoryEntry(id,origin,scope)
 });
};
handlers['material.organize.paragraph']=(paragraphIndex,button)=>{
 const material=organizingMaterial(),section=aux.reader?.section;
 const paragraph=section?.paragraphs?.find(item=>item.index===paragraphIndex&&item.role!=='document-instruction');
 if(!material||!paragraph||!button?.isConnected)return;
 const anchor={materialId:material.id,chapterId:section.id,paragraphIndex,topic:material.topic};
 const home={...route,...materialDetailPosition()};
 route=home;
 U.openActionMenu(button,[{label:'新建知识点',icon:'Network',action:'manual.knowledge.new',value:anchor},
  {label:'制作词条',icon:'BookOpen',action:'terms.manual.edit',value:{topic:material.topic,source:{...anchor,version:material.version,hash:material.hash,
   label:section.title+' · 第 '+(paragraphIndex+1)+' 段',quote:(paragraph.displayText||paragraph.text||'').slice(0,240),
   suggestedTerm:(paragraph.text||'').match(/^[A-Z][A-Z0-9-]{1,11}(?=\b|[（(])/u)?.[0]}}}],
  {label:'使用此段原文',preferredWidth:174,onSelect:item=>dispatch(item.action,item.value)});
};
handlers['knowledge.adopt']=value=>showDialog({title:'核对并采用知识词条？',body:'<p>请确认核心结论、理解要点和全部来源已核对。只有完整分析的资料可以采用。</p>',confirm:'已核对，采用',onConfirm:async()=>{await rpc('knowledge.adopt',value);return true;},onClose:()=>render()});
handlers['knowledge.questions']=value=>showTextRequestDialog('questions',{
 title:'生成待审核题目',body:note('发送本次分析对应的正文分块。已有相同来源和配置的出题任务会复用，题目审核通过后可用于复习。'),confirm:'确认并发起',
 onConfirm:async(_layer,requestOptions)=>{
  await rpc('knowledge.questions',{...value,requestOptions});
  await navigate({name:'task',id:'questions',tab:'records',materialId:value.materialId,returnLocation:clone(route)});
  return true;
 },onClose:()=>render()
});
handlers['knowledge.edit']=async({nodeId})=>{
 const origin=route;
 const point=await rpc('knowledge.editor.get',{nodeId},{reuseState:true});
 if(route!==origin||U.dialogOpen())return;
 return openGeneratedPoint({state,rpc,showDialog,toast,onSaved:()=>{
  if(route!==origin)return;
  render();
  void loadContext();
 }},point);
};
function showTextRequestDialog(taskId,{body='',onConfirm,...dialog}){
 const currentState=()=>({...state,assistantModel:{...state.assistantModel,activeModelKey:getTextModelKey()}});
 const layer=showDialog({...dialog,body:body+textRequestControl(currentState(),taskId,null,{readPreferences:key=>assistant.requestPreferences(key)}),onConfirm:layer=>onConfirm(layer,textRequestOptions(currentState(),taskId,textRequestSelection(layer)))});
 return layer;
}
handlers['task.start']=value=>{
 const taskId=value.taskId,source=aux.taskSource||{},material=mById(source.materialId||value.materialId),returnLocation={...route,tab:'records'};
 if(dirty)throw Error('请先保存任务规则');
 if(taskId==='summary')return showTextRequestDialog(taskId,{title:'提取知识要点',body:material?`<p>${h(material.name)}</p>`:'',confirm:'开始分析',onConfirm:async(_layer,requestOptions)=>{
  const result=await rpc('knowledge.analyze',{materialId:material?.id,questions:source.questions!==false,requestOptions});
  await navigate({...returnLocation,materialId:result.materialId});return true;
 }});
 if(taskId==='questions')return showTextRequestDialog(taskId,{title:'生成待审核题目',body:material?`<p>${h(material.name)}</p>`:'',confirm:'开始出题',onConfirm:async(_layer,requestOptions)=>{
  const result=await rpc('job.generate',{taskId,materialId:material?.id,chapterId:source.chapterId||material?.chapters[0]?.id,count:6,types:TYPES,requestOptions});
  await navigate({name:'job',id:result.id,returnLocation});return true;
 }});
 if(taskId==='round')return startRoundReview(source.sessionId||state.sessions.filter(x=>x.status==='submitted').at(-1)?.id,returnLocation);
};

handlers['custom.addFiles']=async()=>{
 const topic=route.topic,token=navigation;await flushCustom();if(!isIconContext(topic,token))return;const result=await rpc('assistant.attachments.pick',{kind:'files'});if(result.cancelled||!isIconContext(topic,token))return;
 const ids=[...new Set([...(aux.customSources.attachmentIds||[]),...(result.attachments||[]).map(a=>a.id)])];if(ids.length>24){toast('每次最多24个参考附件；本次未加入，请先移除部分附件。',true);return;}
 aux.customSources.attachmentIds=ids;scheduleCustom();await flushCustom();if(!isIconContext(topic,token))return;await hydrateIconReferencePreviews(token);if(!isIconContext(topic,token))return;render();
 if(result.skipped?.length||result.truncated)showDialog({title:'附件添加结果',body:'<p>已附上'+(result.attachments?.length||0)+'个文件，仍停留在图标定制页。</p>'+(result.skipped||[]).map(x=>'<p>'+h(x.name)+'：'+h(x.reason)+'</p>').join('')+(result.truncated?'<p>本批读取达到限制，请分批添加。</p>':''),confirm:'知道了',cancel:''});else if(result.attachments?.length)toast('参考附件已添加。');
};
handlers['custom.removeAttachment']=async id=>{const topic=route.topic,token=navigation;aux.customSources.attachmentIds=(aux.customSources.attachmentIds||[]).filter(x=>x!==id);if(aux.iconAttachmentPreviews)delete aux.iconAttachmentPreviews[id];scheduleCustom();await flushCustom();if(isIconContext(topic,token))render();};
handlers['custom.previewAttachment']=async id=>{const topic=route.topic,token=navigation,item=state.assistantAttachments?.find(a=>a.id===id);if(!item||item.status!=='ready'||!aux.customSources?.attachmentIds?.includes(id))throw Error('附件不可用，请重新添加');const preview=aux.iconAttachmentPreviews?.[id];if(item.kind==='image'&&safeThumbnail(preview)){showDialog({title:item.name,body:'<img class="icon-reference-large" src="'+h(preview.dataUrl)+'" alt="'+h(item.name)+'">',confirm:'关闭',cancel:''});return;}const result=await rpc('assistant.attachments.read',{id});if(!isIconContext(topic,token)||!aux.customSources?.attachmentIds?.includes(id)||state.assistantAttachments?.find(a=>a.id===id)?.status!=='ready')return;showDialog({title:item.name,body:result.preview.map(p=>'<p><strong>'+h(p.unit||'附件摘录')+'</strong></p><p>'+h(p.text)+'</p>').join('')+(result.truncated?'<p class="muted">仅预览部分摘录。</p>':''),confirm:'关闭',cancel:''});};
handlers['studio.review']=()=>saveForm();
handlers['studio.adopt']=value=>{const a=state.iconAnalyses.find(a=>a.id===value.id);showDialog({title:'采用此主题图标？',body:'<p>该主题的知识地图与复习入口会使用所选图标，当前图标保留为上一版，可随时撤回。</p>',confirm:'采用图标',onConfirm:async()=>{await rpc('icon.adopt',{...value,expectedVersion:state.topicIcons[a.topic]?.version||0});toast('主题图标已采用。');return true;},onClose:()=>render()});};
handlers['studio.revert']=async topic=>{await rpc('icon.revert',{topic,expectedVersion:state.topicIcons[topic].version});render();toast('已恢复上一版主题图标。');};

handlers['form.save']=()=>saveForm();
handlers.discard=target=>{dirty=false;form=null;updateDirty();return navigate(target,{discard:true});};
handlers.window=action=>api.window(action);
handlers['app.exitDemo']=()=>{showDialog({title:'返回正式数据',body:'<p>重新启动后打开正式数据目录，示例数据单独保留。</p>',confirm:'返回正式数据',onConfirm:async()=>{await assistant.flush();await flushCustom();await flushAnswers();if(dirty&&!await saveForm())return false;return api.window('exit-demo');}});};
handlers['question.approve']=id=>{const q=qById(id);showDialog({title:'审核通过 · '+U.questionCode(q),body:'<p>请确认题干、正确答案、评分点和来源均已核对。通过后本版本可参与正式复习。</p>',confirm:'确认通过',onConfirm:async()=>{await rpc('question.approve',{id,expectedVersion:q.version});toast('本版本已审核通过。');return true;},onClose:()=>render()});};
handlers['question.return']=id=>{const q=qById(id);showDialog({title:'退回修改',body:field('修改意见','reason','',{area:true}),confirm:'退回',onConfirm:async layer=>{await rpc('question.return',{id,expectedVersion:q.version,reason:dialogValue(layer,'reason')});return true;},onClose:()=>render()});};
handlers['question.archive']=id=>{const q=qById(id),back=route.name==='questions'?clone(route):route.returnLocation?.name==='questions'?clone(route.returnLocation):{name:'questions'};showDialog({title:'归档此题目？',body:'<p>归档后不再抽入新练习，历史作答与题目版本保留。</p>',confirm:'确认归档',onConfirm:async()=>{await rpc('question.archive',{id,expectedVersion:q.version});await navigate(back,{discard:true});return true;},onClose:()=>render()});};
handlers['question.versions']=id=>{const q=qById(id),versions=state.questionVersions.filter(v=>v.questionId===id);showDialog({title:'版本差异 · '+U.questionCode(q),body:`<h3>当前版本 ${q.version}</h3><p>${h(q.title)}</p>${versions.map(v=>`<div class="line"></div><h3>版本 ${v.snapshot.version}</h3><p>${h(v.snapshot.title)}</p><p class="muted">题型：${h(v.snapshot.type)}；修改原因：${h(v.snapshot.reason||'未填写')}</p><div class="read-only">${h(JSON.stringify({options:v.snapshot.options,correctIds:v.snapshot.correctIds,correctOrder:v.snapshot.correctOrder,correctNumber:v.snapshot.correctNumber,unit:v.snapshot.unit,tolerance:v.snapshot.tolerance,fullName:v.snapshot.fullName,rubric:v.snapshot.rubric},null,2))}</div>`).join('')||empty('尚无历史修订。')}`,confirm:'关闭',onConfirm:()=>true,wide:true});};
handlers['question.detail.menu']=(id,trigger)=>{
 const q=qById(id);
 if(route.name!=='question'||route.id!==id||!q||!trigger?.isConnected)return;
 const actions=[
  {label:'版本差异',icon:'CopyCheck',action:'question.versions'},
  ...(q.status==='archived'?[]:[
   {label:'退回修改',icon:'CircleAlert',action:'question.return'},
   {label:'归档题目',icon:'ArchiveBox',action:'question.archive'}
  ])
 ];
 U.openActionMenu(trigger,actions,{label:'题目操作',contextLabel:'题目操作',preferredWidth:166,onSelect:({action})=>dispatch(action,id)});
};
handlers['question.detail.tab']=tab=>{
 if(route.name!=='question'||!['origin','term'].includes(tab))return;
 route={...route,questionDetailTab:tab};
 render();
 main.querySelector('[data-question-detail-tab][aria-selected="true"]')?.focus({preventScroll:true});
};
handlers['question.detail.edit.close']=()=>isQuestionEditModal()?navigate(route.returnLocation):undefined;
handlers['option.add']=()=>{if(!form?.options)return;form.options.push({id:uid(),text:''});dirty=true;render();};
handlers['option.delete']=id=>{if(form.options.length<=2){toast('至少保留两个选项。',true);return;}form.options=form.options.filter(o=>o.id!==id);form.correctIds=form.correctIds.filter(x=>x!==id);form.correctOrder=form.correctOrder?.filter(x=>x!==id);dirty=true;render();};
handlers['correct.setOrder']=()=>{form.correctOrder=form.options.map(o=>o.id);dirty=true;render();};
handlers['correct.move']=({index,delta})=>{const j=index+delta;if(j<0||j>=form.correctOrder.length)return;[form.correctOrder[index],form.correctOrder[j]]=[form.correctOrder[j],form.correctOrder[index]];dirty=true;render();};
handlers['symbol.open']=()=>{
 if(!editor||editor.draftId!==form?.id){toast('请先在题干、选项或解析中放置光标。',true);return;}
 const target=clone(editor),symbols='α β γ δ ε ζ η θ κ λ μ ν ξ π ρ σ τ φ χ ψ ω Γ Δ Θ Λ Π Σ Φ Ψ Ω ± ∓ × ÷ · √ ∛ ∑ ∏ ∫ ∂ ∇ ∞ ≠ ≈ ≡ ≤ ≥ ∝ ∈ ∉ ⊂ ⊆ ∪ ∩ → ← ↑ ↓ ↔ ⇒ ⇔ Å ° ℃ ℏ ε₀ μ₀ ₀ ₁ ₂ ₃ ₄ ₅ ₆ ₇ ₈ ₉ ⁰ ¹ ² ³ ⁴ ⁵ ⁺ ⁻'.split(' ');
 showDialog({title:'插入符号',body:`<p class="muted">插入到原编辑字段与光标位置，取消不改正文。</p><div class="symbol-grid">${symbols.map(s=>b(h(s),'symbol.add',s)).join('')}</div>${field('待插入内容','symbol-buffer','')}`,confirm:'插入',onConfirm:layer=>{const text=dialogValue(layer,'symbol-buffer');if(!text){toast('请选择或输入符号。',true);return false;}const option=target.key.startsWith('option.')?form.options.find(o=>o.id===target.key.slice(7)):null,before=option?option.text:form[target.key]||'';undoEdit={key:target.key,before};const value=before.slice(0,target.start)+text+before.slice(target.end);if(option)option.text=value;else form[target.key]=value;dirty=true;return true;},onClose:()=>render()});
};
handlers['symbol.add']=text=>{const input=document.querySelector('[data-field="symbol-buffer"]');if(input){input.value+=text;input.focus();}};
handlers['symbol.undo']=()=>{if(!undoEdit)return;if(undoEdit.key.startsWith('option.')){const o=form.options.find(o=>o.id===undoEdit.key.slice(7));if(o)o.text=undoEdit.before;}else form[undoEdit.key]=undoEdit.before;undoEdit=null;dirty=true;render();};
handlers['questions.filter']=()=>{
 const exactTerm=route.termScope&&route.termScope!=='all'?route.termScope:'';
 menuValues={topic:route.topic||'',types:clone(route.filters?.types||[]),status:route.filters?.status||'',
  termScope:route.termScope||'',questionBucket:route.questionBucket||''};
 showDialog({title:'筛选题目',body:combo('题型（可多选）','dialog.types',menuValues.types,TYPES,{multiple:true})+
  combo('知识主题','dialog.topic',menuValues.topic,[{value:'',label:'全部主题'},...topicOptions(state.knowledge)])+
  combo('审核状态','dialog.status',menuValues.status,[
   {value:'',label:'全部状态'},{value:'unreviewed',label:'所有未通过审核内容'},{value:'approved',label:'已审核'},
   {value:'draft',label:'草稿'},{value:'pendingReview',label:'待审核'},{value:'returned',label:'退回修改'},
   {value:'needsVerification',label:'来源待核实'}
  ])+
  combo('题目内容','dialog.termScope',menuValues.termScope,[
   {value:'',label:'所有题目'},{value:'all',label:'仅词条题'},...(exactTerm?[{value:exactTerm,label:'当前词条的题目'}]:[])
  ])+
  combo('关联状态','dialog.questionBucket',menuValues.questionBucket,[
   {value:'',label:'全部关联状态'},{value:'unlinked',label:'未关联 / 旧来源'}
  ]),confirm:'应用筛选',onConfirm:async()=>{
   const next={...route,name:'questions',topic:menuValues.topic,page:1,filters:{types:menuValues.types,status:menuValues.status}};
   if((route.topic||'')!==menuValues.topic){
    for(const key of ['fieldId','domain','group','groupId','groupKind','nodeId','sourceId','materialId'])delete next[key];
   }
   if(menuValues.termScope!==route.termScope)delete next.termSenseId;
   next.termScope=menuValues.termScope;
   next.questionBucket=menuValues.questionBucket;
   await navigate(next,{discard:true});return true;
  },onClose:()=>render()});
};
handlers['session.start']=async()=>{const origin=clone(route.returnLocation||{name:'home'});await assistant.flush();const result=await rpc('session.start',{types:form.types,topic:form.topic,count:Number(form.count),mode:form.mode});dirty=false;await navigate({name:'answer',sessionId:result.id,returnLocation:origin},{discard:true});};
handlers['home.plan.move']=delta=>homeCarousel?.move(delta);
handlers['session.repeat']=async id=>{await assistant.flush();const session=sessionById(id),result=await rpc('session.start',{types:[...new Set(session.questions.map(q=>q.type))],questionIds:session.questions.map(q=>q.id),count:session.questions.length,mode:'practice'});await navigate({name:'answer',sessionId:result.id,returnLocation:clone(route.returnLocation||{name:'home'})});};
handlers['answer.choose']=async id=>{if(isReadOnly())return;const {question}=context(),a=localAnswer();a.selected=question.type==='多选'?(a.selected.includes(id)?a.selected.filter(x=>x!==id):[...a.selected,id]):[id];queueAnswerSave();render();await flushAnswers();};
handlers['answer.move']=async({index,delta})=>{if(isReadOnly())return;const a=localAnswer(),j=index+delta;if(j<0||j>=a.order.length)return;[a.order[index],a.order[j]]=[a.order[j],a.order[index]];queueAnswerSave();render();await flushAnswers();};
handlers['answer.mark']=async id=>{await rpc('mark.toggle',{questionId:id});render();};
async function showQuestionStart(){navigation++;aux.questionMaterial=null;aux.questionMaterialError=null;render();main.scrollTo({top:0,behavior:'instant'});main.focus({preventScroll:true});await loadContext();}
handlers['answer.step']=async delta=>{const {session,question}=context(),index=session.questions.findIndex(q=>q.id===question.id),position=Math.max(0,Math.min(session.questions.length-1,index+Number(delta)));if(isReadOnly()){route={...route,questionId:session.questions[position].id,answerRevision:undefined};await showQuestionStart();return;}await flushAnswers();await rpc('session.position',{sessionId:session.id,position});route.questionId=undefined;await showQuestionStart();};
handlers['answer.jump']=async()=>{await flushAnswers();const {session,question}=context();showDialog({title:'答题卡',body:'<p class="muted">已答、未答与标记仅表示作答进度，不代表对错。</p><div class="round-answer-grid">'+session.questions.map((q,i)=>{const a=state.attempts.find(a=>a.id===session.attemptIds[q.id])?.draft,done=q.type==='排序'?!!a?.order?.length:['单选','多选','判断'].includes(q.type)?!!a?.selected?.length:q.type==='名词解释'?!!a?.fullName?.trim()&&!!a?.explanation?.trim():!!String(a?.text??'').trim(),marked=state.marks.includes(q.id),current=q.id===question.id;return b('<span>'+String(i+1)+'</span>'+(marked?icon('Flag'):''),'answer.position',i,{cls:'round-answer-cell'+(done?' is-answered':'')+(current?' is-current':''),aria:'第'+(i+1)+'题，'+(done?'已答':'未答')+(marked?'，已标记':'')});}).join('')+'</div>',confirm:'',cancel:'返回作答'});};
handlers['answer.position']=async position=>{const {session}=context();if(isReadOnly()){route={...route,questionId:session.questions[position].id,answerRevision:undefined};closeDialog();await showQuestionStart();return;}await flushAnswers();await rpc('session.position',{sessionId:session.id,position});closeDialog();await showQuestionStart();};
handlers['answer.abandon']=id=>{const session=sessionById(id||route.sessionId||state.closedRound?.id);if(!session)throw Error('本轮不存在');showDialog({title:'放弃本轮作答？',body:'<p>本轮将结束，不批阅，也不计入学习报告。</p><p class="muted">之前已完成的学习记录不受影响。</p>',confirm:'放弃并退出',cancel:'继续作答',onConfirm:async()=>{await flushAnswers();await rpc('session.abandon',{sessionId:session.id});for(const attemptId of Object.values(session.attemptIds)){answerCache.delete(attemptId);pendingAnswers.delete(attemptId);}await navigate({name:'home'});toast('本轮已放弃，可继续学习。');return true;}});};
handlers['answer.pause']=()=>{const {session}=context();showDialog({title:'退出作答',body:'<p>暂存可稍后继续；放弃将结束本轮，不批阅、不计入报告。</p>',confirm:'保存并退出',cancel:'继续作答',secondary:{label:'放弃本轮',danger:true,onClick:()=>{handlers['answer.abandon'](session.id);return false;}},onConfirm:async()=>{await flushAnswers();await rpc('session.pause',{sessionId:session.id});await navigate({name:'home'});return true;}});};
handlers['answer.submit']=async()=>{if(isReadOnly())throw Error('历史回答不可修改');await flushAnswers();toast('回答已自动保存，交卷后统一批阅。');render();};
handlers['answer.finish']=async()=>{
 await flushAnswers();
 const {session}=context();
 const unanswered=session.questions.filter(q=>{
  const a=state.attempts.find(a=>a.id===session.attemptIds[q.id])?.draft;
  return q.type==='排序'?!a?.order?.length:['单选','多选','判断'].includes(q.type)?!a?.selected?.length:q.type==='名词解释'?!a?.fullName?.trim()||!a?.explanation?.trim():!String(a?.text??'').trim();
 });
 const gradeNow=aiTaskEnabled(state,'grading')&&(session.gradingMode||state.tasks.find(t=>t.id==='grading')?.runMode)!=='manual'&&
  session.questions.some(q=>['简答','名词解释'].includes(q.type)&&!unanswered.includes(q));
 const dialog={
  title:'确认交卷',
  body:`<p>${unanswered.length?'还有'+unanswered.length+'题未完整作答，将单独记录为未作答。':'本轮回答已齐全。'}</p><p>交卷后只读回看，待批阅的主观题单独记录。</p>`,
  confirm:'确认交卷',
  onConfirm:async(_layer,requestOptions)=>{
   await flushAnswers();
   await rpc('session.finish',{sessionId:session.id,requestAI:gradeNow,requestOptions});
   answerCache.clear();
   await navigate({name:'result',id:session.id,returnLocation:clone(route.returnLocation||{name:'home'})});
   return true;
  }
 };
 return gradeNow?showTextRequestDialog('grading',dialog):showDialog(dialog);
};
handlers['questions.search']=()=>navigate({...route,query:document.getElementById('question-library-query')?.value.trim()||'',page:1});
handlers['questions.clear']=()=>navigate({...route,query:'',page:1});
handlers['questions.termPractice']=async()=>{
 const questionIds=questionLibraryData(state,route).filtered.filter(q=>q.status==='approved'&&q.termStudyId).map(q=>q.id);
 if(!questionIds.length)throw Error('当前范围暂无已审核词条题');
 const returnLocation=clone(route);
 const result=await rpc('session.start',{questionIds,types:TYPES,count:Math.min(questionIds.length,state.settings.maxQuestions),mode:'practice',gradingMode:'manual'});
 return navigate({name:'answer',sessionId:result.id,returnLocation});
};
handlers['library.search']=()=>navigate({...route,query:document.getElementById('library-query').value.trim()});
handlers['library.clear']=()=>navigate({...route,query:''});
handlers['library.sort']=key=>navigate({...route,sort:key,direction:route.sort===key?-(route.direction||1):1});
function withKnowledgeTopic(action){const topic=Object.hasOwn(state.knowledge,route.topic)?route.topic:Object.keys(state.knowledge)[0];return topic?action(topic):handlers['topic.new']('',action);}
handlers['material.pick']=()=>handlers['galaxy.import']();
handlers['onboarding.import']=()=>{
 const topics=Object.entries(state.knowledge);
 let topic=topics[0]?.[0]||'';
 const options=[...topics.map(([value,label])=>({value,label})),{value:'',label:'新建主题'}];
 const dialog=showDialog({
  title:'导入第一份资料',
  body:'<p class="muted">'+(topics.length?'选一个主题，再选择要导入的文件。':'给第一份资料的主题起个名字，再选择文件。')+'</p>'+
   (topics.length?combo('所属主题','onboarding-topic',topic,options,{onChange:(_key,value)=>{
    topic=value;
    const newTopic=dialog.querySelector('[data-onboarding-new-topic]');
    const name=newTopic.querySelector('input');
    newTopic.hidden=Boolean(topic);
    name.disabled=newTopic.hidden;
    if(!newTopic.hidden)name.focus();
   }}):'')+
   '<div data-onboarding-new-topic'+(topic?' hidden':'')+'>'+
   field('主题名称','onboarding-topic-name','',{disabled:Boolean(topic),attrs:'placeholder="例如：计算机入门" maxlength="60"',
    hint:'选择文件后，主题会显示在知识地图。'})+'</div>',
  confirm:'选择文件',
  onConfirm:async layer=>{
   if(topic){
    if(!Object.hasOwn(state.knowledge,topic))throw Error('所选主题已不存在，请重新选择。');
    return openMaterialImport({topic,firstImport:true});
   }
   const newTopicName=dialogValue(layer,'onboarding-topic-name').trim();
   if(!newTopicName)throw Error('请填写主题名称。');
   return openMaterialImport({topic:'',newTopicName,firstImport:true});
  }
 });
 // The fixed topic menu uses viewport coordinates while this dialog opens.
 dialog.querySelector('.dialog').style.animationName='overlay-in';
 dialog.addEventListener('keydown',event=>{
  if(event.isComposing||event.key!=='Enter'||event.target.dataset.field!=='onboarding-topic-name')return;
  event.preventDefault();
  dialog.querySelector('[data-dialog="confirm"]').click();
 });
};
handlers['onboarding.example.choose']=raw=>{
 const value=String(raw);
 if(route.name!=='onboardingExample'||route.exampleSubmitted||!isExampleChoice(value))return;
 route.exampleChoice=value;
 for(const button of main.querySelectorAll('[data-action="onboarding.example.choose"]')){
  const selected=button.dataset.value===value;
  button.classList.toggle('primary',selected);
  button.setAttribute('aria-pressed',String(selected));
 }
 main.querySelector('[data-action="onboarding.example.check"]').disabled=false;
};
handlers['onboarding.example.check']=()=>{
 if(route.name!=='onboardingExample'||!isExampleChoice(route.exampleChoice))return;
 route.exampleSubmitted=true;
 render();
 main.querySelector('[data-example-feedback]')?.focus();
};
handlers['root.pick']=rootId=>chooseMaterialUpdateRoot(rootId,true);
handlers['root.scan']=rootId=>chooseMaterialUpdateRoot(rootId);
function chooseMaterialUpdateRoot(rootId,changeRoot=false){
 const root=state.roots.find(root=>root.id===rootId)||materialRoot(state),bound=root&&!root.needsRebind&&root.displayPath;
 if(bound&&!changeRoot)return materialUpdateController.scan(root.id);
 const suggestion=root?.displayPath||'';
 const knownRoots=state.roots.filter(item=>item.displayPath);
 const options=knownRoots.length>1?`<fieldset class="kw-root-choices"><legend>已有目录</legend>${knownRoots.map(item=>`<label><input type="radio" name="kw-existing-root" value="${h(item.id)}" ${item.id===root?.id?'checked':''}>${h(item.displayPath)}</label>`).join('')}</fieldset>`:'';
 const dialog=showDialog({title:'选择资料根目录',body:options+field('根目录路径','material-update-root-path',suggestion,{attrs:'placeholder="粘贴资料根目录的绝对路径"',hint:'整理入库与资料库共用此目录。需要检查资料变化时，可在资料库点击「更新索引」。'}),confirm:'保存',onClose:()=>render(),onConfirm:async layer=>{
  const directoryPath=dialogValue(layer,'material-update-root-path').trim();if(!directoryPath)throw Error('请填写资料根目录的绝对路径。');
  const selected=knownRoots.find(item=>item.id===layer.querySelector('input[name="kw-existing-root"]:checked')?.value);
  const matched=knownRoots.find(item=>item.displayPath.toLowerCase()===directoryPath.toLowerCase());
  const target=matched||selected||root;
  const saved=await rpc('root.save',{rootId:target?.id,directoryPath,expectedPath:target?.displayPath||null,activate:true});
  if(route.name==='knowledgeWorkflow'&&saved.rootId!==root?.id&&(route.rootId||route.materialId||route.threadId||route.messageId))await navigate({name:'knowledgeWorkflow',step:'setup',returnLocation:route.returnLocation});
  else{render();toast('根目录已保存。点击“更新索引”检查资料变化。');}
  return true;
 },secondary:{label:'浏览文件夹',onClick:async layer=>{
  const result=await rpc('root.directory.pick');if(!result.cancelled&&layer.isConnected){const input=layer.querySelector('[data-field="material-update-root-path"]');if(input){input.value=result.directoryPath;input.focus();}}return false;
 }}});
 dialog.querySelector('.kw-root-choices')?.addEventListener('change',event=>{
  const selected=knownRoots.find(item=>item.id===event.target.value);
  if(selected)dialog.querySelector('[data-field="material-update-root-path"]').value=selected.displayPath;
 });
 return dialog;
}
handlers['material.update.scan']=rootId=>chooseMaterialUpdateRoot(rootId);
handlers['material.update.select']=id=>materialUpdateController.select(id);
handlers['material.update.filter']=filter=>materialUpdateController.filter(filter);
handlers['material.update.group']=key=>materialUpdateController.toggleGroup(key);
handlers['material.update.tab']=tab=>materialUpdateController.tab(tab);
handlers['material.update.step']=step=>materialUpdateController.step(step);
handlers['material.update.resolve']=value=>materialUpdateController.resolve(value);
handlers['material.update.apply']=()=>materialUpdateController.apply();
handlers['material.update.resume']=()=>materialUpdateController.resume();
handlers['material.update.analysis']=()=>materialUpdateController.analyze();
handlers['material.update.cancel']=()=>materialUpdateController.cancel();
handlers['material.update.refresh']=()=>materialUpdateController.load(true);
handlers['sync.review.refresh']=()=>loadContext();
handlers['material.chapter']=async chapterId=>{
 if(route.name!=='material'||!mById(route.id)?.chapters.some(chapter=>chapter.id===chapterId))return;
 const materialId=route.id;
 await navigate({...route,...materialDetailPosition(),chapterId,materialScrollTop:0,materialOutlineOpen:false});
 if(route.name==='material'&&route.id===materialId&&route.chapterId===chapterId){
  main.querySelector('#material-detail-chapter-title')?.focus({preventScroll:true});
 }
};
handlers['material.questions']=id=>{
 if(route.name!=='material'||route.id!==id)return;
 return navigate({name:'questions',sourceId:id,returnLocation:clone(route)});
};
handlers['material.detail.outline']=()=>{
 if(route.name!=='material')return;
 const root=main.querySelector('.material-detail');
 const toggle=main.querySelector('#material-detail-outline-toggle');
 if(!root||!toggle)return;
 const open=route.materialOutlineOpen=!route.materialOutlineOpen;
 root.dataset.outlineOpen=String(open);
 toggle.setAttribute('aria-expanded',String(open));
 const label=open?'收起章节目录':'展开章节目录';
 toggle.setAttribute('aria-label',label);
 toggle.title=label;
 if(open)main.querySelector('#material-detail-search')?.focus({preventScroll:true});
};
handlers['material.detail.clear']=()=>{
 const input=main.querySelector('#material-detail-search');
 if(route.name!=='material'||!input)return;
 input.value=route.chapterQuery='';
 filterMaterialChapters();
 input.focus({preventScroll:true});
};
main.addEventListener('keydown',event=>{
 const materialActions=event.target.closest('[data-action="material.menu"]');
 if(event.key==='ArrowDown'&&materialActions&&!materialActions.disabled){
  event.preventDefault();dispatch('material.menu',materialActions.dataset.value,materialActions);return;
 }
 if(route.name!=='material')return;
 const menu=main.querySelector('.material-detail-menu[open]');
 if(event.key==='Escape'&&menu){
  event.preventDefault();menu.open=false;menu.querySelector('summary')?.focus();
  return;
 }
 if(event.target.id!=='material-detail-search'||event.isComposing)return;
 if(event.key==='Enter'){
  event.preventDefault();
  main.querySelector('.material-detail-chapter:not([hidden])')?.click();
 }else if(event.key==='Escape'&&route.chapterQuery){
  event.preventDefault();handlers['material.detail.clear']();
 }
});
document.addEventListener('click',event=>{
 const menu=main.querySelector('.material-detail-menu[open]');
 if(menu&&(!menu.contains(event.target)||event.target.closest('button[data-action]')))menu.open=false;
});
handlers['material.bind']=async id=>{const result=await rpc('material.bind',{id});if(!result.cancelled)await navigate({name:'batch',id:result.batchId});};
handlers['material.open']=async id=>{try{await rpc('material.open',{id});toast('系统已接收原文件打开请求。');}catch(error){if(['REBIND','FILE_MISSING'].includes(error.code)){showDialog({title:'原文件需要重新关联',body:'<p>'+h(error.message)+'</p>',confirm:'重新绑定文件',onConfirm:async()=>{await handlers['material.bind'](id);return true;}});}else throw error;}};
handlers['material.menu']=(id,button)=>{
 const material=mById(id);
 if(!material||!button?.isConnected||U.dialogOpen())return;
 const unavailable=material.needsRebind||material.status==='missing';
 const openHint=unavailable?'请先重新绑定原文件':!capabilities.desktop?'请在桌面应用中打开':'';
 const original=clone(route);
 const actions=[
  {label:'阅读正文',icon:'BookOpen',trailingIcon:'ChevronRight',action:'navigate',value:{name:'reader',id,chapterId:material.chapters[0]?.id,returnLocation:original}},
  {label:'打开原文件',icon:'ExternalLink',disabled:!!openHint,detail:openHint,action:'material.open',value:id},
  {label:'重新绑定',icon:'RefreshCw',disabled:!capabilities.desktop,action:'material.bind',value:id},
  {label:'关联题目',icon:'NotebookPen',action:'navigate',value:{name:'questions',sourceId:id,returnLocation:original}}
 ];
 U.openActionMenu(button,actions,{
  label:'资料操作',preferredWidth:328,
  header:{id:'material-actions-menu',title:material.name,mark:{Word:'W',PPT:'P',Excel:'X',HTML:'H'}[material.type],icon:'FileText',subtitle:unavailable?'原文件待绑定':'原文件已关联'},
  onSelect:item=>dispatch(item.action,item.value)
 });
};
handlers['reader.relocate']=id=>{const material=mById(id);menuValues={chapterId:route.chapterId||material.chapters[0]?.id};showDialog({title:'重新定位章节',body:combo('章节','dialog.chapterId',menuValues.chapterId,material.chapters.map(ch=>({value:ch.id,label:ch.title}))),confirm:'应用位置',onConfirm:async()=>{await navigate({...route,chapterId:menuValues.chapterId});return true;}});};
handlers['map.zoom']=delta=>{route.scale=Math.round(Math.max(.5,Math.min(1.5,(route.scale||1)+Number(delta)))*100)/100;render();};
handlers['map.locate']=()=>document.getElementById('map-node')?.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
handlers['report.view']=view=>{
 if(route.name!=='report'||!['A','B'].includes(view)||route.reportView===view)return;
 lastReportView=view;
 route={...route,reportView:view};
 render();
 main.querySelector(`[data-action="report.view"][data-value="${view}"]`)?.focus({preventScroll:true});
};
handlers['report.days']=value=>{
 const days=Number(value);
 if(route.name!=='report'||![7,30,90].includes(days)||!route.start&&(Number(route.days)||30)===days)return;
 return navigate({...route,days,start:undefined,end:undefined,...reportSelection(),scrollTop:0});
};
function reportSelection(day,category){return {reportDay:day,reportCategory:category,reportRecordLimit:undefined};}
function renderReportSelection(selection,element){
 const scrollTop=main.scrollTop;
 const charts=['.ra-volume-scroll','.ra-group-calendar'].map(selector=>{
  const chart=main.querySelector(selector);
  return [selector,chart?.scrollLeft||0,chart?.scrollTop||0];
 });
 route={...route,...selection};
 render();
 main.scrollTop=scrollTop;
 for(const [selector,left,top] of charts)main.querySelector(selector)?.scrollTo({left,top,behavior:'instant'});
 if(!element)return;
 const {action,value,reportTermSource}=element.dataset;
 const source=reportTermSource==='close'?'legend':reportTermSource;
 const matching=[...main.querySelectorAll(`[data-action="${action}"]`)].find(control=>
  control.dataset.value===value&&(!source||control.dataset.reportTermSource===source));
 (matching||(action==='report.moreTerms'?main.querySelector('.report-term-drilldown'):null))?.focus({preventScroll:true});
}
handlers['report.day']=(day,element)=>{
 if(route.name!=='report'||!aux.report?.dashboard?.days.some(item=>item.date===day))return;
 const clear=route.reportDay===day&&!route.reportCategory;
 renderReportSelection(reportSelection(clear?undefined:day),element);
};
handlers['report.segment']=({kind,date},element)=>{
 if(route.name!=='report'||!Object.hasOwn(reportCategoryNames,kind)||date&&!aux.report?.dashboard?.days.some(item=>item.date===date))return;
 const clear=route.reportDay===date&&route.reportCategory===kind;
 renderReportSelection(clear?reportSelection():reportSelection(date,kind),element);
};
handlers['report.clearDay']=()=>{if(route.name==='report'&&(route.reportDay||route.reportCategory))renderReportSelection(reportSelection());};
handlers['report.moreRecords']=(_value,element)=>{
 if(route.name==='report'&&(route.reportDay||route.reportCategory))renderReportSelection({reportRecordLimit:(route.reportRecordLimit||8)+8},element);
};
handlers['report.termStatus']=(status,element)=>{
 if(route.name!=='report'||route.reportView==='B'||!aux.report?.dashboard||!Object.hasOwn(reportTermStatusNames,status))return;
 const selecting=route.reportTermStatus!==status;
 renderReportSelection({reportTermStatus:selecting?status:undefined,reportTermLimit:undefined},element);
 if(selecting){
  const panel=main.querySelector('.report-term-drilldown');
  const first=panel?.querySelector('.report-term-entry, .rp-empty');
  const viewportBottom=main.getBoundingClientRect().bottom-8;
  const bottom=first?.getBoundingClientRect().bottom;
  if(bottom>viewportBottom)main.scrollTop+=bottom-viewportBottom;
 }
};
handlers['report.moreTerms']=(_value,element)=>{
 if(route.name==='report'&&route.reportView!=='B'&&route.reportTermStatus)
  renderReportSelection({reportTermLimit:(route.reportTermLimit||reportTermPageSize)+reportTermPageSize},element);
};
handlers['report.scope']=()=>{
 const button=main.querySelector('[data-report-scope]');if(!button)return;
 const topics=activeTopicOptions(state),current=clone(route),choices=[{value:'',label:'全部知识点'},...topics.map(({id,name})=>({value:id,label:name}))];
 U.openReportScope(button,choices,topics.some(t=>t.id===route.topic)?route.topic:'',topic=>{
  if(topic&&!activeTopicOptions(state).some(t=>t.id===topic)){toast('主题已变化，请重新选择。',true);render();return;}
  if((topic||undefined)===current.topic)return;
  navigate({...current,topic:topic||undefined,...reportSelection(),scrollTop:0}).then(()=>main.querySelector('[data-report-scope]')?.focus({preventScroll:true})).catch(reportError);
 },{renderIcon:item=>reportScopeIcon(state,item.value)});
};
handlers['report.range']=()=>showReportDateRange({
 days:route.days||30,start:route.start,end:route.end,
 onApply:range=>navigate({...route,...range,...reportSelection(),scrollTop:0}),
 onClose:()=>{
  render();
  main.querySelector('.report-date-control')?.focus({preventScroll:true});
 }
});
handlers['text.connection.open']=({id,add=false,assistant:fromAssistant=false}={})=>{
 const selected=fromAssistant?activeTextConnection(state,getTextModelKey())?.id||state.tasks.find(task=>task.id==='assistant')?.connectionId:id;
 const record=add?null:state.connections.find(connection=>connection.id===selected);
 if(id&&!record&&!add){toast('此连接已不存在。',true);return;}
 openTextConnectionEditor({record,assistant:fromAssistant,getState:()=>state,rpc,capabilities,onClose:()=>render()});
};
handlers['text.connection.test']=async id=>{
 const connection=state.connections.find(item=>item.id===id);
 if(!connection)throw Error('此连接已不存在。');
 try{
  await rpc('connection.test',{id,structured:false,expectedVersion:connection.version});
  toast('连接检测通过。');
 }catch(error){
  await rpc('state.get').catch(()=>{});
  throw error;
 }finally{render();}
};
handlers['questions.import']=async()=>{const result=await rpc('questions.import.pick');if(!result.cancelled)await navigate({name:'batch',id:result.batchId,returnLocation:clone(route)});};
handlers['batch.commit']=id=>{
 const batch=state.batches.find(b=>b.id===id),firstImport=route.firstImport,analyze=!firstImport&&batch.kind!=='questions'&&aux.importAI===true;
 const commit=async(_layer,requestOptions)=>{
  const result=batch.kind==='questions'?await rpc('questions.import.commit',{batchId:id,decisions:aux.decisions}):
   await rpc('material.commit',{batchId:id,selectedIds:aux.selectedIds,topics:aux.materialTopics,analyze,galaxy:true,requestOptions});
  if(batch.kind==='questions')toast('已导入'+result.count+'题，全部需人工审核。');
  else toast('已更新'+result.count+'项索引。'+(result.analysis?.length?' 已建立知识分析任务。':''),{kind:'info'});
  const back=route.returnLocation;
  if(back?.name==='iconstudio'&&back.custom){
   const topic=back.topic,ids=state.materials.filter(m=>m.topic===topic&&m.chapters?.length&&!m.needsRebind).slice(0,20).map(m=>m.id),draft=state.iconDrafts?.[topic]||{description:''};
   await rpc('icon.custom.draft',{topic,description:draft.description,materialIds:ids,attachmentIds:draft.attachmentIds||[]});
  }
  const material=state.materials.find(m=>m.id===result.analysis?.[0]?.materialId)||state.materials.filter(m=>m.topic===batch.topic).at(-1);
  const firstMaterial=firstImport&&state.materials.find(m=>batch.items.some(item=>item.materialId===m.id&&aux.selectedIds?.includes(item.id)));
  const questionLibrary={name:'questions',filters:{status:'unreviewed'}};
  const destination=batch.kind==='questions'?(back?.name==='questions'?{...questionLibrary,page:1,returnLocation:clone(back)}:fromMap(route,questionLibrary)):
   firstMaterial?{name:'material',id:firstMaterial.id,firstImportCompleted:true,returnLocation:{name:'library'}}:
   result.analysis?.length&&material?{name:'map',topic:material.topic,materialId:material.id,view:'tasks',returnLocation:back||{name:'library'}}:back||{name:'library'};
  await navigate(destination);
  return true;
 };
 return analyze?showTextRequestDialog('summary',{title:'导入并分析资料',confirm:'确认导入并分析',onConfirm:commit}):commit();
};
handlers['batch.discard']=id=>{showDialog({title:'取消本批预览？',body:'<p>不会修改正式题库、资料索引或学习记录。</p>',confirm:'取消本批',onClose:()=>render(),onConfirm:async()=>{const batch=state.batches.find(b=>b.id===id);await rpc('batch.discard',{id});await navigate(route.returnLocation||{name:batch.kind==='questions'?'questions':'library'});return true;}});};
handlers['backup.create']=async()=>{const result=await rpc('backup.create');render();if(!result.warning)toast('备份已保存并通过校验。');};
handlers['backup.contents']=scope=>{
 const migration=scope==='package';
 const included='学习数据、已关联的原始资料、已索引的文档插图、首页封面和本地图标。';
 const credentials=migration?'API 密钥随学习包加密，换机导入时用学习包密码解锁。':'API 密钥由本机系统加密。换机请使用「导出学习包」。';
 const extra=migration?'确认恢复前会先保护当前数据。':'有变更时每天最多自动备份一次。按设置保留备份份数，优先保留最近一份可完整恢复的备份。';
 showDialog({title:migration?'学习包包含哪些数据':'本地备份包含哪些数据',
  body:'<p>'+included+'</p><p>'+credentials+'</p><p class="muted">'+extra+'</p>',
  confirm:'关闭',cancel:''});
};
handlers['backup.preview']=async id=>{
 const result=await rpc('backup.preview',{id}),revision=state.revision;
 const scope=result.full?'确认后先备份当前数据，再恢复所列内容。':'确认后先备份当前数据。旧备份恢复后需要重新绑定原文件与凭据。';
 const missing=(result.missingDocumentCount||0)+(result.missingCredentialCount||0)+(result.missingBitmapCount||0);
 showDialog({title:'恢复预览 · '+result.name,body:`<p>${h(backupScopeText(result))}</p>`+note(scope,'warn')+
  (result.changedDocumentCount?note(`${result.changedDocumentCount} 份原件比索引新。恢复后可按需同步。`):'')+
  (missing?note(`有 ${missing} 项资料、图片或凭据不可用，恢复后需补齐。`,'warn'):''),
  confirm:'保护当前数据并恢复',onConfirm:async()=>{
   const restored=await rpc('backup.restore',{id,expectedRevision:revision});
   dirty=false;form=clone(state.settings);answerCache.clear();
   if(!restored.warning)toast(missing?`备份已恢复，还有 ${missing} 项资料、图片或凭据需补齐。`:restored.full?'备份已恢复。':'备份已恢复，请重新绑定原资料与凭据。',missing?{kind:'warn'}:undefined);
   return true;
  },onClose:()=>render()});
};
handlers['package.export']=()=>showDialog({title:'导出加密学习包',
 body:field('学习包密码','package-password','',{type:'password',attrs:'maxlength="256" autocomplete="new-password"'})+
  field('再次输入密码','package-password-confirm','',{type:'password',attrs:'maxlength="256" autocomplete="new-password"'})+
  note('请设置至少 8 个字符的密码，换机导入时需要输入。请妥善保管密码。'),
 confirm:'选择保存位置',onConfirm:async layer=>{
  const password=dialogValue(layer,'package-password');
  if([...password].length<8||!password.trim())throw Error('请设置至少 8 个字符的学习包密码。');
  if(password!==dialogValue(layer,'package-password-confirm'))throw Error('两次输入的学习包密码不一致。');
  const result=await rpc('package.export',{password});
  if(!result.cancelled)toast('学习包已保存为 '+result.name);
  return true;
 }});
handlers['package.import']=async()=>{
 if(dirty&&!await confirmLeave())return;
 const result=await rpc('package.import.pick');
 if(result.cancelled)return;
 if(result.preview)return navigate({name:'batch',id:result.preview.id,migrationPreview:result.preview});
 if(!result.unlockId)return navigate({name:'batch',id:result.batchId});
 let unlocked=false;
 showDialog({title:'解锁学习包',body:field('学习包密码','package-password','',{type:'password',attrs:'maxlength="256" autocomplete="off"'}),
  confirm:'解锁并预览',onConfirm:async layer=>{
   const {preview}=await rpc('package.import.unlock',{unlockId:result.unlockId,password:dialogValue(layer,'package-password')});
   unlocked=true;
   if(!await navigate({name:'batch',id:preview.id,migrationPreview:preview}))await rpc('package.import.cancel',{id:preview.id});
   return true;
  },onClose:()=>{if(!unlocked)rpc('package.import.cancel',{id:result.unlockId}).catch(reportError);}
 });
};
handlers['package.preview.cancel']=async id=>{await rpc('package.import.cancel',{id});return navigate({name:'backup'});};
handlers['usage.history']=patch=>{
 if(route.name!=='usage'||!patch||typeof patch!=='object')return;
 const {usageDays,usageOffset,usageGroup,usageChannel,usagePage}=patch,next={...route};
 if([7,30].includes(usageDays)){next.usageDays=usageDays;next.usagePage=0;}
 if(Number.isSafeInteger(usageOffset)&&usageOffset>=0){next.usageOffset=usageOffset;next.usagePage=0;}
 if(['function','model'].includes(usageGroup))next.usageGroup=usageGroup;
 if(['all','text','image'].includes(usageChannel)){next.usageChannel=usageChannel;next.usagePage=0;}
 if(Number.isSafeInteger(usagePage)&&usagePage>=0)next.usagePage=usagePage;
 const actionValue=document.activeElement?.dataset.value;
 route=next;
 render();
 if(actionValue){
  const controls=[...main.querySelectorAll('[data-action="usage.history"]')];
  (controls.find(control=>!control.disabled&&control.dataset.value===actionValue)||main.querySelector('.usage-period strong'))?.focus({preventScroll:true});
 }
};
handlers['package.commit']=id=>{const revision=route.migrationPreview?.expectedRevision??state.revision;showDialog({title:'替换学习数据？',body:'<p>会先创建当前数据的保护备份，再用学习包替换本机学习数据。</p>',confirm:'确认恢复学习包',onConfirm:async()=>{const result=await rpc('package.import.commit',{batchId:id,expectedRevision:revision});answerCache.clear();dirty=false;await navigate({name:'home'},{discard:true});if(!result.warning)toast('学习包已恢复。');return true;}});};
handlers['budget.open']=()=>{const budget=state.settings.budget||{mode:'tokens',amount:100000};menuValues={mode:budget.mode};showDialog({title:'本月预算',body:combo('预算方式','dialog.mode',budget.mode,[{value:'tokens',label:'Token上限'},{value:'currency',label:'金额上限（CNY）'}])+field('预算额度','amount',budget.amount,{type:'number',attrs:'step="any"'})+note('按北京时间划月。金额上限适用于可核验价格的文本模型，历史待核对费用单独列出。'),confirm:'保存预算',secondary:{label:'关闭预算限制',onClick:async()=>{await rpc('settings.save',{patch:{budget:null},expectedVersion:state.settings.version||1});return true;}},onConfirm:async layer=>{await rpc('settings.save',{patch:{budget:{mode:menuValues.mode,amount:Number(dialogValue(layer,'amount'))}},expectedVersion:state.settings.version||1});toast('预算已保存。');return true;},onClose:()=>render()});};
handlers['reminder.test']=async()=>{await rpc('reminder.test');toast('已触发系统测试通知；请检查Windows通知区域。');};
handlers['job.cancel']=async id=>{await rpc('job.cancel',{id});render();};
handlers['job.retry']=async id=>{const job=state.jobs.find(j=>j.id===id);if(job.status==='uncertain'){showDialog({title:'上次请求结果不确定',body:'<p>请求可能已被服务端处理。请先核对服务账单；再次发送可能重复计费。</p>',confirm:'已核对，重新发送',onClose:()=>render(),onConfirm:async()=>{const result=await rpc('job.retry',{id,confirmUncertain:true});await navigate({name:'job',id:result.id||result.jobId,returnLocation:clone(route.returnLocation||route)});return true;}});return;}const result=await rpc('job.retry',{id});await navigate({name:'job',id:result.id||result.jobId,returnLocation:clone(route.returnLocation||route)});};
handlers['job.dispute']=id=>showDialog({title:'对批阅有异议',body:field('异议依据','reason','',{area:true}),confirm:'标记待复核',onConfirm:async layer=>{await rpc('job.dispute',{id,reason:dialogValue(layer,'reason')});return true;},onClose:()=>render()});
handlers['job.source']=({taskId,materialId})=>{const material=mById(materialId);menuValues={chapterId:material.chapters[0]?.id,types:[...TYPES],count:6};showTextRequestDialog(taskId,{title:taskId==='questions'?'从资料出题':'提取知识摘要',body:combo('发送章节','dialog.chapterId',menuValues.chapterId,material.chapters.map(ch=>({value:ch.id,label:ch.title})))+(taskId==='questions'?combo('题型（可多选）','dialog.types',menuValues.types,TYPES,{multiple:true})+field('建议题量','count',6,{type:'number',attrs:'min="1" max="10"'}):'')+note('仅发送所选章节的提取正文。生成内容需人工核对，不会自动审核通过。'),confirm:'发起AI任务',onConfirm:async(layer,requestOptions)=>{const result=await rpc('job.generate',{taskId,materialId,chapterId:menuValues.chapterId,types:menuValues.types,count:Number(dialogValue(layer,'count')||6),requestOptions});await navigate({name:'job',id:result.id,returnLocation:clone(route)});return true;}});};
handlers['summary.adopt']=id=>showDialog({title:'采用此摘要到知识地图？',body:'<p>请先核对摘要与来源。采用后显示在对应主题中；原文和审核题目不受影响。</p>',confirm:'已核对，采用',onConfirm:async()=>{const result=await rpc('summary.adopt',{id});await navigate({name:'map',topic:result.topic});return true;}});
function startRoundReview(sessionId,returnLocation){
 return showTextRequestDialog('round',{title:'生成本轮讲评',confirm:'开始讲评',onConfirm:async(_layer,requestOptions)=>{
  const result=await rpc('job.generate',{taskId:'round',sessionId,requestOptions});
  await navigate({name:'job',id:result.id,returnLocation});return true;
 }});
}
handlers['job.round']=sessionId=>startRoundReview(sessionId,clone(route));

async function searchAssets(q){
 await navigate({...route,q,scrollTop:main.scrollTop});
 main.querySelector('#asset-library-query')?.focus({preventScroll:true});
}
handlers['assets.search']=()=>searchAssets(main.querySelector('#asset-library-query')?.value.trim()||'');
handlers['assets.clear']=()=>searchAssets('');
handlers['assets.toggleDeleted']=async()=>{
 if(route.name!=='assets')return;
 const {category,deleted}=resolveAssetLibrary(state,route);
 if(category==='model'||category==='app')return;
 const target={...route,deleted:!deleted,assetId:null,q:'',tab:'preview',scrollTop:0,galleryScrollTop:null};
 if(await navigate(target))main.querySelector('[data-action="assets.toggleDeleted"]')?.focus({preventScroll:true});
};
function galleryAsset(id,deleted){
 if(route.name!=='assets')return null;
 const {rawItems}=resolveAssetLibrary(state,route);
 const item=rawItems.find(entry=>entry.id===id&&entry.galleryDeleted===deleted);
 if(!item)return null;
 if(assetDraftIsDirty()){
  toast('请先保存或放弃当前素材修改。',true);
  return null;
 }
 return item;
}
function refreshGalleryAction(id,action){
 if(route.name!=='assets')return;
 const scrollTop=main.scrollTop;
 render();
 main.scrollTop=scrollTop;
 const tile=id?main.querySelector(`[data-asset-id="${CSS.escape(id)}"]`)?.closest('.asset-card-tile'):null;
 const selector=`[data-action="${action}"]`;
 const control=(id?tile?.querySelector(selector):main.querySelector(selector))||
  main.querySelector('.asset-card.is-selected')||main.querySelector('#asset-library-query');
 control?.focus({preventScroll:true});
}
handlers['assets.galleryRename']=id=>{
 const item=galleryAsset(id,false),origin=route;
 if(!item||item.systemReadOnly)return;
 const syncPicker=item.category==='topic'&&id==='topic:'+item.asset&&ICON_LIBRARY.some(icon=>icon.asset===item.asset);
 const pickerCheck=syncPicker?{expectedPickerLabel:state.iconLabels?.[item.asset]||''}:{};
 const limit=syncPicker?30:120;
 const body=field(syncPicker?'图标名称':'图库显示名称','asset-gallery-name',item.name,{
  attrs:'maxlength="'+limit+'"',
  hint:syncPicker?'此名称也会显示在知识地图的「选择图标」列表中。':''
 });
 showDialog({title:syncPicker?'重命名主题图标':'重命名素材',body,confirm:'保存名称',
  onConfirm:async layer=>{
   const name=dialogValue(layer,'asset-gallery-name').trim();
   if(!name){toast('请输入素材名称。',true);return false;}
   await rpc('asset.gallery.edit',{id,action:'rename',name,expectedVersion:item.galleryVersion,...pickerCheck});
   if(route===origin&&origin.assetId===id){
    clearAssetDraft();
    if(origin.q&&!resolveAssetLibrary(state,origin).rawItems.some(entry=>entry.id===id))route={...origin,q:'',assetId:id};
   }
   toast(syncPicker?'图标名称已同步。':'素材名称已更新。');
   return true;
  },onClose:()=>refreshGalleryAction(id,'assets.galleryRename')});
};
function confirmGalleryRemoval(items,{purge=false,batch=false}={}){
 const origin=route;
 const ids=new Set(items.map(item=>item.id));
 const records=items.map(item=>({id:item.id,expectedVersion:item.galleryVersion}));
 const subject=batch?'所选 '+items.length+' 项素材':'「'+h(items[0].name)+'」';
 const effect=purge?'将永久移出素材库。本地图片文件会保留。':'将移入回收箱，可以在那里恢复。';
 const activeCount=items.filter(item=>item.inUse).length;
 const activeNotice=activeCount?note((batch?'其中 '+activeCount+' 项素材仍在使用中。':'此素材仍在使用中。')+'现有使用位置会继续显示原素材。','warn'):'';
 const action=purge?'purge':'delete';
 const focusAction=batch?'assets.batchToggle':purge?'assets.toggleDeleted':'assets.galleryDelete';
 showDialog({title:purge?'彻底删除素材？':'从素材库删除？',body:'<p>'+subject+effect+'</p>'+activeNotice,
  confirm:purge?'彻底删除':'删除素材',
  onConfirm:async()=>{
   if(batch)await rpc('asset.gallery.batch',{action,items:records});
   else await rpc('asset.gallery.edit',{action,...records[0]});
   assetBatchSelection=null;
   if(route===origin&&ids.has(origin.assetId)){
    clearAssetDraft();
    route={...origin,assetId:null,tab:'preview',galleryScrollTop:null};
   }
   toast(purge?'素材记录已移除。':'素材已移入回收箱。');
   return true;
  },onClose:()=>refreshGalleryAction(batch||purge?null:items[0].id,focusAction)});
}
handlers['assets.galleryDelete']=id=>{
 const item=galleryAsset(id,false);
 if(item&&canSelectGalleryAsset(item,false))confirmGalleryRemoval([item]);
};
handlers['assets.galleryPurge']=id=>{
 const item=galleryAsset(id,true);
 if(item)confirmGalleryRemoval([item],{purge:true});
};
handlers['assets.batchToggle']=async()=>{
 if(route.name!=='assets')return;
 if(assetBatchSelection)assetBatchSelection=null;
 else {
  const {rawItems,deleted}=resolveAssetLibrary(state,route);
  if(!rawItems.some(item=>canSelectGalleryAsset(item,deleted)))return;
  if(assetDraftIsDirty()&&!await confirmAssetLeave())return;
  assetBatchSelection=new Set();
 }
 refreshGalleryAction(null,'assets.batchToggle');
};
handlers['assets.batchPick']=id=>{
 if(!assetBatchSelection||route.name!=='assets')return;
 const {rawItems,deleted}=resolveAssetLibrary(state,route);
 if(!rawItems.some(item=>item.id===id&&canSelectGalleryAsset(item,deleted)))return;
 if(assetBatchSelection.has(id))assetBatchSelection.delete(id);
 else assetBatchSelection.add(id);
 refreshGalleryAction(id,'assets.batchPick');
};
handlers['assets.batchSelectAll']=()=>{
 if(!assetBatchSelection||route.name!=='assets')return;
 const {rawItems,deleted}=resolveAssetLibrary(state,route);
 const eligible=rawItems.filter(item=>canSelectGalleryAsset(item,deleted));
 assetBatchSelection=assetBatchSelection.size===eligible.length?new Set():new Set(eligible.map(item=>item.id));
 refreshGalleryAction(null,'assets.batchSelectAll');
};
handlers['assets.batchDelete']=()=>{
 if(!assetBatchSelection?.size||route.name!=='assets')return;
 const {rawItems,deleted}=resolveAssetLibrary(state,route);
 const items=rawItems.filter(item=>assetBatchSelection.has(item.id)&&canSelectGalleryAsset(item,deleted));
 if(items.length)confirmGalleryRemoval(items,{purge:deleted,batch:true});
};
handlers['assets.batchRestore']=async()=>{
 if(!assetBatchSelection?.size||route.name!=='assets')return;
 const origin=route;
 const {rawItems,deleted}=resolveAssetLibrary(state,route);
 if(!deleted)return;
 const items=rawItems.filter(item=>assetBatchSelection.has(item.id)&&!item.systemReadOnly)
  .map(item=>({id:item.id,expectedVersion:item.galleryVersion}));
 if(!items.length)return;
 const {count}=await rpc('asset.gallery.batch',{action:'restore',items});
 if(route===origin){
  for(const item of items)assetBatchSelection?.delete(item.id);
  if(!assetBatchSelection?.size)assetBatchSelection=null;
  refreshGalleryAction(null,'assets.batchToggle');
 }else render();
 toast('已恢复 '+count+' 项素材。');
};
handlers['assets.galleryRestore']=async id=>{
 const item=galleryAsset(id,true),origin=route;
 if(!item||item.systemReadOnly)return;
 await rpc('asset.gallery.edit',{id,action:'restore',expectedVersion:item.galleryVersion});
 if(route===origin)await navigate({...origin,category:item.category,deleted:false,assetId:id,q:'',tab:'preview'});
 toast('素材已恢复到图库。');
};
handlers['assets.bindTopic']=id=>{
 const item=galleryAsset(id,false);
 if(!canBindTopicAsset(item))return;
 openTopicAssetBinding({getState:()=>state,rpc,category:item.category,assetId:id,onClose:()=>refreshGalleryAction(id,'assets.bindTopic')});
};
function confirmTopicBindingRevert(category,topic,onRestored){
 if(!hasPreviousTopicBinding(state,category,topic))return;
 const cover=category==='home',label=cover?'封面':'图标';
 const command=cover?'cover.revert':'icon.topic.revert';
 const input=cover?{topic,...coverBindingSnapshot(state,topic)}:{topic,expectedVersion:state.topicIcons?.[topic]?.version||0};
 return showDialog({title:'恢复上一版'+label,
  body:'<p>恢复「'+h(state.knowledge[topic])+'」的上一版'+label+'。</p>',confirm:'确认恢复',
  onConfirm:async()=>{
   await rpc(command,input,{reuseState:true});
   onRestored?.();
   toast('已恢复上一版'+label+'。');
   return true;
  },onClose:()=>render()
 });
}
handlers['assets.revertTopicBinding']=({category,topic})=>{
 if(route.name!=='assets'||!['home','topic'].includes(category))return;
 if(assetDraftIsDirty()){toast('请先保存或放弃当前素材修改。',true);return;}
 return confirmTopicBindingRevert(category,topic);
};
async function navigateAssetCategory(category,primary=false){
 if(category===route.category&&!(primary&&route.deleted))return;
 const target={...route,category,deleted:false,q:primary?'':route.q,assetId:null,tab:'preview',galleryScrollTop:null,scrollTop:0};
 if(await navigate(target)){
  const button=main.querySelector(primary?'.asset-primary-tab.selected':'.asset-sub-tab.selected');
  button?.focus({preventScroll:true});
 }
}
handlers['assets.navigatePrimary']=category=>navigateAssetCategory(category,true);
handlers['assets.navigateCategory']=category=>navigateAssetCategory(category);
handlers['assets.select']=async id=>{
 const scrollTop=main.scrollTop;
 const galleryScrollTop=route.category==='home'&&!route.assetId?scrollTop:route.galleryScrollTop;
 if(!await navigate({...route,assetId:id,tab:'preview',scrollTop,galleryScrollTop}))return;
 const detail=main.querySelector('.asset-library-detail');
 const grid=main.querySelector('.asset-library-main');
 if(!detail||!grid)return;
 if(detail.getBoundingClientRect().left===grid.getBoundingClientRect().left){
  detail.scrollIntoView({block:'start',behavior:'instant'});
  detail.querySelector('[data-asset-heading]')?.focus({preventScroll:true});
 }else main.querySelector('.asset-card.is-selected')?.focus({preventScroll:true});
};
handlers['assets.closePreview']=async()=>{
 if(route.name!=='assets'||route.category!=='home'||!route.assetId)return;
 const id=route.assetId;
 const scrollTop=route.galleryScrollTop??main.scrollTop;
 if(await navigate({...route,assetId:null,tab:'preview',scrollTop,galleryScrollTop:null}))
  main.querySelector(`[data-asset-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
};
handlers['assets.tab']=async tab=>{
 if(await navigate({...route,tab,scrollTop:main.scrollTop}))
  main.querySelector('.asset-detail-tab.selected,.asset-detail-nav')?.focus({preventScroll:true});
};
handlers['assets.openUsage']=value=>{
 const target=typeof value==='string'?JSON.parse(value):value;
 if(!target||!['map','questions','report','home','connections','general'].includes(target.name))throw Error('无效的使用位置');
 const back={...route,tab:'usage',scrollTop:main.scrollTop};
 return navigate({...target,returnLocation:back,assetLibraryReturn:back});
};
async function testSavedImageConnection(connectionFingerprint){
 const result=await rpc('cover.image.test',{connectionFingerprint,operationKey:uid()},{reuseState:true});
 lastImageConnectionStatus=result;
 if(route.name==='connections'||route.name==='iconstudio')aux.imageConnectionStatus=result;
 return result;
}
function openImageConnection(status,onSaved,{add=false,profileId}={}){
 const title='图像助手 API';
 if(!status.available){
  const reason=capabilities.demo?'示例库不接收真实 API Key。请返回正式数据后配置图像生成连接。':'当前环境无法使用系统加密凭据。请在 '+APP_NAME+' 桌面版中打开此设置。';
  showDialog({title,body:note(reason,'warn'),confirm:'关闭',cancel:''});
  return;
 }
 const profiles=imageConnectionProfiles(status);
 const defaultId=add?'custom':profiles.find(item=>item.id===profileId)?.id||profiles.find(item=>item.configured)?.id||profiles[0]?.id||'custom';
 const savedOptions=profiles.map(({id,connection})=>{
  const provider=connection.providerLabel==='自定义兼容接口'?new URL(connection.endpoint).hostname:connection.providerLabel;
  const labels=[provider,connection.profileName,connection.label||connection.model].filter(Boolean);
  return '<label class="image-provider-saved"><input type="radio" name="image-provider" value="'+h(id)+'"'+(id===defaultId?' checked':'')+'>'+
   U.providerIcon({provider:connection.providerLabel},'Image')+'<span title="'+h(connection.model)+'">'+h(labels.join(' · '))+'</span></label>';
 }).join('');
 const valuesFor=profile=>({endpoint:profile?.connection.endpoint||'',model:profile?.connection.model||'',name:profile?.connection.profileName||''});
 const drafts=new Map(),formFields=['endpoint','model','name'];
 let selectedId=defaultId,saved,tested=false;
 const selectedProfile=()=>profiles.find(item=>item.id===selectedId);
 const values=()=>Object.fromEntries(formFields.map(field=>[field,inputs[field].value.trim()]));
 const dirty=()=>{
  const current=values(),original=valuesFor(selectedProfile());
  return !!key.value.trim()||formFields.some(field=>current[field]!==original[field]);
 };
 const layer=showDialog({
  title,
  body:'<div class="connection-editor image-connection-fields"><fieldset class="image-provider-options"><legend>服务商与协议</legend>'+
   savedOptions+'<label><input type="radio" name="image-provider" value="custom"'+(defaultId==='custom'?' checked':'')+'><span>自定义兼容接口</span></label>'+
   '</fieldset>'+
   field('服务地址','image-endpoint',valuesFor(selectedProfile()).endpoint,{type:'url',attrs:'maxlength="2048" placeholder="https://api.example.com/v1" spellcheck="false"',hint:'填写 HTTPS 基础地址或完整生图接口。'})+
   field('模型 ID','image-model',valuesFor(selectedProfile()).model,{attrs:'maxlength="160" placeholder="填写服务商提供的图像模型 ID" spellcheck="false"'})+
   field('连接名称','image-name',valuesFor(selectedProfile()).name,{attrs:'maxlength="80" placeholder="可选，用于区分不同连接"'})+
   '<label class="field"><span>API Key</span><input id="image-api-key" type="password" autocomplete="off" spellcheck="false" maxlength="512"></label>'+
   '<div class="model-image-summary image-connection-test-status" data-image-test-status role="status"></div>'+
   '<div class="connection-editor-notice">'+note('密钥由系统在本机加密保存。 '+IMAGE_TEST_HINT)+'</div></div>',
  confirm:'保存连接',
  secondary:{label:'测试连接',onClick:async()=>{
   const profile=selectedProfile();
   if(!profile?.configured||dirty()){
    toast('请先保存修改，再测试连接。',{kind:'warn'});
    return false;
   }
   for(const control of formControls)control.disabled=true;
   try{
    const result=await testSavedImageConnection(profile.connection.fingerprint);
    tested=true;
    Object.assign(profile,imageConnectionProfiles(result).find(item=>item.id===profile.id));
    update();
    if(profile.test?.state==='passed')toast('连接检测通过。');
   }catch(error){
    showStatus({...profile,test:{state:'failed',message:error.message}});
   }finally{for(const control of formControls)control.disabled=false;}
   return false;
  }},
  onConfirm:async()=>{
   const profile=selectedProfile(),connection=profile?.connection,{endpoint,model,name}=values();
   if(!endpoint||!model){
    toast('请输入服务地址和模型 ID。',{kind:'warn'});
    inputs[!endpoint?'endpoint':'model'].focus();
    return false;
   }
   const secret=key.value.trim();
   if(!profile?.configured&&!secret){
    toast('请输入此接口的 API Key。',{kind:'warn'});
    key.focus();
    return false;
   }
   const payload={endpoint,model,name,...(secret?{secret}:{}),...(connection&&{
    expectedFingerprint:connection.fingerprint,expectedName:connection.profileName||''
   })};
   for(const control of formControls)control.disabled=true;
   try{
    if(profile?.id==='primary'){
     const legacy=connection.provider==='seedream'&&endpoint===connection.endpoint&&model===connection.model;
     saved=await rpc('cover.image.save',{...payload,provider:legacy?'seedream':'openai-compatible'},{reuseState:true});
    }else saved=await rpc('cover.image.profile.save',{...payload,id:profile?.id},{reuseState:true});
    key.value='';
    lastImageConnectionStatus=saved;
    if(route.name==='connections'||route.name==='iconstudio')aux.imageConnectionStatus=saved;
    toast('图像生成连接已保存。');
   }finally{
    for(const control of formControls)control.disabled=false;
    setTimeout(()=>{if(layer.isConnected)update();},0);
   }
  },
  onClose:()=>{
   if((saved||tested)&&['connections','iconstudio'].includes(route.name))render();
   if(saved?.models?.length&&onSaved)queueMicrotask(()=>onSaved(saved));
  }
 });
 layer.classList.add('model-connection-dialog');
 const key=layer.querySelector('#image-api-key');
 const options=layer.querySelector('.image-provider-options');
 const feedback=layer.querySelector('[data-image-test-status]');
 const inputs=Object.fromEntries(formFields.map(field=>[field,layer.querySelector('[data-field="image-'+field+'"]')]));
 const formControls=[options,key,...Object.values(inputs)];
 const showStatus=profile=>{
  const error=profile?.test?.state==='failed'&&profile.test.message;
  feedback.innerHTML=connectionStatus('image',profile)+(error?'<span class="muted">'+h(error)+'</span>':'');
 };
 const update=()=>{
  const profile=selectedProfile(),changed=dirty();
  key.placeholder=profile?.configured?'留空使用已保存密钥':'输入此接口的 API Key';
  const testButton=layer.querySelector('[data-dialog="secondary"]');
  if(testButton)testButton.disabled=!profile?.configured||changed;
  showStatus(profile&&changed?{configured:profile.configured}:profile);
 };
 options.addEventListener('change',()=>{
  drafts.set(selectedId,values());
  selectedId=layer.querySelector('[name="image-provider"]:checked')?.value||'custom';
  const next=drafts.get(selectedId)||valuesFor(selectedProfile());
  for(const field of formFields)inputs[field].value=next[field];
  key.value='';
  update();
 });
 for(const control of [key,...Object.values(inputs)])control.addEventListener('input',update);
 update();
}
handlers['image.connection.open']=async options=>{
 const origin=route;
 const status=await rpc('cover.image.status',{},{reuseState:true});
 if(route===origin&&!U.dialogOpen())openImageConnection(status,undefined,options||{});
};
handlers['image.connection.test']=async(fingerprint,button)=>{
 const origin=route;
 if(button)button.innerHTML='<span class="spinner" aria-hidden="true"></span>正在测试';
 const result=await testSavedImageConnection(fingerprint);
 const test=result.testedConnection?.test;
 if(test?.state==='passed')toast('连接检测通过。');
 else if(test?.state==='failed')toast(test.message||'连接检测不通过。',true);
 if(route===origin)render();
};
async function openImageSetup(kind,origin,{name,topic,destination}={}){
 const returnLocation={...clone(origin),...(origin===route?{scrollTop:main.scrollTop}:{})};
 const opened=await navigate({name:'connections',imageConnectionGuide:{kind,name,topic,destination},returnLocation});
 if(opened){
  const heading=main.querySelector('[data-model-connection-channel="image"] h2');
  heading?.scrollIntoView({block:'nearest'});
  heading?.focus({preventScroll:true});
 }
 return opened;
}
handlers['image.connection.resume']=async()=>{
 const guide=route.name==='connections'&&route.imageConnectionGuide;
 if(!guide||!aux.imageConnectionStatus?.models?.length)return;
 if(guide.kind==='icon')return navigate(guide.destination||route.returnLocation);
 if(await navigate(guide.destination||route.returnLocation))return openImageGeneration({topic:guide.topic});
};
async function openImageGeneration(options={},existingStatus){
 const origin=route;
 const topics=Object.entries(state.knowledge||{}).map(([value,label])=>({value,label}));
 if(!topics.length){toast('请先创建知识主题，再生成首页图片。',true);return;}
 const status=existingStatus||await rpc('cover.image.status',{},{reuseState:true});
 if(route!==origin||U.dialogOpen())return;
 lastImageConnectionStatus=status;
 if(assetDraftIsDirty()){
  if(!await confirmAssetLeave()||route!==origin)return;
  render();
 }
 const {selectedRaw}=resolveAssetLibrary(state,route);
 const defaultTopic=topics.find(option=>option.value===(options.topic||selectedRaw?.source?.topic))||topics[0];
 if(typeof options.prompt==='string'){
  const workspace=imageChatWorkspace(coverImageChats,defaultTopic.value);
  workspace.prompt=options.prompt.slice(0,300);
  workspace.history.open=false;
 }
 if(!status.models?.length){
  const editorReturn=origin.returnLocation?.resumeTopicEditor?origin.returnLocation:null;
  return openImageSetup('cover',editorReturn||origin,{name:defaultTopic.label,topic:defaultTopic.value,
   ...(editorReturn&&{destination:{...origin,scrollTop:main.scrollTop}})});
 }
 const context={origin,topic:defaultTopic.value,status};
 context.layer=showDialog({
  title:'AI 生成首页图片',
  wide:true,confirm:'',cancel:'',
  body:combo('应用到主题','dialog.imageTopic',defaultTopic.value,topics)+'<div data-cover-image-chat></div>',
  onClose:()=>{
   if(coverConversation===context)coverConversation=null;
   if(route===origin)render();
  }
 });
 coverConversation=context;
 context.layer.querySelector('.dialog').classList.add('image-generation-dialog');
 refreshImageChat('cover');
 context.layer.querySelector('[data-image-chat-prompt]')?.focus();
}
function coverHistory(topic){
 return (state.covers||[]).filter(item=>item.topic===topic&&!item.copiedFromAssetId&&!item.historyRemoved&&
  (item.generation||item.model||item.name?.includes(' · AI 候选 · ')));
}
function imageChatWorkspace(workspaces,key){
 if(!workspaces.has(key))workspaces.set(key,createImageChatWorkspace());
 return workspaces.get(key);
}
function imageChatContext(kind){
 if(kind==='cover'&&coverConversation){
  const {topic,status,layer}=coverConversation;
  const selection=imageChatSelection(imageChatWorkspace(coverImageChats,topic),coverHistory(topic),status.connection,status.models,getImageModelKey());
  return {...selection,pending:imageChatPending,host:layer,target:{topic}};
 }
 if(kind==='icon'&&route.name==='iconstudio'){
  const target=iconImageTarget(state,route);
  const status=aux.imageConnectionStatus||lastImageConnectionStatus;
  if(target&&status){
   const items=iconImageChoices(state,target).filter(item=>item.targetKey===target.targetKey&&!item.historyRemoved&&
    (item.model!=='local-import'||item.generation));
   const selection=imageChatSelection(aux.imageChatWorkspace,items,status.connection,status.models,getImageModelKey());
   return {...selection,pending:imageChatPending,host:main,target:{target:{scope:target.scope,key:target.key}}};
  }
 }
 return null;
}
function refreshImageChat(kind,focus){
 const context=imageChatContext(kind);
 if(!context?.draft)return;
 if(kind==='cover'){
  context.host.querySelector('[data-cover-image-chat]').innerHTML=imageConversation({kind,...context});
 }else{
  const current=context.host.querySelector('.icon-image-grid');
  if(!current)return;
  const next=document.createElement('template');
  next.innerHTML=iconImageStudio({state,route,iconImageChat:context});
  current.replaceWith(next.content.querySelector('.icon-image-grid'));
  aux.iconImageChat=context;
 }
 rememberRenderedImageChat(context.host,context);
 const thread=context.host.querySelector('.image-chat-thread');
 if(thread)thread.scrollTop=thread.scrollHeight;
 if(focus)context.host.querySelector(focus)?.focus({preventScroll:true});
}
function rememberRenderedImageChat(host,context){
 const surface=host.querySelector('[data-image-chat]');
 if(!surface||!context)return;
 renderedImageChats.set(surface,context);
 const list=surface.querySelector('.assistant-history-list');
 if(list)list.scrollTop=context.workspace.history.scrollTop;
}
function clearImageReference(draft){
 if(!draft)return;
 if(draft.referenceUrl)URL.revokeObjectURL(draft.referenceUrl);
 draft.referenceFile=null;
 draft.referenceUrl='';
}
function checkImageReference(file){
 if(!['image/png','image/jpeg'].includes(file.type)||!file.size||file.size>5*1024*1024)throw Error('请选择不超过 5 MB 的 PNG 或 JPEG 参考图。');
}
function readImageReference(file){
 if(!file)return undefined;
 checkImageReference(file);
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve({mimeType:file.type,data:reader.result.split(',')[1]});
  reader.onerror=()=>reject(Error('无法读取参考图，请重新选择。'));
  reader.readAsDataURL(file);
 });
}
function chatKind(element){return element.closest('[data-image-chat]')?.dataset.imageChat;}
function currentImageChatModel(context){
 return context?.model;
}
function setImageChatReference(kind,file){
 const context=imageChatContext(kind);
 if(!file||!context||context.draft.busy||currentImageChatModel(context)?.providerLabel!=='Google Gemini')return;
 try{checkImageReference(file);}catch(error){toast(error.message,true);return;}
 clearImageReference(context.draft);
 context.draft.referenceFile=file;
 context.draft.referenceUrl=URL.createObjectURL(file);
 refreshImageChat(kind,'[data-image-chat-prompt]');
}
document.addEventListener('change',event=>{
 const input=event.target;
 if(input.matches?.('[data-image-reference]')){
  setImageChatReference(chatKind(input),input.files[0]);
  input.value='';
 }
});
document.addEventListener('paste',event=>{
 if(!event.target.matches?.('[data-image-chat-prompt]'))return;
 const file=Array.from(event.clipboardData?.items||[]).find(item=>item.kind==='file'&&item.type.startsWith('image/'))?.getAsFile();
 if(!file)return;
 event.preventDefault();
 const kind=chatKind(event.target);
 if(currentImageChatModel(imageChatContext(kind))?.providerLabel!=='Google Gemini'){
  toast('当前图像连接仅支持文字提示词。',true);
  return;
 }
 setImageChatReference(kind,file);
});
document.addEventListener('input',event=>{
 const element=event.target;
 if(element.dataset?.field?.endsWith('.historyQuery')&&element.closest('[data-image-chat]')){
  const kind=chatKind(element),context=imageChatContext(kind);
  if(!context)return;
  const history=context.workspace.history,root=element.closest('[data-image-chat]');
  Object.assign(history,{query:element.value,selection:null,confirming:null,scrollTop:0});
  root.querySelector('.assistant-history-body').innerHTML=imageHistoryResults(kind,context);
  root.querySelector('.assistant-history-clear').hidden=!history.query;
  return;
 }
 if(!element.matches?.('[data-image-chat-prompt]'))return;
 const composer=element.closest('[data-image-chat]'),draft=renderedImageChats.get(composer)?.draft;
 if(!draft||draft.busy)return;
 draft.prompt=element.value;
 composer.querySelector('[data-action="imageChat.send"]').disabled=imageChatPending||!draft.prompt.trim();
});
document.addEventListener('keydown',event=>{
 const tab=event.target.closest?.('.image-chat-history-page [role="tab"]');
 const next=tab&&nextHistoryTab(event.key,tab.dataset.value);
 if(next){
  event.preventDefault();
  tab.parentElement.querySelector('[data-value="'+next+'"]')?.click();
 }
 if(event.ctrlKey&&event.key==='Enter'&&!event.isComposing&&event.target.matches?.('[data-image-chat-prompt]')){
  event.preventDefault();
  event.target.closest('[data-image-chat]').querySelector('[data-action="imageChat.send"]').click();
 }
});
document.addEventListener('scroll',event=>{
 const list=event.target;
 if(!list.matches?.('.image-chat-history-page .assistant-history-list'))return;
 const context=renderedImageChats.get(list.closest('[data-image-chat]'));
 if(context)context.workspace.history.scrollTop=list.scrollTop;
},true);
handlers['image.generation.open']=value=>openImageGeneration(value&&typeof value==='object'?value:{});
handlers['imageChat.attachment.pick']=(_,element)=>element.closest('[data-image-chat]').querySelector('[data-image-reference]')?.click();
handlers['imageChat.attachment.clear']=(_,element)=>{
 const kind=chatKind(element);
 clearImageReference(imageChatContext(kind)?.draft);
 refreshImageChat(kind,'[data-image-chat-prompt]');
};
handlers['imageChat.history']=(_,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind);
 if(!context||context.draft.busy)return;
 const history=context.workspace.history;
 history.open=!history.open;history.confirming=null;
 refreshImageChat(kind,history.open?'[role="tab"][aria-selected="true"]':'[data-action="imageChat.history"]');
};
handlers['imageChat.history.scope']=(scope,element)=>{
 const kind=chatKind(element),history=imageChatContext(kind)?.workspace.history;
 if(!history||!['history','archived'].includes(scope))return;
 Object.assign(history,{archived:scope==='archived',selection:null,confirming:null,scrollTop:0});
 refreshImageChat(kind,'[role="tab"][aria-selected="true"]');
};
handlers['imageChat.history.clear']=(_,element)=>{
 const kind=chatKind(element),history=imageChatContext(kind)?.workspace.history;
 if(!history)return;
 Object.assign(history,{query:'',selection:null,confirming:null,scrollTop:0});
 refreshImageChat(kind,'[data-field="imageChat.'+kind+'.historyQuery"]');
};
function focusImageHistoryPreview(kind,selector){
 const root=imageChatContext(kind)?.host.querySelector('[data-image-chat]');
 const preview=[...root?.querySelectorAll('.assistant-history-preview')||[]].find(card=>card.getClientRects().length);
 if(!preview)return;
 if(selector)preview.querySelector(selector)?.focus({preventScroll:true});
 const list=root.querySelector('.assistant-history-list');
 if(list.contains(preview)){
  const excess=preview.getBoundingClientRect().bottom-list.getBoundingClientRect().bottom;
  if(excess>0)list.scrollTop+=excess+8;
 }
}
handlers['imageChat.history.peek']=(ref,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind);
 if(!context||!findImageHistorySession(context.choices,ref))return;
 Object.assign(context.workspace.history,{selection:ref,confirming:null});
 refreshImageChat(kind,'.assistant-history-item[aria-pressed="true"]');
 focusImageHistoryPreview(kind);
};
function switchImageChat(kind,context,sessionId,selectedId){
 const { draft,workspace }=context;
 clearImageReference(draft);
 workspace.history.open=false;workspace.history.confirming=null;
 Object.assign(draft,{sessionId,selectedId,prompt:'',error:''});
 refreshImageChat(kind,'[data-image-chat-prompt]');
}
handlers['imageChat.history.select']=(ref,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind);
 const session=context&&findImageHistorySession(context.choices,ref);
 if(!session||context.draft.busy)return;
 const { workspace }=context;
 workspace.activeKey=ref.modelKey;
 const next=imageChatContext(kind);
 if(session.id===next.draft.sessionId){
  workspace.history.open=false;workspace.history.confirming=null;
  refreshImageChat(kind,next.current?.archivedAt?'[data-action="imageChat.history"]':'[data-image-chat-prompt]');
  return;
 }
 switchImageChat(kind,next,session.id,session.items.at(-1).id);
};
handlers['imageChat.history.delete']=(ref,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind),session=context&&findImageHistorySession(context.choices,ref);
 if(!session?.archivedAt)return;
 Object.assign(context.workspace.history,{selection:ref,confirming:ref});
 refreshImageChat(kind);
 focusImageHistoryPreview(kind,'[data-action="imageChat.history.cancelDelete"]');
};
handlers['imageChat.history.cancelDelete']=(_,element)=>{
 const kind=chatKind(element),history=imageChatContext(kind)?.workspace.history;
 if(!history)return;
 history.confirming=null;
 refreshImageChat(kind,'.assistant-history-row.is-active [data-action="imageChat.history.delete"]');
};
async function updateImageHistory(kind,ref,action){
 const context=imageChatContext(kind),session=context&&findImageHistorySession(context.choices,ref);
 if(!session||context.draft.busy)return;
 const { workspace }=context,history=workspace.history;
 if(action==='delete'&&(!history.confirming||history.confirming.modelKey!==ref.modelKey||history.confirming.sessionId!==ref.sessionId))return;
 await rpc('image.history.update',{kind,target:context.target,itemIds:session.items.map(item=>item.id),action,expectedArchivedAt:session.archivedAt});
 const draft=workspace.drafts.get(ref.modelKey);
 if(action==='delete'&&draft?.sessionId===session.id){
  clearImageReference(draft);
  Object.assign(draft,{sessionId:uid(),selectedId:undefined,prompt:'',error:''});
 }
 history.confirming=null;
 if(imageChatContext(kind)?.workspace===workspace){
  refreshImageChat(kind,history.open?'[role="tab"][aria-selected="true"]':'[data-image-chat-prompt]');
 }
 toast({archive:'已归档对话。',restore:'已恢复对话。',delete:'已彻底删除对话。'}[action]);
}
for(const [handler,action] of [['archive','archive'],['restore','restore'],['confirmDelete','delete']]){
 handlers['imageChat.history.'+handler]=(ref,element)=>updateImageHistory(chatKind(element),ref,action);
}
handlers['imageChat.new']=(_,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind);
 if(context?.model&&!context.draft.busy)switchImageChat(kind,context,uid());
};
handlers['imageChat.settings']=async(_,element)=>{
 const kind=chatKind(element);
 if(kind==='cover'){
  const context=coverConversation;
  const status=await rpc('cover.image.status',{},{reuseState:true});
  if(coverConversation!==context)return;
  const {topic}=context;
  closeDialog();
  if(!status.models?.length)return openImageSetup('cover',route,{name:state.knowledge[topic],topic});
  openImageConnection(status,saved=>openImageGeneration({topic},saved).catch(reportError));
  return;
 }
 const target=kind==='icon'&&iconImageTarget(state,route);
 if(target&&!(aux.imageConnectionStatus||lastImageConnectionStatus)?.models?.length){
  return openImageSetup('icon',route,{name:target.name,destination:clone(route)});
 }
 return handlers['image.connection.open']();
};
handlers['imageChat.preview']=async(id,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind);
 if(!context?.items.some(item=>item.id===id))return;
 if(kind==='icon'){
  context.draft.selectedId=id;
  refreshImageChat(kind);
  main.querySelector('.icon-image-preview')?.scrollIntoView({block:'nearest'});
  return;
 }
 const origin=coverConversation.origin;
 closeDialog();
 await navigate({name:'assets',category:'home',assetId:'home-cover:'+id,tab:'preview',returnLocation:origin.returnLocation,assetLibraryReturn:origin.assetLibraryReturn});
 main.querySelector('.asset-library-detail [data-asset-heading]')?.focus({preventScroll:true});
};
handlers['imageChat.send']=async(_,element)=>{
 const kind=chatKind(element),context=imageChatContext(kind),draft=context?.draft;
 const prompt=draft?.referenceFile?draft.prompt:draft?.prompt.trim();
 const displayedFingerprint=currentImageChatModel(context)?.fingerprint;
 if(!prompt?.trim()||imageChatPending||!displayedFingerprint||context.current?.archivedAt||context.workspace.history.open)return;
 if(kind==='cover'&&assetDraftIsDirty()){toast('请先处理未保存的素材修改。',true);return;}
 const stillCurrent=()=>imageChatContext(kind)?.draft===draft;
 const file=draft.referenceFile;
 const generationSessionId=draft.sessionId;
 const {thinkingLevel}=imageRequestPreferences(currentImageChatModel(context));
 imageChatPending=true;
 draft.busy=true;
 draft.error='';
 refreshImageChat(kind);
 try{
  const status=await rpc('cover.image.status',{},{reuseState:true});
  lastImageConnectionStatus=status;
  if(coverConversation)coverConversation.status=status;
  if(route.name==='iconstudio')aux.imageConnectionStatus=status;
  if(!status.models?.length&&stillCurrent()){
   if(kind==='cover'){
    const {topic}=coverConversation;
    closeDialog();
    await openImageSetup('cover',route,{name:state.knowledge[topic],topic});
   }else{
    const target=iconImageTarget(state,route);
    await openImageSetup('icon',route,{name:target?.name,destination:clone(route)});
   }
   return;
  }
  const connection=status.models?.find(model=>model.fingerprint===displayedFingerprint);
  if(!connection)throw Error('图像连接已变更，请确认当前模型后重新发送。');
  const referenceImage=await readImageReference(file);
  const result=await rpc(kind+'.image.generate',{
   ...context.target,prompt,referenceImage,referenceName:file?.name,generationSessionId,operationKey:uid(),
   connectionFingerprint:connection.fingerprint,
   ...(connection.requestCapabilities?.thinkingLevels?.includes(thinkingLevel)&&{thinkingLevel})
  },{reuseState:true});
  if(!result?.id)throw Error('生成未返回候选编号。');
  draft.selectedId=result.id;
  draft.prompt='';
  clearImageReference(draft);
  toast('候选已生成，可在对话中预览。');
 }catch(error){
  draft.error=error.message||'图片生成失败。';
  if(!stillCurrent())toast(draft.error,true);
 }finally{
  imageChatPending=false;
  draft.busy=false;
  if(stillCurrent())refreshImageChat(kind,'[data-image-chat-prompt]');
  else if(coverConversation)refreshImageChat('cover');
  else if(!U.dialogOpen())render();
 }
};
handlers['iconImage.normalize']=async id=>{
 const context=imageChatContext('icon');
 const iconTarget=iconImageTarget(state,route);
 if(!context||!iconTarget||!iconImageChoices(state,iconTarget).some(item=>item.id===id&&item.canNormalize)||context.draft.busy)return;
 const {draft,target}=context;
 const result=await rpc('icon.image.normalize',{...target,id},{reuseState:true});
 if(imageChatContext('icon')?.draft===draft){
  draft.selectedId=result.id;
  refreshImageChat('icon');
 }
 toast('透明修正版已生成，可在候选预览中查看。');
};
function chooseIconTarget(choices,{title,confirm,onChoose}){
 let selection=choices[0].key;
 const options=choices.map(target=>({value:target.key,label:target.name}));
 showDialog({
  title,
  body:combo('应用到','dialog.imageIconTarget',selection,options,{onChange:(_key,value)=>{selection=value;}}),
  confirm,
  onConfirm:()=>onChoose(choices.find(target=>target.key===selection)),
  onClose:()=>{if(route.name==='iconstudio')render();}
 });
}
handlers['iconImage.fromAsset']=({targets,imageId}={})=>{
 const origin={...route,scrollTop:main.scrollTop};
 const choices=(targets||[]).filter(target=>iconImageTarget(state,{iconTarget:target}));
 if(!choices.length)return;
 const enter=target=>navigate({name:'iconstudio',iconTarget:target,imageId,returnLocation:origin});
 if(choices.length===1)return enter(choices[0]);
 chooseIconTarget(choices,{title:'选择要定制的知识图标',confirm:'进入图标定制',onChoose:enter});
};
handlers['assets.customize']=()=>{
 const targets=iconImageTargets(state,route.category);
 if(!targets.length){toast('请先在知识地图中添加对应分类。',true);return;}
 return handlers['iconImage.fromAsset']({targets});
};
handlers['iconImage.adopt']=id=>{
 const target=iconImageTarget(state,route),draft=imageChatContext('icon')?.draft;
 if(!target||!draft||draft.busy||!iconImageChoices(state,target).some(item=>item.id===id))return;
 const expectedActiveId=state.iconImageBindings?.[target.targetKey]?.activeId||'original';
 const expectedVersion=target.scope==='topic'?(state.topicIcons?.[target.key]?.version||0):undefined;
 showDialog({
  title:'采用此图标',
  body:'<p>'+h(target.name)+' 将使用当前预览的候选图标，可恢复上一版。</p>',
  confirm:'确认采用',
  onConfirm:async()=>{
   await rpc('icon.image.adopt',{target:{scope:target.scope,key:target.key},id,expectedActiveId,expectedVersion},{reuseState:true});
   toast('已采用新图标。');
  },
  onClose:()=>render()
 });
};
handlers['iconImage.revert']=()=>{
 const target=iconImageTarget(state,route),draft=imageChatContext('icon')?.draft;
 const binding=target&&state.iconImageBindings?.[target.targetKey];
 if(!target||!draft||draft.busy)return;
 if(target.scope==='topic')return confirmTopicBindingRevert('topic',target.key,()=>{draft.selectedId=null;});
 if(!binding?.previousId)return;
 showDialog({
  title:'恢复上一版图标',
  body:'<p>恢复 '+h(target.name)+' 的上一版图标。</p>',
  confirm:'确认恢复',
  onConfirm:async()=>{
   await rpc('icon.image.revert',{target:{scope:target.scope,key:target.key},expectedActiveId:binding.activeId},{reuseState:true});
   draft.selectedId=null;
   toast('已恢复上一版图标。');
  },
  onClose:()=>render()
 });
};
handlers['assets.add']=async()=>{
 const category=route.category||'topic';
 const caps=assetCapabilities({category});
 if(!caps.add){toast(caps.readOnlyReason||'当前分类不支持添加素材。',true);return;}
 if(assetDraftIsDirty()){
  if(!await confirmAssetLeave())return;
  render();
 }
 if(category==='home'){
  const topics=Object.entries(state.knowledge||{}).map(([value,label])=>({value,label}));
  if(!topics.length){toast('请先创建知识主题，再导入首页图片。',true);return;}
  menuValues.assetHomeTopic=topics[0].value;
  showDialog({title:'添加首页图片',body:U.combo('应用到主题','dialog.assetHomeTopic',topics[0].value,topics)+U.note('将打开系统选图；导入的是候选封面，点素材库「保存」后才会采用到首页。'),confirm:'选择图片',onConfirm:async()=>{
   const topic=menuValues.assetHomeTopic||topics[0].value;
   const result=await rpc('cover.import',{topic});
   if(result?.cancelled)return false;
   const coverId=result?.id;
   if(!coverId)throw Error('导入未返回封面编号');
   toast('候选已导入。请在首页图片分类中选中后点保存采用。');
   await navigate({...route,category:'home',assetId:'home-cover:'+coverId,tab:'preview',q:''});
   return true;
  },onClose:()=>render()});
  return;
 }
 const choices=iconImageTargets(state,category);
 if(!choices.length){toast('请先在知识地图中添加对应分类。',true);return;}
 const origin={...route,scrollTop:main.scrollTop};
 chooseIconTarget(choices,{title:'添加知识图标',confirm:'选择图片',onChoose:async target=>{
  const result=await rpc('icon.image.import',{target:{scope:target.scope,key:target.key}});
  if(result.cancelled)return false;
  toast('图标已导入，可先预览再采用。');
  return navigate({name:'iconstudio',iconTarget:target,imageId:result.id,returnLocation:origin});
 }});
};
handlers['assets.replace']=async()=>{
 if(!assetDraft){toast('请先选择素材',true);return;}
 const caps=assetDraft.capabilities;if(!caps.replace){toast(caps.readOnlyReason||caps.note||'当前素材不支持替换',true);return;}
 if(caps.replaceMode==='cover-import'){
  const origin=route;
  const topic=assetDraft.source?.topic;
  if(!topic){toast('无法确定主题，不能导入封面',true);return;}
  const result=await rpc('cover.import',{topic});
  if(result?.cancelled||route!==origin)return;
  const coverId=result?.id;if(!coverId){toast('导入未返回封面编号',true);return;}const cover=(state.covers||[]).find(c=>c.id===coverId);assetDraft=draftSetCoverCandidate(assetDraft,{coverId,url:cover?.url||null,name:cover?.name||'候选封面'});
  updateDirty();render();toast('已替换预览（未保存）；点保存后采用。');
  return;
 }
 if(caps.replaceMode==='library-asset'){
  const options=assetDraft.category==='topic'
   ?iconLibrary(state).map(({asset,label})=>({value:asset,label}))
   :LIBRARY_REPLACE_ASSETS.filter(a=>U.iconNames().includes(a)).map(value=>({value,label:state.iconLabels?.[value]||value}));
  const current=assetDraft.draft.asset;
  const bindings=assetDraft.observed.bindings||[],batch=bindings.length>1;
  const scope=batch?'<p>保存后将同时更换这 '+bindings.length+' 个主题的图标：</p><p>'+
   bindings.map(({topic})=>h(state.knowledge[topic])).join('、')+'</p>':'';
  menuValues.assetReplaceAsset=options.some(option=>option.value===current)?current:options[0].value;
  showDialog({title:batch?'批量替换图标':'替换为库内图标',body:U.combo('图标','dialog.assetReplaceAsset',menuValues.assetReplaceAsset,options)+scope,confirm:batch?'预览批量替换':'用于预览',onConfirm:()=>{
   assetDraft=draftSetLibraryAsset(assetDraft,menuValues.assetReplaceAsset);updateDirty();return true;
  },onClose:()=>render()});
 }
};
handlers['assets.restore']=()=>{
 if(!assetDraft){toast('请先选择素材',true);return;}
 if(!assetDraft.capabilities.restore){toast(assetDraft.capabilities.readOnlyReason||'当前素材不支持恢复默认',true);return;}
 showDialog({title:(assetDraft.capabilities.restoreLabel||'恢复默认')+'？',body:'<p>确认后先查看恢复结果，点「保存」后才会应用。</p>',confirm:'恢复到预览',onConfirm:()=>{assetDraft=draftRestoreDefault(assetDraft);updateDirty();return true;},onClose:()=>render()});
};
async function saveAssetDraft(){
 if(assetSaving)return false;
 const checked=validateDraftForSave(assetDraft);if(!checked.ok){toast(checked.error,true);return false;}
 if(!canSaveAssetDraft(assetDraft)){toast('没有需要保存的更改');return false;}
 const plan=buildAssetSavePlan(assetDraft,state);if(!plan.ok){toast(plan.error,true);return false;}
 assetSaving=true;
 const page=main.querySelector('.asset-library-page');
 page.inert=true;
 try{
  const result=await executeAssetSavePlan(plan,rpc);
  clearAssetDraft();
  if(result.assetId){
   route.assetId=result.assetId;
   if(resolveAssetLibrary(state,route).selectedRaw?.id!==result.assetId)route.q='';
  }
  toast(result.toast||'已保存。');
  return true;
 }catch(error){toast(error.message||'保存失败',true);return false;}
 finally{
  assetSaving=false;
  main.querySelector('.asset-library-page').inert=false;
  render();
  if(document.activeElement===document.body)main.querySelector('.asset-detail-tab.selected,.asset-detail-nav')?.focus({preventScroll:true});
 }
}
handlers['assets.save']=saveAssetDraft;
handlers['assets.color']=value=>{
 if(!assetDraft){toast('请先选择素材',true);return;}
 if(!assetDraft.capabilities.color){toast('纯位图或不支持改色的分类已隐藏色板。',true);return;}
 if(value==='picker')return;
 assetDraft=draftSetColor(assetDraft,value);updateDirty();render();
};

handlers['proposal.new']=async({materialId,chapterId})=>{const material=mById(materialId),chapter=chapterId||material.chapters[0]?.id;await navigate({name:'proposal',materialId,chapterId:chapter,returnLocation:clone(route)});};
handlers['proposal.preview']=async()=>{if(dirty||!form.id)if(!await saveForm())return;const result=await rpc('proposal.preview',{id:form.id});showDialog({title:'确认精确写入内容',body:`<p>前文：${h(result.before)}</p><div class="read-only">${h(result.text)}</div><p>后文：${h(result.after)}</p>${note(result.directWrite?'将检查原文件hash，先生成保护备份，再插入所示文本。':'此格式不直接写回，请导出关联补充文件。',result.directWrite?'':'warn')}`,confirm:result.directWrite?'备份并写入':'导出补充文件',onConfirm:async()=>{if(result.directWrite){await rpc('proposal.write',{id:form.id,previewHash:result.previewHash});dirty=false;toast('新增内容已写入，保护备份已保留。');await navigate({name:'material',id:form.materialId},{discard:true});}else await handlers['proposal.export']();return true;}});};
handlers['proposal.export']=async()=>{if(dirty||!form.id)if(!await saveForm())return;const result=await rpc('proposal.export',{id:form.id});if(!result.cancelled)toast('补充文件已导出为 '+result.name);};
async function dispatch(action,value,element){const fn=action.startsWith('knowledgeWorkflow.')?(value,element)=>knowledgeWorkflow.handle(action,value,element):handlers[action];if(!fn){toast('操作未注册，请返回后重试。',true);return;}const key=action+':'+(typeof value==='object'?JSON.stringify(value):value);if(activeActions.has(key))return;activeActions.add(key);const original=element?.innerHTML,restoreAssetFocus=action.startsWith('assets.')&&element&&document.activeElement===element;if(element){element.disabled=true;element.setAttribute('aria-busy','true');}try{return await fn(value,element);}catch(error){reportError(error);}finally{activeActions.delete(key);if(element?.isConnected){element.disabled=false;element.removeAttribute('aria-busy');if(original&&element.innerHTML.includes('spinner'))element.innerHTML=original;if(restoreAssetFocus&&document.activeElement===document.body)element.focus({preventScroll:true});}updateDirty();}}
document.addEventListener('contextmenu',e=>{const point=e.clientX||e.clientY?{x:e.clientX,y:e.clientY}:undefined;if(openTreeItemActions(e.target,point)){e.preventDefault();return;}const row=e.target.closest?.('[data-topic-row]');if(!row||U.dialogOpen())return;e.preventDefault();dispatch('topic.menu',{id:row.dataset.topicRow,point});});
document.addEventListener('keydown',e=>{
 if(!['ArrowDown','ArrowUp'].includes(e.key)||!e.target.matches?.('[data-action="knowledge.directory.add"],[data-action="connections.task.gradingMode"]'))return;
 e.preventDefault();
 e.target.click();
});
document.addEventListener('click',e=>{const comboButton=e.target.closest('[data-ui="combo"]');if(comboButton&&!comboButton.disabled){U.openMenu(comboButton,setField);return;}const element=e.target.closest('[data-action]');if(!element||element.disabled)return;let value=element.dataset.value;try{if(value?.startsWith('{')||value?.startsWith('['))value=JSON.parse(value);else if(/^-?\d+(\.\d+)?$/.test(value))value=Number(value);}catch{toast('操作参数格式错误。',true);return;}dispatch(element.dataset.action,value,element);});
document.addEventListener('input',e=>{
 const element=e.target;if(element.closest('.dialog')||!element.dataset.field)return;
 const key=element.dataset.field;
 if(key.startsWith('answer.')){updateAnswerInput(element,{composing:e.isComposing});return;}
 if(key.startsWith('imageChat.'))return;
 if(key.startsWith('knowledgeWorkflow.')){knowledgeWorkflow.field(key,element.type==='checkbox'?element.checked:element.value);return;}
 if(key.startsWith('materialUpdate.')){setField(key,element.type==='checkbox'?element.checked:element.value);return;}if(key.startsWith('custom.')||key.startsWith('scene.')){setField(key,element.value);return;}if(assistant.input(key,element.value))return;if(key.startsWith('studio.')){setField(key,element.value);return;}if(!form)return;if(key.startsWith('option.')){const o=form.options.find(o=>o.id===key.slice(7));if(o)o.text=element.value;}else form[key]=element.value;dirty=route.name!=='setup';rememberEditor(element);if(route.name==='plan'){const preview=document.getElementById('plan-preview');if(preview)preview.textContent=planPreview(form);}updateDirty();
});
main.addEventListener('compositionstart',e=>{if(e.target.dataset.field?.startsWith('answer.'))clearTimeout(saveTimer);});
main.addEventListener('compositionend',e=>{if(e.target.dataset.field?.startsWith('answer.'))updateAnswerInput(e.target);});
document.addEventListener('change',e=>{const picker=e.target.closest?.('.asset-color-picker');if(picker&&route.name==='assets'){handlers['assets.color'](picker.value);return;}
const element=e.target;if(!element.closest('.dialog')&&element.dataset.field?.startsWith('materialUpdate.')){setField(element.dataset.field,element.type==='checkbox'?element.checked:element.value);return;}if(element.closest('.dialog')||!form&&route.name!=='batch')return;if(element.dataset.correct){const id=element.dataset.correct;form.correctIds=form.type==='多选'?(element.checked?[...new Set([...form.correctIds,id])]:form.correctIds.filter(x=>x!==id)):[id];dirty=true;updateDirty();return;}if(element.dataset.check){form[element.dataset.check]=element.checked;dirty=true;updateDirty();if(route.name==='reminders'){const preview=document.getElementById('settings-reminder-status');if(preview)preview.textContent=reminderStatus(form);}return;}if(element.dataset.batchItem){const id=element.dataset.batchItem;aux.selectedIds=element.checked?[...new Set([...aux.selectedIds,id])]:aux.selectedIds.filter(x=>x!==id);render();}});
for(const name of ['select','focusout','keyup','mouseup'])document.addEventListener(name,e=>rememberEditor(e.target));
main.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&route.name==='assets'&&assetBatchSelection&&!U.dialogOpen()&&!U.hasMenu()){
  e.preventDefault();
  dispatch('assets.batchToggle');
  return;
 }
 if(e.key==='Escape'&&route.name==='assets'&&route.category==='home'&&route.assetId&&!U.dialogOpen()&&!U.hasMenu()){
  e.preventDefault();
  dispatch('assets.closePreview');
  return;
 }
 if(e.key!=='Enter'||e.target.id!=='asset-library-query'||e.isComposing||e.keyCode===229)return;
 e.preventDefault();
 dispatch('assets.search');
});
main.addEventListener('search',e=>{
 if(e.target.id==='asset-library-query'&&!e.target.value&&route.q)dispatch('assets.clear');
},true);
main.addEventListener('keydown',event=>{
 const action=event.target.dataset?.localSearch;
 if(!action||event.key!=='Enter'||event.isComposing||event.keyCode===229)return;
 event.preventDefault();
 dispatch(action);
});
main.addEventListener('keydown',event=>{
 if(event.defaultPrevented||U.hasMenu()||U.dialogOpen())return;
 const tab=event.target.closest('[data-question-detail-tab]');
 if(tab&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
  const tabs=[...tab.closest('[role="tablist"]').querySelectorAll('[data-question-detail-tab]:not(:disabled)')];
  const current=tabs.indexOf(tab),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:
   (current+(event.key==='ArrowRight'?1:tabs.length-1))%tabs.length;
  event.preventDefault();
  tabs[next]?.click();
  return;
 }
 const dialog=event.target.closest('.question-edit-dialog');
 if(!dialog)return;
 if(event.key==='Escape'&&!event.isComposing){
  event.preventDefault();event.stopPropagation();dispatch('question.detail.edit.close');return;
 }
 if(event.key!=='Tab')return;
 const controls=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"]')]
  .filter(control=>control.tabIndex>=0&&control.getClientRects().length);
 if(event.shiftKey&&event.target===controls[0]){
  event.preventDefault();controls.at(-1)?.focus();
 }else if(!event.shiftKey&&event.target===controls.at(-1)){
  event.preventDefault();controls[0]?.focus();
 }
});
document.addEventListener('keydown',e=>{const contextKey=e.key==='ContextMenu'||e.shiftKey&&e.key==='F10';if(contextKey&&openTreeItemActions(e.target)){e.preventDefault();return;}const topicRow=e.target.closest?.('[data-topic-row]');if(topicRow&&contextKey){e.preventDefault();dispatch('topic.menu',{id:topicRow.dataset.topicRow});return;}const comboButton=e.target.closest?.('[data-ui="combo"]');if(comboButton&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();U.openMenu(comboButton,setField);}if(e.key==='Escape'&&U.hasMenu()){e.preventDefault();U.closeMenu();}if(e.ctrlKey&&e.key==='Enter'&&['assistant.text','assistant.problem'].includes(e.target.dataset.field)){e.preventDefault();dispatch('assistant.send','',e.target.closest('aside').querySelector('[data-action="assistant.send"]'));}if(e.key==='Enter'&&e.target.id==='global-search'&&e.target.value.trim())navigate({name:'search',query:e.target.value.trim(),returnLocation:clone(route.name==='search'?route.returnLocation||{name:'home'}:route)}).catch(reportError);if(e.key==='Enter'&&e.target.id==='galaxy-query')handlers['galaxy.search']();if(e.key==='Escape'&&route.name==='map'&&!U.dialogOpen()&&route.fullscreen)handlers['galaxy.fullscreen'](false);});
api.onCloseRequest(()=>showDialog({title:'还有尚未保存的内容',body:'<p>保存成功后再关闭，或明确放弃当前输入。</p>',confirm:'保存并关闭',cancel:'继续编辑',onConfirm:async()=>{await assistant.flush();await flushCustom();await flushAnswers();if(dirty&&!await saveForm())return false;if(assetDraftIsDirty()&&!await saveAssetDraft())return false;await api.window('force-close');return true;},secondary:{label:'放弃并关闭',danger:true,onClick:async()=>{dirty=false;pendingAnswers.clear();clearAssetDraft();await api.window('force-close');return true;}}}));
const launchParams=new URLSearchParams(location.search);
let showTodayOnStart=launchParams.get('today-review')==='1',startupReviewTopic=launchParams.get('review-topic'),reviewLaunchPending=false;
function openDesktopRoute(target){
 if(target?.name!=='home'||!target.todayReviewTopic)return navigate(target);
 if(reviewLaunchPending)return false;
 if(capabilities.demo){toast('请在正式资料库打开今日复习。');return false;}
 if(U.dialogOpen()){toast('请先处理当前窗口，再打开今日复习。');return false;}
 reviewLaunchPending=true;
 return navigate(target).finally(()=>{reviewLaunchPending=false;});
}
api.onNavigate(target=>{
 if(!state&&target?.name==='home'){showTodayOnStart=true;startupReviewTopic=target.todayReviewTopic;return;}
 Promise.resolve(openDesktopRoute(target)).catch(reportError);
});
let pendingRevision=-1,reviewDateChanged=false,runtimeChanged=false;
api.onChange(event=>{
 if(['galaxy.view.save','terms.sync'].includes(event?.action))return;
 if(Number.isSafeInteger(event?.revision)){
  if(event.revision<=revisionSeen)return;
  pendingRevision=Math.max(pendingRevision,event.revision);
 }else if(event?.action==='review.dayChanged')reviewDateChanged=true;
 else runtimeChanged=true;
 clearTimeout(backgroundTimer);
 backgroundTimer=setTimeout(async()=>{
  const previous=revisionSeen,dayChanged=reviewDateChanged,runtime=runtimeChanged,revision=pendingRevision;
  pendingRevision=-1;reviewDateChanged=false;runtimeChanged=false;
  if(revision<=previous&&!dayChanged&&!runtime)return;
  try{
   await rpc('state.get',{}, {reuseState:!dayChanged&&!runtime});
   const needsRender=state.revision!==previous||dayChanged&&['home','report'].includes(route.name)||runtime&&route.name==='backup';
   if(needsRender&&(!dirty||route.name==='map'&&route.view==='palette')&&!assetDraftIsDirty()&&!assetSaving&&!U.dialogOpen()&&!U.hasMenu()&&!pendingAnswers.size){
    if(['terms','report','search','usage','map','materialUpdate'].includes(route.name)||
      route.name==='material'&&aux.wordOrganizer&&!route.wordHistory&&aux.organizerVersion!==mById(route.id)?.version)await loadContext();
    else render();
   }
  }catch(error){reportError(error);}
 },120);
});
window.addEventListener('beforeunload',e=>{if((dirty||customUnsaved||customSaving||pendingAnswers.size||assistant.isDirty()||assetDraftIsDirty())&&!capabilities.desktop){e.preventDefault();e.returnValue='';}});
async function start(){try{U.setIcons(await fetch('assets/icons.json').then(r=>r.json()));document.getElementById('search-icon').innerHTML=icon('Search');const {version}=await rpc('state.get');appVersion=version;document.title=`${APP_NAME} ${version}`;const currentStartupScope={name:'map',view:'domain',fieldId:'engineering',domain:'半导体'};if(!showTodayOnStart&&!state.closedRound&&graphConfig({state:orbitSceneState(state),route:currentStartupScope}).nodes.length)route={name:'map'};initializeForm();if(!showTodayOnStart||!startupReviewTopic||!await openDesktopRoute({name:'home',todayReviewTopic:startupReviewTopic}))render(true);if(!window.zhifu)setInterval(async()=>{if(document.hidden||dirty&&!(route.name==='map'&&route.view==='palette')||U.dialogOpen()||U.hasMenu()||pendingAnswers.size)return;try{const revision=state.revision;await rpc('state.get');if(state.revision!==revision){await loadContext();render();}pollErrorShown=false;}catch(error){if(!pollErrorShown){pollErrorShown=true;toast('本地服务暂时无法连接；当前输入保留。'+error.message,true);}}},1500);}catch(error){main.innerHTML='<div class="error-box"><h1>'+h(APP_NAME)+' 启动未完成</h1><p>'+h(error.message)+'</p></div>';}}
start();

document.addEventListener('change',e=>{if(e.target.dataset.field?.startsWith('scene.')&&!e.target.closest('.dialog'))render();});

document.addEventListener('change',e=>{if(e.target.dataset.galaxyAll){const key={nodes:'data-galaxy-node',relations:'data-galaxy-relation',questions:'data-galaxy-question'}[e.target.dataset.galaxyAll];for(const box of main.querySelectorAll('['+key+']'))box.checked=e.target.checked;}});

async function openMaterialImport({topic=route.topic,newTopicName,firstImport=false}={}){
 const sourceRoute=route,origin=clone(route),result=await rpc('galaxy.import',{topic,...(firstImport?{firstImport,newTopicName}:{})});
 if(route!==sourceRoute){
  if(result.batchId)await rpc('material.preview.abandon',{batchId:result.batchId});
  return false;
 }
 if(result.cancelled)return false;
 await navigate({name:'batch',id:result.batchId,returnLocation:origin,...(firstImport?{firstImport:true,autoAnalyze:false}:{mapWorkspace:true})});
 return true;
}
handlers['galaxy.import']=()=>openMaterialImport();
handlers['galaxy.analyze']=materialId=>{
 const material=mById(materialId);
 if(!material)throw Error('资料不存在');
 const destination=fromMap(route,{name:'map',topic:material.topic,materialId,view:'tasks'});
 if(state.jobs.some(j=>j.kind==='knowledge'&&j.materialId===materialId&&j.sourceHash===material.hash))return navigate(destination);
 return showTextRequestDialog('summary',{
  title:'分析资料',body:'<p>'+h(material.name)+'</p>',confirm:'开始分析',
  onConfirm:async(_layer,requestOptions)=>{
   await rpc('galaxy.analyze',{materialId,questions:true,requestOptions});
   await navigate(destination);
   return true;
  }
 });
};
handlers['question.material.expand']=()=>showDialog({title:aux.questionMaterial?.title||'本题材料',body:questionMaterialHtml(aux.questionMaterial),cancel:'',confirm:'关闭',onConfirm:()=>true});
handlers['question.material.reveal']=async()=>{const q=context().question;const result=await rpc('question.material',{sessionId:route.sessionId,questionId:q.id,reveal:true});aux.questionMaterial=result.material;render();};
handlers['galaxy.materialQuestion']=materialId=>{
 const material=mById(materialId),last=state.jobs.filter(j=>j.kind==='knowledge'&&j.materialId===materialId&&j.sourceHash===material?.hash).at(-1);
 if(!last)throw Error('请先核对并采用本资料知识');
 return showTextRequestDialog('questions',{
  title:'补充材料题',body:'<p>'+h(material.name)+'</p>',confirm:'开始出题',
  onConfirm:async(_layer,requestOptions)=>{
   await rpc('knowledge.questions',{materialId,analysisKey:last.analysisKey,adoptedOnly:true,materialOnly:true,requestOptions});
   toast('材料题任务已安排，完成后请审核题前视图与完整依据。');
   return true;
  },onClose:()=>render()
 });
};
handlers['galaxy.resume']=materialId=>{
 const material=mById(materialId);
 if(!material)throw Error('资料不存在');
 const latest=state.jobs.filter(j=>j.kind==='knowledge'&&j.materialId===materialId&&j.sourceHash===material.hash).at(-1);
 const parts=latest?[...new Map(state.jobs.filter(j=>j.kind==='knowledge'&&j.analysisKey===latest.analysisKey).map(j=>[j.part,j])).values()]:[];
 const recover=parts.some(j=>j.status==='needsReview'&&['OUTPUT_LIMIT','MODEL_SCHEMA'].includes(j.error?.code));
 const enrich=latest?.organizationRequired&&parts.length===latest.parts&&parts.every(j=>j.status==='succeeded');
 return showTextRequestDialog('summary',{
  title:'继续分析',body:'<p>'+h(material.name)+'</p>',confirm:'继续分析',
  onConfirm:async(_layer,requestOptions)=>{
   if(recover){
    await rpc('knowledge.recover',{materialId,requestOptions});
    toast('已复用有效结果，仅继续未完成部分。');
   }else if(enrich){
    await rpc('galaxy.enrich',{materialId,requestOptions});
   }else{
    await rpc('galaxy.analyze',{materialId,questions:true,requestOptions});
   }
   return true;
  },onClose:()=>render()
 });
};
handlers['galaxy.closeSummary']=()=>navigate({...route,nodeId:undefined,summary:false});
handlers['galaxy.reset']=()=>resetGalaxy();

handlers['galaxy.fullscreen']=value=>navigate({...route,fullscreen:value===true||value==='true'});
handlers['galaxy.search.toggle']=()=>navigate({...route,search:!route.search});
handlers['galaxy.search']=()=>navigate({...route,search:true,query:document.getElementById('galaxy-query')?.value||''});
handlers['galaxy.search.clear']=()=>navigate({...route,query:'',search:true});
handlers['galaxy.adopt']=async materialId=>{
 const nodeIds=[...main.querySelectorAll('[data-galaxy-node]:checked')].map(e=>e.dataset.galaxyNode),relationIds=[...main.querySelectorAll('[data-galaxy-relation]:checked')].map(e=>e.dataset.galaxyRelation);if(!nodeIds.length)throw Error('请先勾选已经核对的知识');
 const fieldId=document.getElementById('galaxy-review-field')?.value,domain=document.getElementById('galaxy-review-domain')?.value;let adoptedResult=null;const reviewOrigin=clone(route);
 showTextRequestDialog('questions',{title:'采用已核对内容',body:`<p>将采用${nodeIds.length}条知识和${relationIds.length}条已勾选关系；未勾选项继续保留待审。</p><p>若导入计划包含出题，将按所选模型生成待审核题目。</p>`,confirm:'已核对，采用并继续',onConfirm:async(_layer,requestOptions)=>{const result=await rpc('galaxy.adopt',{materialId,nodeIds,relationIds,fieldId,domain,reviewed:true,requestOptions});adoptedResult=result;galaxyReviewDrafts.delete(materialId);toast('已采用'+result.adopted+'条知识、'+result.relations+'条关系。'+(result.questions?'题目任务已安排。':''));return true;},onClose:()=>{if(adoptedResult)navigate(fromMap(reviewOrigin,{name:'map',topic:mById(materialId)?.topic,materialId,view:'tasks'})).catch(reportError);else render();}});
};
handlers['galaxy.relation']=async id=>{const result=await rpc('galaxy.relation.source',{id});showDialog({title:'关系依据 · '+(state.galaxy.relationTypes[result.relation.type]||''),body:'<p>'+scienceHtml(relationExplanation(result.relation))+'</p>'+result.evidence.map(e=>'<article><strong>'+h(e.materialName)+' · '+h(e.chapterTitle)+'</strong><p>'+h(e.text)+'</p>'+b('打开原文','galaxy.openSource',fromMap(route,{name:'reader',id:e.materialId,chapterId:e.chapterId,paragraphIndex:e.paragraphIndex}))+'</article>').join('')+(!result.evidence.length?note('来源已变化，不能确认此关联。','warn'):''),confirm:'已查看依据',onConfirm:()=>true});};
handlers['galaxy.questions']=materialId=>{
 const material=mById(materialId)||state.materials.find(m=>(!route.topic||m.topic===route.topic)&&state.galaxy.nodes.some(n=>n.materialId===m.id&&n.adopted));
 const analysis=state.jobs.filter(j=>j.kind==='knowledge'&&j.materialId===material?.id&&j.sourceHash===material?.hash&&j.materialVersion===material?.version&&j.topic===material?.topic).at(-1);
 if(!material||!analysis)throw Error('请先核对并采用本资料知识');
 return showTextRequestDialog('questions',{
  title:'生成待审核题目',body:'<p>'+h(material.name)+'</p>',confirm:'开始出题',
  onConfirm:async(_layer,requestOptions)=>{
   await rpc('knowledge.questions',{materialId:material.id,analysisKey:analysis.analysisKey,adoptedOnly:true,requestOptions});
   await navigate(fromMap(route,{name:'map',topic:material.topic,materialId:material.id,view:'tasks'}));
   return true;
  }
 });
};
handlers['galaxy.questions.approve']=async()=>{const ids=[...main.querySelectorAll('[data-galaxy-question]:checked')].map(e=>e.dataset.galaxyQuestion);if(!ids.length)throw Error('请勾选已经逐题核对的题目');const items=ids.map(id=>({id,version:qById(id).version}));showDialog({title:'通过已核对题目',body:'<p>确认已核对这'+items.length+'道题的题干、选项、答案、解析和原文依据。通过后可用于练习。</p>',confirm:'确认通过',onConfirm:async()=>{const result=await rpc('galaxy.questions.review',{items,reviewed:true});aux.approvedQuestionIds=ids;toast('已审核通过'+result.approved+'道题。');return true;},onClose:()=>render()});};
handlers['galaxy.practice']=async()=>{const ids=scopeQuestions(state,route).filter(q=>q.status==='approved').map(q=>q.id);if(!ids.length)throw Error('当前范围暂无已审核题目');await assistant.flush();const count=Number(document.getElementById('galaxy-practice-count')?.value||ids.length),origin=clone(route),result=await rpc('session.start',{types:TYPES,topic:route.topic,questionIds:ids,count,mode:'practice',gradingMode:document.getElementById('galaxy-grading-mode')?.value||'on-finish'});await navigate({name:'answer',sessionId:result.id,returnLocation:origin});};

handlers['galaxy.openSource']=async target=>{closeDialog();await navigate(target);};

handlers['galaxy.session.grade']=sessionId=>showTextRequestDialog('grading',{
 title:'批阅本轮待评回答',confirm:'开始批阅',
 onConfirm:async(_layer,requestOptions)=>{
  const result=await rpc('galaxy.session.grade',{sessionId,requestOptions});
  toast(result.jobIds.length?'已发起'+result.jobIds.length+'份回答的API批阅。':'没有等待手动发起的批阅任务。');
  return true;
 },onClose:()=>render()
});

handlers['galaxy.round.edit']=value=>{const job=state.jobs.find(j=>j.id===value.jobId),item=job?.result?.items.find(x=>x.id===value.questionId);if(!item)throw Error('讲评条目不存在');showDialog({title:'校对学习建议 · '+U.questionCode(item),body:'<p>'+h(item.title)+'</p>'+field('学习建议','round-feedback',item.feedback,{area:true,attrs:'maxlength="5000"'})+note('只修改学习建议；固定题目版本、判分、批阅结果和题数不受影响。原AI建议保留在记录中。'),confirm:'保存校对',onConfirm:async layer=>{await rpc('galaxy.round.edit',{id:job.id,questionId:item.id,expectedFeedback:item.feedback,feedback:dialogValue(layer,'round-feedback')});return true;},onClose:()=>render()});};

handlers['palette.open']=async key=>{if(dirty&&!await confirmLeave())return;const t=[...state.galaxy.fields,...state.galaxy.subjects].find(t=>t.key===key);if(!t)throw Error('对象已变化');form={...clone(t),targetKey:t.key,description:'',custom:false};dirty=false;render();};
handlers['palette.close']=async()=>{if(dirty&&!await confirmLeave())return;form=null;dirty=false;render();};
handlers['palette.asset']=asset=>{form.asset=asset;form.scene=null;delete form.jobId;dirty=true;render();};
handlers['palette.color']=color=>{form.color=color;dirty=true;render();};
handlers['palette.custom']=()=>{form.custom=!form.custom;render();};
handlers['palette.candidate']=v=>{const j=state.jobs.find(j=>j.id===v.jobId);if(j?.targetKey!==form.targetKey||!j.result?.scenes[v.index])throw Error('候选不属于本对象');form.scene=clone(j.result.scenes[v.index]);form.asset=null;form.jobId=j.id;dirty=true;render();};
document.addEventListener('change',e=>{if(route.name==='map'&&route.view==='palette'&&e.target.dataset.field==='color')render();});

handlers['figure.open']=(_value,button)=>{const image=button?.querySelector('img');if(!image||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image.getAttribute('src')||''))return;showDialog({title:button.dataset.caption||'原文插图',body:'<img class="figure-enlarged" src="'+h(image.getAttribute('src'))+'" alt="'+h(image.alt)+'">',wide:true,confirm:'关闭',cancel:'',onConfirm:()=>true});};

// Recompute only list capacity, never source data, when a window or the assistant changes home width.
let homeCapacityTimer;const homeCapacityObserver=new ResizeObserver(()=>{if(!state||route.name!=='home')return;const size=main.clientWidth<950?2:4;if(main.dataset.homeProgressSize===String(size))return;clearTimeout(homeCapacityTimer);homeCapacityTimer=setTimeout(()=>{if(!state||route.name!=='home'||U.dialogOpen())return;const scroll=main.scrollTop;render();main.scrollTo({top:scroll,behavior:'instant'});},60);});homeCapacityObserver.observe(main);
