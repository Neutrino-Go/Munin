import {h,icon,providerIcon,button as b,empty} from './ui.js';
import {
 ASSET_CATEGORY_TREE,
 ASSET_LEAF_IDS,
 buildAssetCatalog,
 filterCatalogItems,
 assetPreviewHtml
} from './asset-catalog.js';
import {assetCapabilities,COLOR_SWATCHES} from './asset-capabilities.js';
import {canSaveAssetDraft,displayItemFromDraft,formatUsageRowLabel,isAssetDraftDirty} from './asset-draft.js';
import {topicScopeIdentity} from './sync-review-scope.js';
import {knowledgeGroupArtwork} from './knowledge-group-icon.js';
import {modelChannelBadge} from './model-channel.js';
import {canBindTopicAsset,hasPreviousTopicBinding} from './asset-topic-binding.js';

const knowledgeCategories=ASSET_CATEGORY_TREE.find(group=>group.id==='knowledge').children.filter(item=>item.id!=='hierarchy');
const systemCategories=ASSET_CATEGORY_TREE.find(group=>group.id==='system').children;

function assetMode(category){
 if(category==='home')return 'photos';
 return systemCategories.some(item=>item.id===category)?'system':'icons';
}

function categoryButton(label,category,active,cls,action='assets.navigateCategory'){
 return b(h(label),action,category,{cls:cls+(active?' selected':'')})
  .replace('<button ','<button '+(active?'aria-current="page" ':''));
}

function primaryTabs(category,mode){
 const items=[
  ['知识图标',mode==='icons'?category:'topic','icons'],
  ['首页图片','home','photos'],
  ['系统标识',mode==='system'?category:'model','system']
 ];
 return '<nav class="asset-primary-tabs" aria-label="素材类型">'+items.map(([label,target,key])=>
  categoryButton(label,target,key===mode,'asset-primary-tab','assets.navigatePrimary')).join('')+'</nav>';
}

function subTabs(category,mode){
 const items=mode==='system'?systemCategories:knowledgeCategories;
 return '<nav class="asset-sub-tabs" aria-label="素材分类">'+items.map(item=>
  categoryButton(mode==='icons'?item.label.replace(/图标$/,''):item.label,item.id,item.id===category,'asset-sub-tab')).join('')+'</nav>';
}

export function canSelectGalleryAsset(item,deleted){
 return item.galleryDeleted===deleted&&(deleted||!item.systemReadOnly);
}

function modelGlyph(state){
 const connected=state.verifiedModelIdentities?.filter(item=>item.channel==='image'||item.channels?.includes('image'))||[];
 const current=state.imageConnection;
 const model=connected.find(item=>item.model===current?.model&&item.provider===current?.providerLabel)||connected[0];
 const glyph=model?providerIcon({provider:model.provider},'ImageModelSparkle'):icon('ImageModelSparkle');
 return '<span class="asset-model-glyph" aria-hidden="true">'+glyph+'</span>';
}

function toolButton(label,glyph,action,{cls='',pressed}={}){
 const attrs='title="'+h(label)+'" '+(pressed===undefined?'':'aria-pressed="'+pressed+'" ');
 return b(glyph,action,'',{aria:label,cls:'quiet asset-tool-button '+cls}).replace('<button ','<button '+attrs);
}

function toolbar({query,caps,mode,deleted,deletedCount,batch,eligibleCount,modelIcon}){
 const isPhoto=mode==='photos';
 const placeholder=isPhoto?'搜索图片或主题':mode==='system'?'搜索标识名称':'搜索图标或主题';
 const trash=mode==='system'?'':deleted?toolButton('返回图库',icon('ArrowLeft'),'assets.toggleDeleted'):
  toolButton('回收站，'+deletedCount+' 项',icon('ArchiveBox')+'<span class="asset-trash-count">'+deletedCount+'</span>',
   'assets.toggleDeleted',{cls:'asset-trash-button'});
 const multi=eligibleCount||batch?toolButton(batch?'退出多选':'多选',icon('CopyCheck'),'assets.batchToggle',{pressed:!!batch}):'';
 const add=!batch&&caps.add?toolButton('添加素材',icon('Plus'),'assets.add'):'';
 const customize=!batch&&!deleted&&mode==='icons'?toolButton('图标定制',modelIcon,'assets.customize'):'';
 const generate=!batch&&!deleted&&isPhoto?toolButton('AI 生成图片',modelIcon,'image.generation.open'):'';
 const search='<div class="asset-search-field">'+b(icon('Search'),'assets.search','',{cls:'asset-search-btn',aria:'搜索素材'})+
  '<input id="asset-library-query" type="search" class="text-input" placeholder="'+placeholder+'" aria-label="搜索素材" value="'+h(query||'')+'"></div>';
 return '<div class="asset-grid-tools"><div class="asset-search-tools">'+search+
  '<div class="asset-tool-icons">'+trash+multi+add+customize+generate+'</div></div></div>';
}

