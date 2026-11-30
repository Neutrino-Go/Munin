'use strict';
const D=require('./domain.cjs');
const Manual=require('./manual-knowledge.cjs');
const Demos=require('./interactive-demos.cjs');
function groupReferences(node,getSection){
 const groups=new Map(),seen=new Set();
 for(const ref of node.references||[]){const id=ref.chapterId+':'+ref.paragraphIndex;if(seen.has(id))continue;seen.add(id);const section=getSection(ref.chapterId),p=section?.paragraphs.find(p=>p.index===ref.paragraphIndex);if(!p)continue;
  const origin=p.table?.covered?section.paragraphs.find(x=>x.index===p.table.origin):p,table=origin?.table,key=ref.chapterId+(table?'|table:'+table.table+'|row:'+table.row:'|paragraph:'+p.index);
  let g=groups.get(key);if(!g){const rows=table?section.paragraphs.filter(x=>x.table?.table===table.table&&x.table.row===table.row):[p];g={id:key,kind:table?'table-row':'paragraph',chapterId:ref.chapterId,chapterTitle:section.title,paragraphIndex:Math.min(...rows.map(x=>x.index)),paragraphIndexes:rows.map(x=>x.index),label:section.title+(table?' · '+(rows.find(x=>x.table.col===0)?.text||'表格记录'):' · 第'+(p.index+1)+'段'),text:rows.filter(x=>!x.table?.covered).map(x=>x.text).filter(Boolean).join(' · ').slice(0,700),version:node.materialVersion};groups.set(key,g);}
 }
 return [...groups.values()];
}
function relatedFigures(node,sections){const terms=[...new Set((node.title.match(/[A-Za-z][A-Za-z0-9-]{2,}/g)||[]).map(t=>t.toLowerCase()).filter(t=>! /^(?:sio2|siox|sin|hfo2|al2o3|sih4|nh3|o2|h2o|co2)$/.test(t)))],seen=new Set(),out=[];for(const section of sections){for(const p of section.paragraphs||[])for(const figure of p.figures||[]){const near=(node.references||[]).some(r=>r.chapterId===section.id&&Math.abs(r.paragraphIndex-p.index)<=8),caption=(figure.caption||'').toLowerCase(),named=terms.some(t=>new RegExp('(?:^|[^a-z0-9])'+t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?:$|[^a-z0-9])','i').test(caption));if((near||named)&&!seen.has(figure.assetId)){seen.add(figure.assetId);out.push({...figure,chapterId:section.id});}}}return out;}
function manualSources(service,state,node,nodes){
 const materials=new Map(state.materials.map(material=>[material.id,material])),sections=new Map();
 function locate(ref){
  const key=JSON.stringify([ref.materialId,ref.materialVersion,ref.chapterId]);
  if(!sections.has(key))sections.set(key,service.store.getSection(ref.materialId,ref.materialVersion,ref.chapterId));
  const material=materials.get(ref.materialId),section=sections.get(key);
  const paragraph=section?.paragraphs?.find(row=>row.index===ref.paragraphIndex);
  const available=!!material&&typeof paragraph?.text==='string'&&paragraph.role!=='document-instruction'&&D.hash(paragraph.text)===ref.textHash;
  return {material,section,paragraph,available,current:available&&Manual.currentSource(material,ref)};
 }
 const groups=Manual.sourceList(node).map(ref=>{
  const {material,section,available,current}=locate(ref);
  const payload=available&&groupReferences({references:[ref],materialVersion:ref.materialVersion},()=>section)[0];
  return {...payload,
   id:JSON.stringify([ref.materialId,ref.materialVersion,ref.chapterId,ref.paragraphIndex]),kind:payload?.kind||'paragraph',
   materialId:ref.materialId,materialName:material?.name||ref.materialName,
   chapterId:ref.chapterId,chapterTitle:ref.chapterTitle,
   paragraphIndex:ref.paragraphIndex,paragraphIndexes:payload?.paragraphIndexes||[ref.paragraphIndex],
   label:ref.label||payload?.label||ref.chapterTitle+' · 第'+(ref.paragraphIndex+1)+'段',
   text:payload?.text||'',version:ref.materialVersion,available,current};
 });
 const figures=(node.content?.figures||[]).flatMap(ref=>{
  const {paragraph,available,current}=locate(ref);
  const figure=available&&paragraph.figures?.find(item=>item.assetId===ref.assetId);
  return [{...ref,...figure,caption:ref.label||figure?.caption||ref.caption,current:!!figure&&current,available:!!figure}];
 });
 // Points created before the rich editor used the nearby figures from their one source.
 if(!node.content&&groups[0]?.available){
  const {section}=locate(node.source);
  figures.push(...relatedFigures(node,[section]));
 }
 const relatedById=new Map(nodes.map(item=>[item.id,item]));
 const related=(node.content?.relatedIds||[]).flatMap(id=>{
  const point=relatedById.get(id);
  return point?.adopted&&!point.referenceOnly?[{id,title:point.title,topic:point.topic,materialId:point.materialId}]:[];
 });
 return {nodeId:node.id,sourceVersion:node.materialVersion,currentVersion:node.currentSourceVersion,
  needsSync:node.needsSync||groups.some(group=>!group.current),groups,figures,
  demos:Demos.forManual(state,node.content?.demoIds),related};
}
function combine(authorItems,originalItems,key){
 const merged=new Map(originalItems.map(item=>[key(item),item]));
 for(const item of authorItems)merged.set(key(item),item);
 return [...merged.values()];
}
async function sources(service,input){
 const state=service.read(),nodes=require('./galaxy.cjs').nodes(state),n=nodes.find(node=>node.id===input.nodeId);
 if(!n)D.fail('NOT_FOUND','知识点或来源版本已变化');
 if(n.manual)return manualSources(service,state,n,nodes);
 const cache=new Map(),m=state.materials.find(material=>material.id===n.materialId),job=state.jobs.find(j=>j.id===n.jobId);
 const chapters=n.needsSync?[...new Set([...(job?.sourceParagraphs||[]).map(p=>p.chapterId),...(n.references||[]).map(r=>r.chapterId)])].filter(Boolean):
  (m.chapters||[]).map(ch=>ch.id);
 for(const chapterId of chapters){
  if(n.needsSync&&!service.store.getSection(m.id,n.materialVersion,chapterId))continue;
  const result=await require('./material-rich.cjs').read(service,{id:m.id,version:n.materialVersion,chapterId});
  cache.set(chapterId,result.section);
 }
 const origin={materialId:m.id,materialName:m.name},status={current:!n.needsSync,available:true};
 const groups=groupReferences(n,ch=>cache.get(ch)).map(group=>({...group,...origin,...status}));
 const figures=relatedFigures(n,[...cache.values()]).map(figure=>({...figure,...origin,...status,materialVersion:n.materialVersion}));
 const demos=Demos.forNode(state,n);
 const result={nodeId:n.id,sourceVersion:n.materialVersion,currentVersion:m.version,needsSync:!!n.needsSync,groups,figures,demos};
 if(!n.content)return result;
 const added=manualSources(service,state,n,nodes);
 return {...result,related:added.related,
  groups:combine(added.groups,groups,item=>JSON.stringify([item.materialId,item.version,item.chapterId,item.paragraphIndex])),
  figures:combine(added.figures,figures,item=>JSON.stringify([item.materialId,item.materialVersion,item.assetId])),
  demos:combine(added.demos,demos,item=>item.id)};
}
module.exports={groupReferences,relatedFigures,sources};
