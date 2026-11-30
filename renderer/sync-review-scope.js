// Display-only scope projection shared by map warnings and sync/review pages.
// It never scans files, changes assignments, or starts analysis/model requests.
import {savedDirectoryGroups,pointMatchesDirectoryGroup} from './knowledge-directory-groups.js';
const pendingField=id=>id==='unknown'||id==='unclassified';
export function subjectForScope(state,{subjectId,fieldId,domain}){
 const subjects=state.galaxy?.subjects||[];
 if(subjectId)return subjects.find(item=>item.id===subjectId);
 if(!domain||pendingField(fieldId))return undefined;
 const inField=item=>!fieldId||item.fieldId===fieldId;
 const named=subjects.filter(item=>inField(item)&&item.name===domain);
 if(named.length)return named.length===1?named[0]:undefined;
 const historical=subjects.filter(item=>inField(item)&&item.legacyName===domain);
 return historical.length===1?historical[0]:undefined;
}
function revisionAwaitingReview(material,nodes){
 if(!(material.version>1))return false;
 const snapshot=material.knowledge;
 if(snapshot?.materialVersion!==material.version||snapshot?.sourceHash!==material.hash)return true;
 // Complete extraction changes the visible nodes before the user adopts them.
 // The accepted snapshot is current only after every current node is reviewed.
 const current=nodes.filter(n=>(n.materialVersion??n.sourceVersion)===material.version&&n.sourceHash===material.hash);
 return !current.length||current.some(n=>!n.adopted);
}
export function topicScopeIdentity(state,topic){
 const assignment=state.galaxy?.assignments?.[topic],node=state.galaxy?.nodes?.find(n=>n.topic===topic&&n.fieldId&&!pendingField(n.fieldId));
 const subject=assignment?.subjectId?subjectForScope(state,assignment):null;
 const fieldId=subject?.fieldId||assignment?.fieldId||node?.fieldId||'',domain=subject?.name||assignment?.domain||node?.domain||'';
 const pending=assignment?assignment.status!=='adopted'||!fieldId||pendingField(fieldId):!node?.adopted||!fieldId||pendingField(fieldId);
 const fieldPending=pending&&assignment?.source==='manual'&&assignment?.status==='pending'&&state.galaxy?.fields?.some(item=>item.id===fieldId);
 const subjectId=pending?undefined:subject?.id||state.galaxy?.subjects?.find(item=>item.fieldId===fieldId&&item.name===domain)?.id;
 return {topic,fieldId:pending&&!fieldPending?'unclassified':fieldId,domain:pending?'':domain,subjectId,pending};
}
function resolvedRoute(state,route){
 const selected=(state.galaxy?.nodes||[]).find(n=>n.id===route.nodeId),question=['question','edit'].includes(route.name)?state.questions?.find(q=>q.id===route.id):null,job=route.name==='job'?state.jobs?.find(j=>j.id===route.id):null,materialId=route.materialId||route.sourceId||(route.name==='reader'?route.id:undefined)||selected?.materialId||question?.sourceId||job?.materialId,material=(state.materials||[]).find(m=>m.id===materialId),topic=route.topic||selected?.topic||material?.topic||question?.topic||job?.topic;
 const hasOwnScope=!!(topic||materialId||route.fieldId||route.domain||route.subjectId||route.group||route.nodeId),inherited=!hasOwnScope&&route.mapWorkspace&&route.name!=='map'?scopeValues(route.returnLocation||{}):{};
 const subject=subjectForScope(state,{...inherited,...route});
 return {...inherited,...route,...(subject?{fieldId:subject.fieldId,domain:subject.name,subjectId:subject.id}:{}),...(topic?{topic}:{}),...(materialId?{materialId}:{})};
}
function scopeValues(route){return Object.fromEntries(['fieldId','domain','subjectId','topic','materialId','group','groupId','groupKind','nodeId'].filter(key=>typeof route[key]==='string'&&route[key]).map(key=>[key,route[key]]));}
export function syncReviewRoute(route={}){
 const out={name:'map',view:'tasks',...scopeValues(route)};
 if(!out.materialId&&typeof route.sourceId==='string')out.materialId=route.sourceId;
 if(route.name==='reader'&&!out.materialId&&typeof route.id==='string')out.materialId=route.id;
 return out;
}
export function syncReviewScope(state,route={}){
 const r=resolvedRoute(state,route),allNodes=state.galaxy?.nodes||[],identity=new Map(),matchesTopic=topic=>{
  if(r.topic&&topic!==r.topic)return false;let p=identity.get(topic);if(!p){p=topicScopeIdentity(state,topic);identity.set(topic,p);}
  return (!r.fieldId||(pendingField(r.fieldId)?pendingField(p.fieldId):p.fieldId===r.fieldId))&&(!r.domain||p.domain===r.domain&&!p.pending);
 };
 const nodes=allNodes.filter(n=>matchesTopic(n.topic)&&(!r.materialId||n.materialId===r.materialId)&&pointMatchesDirectoryGroup(n,r)&&(!r.nodeId||n.id===r.nodeId)),nodeMaterials=new Set(nodes.map(n=>n.materialId)),knowledgeIds=nodes.map(n=>n.id),knowledgeSet=new Set(knowledgeIds),restrictedToNodes=!!(r.group||r.groupId||r.nodeId);
 const materials=(state.materials||[]).filter(m=>m.status!=='archived'&&!m.archived&&matchesTopic(m.topic)&&(!r.materialId||m.id===r.materialId)&&(!restrictedToNodes||nodeMaterials.has(m.id))),materialIds=materials.map(m=>m.id),materialSet=new Set(materialIds);
 const groupIds=r.group&&!r.nodeId&&r.groupKind!=='generated'?new Set(savedDirectoryGroups(state)
  .filter(group=>group.title===r.group&&matchesTopic(group.topic)).map(group=>group.id)):new Set();
 const compatibleOldName=r.groupId&&groupIds.size===1&&groupIds.has(r.groupId)&&
  !allNodes.some(node=>!node.manual&&matchesTopic(node.topic)&&node.group===r.group);
 const matchesDirectoryGroup=q=>r.group&&!r.nodeId&&
  (q.knowledgeGroupId?(r.groupId?q.knowledgeGroupId===r.groupId:groupIds.has(q.knowledgeGroupId)):
   (!r.groupId||compatibleOldName)&&q.knowledgeGroupName===r.group);
 const questions=(state.questions||[]).filter(q=>q.status!=='archived'&&matchesTopic(q.topic)&&(!r.questionIds||r.questionIds.includes(q.id))&&(!r.materialId||q.sourceId===r.materialId)&&
  (matchesDirectoryGroup(q)||((!restrictedToNodes||q.knowledgeNodeIds?.some(id=>knowledgeSet.has(id)))&&
   (!q.sourceId||materialSet.has(q.sourceId)||!Array.isArray(state.materials)&&nodeMaterials.has(q.sourceId)))));
 const states=new Map((state.galaxy?.materialStates||[]).map(m=>[m.materialId,m])),byMaterial=new Map();
 for(const node of allNodes){if(!byMaterial.has(node.materialId))byMaterial.set(node.materialId,[]);byMaterial.get(node.materialId).push(node);}
 const outdatedMaterials=materials.filter(m=>{
  const materialNodes=byMaterial.get(m.id)||[],restored=m.restoredSourceChange;
  const restoredSourceChanged=restored&&restored.indexedHash===m.hash&&restored.sourceHash!==m.hash;
  return states.get(m.id)?.needsSync||m.needsRebind||restoredSourceChanged||materialNodes.some(n=>n.needsSync)||revisionAwaitingReview(m,materialNodes);
 });
 const topicIds=[...new Set([...(restrictedToNodes?[]:Object.keys(state.knowledge||{}).filter(matchesTopic)),...nodes.map(n=>n.topic),...materials.map(m=>m.topic)])];
 return {nodes,materials,materialIds,knowledgeIds,topicIds,questions,outdatedMaterials,needsSync:outdatedMaterials.length>0,scope:scopeValues(r)};
}
export function scopeBreadcrumb(state,route={}){
 const r=resolvedRoute(state,route),topic=r.topic,identity=topic?topicScopeIdentity(state,topic):null,domain=identity?.domain||r.domain,fields=state.galaxy?.fields||[],parts=[{kind:'all',key:'all',label:'全部知识',route:{name:'map'}}];let fieldId=identity?.fieldId||r.fieldId;
 if(!fieldId&&domain){const possible=[...new Set(Object.keys(state.knowledge||{}).map(t=>topicScopeIdentity(state,t)).filter(p=>!p.pending&&p.domain===domain).map(p=>p.fieldId))];if(possible.length===1)fieldId=possible[0];}
 if(fieldId){const pending=pendingField(fieldId),label=pending?'归属待确认':fields.find(f=>f.id===fieldId)?.name||(fieldId==='engineering'?'工程与制造':fieldId);parts.push({kind:'field',key:fieldId,label,route:{name:'map',view:'domain',fieldId:pending?'unclassified':fieldId}});}
 if(domain&&!identity?.pending){const subjectId=identity?.subjectId||r.subjectId;parts.push({kind:'domain',key:domain,label:domain,route:{name:'map',view:'domain',...(fieldId?{fieldId}:{}),...(subjectId?{subjectId}:{}),domain}});}
 if(topic)parts.push({kind:'topic',key:topic,label:state.knowledge?.[topic]||topic,route:{name:'map',topic}});
 if(r.view==='tasks')parts.push({kind:'page',key:'tasks',label:'同步与审核'});
 return parts;
}
