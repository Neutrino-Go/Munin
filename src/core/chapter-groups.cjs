'use strict';

const D=require('./domain.cjs');
const {detachDirectoryGroup,stabilizeRenamedGroupLinks}=require('./manual-knowledge.cjs');

const titleKey=title=>String(title??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();
const sourceHash=/^[a-f0-9]{64}$/i;

function getGroups(state,materialId){
 const groups=Array.isArray(state.system?.chapterGroups)?state.system.chapterGroups:[];
 return materialId===undefined?groups:groups.filter(group=>group.materialId===materialId);
}

function currentChapterIds(group,material){
 if(group.materialId!==material?.id||group.materialVersion!==material.version||group.sourceHash!==material.hash)return [];
 const present=new Set(material.chapters.map(chapter=>chapter.id));
 return group.chapters.map(chapter=>chapter.id).filter(id=>present.has(id));
}

function assertTitle(title,groups,groupId){
 if(typeof title!=='string'||!title.trim()||title.trim().length>80)D.fail('VALIDATION','请填写 1–80 字的分组名称。');
 if(groups.some(group=>group.id!==groupId&&titleKey(group.title)===titleKey(title)))D.fail('DUPLICATE','这份资料中已有同名分组。');
}

function saveGroup(service,state,{materialId,groupId,title,chapterIds,expectedVersion,expectedGroupVersion}={}){
 const material=service.find(state,'materials',materialId,'资料');
 service.assertVersion(material.version,expectedVersion);
 if(!material.chapters.length)D.fail('VALIDATION','此资料没有可编排的章节。');
 if(typeof material.hash!=='string'||!sourceHash.test(material.hash))D.fail('VALIDATION','资料缺少索引校验信息，请更新索引后再分组。');
 const local=getGroups(state,materialId);
 const existing=groupId===undefined?null:local.find(group=>group.id===groupId);
 if(groupId!==undefined&&!existing)D.fail('NOT_FOUND','分组不存在或已移除。');
 if(existing)service.assertVersion(existing.version,expectedGroupVersion);
 assertTitle(title,local,groupId);
 if(!Array.isArray(chapterIds)||new Set(chapterIds).size!==chapterIds.length)D.fail('VALIDATION','所选章节无效。');
 const selected=new Set(chapterIds);
 const chapters=material.chapters.filter(chapter=>selected.has(chapter.id)).map(({id,title})=>({id,title:title.slice(0,320)}));
 if(chapters.length!==chapterIds.length)D.fail('CONFLICT','章节目录已更新，请重新选择。');
 for(const group of local){
  if(group.id!==groupId&&currentChapterIds(group,material).some(id=>selected.has(id)))D.fail('CONFLICT','所选章节已在其他分组中，请先调整该分组。');
 }
 const group={id:existing?.id||D.id('chapter-group'),materialId,title:title.trim(),materialVersion:material.version,
  sourceHash:material.hash,version:(existing?.version||0)+1,chapters};
 const groups=getGroups(state);
 if(existing&&existing.title!==group.title)stabilizeRenamedGroupLinks(state,{...existing,topic:material.topic});
 state.system.chapterGroups=existing?groups.map(item=>item.id===existing.id?group:item):[...groups,group];
 return group;
}

function requireGroup(service,state,input){
 const group=getGroups(state,input.materialId).find(group=>group.id===input.groupId);
 if(!group)D.fail('NOT_FOUND','分组不存在或已移除。');
 service.assertVersion(group.version,input.expectedGroupVersion);
 return group;
}

function renameGroup(service,state,input){
 const group=requireGroup(service,state,input),material=service.find(state,'materials',input.materialId,'资料');
 assertTitle(input.title,getGroups(state,input.materialId),group.id);
 const title=input.title.trim();
 if(title===group.title)return group;
 stabilizeRenamedGroupLinks(state,{...group,topic:material.topic});
 group.title=title;
 group.version++;
 return group;
}

function moveGroup(service,state,input){
 const group=requireGroup(service,state,input);
 if(input.direction!==-1&&input.direction!==1)D.fail('VALIDATION','分组移动方向无效。');
 const groups=getGroups(state);
 const local=getGroups(state,input.materialId);
 const neighbor=local[local.indexOf(group)+input.direction];
 if(!neighbor)return {id:group.id,version:group.version};
 state.system.chapterGroups=groups.map(item=>{
  if(item.id===group.id)return {...neighbor,version:neighbor.version+1};
  if(item.id===neighbor.id)return {...group,version:group.version+1};
  return item;
 });
 return {id:group.id,version:group.version+1};
}

function removeGroup(service,state,input){
 const group=requireGroup(service,state,input);
 const topic=state.materials.find(material=>material.id===group.materialId)?.topic;
 const counts=detachDirectoryGroup(state,{...group,topic});
 state.system.chapterGroups=getGroups(state).filter(item=>item.id!==group.id);
 return {id:group.id,topic,removed:true,...counts};
}

function commands(service){
 return Object.fromEntries(Object.entries({save:saveGroup,rename:renameGroup,move:moveGroup,remove:removeGroup}).map(([verb,mutate])=>{
  const action='chapter.groups.'+verb;
  return [action,input=>service.tx(action,state=>mutate(service,state,input),input)];
 }));
}

function validateStored(state){
 const raw=state.system?.chapterGroups;
 if(raw===undefined)return;
 const invalid=()=>D.fail('INTEGRITY','备份中的知识分组无效。');
 if(!Array.isArray(raw)||!Array.isArray(state.materials))invalid();
 const materials=new Map(state.materials.map(material=>[material.id,material]));
 const ids=new Set(),titles=new Set(),assigned=new Set();
 for(const group of raw){
  if(!group||typeof group.id!=='string'||!/^chapter-group-[a-f0-9-]{36}$/i.test(group.id)||ids.has(group.id)||
   typeof group.title!=='string'||!group.title.trim()||group.title.length>80||
   !Number.isSafeInteger(group.version)||group.version<1||!Number.isSafeInteger(group.materialVersion)||group.materialVersion<1||
   typeof group.sourceHash!=='string'||!sourceHash.test(group.sourceHash)||!Array.isArray(group.chapters))invalid();
  const material=materials.get(group.materialId);
  const name=JSON.stringify([group.materialId,titleKey(group.title)]);
  if(!material||titles.has(name))invalid();
  ids.add(group.id);titles.add(name);
  const chapterIds=new Set();
  for(const chapter of group.chapters){
   if(!chapter||typeof chapter.id!=='string'||!chapter.id||chapter.id.length>120||chapterIds.has(chapter.id)||
    typeof chapter.title!=='string'||chapter.title.length>320)invalid();
   chapterIds.add(chapter.id);
  }
  if(group.materialVersion===material.version&&group.sourceHash===material.hash){
   if(!Array.isArray(material.chapters)||currentChapterIds(group,material).length!==chapterIds.size)invalid();
   for(const id of chapterIds){
    const key=JSON.stringify([group.materialId,id]);
    if(assigned.has(key))invalid();
    assigned.add(key);
   }
  }
 }
}

module.exports={commands,saveGroup,getGroups,currentChapterIds,titleKey,validateStored};
