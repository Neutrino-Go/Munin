'use strict';
const D=require('./domain.cjs');
const Subjects=require('./subjects.cjs');
const {fail,now}=D;
const COLLECTIONS=['materials','questions','questionVersions','sessions','attempts','jobs','proposals','roots','marks','covers','iconAnalyses','conversations'];
// Request text, imported packages and source bindings are immutable evidence.
const EVIDENCE=new Set(['request','payload','binding']);
const manualRecords=state=>[...(state.system?.manualKnowledge?.points||[]),...(state.system?.manualKnowledge?.groups||[]),...(state.system?.manualGlossary||[])];
function visit(value,source,target){
 if(!value||typeof value!=='object')return false;
 let found=false;
 for(const [key,child] of Object.entries(value)){
  if(EVIDENCE.has(key))continue;
  if(key==='topic'&&child===source){found=true;if(target)value[key]=target;}
  else if(child&&typeof child==='object')found=visit(child,source,target)||found;
 }
 return found;
}
function nameFor(state,value,except){
 if(typeof value!=='string')fail('VALIDATION','请填写主题名称');
 const name=value.normalize('NFKC').trim().replace(/\s+/gu,' ');
 if(!name||name.length>60||/[\u0000-\u001f\u007f]/.test(value))fail('VALIDATION','主题名称需为1–60字且不含控制字符');
 const duplicate=Object.entries(state.knowledge).find(([id,label])=>id!==except&&D.topicNameKey(label)===D.topicNameKey(name));
 if(duplicate)fail('TOPIC_DUPLICATE','已存在同名主题“'+duplicate[1]+'”。',{id:duplicate[0]});
 return name;
}
function assignmentDetails(record){
 return {fieldId:record.fieldId,domain:record.domain,status:record.status,source:record.source||'',
  ...(record.subjectId&&{subjectId:record.subjectId})};
}
function assignmentFor(state,topic){
 const stored=state.galaxy?.assignments?.[topic];
 if(!stored)return null;
 return assignmentDetails(stored.status==='adopted'&&!stored.subjectId?Subjects.project(state).assignments[topic]:stored);
}
function setAssignment(state,topic,input){
 if(!D.hasTopic(state.knowledge,topic))fail('NOT_FOUND','知识主题不存在或已删除');
 if(!input||typeof input.fieldId!=='string'||input.domain!==undefined&&typeof input.domain!=='string'||
    input.subjectId!==undefined&&typeof input.subjectId!=='string')fail('VALIDATION','请选择有效的领域和学科');
 const taxonomy=require('./galaxy.cjs'),current=assignmentFor(state,topic);
 const cleared=input.fieldId==='';
 if(cleared&&(input.domain||input.subjectId))fail('VALIDATION','请为学科选择所属领域');
 if(!cleared&&!taxonomy.FIELDS.some(field=>field.id===input.fieldId))fail('VALIDATION','请选择有效的领域');
 if(cleared&&!current)return null;
 const nextRecord=cleared||(!input.domain&&!input.subjectId)
  ? Subjects.pending(cleared?'unclassified':input.fieldId)
  : Subjects.assigned(Subjects.resolve(state,input));
 const next=assignmentDetails(nextRecord);
 const g=taxonomy.ensure(state);
 g.assignments??={};
 if(!D.equal(current,next))g.assignments[topic]=nextRecord;
 return next;
}
function updateAssignment(state,topic,assignment,expected){
 const current=assignmentFor(state,topic),compatible=expected&&assignmentDetails({...expected,
  subjectId:expected.subjectId===undefined?current?.subjectId:expected.subjectId});
 if(!D.equal(current,compatible))fail('CONFLICT','主题归属已变化，请重新打开。');
 return setAssignment(state,topic,assignment);
}
function inspect(state,topic){
 if(!D.hasTopic(state.knowledge,topic))fail('NOT_FOUND','知识主题不存在或已删除');
 const counts={materials:state.materials.filter(x=>x.topic===topic).length,questions:state.questions.filter(x=>x.topic===topic).length,
  records:COLLECTIONS.filter(k=>!['materials','questions'].includes(k)).reduce((n,k)=>n+(state[k]||[]).filter(x=>visit(x,topic)).length,0)+manualRecords(state).filter(x=>visit(x,topic)).length,
  imports:state.batches.reduce((n,b)=>n+(b.items||[]).filter(x=>visit(x,topic)).length,0)};
 return {id:topic,name:state.knowledge[topic],questionPrefix:state.questionNumbering?.topics[topic]?.prefix||require('./question-numbering.cjs').automatic(state.knowledge[topic]),revision:state.revision,counts,assignment:assignmentFor(state,topic),
  requiresTarget:Object.values(counts).some(Boolean),busy:state.jobs.some(j=>['queued','running','paused'].includes(j.status))};
}
function rename(s,input){
  const info=inspect(s,input.id);if(info.name!==input.expectedName)fail('CONFLICT','主题名称已变化，请重新打开管理主题');
  const name=nameFor(s,input.name,input.id);
  if(name!==info.name){const defaults=require('./topic-icon-defaults.cjs'),asset=defaults.resolve(s,input.id,info.name);if(asset)s.system.processTopicIcons={...defaults.stored(s),[input.id]:asset};}
  s.knowledge[input.id]=name;s.system.mapTopicIds=[...new Set([...(s.system.mapTopicIds||[]),input.id])];
  if(input.questionPrefix!==undefined)require('./question-numbering.cjs').rename(s,input.id,input.questionPrefix,input.expectedQuestionPrefix);
  if(input.icon!==undefined)require('./assistant.cjs').setAsset(s,input.id,input.icon,input.expectedIconVersion);
  const assignment=input.assignment!==undefined?updateAssignment(s,input.id,input.assignment,input.expectedAssignment):undefined;
  return {id:input.id,name,...(assignment!==undefined&&{assignment})};
}
function commands(){return {
 'topic.inspect':input=>inspect(this.read(),input.id),
 'topic.rename':input=>this.tx('topic.rename',s=>rename(s,input),input),
 'topic.assign':input=>this.tx('topic.assign',s=>({id:input.id,assignment:updateAssignment(s,input.id,input.assignment,input.expectedAssignment)}),input),
 'topic.delete':input=>this.tx('topic.delete',s=>{
  const info=inspect(s,input.id);
  if(input.confirm!==true||!Number.isSafeInteger(input.expectedRevision))fail('CONFIRM','请先核对迁移范围并确认删除');
  if(info.name!==input.expectedName)fail('CONFLICT','主题名称已变化，请重新打开管理主题');
  if(info.busy||this.activeWrites)fail('BUSY','仍有任务或文件操作正在进行，请完成或停止后再管理主题');
  const target=input.targetId||'';
  if(target&&(target===input.id||!D.hasTopic(s.knowledge,target)))fail('VALIDATION','请选择另一个有效主题接收内容');
  if(info.requiresTarget&&!target)fail('TARGET_REQUIRED','该主题仍有关联内容，请先选择接收主题');
  if(target){
   for(const key of COLLECTIONS)for(const record of s[key]||[])visit(record,input.id,target);
   visit(s.assistantDraft,input.id,target);
   for(const record of manualRecords(s))visit(record,input.id,target);
   for(const batch of s.batches)for(const item of batch.items||[])visit(item,input.id,target);
  }
  // An old package preview would restore the removed catalog. Require a new preview.
  let invalidatedPreviews=0;
  for(const batch of s.batches)if(batch.kind==='package'&&batch.status==='preview'&&D.hasTopic(batch.payload?.knowledge,input.id)){
   batch.status='invalidated';batch.invalidatedReason='知识主题已删除，请重新导入并核对学习包';invalidatedPreviews++;
  }
  if(s.iconScenes)delete s.iconScenes[input.id];if(s.iconDrafts)delete s.iconDrafts[input.id];delete s.topicIcons[input.id];delete s.topicCovers[input.id];delete s.knowledge[input.id];if(s.galaxy?.assignments)delete s.galaxy.assignments[input.id];if(s.system.mapTopicIds)s.system.mapTopicIds=s.system.mapTopicIds.filter(id=>id!==input.id);if(s.system.processTopicIcons&&typeof s.system.processTopicIcons==='object'&&!Array.isArray(s.system.processTopicIcons))delete s.system.processTopicIcons[input.id];
  Object.assign(s,require('./icon-images.cjs').storedImages(s));
  return {id:input.id,name:info.name,targetId:target||null,targetName:target?s.knowledge[target]:null,counts:info.counts,invalidatedPreviews,deletedAt:now()};
 },input)
};}
module.exports={commands,inspect,nameFor,rename,assignmentFor,setAssignment};
