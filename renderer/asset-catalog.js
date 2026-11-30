/**
 * Scheme A stage-3 AssetRef catalog and usage projection.
 * Registers existing packaged/state sources as library entries; write path goes through draft+legacy RPC adapters.
 */
import {icon,h} from './ui.js';
import {iconLibrary,candidateIcon,topicAsset} from './topic-icons.js';
import {HOME_TOPIC_ART} from './home-topic-art.js';
import {APP_NAME,TOPIC_ICONS} from './config.js';
import {activeTopicOptions} from './topic-scope.js';
import {buildAssetUsageIndex} from './asset-usage-index.js';
import {HIERARCHY_ICON_TARGETS} from './knowledge-group-icon.js';
import {FIELD_DEFAULTS,normalizeAssetRef,domainAssetId,subjectAssetId,topicAssetId,subjectDefaultAsset,appearanceFor,defaultAssetRef,activeIconImage,iconImageSource,iconImageAssetId} from './asset-ref.js';

export const ASSET_CATEGORY_TREE=Object.freeze([
 {id:'knowledge',label:'知识体系',children:[
  {id:'domain',label:'领域图标'},
  {id:'subject',label:'学科图标'},
  {id:'topic',label:'主题图标'},
  {id:'hierarchy',label:'层级图标'}
 ]},
 {id:'interface',label:'界面图片',children:[
  {id:'home',label:'首页图片'}
 ]},
 {id:'system',label:'系统标识',children:[
  {id:'model',label:'模型标识'},
  {id:'app',label:'应用标识'}
 ]}
]);

export const ASSET_LEAF_IDS=ASSET_CATEGORY_TREE.flatMap(g=>g.children.map(c=>c.id));

const PROVIDER_BRANDS=[
 {id:'DeepSeek',asset:'deepseek.ico',label:'DeepSeek'},
 {id:'OpenAI',asset:'openai.png',label:'OpenAI'},
 {id:'Anthropic',asset:'anthropic.png',label:'Claude'},
 {id:'Kimi',asset:'kimi.png',label:'Kimi'},
 {id:'GLM',asset:'glm.png',label:'GLM'},
 {id:'Google Gemini',asset:'gemini.png',label:'Gemini'}
];

const LEGACY_APP_MARKS=[
 {id:'brand',name:'应用品牌标',src:'assets/brand.png',kind:'bitmap',colorable:false},
 {id:'app-ico',name:'应用图标',src:'assets/app.ico',kind:'bitmap',colorable:false},
 {id:'tray',name:'托盘图标',src:'assets/tray.png',kind:'bitmap',colorable:false}
];

const FIELD_COLORS=Object.freeze(Object.fromEntries([
 ['science','#5c7fc2'],['information','#3c97ad'],['engineering','#654aff'],['health','#4e9f86'],
 ['agriculture','#8f9f55'],['social','#c18d59'],['business','#ad9653'],['humanities','#af77a2'],
 ['education','#7d6cc2'],['services','#d9ab3d']
]));

const entry=normalizeAssetRef;
const maskAssets=['ComputingLoop','BusinessBalance','HumanitiesVoice'];
const assetKind=asset=>maskAssets.includes(asset)?'mask':'svg';

export function topicBindings(state,asset){
 return activeTopicOptions(state).filter(({id})=>Object.hasOwn(state.knowledge||{},id)&&!activeIconImage(state,'topic:'+id)&&!state.topicIcons?.[id]?.active?.scene&&topicAsset(state,id)===asset)
  .map(({id})=>({topic:id,version:state.topicIcons?.[id]?.version||0}));
}

function topicIconTarget(state,key){
 return {scope:'topic',key,name:state.knowledge[key]};
}

function topicAssetTargets(state,asset){
 return activeTopicOptions(state).filter(({id})=>Object.hasOwn(state.knowledge||{},id)&&topicAsset(state,id)===asset)
  .map(({id})=>topicIconTarget(state,id));
}

function imageIconEntries(state){
 const fields=state.galaxy?.fields?.length?state.galaxy.fields:FIELD_DEFAULTS;
 const targets=new Map();
 for(const item of fields){
  const key=item.key||'field:'+item.id;
  targets.set(key,{scope:'field',key,name:item.name});
 }
 for(const item of state.galaxy?.subjects||[])targets.set(item.key,{scope:'subject',key:item.key,name:item.name});
 for(const key of Object.keys(state.knowledge||{}))targets.set('topic:'+key,topicIconTarget(state,key));
 for(const target of HIERARCHY_ICON_TARGETS)targets.set(target.targetKey,target);
 const categoryFor={field:'domain',subject:'subject',topic:'topic',hierarchy:'hierarchy'};
 const byCategory={domain:[],subject:[],topic:[],hierarchy:[]};
 for(const image of state.iconImages||[]){
  const src=iconImageSource(image),iconTarget=targets.get(image.targetKey);
  if(!src||!iconTarget)continue;
  const category=categoryFor[iconTarget.scope];
  byCategory[category].push(entry({
   id:iconImageAssetId(image.id),category,name:image.name||iconTarget.name,kind:'bitmap',src,
   iconTarget,providerLabel:image.providerLabel,model:image.model,canNormalize:image.canNormalize,
   source:{type:'state',collection:'iconImages',key:image.id,targetKey:image.targetKey,
    ...(iconTarget.scope==='topic'?{topic:iconTarget.key}:{})}
  }));
 }
 return byCategory;
}

