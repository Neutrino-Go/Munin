'use strict';

const D = require('./domain.cjs');
const Labels = require('./knowledge-labels.cjs');
const MAX_POINTS = 12000;
const MAX_GROUPS = 2000;
const MAX_DEPTH = 64;
const TITLE_MAX = 120;
const CONCLUSION_MAX = 1200;
const layout = state => state.system?.manualKnowledge;
const storedPoints = state => layout(state)?.points || [];
const storedGroups = state => layout(state)?.groups || [];
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const isId = value => typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const isVersion = value => Number.isSafeInteger(value) && value > 0;
const textValid = (value, limit) => typeof value === 'string' && value.trim() && value.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const isLocator = value => isObject(value) && isId(value.materialId) && isId(value.chapterId) &&
  isVersion(value.materialVersion) && isHash(value.sourceHash) &&
  Number.isSafeInteger(value.paragraphIndex) && value.paragraphIndex >= 0;
const locatorKey = ref => JSON.stringify([ref.materialId,ref.materialVersion,ref.sourceHash,ref.chapterId,ref.paragraphIndex,ref.assetId]);
const sourceList = point => point?.content?.sources || (point?.source ? [point.source] : []);
const contentLists = {details:'理解要点',sourceDetails:'补充条件与细节',sourceCautions:'补充注意事项'};
const currentSource = (material,source) => !!material && material.status === 'indexed' && !material.needsRebind &&
  material.version === source.materialVersion && material.hash === source.sourceHash;

function name(value, max, label) {
  if (!textValid(value, max) || /[\r\n\t]/.test(value)) D.fail('VALIDATION', `请填写有效的${label}（最多 ${max} 字）。`);
  return value.trim();
}

function stateForWrite(state) {
  return state.system.manualKnowledge ??= {groups: [], points: []};
}

function groupsFor(state, topic) {
  const materials = new Set((state.materials || []).filter(material => material.topic === topic).map(material => material.id));
  return [...storedGroups(state).filter(group => group.topic === topic),
    ...(state.system?.chapterGroups || []).filter(group => materials.has(group.materialId))];
}

function eligibleTopic(state, topic) {
  if (!D.hasTopic(state.knowledge, topic)) D.fail('NOT_FOUND', '该知识主题不存在，请重新选择。');
}

function locateSource(service,state,input,cache) {
  if (!isLocator(input)) D.fail('VALIDATION', '请选择有效的原文段落。');
  const material = state.materials.find(item => item.id === input.materialId);
  if (!currentSource(material,input)) D.fail('FILE_CHANGED', '原文版本已变化，请从当前章节重新选择。');
  const chapter = material.chapters.find(item => item.id === input.chapterId);
  const sectionKey = JSON.stringify([material.id,material.version,chapter?.id]);
  if (cache && !cache.has(sectionKey)) cache.set(sectionKey,chapter && service.store.getSection(material.id,material.version,chapter.id));
  const section = cache ? cache.get(sectionKey) : chapter && service.store.getSection(material.id,material.version,chapter.id);
  const paragraph = section?.paragraphs?.find(item => item.index === input.paragraphIndex);
  if (typeof paragraph?.text !== 'string' || paragraph.role === 'document-instruction' || paragraph.table?.covered) {
    D.fail('NOT_FOUND', '原文段落不存在或不可引用。');
  }
  const ref = {materialId:material.id, materialVersion:material.version, sourceHash:material.hash,
    chapterId:chapter.id, paragraphIndex:paragraph.index, chapterTitle:chapter.title,
    materialName:material.name, textHash:D.hash(paragraph.text)};
  return {ref,paragraph};
}

function selectSource(service,state,input,cache) {
  if (input === null) return null;
  const {ref,paragraph} = locateSource(service,state,input,cache);
  if (!paragraph.text.trim()) D.fail('NOT_FOUND', '原文段落不存在或不可引用。');
  return ref;
}

function selectFigure(service,state,input,cache) {
  const {ref,paragraph} = locateSource(service,state,input,cache);
  const figure = paragraph.figures?.find(item=>item.assetId===input.assetId);
  if (!figure) D.fail('NOT_FOUND','原文插图已变化，请重新选择。');
  return {...ref,assetId:figure.assetId,caption:captionFor(figure)};
}

function captionFor(figure) {
  return String(figure.caption||'原文插图').slice(0,500);
}

