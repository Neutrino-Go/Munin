import {moduleTreeLabel,treeLabel} from './galaxy-tree-labels.js';
import {topicScopeIdentity} from './sync-review-scope.js';
import {directoryGroups,savedDirectoryGroups} from './knowledge-directory-groups.js';

const existingLinks='keep-existing-links';
const pointsFor=(state,topic)=>(state.galaxy?.nodes||[]).filter(node=>node.topic===topic);
const ownsTopic=(state,topic)=>topic&&Object.hasOwn(state.knowledge||{},topic);
const IDs=question=>Array.isArray(question.knowledgeNodeIds)?[...new Set(question.knowledgeNodeIds)]:[];

export function questionDirectoryGroupIndex(state){
 const byId=new Map(savedDirectoryGroups(state).map(group=>[group.id,group]));
 const byTopic=new Map();
 for(const group of byId.values()){
  if(!byTopic.has(group.topic))byTopic.set(group.topic,new Map());
  if(!byTopic.get(group.topic).has(group.title))byTopic.get(group.topic).set(group.title,group);
 }
 for(const point of state.galaxy?.nodes||[]){
  if(!point.group)continue;
  if(!byTopic.has(point.topic))byTopic.set(point.topic,new Map());
  const groups=byTopic.get(point.topic);
  if(!point.manual||!groups.has(point.group))groups.set(point.group,{id:'',topic:point.topic,title:point.group});
 }
 return {byId,byTopic};
}

function groupFor(state,topic,groupId,groupName){
 const {byId,byTopic}=questionDirectoryGroupIndex(state);
 const group=groupId?byId.get(groupId):byTopic.get(topic)?.get(groupName);
 return group?.topic===topic?group:null;
}

function directoryPatch(node,group){
 return {
  knowledgeNodeIds:node?[node.id]:[],
  knowledgeGroupId:node?'':group?.id||'',
  knowledgeGroupName:node||group?.id?'':group?.title||''
 };
}

export function questionDirectoryDraft(state,scope={}){
 const source=state.materials?.find(material=>material.id===scope.sourceId);
 const node=(state.galaxy?.nodes||[]).find(point=>point.id===scope.nodeId);
 const topics=Object.keys(state.knowledge||{});
 const scopedTopic=(scope.fieldId||scope.domain)&&topics.find(topic=>{
  const identity=topicScopeIdentity(state,topic);
  const fieldId=scope.fieldId==='unknown'?'unclassified':scope.fieldId;
  return (!fieldId||identity.fieldId===fieldId)&&(!scope.domain||identity.domain===scope.domain);
 });
 const topic=[node?.topic,scope.topic,source?.topic,scopedTopic,topics[0]].find(value=>ownsTopic(state,value))||'';
 const group=groupFor(state,topic,scope.groupId,scope.group);
 const nodeChapter=node?.references?.find(reference=>source?.chapters?.some(chapter=>chapter.id===reference.chapterId));
 const anchorId=nodeChapter?.chapterId||source?.chapters?.[0]?.id;
 return {topic,...directoryPatch(node?.topic===topic?node:null,group),...(source?.topic===topic&&anchorId?{sourceId:source.id,anchorId}:{})};
}

export function questionDirectoryOptions(state,question){
 const nodes=pointsFor(state,question.topic);
 const byId=new Map(nodes.map(node=>[node.id,node]));
 const groups=directoryGroups(savedDirectoryGroups(state),question.topic,nodes);
 const options=[{value:'',label:'仅归到当前主题'}];
 const addPoints=(points,groupLabel)=>{for(const node of points){
   const ancestry=new Set([node.id]);
   const labels=[treeLabel(node)];
   for(let parent=byId.get(node.manualParentId);parent&&!ancestry.has(parent.id);parent=byId.get(parent.manualParentId)){
    labels.unshift(treeLabel(parent));
    ancestry.add(parent.id);
   }
   options.push({value:'node:'+node.id,label:(groupLabel?[groupLabel,...labels]:labels).join(' / ')});
 }};
 for(const {title,record,points,ambiguous} of groups){
  const label=(record?title:moduleTreeLabel(points,title))+(record&&ambiguous?' · '+(record.materialName||'手动分组'):'');
  options.push({value:record?'group-id:'+record.id:'group-name:'+title,label});
  addPoints(points,label);
 }
 addPoints(nodes.filter(point=>!point.group),'');
 const ids=IDs(question);
 const groupValue=question.knowledgeGroupId?'group-id:'+question.knowledgeGroupId:
  question.knowledgeGroupName?'group-name:'+question.knowledgeGroupName:'';
 let value=ids.length===1?'node:'+ids[0]:groupValue;
 if(ids.length>1||value&&!options.some(option=>option.value===value)){
  value=existingLinks;
  options.push({value,label:ids.length>1?'保留现有 '+ids.length+' 项知识点关联':'保留现有目录关联'});
 }
 return {value,options};
}

export function questionDirectoryPatch(state,question,value){
 if(value===existingLinks)return {};
 if(value.startsWith('node:'))return directoryPatch(pointsFor(state,question.topic).find(node=>node.id===value.slice(5)));
 if(value.startsWith('group-id:'))return directoryPatch(null,groupFor(state,question.topic,value.slice(9)));
 if(value.startsWith('group-name:'))return directoryPatch(null,groupFor(state,question.topic,'',value.slice(11)));
 return directoryPatch();
}
