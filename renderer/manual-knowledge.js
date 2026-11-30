import {button as b, combo, dialogValue, empty, field, h, icon, nav, pill} from './ui.js';
import {directoryGroups,savedDirectoryGroups} from './knowledge-directory-groups.js';
import {directoryGroupOrderId,groupOrderKey,orderGalaxyTreeItems,pointChildrenOrderKey,pointOrderKey,readGalaxyTreeOrder} from './galaxy-topic-order.js';
import {manualPointBody} from './manual-point-detail.js';
import {manualPointEditor} from './manual-point-editor.js';
import {pointLocationEditor} from './knowledge-point-location.js';
import {topicScopeIdentity} from './sync-review-scope.js';

const manualData = state => state.system?.manualKnowledge || {groups:[],points:[]};
const belongs = (state,topic) => typeof topic === 'string' && Object.hasOwn(state.knowledge,topic);
const topicFor = (state,route,topic) => [topic,route.topic,Object.keys(state.knowledge)[0]].find(id=>belongs(state,id));
const groupsFor = (state,topic) => savedDirectoryGroups(state).filter(group=>group.topic===topic);
const topicPoints = (state,topic) => manualData(state).points.filter(point=>point.topic===topic);

function workspaceRoute(route,topic,selected){
 return {name:'manualKnowledge',topic,...(selected&&{selected}),
  returnLocation:route.name==='manualKnowledge'?route.returnLocation||{name:'map',topic}:{...route}};
}

function treeRow(route,topic,entry,glyph,enter){
 const isTopic=entry.id==='topic',active=(route.selected||'topic')===entry.id;
 const input=isTopic?{topic}:entry.group?{topic,groupId:entry.id}:{topic,parentId:entry.id};
 return `<div class="manual-knowledge-row${active?' is-selected':''}">${nav(icon(glyph)+`<span>${h(entry.displayTitle||entry.title)}</span>`,workspaceRoute(route,topic,entry.id),
  {cls:'manual-knowledge-select',aria:entry.title}).replace('<button ',`<button aria-current="${active?'true':'false'}" `)}
  ${b(icon('Plus'),isTopic?'manual.knowledge.group':'manual.knowledge.new',input,{cls:'manual-knowledge-plus',aria:enter+' · '+entry.title})}</div>`;
}

export function manualKnowledgeView(C){
 const {state,route}=C,topic=topicFor(state,route);
 const back=nav(icon('ArrowLeft')+'返回上一页',route.returnLocation||{name:'map'},{cls:'quiet'});
 if(!topic)return `<section class="manual-knowledge"><div class="manual-knowledge-head">${back}<h1>手动归纳</h1></div>${empty('先建立一个主题，再添加分组和知识点。',b(icon('Plus')+'新建主题','manual.knowledge.topic',{newTopic:true},{primary:true}))}</section>`;
 const groups=groupsFor(state,topic),points=topicPoints(state,topic);
 const groupsById=new Map(groups.map(group=>[group.id,group]));
 const entries=directoryGroups(groups,topic,(state.galaxy?.nodes||[]).filter(node=>node.topic===topic)).filter(entry=>entry.record);
 const treeOrder=readGalaxyTreeOrder();
 const treeList=(records,key,render,getId=record=>record.id)=>{
  if(!records.length)return '';
  const ordered=orderGalaxyTreeItems(records,treeOrder[key],getId);
  return `<ul data-tree-order-parent="${h(key)}">${ordered.map(record=>`<li data-tree-order-id="${h(getId(record))}">${render(record)}</li>`).join('')}</ul>`;
 };
 const byParent=new Map();
 const rootPoints=new Map();
 for(const point of points){
  const list=point.parentId?byParent:rootPoints,key=point.parentId||(groupsById.has(point.groupId)?point.groupId:null);
  if(!list.has(key))list.set(key,[]);
  list.get(key).push(point);
 }
 const renderPoint=point=>treeRow(route,topic,point,'Lightbulb','新增子知识点')+
  treeList(byParent.get(point.id)||[],pointChildrenOrderKey(topic,point.id),renderPoint);
 const renderGroup=entry=>treeRow(route,topic,{...entry.record,group:true},'Folder','新增知识点')+
  treeList(rootPoints.get(entry.record.id)||[],pointOrderKey(topic,directoryGroupOrderId(entry)),renderPoint);
 const selected=points.find(point=>point.id===route.selected);
 const group=groupsById.get(route.selected);
 const summary=selected?
  `<article class="manual-knowledge-summary galaxy-detail">${manualPointBody(C,selected)}</article>`:
  group?.materialId?`
   <article class="manual-knowledge-summary"><p class="muted">关联 ${(group.chapters||[]).length} 个原文章节</p>
   <div class="actions">${(group.chapters||[]).map(chapter=>nav(icon('BookOpen')+h(chapter.title),{name:'reader',id:group.materialId,chapterId:chapter.id,version:group.materialVersion,returnLocation:{...route}},{cls:'quiet'})).join('')}</div></article>`:
  `<article class="manual-knowledge-summary"><p>${group?'在本分组中添加知识点，可继续添加子知识点。':'可先创建分组，或在主题下直接添加知识点。'}</p></article>`;
 const toolbar=b(icon('Plus')+(selected?'新增子知识点':'新增知识点'),'manual.knowledge.new',
  {topic,...(selected&&{parentId:selected.id}),...(group&&{groupId:group.id})},{primary:true})+
  (selected?b(icon('Pencil')+'编辑','manual.knowledge.new',{id:selected.id}):
   group?.materialId?nav(icon('Layers')+'调整章节',{name:'material',id:group.materialId,chapterOutline:'groups',returnLocation:{...route}}):
   group?b(icon('Pencil')+'调整分组','manual.knowledge.group',{topic,id:group.id}):'');
 return `<section class="manual-knowledge"><div class="manual-knowledge-head"><div>${back}<h1>手动归纳</h1><p class="muted">${h(state.knowledge[topic])} · ${points.length} 条知识点</p></div>
  <div class="actions">${b(icon('Folder')+'切换主题','manual.knowledge.topic',{topic})}${nav(icon('BookOpen')+'词条',{name:'terms',returnLocation:{...route}})}</div></div>
  <div class="manual-knowledge-grid"><section class="card manual-knowledge-tree" aria-label="知识结构"><header><h2>知识结构</h2>${b(icon('Plus')+'新建分组','manual.knowledge.group',{topic},{cls:'quiet'})}</header>
  <ul><li>${treeRow(route,topic,{id:'topic',title:state.knowledge[topic]},'Network','新建分组')}${treeList(entries,groupOrderKey(topic),renderGroup,directoryGroupOrderId)}${treeList(rootPoints.get(null)||[],pointOrderKey(topic,''),renderPoint)}</li></ul></section>
  <section class="card manual-knowledge-detail"><header><h2>${h(selected?.title||group?.title||state.knowledge[topic])}</h2>${selected?pill('本地归纳'):''}</header>${summary}<div class="actions">${toolbar}</div></section></div></section>`;
}