function batchTools(deleted,batch,eligibleCount,restorableCount){
 if(!batch)return '';
 const allSelected=eligibleCount>0&&batch.size===eligibleCount;
 return '<div class="asset-batch-tools">'+
  b(allSelected?'取消全选':'全选','assets.batchSelectAll','',{cls:'quiet',disabled:!eligibleCount})+
  (deleted?b(icon('RotateCcw')+'恢复 '+restorableCount,'assets.batchRestore','',{disabled:!restorableCount}):'')+
  b(icon('Trash2')+(deleted?'彻底删除':'删除所选（'+batch.size+'）'),'assets.batchDelete','',
   {cls:'asset-danger',disabled:!batch.size})+'</div>';
}

function cardDisplayName(item){
 const name=item?.name||item?.displayName||item?.asset||item?.id||'';
 return String(name).trim()||String(item?.id||'').trim()||'未命名';
}

function card(item,selectedId,batch,deleted){
 const selected=batch?batch.has(item.id):item.id===selectedId;
 const name=cardDisplayName(item);
 const showUsed=item.inUse&&!deleted;
 const status=showUsed?'<span class="asset-bookmark asset-card-status" title="使用中" aria-hidden="true"></span>':'';
 const draftBadge=item.draftDirty?'<span class="asset-card-badge" aria-hidden="true">待保存</span>':'';
 const label=name+(showUsed?'，使用中':'')+(item.draftDirty?'，待保存':'');
 const pickable=canSelectGalleryAsset(item,deleted);
 const mark=batch&&pickable?'<span class="asset-batch-mark" aria-hidden="true">'+(selected?icon('Check'):'')+'</span>':'';
 const preview='<button type="button" class="asset-card'+(selected?' is-selected':'')+'" data-action="'+(batch?'assets.batchPick':'assets.select')+'" data-value="'+h(item.id)+'" aria-pressed="'+selected+'" data-asset-id="'+h(item.id)+'" data-asset-name="'+h(name)+'" aria-label="'+h(label)+'"'+(batch&&!pickable?' disabled':'')+'>'+
  '<div class="asset-card-thumb">'+assetPreviewHtml(item)+status+draftBadge+mark+'</div>'+
  '<div class="asset-card-meta"><strong class="asset-card-name" title="'+h(name)+'">'+h(name)+'</strong></div>'+
  '</button>';
 const controls=batch||!pickable||deleted?'':'<div class="asset-card-actions">'+
  b(icon('Pencil'),'assets.galleryRename',item.id,{aria:'重命名 '+name})
   .replace('<button ','<button title="重命名" ')+
  b(icon('Trash2'),'assets.galleryDelete',item.id,{cls:'asset-card-delete',aria:'从图库删除 '+name})
   .replace('<button ','<button title="删除" ')+
  '</div>';
 return '<div class="asset-card-tile">'+preview+controls+'</div>';
}

function grid(items,selectedId,query,caps,mode,deleted,batch){
 if(!items.length){
  const msg=query?'没有匹配「'+query+'」的素材。':deleted?'当前分类暂无已删除素材。':'当前分类暂无素材。';
  const actions=query?b('清空搜索','assets.clear'):caps.add?b('添加素材','assets.add','',{primary:true}):'';
  return '<div class="asset-grid-empty">'+empty(msg,actions)+'</div>';
 }
 const isPhoto=mode==='photos';
 return '<div class="asset-grid '+(isPhoto?'asset-photo-grid':'asset-icon-grid')+'">'+items.map(item=>card(item,selectedId,batch,deleted)).join('')+'</div>';
}