function optionalText(value,max,label) {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string' || value.length > max || (value.trim() && !textValid(value,max))) {
    D.fail('VALIDATION', `${label}内容无效或超过 ${max} 字。`);
  }
  return value.trim();
}

function boundedList(value,max,label) {
  if (!Array.isArray(value) || value.length > max) D.fail('VALIDATION',`${label}最多添加 ${max} 项。`);
  return value;
}

function contentLocations(service,state,input,old,select,limit,label,cache) {
  const prior = new Map(old.map(ref=>[locatorKey(ref),ref]));
  const seen = new Set();
  const list = [];
  for (const value of boundedList(input,limit,label)) {
    if (!isLocator(value) || (select===selectFigure && !isHash(value.assetId))) D.fail('VALIDATION',`${label}位置无效。`);
    const key = locatorKey(select===selectFigure?value:{...value,assetId:undefined});
    if (seen.has(key)) continue;
    seen.add(key);
    const {label:previousLabel,...ref} = prior.get(key) || select(service,state,value,cache);
    const caption = optionalText(value.label,160,'显示名称');
    list.push(caption?{...ref,label:caption}:ref);
  }
  return list;
}

function contentIds(input,prior,max,label,valid) {
  const known = new Set(prior);
  return [...new Set(boundedList(input,max,label).map(id=>{
    if (!isId(id) || (!known.has(id) && !valid(id))) D.fail('NOT_FOUND',`${label}已变化，请重新选择。`);
    return id;
  }))];
}

function makeContent(service,state,input,old,{maxList=32,maxTotal=24000}={}) {
  const existing = old?.content;
  if (input.content === undefined) {
    if (!existing || input.source === undefined) return existing;
    const source = selectSource(service,state,input.source);
    return {...existing,sources:source?[source,...existing.sources.filter(ref=>locatorKey(ref)!==locatorKey(source))].slice(0,24):[]};
  }
  if (!isObject(input.content)) D.fail('VALIDATION','知识点正文格式无效。');
  const data=input.content, cache=new Map(), previousSources=sourceList(old);
  const body=optionalText(data.body??existing?.body,12000,'正文');
  const caution=optionalText(data.caution??existing?.caution,2000,'易混淆点');
  const blocks=Object.fromEntries(Object.entries(contentLists).map(([key,label])=>[key,
    boundedList(data[key]??existing?.[key]??[],maxList,label).map(value=>optionalText(value,1000,label)).filter(Boolean)]));
  if (body.length+caution.length+Object.values(blocks).flat().reduce((sum,text)=>sum+text.length,0)>maxTotal) {
    D.fail('VALIDATION',`知识点正文和补充说明合计最多 ${maxTotal} 字。`);
  }
  const sources=data.sources===undefined?(input.source===undefined?previousSources:[selectSource(service,state,input.source,cache)].filter(Boolean)):
    contentLocations(service,state,data.sources,previousSources,selectSource,24,'原文依据',cache);
  const figures=data.figures===undefined?existing?.figures||[]:
    contentLocations(service,state,data.figures,existing?.figures||[],selectFigure,12,'原文插图',cache);
  const demoIds=data.demoIds===undefined?existing?.demoIds||[]:contentIds(data.demoIds,existing?.demoIds||[],12,'交互演示',
    id=>require('./interactive-demos.cjs').available(state,id));
  let related;
  const relatedIds=data.relatedIds===undefined?existing?.relatedIds||[]:contentIds(data.relatedIds,existing?.relatedIds||[],24,'关联知识点',id=>{
    related??=new Set(require('./galaxy.cjs').nodes(state).filter(node=>node.adopted&&!node.referenceOnly).map(node=>node.id));
    return id!==old?.id&&related.has(id);
  });
  return {body,details:blocks.details,caution,sourceDetails:blocks.sourceDetails,sourceCautions:blocks.sourceCautions,sources,figures,demoIds,relatedIds};
}

function location(state, topic, parentId, groupId, ownId) {
  if (parentId) {
    const indexed = new Map(storedPoints(state).filter(item => item.topic === topic).map(item => [item.id,item]));
    let parent = indexed.get(parentId), depth = 0;
    if (!parent) D.fail('NOT_FOUND', '上级知识点不存在或不属于此主题。');
    while (parent) {
      if (parent.id === ownId) D.fail('VALIDATION', '知识点不能移动到自身或其下级。');
      if (++depth >= MAX_DEPTH) D.fail('LIMIT', '知识点层级已达上限。');
      parent = indexed.get(parent.parentId);
    }
    return {parentId,groupId:null};
  }
  if (groupId && !groupsFor(state,topic).some(group => group.id === groupId)) D.fail('NOT_FOUND', '该分组已变化，请重新选择。');
  return {parentId:null,groupId:groupId||null};
}