function topicOptions(state,topic){
 const nodes=(state.galaxy?.nodes||[]).filter(node=>node.topic===topic);
 return [{value:'topic',label:'不分组，直接放在主题下'},...directoryGroups(groupsFor(state,topic),topic,nodes).map(({title,record,ambiguous})=>({
  value:record?'group:'+record.id:'generated:'+title,
  label:title+(ambiguous?' · '+(record?.materialName||(record?'手动分组':'资料分析分组')):'')
 }))];
}

function pointLocations(state,topic,point){
 const points=topicPoints(state,topic),indexed=new Map(points.map(item=>[item.id,item]));
 const descendantOf=(item,ancestor)=>{
  let parent=item;
  for(let depth=0;parent&&depth<64;depth++,parent=indexed.get(parent.parentId))if(parent.id===ancestor)return true;
  return false;
 };
 return [...topicOptions(state,topic),...points.filter(item=>!point||!descendantOf(item,point.id)).map(item=>({value:'point:'+item.id,label:'知识点 · '+item.title}))];
}

function inputSource(state,route,input){
 const material=state.materials.find(item=>item.id===input.materialId);
 const chapter=material?.chapters.find(item=>item.id===input.chapterId);
 if(!chapter)return null;
 return {materialId:material.id,materialVersion:input.materialVersion||route.version||material.version,sourceHash:material.hash,
  chapterId:chapter.id,chapterTitle:chapter.title,materialName:material.name,paragraphIndex:input.paragraphIndex};
}

function openPointEditor({state,rpc,showDialog,toast,onSaved},{old,source,location,locationEditor,title,save}){
 const editor=manualPointEditor({state,rpc,toast,old,source,location:locationEditor?.markup||location,locationPreview:!!locationEditor});
 let committed=false;
 const layer=showDialog({title,wide:true,body:editor.body,confirm:'保存知识点',onConfirm:async layer=>{
  await save({title:dialogValue(layer,'manual-point-title'),displayTitle:dialogValue(layer,'manual-point-display-title'),
   conclusion:dialogValue(layer,'manual-point-conclusion'),content:editor.value()});
  committed=true;
  toast('知识点已保存。');
  return true;
 },onClose:()=>{if(committed)onSaved?.();}});
 editor.mount(layer);
 locationEditor?.mount(layer);
 return layer;
}

