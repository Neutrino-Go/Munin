'use strict';

const {fail,hasTopic,id,now}=require('./domain.cjs');

const maxEntries=5000;
const glossaryId=/^manual-term-[a-f0-9-]{36}$/u;
const sourceHash=/^[a-f0-9]{64}$/u;
const normalize=value=>String(value??'').normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const clean=(value,limit)=>typeof value==='string'&&value.trim().length<=limit?value.trim():null;
const keyFor=entry=>JSON.stringify([normalize(entry.term),normalize(entry.meaning)]);

function sourceShape(source, {saved=false}={}){
 return plain(source)&&!!clean(source.materialId,200)&&!!clean(source.chapterId,200)&&
  Number.isSafeInteger(source.version)&&source.version>0&&Number.isSafeInteger(source.paragraphIndex)&&source.paragraphIndex>=0&&
  (saved||Object.hasOwn(source,'hash')?typeof source.hash==='string'&&sourceHash.test(source.hash):true);
}

function bindSource(service,state,source){
 if(!sourceShape(source))fail('VALIDATION','词条的原文定位无效');
 const material=state.materials.find(item=>item.id===source.materialId);
 if(!material||material.status!=='indexed'||material.version!==source.version||!sourceHash.test(material.hash??'')||
   (source.hash&&material.hash!==source.hash)){
  fail('CONFLICT','原文已变化，请重新定位段落后再保存');
 }
 const chapter=service.store.getSection(material.id,material.version,source.chapterId);
 if(!chapter?.paragraphs?.some(paragraph=>paragraph.index===source.paragraphIndex))fail('CONFLICT','原文段落已变化，请重新定位后再保存');
 return {materialId:material.id,version:material.version,hash:material.hash,chapterId:source.chapterId,paragraphIndex:source.paragraphIndex};
}

function readStored(store){
 const value=store.db?.prepare("SELECT json_extract(json,'$.system.manualGlossary') AS glossary FROM state_meta WHERE id=1").get()?.glossary;
 return value?JSON.parse(value):[];
}

function validateStored(value){
 if(value===undefined)return;
 if(!Array.isArray(value)||value.length>maxEntries)fail('INTEGRITY','手动词条目录无效');
 const ids=new Set(),keys=new Set();
 for(const entry of value){
  if(!plain(entry)||typeof entry.id!=='string'||!glossaryId.test(entry.id)||ids.has(entry.id)||
   !Number.isSafeInteger(entry.version)||entry.version<1||!clean(entry.term,100)||!clean(entry.meaning,5000)||
   clean(entry.fullName,200)===null||(entry.zhFullName!==undefined&&clean(entry.zhFullName,200)===null)||
   clean(entry.topic,200)===null||typeof entry.review!=='boolean'||
   (entry.source!==null&&!sourceShape(entry.source,{saved:true})))fail('INTEGRITY','手动词条内容或原文关联无效');
  const key=keyFor(entry);
  if(keys.has(key))fail('INTEGRITY','手动词条目录含有重复释义');
  ids.add(entry.id);keys.add(key);
 }
}

function saveInState(service,state,input){
 const {expectedVersion}=input;
 const entries=state.system.manualGlossary||[];
 const previous=input.id?entries.find(entry=>entry.id===input.id):null;
 if(input.id&&!previous)fail('NOT_FOUND','找不到要编辑的手动词条');
 if(previous&&previous.version!==expectedVersion)fail('CONFLICT','词条已变化，请重新打开编辑');
 if(!previous&&entries.length>=maxEntries)fail('VALIDATION','手动词条已达本地目录上限');

 const term=clean(input.term,100),meaning=clean(input.meaning,5000);
 const fullName=clean(input.fullName??previous?.fullName??'',200);
 const zhFullName=clean(input.zhFullName??previous?.zhFullName??'',200);
 if(!term||!meaning||fullName===null||zhFullName===null)fail('VALIDATION','请填写词条名称和释义，并核对全称长度');
 if(input.review!==undefined&&typeof input.review!=='boolean')fail('VALIDATION','词卡复习设置无效');
 const source=Object.hasOwn(input,'source')?(input.source===null?null:bindSource(service,state,input.source)):previous?.source??null;
 const topic=clean(input.topic??previous?.topic??state.materials.find(item=>item.id===source?.materialId)?.topic??'',200);
 if(topic===null||topic&&!hasTopic(state.knowledge,topic))fail('VALIDATION','请选择现有主题');
 const value={id:previous?.id||id('manual-term'),version:(previous?.version||0)+1,term,fullName,zhFullName,meaning,topic,
  review:input.review??previous?.review??false,source,updatedAt:now()};
 if(entries.some(entry=>entry.id!==value.id&&keyFor(entry)===keyFor(value)))fail('DUPLICATE','已有同名、同义的手动词条');
 state.system.manualGlossary=previous?entries.map(entry=>entry===previous?value:entry):[...entries,value];
 return {id:value.id,version:value.version};
}

function cards(service,records,materials,topicNames){
 const sources=new Map(materials.map(material=>[material.id,material]));
 const chapters=new Map();
 return records.map(record=>{
  const ref=record.source,material=ref?sources.get(ref.materialId):null;
  const chapterKey=material&&material.version===ref.version&&material.hash===ref.hash?
   JSON.stringify([ref.materialId,ref.version,ref.chapterId]):null;
  if(chapterKey&&!chapters.has(chapterKey))chapters.set(chapterKey,service.store.getSection(material.id,ref.version,ref.chapterId));
  const chapter=chapters.get(chapterKey);
  const validAnchor=chapter?.paragraphs?.some(paragraph=>paragraph.index===ref.paragraphIndex);
  const source=validAnchor?{...ref,label:`${material.name} · ${chapter.title}`}:null;
  return {id:record.id,term:record.term,meaning:record.meaning,fullName:record.fullName,zhFullName:record.zhFullName??'',version:record.version,
   topic:record.topic,studyTopic:record.topic,studyTopicName:topicNames[record.topic],studyContext:'手动词条',
   manual:true,reviewEnabled:record.review,hasQuestion:false,manualSource:ref,source,sourceStale:!!ref&&!source,
   studySourceLabel:source?.label,documentTitle:source?material.name:undefined};
 });
}

module.exports={readStored,validateStored,saveInState,cards};
