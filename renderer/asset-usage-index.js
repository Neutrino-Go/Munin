/**
 * Read-only business-binding index over public state. Rebuilt on every catalog render,
 * so a new state.revision (also a replaced state with the same revision) cannot go stale.
 * Scene elements are deliberately NEVER traversed. Group icon inference is not a binding.
 */
import {TOPIC_ICONS} from './config.js';
import {homeTopicArtwork} from './home-topic-art.js';
import {activeTopicOptions} from './topic-scope.js';
import {FIELD_DEFAULTS,domainAssetId,subjectAssetId,topicAssetId,appearanceFor,activeIconImage,iconImageAssetId} from './asset-ref.js';
import {HIERARCHY_ICON_TARGETS} from './knowledge-group-icon.js';

export function buildAssetUsageIndex(state={}){
 const byAsset=new Map(),seen=new Map();
 const add=(assetId,module,label,route,binding)=>{
  if(!assetId)return;
  const usage={module,label,route,binding},key=JSON.stringify([module,route,binding]);
  if(!seen.has(assetId)){seen.set(assetId,new Set());byAsset.set(assetId,[]);}
  if(seen.get(assetId).has(key))return;
  seen.get(assetId).add(key);byAsset.get(assetId).push(usage);
 };
 const topics=[...new Map(activeTopicOptions(state).filter(t=>Object.hasOwn(state.knowledge||{},t.id)).map(t=>[t.id,t])).values()];
 for(const {id:topic,name} of topics){
  const active=state.topicIcons?.[topic]?.active;
  const image=activeIconImage(state,'topic:'+topic);
  const id=image?iconImageAssetId(image.id):topicAssetId(topic,active,state.topicIconDefaults?.[topic]||TOPIC_ICONS[topic]||'TopicGeneric');
  const label=(state.knowledge?.[topic]||name||topic)+' · 主题图标';
  const binding=image?'iconImageBindings:topic:'+topic:'topicIcons:'+topic;
  add(id,'知识地图',label,{name:'map',topic},binding);
  add(id,'题库',label,{name:'questions',topic},binding);
  // Learning report scope selector renders the same topicIcon binding.
  add(id,'学习报告',label,{name:'report',topic},binding);
  const art=homeTopicArtwork(state,topic);
  if(art.kind!=='none'){
   const coverId=state.topicCovers?.[topic]?.activeId;
   const assetId=art.kind==='custom'?'home-cover:'+coverId:'home-approved:'+topic;
   const original=art.kind==='custom'&&state.covers?.find(cover=>cover.id===coverId)?.copiedFromAssetId;
   for(const id of new Set([assetId,original])){
    add(id,'今日复习',(state.knowledge?.[topic]||topic)+' · 首页主题图片',{name:'home',topic},'topicCovers:'+topic);
   }
  }
 }
 const fields=state.galaxy?.fields?.length?state.galaxy.fields:FIELD_DEFAULTS;
 for(const raw of fields){
  const f=appearanceFor(state,raw,'field');
  const key=f.key||'field:'+f.id,image=activeIconImage(state,key);
  const id=image?iconImageAssetId(image.id):domainAssetId(raw);
  const label=(f.name||f.id)+' · 领域图标',binding=(image?'iconImageBindings:':'galaxy.appearances:')+key;
  add(id,'知识地图',label,{name:'map',view:'domain',fieldId:f.id},binding);
  if(image)add(id,'题库',label,{name:'questions',fieldId:f.id},binding);
 }
 for(const raw of state.galaxy?.subjects||[]){
  const s=appearanceFor(state,raw,'subject');
  const image=activeIconImage(state,s.key),id=image?iconImageAssetId(image.id):subjectAssetId(raw);
  const label=(s.fieldName?s.fieldName+' · ':'')+(s.name||'学科')+' · 学科图标';
  const binding=(image?'iconImageBindings:':'galaxy.appearances:')+s.key;
  add(id,'知识地图',label,{name:'map',view:'domain',fieldId:s.fieldId,domain:s.name},binding);
  if(image)add(id,'题库',label,{name:'questions',fieldId:s.fieldId,domain:s.name},binding);
 }
 for(const target of HIERARCHY_ICON_TARGETS){
  const image=activeIconImage(state,target.key);
  if(!image)continue;
  const id=iconImageAssetId(image.id),binding='iconImageBindings:'+target.key;
  add(id,'知识地图',target.name,{name:'map'},binding);
  add(id,'题库',target.name,{name:'questions'},binding);
 }
 const usagesFor=assetId=>byAsset.get(assetId)||[];
 return {revision:state.revision??null,byAsset,usagesFor,
  isInUse:assetId=>usagesFor(assetId).length>0,
  appliedSummary:assetId=>[...new Set(usagesFor(assetId).map(u=>u.module))].join('、')};
}
