import {knowledgeGroupArtwork} from './knowledge-group-icon.js';
import {directoryGroupOrderId,groupOrderKey,orderGalaxyTreeItems,pointChildrenOrderKey,pointOrderKey,readGalaxyTreeOrder,topicParentOrderKey} from './galaxy-topic-order.js';
import {galaxyParentLocation,isGalaxyScene,sameGalaxyScope} from './galaxy-navigation.js';
import {hierarchyConfig,hierarchyTargetId,hierarchyTitle,hierarchyType} from './galaxy-hierarchy.js';
import {referenceGroupId,referencePointId} from './galaxy-reference-data.js';
import {treeLabel,moduleTreeLabel} from './galaxy-tree-labels.js';
import {relationExplanation} from './relation-copy.js';
import {scienceHtml} from './science-text.js';
import {figureHtml} from './document-blocks.js';
import {interactiveDemosHtml} from './interactive-demos.js';
import {galaxyPalette,appearanceIcon,appearanceArtwork,appearanceColorSummary} from './galaxy-palette.js';
import {h,questionCode,icon,providerIcon,button as b,nav,pill,empty,note} from './ui.js';
import {topicIcon} from './topic-icons.js';
import {syncReviewScope,scopeBreadcrumb,subjectForScope,topicScopeIdentity} from './sync-review-scope.js';
import {syncReviewNotice} from './sync-review-notice.js';
import {renderSyncReview} from './sync-review.js';
import {manualPointDetail,pointSourceLinks} from './manual-point-detail.js';
import {knowledgeTextSections} from './knowledge-point-content.js';
import {knowledgeCreateMenu} from './knowledge-create-menu.js';
import {directoryGroups,savedDirectoryGroups} from './knowledge-directory-groups.js';
export const mapRoute=(r,patch={})=>({name:'map',topic:r.topic,fieldId:r.fieldId,domain:r.domain,subjectId:r.subjectId,questionIds:r.questionIds,
 ...(patch.group&&patch.group===r.group&&{groupId:r.groupId,groupKind:r.groupKind}),...patch});
