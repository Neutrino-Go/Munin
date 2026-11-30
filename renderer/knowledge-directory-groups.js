// Saved group IDs distinguish user folders and chapter folders with identical titles.
export function savedDirectoryGroups(state){
 const materials=new Map((state.materials||[]).map(material=>[material.id,material]));
 return [
  ...(state.system?.manualKnowledge?.groups||[]),
  ...(state.system?.chapterGroups||[]).flatMap(group=>{
   const material=materials.get(group.materialId);
   return material?[{...group,topic:material.topic,materialName:material.name}]:[];
  })
 ];
}

export function directoryGroups(records,topic,nodes){
 const groups=new Map(records.filter(group=>group.topic===topic)
  .map(record=>['saved:'+record.id,{title:record.title,record,points:[]}]));
 for(const node of nodes){
  if(!node.group)continue;
  const key=node.manualGroupId?'saved:'+node.manualGroupId:'title:'+node.group;
  if(!groups.has(key))groups.set(key,{title:node.group,points:[]});
  groups.get(key).points.push(node);
 }
 const counts=new Map();
 for(const {title} of groups.values())counts.set(title,(counts.get(title)||0)+1);
 return [...groups.values()].map(group=>({...group,ambiguous:counts.get(group.title)>1}));
}

export function pointMatchesDirectoryGroup(node,scope){
 if(scope.groupId)return node.manualGroupId===scope.groupId;
 return (!scope.group||node.group===scope.group)&&(scope.groupKind!=='generated'||!node.manual||node.manualGeneratedGroup);
}