const coverSrc=topic=>Object.hasOwn(HOME_TOPIC_ART,topic)?'assets/topic-heroes/'+HOME_TOPIC_ART[topic]:null;

function svgPreview(asset,cls=''){
 try{return icon(asset,cls)||'<span class=asset-broken role=img aria-label=图标不可用>缺图</span>';}
 catch{return '<span class=asset-broken role=img aria-label=图标不可用>缺图</span>';}
}

function imgPreview(src,alt){
 if(!src)return '<span class=asset-broken role=img aria-label=图片不可用>缺图</span>';
 return '<img class=asset-media src="'+h(src)+'" alt="'+h(alt||'')+'" loading=lazy decoding=async>';
}

function withColor(item,html){
 if(!item?.colorable||!item.color||item.kind==='bitmap')return html;
 return '<span class="asset-colorize" style="color:'+h(item.color)+'">'+html+'</span>';
}

export function assetPreviewHtml(item,{cls=''}={}){
 if(!item)return '<span class=asset-broken role=img aria-label=缺图>缺图</span>';
 if(item.neutral)return '<span class=asset-broken role=img aria-label=通用浅色背景>通用浅色背景</span>';
 if(item.kind==='scene'){
  const scene=item.scene
   ?(['domain','subject'].includes(item.category)&&item.color?{...item.scene,style:{...(item.scene.style||{}),color:item.color,followTheme:false}}:item.scene)
   :null;
  return candidateIcon(scene?{scene}:item.candidate);
 }
 if(item.asset)return withColor(item,svgPreview(item.asset,cls));
 if(item.src)return imgPreview(item.src,item.name);
 return '<span class=asset-broken role=img aria-label=缺图>缺图</span>';
}

function domainEntries(state){
 const fields=state.galaxy?.fields?.length?state.galaxy.fields:FIELD_DEFAULTS;
 return fields.map(raw=>{
  const f=appearanceFor(state,raw,'field'),fallback=FIELD_DEFAULTS.find(x=>x.id===f.id)?.asset||'Atom';
  const asset=f.scene?null:f.asset||fallback;
  const color=(f.color||FIELD_COLORS[f.id]||'#654aff').toLowerCase();
  const defaultColor=FIELD_COLORS[f.id]||'#654aff';
  const key=f.key||'field:'+f.id;
  return entry({id:domainAssetId(raw),category:'domain',name:f.name||f.id,
   kind:f.scene?'scene':assetKind(asset),
   colorable:true,color,asset,scene:f.scene,defaultRef:defaultAssetRef(fallback),
   restorePreview:{asset:fallback,color:defaultColor,kind:assetKind(fallback)},
   observed:{version:f.version||0},
   iconTarget:{scope:'field',key,name:f.name||f.id},
   source:{type:'state',collection:'galaxy.appearances',key}});
 });
}

function subjectEntries(state){
 const subjects=state.galaxy?.subjects||[];
 if(subjects.length)return subjects.map(raw=>{
  const s=appearanceFor(state,raw,'subject'),fallback=subjectDefaultAsset(s);
  const color=(s.color||FIELD_COLORS[s.fieldId]||'#654aff').toLowerCase();
  const field=state.galaxy?.fields?.find(item=>item.id===s.fieldId);
  const defaultColor=(field?.color||FIELD_COLORS[s.fieldId]||'#654aff').toLowerCase();
  return entry({id:subjectAssetId(raw),category:'subject',name:s.name||s.fieldName||'学科',
   kind:s.scene?'scene':assetKind(s.asset||fallback),colorable:true,color,asset:s.scene?null:s.asset||fallback,scene:s.scene,
   restorePreview:{asset:fallback,color:defaultColor,kind:assetKind(fallback)},
   observed:{version:s.version||0},
   iconTarget:{scope:'subject',key:s.key,name:s.name},
   defaultRef:defaultAssetRef(fallback),source:{type:'state',collection:'galaxy.appearances',key:s.key}});
 });
 // Browse-only examples are not actual subject bindings.
 return [
  {id:'Cpu',name:'通用学科',asset:'Cpu'},
  {id:'BrainCircuit',name:'人工智能',asset:'BrainCircuit'},
  {id:'Bot',name:'机器人',asset:'Bot'},
  {id:'Network',name:'网络与信息',asset:'Network'}
 ].map(s=>entry({id:'subject:'+s.id,category:'subject',name:s.name,kind:'svg',colorable:true,color:'#654aff',asset:s.asset,source:{type:'example'}}));
}