export const fromMap=(r,target)=>({...target,mapWorkspace:true,returnLocation:{...r}});
export function scopeNodes(s,r){return syncReviewScope(s,{...r,nodeId:undefined}).nodes;}
export function scopeQuestions(s,r){return syncReviewScope(s,r).questions;}
export function knowledgeTree(C,{title='知识地图',rootLabel='全部知识',scopeTarget,countFor,creationRoute=C.route}={}){
 const {state:s,route:r}=C,g=s.galaxy||{},all=g.nodes||[],active=all.find(n=>n.id===r.nodeId),actualTopic=active?.topic||r.topic;
 const groupId=active?active.manualGroupId:r.groupId;
 const records=savedDirectoryGroups(s);
 const selectedGroup=groupId?records.find(group=>group.topic===actualTopic&&group.id===groupId):null;
 const actualGroup=active?active.group:selectedGroup?.title||r.group,identity=actualTopic?topicScopeIdentity(s,actualTopic):null;
 const assignedSubject=subjectForScope(s,identity||r);
 const fieldFor=identity?.fieldId||assignedSubject?.fieldId||r.fieldId||scopeBreadcrumb(s,r).find(p=>p.kind==='field')?.key;
 const actualField=['unknown','unclassified'].includes(fieldFor)?'unknown':fieldFor;
 const actualDomain=identity?identity.domain:assignedSubject?.name||r.domain;
 const actualSubjectId=identity?.subjectId||assignedSubject?.id;
 const subjectLocation=(fieldId,domain,id)=>'subject:'+(id||fieldId+'|'+domain);
 const questionBank=r.name==='questions';
 const managingSubjects=r.name==='map'||questionBank;
 const groupKeyFor=(topic,title,id)=>'group:'+topic+':'+(id?'saved:'+id:title);
 const currentKey=active?'node:'+active.id:actualGroup&&actualTopic?groupKeyFor(actualTopic,actualGroup,groupId):actualTopic?'topic:'+actualTopic:actualDomain?subjectLocation(actualField,actualDomain,actualSubjectId):actualField?'field:'+actualField:'all';
 const nodeById=new Map(all.map(node=>[node.id,node]));
 const sceneTopics=new Set(all.filter(node=>!node.referenceOnly).map(node=>node.topic));
 const pointPath=new Set();
 for(let point=active;point&&!pointPath.has(point.id);point=nodeById.get(point.manualParentId))pointPath.add(point.id);
 const topics=Object.entries(s.knowledge),fields=new Map(),treeOrder=readGalaxyTreeOrder();
 const fieldCatalog=new Map((g.fields||[]).map(field=>[field.id,field]));
 const addField=id=>{
  if(!fields.has(id))fields.set(id,{field:fieldCatalog.get(id),subjects:new Map()});
  return fields.get(id).subjects;
 };
 const subjectRecords=g.subjects||[];
 for(const subject of subjectRecords)if(managingSubjects&&fieldCatalog.has(subject.fieldId))addField(subject.fieldId).set(subject.name,[]);
 for(const [id,name]of topics){
  const identity=topicScopeIdentity(s,id);
  const fieldId=identity.fieldId==='unclassified'?'unknown':identity.fieldId;
  const subjects=addField(fieldId),domain=identity.domain||'';
  if(!subjects.has(domain))subjects.set(domain,[]);
  subjects.get(domain).push({id,name,pending:identity.pending});
 }
 const disclosure=()=>'<span class="galaxy-tree-disclosure" aria-hidden="true">'+icon('ChevronRight')+'</span>';
 const navTo=(label,target,{key,kind='node',title='',ancestor=false,directNavigation=false}={})=>{
  const focusable=!scopeTarget&&r.name==='map'&&!directNavigation;
  const action=focusable?'galaxy.focusScope':'navigate';
  const focusBody=focusable?hierarchyTargetId(s,target):null;
  const existingFocus=kind==='topic'?' data-focus-topic="'+h(target.topic)+'"':kind==='module'?' data-focus-group="'+h(referenceGroupId(target.topic,target.group))+'"':kind==='node'?' data-focus-point="'+h(referencePointId(target.nodeId))+'"':'';
  const focusAttribute=focusBody?existingFocus+' data-focus-body="'+h(focusBody)+'"':'';
  const count=countFor?.(target);
  const counter=count==null?'':'<span class="question-tree-count" aria-hidden="true">'+count+'</span>';
  return b(label+counter,action,scopeTarget?scopeTarget(target):fromMap(r,target),{cls:'galaxy-tree-row tree-'+kind+(currentKey===key?' selected':ancestor?' is-ancestor':'')+(counter?' has-question-count':''),aria:count==null?title:title+'，'+count+'题'})
   .replace('<button ','<button title="'+h(title)+'" data-tree-location="'+h(key)+'"'+focusAttribute+(focusAttribute?' aria-pressed="false"':'')+(currentKey===key?' data-tree-current="true" aria-current="location"':'')+' ');
 };
 const item=(asset,label,target,options)=>navTo(asset+'<span class="galaxy-tree-label">'+(options?.kind==='node'?scienceHtml(label):h(label))+'</span>',target,options);
 const ordered=(key,items,getId)=>orderGalaxyTreeItems(items,treeOrder[key],getId);
 const orderKey=(...parts)=>JSON.stringify(parts);
 const orderParent=key=>' data-tree-order-parent="'+h(key)+'"';
 const orderId=id=>' data-tree-order-id="'+h(id)+'"';
 const operations=(label,value)=>b(icon('Ellipsis'),'knowledge.directory.item',value,{cls:'galaxy-topic-more galaxy-directory-menu',aria:label+'的操作'})
  .replace('<button ','<button data-directory-menu aria-haspopup="menu" aria-expanded="false" title="'+h(label+'的操作')+'" ');
 const renderGroupPoints=(points,topic)=>{
  const childrenByParent=new Map(),rootPoints=[];
  for(const point of points){
   const parent=nodeById.get(point.manualParentId);
   if(!parent||parent.topic!==point.topic||parent.group!==point.group){rootPoints.push(point);continue;}
   if(!childrenByParent.has(parent.id))childrenByParent.set(parent.id,[]);
   childrenByParent.get(parent.id).push(point);
  }
  const renderPoint=point=>{
   const key='node:'+point.id,children=childrenByParent.get(point.id);
   const row=item(icon(point.referenceOnly?'BookOpen':'Lightbulb'),treeLabel(point),{name:'map',topic,materialId:point.materialId,nodeId:point.id,view:'detail'},
    {key,kind:'node',title:point.title,ancestor:pointPath.has(point.id),directNavigation:point.referenceOnly});
   const attrs=orderId(point.id)+(point.manual?' data-tree-local-point':'');
   const menu=operations(point.title,{kind:'point',topic,nodeId:point.id});
   if(!children)return '<div class="galaxy-tree-item galaxy-tree-leaf-item" data-directory-row'+attrs+'><span class="galaxy-tree-disclosure-spacer" aria-hidden="true"></span>'+row+menu+'</div>';
   const childrenKey=pointChildrenOrderKey(topic,point.id);
   return '<details class="galaxy-tree-branch galaxy-tree-leaf-item" data-tree-key="'+h(key)+'"'+attrs+(pointPath.has(point.id)?' open':'')+'><summary class="galaxy-tree-summary" data-directory-row>'+disclosure()+row+menu+'</summary><div class="galaxy-tree-children"'+orderParent(childrenKey)+'>'+ordered(childrenKey,children).map(renderPoint).join('')+'</div></details>';
  };
  return rootPoints.map(renderPoint).join('');
 };
 const fieldOrderKey=orderKey('fields');
 let html='<div class="galaxy-tree-item galaxy-tree-root">'+disclosure()+item(icon('Layers'),rootLabel,{name:'map'},{key:'all',kind:'root',title:rootLabel})+'</div>';
 const populatedFields=[...fields].filter(([id,{subjects}])=>id!=='unknown'&&subjects.size);
 const openField=populatedFields.length===1?populatedFields[0][0]:null;
 const pending=fields.get('unknown');
 fields.delete('unknown');
 const fieldList=ordered(fieldOrderKey,[...fields],([id])=>id);
 if(pending)fieldList.unshift(['unknown',pending]);
 for(const[fieldId,{field,subjects}]of fieldList){
  const isFieldAncestor=actualField===fieldId,isPending=fieldId==='unknown',fieldName=field?.name||(isPending?'归属待确认':fieldId);
  const subjectOrderKey=orderKey('subjects',fieldId);
  const topicsDirectlyInField=!field;
  const soleDomain=topicsDirectlyInField?(subjects.keys().next().value||''):null;
  const childOrderKey=topicsDirectlyInField?topicParentOrderKey(fieldId,soleDomain):subjectOrderKey;
  const hasBodies=[...subjects.values()].some(items=>items.some(topic=>sceneTopics.has(topic.id)));
  const addSubject=managingSubjects&&field?b(icon('Plus'),'galaxy.subject.new',{fieldId},{cls:'galaxy-topic-more galaxy-subject-add',aria:'新增学科 · '+fieldName})
   .replace('<button ','<button title="新增学科" '):'';
  html+='<details class="galaxy-tree-field galaxy-tree-branch'+(isPending?' is-pending':'')+'" data-tree-key="field:'+h(fieldId)+'"'+(isPending?'':orderId(fieldId))+(isFieldAncestor||openField===fieldId||isPending?' open':'')+'><summary class="galaxy-tree-summary'+(isFieldAncestor?' is-path':'')+'">'+disclosure()+navTo((field?appearanceIcon(s,field):icon('CircleAlert'))+'<span class="galaxy-tree-label">'+h(fieldName)+'</span>',{name:'map',view:'domain',fieldId:isPending?'unclassified':fieldId},{key:'field:'+fieldId,kind:'field',title:fieldName,ancestor:isFieldAncestor,directNavigation:!hasBodies})+addSubject+'</summary><div class="galaxy-tree-children"'+orderParent(childOrderKey)+'>';
  const rank=new Map(subjectRecords.filter(item=>item.fieldId===fieldId).map((item,index)=>[item.name,index]));
  const subjectList=[...subjects].sort(([a],[b])=> (a?(rank.get(a)??rank.size):Infinity) - (b?(rank.get(b)??rank.size):Infinity));
  for(const[domain,items]of subjectList){
   const subject=g.subjects?.find(t=>t.fieldId===fieldId&&t.name===domain)||{asset:'Cpu',color:field?.color};
   const subjectKey=subjectLocation(fieldId,domain,subject.id),isSubjectAncestor=actualField===fieldId&&actualDomain===domain;
   const showSubject=!!field&&!!domain,showPending=!!field&&!domain,topicOrderKey=topicParentOrderKey(fieldId,domain);
   if(showSubject){
    const managing=managingSubjects&&!!subject.id;
    const handle=managing?'<button type="button" class="galaxy-subject-grip" data-tree-subject-handle aria-label="'+h('拖动排序 · '+domain)+'" title="拖动排序（或 Alt＋方向键）">'+icon('GripVertical')+'</button>':'';
    const menu=managing?b(icon('Ellipsis'),'galaxy.subject.menu',{id:subject.id,fieldId,domain},{cls:'galaxy-topic-more galaxy-directory-menu',aria:domain+'的操作'})
     .replace('<button ','<button data-subject-menu aria-haspopup="menu" aria-expanded="false" title="'+h(domain+'的操作')+'" '):'';
    const hasNodes=items.some(topic=>sceneTopics.has(topic.id));
    html+='<details class="galaxy-tree-subject galaxy-tree-branch" data-tree-key="'+h(subjectKey)+'"'+(managing?' data-tree-subject="'+h(subject.id)+'"'+orderId(subject.id):'')+(isSubjectAncestor||subjects.size===1?' open':'')+'><summary class="galaxy-tree-summary"'+(managing?' data-subject-row="'+h(subject.id)+'"':'')+'>'+disclosure()+handle+item(appearanceIcon(s,subject),treeLabel(domain,'subject'),{name:'map',view:'domain',fieldId,domain,...(subject.id&&{subjectId:subject.id})},{key:subjectKey,kind:'subject',title:domain,ancestor:isSubjectAncestor,directNavigation:!hasNodes})+menu+'</summary><div class="galaxy-tree-children"'+orderParent(topicOrderKey)+'>';
    if(!items.length)html+='<p class="galaxy-tree-pending">暂无主题</p>';
   }else if(showPending){
    const assign=managingSubjects?b(icon('Network'),'galaxy.subject.assign',{fieldId},{cls:'galaxy-topic-more galaxy-directory-menu',aria:'分配学科 · '+fieldName}).replace('<button ','<button title="分配学科" '):'';
    html+='<details class="galaxy-tree-branch galaxy-subject-pending" data-tree-key="subject-pending:'+h(fieldId)+'" open><summary class="galaxy-tree-summary">'+disclosure()+'<span class="galaxy-tree-row tree-subject">'+icon('CircleAlert')+'<span class="galaxy-tree-label">归属待确认</span></span>'+assign+'</summary><div class="galaxy-tree-children"'+orderParent(topicOrderKey)+'>';
   }
   for(const topic of ordered(topicOrderKey,items)){
    const ns=all.filter(n=>n.topic===topic.id),isTopicAncestor=actualTopic===topic.id,groupsKey=groupOrderKey(topic.id);
    const groups=directoryGroups(records,topic.id,ns),ungrouped=ns.filter(node=>!node.group),rootPointsKey=pointOrderKey(topic.id,'');
    const topicArtwork=appearanceArtwork(topicIcon(s,topic.id),subject.color||field?.color);
    html+='<details class="galaxy-tree-topic galaxy-tree-branch" data-tree-topic="'+h(topic.id)+'" data-tree-key="topic:'+h(topic.id)+'"'+orderId(topic.id)+(isTopicAncestor?' open':'')+'><summary class="galaxy-tree-summary" data-topic-row="'+h(topic.id)+'">'+disclosure()+navTo(topicArtwork+'<span class="galaxy-tree-label">'+h(treeLabel(topic.name,'topic'))+(topic.pending?'<small class="galaxy-pending-assignment">归属待确认</small>':'')+'</span>',{name:'map',topic:topic.id},{key:'topic:'+topic.id,kind:'topic',title:topic.name,ancestor:isTopicAncestor})+'<button type="button" class="galaxy-topic-more" data-topic-menu="'+h(topic.id)+'" data-action="topic.menu" data-value="'+h(topic.id)+'" aria-label="'+h(topic.name)+'主题操作" aria-haspopup="menu">'+icon('Ellipsis')+'</button></summary><div class="galaxy-tree-children"'+orderParent(groupsKey)+'>';
    if(ungrouped.length)html+='<div class="galaxy-tree-topic-points"'+orderParent(rootPointsKey)+'>'+renderGroupPoints(ordered(rootPointsKey,ungrouped),topic.id)+'</div>';
    for(const entry of ordered(groupsKey,groups,directoryGroupOrderId)){
     const {title:group,record,ambiguous}=entry;
     const id=record?.id,groupKey=groupKeyFor(topic.id,group,id);
     const isGroupAncestor=isTopicAncestor&&actualGroup===group&&(!groupId?!ambiguous||!id:groupId===id);
     const orderingId=directoryGroupOrderId(entry);
     const pointsKey=pointOrderKey(topic.id,orderingId),points=ordered(pointsKey,entry.points);
     const target={name:'map',topic:topic.id,group,view:'chapter',...(id&&{groupId:id}),...(ambiguous&&!id&&{groupKind:'generated'})};
     const attrs=id||ambiguous?' data-tree-local-group':'';
     const display=record?group+(ambiguous?' · '+(record.materialName||'手动分组'):''):moduleTreeLabel(points,group);
     html+='<details class="galaxy-tree-group galaxy-tree-branch" data-tree-group="'+h(group)+'" data-tree-key="'+h(groupKey)+'"'+orderId(orderingId)+attrs+(isGroupAncestor?' open':'')+'><summary class="galaxy-tree-summary" data-directory-row>'+disclosure()+item(knowledgeGroupArtwork(s,points,group),display,target,{key:groupKey,kind:'module',title:display,ancestor:isGroupAncestor,directNavigation:!points.length||ambiguous})+operations(display,{kind:'group',topic:topic.id,group,groupId:id,groupKind:id?undefined:'generated'})+'</summary><div class="galaxy-tree-children"'+orderParent(pointsKey)+'>'+renderGroupPoints(points,topic.id)+'</div></details>';
    }
    if(!groups.length&&!ungrouped.length)html+='<p class="galaxy-tree-pending">可用主题旁的「⋯」新增分组或知识点。</p>';
    html+='</div></details>';
   }
   if(showSubject||showPending)html+='</div></details>';
  }
  html+='</div></details>';
 }
 const moduleLabel=selectedGroup?.title||moduleTreeLabel(all.filter(n=>n.topic===actualTopic),actualGroup),location=scopeBreadcrumb(s,{...r,...(actualTopic?{topic:actualTopic}:{})}).filter(p=>p.kind!=='all'&&p.kind!=='page').map(p=>p.label);if(actualGroup)location.push(moduleLabel);if(active)location.push(treeLabel(active));if(!location.length)location.push(rootLabel);
 const focusColor=(g.fields||[]).find(f=>f.id===actualField)?.color;
 const footerColor=focusColor?appearanceColorSummary(focusColor,{location:'directory'}):'';
 const kind=active?'point':actualGroup&&actualTopic?'group':actualTopic?'topic':actualDomain?'subject':actualField?'field':'root';
 const label=active?.title||actualGroup||s.knowledge[actualTopic]||actualDomain||
  (actualField==='unknown'?'归属待确认':fieldCatalog.get(actualField)?.name||actualField)||rootLabel;
 const scope={kind,label,topic:actualTopic,group:actualGroup,groupId,
  groupKind:actualGroup&&!groupId?'generated':r.groupKind,nodeId:active?.id||r.nodeId,fieldId:actualField,
  domain:actualDomain,subjectId:actualSubjectId,sourceId:r.sourceId};
 const add=managingSubjects?knowledgeCreateMenu({route:creationRoute,scope,questionBank}):
  b(icon('Plus'),'topic.new','',{cls:'icon-button',aria:'新增知识主题'});
 return '<aside class="galaxy-tree path-guide-tree" aria-label="'+h(scopeTarget?title:'知识目录')+'" data-tree-current-key="'+h(currentKey)+'"><div class="galaxy-tree-title"><h2>'+h(title)+'</h2>'+add+'</div><div class="galaxy-tree-scroll"'+orderParent(fieldOrderKey)+'>'+html+'</div><div class="galaxy-tree-location" aria-label="当前位置" title="'+h(location.filter(Boolean).join(' / '))+'"><strong>当前</strong><span>'+location.filter(Boolean).map(h).join('<span aria-hidden="true"> › </span>')+'</span></div><div class="galaxy-tree-footer">'+footerColor+b(icon('Palette')+'<span>领域图标及配色</span>'+icon('ChevronRight'),'navigate',fromMap(r,{name:'map',view:'palette'}),{cls:'quiet'})+'</div></aside>';
}
function current(C){const {state:s,route:r}=C,n=s.galaxy?.nodes.find(n=>n.id===r.nodeId),m=s.materials.find(m=>m.id===(r.materialId||(r.name==='reader'?r.id:undefined)||n?.materialId));return {n,m};}
function titleFor(C){const {state:s,route:r}=C,{n,m}=current(C);if(r.view==='detail'&&n)return n.title;if(r.view==='chapter')return r.group?hierarchyTitle(s,r):'章节概览';if(r.view==='document')return m?.name||'资料概览';if(r.view==='review')return '集中核对';if(r.view==='questions')return '本范围题目与审核';if(r.view==='tasks')return '同步与审核';if(r.view==='study')return '复习范围确认';if(r.view==='report')return '本范围学习报告';if(r.view==='palette')return '领域图标及配色';const fieldName=['unknown','unclassified'].includes(r.fieldId)?'归属待确认':s.galaxy?.fields?.find(f=>f.id===r.fieldId)?.name||(r.fieldId==='engineering'?'工程与制造':'');return (r.topic?s.knowledge[r.topic]:'')||subjectForScope(s,r)?.name||r.domain||fieldName||'我的知识星系';}
function breadcrumb(C){
 const {state:s,route:r}=C,{n,m}=current(C),scope=scopeBreadcrumb(s,r),scene=isGalaxyScene(r);
 const parts=scope.filter(p=>p.kind!=='page').map(p=>{
  if(scene&&sameGalaxyScope(s,r,p.route))return `<span aria-current="page">${h(p.label)}</span>`;
  if(scene){
   const target=p.kind==='topic'&&r.group&&r.materialId?{...p.route,materialId:r.materialId}:p.route;
   return b(h(p.label),'galaxy.breadcrumb',target,{cls:'quiet'});
  }
  return p.kind==='topic'&&r.name==='map'?`<span>${h(p.label)}</span>`:nav(h(p.label),fromMap(r,p.route));
 });
 if(m&&(r.materialId||r.nodeId||r.view==='detail'||r.name==='reader')){
  const documentRoute={name:'map',topic:m.topic,materialId:m.id,view:'document'};
  parts.push(!scene?nav(h(m.name),fromMap(r,documentRoute)):sameGalaxyScope(s,r,documentRoute)?`<span aria-current="page">${h(m.name)}</span>`:b(h(m.name),'galaxy.breadcrumb',documentRoute,{cls:'quiet'}));
 }
 const group=r.group||(r.view==='tasks'?n?.group:'');
 if(group)parts.push(scene?`<span aria-current="page">${h(group)}</span>`:h(group));
 if(n&&(r.view==='detail'||r.view==='tasks'||r.name==='reader'))parts.push(scienceHtml(n.title));
 for(const p of scope.filter(p=>p.kind==='page'))parts.push('<span aria-current="page">'+h(p.label)+'</span>');
 return parts.join('<span aria-hidden="true">/</span>');
}
function header(C,notice=''){const {state:s,route:r}=C,ns=scopeNodes(s,r),qs=scopeQuestions(s,r.summary?{...r,nodeId:undefined}:r),canStudy=ns.length||qs.some(q=>q.status==='approved'),back=r.returnLocation||{name:'map',...(r.topic?{topic:r.topic}:{})};
 const actions=['palette','tasks'].includes(r.view)?'':(r.view!=='study'?nav(icon('BookOpen')+(r.nodeId?'复习本知识点':r.group?'复习本章节':r.topic?'复习本主题':'复习本范围'),fromMap(r,mapRoute(r,{view:'study',materialId:r.materialId,group:r.group,nodeId:r.nodeId})),{primary:true,disabled:!canStudy}):'');
 const crumbs=`<div class="galaxy-breadcrumb">${breadcrumb(C)}</div>`;
 const scene=isGalaxyScene(r),parent=scene?galaxyParentLocation(s,r):null;
 const backButton=parent?nav(icon('ArrowLeft')+'返回'+h(hierarchyTitle(s,parent)),parent,{cls:'galaxy-back quiet'}):((r.view&&r.view!=='domain')||back.galaxyResume?nav(icon('ArrowLeft')+'返回上一页',back,{cls:'galaxy-back quiet'}):'');
 const label=scene&&hierarchyType(r),stats=ns.length+'条知识 · '+ns.filter(n=>!n.adopted).length+'条待核对 · '+qs.length+'道题';
 const guide=scene?b(icon('Layers')+'层级图例','galaxy.hierarchyGuide','',{cls:'quiet'}):'';
 return `<header class="galaxy-header">${notice?`<div class="galaxy-header-top">${crumbs}${notice}</div>`:crumbs}<div class="galaxy-heading"><div>${backButton}<h1>${h(titleFor(C))}</h1>${!['review','tasks','detail','study','report','palette'].includes(r.view)?`<p class="muted">${label?h(label)+' · ':''}${stats}</p>`:''}</div><div class="actions">${guide}${actions}</div></div></header>`;
}
function listNodes(C,ns){const {route:r}=C;return ns.map(n=>`<div class="galaxy-knowledge-row">${nav('<span class="galaxy-field-dot" style="--field-color:'+h(n.color)+'"></span><span><strong>'+scienceHtml(n.title)+'</strong><small>'+scienceHtml(n.conclusion)+'</small></span>',fromMap(r,{name:'map',topic:n.topic,materialId:n.materialId,nodeId:n.id,view:'detail'}))}${pill(n.needsSync?'旧版已审核':n.adopted?'已核对':'待核对',n.needsSync?'warn':n.adopted?'good':'warn')}</div>`).join('')||empty('这里还没有可显示的知识点。');}
function graph(C){
 const {route:r}=C;
 return '<section class="galaxy-stage galaxy-reference-stage'+(r.fullscreen?' expanded':'')+'" aria-label="知识星系"><div class="galaxy-canvas" id="galaxy-canvas"></div></section>';
}
function overview(C){const {state:s,route:r}=C,ns=scopeNodes(s,r),materials=syncReviewScope(s,r).materials,groups=[...new Set(ns.map(n=>n.group).filter(Boolean))];
 if(!r.fieldId&&!r.domain&&!r.topic&&!Object.keys(s.knowledge).length&&!materials.length)return `<div class="galaxy-empty">${icon('BookOpen')}<h2>还没有学习内容</h2><p>导入资料后，自动提取知识、建议领域与关系，再由你集中审核。</p><div class="actions">${b('导入资料','galaxy.import','',{primary:true})}${b('手动创建主题','topic.new')}</div></div>`;
 return `${graph(C)}${!r.fullscreen?`<div class="galaxy-overview-tools"><div class="actions">${nav(icon('Inbox')+'相关资料',fromMap(r,{name:'library',topic:r.topic}))}${nav(icon('CopyCheck')+'相关题目',fromMap(r,mapRoute(r,{view:'questions',materialId:r.materialId})))}${b(icon('Plus')+'添加资料','galaxy.import','',{primary:!materials.length})}</div>${ns.some(n=>!n.adopted)?note('尚有知识待核对；未确认的关系不会显示在正式星系中。','warn'):''}</div>${r.topic||r.materialId?`<section class="galaxy-section"><h2>本范围内容</h2><div class="galaxy-group-links">${groups.map(group=>b(knowledgeGroupArtwork(s,ns,group)+'<span>'+h(group)+' · 查看分组</span>'+icon('ChevronRight'),'galaxy.drill',mapRoute(r,{view:'chapter',materialId:r.materialId,group}))).join('')}</div><div class="galaxy-material-list">${materials.map(m=>`<div class="galaxy-source-row"><div>${icon('FileText')}<strong>${h(m.name)}</strong><small>${m.chapters.length}章原文</small></div><div class="actions">${nav('查看原文',fromMap(r,{name:'reader',id:m.id}))}${nav('查看分析与审核',fromMap(r,{name:'map',topic:m.topic,materialId:m.id,view:'review'}))}${b(icon('Sparkles')+(s.jobs.some(j=>j.kind==='galaxy'&&j.materialId===m.id)?'查看分析进度':'自动分析资料'),'galaxy.analyze',m.id,{primary:true})}</div></div>`).join('')}</div>${!ns.length&&materials.length?`<details><summary>资料原文目录</summary>${materials.map(m=>m.chapters.map(ch=>nav(h(ch.title),fromMap(r,{name:'reader',id:m.id,chapterId:ch.id}))).join('')).join('')}</details>`:''}</section>`:''}`:''}`;
}
function detailRelationLabel(e,nodeId){const forward={prerequisite:"作为前置支持",causes:"导致",applies_to:"应用于",part_of:"所属整体"},reverse={prerequisite:"依赖的前置知识",causes:"原因",applies_to:"应用的方法或工具",part_of:"包含的组成项"};return e.directed?(e.source===nodeId?forward[e.type]:reverse[e.type]):e.type==="contrasts"?"对比":"概念相关";}
function detail(C){
 const {state:s,route:r}=C,{n}=current(C);
 if(!n)return empty('知识点已不存在或来源发生变化。',nav('返回上一页',r.returnLocation||{name:'map'}));
 const receipt=C.nodeSources?.nodeId===n.id?C.nodeSources:null,groups=receipt?.groups||[];
 const sourceRoute=group=>{
  const materialId=group.materialId||n.materialId;
  if(group.available===false||!materialId||!group.chapterId)return null;
  const topic=s.materials.find(material=>material.id===materialId)?.topic||n.topic;
  return fromMap(r,{name:'reader',id:materialId,materialId,topic,
   ...(materialId===n.materialId&&{nodeId:n.id}),chapterId:group.chapterId,
   paragraphIndex:group.paragraphIndex,paragraphIndexes:group.paragraphIndexes,version:group.version});
 };
 const sources=receipt?groups.map(group=>{
  const target=sourceRoute(group);
  return '<article class="source-evidence-row"><div><strong>'+h(group.label)+'</strong><p>'+scienceHtml(group.text)+'</p></div>'+
   (target?nav('查看原文',target):'<small class="muted">原文索引已不可用</small>')+'</article>';
 }).join(''):C.nodeSourcesError?note(C.nodeSourcesError,'warn'):'<p class="muted">正在整理原文依据…</p>';
 const relatedButton=(other,label)=>nav(label,fromMap(r,{name:'map',topic:other.topic,materialId:other.materialId,nodeId:other.id,view:'detail'}));
 const linked=new Set();
 const relations=(s.galaxy.relations||[]).filter(edge=>edge.source===n.id||edge.target===n.id).map(edge=>{
  const other=s.galaxy.nodes.find(item=>item.id===(edge.source===n.id?edge.target:edge.source));
  if(!other)return '';
  linked.add(other.id);
  return relatedButton(other,h(detailRelationLabel(edge,n.id))+' · '+h(other.title));
 });
 const manualRelations=(receipt?.related||[]).filter(other=>!linked.has(other.id)).map(other=>relatedButton(other,h(other.title)));
 const figures=(receipt?.figures||[]).map(figureHtml).filter(Boolean);
 const status=pill(n.needsSync?'旧版已审核':n.adopted?'已核对采用':'待核对',n.needsSync?'warn':n.adopted?'good':'warn');
 return `<article class="galaxy-detail"><div class="actions">${status}${!n.needsSync?b(icon('Pencil')+'修改词条','knowledge.edit',{nodeId:n.id}):''}</div>
  ${knowledgeTextSections({...n,...n.content},{showEmptyDetails:true,sourceLink:pointSourceLinks(groups,sourceRoute)})}
  ${interactiveDemosHtml(receipt?.demos)}${figures.length?'<section class="knowledge-figures"><h2>原文图示</h2>'+figures.join('')+'</section>':''}
  <h2>原文依据</h2><p>${h(n.materialName)}</p><div class="actions">${sources}</div>
  <h2>已确认关联</h2>${[...relations,...manualRelations].join('')||'<p class="muted">尚无已确认关联；这不会影响阅读和复习。</p>'}</article>`;
}
function tasks(C){return renderSyncReview(C);}
function classificationReview(state,topic,recommendation){
 const {fields,assignments}=state.galaxy;
 const current=assignments?.[topic],field=fields.find(item=>item.id===current?.fieldId);
 const locked=current?.source==='manual'&&field&&['adopted','pending'].includes(current.status);
 if(!locked&&!recommendation)return '';
 const suggestion=recommendation?'<p>AI 建议 · '+h(fields.find(item=>item.id===recommendation.fieldId)?.name||recommendation.fieldId)+' › '+
  h(recommendation.domain)+'</p><p class="muted">'+h(recommendation.reason)+'</p>':'';
 const editable=locked?'<p>'+h(field.name)+' › '+h(current.domain||'归属待确认')+'</p><p class="muted">'+
  (current.status==='pending'?'采用知识内容会保留现有归属。可在知识目录的领域下使用「分配学科」。':'已保留手动设置的归属。可在「编辑主题」中调整。')+'</p>':
  '<label>领域<select id="galaxy-review-field">'+fields.map(item=>'<option value="'+h(item.id)+'"'+(item.id===recommendation.fieldId?' selected':'')+'>'+h(item.name)+'</option>').join('')+
   '</select></label><label>学习方向<input id="galaxy-review-domain" value="'+h(recommendation.domain)+'" maxlength="60"></label>';
 return '<section class="galaxy-classification"><h2>领域归属</h2>'+editable+suggestion+'</section>';
}
function review(C){const {state:s,route:r}=C,{m}=current(C);if(!m)return empty('请选择要审核的资料。',nav('返回知识地图',{name:'map'}));const ns=(s.galaxy.nodes||[]).filter(n=>n.materialId===m.id&&!n.manual),parts=s.jobs.filter(j=>j.kind==='knowledge'&&j.materialId===m.id&&j.sourceHash===m.hash),latest=parts.at(-1),currentParts=latest?[...new Map(parts.filter(j=>j.analysisKey===latest.analysisKey).map(j=>[j.part,j])).values()]:[],enrich=s.jobs.filter(j=>j.kind==='galaxy'&&j.materialId===m.id&&j.sourceHash===m.hash),latestEnrich=enrich.at(-1),enrichment=latestEnrich?enrich.filter(j=>j.knowledgeRevision===latestEnrich.knowledgeRevision):[],organization=s.jobs.filter(j=>j.kind==='organization'&&j.materialId===m.id&&j.sourceHash===m.hash).at(-1),organizationReady=!latest?.organizationRequired||organization?.status==='succeeded',ready=organizationReady&&currentParts.length===latest?.parts&&currentParts.every(j=>j.status==='succeeded')&&enrichment.length===latestEnrich?.parts&&enrichment.every(j=>j.status==='succeeded')&&ns.every(n=>enrichment.some(j=>j.semanticNodes?.some(x=>x.id===n.id&&x.contentHash===n.contentHash))),classification=enrichment.find(j=>j.result?.classification)?.result.classification,readable=value=>ns.reduce((text,n)=>text.replaceAll(n.id,'“'+n.title+'”'),String(value)),relations=[...new Map(enrichment.flatMap(j=>j.result?.relations||[]).map(e=>[e.id,e])).values()];
 return `<section class="galaxy-review" data-review-material="${h(m.id)}"><p class="muted">${h(m.name)} · ${ns.length}条知识 · ${relations.length}条关系候选。按原文核对后再采用。</p><div class="actions">${nav('查看任务进度',fromMap(r,{name:'map',topic:m.topic,materialId:m.id,view:'tasks'}))}${!ready?b('检查并继续分析','galaxy.resume',m.id):''}${b('采用已勾选且已核对内容','galaxy.adopt',m.id,{primary:true,disabled:!ready})}</div>${!ready?note(enrichment.length&&enrichment.every(j=>j.status==='succeeded')?'知识词条在分析后有修改，请检查并继续分析，再核对受影响的归属与关联。':'本批知识提取或领域/关系分析尚未完整完成，请先查看任务进度。','warn'):''}${classificationReview(s,m.topic,classification)}<details open class="galaxy-review-summary"><summary>资料摘要</summary>${currentParts.map(j=>'<p>'+h(j.result?.summary||'该分块尚未完成')+'</p>').join('')}</details>${organization?.status==='succeeded'?'<section class="galaxy-module-review"><h2>全文学习模块</h2><p class="muted">按全文语义归并，模块属于主题；来源文件在关联资料中保留。</p><div>'+organization.result.modules.map(m=>'<article><strong>'+icon('Folder')+h(m.title)+'</strong><p>'+h(m.summary)+'</p><small>'+m.memberIds.length+'条知识</small></article>').join('')+'</div><p>'+organization.result.referenceIds.length+'条查阅资料</p>'+[...organization.result.warnings,...organization.result.reviewNotes,...organization.result.mergeSuggestions.map(x=>'合并建议：'+x.canonicalTitle+'；'+x.reason),...organization.result.splitSuggestions.map(x=>'拆分建议：'+x.proposedTitles.join('、')+'；'+x.reason)].map(x=>note(readable(x),'warn')).join('')+'</section>':''}<div class="galaxy-section-title"><h2>知识核对</h2><label class="check"><input type="checkbox" data-galaxy-all="nodes">已核对本批全部知识</label></div>${ns.map(n=>`<article class="galaxy-review-card"><header><label class="check"><input type="checkbox" data-galaxy-node="${h(n.id)}"><strong>${scienceHtml(n.title)}</strong></label>${pill(n.adopted?'已采用':'待核对',n.adopted?'good':'warn')}</header><p>${scienceHtml(n.conclusion)}</p><ul>${n.details.map(x=>'<li>'+scienceHtml(x)+'</li>').join('')}</ul>${n.caution?'<p>易混淆：'+scienceHtml(n.caution)+'</p>':''}<div class="actions">${n.references.slice(0,3).map((ref,i)=>nav('原文依据 '+(i+1),fromMap(r,{name:'reader',id:m.id,chapterId:ref.chapterId,paragraphIndex:ref.paragraphIndex,version:n.materialVersion}))).join('')}${!n.needsSync?b('编辑词条','knowledge.edit',{nodeId:n.id}):pill('旧版只读','warn')}</div></article>`).join('')||empty('尚无可审核知识。')}<div class="galaxy-section-title"><h2>关系候选</h2><label class="check"><input type="checkbox" data-galaxy-all="relations">已核对本批全部关系</label></div>${relations.map(e=>{const a=s.galaxy.nodes.find(n=>n.id===e.source),bnode=s.galaxy.nodes.find(n=>n.id===e.target);return `<article class="galaxy-review-card"><label class="check"><input type="checkbox" data-galaxy-relation="${h(e.id)}"><strong>${h(a?.title||'知识已变化')} ${e.directed?'→':'↔'} ${h(bnode?.title||'知识已变化')}</strong></label><p>${h(s.galaxy.relationTypes[e.type])} · ${scienceHtml(relationExplanation(e))}</p>${s.galaxy.relations.some(x=>x.id===e.id)?pill('已确认','good'):pill('待核对','warn')}${e.conditions?'<p>条件：'+h(e.conditions)+'</p>':''}${b('核对关系原文','galaxy.relation',e.id)}</article>`;}).join('')||'<p class="muted">没有关系候选也是正常结果，不会为了星系效果补线。</p>'}<div class="galaxy-review-sticky">${b('采用已勾选且已核对内容','galaxy.adopt',m.id,{primary:true,disabled:!ready})}</div></section>`;
}
function study(C){const {state:s,route:r}=C,qs=scopeQuestions(s,r),eligible=qs.filter(q=>q.status==='approved'),ns=r.nodeId?(s.galaxy.nodes||[]).filter(n=>n.id===r.nodeId):scopeNodes(s,r);return `<section class="galaxy-study"><p>当前范围：${h(r.nodeId?ns[0]?.title:r.group||s.knowledge[r.topic]||r.domain||'全部已学内容')}</p><div class="galaxy-readiness"><div><strong>${eligible.length}</strong>已审核可用题</div><div><strong>${qs.filter(q=>['draft','pendingReview'].includes(q.status)).length}</strong>待审核题</div><div><strong>${qs.filter(q=>q.status==='returned').length}</strong>退回题</div></div>${!eligible.length?note('本范围暂无可练习的已审核题目。可先审核题目，或回顾知识。','warn'):''}<label class="field">本轮题量<input type="number" id="galaxy-practice-count" min="1" max="200" value="${Math.min(eligible.length||1,12)}"></label><label class="field">本轮主观题批阅<select id="galaxy-grading-mode"><option value="on-finish">交卷后自动使用已配置API批阅</option><option value="on-submit">每题提交后自动使用API批阅</option><option value="manual">保存回答，之后手动发起批阅</option></select></label><div class="actions">${b('开始题目练习','galaxy.practice','',{primary:true,disabled:!eligible.length})}${ns[0]?nav('回顾知识',fromMap(r,{name:'map',topic:ns[0].topic,materialId:ns[0].materialId,nodeId:ns[0].id,view:'detail'})):''}${nav('前往题目审核',fromMap(r,mapRoute(r,{view:'questions',materialId:r.materialId})))}</div><p class="muted">待审核与退回题不会进入练习；客观题本地判分，简答与名词解释交给已配置API批阅。</p></section>`;}
function report(C){const {state:s,route:r}=C,ns=scopeNodes(s,r),qs=scopeQuestions(s,r),ids=new Set(qs.map(q=>q.id)),attempts=s.attempts.filter(a=>ids.has(a.questionId)),objective=attempts.filter(a=>['correct','incorrect'].includes(a.result?.status)),correct=objective.filter(a=>a.result.status==='correct').length,subjective=attempts.filter(a=>a.result?.status==='graded');return `<section class="galaxy-study"><h2>内容准备</h2><div class="galaxy-readiness"><div><strong>${ns.length}</strong>知识点</div><div><strong>${ns.filter(n=>n.adopted).length}</strong>已核对知识</div><div><strong>${qs.filter(q=>q.status==='approved').length}</strong>已审核题目</div></div><h2>学习记录</h2>${objective.length?`<p>已判定客观题：${objective.length}次，正确${correct}次，正确率${Math.round(correct/objective.length*100)}%。</p>`:empty('本范围暂无已判定的客观题记录。')}<p>已完成主观题批阅：${subjective.length}次。统计来自本地真实作答记录。</p><div class="actions">${nav('开始复习',fromMap(r,mapRoute(r,{view:'study',materialId:r.materialId,group:r.group,nodeId:r.nodeId})),{primary:true})}${nav('查看完整学习报告',fromMap(r,{name:'report',topic:r.topic}))}</div></section>`;}
const palette=galaxyPalette;
export function galaxyWorkspace(C){
 const {route:r}=C;
 let body;
 if(r.view==='detail'){
  const node=current(C).n;
  body=node?.manual?manualPointDetail(C,node):detail(C);
 }
 else if(r.view==='chapter'){
  const nodes=scopeNodes(C.state,r),chart=Boolean(r.group&&r.topic);
  body=(chart?graph(C):'')+(chart&&r.fullscreen?'':`<section class="galaxy-section"><h2>本模块知识</h2>${listNodes(C,nodes)}</section>`);
 }
 else if(r.view==='review')body=review(C);
 else if(r.view==='questions')body=questionReview(C);
 else if(r.view==='tasks')body=tasks(C);
 else if(r.view==='study')body=study(C);
 else if(r.view==='report')body=report(C);
 else if(r.view==='palette')body=palette(C);
 else body=overview(C);
 const showingMap=body.includes('id="galaxy-canvas"');
 const notice=!r.fullscreen&&!['tasks','palette'].includes(r.view)?syncReviewNotice(C,{compact:showingMap}):'';
 const heading=r.fullscreen?'':header(C,showingMap?notice:'');
 return `<div class="galaxy-workspace${r.fullscreen?' is-fullscreen':r.view==='palette'?' is-palette':''}">${r.fullscreen||r.view==='palette'?'':knowledgeTree(C)}<section class="galaxy-main">${heading}${showingMap?'':notice}${body}</section></div>`;
}
export function galaxyWrapped(C,body){return `<div class="galaxy-workspace">${knowledgeTree(C)}<section class="galaxy-main galaxy-integrated"><div class="galaxy-breadcrumb">${breadcrumb(C)}</div>${syncReviewNotice(C)}${body}</section></div>`;}
export function graphConfig(C){
 const {state:s,route:r}=C, scope=syncReviewScope(s,{...r,nodeId:undefined}), nodes=scope.nodes.filter(node=>!node.referenceOnly), ids=new Set(nodes.map(node=>node.id));
 return {fullscreen:!!r.fullscreen,nodes,topicNames:s.knowledge,focusTopics:scope.topicIds,
  focusGroups:new Set(scope.nodes.filter(node=>node.group).map(node=>referenceGroupId(node.topic,node.group))),
  relations:(s.galaxy?.relations||[]).filter(edge=>ids.has(edge.source)&&ids.has(edge.target)),relationTypes:s.galaxy?.relationTypes,selectedId:r.nodeId,
  ...hierarchyConfig(s,r,scope.topicIds,nodes,scope.nodes)};
}

