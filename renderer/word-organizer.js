import {h,icon} from './ui.js';
import {renderWordOrganizer,wordSourceOffset,wordSourceRange} from './word-organizer-view.js';

const levels=['领域','学科','主题','分组','知识点'];
const taxonomyKeys=['domains','subjects','topics','groups','points'];

export function supportsWordOrganizer(material,route) {
 return material?.extension?.toLowerCase()==='docx'&&material.status==='indexed'&&
  !material.needsRebind&&material.chapters?.length>0&&(!route.version||route.version===material.version);
}

const action=(label,key,{glyph,cls='',disabled=false}={})=>
 `<button type="button" class="action-button ${cls}" data-word-action="${key}" ${disabled?'disabled':''}>${glyph?icon(glyph):''}${label}</button>`;
const badge=(level,label=levels[level])=>`<span class="word-level" data-level="${level}">${h(label)}</span>`;

function normalize(ranges) {
 const ordered=ranges.filter(({start,end})=>start<end).sort((a,b)=>a.start-b.start||a.end-b.end);
 const result=[];
 for(const {start,end} of ordered){
  const last=result.at(-1);
  if(last&&start<=last.end)last.end=Math.max(last.end,end);
  else result.push({start,end});
 }
 return result;
}

const covers=(available,ranges)=>ranges.every(range=>available.some(block=>block.start<=range.start&&range.end<=block.end));
const intersection=(a,b)=>normalize(a.flatMap(x=>b.map(y=>({start:Math.max(x.start,y.start),end:Math.min(x.end,y.end)}))));

function subtract(input,assigned) {
 return assigned.reduce((remaining,range)=>remaining.flatMap(item=>{
  if(item.end<=range.start||item.start>=range.end)return [item];
  return [{start:item.start,end:Math.min(item.end,range.start)},{start:Math.max(item.start,range.end),end:item.end}].filter(x=>x.start<x.end);
 }),input);
}