function assertUniqueTitle(state, point) {
  if (storedPoints(state).some(item => item.id !== point.id && item.topic === point.topic && item.parentId === point.parentId &&
      item.groupId === point.groupId && (item.generatedGroupKey||null)===(point.generatedGroupKey||null) &&
      D.topicNameKey(item.title) === D.topicNameKey(point.title))) {
    D.fail('DUPLICATE', '同一位置已存在同名知识点。');
  }
}

function createPointTopic(state,input){
  if(!isObject(input.newTopic)||input.id||input.topic||input.groupId||input.parentId||input.generatedGroup){
    D.fail('VALIDATION','新建主题的知识点应直接保存在该主题下。');
  }
  const Topics=require('./topics.cjs'),name=Topics.nameFor(state,input.newTopic.name);
  if(Object.keys(state.knowledge).length>=1000)D.fail('LIMIT','主题数量已达上限。');
  const topic=D.id('topic');
  state.knowledge[topic]=name;
  state.system.mapTopicIds=[...new Set([...(state.system.mapTopicIds||[]),topic])];
  if(input.newTopic.assignment!==undefined)Topics.setAssignment(state,topic,input.newTopic.assignment);
  return topic;
}

function savePoint(service, state, input) {
  const data = stateForWrite(state);
  const old = input.id ? data.points.find(point => point.id === input.id) : null;
  if (input.id && !old) D.fail('NOT_FOUND', '知识点不存在。');
  if (old) service.assertVersion(old.version,input.expectedVersion);
  else if (data.points.length >= MAX_POINTS) D.fail('LIMIT','手动知识点数量已达上限。');
  const topic = input.newTopic===undefined ? (old?.topic || input.topic) : createPointTopic(state,input);
  eligibleTopic(state, topic);
  if (old && input.topic !== undefined && input.topic !== old.topic) D.fail('VALIDATION', '请在原主题内编辑或移动知识点。');
  const parentId = Object.hasOwn(input,'parentId') ? input.parentId : old?.parentId;
  const groupId = Object.hasOwn(input,'groupId') ? input.groupId : old?.groupId;
  let generatedGroupKey=!parentId&&!groupId?old?.generatedGroupKey:null;
  if(Object.hasOwn(input,'generatedGroup')){
    generatedGroupKey=null;
    if(input.generatedGroup){
      if(parentId||groupId||!textValid(input.generatedGroup,160))D.fail('VALIDATION','请选择有效的知识点分组。');
      generatedGroupKey=require('./galaxy-map-edits.cjs').generatedGroupKey(state,require('./galaxy.cjs').nodes(state),topic,input.generatedGroup);
      if(!generatedGroupKey)D.fail('NOT_FOUND','该分组已变化，请重新选择。');
    }
  }
  const content = makeContent(service,state,input,old);
  const title = name(input.title,TITLE_MAX,'标题');
  const displayTitle = input.displayTitle===undefined?old?.displayTitle:
    typeof input.displayTitle==='string'?input.displayTitle.trim():input.displayTitle;
  const point = {
    id:old?.id || D.id('manual-point'), topic,
    ...location(state,topic,parentId,groupId,old?.id),
    ...(generatedGroupKey&&{generatedGroupKey}),
    title,...Labels.metadata(displayTitle,title,{allowClear:true}),
    conclusion:typeof input.conclusion === 'string' ? input.conclusion.trim() : '',
    source:content ? content.sources[0]||null : input.source === undefined ? old?.source||null : selectSource(service,state,input.source),
    ...(content && {content}),
    version:(old?.version||0)+1
  };
  if (!textValid(point.conclusion,CONCLUSION_MAX)) D.fail('VALIDATION', `请填写知识点结论（最多 ${CONCLUSION_MAX} 字）。`);
  assertUniqueTitle(state,point);
  if (old) data.points[data.points.indexOf(old)] = point;
  else data.points.push(point);
  return {id:point.id,topic,version:point.version};
}