function questionReview(C){const {state:s,route:r}=C,qs=scopeQuestions(s,r),unreviewed=qs.filter(q=>q.status!=='approved'),items=r.questionState==='approved'?qs.filter(q=>q.status==='approved'):unreviewed;const answer=q=>q.type==='简答'?q.rubric:q.type==='名词解释'?(q.fullName+'\n'+q.rubric):q.type==='计算'?String(q.correctNumber)+' '+q.unit:q.type==='排序'?q.correctOrder.map(id=>q.options.find(o=>o.id===id)?.text||'').join(' → '):(q.correctIds||[]).map(id=>q.options.find(o=>o.id===id)?.text||'').join('；');return `<section class="galaxy-review"><div class="actions">${nav('待审核 '+unreviewed.length,{...r,questionState:'pending',returnLocation:{...r}})}${nav('已审核 '+qs.filter(q=>q.status==='approved').length,{...r,questionState:'approved',returnLocation:{...r}})}${b('生成题目','galaxy.questions',r.materialId||'',{disabled:!s.galaxy.nodes.some(n=>n.adopted&&(!r.topic||n.topic===r.topic))})}${C.approvedQuestionIds?.length?nav('练习刚通过的题目',fromMap(r,mapRoute(r,{view:'study',materialId:r.materialId,questionIds:C.approvedQuestionIds}))):''}${r.materialId?b('补充材料题','galaxy.materialQuestion',r.materialId):''}${nav('打开完整题库',fromMap(r,{name:'questions',topic:r.topic,sourceId:r.materialId}))}</div>${items.length&&r.questionState!=='approved'?`<div class="galaxy-section-title"><label class="check"><input type="checkbox" data-galaxy-all="questions">已逐题核对本范围待审题</label>${b('通过已勾选题目','galaxy.questions.approve','',{primary:true})}</div>`:''}${items.map(q=>`<article class="galaxy-review-card"><header><label class="check">${q.status!=='approved'?`<input type="checkbox" data-galaxy-question="${h(q.id)}">`:''}<strong>${h(questionCode(q))} · ${h(q.type)}</strong></label>${pill(q.status==='approved'?'已审核':q.status==='returned'?'退回':'待审核',q.status==='approved'?'good':'warn')}</header><h2>${h(q.title)}</h2>${q.options?.length?'<ol>'+q.options.map(o=>'<li>'+h(o.text)+'</li>').join('')+'</ol>':''}<h3>答案与评分点</h3><p class="galaxy-answer-text">${h(answer(q)||'尚未完整填写')}</p><h3>解析</h3><p>${h(q.explanation||'尚无解析')}</p><div class="actions">${q.materialView?nav('预览题前材料',fromMap(r,{name:'question',id:q.id})):''}${q.sourceId?nav('核对原文',fromMap(r,{name:'reader',id:q.sourceId,chapterId:q.anchorId,paragraphIndex:q.sourceParagraphIndex})):''}${nav('编辑题目',fromMap(r,{name:'edit',id:q.id}))}${b('退回修改','question.return',q.id)}</div></article>`).join('')||empty(r.questionState==='approved'?'尚无审核通过的题目。':'本范围暂无待审核题目。')}<div class="galaxy-review-sticky"><div class="actions">${r.questionState!=='approved'&&items.length?b('通过已勾选题目','galaxy.questions.approve','',{primary:true}):''}${nav('进入复习',fromMap(r,mapRoute(r,{view:'study',materialId:r.materialId})),{disabled:!qs.some(q=>q.status==='approved')})}</div></div></section>`;}


