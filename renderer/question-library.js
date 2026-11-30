import {h,icon,nav,button as b,pill,empty,questionCode,localSearch} from './ui.js';
import {questionMatcher} from './question-code.js';
import {highlightText} from './text-match.js';
import {knowledgeTree} from './galaxy-workspace.js';
import {questionDirectoryGroupIndex} from './question-directory.js';
import {subjectForScope,topicScopeIdentity} from './sync-review-scope.js';
import {treeLabel,moduleTreeLabel} from './galaxy-tree-labels.js';
import {STATUS} from './config.js';

export const QUESTION_LIBRARY_PAGE_SIZE=20;
const scopeKeys=['fieldId','domain','subjectId','topic','group','groupId','groupKind','nodeId','sourceId'];
const bucketLabel='未关联 / 旧来源';
const quickViews=[['all','全部'],['pending','待审核'],['terms','词条题'],['unlinked','未关联']];
const keyFor=(topic,group)=>JSON.stringify([topic,group]);
const groupKey=({topic,group,groupId,groupKind})=>keyFor(topic,
 groupId?'saved:'+groupId:(groupKind==='generated'?'generated:':'name:')+group);
const push=(map,key,id)=>{if(!map.has(key))map.set(key,new Set());map.get(key).add(id);};
const countFor=(map,key)=>map.get(key)?.size||0;
const asArray=value=>Array.isArray(value)?value:[];
const normalField=field=>field==='unknown'?'unclassified':field;
const fieldName=(state,id)=>id==='unclassified'?'归属待确认':state.galaxy?.fields?.find(f=>f.id===id)?.name||id;
function matchesTermScope(question,route){
 if(!route.termScope)return true;
 if(route.termScope==='all')return !!question.termStudyId;
 return question.termStudyId===route.termScope&&
  (typeof route.termSenseId!=='string'||(question.termStudySenseId||'')===route.termSenseId);
}
const libraryIndices=new WeakMap();
function libraryIndex(state){
 const cached=libraryIndices.get(state);
 if(cached&&cached.revision===state.revision&&cached.questions===state.questions&&cached.nodes===state.galaxy?.nodes&&cached.manualGroups===state.system?.manualKnowledge?.groups&&
  cached.materials===state.materials)return cached.index;
 const questions=[...new Map(asArray(state.questions).filter(q=>q.status!=='archived').map(q=>[q.id,q])).values()];
 const nodes=asArray(state.galaxy?.nodes),nodeById=new Map(nodes.map(n=>[n.id,n]));
 const materials=new Map(asArray(state.materials).map(m=>[m.id,m]));
 const groups=questionDirectoryGroupIndex(state);
 const byTopic=new Map(),byNode=new Map(),byGroup=new Map(),byField=new Map(),bySubject=new Map();
 const linkGroup=(topic,group,groupId,id)=>{
  if(!group)return;
  push(byGroup,groupKey({topic,group}),id);
  push(byGroup,groupKey({topic,group,groupId,groupKind:'generated'}),id);
 };
 const unlinked=new Set(),identities=new Map();
 const identity=topic=>{
  if(!identities.has(topic))identities.set(topic,topicScopeIdentity(state,topic));
  return identities.get(topic);
 };
 for(const q of questions){
  const {fieldId,domain}=identity(q.topic);
  push(byTopic,q.topic,q.id);
  push(byField,fieldId,q.id);
  push(bySubject,keyFor(fieldId,domain),q.id);
  const linked=[...new Set(asArray(q.knowledgeNodeIds))].map(id=>nodeById.get(id))
   .filter(node=>node&&node.topic===q.topic&&(!q.sourceId||materials.has(q.sourceId)));
  const explicitGroup=q.knowledgeGroupId?groups.byId.get(q.knowledgeGroupId):groups.byTopic.get(q.topic)?.get(q.knowledgeGroupName);
  const grouped=explicitGroup&&explicitGroup.topic===q.topic;
  if(grouped)linkGroup(q.topic,explicitGroup.title,explicitGroup.id,q.id);
  if(!linked.length&&!grouped)unlinked.add(q.id);
  for(const node of linked){
   const ancestry=new Set();
   for(let point=node;point&&point.topic===node.topic&&point.group===node.group&&!ancestry.has(point.id);point=nodeById.get(point.manualParentId)){
    ancestry.add(point.id);
    push(byNode,point.id,q.id);
   }
   linkGroup(node.topic,node.group,node.manualGroupId,q.id);
  }
 }
 const index={questions,nodes,nodeById,materials,groups,byTopic,byNode,byGroup,byField,bySubject,unlinked,identity};
 // Reuse the directory index while quick views, search, and pagination change.
 libraryIndices.set(state,{revision:state.revision,questions:state.questions,nodes:state.galaxy?.nodes,
  materials:state.materials,manualGroups:state.system?.manualKnowledge?.groups,index});
 return index;
}
export function questionLibraryData(state,route={}){
 const {questions,nodes,nodeById,materials,groups,byTopic,byNode,byGroup,byField,bySubject,unlinked,identity}=libraryIndex(state);
 const selectedNode=nodeById.get(route.nodeId),material=materials.get(route.sourceId);
 const selectedGroup=groups.byId.get(route.groupId);
 const subject=subjectForScope(state,route);
 const topic=selectedNode?.topic||route.topic||selectedGroup?.topic||material?.topic;
 const group=selectedNode?selectedNode.group:(selectedGroup?.topic===topic?selectedGroup?.title:null)||route.group;
 const groupId=selectedNode?selectedNode.manualGroupId:selectedGroup?.topic===topic?selectedGroup?.id:undefined;
 const scope={...route,...(subject&&{fieldId:subject.fieldId,domain:subject.name,subjectId:subject.id}),topic,group,groupId};
 const inScope=q=>{
  const {fieldId,domain}=identity(q.topic);
  return (!scope.sourceId||q.sourceId===scope.sourceId)&&(!scope.topic||q.topic===scope.topic)&&
   (!scope.fieldId||normalField(scope.fieldId)===fieldId)&&(!scope.domain||scope.domain===domain)&&
   (!scope.nodeId||byNode.get(scope.nodeId)?.has(q.id))&&(!scope.group||byGroup.get(groupKey({...scope,topic:q.topic}))?.has(q.id));
 };
 const quickCounts={all:0,pending:0,terms:0,unlinked:0};
 const termQuestions=route.termScope?questions.filter(q=>matchesTermScope(q,route)):questions;
 const termIds=route.termScope?new Set(termQuestions.map(q=>q.id)):null;
 const scoped=[];
 let unlinkedCount=0;
 for(const q of questions){
  if(!inScope(q))continue;
  const isUnlinked=unlinked.has(q.id);
  quickCounts.all++;
  if(q.status!=='approved')quickCounts.pending++;
  if(q.termStudyId)quickCounts.terms++;
  if(isUnlinked)quickCounts.unlinked++;
  if(termIds&&!termIds.has(q.id))continue;
  if(isUnlinked)unlinkedCount++;
  if(scope.questionBucket!=='unlinked'||isUnlinked)scoped.push(q);
 }
 const filter=route.filters||{},matchesQuery=questionMatcher(route.query,{includeTitleAliases:true});
 const filtered=scoped.filter(q=>(!filter.types?.length||filter.types.includes(q.type))&&
  (!filter.status||(filter.status==='unreviewed'?q.status!=='approved':q.status===filter.status))&&
  (!matchesQuery||matchesQuery(q)));
 const pages=Math.max(1,Math.ceil(filtered.length/QUESTION_LIBRARY_PAGE_SIZE)),requested=Number(route.page);
 const page=Number.isFinite(requested)?Math.min(pages,Math.max(1,Math.floor(requested))):1;
 const treeCount=target=>{
  const count=(index,key)=>{
   if(!termIds)return countFor(index,key);
   let total=0;
   for(const id of index.get(key)||[])if(termIds.has(id))total++;
   return total;
  };
  if(target.nodeId)return count(byNode,target.nodeId);
  if(target.group||target.groupId)return count(byGroup,groupKey(target));
  if(target.topic)return count(byTopic,target.topic);
  if(target.domain)return count(bySubject,keyFor(normalField(target.fieldId),target.domain));
  if(target.fieldId)return count(byField,normalField(target.fieldId));
  return termQuestions.length;
 };
 return {questions:termQuestions,nodes,scope,scoped,filtered,unlinkedCount,quickCounts,identity,treeCount,pages,page,
  pageItems:filtered.slice((page-1)*QUESTION_LIBRARY_PAGE_SIZE,page*QUESTION_LIBRARY_PAGE_SIZE),pageSize:QUESTION_LIBRARY_PAGE_SIZE};
}
export function questionScopeRoute(route,patch){
 const out={...route,name:'questions',page:1};
 for(const key of scopeKeys)delete out[key];
 return {...out,...Object.fromEntries(scopeKeys.filter(key=>patch[key]).map(key=>[key,patch[key]]))};
}
function scopeCrumbs(state,data,route){
 const r=data.scope,parts=[{label:'全部题目',patch:{}}];
 const identity=r.topic?data.identity(r.topic):null;
 const fieldId=identity?.fieldId||normalField(r.fieldId),domain=identity?.domain||r.domain;
 if(fieldId)parts.push({label:fieldName(state,fieldId),patch:{fieldId}});
 if(domain)parts.push({label:domain,patch:{fieldId,domain,subjectId:identity?.subjectId||r.subjectId}});
 if(r.topic)parts.push({label:state.knowledge?.[r.topic]||'未归属题目',patch:{topic:r.topic}});
 if(r.group)parts.push({label:r.groupId?r.group:moduleTreeLabel(data.nodes.filter(n=>n.topic===r.topic),r.group),
  patch:{topic:r.topic,group:r.group,groupId:r.groupId,groupKind:r.groupKind}});
 if(r.nodeId){
  const node=data.nodes.find(n=>n.id===r.nodeId);
  parts.push({label:treeLabel(node||'失联知识点'),patch:{topic:r.topic,nodeId:r.nodeId}});
 }
 return parts.slice(0,-1).map(p=>nav(h(p.label),questionScopeRoute(route,p.patch))+'<span aria-hidden="true">/</span>').join('');
}
export function questionQuickRoute(route,view){
 const next={...route,name:'questions',page:1};
 for(const key of ['filters','termScope','termSenseId','questionBucket'])delete next[key];
 if(view==='pending')next.filters={status:'unreviewed'};
 if(view==='terms')next.termScope='all';
 if(view==='unlinked')next.questionBucket='unlinked';
 return next;
}
function questionQuickView(route){
 if(route.filters?.types?.length)return '';
 const status=route.filters?.status;
 if(route.termScope)return route.termScope==='all'&&!status&&!route.questionBucket?'terms':'';
 if(route.questionBucket)return route.questionBucket==='unlinked'&&!status?'unlinked':'';
 if(status)return status==='unreviewed'?'pending':'';
 return 'all';
}
function quickToolbar(route,data,active){
 const buttons=quickViews.map(([key,label])=>{
  const attrs='aria-pressed="'+(key===active)+'"'+(key==='unlinked'?' title="'+bucketLabel+'"':'');
  const copy=h(label)+'<small class="question-quick-count">'+data.quickCounts[key]+'</small>';
  return nav(copy,questionQuickRoute(route,key),{cls:'question-quick-view'}).replace('<button ','<button '+attrs+' ');
 });
 return '<div class="question-quick-views" role="group" aria-label="题目快捷范围">'+buttons.join('')+'</div>';
}
function questionFilterChips(route){
 const filter=route.filters||{},items=[];
 const add=(label,patch)=>items.push(nav(h(label)+icon('X'),{...route,...patch,page:1},{cls:'question-filter-chip',aria:'移除筛选 '+label}));
 if(filter.status)add(filter.status==='unreviewed'?'待审核（含草稿）':STATUS[filter.status]||filter.status,{filters:{...filter,status:undefined}});
 if(route.termScope)add(route.termScope==='all'?'词条题':'当前词条',{termScope:undefined,termSenseId:undefined});
 if(route.questionBucket==='unlinked')add(bucketLabel,{questionBucket:undefined});
 for(const type of filter.types||[])add(type,{filters:{...filter,types:filter.types.filter(value=>value!==type)}});
 return items.length?'<div class="question-filter-chips" aria-label="当前筛选">'+items.join('')+'</div>':'';
}
function pager(data,route){const value=(data.page-1)*data.pageSize,make=page=>({...route,name:'questions',page});return '<nav class="question-library-pagination" aria-label="题目分页"><span>'+ (data.filtered.length?(value+1)+'–'+Math.min(value+data.pageSize,data.filtered.length):'0')+' / '+data.filtered.length+'题</span><div class="round-dock question-library-dock">'+nav(icon('ArrowLeft'),make(data.page-1),{disabled:data.page<=1,aria:'上一页题目'})+'<span aria-live="polite">'+data.page+' / '+data.pages+'</span>'+nav(icon('ArrowRight'),make(data.page+1),{disabled:data.page>=data.pages,aria:'下一页题目'})+'</div></nav>';}
export function questionLibrary(C){
 const {state:s,route:r,capabilities:c={}}=C,data=questionLibraryData(s,r),topics=s.knowledge||{},status=value=>STATUS[value]||value||'草稿',ret={...r,name:'questions',page:data.page},rows=data.pageItems.map(q=>'<div class="row question-row" data-question-id="'+h(q.id)+'"><div class="copy"><strong class="question-row-title">'+highlightText(q.displayTitle||q.listTitle||q.title,r.query)+'</strong><p class="question-row-meta"><span class="question-code">'+highlightText(questionCode(q),r.query)+'</span><span class="question-meta-separator" aria-hidden="true">|</span><span class="muted">'+h(q.type+' · '+(topics[q.topic]||'未归属题目')+(q.termStudyId?' · 词条题':''))+'</span></p></div>'+pill(status(q.status),q.status==='approved'?'good':['pendingReview','needsVerification','returned','needsReview'].includes(q.status)?'warn':'')+'<div class="flex">'+nav('查看',{name:'question',id:q.id,returnLocation:ret})+'</div></div>').join(''),source=r.sourceId?s.materials?.find(m=>m.id===r.sourceId):null;
 const scopeTitle=data.scope.nodeId?treeLabel(data.nodes.find(n=>n.id===data.scope.nodeId)||'失联知识点'):
  data.scope.group?moduleTreeLabel(data.nodes.filter(n=>n.topic===data.scope.topic),data.scope.group):
  data.scope.topic?topics[data.scope.topic]||'未归属题目':data.scope.domain||fieldName(s,normalField(data.scope.fieldId))||'全部题目';
 const active=questionQuickView(r),crumbs=scopeCrumbs(s,data,r);
 const directoryPath=crumbs?'<nav class="question-library-breadcrumb" aria-label="题库当前位置">'+crumbs+'</nav>':'';
 const importButton=b(icon('Upload')+'导入题库','questions.import','',{disabled:!c.desktop});
 const search=localSearch('question-library-query','搜索题名、题干或编号','搜索当前题库范围',r.query,'questions');
 const filter=b(icon('Funnel')+'筛选','questions.filter','',{cls:active?'':'question-filter-active'});
 const chips=active?'':questionFilterChips(ret);
 const practice=r.termScope?b(icon('Play')+'练习词条题','questions.termPractice','',{disabled:!data.filtered.some(q=>q.status==='approved')}):'';
 const resultCount=(data.filtered.length===data.quickCounts.all?data.quickCounts.all:data.filtered.length+' / '+data.quickCounts.all)+' 题';
 const tree=knowledgeTree({...C,route:data.scope},{
  title:'题库目录',rootLabel:'全部题目',scopeTarget:target=>questionScopeRoute(r,target),countFor:data.treeCount,
  creationRoute:ret
 });
 const fromMaterial=r.returnLocation?.name==='material';
 const returnToMaterial=fromMaterial?nav(icon('ArrowLeft')+'返回资料',r.returnLocation,{cls:'quiet'}):'';
 const returnToOrigin=r.returnLocation&&!fromMaterial?'<div class="actions question-library-return">'+nav('返回上一页',r.returnLocation)+'</div>':'';
 const sourceLine=r.sourceId?'<div class="question-library-source">来源：'+h(source?.name||'旧来源已失联')+nav('全部来源',questionScopeRoute(r,{}),{cls:'quiet'})+'</div>':'';
 return '<section class="question-library"><header class="question-library-heading"><h1>题库</h1>'+returnToMaterial+'</header><div class="question-library-layout">'+tree+
  '<section class="question-library-main">'+directoryPath+'<header class="question-library-scope"><h2>'+h(scopeTitle)+'</h2>'+importButton+'</header>'+sourceLine+
  '<div class="question-library-tools">'+quickToolbar(ret,data,active)+'<div class="question-library-search-row">'+search+filter+'</div>'+chips+'</div>'+
  '<div class="question-library-result-summary"><p class="muted" aria-live="polite">'+resultCount+'</p>'+practice+'</div>'+
  '<div class="question-library-list">'+(rows||empty('本范围没有符合筛选的题目。可切换目录或调整筛选。'))+'</div>'+pager(data,ret)+returnToOrigin+'</section></div></section>';
}