function saveGroup(service,state,input) {
  const data = stateForWrite(state);
  const old = input.id ? data.groups.find(group => group.id === input.id) : null;
  if (input.id && !old) D.fail('NOT_FOUND', '分组不存在。');
  if (old) service.assertVersion(old.version,input.expectedVersion);
  else if (data.groups.length >= MAX_GROUPS) D.fail('LIMIT','手动分组数量已达上限。');
  const topic=old?.topic || input.topic, title=name(input.title,60,'分组名称');
  eligibleTopic(state,topic);
  if (groupsFor(state,topic).some(group => group.id !== old?.id && D.topicNameKey(group.title) === D.topicNameKey(title))) {
    D.fail('DUPLICATE','此主题已存在同名分组。');
  }
  const group={id:old?.id || D.id('manual-group'),topic,title,version:(old?.version||0)+1};
  if (old && old.title!==title) stabilizeRenamedGroupLinks(state,old);
  if (old) data.groups[data.groups.indexOf(old)] = group;
  else data.groups.push(group);
  return {id:group.id,topic,version:group.version};
}

function confirmRemoval(service,record,input,label) {
  if (!record) D.fail('NOT_FOUND',label+'不存在或已移除。');
  if (input.confirmed!==true) D.fail('CONFIRM','请先确认删除'+label+'。');
  service.assertVersion(record.version,input.expectedVersion);
}

function rehomePoints(data,moving,topic,destination,removedId) {
  if (!moving.length) return;
  const movingIds = new Set(moving.map(point=>point.id));
  const siblingTitles = new Set(data.points.filter(point=>point.topic===topic&&point.id!==removedId&&
    !movingIds.has(point.id)&&(point.parentId||null)===destination.parentId&&(point.groupId||null)===destination.groupId&&
    (point.generatedGroupKey||null)===(destination.generatedGroupKey||null))
    .map(point=>D.topicNameKey(point.title)));
  for (const point of moving) {
    const title = D.topicNameKey(point.title);
    if (siblingTitles.has(title)) {
      D.fail('DUPLICATE',`目标位置已有同名知识点「${point.title}」。请先调整名称或位置，再删除。`);
    }
    siblingTitles.add(title);
  }
  data.points = data.points.map(point=>movingIds.has(point.id)?
    {...point,...destination,version:point.version+1}:point);
}

function detachGeneratedDirectoryGroup(state,topic,groupKeys){
  const data=layout(state);
  const moving=(data?.points||[]).filter(point=>point.topic===topic&&!point.parentId&&groupKeys.has(point.generatedGroupKey));
  if(!moving.length)return;
  rehomePoints(data,moving,topic,{parentId:null,groupId:null,generatedGroupKey:null});
  for(const point of data.points)if(point.generatedGroupKey===null)delete point.generatedGroupKey;
}

function reviseQuestionDirectory(state,changes) {
  const savedVersions = new Set(state.questionVersions.map(record=>record.id));
  let count = 0;
  for (const question of state.questions) {
    if (question.status === 'archived') continue;
    const patch = changes(question);
    if (!patch) continue;
    // This is a directory change. Keep the source and approval of the live
    // question and retain the previous edition for historical review.
    const previousVersion = isVersion(question.version)?question.version:1;
    const previousId = question.versionId || question.id+'@'+previousVersion;
    if (!savedVersions.has(previousId)) {
      state.questionVersions.push({id:previousId,questionId:question.id,snapshot:D.clone(question)});
      savedVersions.add(previousId);
    }
    const version = previousVersion+1;
    Object.assign(question,patch,{version,versionId:question.id+'@'+version});
    count++;
  }
  return count;
}

function legacyGroupQuestions(state,group) {
  if (!group.topic) return new Set();
  const linked = state.questions.filter(question=>question.status!=='archived'&&question.topic===group.topic&&
    !question.knowledgeGroupId&&question.knowledgeGroupName===group.title);
  if (!linked.length) return new Set();
  const name = D.topicNameKey(group.title);
  const sharesTitle = other=>D.topicNameKey(other.title)===name;
  const savedCollision = groupsFor(state,group.topic).some(other=>other.id!==group.id&&sharesTitle(other));
  if (savedCollision) return new Set();
  const projectedCollision = require('./galaxy.cjs').mapNodes(state).some(node=>
    node.topic===group.topic&&node.group&&node.manualGroupId!==group.id&&D.topicNameKey(node.group)===name);
  return new Set(projectedCollision?[]:linked.map(question=>question.id));
}

function stabilizeRenamedGroupLinks(state,group) {
  const legacy = legacyGroupQuestions(state,group);
  if (legacy.size) reviseQuestionDirectory(state,question=>legacy.has(question.id)?
    {knowledgeGroupId:group.id,knowledgeGroupName:''}:null);
}

