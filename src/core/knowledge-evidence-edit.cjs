'use strict';
// Evidence amendments are explicit human reviews. They never rewrite source
// paragraphs, model receipts, or the history of previously adopted cards.
const D=require('./domain.cjs');
const MAX_REFERENCES=600,MAX_EDITS=500,MAX_AUDIT_BYTES=10*1024*1024;
const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const validText=(value,max)=>typeof value==='string'&&!!value.trim()&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
function normalized(input){
 const fields=['jobId','cardId','expectedHash','title','displayTitle','conclusion','details','caution','references','reviewed','referenceReason','operationKey','expectedRevision','entityId'];
 if(!object(input)||Object.keys(input).some(key=>!fields.includes(key))||input.reviewed!==true||!validText(input.referenceReason,1000)||!Array.isArray(input.references)||!input.references.length||input.references.length>MAX_REFERENCES)D.fail('VALIDATION','原文依据修正须明确审核、填写1–1000字理由，并提供1–600条精确段落。');
 const seen=new Set();return input.references.map(ref=>{
  if(!object(ref)||Object.keys(ref).length!==2||!Object.hasOwn(ref,'chapterId')||!Object.hasOwn(ref,'paragraphIndex')||!validText(ref.chapterId,240)||!Number.isSafeInteger(ref.paragraphIndex)||ref.paragraphIndex<0)D.fail('VALIDATION','原文依据只能使用真实chapterId与非负整数paragraphIndex。');
  const key=JSON.stringify([ref.chapterId,ref.paragraphIndex]);if(seen.has(key))D.fail('VALIDATION','原文依据不能重复。');seen.add(key);return {chapterId:ref.chapterId,paragraphIndex:ref.paragraphIndex};
 });
}
function check(service,state,input,references){
 const K=require('./knowledge.cjs'),G=require('./galaxy.cjs'),job=service.find(state,'jobs',input.jobId,'分析任务');
 if(job.kind!=='knowledge'||job.status!=='succeeded'||job.synthesisBatch)D.fail('STATUS','仅能修正当前完整知识词条的原文依据。');
 const material=K.fresh(service,state,job),parts=G.latestParts(state,material);
 if(material.status!=='indexed'||!parts.some(part=>part.id===job.id)||!require('./knowledge-display.cjs').complete(parts))D.fail('CONFLICT','这不是当前完整分析的知识词条，请重新打开当前版本。');
 if(state.jobs.some(other=>other.materialId===material.id&&other.materialVersion===material.version&&other.sourceHash===material.hash&&['knowledge','knowledgeQuestions','organization','galaxy'].includes(other.kind)&&['queued','running','paused','uncertain'].includes(other.status)))D.fail('BUSY','此资料仍有分析或出题任务在途，请核对完成后再修正原文依据。');
 const card=job.result?.cards?.find(card=>card.id===input.cardId);if(!card)D.fail('NOT_FOUND','知识词条不存在');if(D.hash(card)!==input.expectedHash)D.fail('CONFLICT','词条已变化，请重新打开');
 const sections=new Map();
 for(const ref of references){
  if(!material.chapters.some(chapter=>chapter.id===ref.chapterId))D.fail('CONTEXT','原文依据不属于当前资料的章节。');
  const sent=job.sourceParagraphs?.filter(p=>p.chapterId===ref.chapterId&&p.originalIndex===ref.paragraphIndex)||[];
  if(!sent.length||require('./knowledge-policy.cjs').sourceView(sent).length!==sent.length)D.fail('CONTEXT','原文依据不属于此任务实际发送的学习段落。');
  if(!sections.has(ref.chapterId))sections.set(ref.chapterId,service.store.getSection(material.id,material.version,ref.chapterId));
  const paragraph=sections.get(ref.chapterId)?.paragraphs.find(p=>p.index===ref.paragraphIndex);
  if(!paragraph||paragraph.role==='document-instruction'||require('../adapters/word-content.cjs').instruction(paragraph.text))D.fail('CONTEXT','原文依据必须是当前索引中的有效学习正文，不能使用文档操作说明。');
  const body=paragraph.displayText||paragraph.text||paragraph.figures?.map(f=>f.caption).join('；')||'',pieces=[];for(let start=0;start<body.length;start+=9000)pieces.push(body.slice(start,start+9000));
  const table=paragraph.table?{id:paragraph.table.table,row:paragraph.table.row,col:paragraph.table.col,header:paragraph.table.header}:null,figures=(paragraph.figures||[]).map(({assetId,caption})=>({assetId,caption}));
  if(sent.some(p=>!pieces.includes(p.text)||D.hash(p.table||null)!==D.hash(table)||D.hash(p.figures||[])!==D.hash(figures)))D.fail('FILE_CHANGED','本任务发送的文字、表格或图片与当前索引段落不一致，请重新核对来源。');
 }
 return {job,material,card};
}
async function edit(service,input,editCard){
 const references=normalized(input),action='knowledge.edit';require('./closed-round.cjs').enforce(service.read(),action,input);
 const requestHash=D.hash(Object.fromEntries(Object.entries(input).filter(([key])=>key!=='operationKey'))),replay=service.store.operation(input.operationKey,action);if(replay){const audit=service.read().jobs.find(job=>job.id===input.jobId)?.cardEdits?.find(record=>record.id===replay.auditId);if(!audit||audit.requestHash!==requestHash)D.fail('OPERATION','此操作键已用于另一份知识修正，请使用新的审核操作。');return replay;}
 const before=check(service,service.read(),input,references);await require('./assistant.cjs').verifyFile(service,{materialId:before.material.id,sourceHash:before.material.hash});
 return service.tx(action,state=>{
  require('./closed-round.cjs').enforce(state,action,input);const {job,material,card}=check(service,state,input,references),previous=D.clone(card),history=job.cardEdits||[];
  if(!Array.isArray(history)||history.length>=MAX_EDITS)D.fail('LIMIT','知识修正历史已达上限；保留原历史，本次未提交。');
  const result=editCard(service,state,input);card.references=D.clone(references);
  const record={id:D.id('knowledge-evidence-edit'),cardId:card.id,beforeCard:previous,beforeHash:D.hash(previous),afterHash:D.hash(card),requestHash,references:D.clone(references),materialId:material.id,materialVersion:material.version,sourceHash:material.hash,topic:material.topic,analysisKey:job.analysisKey,reason:input.referenceReason.trim(),reviewedAt:D.now()};record.auditHash=D.hash(record);
  const next=[...history,record];if(Buffer.byteLength(JSON.stringify(next))>MAX_AUDIT_BYTES)D.fail('LIMIT','知识修正历史超过10MiB；保留原历史，本次未提交。');job.cardEdits=next;
  return {...result,referencesSaved:true,cardHash:D.hash(card),auditId:record.id};
 },input);
}
module.exports={MAX_REFERENCES,normalized,check,edit};
