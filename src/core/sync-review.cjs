'use strict';
// Read-only, versioned source comparison. Viewing a sync page never sends AI,
// adopts knowledge, or changes any question/attempt.
const D=require('./domain.cjs'),Diff=require('./material-update-diff.cjs');
const clean=v=>String(v||'').replace(/\s+/g,' ').trim();
const excerpt=v=>{const t=clean(v);return t.length>320?t.slice(0,320)+'…':t;};
function paragraph(chapter,anchor){return chapter?.paragraphs?.find(p=>p.index===anchor?.index);}
function rich(p){if(!p?.runs?.length)return null;let left=320;const out=[];for(const run of p.runs){if(left<=0)break;const t=String(run.text||'');out.push({...D.clone(run),text:t.slice(0,left)});left-=t.length;}return out;}
function selectScope(s,input={}){
 const r=input.scope||{},keys=['fieldId','domain','topic','materialId','group','nodeId'];
 if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).some(k=>!keys.includes(k))||keys.some(k=>r[k]!==undefined&&(typeof r[k]!=='string'||r[k].length>500)))D.fail('VALIDATION','同步范围无效');
 const nodes=require('./galaxy.cjs').nodes(s),selected=nodes.find(n=>n.id===r.nodeId),material=s.materials.find(m=>m.id===r.materialId),topic=r.topic||selected?.topic||material?.topic;
 const matches=t=>{if(topic&&t!==topic)return false;const a=s.galaxy?.assignments?.[t],n=nodes.find(n=>n.topic===t&&n.adopted&&n.fieldId!=='unclassified'),pending=a?a.status!=='adopted':!n,field=pending?'unclassified':a?.fieldId||n?.fieldId,domain=pending?'':a?.domain||n?.domain;return (!r.fieldId||(r.fieldId==='unknown'||r.fieldId==='unclassified'?pending:!pending&&field===r.fieldId))&&(!r.domain||!pending&&domain===r.domain);};
 const ns=nodes.filter(n=>matches(n.topic)&&(!r.materialId||n.materialId===r.materialId)&&(!r.group||n.group===r.group)&&(!r.nodeId||n.id===r.nodeId)),restricted=!!(r.group||r.nodeId),ids=new Set(ns.map(n=>n.materialId));
 return {route:r,nodes:ns,materials:s.materials.filter(m=>matches(m.topic)&&m.status!=='archived'&&!m.archived&&(!r.materialId||m.id===r.materialId)&&(!restricted||ids.has(m.id))),restricted};
}
function readChapters(service,m,version){return service.store.db.prepare('SELECT json FROM document_sections WHERE material_id=? AND version=? ORDER BY rowid').all(m.id,version).map(row=>JSON.parse(row.json));}
function chapterChanges(service,m,scope){
 const current=readChapters(service,m,m.version),previous=m.version>1?readChapters(service,m,m.version-1):[],diff=Diff.compareDocuments(previous,current),groups=new Map(),allowed=new Set();
 if(scope.restricted){for(const n of scope.nodes.filter(n=>n.materialId===m.id))for(const ref of n.references||[])allowed.add((n.materialVersion||m.version)+'|'+ref.chapterId+'|'+ref.paragraphIndex);}
 const chapterFor=(id,list)=>list.find(c=>c.id===id||c.title===id);
 for(const change of diff.changes){if(change.kind==='structure')continue;const after=chapterFor(change.afterAnchor?.chapterId,current)||chapterFor(change.afterChapter,current),before=chapterFor(change.beforeAnchor?.chapterId,previous)||chapterFor(change.beforeChapter,previous),chapter=after||before;
  if(!chapter)continue;if(scope.restricted&&!allowed.has(m.version+'|'+after?.id+'|'+change.afterAnchor?.index)&&!allowed.has((m.version-1)+'|'+before?.id+'|'+change.beforeAnchor?.index))continue;
  const key=after?.id||before.id;if(!groups.has(key))groups.set(key,{id:key,title:chapter.title,chapterId:after?.id||null,version:m.version,changes:[]});
  const beforeParagraph=paragraph(before,change.beforeAnchor),afterParagraph=paragraph(after,change.afterAnchor);
  const entry={kind:change.kind,before:excerpt(change.before),after:excerpt(change.after),beforeRuns:rich(beforeParagraph),afterRuns:rich(afterParagraph),figureChanged:!!(beforeParagraph?.figures?.length||afterParagraph?.figures?.length),tableChanged:!!(beforeParagraph?.table||afterParagraph?.table),paragraphIndex:change.afterAnchor?.index??null,beforeChapterId:before?.id||null,beforeParagraphIndex:change.beforeAnchor?.index??null};
  const target=groups.get(key);target.changes.push(entry);
 }
 return {kind:diff.kind,structureChanged:!!diff.summary.structureChanged,chapters:[...groups.values()]};
}
function pendingQuestions(s,m,scope){
 const ids=new Set(scope.nodes.map(n=>n.id)),jobs=s.jobs.filter(j=>j.kind==='knowledgeQuestions'&&j.materialId===m.id&&j.sourceHash===m.hash&&j.materialVersion===m.version&&j.status==='succeeded');
 return s.questions.filter(q=>q.sourceId===m.id&&q.topic===m.topic&&!['approved','archived','needsVerification'].includes(q.status)&&(!scope.restricted||q.knowledgeNodeIds?.some(id=>ids.has(id)))&&(
  q.generation? q.generation.sourceHash===m.hash&&q.generation.materialVersion===m.version:
  q.sourceHash?q.sourceHash===m.hash&&(q.sourceVersion==null||q.sourceVersion===m.version):
  q.updatedAt>=m.updatedAt&&jobs.some(j=>q.knowledgeNodeIds?.length&&q.knowledgeNodeIds.every(id=>j.allowedKnowledgeIds?.includes(id)))
 )).map(q=>q.id);
}
function review(service,input={}){
 const s=service.read(),scope=selectScope(s,input),G=require('./galaxy.cjs'),allNodes=G.nodes(s),materials=scope.materials.map(m=>{
  const history=s.jobs.filter(j=>j.kind==='knowledgeQuestions'&&j.materialId===m.id&&j.sourceHash===m.hash&&j.materialVersion===m.version),parts=G.latestParts(s,m),latest=new Map(),organization=require('./organization.cjs').latest(s,m);
  for(const j of history.filter(j=>j.analysisKey===parts[0]?.analysisKey))latest.set(j.questionModule||j.part||0,j);
  const jobs=[...parts,...G.semanticJobs(s,m),...(organization?[organization]:[]),...latest.values()],active=jobs.some(j=>['queued','running','paused'].includes(j.status)),failed=jobs.some(j=>['failed','needsReview','blocked','uncertain','interrupted'].includes(j.status)),currentNodes=scope.nodes.filter(n=>n.materialId===m.id&&!n.needsSync),unreviewed=currentNodes.filter(n=>!n.adopted).length;
  const full=allNodes.filter(n=>n.materialId===m.id),current=full.filter(n=>n.materialVersion===m.version&&n.sourceHash===m.hash),snapshot=m.knowledge,sourcePending=!!m.needsRebind||full.some(n=>n.needsSync)||!current.length||current.some(n=>!n.adopted)||(m.version>1&&(snapshot?.materialVersion!==m.version||snapshot?.sourceHash!==m.hash)),questionIds=pendingQuestions(s,m,scope);
  if(!sourcePending&&!active&&!failed&&!questionIds.length)return null;
  const diff=sourcePending?chapterChanges(service,m,scope):{kind:'unchanged',structureChanged:false,chapters:[]};
  return {id:m.id,name:m.name,topic:m.topic,version:m.version,previousVersion:m.version>1?m.version-1:null,...diff,questionIds,unreviewedKnowledge:unreviewed,analysis:active?'running':unreviewed&&!failed?'review':failed?'attention':jobs.length?'complete':'none'};
 }).filter(Boolean);
 return {scope:D.clone(scope.route),materials,questionIds:materials.flatMap(m=>m.questionIds)};
}
module.exports={review,selectScope,chapterChanges,pendingQuestions};
