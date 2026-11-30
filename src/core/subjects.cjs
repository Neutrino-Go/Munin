'use strict';
const D=require('./domain.cjs');
const MAX_SUBJECTS=1000;
const idPattern=/^subject:[a-f0-9]{64}$/;
const keyFor=(fieldId,name)=>'subject:'+D.hash([fieldId,name]);
const fieldFor=id=>require('./galaxy.cjs').FIELDS.find(field=>field.id===id);
const assetFor=name=>/半导体/.test(name)?'Cpu':/人工智能/.test(name)?'BrainCircuit':/机器人/.test(name)?'Bot':'Network';
const validName=value=>typeof value==='string'&&value.trim()&&value.length<=60&&!/[\u0000-\u001f\u007f]/.test(value);
const identity=(fieldId,name)=>JSON.stringify([fieldId,D.topicNameKey(name)]);

function nameFor(value){
 if(typeof value!=='string'||/[\u0000-\u001f\u007f]/.test(value))D.fail('VALIDATION','学科名称需为 1–60 字且不含控制字符');
 const name=value.normalize('NFKC').trim().replace(/\s+/gu,' ');
 if(!validName(name))D.fail('VALIDATION','学科名称需为 1–60 字且不含控制字符');
 return name;
}

// Older libraries derived subjects from adopted topic assignments. Keep their
// original appearance keys, including keys used by previously generated icons.
function project(state){
 const g=state.galaxy||{};
 const records=[...(g.subjectCatalog||[])],assignments={...(g.assignments||{})};
 const byId=new Map(records.map(item=>[item.id,item]));
 const byName=new Map(records.map(item=>[identity(item.fieldId,item.name),item]));
 for(const [topic,a] of Object.entries(assignments)){
  if(!D.hasTopic(state.knowledge,topic)||a?.status!=='adopted'||!fieldFor(a.fieldId)||!validName(a.domain))continue;
  const key=identity(a.fieldId,a.domain);
  let record=byId.get(a.subjectId)||byName.get(key);
  if(!record){
   record={id:keyFor(a.fieldId,a.domain),fieldId:a.fieldId,name:a.domain,legacyName:a.domain,version:1,asset:assetFor(a.domain)};
   records.push(record);byId.set(record.id,record);byName.set(key,record);
  }
  if(a.subjectId!==record.id||a.domain!==record.name)assignments[topic]={...a,subjectId:record.id,domain:record.name};
 }
 return {records,assignments};
}

function needsSync(state){
 const {records,assignments}=project(state),g=state.galaxy||{};
 return records.length!==(g.subjectCatalog?.length||0)||Object.entries(assignments).some(([topic,a])=>a!==g.assignments[topic]);
}

function synchronize(state){
 const {records,assignments}=project(state),g=require('./galaxy.cjs').ensure(state);
 g.subjectCatalog=records;
 g.assignments=assignments;
 return records;
}

function resolve(state,{fieldId,subjectId,domain}){
 if(!fieldFor(fieldId))D.fail('VALIDATION','请选择有效的领域');
 const records=synchronize(state);
 if(subjectId!==undefined&&subjectId!==''){
  const existing=records.find(item=>item.id===subjectId&&item.fieldId===fieldId);
  if(!existing)D.fail('NOT_FOUND','该学科已变化，请重新选择');
  return existing;
 }
 const name=nameFor(domain);
 const existing=records.find(item=>identity(item.fieldId,item.name)===identity(fieldId,name));
 if(existing)return existing;
 return create(state,fieldId,name,records);
}

function create(state,fieldId,value,records=synchronize(state)){
 if(!fieldFor(fieldId))D.fail('VALIDATION','请选择有效的领域');
 const name=nameFor(value);
 if(records.some(item=>identity(item.fieldId,item.name)===identity(fieldId,name)))D.fail('SUBJECT_DUPLICATE','当前领域已有同名学科');
 if(records.length>=MAX_SUBJECTS)D.fail('LIMIT','学科数量已达上限');
 const record={id:'subject:'+D.hash(D.id('subject')),fieldId,name,version:1,asset:assetFor(name)};
 records.push(record);
 return record;
}

function assigned(record,prior={},source='manual'){
 return {...prior,fieldId:record.fieldId,domain:record.name,subjectId:record.id,status:'adopted',source,reviewedAt:D.now()};
}

function pending(fieldId){
 return {fieldId,domain:'',status:'pending',source:'manual',reviewedAt:D.now()};
}

function requireRecord(records,id){
 const record=records.find(item=>item.id===id);
 if(!record)D.fail('NOT_FOUND','该学科已变化，请重新打开');
 return record;
}

function summary(state,id){
 const {records,assignments}=project(state),record=requireRecord(records,id);
 const topicIds=Object.keys(state.knowledge).filter(topic=>assignments[topic]?.subjectId===id),topics=new Set(topicIds);
 const count=items=>items.filter(item=>topics.has(item.topic)).length;
 return {id,fieldId:record.fieldId,name:record.name,subjectVersion:record.version,revision:state.revision,topicIds,
  counts:{topics:topicIds.length,points:count(require('./galaxy.cjs').mapNodes(state)),materials:count(state.materials),questions:count(state.questions)}};
}