export function createWordOrganizer({material,data,rpc,notify,location,onChapter,onHistory}) {
 let host,dispose;
 let sources=[];
 let records=new Map();
 let context=data;
 const view={
  mode:data.complete?'chapter':'full',
  chapterIndex:Math.max(0,material.chapters.findIndex(chapter=>chapter.id===location.chapterId)),
  scroll:0,manual:false,focus:null,draft:null,anchor:null,pointer:null,amend:null,busy:false,
  initialLocation:location,
 };
 const observer=new ResizeObserver(()=>{if(host?.isConnected)drawOverlays();else observer.disconnect();});
 const get=id=>records.get(id);
 const rootPath=id=>{
  const path=[];
  for(let node=get(id);node;node=get(node.parentId))path.unshift(node);
  return path;
 };
 const pathLabel=id=>rootPath(id).map(node=>node.name).join(' / ');
 function setContext(next){
  context=next;
  records=new Map(context.annotations.map(item=>[item.id,item]));
  if(view.focus&&!records.has(view.focus))view.focus=null;
 }
 setContext(data);

 function analyze(ranges) {
  const hits=context.annotations.filter(node=>!rootPath(node.id)[0]?.pending&&intersection(ranges,node.ranges).length);
  const full=hits.filter(node=>covers(node.ranges,ranges));
  const ancestors=new Set(full.flatMap(node=>rootPath(node.id).slice(0,-1).map(part=>part.id)));
  const parents=full.filter(node=>node.id===view.focus||!ancestors.has(node.id));
  return {hits,parents,preferred:parents.find(node=>node.id===view.focus)||(parents.length===1?parents[0]:null)};
 }

 function sourceText(ranges) {
  return ranges.map(range=>context.blocks.filter(block=>block.end>range.start&&block.start<range.end)
   .map(block=>block.text.slice(Math.max(0,range.start-block.start),Math.min(block.text.length,range.end-block.start))).join(' '));
 }

 function excerpt(ranges) {
  return sourceText(ranges).map(text=>h(text.length>120?text.slice(0,120)+'…':text)).join('<br>');
 }

 function tree(parentId,depth=0) {
  return context.annotations.filter(node=>node.parentId===parentId&&!node.pending).map(node=>
   `<div class="word-tree-entry" style="--depth:${depth}"><button type="button" class="word-tree-node" data-word-focus="${h(node.id)}" aria-current="${view.focus===node.id}" title="${h(pathLabel(node.id))}">${badge(node.level)}<span>${h(node.name)}</span></button>${tree(node.id,depth+1)}</div>`).join('');
 }

 function outline() {
  const pending=context.annotations.filter(node=>node.pending);
  const focused=get(view.focus);
  const versions=context.historicalVersions||[];
  const history=context.historical?
   `<p class="word-context-note">正在查看索引版本 ${h(context.materialVersion)} 的原文归类。</p>${action('返回当前版本','current-version',{cls:'quiet'})}`:
   versions.length?`<details class="word-history"><summary>历史归类</summary><p class="word-context-note">原文更新后，历史选区保留在各自的索引版本。</p>
   ${versions.map((item,index)=>`<button type="button" class="word-chapter-link" data-word-history="${index}">版本 ${h(item.materialVersion)} · ${h(item.annotationCount)} 项</button>`).join('')}</details>`:'';
  return `<div class="word-outline-heading"><h2>${icon('Layers')}归类目录</h2><span>${records.size} 项</span></div>
   <div class="word-outline-body">${records.size?tree(null):'<p class="word-outline-empty">尚无归类。手动整理时可拖选原文。</p>'}
   ${pending.length?`<h3>待确认</h3>${pending.map(node=>`<button type="button" class="word-tree-node" data-word-focus="${h(node.id)}">${badge(node.level)}<span>${h(node.name)}</span></button>${tree(node.id,1)}`).join('')}`:''}
   ${focused?`<div class="word-focused-branch"><strong>${h(pathLabel(focused.id))}</strong><span>${focused.ranges.length} 处原文</span>${view.manual?action(focused.pending?'确认归属':'管理归类','manage',{glyph:'Pencil'}):''}</div>`:''}
   <h3>原文目录</h3>${material.chapters.map((chapter,index)=>`<button type="button" class="word-chapter-link" data-word-chapter-link="${index}" ${index===view.chapterIndex?'aria-current="location"':''}>${icon('BookOpen')}<span>${h(chapter.title)}</span></button>`).join('')}${history}</div>
   <div class="word-outline-bottom"><div class="word-legend">${levels.map((_,index)=>badge(index)).join('')}</div></div>`;
 }

 const find=selector=>host?.querySelector(selector);
 const reader=()=>find('[data-word-reader]');
 const paper=()=>find('[data-word-paper]');
 const activeHost=()=>host?.isConnected;
 const scrollMemory=()=>reader()?.scrollTop??view.scroll;

 function render() {
  if(!activeHost())return;
  host.innerHTML=renderWordOrganizer({material,...context,...view,stale:!context.writable,saving:view.busy});
  sources=Array.from(paper().querySelectorAll('[data-word-source]'),element=>({
   element,block:context.blocks[Number(element.dataset.wordSource)],
  })).filter(item=>item.block);
  observer.disconnect();
  observer.observe(paper());
  reader().scrollTop=view.scroll;
  draw();
  if(view.initialLocation){
   const {chapterId,paragraphIndex,paragraphIndexes,query}=view.initialLocation;
   if(chapterId)locate(chapterId,Number.isInteger(paragraphIndex)?paragraphIndex:paragraphIndexes?.[0],query);
   view.initialLocation=null;
  }
 }

 function patchControls() {
  for(const [name,enabled] of [['undo',context.canUndo],['redo',context.canRedo]]){
   const control=find(`[data-word-action="${name}"]`);
   if(control)control.disabled=view.busy||!enabled;
  }
 }

 function draw(){
  find('[data-word-outline]').innerHTML=outline();
  patchControls();
  drawOverlays();
  drawDraft();
 }

 function locate(chapterId,paragraphIndex,query){
  const contained=sources.filter(({block})=>block.chapterId===chapterId);
  const match=contained.find(({block})=>block.paragraphIndex===paragraphIndex)||
   (query&&contained.find(({block})=>block.text.toLocaleLowerCase().includes(String(query).toLocaleLowerCase())))||contained[0];
  const heading=Array.from(paper().querySelectorAll('[data-word-section]')).find(element=>element.dataset.wordSection===chapterId);
  const target=(Number.isInteger(paragraphIndex)||query?match?.element:null)||heading||match?.element;
  if(!target)return;
  if(Number.isInteger(paragraphIndex)&&match)match.element.classList.add('matched');
  target.scrollIntoView({block:'nearest'});
 }

 function chooseChapter(index,turnPage=view.mode==='chapter') {
  if(!material.chapters[index]||turnPage&&view.draft){if(view.draft)notify('请先确认或取消当前选区。');return;}
  view.chapterIndex=index;
  const id=material.chapters[index].id;
  onChapter(id);
  if(turnPage){view.scroll=0;render();}
  else{find('[data-word-outline]').innerHTML=outline();locate(id);}
 }

 function absolutePoint(node,offset,edge) {
  const element=node?.nodeType===Node.ELEMENT_NODE?node:node?.parentElement;
  if(!element||!paper()?.contains(element))return null;
  const source=element.closest('[data-word-source]');
  if(source){
   const item=sources.find(item=>item.element===source);
   if(item){
    const local=wordSourceOffset(source,node,offset,item.block,edge);
    return Number.isFinite(local)?item.block.start+local:null;
   }
  }
  const boundary=document.createRange();
  let end=null;
  for(const item of sources){
   boundary.selectNodeContents(item.element);
   if(boundary.comparePoint(node,offset)<=0)return item.block.start;
   end=item.block.end;
  }
  return end;
 }

 function capture({ctrl=false,shift=false}={}) {
  if(!view.manual||view.busy)return;
  const selection=window.getSelection();
  if(!selection||selection.isCollapsed)return;
  const ordered=selection.getRangeAt(0);
  const forward=ordered.startContainer===selection.anchorNode&&ordered.startOffset===selection.anchorOffset;
  const from=absolutePoint(selection.anchorNode,selection.anchorOffset,forward?'start':'end');
  const target=absolutePoint(selection.focusNode,selection.focusOffset,forward?'end':'start');
  const anchor=shift&&view.anchor!==null?view.anchor:from;
  if(anchor===null||target===null||anchor===target)return;
  const range={start:Math.min(anchor,target),end:Math.max(anchor,target)};
  const ranges=normalize([...(ctrl?view.draft?.ranges||[]:[]),range]);
  if(!sourceText(ranges).some(text=>text.trim()))return;
  view.anchor=anchor;
  view.draft={ranges};
  selection.removeAllRanges();
  drawOverlays();
  drawDraft();
 }

 function visibleRanges(ranges) {
  return sources.flatMap(({element,block})=>intersection(ranges,[block]).map(range=>
   wordSourceRange(element,range.start-block.start,range.end-block.start,block)).filter(Boolean));
 }

 function drawOverlays(){
  if(!paper())return;
  const frame=paper().getBoundingClientRect();
  const focused=new Set(rootPath(view.focus).map(node=>node.id));
  const visible=context.annotations.filter(node=>!rootPath(node.id)[0]?.pending);
  const ancestors=new Map(visible.map(node=>[node.id,new Set(rootPath(node.id).slice(0,-1).map(part=>part.id))]));
  const annotations=[];
  for(const node of visible){
   node.ranges.forEach((range,index)=>{
    const rects=visibleRanges([range]).flatMap(dom=>[...dom.getClientRects()].filter(rect=>rect.width&&rect.height));
    if(!rects.length)return;
    const top=Math.min(...rects.map(rect=>rect.top))-frame.top-3;
    const bottom=Math.max(...rects.map(rect=>rect.bottom))-frame.top+3;
    annotations.push({node,index,range,top,bottom});
   });
  }
  find('[data-word-overlays]').innerHTML=annotations.map(({node,top,bottom})=>
   `<div class="word-annotation-frame ${focused.has(node.id)?'focused':''}" data-level="${node.level}" style="--lane:${node.level};top:${top}px;height:${bottom-top}px"></div>`).join('');
  const groups=[];
  for(const item of annotations.sort((a,b)=>a.top-b.top||a.node.level-b.node.level)){
   const latest=groups.at(-1);
   if(latest&&item.top-latest[0].top<23)latest.push(item);
   else groups.push([item]);
  }
  find('[data-word-marks]').innerHTML=groups.map(group=>{
   const primary=group.find(item=>item.node.id===view.focus)||group[0];
   const {node,index,range}=primary;
   const above=annotations.filter(item=>item.range.start<=range.start&&range.start<item.range.end);
   const branches=[...new Set(above.filter(item=>!above.some(other=>ancestors.get(other.node.id).has(item.node.id))).map(item=>item.node.id))];
   const overlap=branches.length>1;
   const listed=overlap?branches:[...new Set(group.map(item=>item.node.id))];
   const label=node.name+(node.ranges.length>1?' · '+(index+1):'');
   return `<div class="word-rail-mark" style="top:${group[0].top}px"><button type="button" class="word-annotation-rail" data-level="${node.level}" data-word-focus="${h(node.id)}" title="${h(pathLabel(node.id))}">${h(label)}</button>
   ${listed.length>1?`<button type="button" class="word-overlap-chip" data-word-${overlap?'overlap':'related'}="${h(listed.join(','))}">${overlap?'重叠':'查看'} ${listed.length} 项</button>`:''}</div>`;
  }).join('');
  if(window.Highlight&&CSS.highlights){
   const selected=new Highlight(...visibleRanges(view.draft?.ranges||[]));
   selected.priority=1;
   CSS.highlights.set('munin-word-selection',selected);
   CSS.highlights.set('munin-word-focus',new Highlight(...visibleRanges(get(view.focus)?.ranges||[])));
  }
 }

 function pathChoice(node,attribute,selected=null,next=false){
  return `<button type="button" class="word-choice" ${attribute}="${h(node.id)}" aria-pressed="${node.id===selected}">
   ${badge(node.level)}<span>${h(pathLabel(node.id))}${next?`<small>${node.level===4?'知识点 · 可管理或同层归类':'下一层 · '+levels[node.level+1]}</small>`:''}</span></button>`;
 }

 function destination(draft,analysis){
  if(draft.option?.type==='root')return {level:0,parent:null};
  const parent=get(draft.option?.id)||(!draft.split?analysis.preferred:null);
  if(!parent)return !analysis.hits.length?{level:0,parent:null}:null;
  if(draft.option?.type==='peer')return {level:parent.level,parent:get(parent.parentId)||null};
  if(parent.level===4)return {leaf:parent};
  return {level:parent.level+1,parent};
 }

 function choices(level,parent){
  const list=context.taxonomy[taxonomyKeys[level]]||[];
  return list.filter(item=>{
   if(level===0)return true;
   const id=parent?.entityId;
   if(level===1)return item.fieldId===id;
   if(level===2)return item.subjectId===id;
   if(level===3)return item.topic===id||item.topicId===id;
   return item.groupId===id;
  });
 }

 function picker(draft,target){
  const {level,parent}=target;
  const name=levels[level];
  const items=choices(level,parent);
  const displayed=draft.newItem?'新建'+name:draft.choice?.name||'选择'+name;
  return `<div class="word-picker-label">归入${name}</div><button type="button" class="action-button word-picker-trigger" data-word-action="picker" aria-expanded="${Boolean(draft.picker)}">${h(displayed)}${icon('ChevronDown')}</button>
   ${draft.picker?`<div class="word-picker" role="group" aria-label="可选${name}">${items.map(item=>`<button type="button" class="word-choice" data-word-entity="${h(item.id)}" aria-pressed="${draft.choice?.id===item.id}">${h(item.name)}</button>`).join('')}
    ${level?action('新建'+name,'new-item',{glyph:'Plus',cls:'word-choice'}):''}</div>`:''}
   ${draft.newItem?`<label class="word-new-name">${name}名称<input data-word-name maxlength="120" value="${h(draft.name||'')}" autocomplete="off" placeholder="输入${name}名称"></label>`:''}`;
 }

 function drawDraft() {
  const panel=find('[data-word-selection]');
  if(!view.draft){panel.replaceChildren();return;}
  const draft=view.draft;
  const analysis=analyze(draft.ranges);
  const selected=draft.option?.id||analysis.preferred?.id;
  const selectedNode=get(selected);
  const target=destination(draft,analysis);
  let title='归类所选原文';
  let content='';
  if(view.amend){
   title='调整原文范围';
   content=`<p class="word-context-note">将所选原文用于 ${h(pathLabel(view.amend))}。</p>`;
  }else{
   if(analysis.parents.length>1&&!draft.split){
    const description=analysis.preferred?'已预选你正在查看的路径，也可以切换。':'选区同时属于下列路径，请确认归到哪一支。';
    content+=`<p class="word-context-note">${description}</p><div class="word-choice-list">${analysis.parents.map(node=>pathChoice(node,'data-word-parent',selected,true)).join('')}</div>`;
   }
   if(!analysis.parents.length&&analysis.hits.length&&!draft.split){
    content+=`<p class="word-context-note">选区跨越已有归类边界。可以按上级逐段拆分，或将整段归入一个领域。</p><div class="word-path-actions">${action('按上级拆分','split')}${action('按领域归类','as-root')}</div>`;
   }
   if(draft.split){
    content+=`<p class="word-context-note">只归类与所选上级重合的部分，其余选区可继续处理。</p><div class="word-choice-list">${analysis.hits.filter(node=>node.level<4).sort((a,b)=>b.level-a.level).map(node=>pathChoice(node,'data-word-split',selected,true)).join('')}</div>`;
   }else if(selectedNode){
    if(draft.option?.type==='peer')title='同层另归';
    if(target?.leaf)title='已到知识点层';
    content+=`<div class="word-current-path">${icon('Link')}${h(pathLabel(selected))}</div><div class="word-path-actions">
     ${draft.option?.type==='peer'?action('归入下一层','as-child',{cls:'quiet',disabled:selectedNode.level===4}):action('同层另归','same',{cls:'quiet'})}
     ${target?.leaf?action('管理该知识点','selected-leaf',{glyph:'Pencil',cls:'quiet'}):''}</div>`;
   }
   if(target&&!target.leaf)content+=picker(draft,target);
  }
  const label=view.amend?'检查调整':draft.split?'归类重合部分':'确认归类';
  const ready=view.amend||target&&!target.leaf&&(draft.newItem?draft.name?.trim():draft.choice);
  panel.innerHTML=`<section class="word-popover" role="dialog" aria-labelledby="word-selection-heading">
   <div class="word-panel-header"><h2 id="word-selection-heading">${title}</h2><button type="button" class="word-close-button" aria-label="取消归类" data-word-action="cancel">${icon('X')}</button></div>
   <div class="word-panel-body"><div class="word-range-label">${draft.ranges.length} 段已选原文</div><div class="word-excerpt">${excerpt(draft.ranges)}</div>${content}</div>
   <div class="word-panel-actions">${action('取消','cancel',{cls:'quiet'})}${action(label,'commit',{cls:'primary',disabled:!ready||view.busy})}</div></section>`;
 }

 function cancelDraft() {
  view.draft=null;
  view.amend=null;
  view.anchor=null;
  window.getSelection()?.removeAllRanges();
  drawOverlays();
  drawDraft();
 }

 async function change(operation,input={}) {
  if(view.busy)return false;
  view.busy=true;
  patchControls();
  find('[data-word-action="commit"]')?.setAttribute('disabled','');
  try{
   const {materialId:id,materialVersion,sourceHash,layoutHash,revision:expectedRevision}=context;
   setContext(await rpc('material.organizer.change',{id,materialVersion,sourceHash,layoutHash,expectedRevision,operation,...input}));
   return true;
  }catch(error){
   if(error.code==='VERSION_CONFLICT'||error.code==='CONFLICT'){
    try{
     const next=await rpc('material.organizer.get',{id:material.id});
     if(next.materialVersion===context.materialVersion&&next.layoutHash===context.layoutHash)setContext(next);
    }catch{ /* Keep the shown source and the uncommitted selection. */ }
   }
   notify(error.message,true);
   return false;
  }finally{
   view.busy=false;
   if(activeHost()){patchControls();drawDraft();}
  }
 }

 async function commit(){
  const draft=view.draft;
  if(!draft||view.busy)return;
  if(view.amend){
   const node=get(view.amend),parent=get(node.parentId);
   if(parent&&!covers(parent.ranges,draft.ranges)){notify('新选区须完整位于上级范围内。',true);return;}
   openManage('resize',node,draft.ranges);
   return;
  }
  const target=destination(draft,analyze(draft.ranges));
  const name=draft.newItem?draft.name?.trim():draft.choice?.name;
  if(!name||!target||target.leaf)return;
  const parentId=target.parent?.id||null;
  const ranges=draft.split?intersection(draft.ranges,target.parent.ranges):draft.ranges;
  if(!await change('add',{name,ranges,parentId,entityId:draft.choice?.id})||!activeHost())return;
  if(view.focus&&!draft.split)view.focus=context.annotations.find(node=>
   node.parentId===parentId&&node.name===name&&covers(node.ranges,ranges))?.id||view.focus;
  const remaining=draft.split?subtract(draft.ranges,ranges).filter(range=>sourceText([range]).some(text=>text.trim())):[];
  cancelDraft();
  if(remaining.length)view.draft={ranges:remaining};
  draw();
  notify('归类已保存。');
 }

 function focusNode(id){
  const node=get(id);
  if(!node)return;
  const block=context.blocks.find(block=>block.end>node.ranges[0]?.start);
  const index=material.chapters.findIndex(chapter=>chapter.id===block?.chapterId);
  if(view.mode==='chapter'&&index!==view.chapterIndex){
   if(view.draft){notify('请先确认或取消当前选区。');return;}
   if(index>=0)chooseChapter(index);
  }
  view.focus=id;
  draw();
  if(block)locate(block.chapterId,block.paragraphIndex);
 }

 function closeManage(){
  const panel=find('[data-word-manage]');
  if(!panel)return;
  panel.querySelector('dialog[open]')?.close();
  panel.replaceChildren();
  view.manage=null;
 }

 function openManage(type,subject,ranges){
  closeManage();
  let title,body;
  let footer=action('取消','close-manage',{cls:'quiet'});
  if(type==='related'||type==='overlap'){
   title=type==='overlap'?'查看重叠归类':'查看附近归类';
   body=`<p class="word-context-note">选择一条路径，可突出它在文档中的范围。</p><div class="word-choice-list">${subject.map(node=>pathChoice(node,'data-word-open',view.focus)).join('')}</div>`;
  }else if(type==='manage'){
   title=subject.pending?'确认归属':'管理归类';
   body=`<div class="word-current-path">${badge(subject.level)}<strong>${h(pathLabel(subject.id))}</strong></div><div class="word-excerpt">${excerpt(subject.ranges)}</div>`;
   if(subject.pending){
    const candidates=context.annotations.filter(node=>
     node.level===subject.level-1&&!rootPath(node.id)[0]?.pending&&covers(node.ranges,subject.ranges));
    body+=candidates.length?`<div class="word-choice-list">${candidates.map(node=>pathChoice(node,'data-word-reparent')).join('')}</div>`:
     '<p class="word-context-note">暂时没有完整覆盖这段原文的直接上级。可先调整上级范围，再回来确认归属。</p>';
   }else if(rootPath(subject.id)[0]?.pending){
    body+='<p class="word-context-note">请先确认此分支上级的归属。</p>';
   }else{
    body+=`<div class="word-path-actions">${action('调整原文范围','amend',{glyph:'Link'})}${action('移除归类','remove',{glyph:'Trash2',cls:'danger'})}</div>`;
   }
  }else{
   const children=context.annotations.filter(node=>node.parentId===subject.id&&(type==='remove'||!covers(ranges,node.ranges)));
   title=type==='remove'?'移除原文归类':'保存新的原文范围';
   body=`<p>${h(pathLabel(subject.id))}</p>${children.length?`<p>${children.length} 个下级将移入「待确认」，其原文范围和子分支会保留。</p><ul>${children.map(child=>`<li>${h(child.name)}</li>`).join('')}</ul>`:'<p>原文内容保留。</p>'}`;
   footer+=action(children.length?'确认并保留下级':type==='remove'?'确认移除':'确认调整','apply-manage',{cls:type==='remove'?'danger':'primary'});
  }
  view.manage={type,subject,ranges};
  const panel=find('[data-word-manage]');
  panel.innerHTML=`<dialog class="word-dialog" aria-labelledby="word-manage-heading"><div class="word-panel-header"><h2 id="word-manage-heading">${title}</h2><button type="button" class="word-close-button" aria-label="关闭" data-word-action="close-manage">${icon('X')}</button></div><div class="word-panel-body">${body}</div><div class="word-panel-actions">${footer}</div></dialog>`;
  const dialog=panel.querySelector('dialog');
  dialog.addEventListener('cancel',event=>{event.preventDefault();closeManage();});
  dialog.showModal();
 }

 function newDestination(option,split){
  view.draft={ranges:view.draft.ranges,option,split};
  drawDraft();
 }

 function start(){
  if(view.manual||view.busy)return;
  if(!context.writable){notify('当前索引没有可归类的正文。',true);return;}
  view.scroll=scrollMemory();
  view.manual=true;
  render();
  reader()?.focus({preventScroll:true});
 }

 async function onClick(event){
  const target=event.target.closest('button');
  if(!target||view.busy)return;
  const {wordAction:key,wordFocus,wordChapterLink,wordParent,wordSplit,wordEntity,wordOverlap,wordRelated,wordOpen,wordReparent,wordHistory}=target.dataset;
  const draft=view.draft;
  if(wordFocus){focusNode(wordFocus);return;}
  if(wordChapterLink!==undefined){chooseChapter(Number(wordChapterLink));return;}
  if(wordOverlap||wordRelated){openManage(wordOverlap?'overlap':'related',(wordOverlap||wordRelated).split(',').map(get).filter(Boolean));return;}
  if(wordOpen){closeManage();focusNode(wordOpen);return;}
  if(wordHistory!==undefined){
   if(draft){notify('请先确认或取消当前选区。');return;}
   const item=context.historicalVersions?.[Number(wordHistory)];
   if(item)onHistory(item);
   return;
  }
  if(wordParent){view.focus=wordParent;newDestination({id:wordParent,type:'child'},false);draw();return;}
  if(wordSplit){newDestination({id:wordSplit,type:'child'},true);return;}
  if(wordEntity&&draft){
   const target=destination(draft,analyze(draft.ranges));
   draft.choice=choices(target.level,target.parent).find(item=>item.id===wordEntity);
   draft.name='';
   draft.newItem=false;
   draft.picker=false;
   drawDraft();
   find('[data-word-action="commit"]')?.focus({preventScroll:true});
   return;
  }
  if(wordReparent){
   if(await change('reparent',{annotationId:view.manage.subject.id,parentId:wordReparent})&&activeHost()){
    closeManage();
    draw();
    notify('已恢复上级归属。');
   }
   return;
  }
  switch(key){
   case 'manual':start();break;
   case 'current-version':onHistory(null);break;
   case 'cancel':cancelDraft();break;
   case 'picker':
    draft.picker=!draft.picker;drawDraft();
    find(draft.picker?'.word-picker button':'[data-word-action="picker"]')?.focus({preventScroll:true});
    break;
   case 'new-item':
    draft.newItem=true;draft.picker=false;draft.choice=null;drawDraft();
    find('[data-word-name]')?.focus({preventScroll:true});
    break;
   case 'as-root':newDestination({type:'root'},false);break;
   case 'split':newDestination(null,true);break;
   case 'same':
   case 'as-child':newDestination({id:draft.option?.id||analyze(draft.ranges).preferred?.id,type:key==='same'?'peer':'child'},false);break;
   case 'selected-leaf':{
    const leaf=destination(draft,analyze(draft.ranges))?.leaf;
    if(leaf){cancelDraft();openManage('manage',leaf);}
    break;
   }
   case 'commit':await commit();break;
   case 'manage':openManage('manage',get(view.focus));break;
   case 'close-manage':closeManage();break;
   case 'remove':openManage('remove',view.manage.subject);break;
   case 'amend':{
    const id=view.manage.subject.id;
    closeManage();cancelDraft();view.amend=id;
    notify('请拖选新的原文范围。');
    break;
   }
   case 'apply-manage':{
    const {type,subject,ranges}=view.manage;
    if(await change(type,{annotationId:subject.id,ranges,detach:true})&&activeHost()){
     closeManage();cancelDraft();draw();
     notify(type==='remove'?'已移除归类。':'已调整原文范围。');
    }
    break;
   }
   case 'classify-selection':capture();if(!view.draft)notify('请先在右侧选中原文。');break;
   case 'finish':
    if(view.draft){notify('请先确认或取消当前选区。');break;}
    if(!context.annotations.some(node=>!node.pending)){notify('请先保存至少一处归类。');break;}
    if(await change('finish')&&activeHost()){
     view.manual=false;view.mode='chapter';view.scroll=0;render();
    }
    break;
   case 'full':
   case 'chapter':
    if(key===view.mode||key==='chapter'&&!context.complete)break;
    if(view.draft){notify('请先确认或取消当前选区。');break;}
    view.mode=key;view.scroll=0;render();
    if(key==='full')locate(material.chapters[view.chapterIndex].id);
    break;
   case 'previous':chooseChapter(view.chapterIndex-1,true);break;
   case 'next':chooseChapter(view.chapterIndex+1,true);break;
   case 'undo':
   case 'redo':
    if(await change(key)&&activeHost()){cancelDraft();if(!context.complete&&view.mode==='chapter'){view.mode='full';render();}else draw();}
    break;
  }
 }

 function mount(element){
  if(!element||element===host)return;
  if(dispose){view.scroll=scrollMemory();dispose();}
  host=element;
  const events=new AbortController();
  const options={signal:events.signal};
  dispose=()=>{events.abort();observer.disconnect();};
  host.addEventListener('click',event=>onClick(event).catch(error=>notify(error.message,true)),options);
  host.addEventListener('input',event=>{
   if(!event.target.matches('[data-word-name]')||!view.draft)return;
   view.draft.name=event.target.value;
   find('[data-word-action="commit"]').disabled=!view.draft.name.trim()||view.busy;
  },options);
  host.addEventListener('pointerdown',event=>{
   if(event.target.closest('[data-word-action="classify-selection"]')){event.preventDefault();return;}
   if(!view.manual||view.busy||event.button!==0||!paper()?.contains(event.target)||event.target.closest('button, a'))return;
   view.pointer={ctrl:event.ctrlKey||event.metaKey,shift:event.shiftKey};
   if(!event.shiftKey)window.getSelection()?.removeAllRanges();
  },options);
  document.addEventListener('pointerup',event=>{
   if(!activeHost()||event.button!==0||!view.pointer)return;
   const gesture=view.pointer;
   view.pointer=null;
   setTimeout(()=>{if(activeHost())capture(gesture);},0);
  },options);
  document.addEventListener('keydown',event=>{
   if(!activeHost()||!view.manual||event.target.closest('input,textarea,dialog,[contenteditable]'))return;
   if(view.draft&&['Control','Shift','Meta'].includes(event.key))host.classList.add('word-extending-selection');
   if(event.key==='Escape'&&view.draft){event.preventDefault();cancelDraft();}
   if((event.ctrlKey||event.metaKey)&&['z','y'].includes(event.key.toLowerCase())&&
     (host.contains(event.target)||event.target===document.body)){
    event.preventDefault();
    const undo=event.key.toLowerCase()==='z'&&!event.shiftKey;
    find(`[data-word-action="${undo?'undo':'redo'}"]`)?.click();
   }
  },options);
  document.addEventListener('keyup',event=>{
   if(!event.ctrlKey&&!event.metaKey&&!event.shiftKey)host.classList.remove('word-extending-selection');
  },options);
  window.addEventListener('blur',()=>host.classList.remove('word-extending-selection'),options);
  render();
  if(view.manage){
   const {type,subject,ranges}=view.manage;
   openManage(type,subject,ranges);
  }
 }

 return {
  mount,start,
  unmount(){
   if(!host)return;
   view.scroll=scrollMemory();
   dispose();
   dispose=null;
   host=null;
   if(window.CSS?.highlights){
    CSS.highlights.delete('munin-word-selection');
    CSS.highlights.delete('munin-word-focus');
   }
  },
 };
}