function detachDirectoryGroup(state,group) {
  // Resolve title-only links before moving points or removing the saved record.
  const legacy = legacyGroupQuestions(state,group);
  const roots = storedPoints(state).filter(point=>!point.parentId&&point.groupId===group.id);
  const rootsByTopic = new Map();
  for (const point of roots) {
    if (!rootsByTopic.has(point.topic)) rootsByTopic.set(point.topic,[]);
    rootsByTopic.get(point.topic).push(point);
  }
  for (const [topic,points] of rootsByTopic) {
    rehomePoints(layout(state),points,topic,{parentId:null,groupId:null});
  }
  const updatedQuestionCount = reviseQuestionDirectory(state,question=>
    question.knowledgeGroupId===group.id||legacy.has(question.id)?{knowledgeGroupId:'',knowledgeGroupName:''}:null);
  return {movedPointCount:roots.length,updatedQuestionCount};
}

function removeGroup(service,state,input) {
  const group = storedGroups(state).find(item=>item.id===input.id);
  confirmRemoval(service,group,input,'分组');
  const counts = detachDirectoryGroup(state,group);
  const data = stateForWrite(state);
  data.groups = data.groups.filter(item=>item.id!==group.id);
  return {id:group.id,topic:group.topic,removed:true,...counts};
}

function removePoint(service,state,input) {
  const point = storedPoints(state).find(item=>item.id===input.id);
  confirmRemoval(service,point,input,'知识点');
  const data = stateForWrite(state);
  const children = data.points.filter(item=>item.topic===point.topic&&item.parentId===point.id);
  const parentId = data.points.some(item=>item.id===point.parentId&&item.topic===point.topic)?point.parentId:null;
  const groupId = !parentId&&point.groupId&&groupsFor(state,point.topic).some(group=>group.id===point.groupId)?point.groupId:null;
  rehomePoints(data,children,point.topic,{parentId,groupId,...(!parentId&&point.generatedGroupKey&&{generatedGroupKey:point.generatedGroupKey})},point.id);
  data.points = data.points.filter(item=>item.id!==point.id);
  const updatedQuestionCount = reviseQuestionDirectory(state,question=>{
    if (!Array.isArray(question.knowledgeNodeIds)||!question.knowledgeNodeIds.includes(point.id)) return null;
    return {knowledgeNodeIds:question.knowledgeNodeIds.filter(id=>id!==point.id)};
  });
  return {id:point.id,topic:point.topic,parentId,groupId,removed:true,movedPointCount:children.length,updatedQuestionCount};
}

const isStoredText = (value,limit) => value==='' || textValid(value,limit);
function isStoredLocation(source,figure=false) {
  return isLocator(source)&&isHash(source.textHash)&&textValid(source.chapterTitle,1000)&&textValid(source.materialName,512)&&
    (source.label===undefined||textValid(source.label,160))&&(!figure||isHash(source.assetId)&&textValid(source.caption,500));
}

function validateContent(content,source,invalid,{maxList=32,maxTotal=24000}={}) {
  if (!isObject(content) || !isStoredText(content.body,12000) || !isStoredText(content.caution,2000)) invalid();
  let textSize=content.body.length+content.caution.length;
  for (const key of Object.keys(contentLists)) {
    const rows=content[key];
    if (!Array.isArray(rows) || rows.length>maxList || rows.some(row=>!textValid(row,1000))) invalid();
    textSize+=rows.reduce((sum,row)=>sum+row.length,0);
  }
  if (textSize>maxTotal) invalid();
  for (const [key,max,isValid,identity] of [
    ['sources',24,isStoredLocation,locatorKey],['figures',12,row=>isStoredLocation(row,true),locatorKey],
    ['demoIds',12,isHash,id=>id],['relatedIds',24,isId,id=>id]
  ]) {
    const items=content[key];
    if (!Array.isArray(items) || items.length>max || items.some(item=>!isValid(item)) || new Set(items.map(identity)).size!==items.length) invalid();
  }
  if (!D.equal(content.sources[0]||null,source)) invalid();
}