function topicEntries(state){
 const seen=new Set(),list=[];
 const addAsset=(asset,name,source)=>{
  if(!asset||seen.has('topic:'+asset))return;
  seen.add('topic:'+asset);
  const label=state.iconLabels?.[asset]||name||asset;
  const iconTargets=topicAssetTargets(state,asset);
  list.push(entry({id:'topic:'+asset,category:'topic',name:label,kind:'svg',colorable:true,color:'#654aff',asset,
   iconTargets,...(iconTargets.length===1?{iconTarget:iconTargets[0]}:{}),
   observed:{label:state.iconLabels?.[asset]||'',bindings:topicBindings(state,asset)},
   source:source||{type:'packaged',collection:'topic-icons'},defaultRef:defaultAssetRef(asset)}));
 };
 for(const item of iconLibrary(state))addAsset(item.asset,item.label);
 for(const [topic,asset] of Object.entries(TOPIC_ICONS||{}))addAsset(asset,state.knowledge?.[topic]);
 for(const [topic,asset] of Object.entries(state.topicIconDefaults||{}))addAsset(asset,state.knowledge?.[topic],{type:'state',collection:'topicIconDefaults',key:topic});
 for(const topic of Object.keys(state.knowledge||{})){
  const selection=state.topicIcons?.[topic],active=selection?.active;
  if(!active){addAsset(topicAsset(state,topic),state.knowledge?.[topic]);continue;}
  const id=topicAssetId(topic,active);
  if(!active.scene&&active.asset){addAsset(active.asset,active.label||active.asset,{type:'state',collection:'topicIcons',key:topic});continue;}
  if(seen.has(id))continue;
  seen.add(id);
  const color=(active.scene?.style?.color||'#654aff').toLowerCase();
  const fallback=state.topicIconDefaults?.[topic]||TOPIC_ICONS[topic]||'TopicGeneric';
  const previous=selection.previous,previousAsset=previous?previous.asset||null:fallback;
  const restorePreview=selection.canRevert?{
   asset:previousAsset,color:previous?.scene?.style?.color||'#654aff',kind:previousAsset?'svg':'scene',
   scene:previous?.scene||null,candidate:previous||null
  }:null;
  list.push(entry({id,category:'topic',name:state.knowledge?.[topic]||active.label||'主题构图',
   kind:'scene',colorable:!!active.scene,color,scene:active.scene||null,candidate:active,restorePreview,
   iconTarget:topicIconTarget(state,topic),
   observed:{version:selection.version||0,name:state.knowledge?.[topic]},
   source:{type:'state',collection:'topicIcons',key:topic},
   defaultRef:defaultAssetRef(fallback)}));
 }
 return list;
}

function hierarchyEntries(){
 return HIERARCHY_ICON_TARGETS.map(item=>entry({
  id:item.targetKey,
  category:'hierarchy',
  name:item.name,
  kind:'svg',
  colorable:true,
  color:'#654aff',
  asset:item.asset,
  iconTarget:item
 }));
}

function homeEntries(state){
 const list=[];
 const seen=new Set();
 const coverMetadata=(topic,coverId)=>{
  const binding=state.topicCovers?.[topic],activeId=binding?.activeId||'approved',previousId=binding?.previousId||null;
  const previous=(state.covers||[]).find(cover=>cover.topic===topic&&cover.id===previousId);
  return {
   editable:Object.hasOwn(state.knowledge||{},topic),
   observed:{activeId,previousId,version:binding?.version||0},
   adoptCoverId:coverId&&coverId!==activeId?coverId:null,
   restorePreview:previousId&&(previous||previousId==='approved')?{
    kind:'bitmap',src:previous?.url||coverSrc(topic),name:previous?.name||state.knowledge?.[topic],
    neutral:previousId==='approved'&&!coverSrc(topic)
   }:null
  };
 };
 for(const [topicId,file] of Object.entries(HOME_TOPIC_ART)){
  const name=state.knowledge?.[topicId]||file.replace(/\.png$/,'');
  const id='home-approved:'+topicId;
  seen.add(id);
  list.push(entry({
   id,
   category:'home',
   name:typeof name==='string'?name:file,
   kind:'bitmap',
   colorable:false,
   src:coverSrc(topicId),
   source:{type:'approved-default',collection:'HOME_TOPIC_ART',key:topicId,topic:topicId},
   defaultRef:{id},...coverMetadata(topicId)
  }));
 }
 for(const cover of state.covers||[]){
  const id='home-cover:'+cover.id;
  if(seen.has(id))continue;
  seen.add(id);
  list.push(entry({
   id,
   category:'home',
   name:cover.name||('封面 '+cover.id),
   kind:'bitmap',
   colorable:false,
   src:cover.url||null,
   providerLabel:cover.providerLabel,model:cover.model,
   copiedFromAssetId:cover.copiedFromAssetId,
   source:{type:'state',collection:'covers',key:cover.id,topic:cover.topic},
   ...coverMetadata(cover.topic,cover.id)
  }));
 }

 return list;
}

