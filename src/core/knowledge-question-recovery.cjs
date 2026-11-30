'use strict';
const D=require('./domain.cjs');
const ACTION='knowledge.questions.recover',hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value),plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
// Bind the original paid request and its entire evidence/knowledge scope. A
// correction is an explicit local review, never a replacement model request.
function recoveryScope(job){return {jobId:job.id,key:job.key,analysisKey:job.analysisKey,materialId:job.materialId,materialVersion:job.materialVersion,sourceHash:job.sourceHash,topic:job.topic,part:job.part,parts:job.parts,questionModule:job.questionModule??null,materialOnly:!!job.materialOnly,materialPresentationPolicy:job.materialPresentationPolicy??null,requestHash:D.hash(job.request),sourceParagraphsHash:D.hash(job.sourceParagraphs),stimulusCatalogHash:D.hash(job.stimulusCatalog||[]),allowedKnowledgeIds:job.allowedKnowledgeIds,allowedKnowledgeCards:(job.allowedKnowledgeCards||[]).map(card=>[card.id,D.hash(card)])};}
function requestHash(input){return D.hash(Object.fromEntries(Object.entries(input).filter(([key])=>key!=='operationKey')));}
async function recover(service,input){
 const fields=['jobId','expectedRawHash','expectedScopeHash','sourceHash','materialVersion','reviewed','reason','output','operationKey'];
 if(!plain(input)||Object.keys(input).some(key=>!fields.includes(key))||typeof input.jobId!=='string'||!input.jobId||input.reviewed!==true||!hash(input.expectedRawHash)||!hash(input.expectedScopeHash)||!hash(input.sourceHash)||!hash(input.operationKey)||!Number.isSafeInteger(input.materialVersion)||input.materialVersion<1||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>2000||!plain(input.output)||Object.keys(input.output).some(key=>key!=='questions')||!Array.isArray(input.output.questions)||input.output.questions.length<1||input.output.questions.length>30||Buffer.byteLength(JSON.stringify(input.output))>512*1024)D.fail('VALIDATION','请明确审核完整题目修正、原回执、来源版本和出题范围。');
 const inputHash=requestHash(input);function replay(){const receipt=service.store.operation(input.operationKey,ACTION);if(receipt&&receipt.recoveryRequestHash!==inputHash)D.fail('OPERATION','同一恢复操作不能更换审核内容。');return receipt;}const prior=replay();if(prior)return prior;
 const K=require('./knowledge.cjs'),G=require('./galaxy.cjs'),H=require('./knowledge-question-history.cjs');
 function check(state){
  const job=service.find(state,'jobs',input.jobId,'出题任务'),material=K.fresh(service,state,job);
  if(material.status!=='indexed')D.fail('FILE_CHANGED','来源资料尚非当前可用索引，不能恢复出题。');
  if(job.kind!=='knowledgeQuestions'||job.generateQuestions!==true||job.status!=='needsReview'||!['MODEL_SCHEMA','OUTPUT_LIMIT'].includes(job.error?.code)||typeof job.rawResult!=='string'||!job.usage||!job.runs?.some(run=>run.status==='succeeded')||service.controllers.has(job.id)||!Array.isArray(job.allowedKnowledgeIds)||!job.allowedKnowledgeIds.length||!Array.isArray(job.allowedKnowledgeCards)||!job.allowedKnowledgeCards.length)D.fail('REVIEW','仅可本地修复已付费返回、尚未导入的已审核知识出题回执。');
  if(job.result?.autoImported||job.result?.batchId||job.result?.questionCount||state.batches.some(batch=>batch.jobId===job.id))D.fail('REVIEW','此出题回执已经导入，不能再次恢复或重复建题。');
  const index=state.jobs.findIndex(item=>item.id===job.id),sameScope=other=>H.sameScope(other,job,{analysisKey:job.analysisKey,materialOnly:!!job.materialOnly});
  if(state.jobs.some((other,i)=>other.id!==job.id&&(other.previousJobId===job.id||i>index&&sameScope(other))))D.fail('CONFLICT','此出题范围已有后继任务，保留原回执且不重复建题。');
  if(state.jobs.some(other=>other.kind==='knowledgeQuestions'&&other.materialId===job.materialId&&other.sourceHash===job.sourceHash&&other.materialVersion===job.materialVersion&&other.analysisKey===job.analysisKey&&(other.status==='running'||service.controllers.has(other.id))))D.fail('BUSY','当前出题范围还有正在运行的任务，请等待回执。');
  if(D.hash(job.rawResult)!==input.expectedRawHash||D.hash(recoveryScope(job))!==input.expectedScopeHash||job.materialVersion!==input.materialVersion||job.sourceHash!==input.sourceHash)D.fail('CONFLICT','原始回执、请求、来源或出题证据范围已变化。');
  const original=require('../adapters/models.cjs').parseModelJSON(job.rawResult);if(!Array.isArray(original.questions)||!original.questions.length||original.questions.length>30||input.output.questions.length>original.questions.length)D.fail('REVIEW','只接受完整原回执中的有界题目，不补造新的题目数量。');
  const parts=G.latestParts(state,material);if(!parts.length||parts.some(part=>part.status!=='succeeded'||part.analysisKey!==job.analysisKey)||parts.length!==parts[0].parts||!require('./organization.cjs').ready(state,material))D.fail('REVIEW','当前知识分析或归并已变化，请先核对完整知识。');
  const cards=new Map(parts.flatMap(part=>part.result?.cards||[]).map(card=>[card.id,card])),references=new Set(require('./organization.cjs').plan(state,material)?.referenceIds||[]);
  if(new Set(job.allowedKnowledgeIds).size!==job.allowedKnowledgeIds.length||D.hash(job.allowedKnowledgeIds)!==D.hash(job.allowedKnowledgeCards.map(card=>card.id))||job.allowedKnowledgeCards.some(card=>!cards.has(card.id)||D.hash(cards.get(card.id))!==D.hash(card)||references.has(card.id)||!G.adopted(state,cards.get(card.id),material)))D.fail('CONFLICT','本次出题依据的已采用主学习卡已修改或转为查阅资料。');
  return {job,material,originalCount:original.questions.length};
 }
 const first=check(service.read());K.validate(service,first.job,input.output);
 await require('./assistant.cjs').verifyFile(service,{materialId:first.material.id,sourceHash:first.material.hash});
 const completed=replay();if(completed)return completed;
 return service.tx(ACTION,state=>{
  require('./closed-round.cjs').enforce(state,ACTION,input);const {job,originalCount}=check(state),validated=K.validate(service,job,input.output),valid=validated.questions.length,rejected=validated.rejectedQuestions?.length||0;
  const record={kind:'reviewed-paid-question-recovery',rawHash:input.expectedRawHash,scopeHash:input.expectedScopeHash,sourceHash:input.sourceHash,materialVersion:input.materialVersion,outputHash:D.hash(input.output),originalError:D.clone(job.error),originalQuestionCount:originalCount,reviewedQuestionCount:input.output.questions.length,validQuestionCount:valid,rejectedQuestionCount:rejected,omittedOriginalCount:originalCount-input.output.questions.length,reason:input.reason.trim(),reviewedAt:D.now(),requestHash:inputHash};
  job.result=K.complete(service,state,job,validated);job.questionRecovery=record;job.status='succeeded';job.error=null;job.updatedAt=D.now();job.localRevalidatedAt=job.updatedAt;
  return {id:job.id,reused:true,recovered:true,questionCount:valid,rejectedQuestionCount:rejected,recoveryRequestHash:inputHash};
 },input);
}
module.exports={ACTION,recover,recoveryScope};