function validateStored(state) {
  const data = layout(state);
  if (data === undefined) return;
  const invalid = () => D.fail('INTEGRITY', '学习包中的手动知识和分组无效。');
  if (!isObject(data) || !Array.isArray(data.groups) || data.groups.length > MAX_GROUPS ||
      !Array.isArray(data.points) || data.points.length > MAX_POINTS) invalid();
  const ids = new Set();
  for (const entry of [...data.groups,...data.points]) {
    if (!isObject(entry) || !isId(entry.id) || ids.has(entry.id) || !D.hasTopic(state.knowledge,entry.topic) ||
        !isVersion(entry.version) || !textValid(entry.title,TITLE_MAX) || /[\r\n\t]/.test(entry.title)) invalid();
    ids.add(entry.id);
  }
  const pointIds = new Map(data.points.map(point => [point.id,point]));
  for (const point of data.points) {
    if (!textValid(point.conclusion,CONCLUSION_MAX) || !(point.parentId===null || isId(point.parentId)) ||
        !(point.groupId===null || !point.parentId && isId(point.groupId)) ||
        point.generatedGroupKey!==undefined&&(point.parentId||point.groupId||!textValid(point.generatedGroupKey,160))) invalid();
    if ((point.displayTitle!==undefined||point.displayTitleFor!==undefined)&&!Labels.visible(point).displayTitle) invalid();
    const source=point.source;
    if (source!==null&&!isStoredLocation(source)) invalid();
    if (point.content!==undefined) validateContent(point.content,source,invalid);
    let current=point, depth=0;
    while (current.parentId) {
      current=pointIds.get(current.parentId);
      if (!current || current.topic!==point.topic || ++depth>=MAX_DEPTH) invalid();
    }
  }
}

function nodes(state) {
  const points = storedPoints(state).filter(point=>D.hasTopic(state.knowledge,point.topic));
  if (!points.length) return [];
  const byId = new Map(points.map(point=>[point.id,point]));
  const materials = new Map(state.materials.map(material=>[material.id,material]));
  const groupsByTopic = new Map([...new Set(points.map(point=>point.topic))].map(topic=>[topic,new Map(groupsFor(state,topic).map(group=>[group.id,group]))]));
  return points.map(point=>{
    let root=point, depth=0;
    while (root.parentId&&byId.has(root.parentId)&&++depth<MAX_DEPTH) root=byId.get(root.parentId);
    const group=groupsByTopic.get(point.topic).get(root.groupId);
    const source=point.source, material=materials.get(source?.materialId), content=point.content;
    const assignment=state.galaxy?.assignments?.[point.topic];
    const assigned=assignment?.status==='adopted';
    const needsSync=!!source&&!currentSource(material,source);
    return {id:point.id,title:point.title,...Labels.visible(point),conclusion:point.conclusion,topic:point.topic,
      manual:true,manualParentId:point.parentId,manualGroupId:group?.id||null,source,
      ...(root.generatedGroupKey&&{manualGeneratedGroupKey:root.generatedGroupKey}),
      details:content?.details||[],caution:content?.caution||'',
      ...(content&&{content,body:content.body,sourceDetails:content.sourceDetails,sourceCautions:content.sourceCautions}),
      group:group?.title||null,moduleKey:group?.id||null,referenceOnly:false,adopted:true,
      materialId:source?.materialId||null,materialName:material?.name||source?.materialName||'',
      sourceHash:source?.sourceHash||null,materialVersion:source?.materialVersion||null,
      sourceVersion:source?.materialVersion||null,currentSourceVersion:material?.version||null,
      needsSync,sourceStatus:source?(needsSync?'outdated':'current'):'manual',references:sourceList(point),
      fieldId:assignment?.fieldId||'unclassified',domain:assigned?assignment.domain:'待确定领域',
      ...(assigned&&assignment.subjectId&&{subjectId:assignment.subjectId}),assignmentPending:!assigned,
      contentHash:D.hash({title:point.title,conclusion:point.conclusion,source,...(content&&{content})})};
  });
}

function commands(service) {
  const mutations=Object.fromEntries([
    ['manual.knowledge.save',savePoint],['manual.knowledge.remove',removePoint],
    ['manual.knowledge.group.save',saveGroup],['manual.knowledge.group.remove',removeGroup]
  ].map(([action,mutate])=>[action,input=>service.tx(action,state=>mutate(service,state,input),input)]));
  const demos=require('./interactive-demos.cjs');
  return {...mutations,
    'manual.knowledge.demo.list':()=>({demos:demos.library(service.read())}),
    'manual.knowledge.demo.import':input=>demos.importDemo(service,input)};
}

module.exports={commands,groupsFor,nodes,savePoint,saveGroup,selectSource,currentSource,sourceList,makeContent,validateContent,validateStored,detachDirectoryGroup,detachGeneratedDirectoryGroup,stabilizeRenamedGroupLinks};