function colorBoard(item,caps){
 if(!item?.colorable||!caps?.color)return '';
 const active=item.color||'#654aff';
 return '<div class="asset-color-field"><span class="asset-field-label">图标颜色</span><div class="asset-color-swatches" aria-label="图标颜色">'+
  COLOR_SWATCHES.map(c=>'<button type="button" class="asset-swatch'+(c.toLowerCase()===active.toLowerCase()?' is-active':'')+'" style="--swatch:'+c+'" data-action="assets.color" data-value="'+h(c)+'" aria-label="选择颜色 '+c+'" aria-pressed="'+(c.toLowerCase()===active.toLowerCase()?'true':'false')+'"></button>').join('')+
  '<label class="asset-swatch asset-swatch-wheel asset-color-picker-wrap" title="取色">'+
   '<input type="color" class="asset-color-picker" value="'+h(active)+'" data-action-color="assets.color" aria-label="取色">'+
   icon('Palette')+
  '</label>'+
 '</div></div>';
}

function sizeStrip(item){
 return '<div class="asset-size-strip" aria-label="图标尺寸"><h3 class="asset-context-title">图标尺寸</h3><div class="asset-size-row">'+
  [24,32,48].map(size=>'<div class="asset-size-cell"><div class="asset-size-frame" style="--asset-size:'+size+'px">'+assetPreviewHtml(item)+'</div><span>'+size+' px</span></div>').join('')+
 '</div></div>';
}

function photoPreview(item,state){
 const topic=item.source?.topic;
 const name=state.knowledge?.[topic]||item.galleryOriginalName||item.name;
 const count=(state.reviewPlan?.questions||[]).filter(question=>question.topic===topic).length;
 const artKind=item.source?.type==='approved-default'?'approved':'custom';
 return '<div class="asset-photo-preview">'+
  '<h3 class="asset-home-card-heading">今日复习卡片效果</h3><div class="asset-home-card-preview" data-hero-art="'+artKind+'">'+assetPreviewHtml(item)+
  '<div class="asset-home-card-copy"><strong>'+h(name)+'</strong><small>'+h(count?count+' 题待复习':'主题封面')+
  '</small><span class="asset-home-card-action">复习本主题</span></div></div></div>';
}

function imageModel(item){
 const model=item.model||item.candidate?.model;
 if(model==='local-import')return '<p class="muted asset-image-model">本地导入</p>';
 const provider=item.providerLabel||item.candidate?.providerLabel;
 const name=item.modelLabel||item.candidate?.modelLabel||model;
 return model?'<div class="asset-image-model">'+modelChannelBadge('image',{name,model,provider})+'</div>':'';
}

function knowledgeContext(item,state){
 const usage=item.usages?.find(entry=>entry.route.name==='map');
 const heading='<h3 class="asset-context-title">知识地图中的效果</h3>';
 if(!usage)return '<section class="asset-context-preview">'+heading+'<p class="muted">暂无知识地图使用位置。</p></section>';
 const {topic,fieldId,domain}=usage.route;
 const topicIdentity=topic?topicScopeIdentity(state,topic):null;
 const parent=topicIdentity?.domain||(domain?state.galaxy?.fields?.find(field=>field.id===fieldId)?.name:null);
 const row=(name,art,cls='')=>'<div class="asset-context-row '+cls+'">'+art+'<span>'+h(name)+'</span></div>';
 const nodes=(state.galaxy?.nodes||[]).filter(node=>topic&&node.topic===topic);
 const groups=[...new Set(nodes.map(node=>node.group).filter(Boolean))].slice(0,2);
 return '<section class="asset-context-preview">'+heading+'<div class="asset-context-tree">'+
  (parent?row(parent,icon('ChevronDown')+icon('Folder')):'')+
  row((topic&&state.knowledge?.[topic])||item.galleryOriginalName||item.name,assetPreviewHtml(item),'is-selected'+(parent?' level-one':''))+
  groups.map(group=>row(group,knowledgeGroupArtwork(state,nodes,group),parent?'level-two':'level-one')).join('')+
  '</div></section>';
}

function iconPreview(item,caps,state,modelIcon){
 const color=colorBoard(item,caps);
 const targets=item.iconTargets?.length?item.iconTargets:item.iconTarget?[item.iconTarget]:[];
 const customize=targets.length&&!item.galleryDeleted?'<div class="asset-icon-customize">'+b(modelIcon+'打开图标定制','iconImage.fromAsset',{
  targets,imageId:item.source?.collection==='iconImages'?item.source.key:undefined
 },{primary:true})+'</div>':'';
 return '<div class="asset-icon-comparison">'+sizeStrip(item)+knowledgeContext(item,state)+'</div>'+
  imageModel(item)+customize+(color?'<div class="asset-edit-fields">'+color+'</div>':'');
}

