'use strict';

const {fail,hasTopic,topicNameKey}=require('./domain.cjs');
const groupKey=(topic,group)=>JSON.stringify([topic,group]);
const pointKey=id=>JSON.stringify(id);

// Changes to the map must not rewrite reviewed cards, their references or hashes.
function entry(edits,source){
 // Handwritten points use their own records and stable IDs, even when a label overlaps an AI group.
 if(source.manual)return {node:source,group:source.group,removed:false};
 const edit=edits?.points?.[pointKey(source.id)];
 const group=edit?.group??source.group;
 const alias=edits?.groupTitles?.[groupKey(source.topic,group)];
 const node=edit||alias?{...source,group:alias??group}:source;
 if(edit?.title){
  node.title=edit.title;
  node.manualTitle=true;
  delete node.displayTitle;
  delete node.displayTitleFor;
  delete node.shortTitle;
 }
 if(edit?.group!==undefined)node.moduleKey=edit.moduleKey;
 if(edit?.group!==undefined||alias){
  delete node.moduleDisplayTitle;
  delete node.moduleDisplayTitleFor;
 }
 if(alias)node.manualGroupTitle=true;
 return {node,group,removed:edit?.removed===true};
}

function project(state,nodes){
 const edits=state.galaxy?.mapEdits;
 if(!edits&&!nodes.some(node=>node.manualGeneratedGroupKey))return nodes;
 const visible=[],groups=new Map();
 for(const source of nodes){
  const {node,group,removed}=entry(edits,source);
  if(!removed){
   visible.push(node);
   if(!source.manual&&group&&node.group)groups.set(groupKey(node.topic,group),node);
  }
 }
 return visible.map(node=>{
  if(!node.manualGeneratedGroupKey)return node;
  const group=groups.get(groupKey(node.topic,node.manualGeneratedGroupKey));
  return group?{...node,group:group.group,moduleKey:group.moduleKey,manualGeneratedGroup:true}:node;
 });
}

function generatedGroupKey(state,nodes,topic,title){
 const edits=state.galaxy?.mapEdits;
 for(const node of nodes){
  if(node.manual||node.topic!==topic)continue;
  const current=entry(edits,node);
  if(!current.removed&&current.node.group===title)return current.group;
 }
 return null;
}

function savePoint(state,id,patch){
 const edits=state.galaxy.mapEdits??={};
 edits.points??={};
 const key=pointKey(id);
 edits.points[key]={...edits.points[key],...patch};
}

function label(value,kind,limit){
 if(typeof value!=='string'||/[\u0000-\u001f\u007f]/u.test(value))fail('VALIDATION',`请填写有效的${kind}名称。`);
 const name=value.trim();
 if(!name||Array.from(name).length>limit)fail('VALIDATION',`${kind}名称需为 1–${limit} 个字符。`);
 return name;
}

function topicEntries(state,nodes,topic){
 if(typeof topic!=='string'||!hasTopic(state.knowledge,topic))fail('NOT_FOUND','主题不存在。');
 return nodes(state).filter(node=>node.topic===topic).map(node=>entry(state.galaxy.mapEdits,node));
}

function getPoint(entries,id){
 const point=entries.find(item=>item.node.id===id);
 if(!point)fail('NOT_FOUND','知识点已变化或不属于此主题。');
 return point;
}

function requireVisible(point){
 if(point.removed)fail('NOT_FOUND','知识点已从知识地图删除。');
 return point.node;
}

function groupEntries(entries,group){
 const matches=entries.filter(({node})=>node.group===group);
 if(!matches.length)fail('NOT_FOUND','分组已变化或不属于此主题。');
 return matches;
}

function confirmed(input){
 if(input.confirm!==true)fail('CONFIRM','请确认从知识地图删除。');
}

function commands(nodes){
 const change=(action,apply)=>input=>this.tx(action,state=>{
  const entries=topicEntries(state,nodes,input.topic);
  return apply(state,entries,input);
 },input);
 return {
  'galaxy.point.move':change('galaxy.point.move',(state,entries,input)=>{
   const {topic,nodeId,fromGroup,toGroup}=input;
   const node=requireVisible(getPoint(entries,nodeId));
   const destination=groupEntries(entries,toGroup).find(item=>!item.removed);
   if(!destination)fail('NOT_FOUND','目标分组已删除。');
   if(node.group===toGroup)return {changed:false,topic,nodeId,fromGroup,toGroup};
   if(node.group!==fromGroup)fail('CONFLICT','知识点的分组已变化，请重新拖动。');
   savePoint(state,nodeId,{group:destination.group,moduleKey:destination.node.moduleKey??null});
   return {changed:true,topic,nodeId,fromGroup,toGroup};
  }),
  'galaxy.point.rename':change('galaxy.point.rename',(state,entries,input)=>{
   const {topic,nodeId,expectedTitle}=input,title=label(input.title,'知识点',100);
   const node=requireVisible(getPoint(entries,nodeId));
   if(node.manualTitle&&node.title===title)return {changed:false,topic,nodeId,title};
   if(expectedTitle!==undefined&&node.title!==expectedTitle)fail('CONFLICT','知识点名称已变化，请重新打开。');
   savePoint(state,nodeId,{title});
   return {changed:true,topic,nodeId,title};
  }),
  'galaxy.point.delete':change('galaxy.point.delete',(state,entries,input)=>{
   confirmed(input);
   const {topic,nodeId}=input,point=getPoint(entries,nodeId);
   if(!point.removed)savePoint(state,nodeId,{removed:true});
   return {changed:!point.removed,topic,nodeId};
  }),
  'galaxy.group.rename':change('galaxy.group.rename',(state,entries,input)=>{
   const {topic,group}=input,title=label(input.title,'分组',80);
   const visible=entries.filter(item=>!item.removed),members=groupEntries(visible,group);
   if(group===title&&members.every(({node})=>node.manualGroupTitle))return {changed:false,topic,group,title};
   if(visible.some(({node})=>node.group!==group&&topicNameKey(node.group)===topicNameKey(title)))fail('GROUP_DUPLICATE','该主题已存在同名分组。');
   const edits=state.galaxy.mapEdits??={};
   edits.groupTitles??={};
   for(const key of new Set(members.map(item=>groupKey(topic,item.group))))edits.groupTitles[key]=title;
   for(const question of state.questions||[]){
    if(question.topic===topic&&!question.knowledgeGroupId&&question.knowledgeGroupName===group)question.knowledgeGroupName=title;
   }
   return {changed:true,topic,group,title};
  }),
  'galaxy.group.delete':change('galaxy.group.delete',(state,entries,input)=>{
   confirmed(input);
   const {topic,group}=input,members=groupEntries(entries,group).filter(item=>!item.removed);
   require('./manual-knowledge.cjs').detachGeneratedDirectoryGroup(state,topic,new Set(members.map(item=>item.group)));
   for(const {node} of members)savePoint(state,node.id,{removed:true});
   return {changed:!!members.length,topic,group,count:members.length};
  }),
 };
}

module.exports={commands,project,generatedGroupKey};
