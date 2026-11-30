import {combo,h,showDialog,toast} from './ui.js';
import {assetPreviewHtml,buildAssetCatalog} from './asset-catalog.js';
import {activeIconImage,iconImageAssetId,topicAssetId} from './asset-ref.js';
import {homeTopicArtwork} from './home-topic-art.js';
import {activeTopicOptions} from './topic-scope.js';
import {topicIcon} from './topic-icons.js';
import {TOPIC_ICONS,uid} from './config.js';

export function canBindTopicAsset(item){
 if(!item||item.galleryDeleted||item.canNormalize)return false;
 if(item.category==='home')return !!item.src;
 return item.category==='topic'&&!!(item.asset||item.source?.collection==='iconImages'||item.kind==='scene'&&item.candidate);
}

export function coverBindingSnapshot(state,topic){
 const binding=state.topicCovers?.[topic];
 return {expectedActiveId:binding?.activeId||'approved',expectedPreviousId:binding?.previousId||null,expectedVersion:binding?.version||0};
}

export function hasPreviousTopicIcon(state,topic){
 const icon=state.topicIcons?.[topic],image=state.iconImageBindings?.['topic:'+topic];
 return !!(icon?.canRevert||image?.previousId&&image.previousId!==image.activeId);
}

export function hasPreviousTopicBinding(state,category,topic){
 return category==='home'?!!state.topicCovers?.[topic]?.previousId:hasPreviousTopicIcon(state,topic);
}

function currentAsset(state,catalog,category,topic){
 if(category==='home'){
  const art=homeTopicArtwork(state,topic),id=art.kind==='custom'?'home-cover:'+state.topicCovers[topic].activeId:'home-approved:'+topic;
  const item=catalog.byCategory.home.find(entry=>entry.id===id);
  return item?{...item,preview:assetPreviewHtml(item)}:{id,name:'默认背景',preview:''};
 }
 const image=activeIconImage(state,'topic:'+topic);
 const fallback=state.topicIconDefaults?.[topic]||TOPIC_ICONS[topic];
 const id=image?iconImageAssetId(image.id):topicAssetId(topic,state.topicIcons?.[topic]?.active,fallback);
 const item=catalog.byCategory.topic.find(entry=>entry.id===id);
 return {id,name:item?.name||'当前图标',preview:topicIcon(state,topic)};
}

function sameBinding(current,next){
 if(current.id===next.id)return true;
 return next.category==='home'&&(current.copiedFromAssetId||current.id)===(next.copiedFromAssetId||next.id);
}

function preview(label,item,markup,side){
 return '<section class="asset-binding-preview" data-binding-'+side+'><strong>'+label+'</strong>'+
  '<div class="asset-binding-art">'+markup+'</div>'+(item.name?'<p title="'+h(item.name)+'">'+h(item.name)+'</p>':'')+'</section>';
}

function bindingRequest(state,category,topic,item){
 if(category==='home')return ['cover.bind',{assetId:item.id,topic,...coverBindingSnapshot(state,topic),operationKey:uid()}];
 const expectedVersion=state.topicIcons?.[topic]?.version||0;
 const source=item.source;
 const icon=item.asset?{asset:item.asset}:source?.collection==='iconImages'?{bitmapId:source.key}:
  {sourceTopic:source.key,expectedSourceVersion:item.observed?.version||0};
 return ['icon.topic.bind',{topic,expectedVersion,...icon,operationKey:uid()}];
}

// The same chooser supports starting from a gallery asset or a topic.
export function openTopicAssetBinding({getState,rpc,category,topic,assetId,onClose}){
 const state=getState(),catalog=buildAssetCatalog(state);
 const isCover=category==='home',label=isCover?'封面':'图标';
 const topics=activeTopicOptions(state).filter(entry=>Object.hasOwn(state.knowledge||{},entry.id));
 const assets=(catalog.byCategory[category]||[]).filter(canBindTopicAsset);
 const initialAsset=assets.find(item=>item.id===assetId);
 if(!topics.length||!assets.length||assetId&&!initialAsset||topic&&!topics.some(entry=>entry.id===topic)){
  toast(!topics.length?'请先创建知识主题。':'没有可选素材。',true);
  onClose?.(false);
  return;
 }
 const options=(topic?assets:topics).map(item=>({value:item.id,label:item.name}));
 const control=topic?'asset':'topic';
 let selection=topic?initialAsset?.id||'':'';
 const body='<div class="asset-topic-binding '+(isCover?'is-cover':'is-icon')+'" data-asset-topic-binding>'+
  combo(topic?'为 '+state.knowledge[topic]+' 选择'+label:'主题','asset-binding-'+control,selection,options,{
   placeholder:topic?'选择'+label:'选择主题',onChange:(_key,value)=>{selection=value;update();}
  })+
  '<div class="asset-binding-comparison" data-binding-comparison></div><p class="muted asset-binding-status" role="status" data-binding-status></p></div>';
 let request=null,saved=false;
 const layer=showDialog({title:topic?'选择主题'+label:'绑定到主题',body,wide:isCover,confirm:'确认绑定',
  onConfirm:async()=>{
   if(!request)return false;
   select.disabled=true;
   try{await rpc(...request);}finally{select.disabled=false;}
   saved=true;
   toast('已绑定'+label+'。');
   return true;
  },onClose:()=>onClose?.(saved)
 });
 const select=layer.querySelector('.combo-button');
 const confirm=layer.querySelector('[data-dialog="confirm"]');
 const comparison=layer.querySelector('[data-binding-comparison]');
 const status=layer.querySelector('[data-binding-status]');
 function update(){
  const chosenTopic=topic||selection,chosen=topic?assets.find(item=>item.id===selection):initialAsset;
  const live=getState(),liveCatalog=live===state?catalog:buildAssetCatalog(live);
  const current=chosenTopic?currentAsset(live,liveCatalog,category,chosenTopic):null;
  const next=chosen&&liveCatalog.byCategory[category].find(item=>item.id===chosen.id&&canBindTopicAsset(item));
  const already=current&&next&&sameBinding(current,next);
  request=current&&next&&!already&&Object.hasOwn(live.knowledge||{},chosenTopic)?bindingRequest(live,category,chosenTopic,next):null;
  confirm.disabled=!request;
  const emptyPreview={name:'',preview:'<div class="asset-binding-default">等待选择</div>'};
  comparison.innerHTML=preview('当前'+label,current||emptyPreview,(current||emptyPreview).preview,'current')+
   preview('新'+label,next||emptyPreview,next?assetPreviewHtml(next):emptyPreview.preview,'next');
  status.textContent=already?'该主题已使用此'+label+'。':request?'确认后更新此主题的'+label+'。':'';
 }
 update();
 return layer;
}