function usagePane(item,state){
 if(!item)return '<div class="asset-detail-empty"><p class="muted">选择一项素材以查看使用位置。</p></div>';
 const usages=item.usages||[];
 const bind=canBindTopicAsset(item)?b(icon('Plus')+'绑定到主题','assets.bindTopic',item.id,{primary:true}):'';
 const header='<div class="asset-usage-header"><p class="muted">'+(usages.length?usages.length+' 处使用位置':'暂无使用位置')+'</p>'+bind+'</div>';
 const previousTopics=['home','topic'].includes(item.category)?[...new Set(usages.map(usage=>usage.route.topic).filter(topic=>
  topic&&hasPreviousTopicBinding(state,item.category,topic)))]:[];
 const undo=!item.galleryDeleted&&previousTopics.length?'<div class="asset-usage-reverts">'+previousTopics.map(topic=>
  '<div><span>'+h(state.knowledge[topic])+'</span>'+b('恢复上一版','assets.revertTopicBinding',{category:item.category,topic},{cls:'quiet'})+'</div>'
 ).join('')+'</div>':'';
 return '<div class="asset-usage-pane">'+header+(usages.length?'<ul class="asset-usage-list">'+usages.map(usage=>{
  const row=formatUsageRowLabel(usage.module,usage.label);
  return '<li><button type="button" class="asset-usage-link" data-action="assets.openUsage" data-value="'+h(JSON.stringify(usage.route))+'">'+
   '<span><strong class="asset-usage-row-label">'+h(row)+'</strong></span>'+icon('ChevronRight')+'</button></li>';
 }).join('')+'</ul>':'')+undo+'</div>';
}

function detailFooter(item,caps,draft){
 if(item.galleryDeleted)return '<div class="asset-detail-footer">'+
  (item.systemReadOnly?'':b('恢复素材','assets.galleryRestore',item.id,{primary:true}))+
  b('彻底删除','assets.galleryPurge',item.id,{cls:'asset-danger'})+'</div>';
 if(item.systemReadOnly)return '';
 const dirty=isAssetDraftDirty(draft);
 const actions=[
  caps.replace?b(item.category==='home'?'替换图片':'替换图标','assets.replace',''):'',
  caps.restore?b(caps.restoreLabel||'恢复默认','assets.restore',''):'',
  caps.save?b('保存','assets.save','',{primary:true,disabled:!canSaveAssetDraft(draft)}):''
 ].join('');
 const hint=dirty?'有未保存修改':draft?.adoptCoverId?'候选图片，保存后应用到首页':'';
 return (actions?'<div class="asset-detail-footer">'+actions+'</div>':'')+
  (hint?'<p class="muted asset-footer-hint">'+h(hint)+'</p>':'');
}

function detailPanel(item,tab,caps,draft,state,mode,modelIcon){
 if(!item)return '';
 const isPhoto=mode==='photos';
 const hideUsage=item.hideUsage||item.galleryDeleted;
 const preview=tab!=='usage'||hideUsage;
 const tabButton=(label,target)=>b(label,'assets.tab',target,{cls:'asset-detail-tab'+(target===tab?' selected':'')})
  .replace('<button ','<button aria-pressed="'+(target===tab)+'" ');
 const toggle=isPhoto?b(icon('X'),'assets.closePreview','',{cls:'asset-detail-close',aria:'关闭预览'}):
  hideUsage?'':b((preview?'使用位置':'返回预览')+icon('ChevronRight'),'assets.tab',preview?'usage':'preview',{cls:'asset-detail-link asset-detail-nav'});
 const heading='<div class="asset-detail-header"><h2 data-asset-heading tabindex="-1">'+h(cardDisplayName(item))+'</h2>'+toggle+'</div>';
 const tabs=isPhoto&&!hideUsage?'<div class="asset-detail-tabs" aria-label="图片详情">'+tabButton('预览','preview')+tabButton('使用位置','usage')+'</div>':'';
 const body=!preview?usagePane(item,state):isPhoto?photoPreview(item,state):mode==='icons'?iconPreview(item,caps,state,modelIcon):
  '<div class="asset-preview-hero">'+assetPreviewHtml(item)+'</div>';
 const footer=isPhoto&&!preview?'':detailFooter(item,caps,draft);
 return '<aside class="asset-library-detail '+(isPhoto?'asset-photo-detail':'asset-icon-detail')+'" aria-label="素材详情">'+
  heading+tabs+'<div class="asset-detail-body">'+body+'</div>'+footer+'</aside>';
}