function rename(service,state,input){
 const records=synchronize(state),record=requireRecord(records,input.id),name=nameFor(input.name);
 service.assertVersion(record.version,input.expectedVersion);
 if(records.some(item=>item!==record&&identity(item.fieldId,item.name)===identity(record.fieldId,name)))D.fail('SUBJECT_DUPLICATE','当前领域已有同名学科');
 if(record.name===name)return record;
 const g=state.galaxy,oldRegion='field:'+record.fieldId+':'+record.name,newRegion='field:'+record.fieldId+':'+name;
 if(g.regions?.[oldRegion]&&!g.regions[newRegion])g.regions[newRegion]=g.regions[oldRegion];
 record.name=name;
 record.version++;
 for(const [topic,a] of Object.entries(g.assignments))if(a.subjectId===record.id)g.assignments[topic]=assigned(record,a);
 return record;
}

function reorder(state,{fieldId,subjectIds}){
 const records=synchronize(state),current=records.filter(record=>record.fieldId===fieldId);
 const index=new Map(current.map(record=>[record.id,record]));
 if(!fieldFor(fieldId)||!Array.isArray(subjectIds)||subjectIds.length!==current.length||
    new Set(subjectIds).size!==current.length||subjectIds.some(id=>!index.has(id))){
  D.fail('CONFLICT','学科列表已变化，请在同一领域内重新拖动');
 }
 let next=0;
 state.galaxy.subjectCatalog=records.map(record=>record.fieldId===fieldId?index.get(subjectIds[next++]):record);
 return {fieldId,subjectIds};
}

function remove(service,state,input){
 if(input.confirmed!==true||!Number.isSafeInteger(input.expectedRevision))D.fail('CONFIRM','请核对学科内容并确认删除');
 const records=synchronize(state),record=requireRecord(records,input.id),g=state.galaxy;
 service.assertVersion(record.version,input.expectedVersion);
 const topicIds=Object.keys(state.knowledge).filter(topic=>g.assignments[topic]?.subjectId===record.id);
 if(topicIds.length&&typeof input.destinationSubjectId!=='string')D.fail('TARGET_REQUIRED','请选择接收学科或归属待确认');
 const destination=input.destinationSubjectId?requireRecord(records,input.destinationSubjectId):null;
 if(destination&&(destination.fieldId!==record.fieldId||destination===record))D.fail('VALIDATION','请选择同一领域下的其他学科');
 for(const topic of topicIds)g.assignments[topic]=destination?assigned(destination,g.assignments[topic]):pending(record.fieldId);
 g.subjectCatalog=records.filter(item=>item!==record);
 if(g.appearances)delete g.appearances[record.id];
 Object.assign(state,require('./icon-images.cjs').storedImages(state));
 return {id:record.id,fieldId:record.fieldId,topicIds,destinationSubjectId:destination?.id||''};
}

function assignPending(state,{fieldId,subjectId,topicIds,expectedRevision}){
 if(!Number.isSafeInteger(expectedRevision))D.fail('CONFLICT','请重新核对待确认主题');
 const record=requireRecord(synchronize(state),subjectId),g=state.galaxy;
 if(record.fieldId!==fieldId||!Array.isArray(topicIds)||!topicIds.length||
    new Set(topicIds).size!==topicIds.length||topicIds.some(topic=>!D.hasTopic(state.knowledge,topic)||
      g.assignments[topic]?.fieldId!==fieldId||g.assignments[topic]?.status!=='pending')){
  D.fail('CONFLICT','有主题归属已变化，请重新选择');
 }
 for(const topic of topicIds)g.assignments[topic]=assigned(record);
 return {fieldId,subjectId,topicIds};
}

function validateStored(state){
 const g=state.galaxy,records=g?.subjectCatalog;
 if(records===undefined)return;
 const invalid=()=>D.fail('INTEGRITY','备份中的学科目录或主题归属无效');
 if(!Array.isArray(records)||records.length>MAX_SUBJECTS)return invalid();
 const ids=new Map(),names=new Set();
 for(const record of records){
  if(!record||!idPattern.test(record.id)||!fieldFor(record.fieldId)||!validName(record.name)||
     record.legacyName!==undefined&&!validName(record.legacyName)||
     !Number.isSafeInteger(record.version)||record.version<1||!['Cpu','BrainCircuit','Bot','Network'].includes(record.asset))return invalid();
  const key=identity(record.fieldId,record.name);
  if(ids.has(record.id)||names.has(key))return invalid();
  ids.set(record.id,record);names.add(key);
 }
 for(const [topic,a] of Object.entries(g.assignments||{})){
  if(a?.subjectId===undefined)continue; // Legacy assignments can coexist until their next save.
  const record=ids.get(a.subjectId);
  if(!record||!D.hasTopic(state.knowledge,topic)||a.fieldId!==record.fieldId||a.domain!==record.name||a.status!=='adopted')return invalid();
 }
}

function commands(service){
 const prefix='galaxy.subject.';
 const mutations={create:(state,input)=>create(state,input.fieldId,input.name),rename:(state,input)=>rename(service,state,input),
  reorder,delete:(state,input)=>remove(service,state,input),assign:assignPending};
 return {[prefix+'inspect']:input=>summary(service.read(),input.id),
  ...Object.fromEntries(Object.entries(mutations).map(([name,edit])=>[prefix+name,input=>service.tx(prefix+name,state=>edit(state,input),input)]))};
}

module.exports={project,needsSync,synchronize,resolve,assigned,pending,commands,validateStored};