function systemEntry(category,item){
 return entry({category,kind:item.src?'bitmap':'svg',systemReadOnly:true,hideUsage:true,...item});
}

function modelEntries(state){
 const providers=new Map();
 for(const item of state.verifiedModelIdentities||[]){
  const provider=item.provider||'自定义兼容接口';
  const active=providers.get(provider)||{provider,image:false};
  active.image||=item.channel==='image'||item.channels?.includes('image')===true;
  providers.set(provider,active);
 }
 const entries=[...providers.values()].map(({provider,image})=>{
  const brand=PROVIDER_BRANDS.find(known=>known.id===provider);
  return systemEntry('model',{id:'model:provider:'+provider,name:brand?.label||provider,providerLabel:provider,
   ...(brand?{src:'assets/providers/'+brand.asset}:{asset:image?'ImageModelSparkle':'Bot'})});
 });
 for(const brand of PROVIDER_BRANDS){
  const id='model:'+brand.id;
  if(state.system?.assetGallery?.[id]?.deleted===true)entries.push(systemEntry('model',{
   id,name:brand.label,src:'assets/providers/'+brand.asset,historicalSystem:true
  }));
 }
 return entries;
}

function appEntries(state){
 const entries=[systemEntry('app',{id:'app:munin',name:APP_NAME,src:'assets/brand.png'})];
 for(const mark of LEGACY_APP_MARKS){
  const id='app:'+mark.id;
  if(state.system?.assetGallery?.[id]?.deleted===true)entries.push(systemEntry('app',{
   id,name:mark.name,src:mark.src,historicalSystem:true
  }));
 }
 return entries;
}

export function buildAssetCatalog(state={}){
 const images=imageIconEntries(state);
 const byCategory={
  domain:[...domainEntries(state),...images.domain],
  subject:[...subjectEntries(state),...images.subject],
  topic:[...topicEntries(state),...images.topic],
  hierarchy:[...hierarchyEntries(),...images.hierarchy],
  home:homeEntries(state),
  model:modelEntries(state),
  app:appEntries(state)
 };
 const usageIndex=buildAssetUsageIndex(state);
 for(const category of ASSET_LEAF_IDS)byCategory[category]=byCategory[category].map(item=>{
  const display=state.system?.assetGallery?.[item.id];
  const name=item.systemReadOnly?item.name:display?.name||item.name;
  const usages=item.hideUsage?[]:usageIndex.usagesFor(item.id);
  const topics=new Set([item.source.topic,...(item.observed?.bindings||[]).map(binding=>binding.topic),...usages.map(usage=>usage.route.topic)]);
  const searchText=[name,item.searchText,item.model,item.providerLabel,...Array.from(topics,topic=>state.knowledge?.[topic])].filter(Boolean).join(' ');
  return {...item,name,galleryOriginalName:item.name,galleryVersion:display?.version||0,
   galleryDeleted:display?.deleted===true,galleryPurged:display?.purged===true,
   searchText,inUse:usages.length>0,usages,appliedSummary:usageIndex.appliedSummary(item.id)};
 });
 const all=ASSET_LEAF_IDS.flatMap(id=>byCategory[id]||[]);
 return {byCategory,all,usageIndex,revision:usageIndex.revision,counts:Object.fromEntries(ASSET_LEAF_IDS.map(id=>[id,(byCategory[id]||[]).length]))};
}

export function leafLabel(leafId){
 for(const group of ASSET_CATEGORY_TREE){
  const leaf=group.children.find(c=>c.id===leafId);
  if(leaf)return leaf.label;
 }
 return '素材';
}

export function filterCatalogItems(items,query=''){
 const q=String(query||'').trim().toLowerCase();
 if(!q)return items;
 return items.filter(item=>(item.searchText||item.name||'').toLowerCase().includes(q));
}

export function findCatalogItem(catalog,assetId){
 return catalog?.all?.find(x=>x.id===assetId)||null;
}