export function openManualPoint(context,input={}){
 const {state,route,rpc,navigate,toast,onCreated}=context;
 const old=manualData(state).points.find(point=>point.id===input.id);
 const source=old?.source||inputSource(state,route,input);
 const sourceTopic=state.materials.find(item=>item.id===source?.materialId)?.topic;
 const explicitTopic=old?.topic||input.topic||sourceTopic||(!input.fieldId&&!input.subjectId&&route.topic);
 const topic=belongs(state,explicitTopic)?explicitTopic:!input.fieldId&&!input.subjectId?topicFor(state,route):undefined;
 if(input.materialId&&(!source||!Number.isSafeInteger(source.paragraphIndex))){toast('请重新选择有效的原文段落。',true);return;}
 const parentId=old?.parentId||input.parentId,groupId=old?.groupId||input.groupId;
 const generatedGroup=old?state.galaxy?.nodes.find(node=>node.id===old.id&&node.manualGeneratedGroup)?.group:input.generatedGroup;
 const locationEditor=pointLocationEditor(state,{topic,fieldId:input.fieldId,subjectId:input.subjectId,domain:input.domain,
  location:parentId?'point:'+parentId:groupId?'group:'+groupId:generatedGroup?'generated:'+generatedGroup:'topic',fixedTopic:!!(old||input.parentId),
  fixedLocation:!old&&!!input.parentId,locationsFor:target=>pointLocations(state,target,old)});
 return openPointEditor(context,{old,source,locationEditor,title:old?'编辑知识点':parentId?'新增子知识点':'新增知识点',save:async fields=>{
  const result=await rpc('manual.knowledge.save',{id:old?.id,expectedVersion:old?.version,...locationEditor.value(),...fields});
  await (onCreated?onCreated(result):navigate(workspaceRoute(route,result.topic,result.id)));
 }});
}

export function openGeneratedPoint(context,old){
 const {state,rpc}=context;
 const identity=topicScopeIdentity(state,old.topic),fieldName=state.galaxy?.fields?.find(field=>field.id===identity.fieldId)?.name;
 const path=[fieldName,identity.domain||(identity.pending?'归属待确认':''),state.knowledge[old.topic],old.group].filter(Boolean).join(' › ');
 const location=field('所属位置','generated-point-location',path,{attrs:'readonly'});
 return openPointEditor(context,{old,source:old.source,location,title:'编辑知识点',save:fields=>rpc('knowledge.editor.save',{
  nodeId:old.id,expectedHash:old.expectedHash,...fields
 })});
}

export function openManualGroup(context,input={}){
 const {state,route,rpc,navigate,showDialog,toast,onCreated}=context;
 const old=manualData(state).groups.find(group=>group.id===input.id);
 const topic=old?.topic||input.topic||input.topicIds?.[0]||topicFor(state,route);
 if(!topic)return openManualTopic(context,{newTopic:true});
 let target=topic;
 const location=onCreated&&!old?combo('保存到','manual-group-topic',target,Object.entries(state.knowledge)
  .filter(([id])=>!input.topicIds||input.topicIds.includes(id)).map(([value,label])=>({value,label})),
  {onChange:(_,value)=>{target=value;}}):'';
 return showDialog({title:old?(input.rename?'重命名分组':'调整分组'):'新建知识分组',body:field('分组名称','manual-group-title',old?.title||'',{attrs:'maxlength="60" placeholder="例如：域名与查询"'})+location,
  confirm:'保存分组',onConfirm:async layer=>{
   const result=await rpc('manual.knowledge.group.save',{id:old?.id,expectedVersion:old?.version,topic:target,title:dialogValue(layer,'manual-group-title')});
   await (onCreated?onCreated(result):navigate(workspaceRoute(route,target,result.id)));toast('分组已保存。');return true;
  }});
}

export function openManualTopic({state,route,rpc,navigate,showDialog},input={}){
 const choices=Object.entries(state.knowledge).map(([value,label])=>({value,label}));
 if(input.newTopic||!choices.length)return showDialog({title:'新建知识主题',body:field('主题名称','manual-topic-title','',{attrs:'maxlength="60" placeholder="例如：计算机入门"'}),
  confirm:'创建主题',onConfirm:async layer=>{
   const result=await rpc('topic.create',{name:dialogValue(layer,'manual-topic-title')});await navigate(workspaceRoute(route,result.id));return true;
  }});
 let selected=topicFor(state,route,input.topic);
 return showDialog({title:'切换知识主题',body:combo('知识主题','manual-topic',selected,choices,{onChange:(_,value)=>{selected=value;}}),
  confirm:'打开主题',onConfirm:async()=>{await navigate(workspaceRoute(route,selected));return true;}});
}