export function resolveAssetLibrary(state,r){
 const catalog=buildAssetCatalog(state);
 const category=r.category==='hierarchy'?'topic':ASSET_LEAF_IDS.includes(r.category)?r.category:'home';
 const query=r.q||'';
 const mode=assetMode(category);
 const categories=mode==='photos'?['home']:(mode==='icons'?knowledgeCategories:systemCategories).map(item=>item.id);
 const trash=categories.flatMap(id=>catalog.byCategory[id].filter(item=>item.galleryDeleted&&!item.galleryPurged));
 const deleted=mode!=='system'&&r.deleted===true;
 const deletedCount=trash.length;
 const items=deleted?trash:catalog.byCategory[category].filter(item=>!item.galleryDeleted);
 const rawItems=filterCatalogItems(items,query).sort((a,b)=>Number(b.inUse)-Number(a.inUse));
 const selectedRaw=rawItems.find(item=>item.id===r.assetId)||
  (category==='home'||deleted?null:rawItems[0]||null);
 return {catalog,category,query,rawItems,selectedRaw,deleted,deletedCount};
}

export function assetLibraryPage(C){
 const {state:s,route:r}=C;
 const {category,query,rawItems,selectedRaw,deleted,deletedCount}=C.assetSelection||resolveAssetLibrary(s,r);
 const mode=assetMode(category);
 const isPhoto=mode==='photos';
 const tab=r.tab==='usage'?'usage':'preview';
 const draft=!deleted&&C.assetDraft&&selectedRaw&&C.assetDraft.assetId===selectedRaw.id?C.assetDraft:null;
 const batch=C.assetSelection?.batch||null;
 const selected=batch?null:displayItemFromDraft(selectedRaw,draft);
 const items=rawItems.map(item=>item.id===selected?.id?selected:item);
 const caps=deleted?{}:draft?.capabilities||assetCapabilities(selectedRaw);
 const categoryCaps=deleted?{}:assetCapabilities({category});
 const eligibleCount=rawItems.filter(item=>canSelectGalleryAsset(item,deleted)).length;
 const restorableCount=deleted&&batch?rawItems.filter(item=>batch.has(item.id)&&!item.systemReadOnly).length:0;
 const modelIcon=modelGlyph(s);
 const tools=toolbar({query,caps:categoryCaps,mode,deleted,deletedCount,batch,eligibleCount,modelIcon});
 const batchActions=batchTools(deleted,batch,eligibleCount,restorableCount);
 const layout=isPhoto?'asset-home-layout'+(selected?' is-expanded':''):'asset-icon-layout';
 return '<section class="asset-library-page" data-asset-library="true" data-asset-mode="'+mode+'" data-asset-category="'+h(category)+'" data-asset-selected="'+(selected?h(selected.id):'')+'" data-asset-selected-name="'+(selected?h(cardDisplayName(selected)):'')+'">'+
  '<div class="asset-workspace-bar">'+primaryTabs(category,mode)+(isPhoto?tools+batchActions:'')+'</div>'+
  '<div class="asset-library-layout '+layout+'">'+
   '<div class="asset-library-main '+(isPhoto?'asset-photo-browser':'asset-icon-browser')+'">'+
   (isPhoto?'':(deleted?'':subTabs(category,mode))+tools+batchActions)+
   (deleted?'<h2 class="asset-trash-heading">已删除素材</h2>':'')+
   grid(items,selected?.id,query,categoryCaps,mode,deleted,batch)+'</div>'+
   detailPanel(selected,tab,caps,draft,s,mode,modelIcon)+
  '</div>'+
 '</section>';
}

export function mountAssetLibraryMedia(root){
 if(!root)return;
 const breakImg=img=>{
  if(!img?.isConnected)return;
  const ph=document.createElement('span');
  ph.className='asset-broken';
  ph.setAttribute('role','img');
  ph.setAttribute('aria-label','图片不可用');
  ph.textContent='缺图';
  img.replaceWith(ph);
 };
 for(const img of root.querySelectorAll('img.asset-media')){
  if(img.dataset.assetBound)continue;
  img.dataset.assetBound='1';
  img.addEventListener('error',()=>breakImg(img));
  if(img.complete&&img.naturalWidth===0)breakImg(img);
 }
}

