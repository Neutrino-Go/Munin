import {button,h,icon,nav,note,pill} from './ui.js';
import {scienceHtml} from './science-text.js';
import {figureHtml} from './document-blocks.js';
import {interactiveDemosHtml} from './interactive-demos.js';
import {knowledgeTextSections} from './knowledge-point-content.js';

export function manualSourceHref(source) {
 return 'munin-source:'+[
  source.materialId,source.chapterId,source.materialVersion??source.version,source.paragraphIndex
 ].map(value=>encodeURIComponent(value)).join('/');
}

function sourceRoute(route, group) {
 if(!group.materialId||!group.chapterId||!group.version||group.available===false)return null;
 return {name:'reader',id:group.materialId,chapterId:group.chapterId,paragraphIndex:group.paragraphIndex,
  ...(group.paragraphIndexes?.length&&{paragraphIndexes:group.paragraphIndexes}),
  version:group.version,returnLocation:{...route}};
}

export function pointSourceLinks(groups, routeForGroup) {
 const byHref=new Map(groups.map(group=>[manualSourceHref(group),group]));
 return (href,label)=>{
  const group=byHref.get(href),target=group&&routeForGroup(group);
  return target?nav(label,target,{cls:'manual-point-inline-source'}).replace('<button ','<button role="link" '):null;
 };
}

function manualSourceSection(groups, route) {
 if(!groups.length)return '';
 return '<h2>原文依据</h2><div class="manual-point-sources">'+groups.map(group=>{
  const target=sourceRoute(route,group);
  const label=group.label||group.chapterTitle||'原文依据';
  const position=[group.materialName,group.chapterTitle,
   Number.isSafeInteger(group.paragraphIndex)?'第 '+(group.paragraphIndex+1)+' 段':''].filter(Boolean).join(' · ');
  const status=!target?'原文索引已不可用':group.current===false?'已固定旧版索引':'';
  return '<article class="source-evidence-row"><div><strong>'+h(label)+'</strong>'+
   (position&&position!==label?'<p class="muted">'+h(position)+'</p>':'')+
   (status?'<p class="muted">'+status+'</p>':'')+
   (group.text?'<p>'+scienceHtml(group.text)+'</p>':'')+'</div>'+
   (target?nav(icon('Link')+(group.current===false?'查看旧版原文':'查看原文'),target):'')+'</article>';
 }).join('')+'</div>';
}

export function manualPointBody(C,node) {
 const {route,state}=C;
 const receipt=C.nodeSources?.nodeId===node.id?C.nodeSources:null;
 const groups=receipt?.groups||[];
 const sourceLink=pointSourceLinks(groups,group=>sourceRoute(route,group));
 const content=node.content||{};
 const hasReferences=Boolean(node.source||content.sources?.length||content.figures?.length||content.demoIds?.length);
 const related=receipt?.related||(content.relatedIds||[]).map(id=>state.galaxy?.nodes.find(item=>item.id===id))
  .filter(item=>item?.adopted&&!item.referenceOnly);
 const figures=(receipt?.figures||[]).map(figureHtml).filter(Boolean);
 return knowledgeTextSections({conclusion:node.conclusion,...content},{sourceLink})+
  interactiveDemosHtml(receipt?.demos)+
  (figures.length?'<section class="knowledge-figures"><h2>原文图示</h2>'+figures.join('')+'</section>':'')+
  manualSourceSection(groups,route)+
  (hasReferences&&!receipt?(C.nodeSourcesError?note(C.nodeSourcesError,'warn'):'<p class="muted" role="status">正在载入关联内容…</p>'):'')+
  (related.length?'<section><h2>已确认关联</h2><div class="actions">'+related.map(item=>nav(icon('Link')+h(item.title),{
   name:'map',view:'detail',topic:item.topic,nodeId:item.id,materialId:item.materialId,returnLocation:{...route}
  })).join('')+'</div></section>':'');
}

export function manualPointDetail(C,node) {
 return '<article class="galaxy-detail manual-point-detail"><div class="actions">'+pill('本地归纳','good')+
  button(icon('Pencil')+'编辑知识点','knowledge.directory.pointEdit',{id:node.id})+'</div>'+manualPointBody(C,node)+'</article>';
}
