'use strict';
const D=require('./domain.cjs'),Labels=require('./knowledge-labels.cjs');
const VERSION='whole-document-module-batches-v1';
const capacity=tokens=>Math.max(1,Math.min(32,Math.floor(tokens/300)));
const inputStamp=cards=>D.hash(cards.map(card=>[card.id,D.hash(card)]));
const numericIndex=value=>typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value)?Number(value):value;

// Accept complete JSON objects from the beginning of a truncated cards array.
// Never infer the unfinished last object or any later fields.
function closedPrefix(raw){
 if(typeof raw!=='string'||raw.length>50000)return [];
 const header=/^\s*(?:```(?:json)?\s*)?\{\s*"summary"\s*:\s*"(?:\\.|[^"\\])*"\s*,\s*"cards"\s*:\s*\[/.exec(raw);
 if(!header)return [];
 const cards=[];let index=header[0].length;
 while(index<raw.length){
  while(/\s/.test(raw[index]||''))index++;
  if(raw[index]!=='{')break;
  let quoted=false,escaped=false,depth=0,closed=false;const start=index;
  for(;index<raw.length;index++){
   const char=raw[index];
   if(quoted){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==='"')quoted=false;continue;}
   if(char==='"')quoted=true;else if(char==='{')depth++;else if(char==='}'&&--depth===0){closed=true;break;}
  }
  if(!closed)break;
  try{cards.push(D.safeJSON(raw.slice(start,index+1)));}catch{return [];}
  index++;while(/\s/.test(raw[index]||''))index++;
  if(raw[index]!==',')break;index++;
 }
 return cards;
}

function partition(job,organization){
 const indices=new Map(job.cardInputs.map((card,i)=>[card.id,i])),used=new Set(),batches=[];
 function assign(id){const index=indices.get(id);if(index===undefined||used.has(index))D.fail('REVIEW','归并分批必须完整且唯一地覆盖原词条。');used.add(index);return index;}
 const limit=capacity(job.maxTokens);
 for(const module of organization.modules){
  const members=module.memberIds.map(assign);
  for(let offset=0;offset<members.length;offset+=limit)batches.push({module:job.modules.find(m=>m.key===module.key),members:members.slice(offset,offset+limit),offset});
 }
 const references=(organization.referenceIds||[]).map(assign);
 if(used.size!==job.cardInputs.length||batches.some(batch=>!batch.module))D.fail('REVIEW','归并分批缺少原词条或有效模块。');
 return {batches,references};
}

function mapCard(card,indexOf){
 return {moduleKey:card.moduleKey,title:card.title,...(card.displayTitle!==undefined?{displayTitle:card.displayTitle}:{}),conclusion:card.conclusion,members:card.members.map(value=>indexOf(numericIndex(value))),detailSelections:card.detailSelections?.map(selection=>({member:indexOf(selection.member),index:selection.index}))};
}
function sourceFor(cards,paragraphs){
 const refs=new Set(cards.flatMap(card=>card.references.map(ref=>ref.chapterId+':'+ref.paragraphIndex)));
 return paragraphs.filter(p=>refs.has(p.chapterId+':'+p.originalIndex));
}
function candidatePrefix(raw,scope){
 const locals=new Map(scope.members.map((index,local)=>[index,local])),cards=raw.filter(card=>card?.moduleKey===scope.module.key);
 if(!cards.length)return null;
 try{
  const mapped=cards.map(card=>mapCard(card,index=>{if(!locals.has(index))throw Error('other scope');return locals.get(index);}));
  const members=mapped.flatMap(card=>card.members);
  if(members.length!==scope.members.length||new Set(members).size!==scope.members.length)return null;
  return {summary:scope.module.summary,cards:mapped,referenceMembers:[],reviewNotes:[]};
 }catch{return null;}
}

function modelPlan(job,out){
 if(out.referenceMembers?.length||!Array.isArray(out.cards)||out.cards.some(card=>card?.moduleKey!==job.synthesisBatch.moduleKey))D.fail('MODEL_SCHEMA','分批归并只能处理当前模块的词条，不能移动至其他模块或查阅。');
 return {summary:out.summary,cards:out.cards.map(card=>mapCard(card,index=>index)),reviewNotes:out.reviewNotes||[]};
}

function rawPrefix(failed,job){
 if(failed?.status!=='needsReview'||failed.error?.code!=='OUTPUT_LIMIT'||!failed.runs?.some(run=>run.status==='succeeded')||!Array.isArray(failed.cardInputs)||inputStamp(failed.cardInputs)!==inputStamp(job.cardInputs)||D.hash(failed.sourceJobIds)!==D.hash(job.sourceJobIds))return [];
 return closedPrefix(failed.rawResult);
}

const active=new WeakMap();
function run(service,parameters){
 let runs=active.get(service);if(!runs){runs=new Map();active.set(service,runs);}
 const {job}=parameters,previous=runs.get(job.materialId);if(previous)return previous;
 const current=perform(service,parameters).finally(()=>{if(runs.get(job.materialId)===current)runs.delete(job.materialId);});runs.set(job.materialId,current);return current;
}

async function perform(service,{job,failed,organization,organizationJobId,document,acceptedConceptExamples,buildRequest,validate,prefixReuse}){
 const organizationHash=D.hash(organization),stamp=inputStamp(job.cardInputs),familyKey=D.hash({kind:VERSION,sourceJobIds:job.sourceJobIds,stamp,organizationHash,failedId:failed?.id||null}),planKey=D.hash({familyKey,analysisKey:job.analysisKey,maxTokens:job.maxTokens}),prepared=partition(job,organization),finished=[];
 if(service.read().jobs.some(prior=>prior.synthesisBatch?.familyKey===familyKey&&prior.synthesisBatch.planKey!==planKey))D.fail('REVIEW','已有同一来源的分批归并；模型连接或输出上限已变化，请先核对已有回执，不自动另建付费批次。');
 const G=require('./galaxy.cjs'),K=require('./knowledge.cjs'),Review=require('./organization-review.cjs');
 const reused=new Map();
 if(prefixReuse!==undefined){
  if(!prefixReuse||Object.keys(prefixReuse).some(key=>!['jobId','expectedRawHash','modules'].includes(key))||!failed||typeof failed.rawResult!=='string'||prefixReuse.jobId!==failed.id||prefixReuse.expectedRawHash!==D.hash(failed.rawResult)||!Array.isArray(prefixReuse.modules)||!prefixReuse.modules.length||new Set(prefixReuse.modules).size!==prefixReuse.modules.length)D.fail('CONFLICT','归并复用审核未精确匹配已保存的截断回执。');
  const prefix=rawPrefix(failed,job);
  for(const moduleKey of prefixReuse.modules){
   const scopes=prepared.batches.filter(scope=>scope.module.key===moduleKey);
   if(scopes.length!==1)D.fail('REVIEW','仅完整单批模块可复用已核对的截断回执。');
   const scope=scopes[0],output=candidatePrefix(prefix,scope),inputs=scope.members.map(index=>job.cardInputs[index]);
   if(!output)D.fail('REVIEW','指定复用模块缺少完整唯一的原词条覆盖。');
   const batch={...job,id:D.id('job'),cardInputs:inputs,sourceParagraphs:sourceFor(inputs,job.sourceParagraphs),modules:[scope.module],synthesisBatch:{planKey,moduleKey}};
   const result=validate(service,batch,output);delete result.questions;reused.set(moduleKey,{id:batch.id,result});
  }
 }
 function guard(state){
  if(service.closed)D.fail('CLOSED','应用已关闭，归并未继续。');
  require('./closed-round.cjs').enforce(state,'knowledge.synthesize',{});
  const material=K.fresh(service,state,job),sources=job.sourceJobIds.map(id=>state.jobs.find(j=>j.id===id));
  const org=state.jobs.find(j=>j.id===organizationJobId),latest=G.latestParts(state,material);
  if(sources.some(x=>!x||x.status!=='succeeded')||inputStamp(sources.flatMap(x=>x.result.cards))!==stamp||!org||org.status!=='succeeded'||D.hash(org.result)!==organizationHash||D.hash(latest.map(x=>x.id))!==D.hash(failed?[failed.id]:job.sourceJobIds))D.fail('CONFLICT','原词条或组织计划已变化，未继续分批归并。');
  Review.assertModelWriteAllowed(state,material,job);return material;
 }
 for(const scope of prepared.batches){
  const current=service.read();guard(current);
  const key=D.hash({planKey,module:scope.module.key,members:scope.members}),inputs=scope.members.map(index=>job.cardInputs[index]);
  let batch=current.jobs.find(j=>j.synthesisBatch&&j.key===key);
  if(!batch){
   const moduleOf=new Map(inputs.map(c=>[c.id,scope.module.key]));
   batch={...job,id:D.id('job'),key,analysisKey:key,cardInputs:inputs,sourceParagraphs:sourceFor(inputs,job.sourceParagraphs),modules:[scope.module],synthesisBatch:{familyKey,planKey,moduleKey:scope.module.key,offset:scope.offset,inputIds:inputs.map(c=>c.id)},request:buildRequest({document,cards:inputs,modules:[scope.module],moduleOf,acceptedConceptExamples})};
   batch.request.system+='\n本次只归并当前唯一给出的模块，保留所有本批输入；不得改模块或归查阅。标题及结论请简短，detailSelections不超过5项。';
   const local=reused.get(scope.module.key);
   if(local)batch={...batch,id:local.id,status:'succeeded',result:local.result,reusedReceipt:{jobId:failed.id,rawHash:D.hash(failed.rawResult)}};
   service.tx('knowledge.synthesis.batch.prepare',state=>{guard(state);state.jobs.push(batch);});
  }
  if(batch.status==='queued')await service.runJob(batch.id);
  const done=service.read().jobs.find(j=>j.id===batch.id);
  if(done?.status!=='succeeded'||!done.result?.synthesisBatchPlan)D.fail('REVIEW',done?.error?.message||'分批归并未完成；已发送结果和已成功批次保留，不自动重发。');
  finished.push({scope,job:done});
 }
 const output={summary:'已按全文学习模块分批归并并保留原文条件与证据。',cards:finished.flatMap(({scope,job})=>job.result.synthesisBatchPlan.cards.map(card=>mapCard(card,index=>scope.members[index]))),referenceMembers:prepared.references,reviewNotes:finished.flatMap(({job})=>job.result.synthesisBatchPlan.reviewNotes).slice(0,64)};
 const aggregate={...job,key:planKey,analysisKey:planKey,status:'succeeded',updatedAt:D.now(),synthesisBatchIds:finished.map(item=>item.job.id),...(failed?{previousJobId:failed.id}:{})};
 delete aggregate.request;
 await require('./assistant.cjs').verifyFile(service,{materialId:job.materialId,sourceHash:job.sourceHash});
 const result=validate(service,aggregate,output);delete result.questions;
 return service.tx('knowledge.synthesis.batch.finalize',state=>{
  guard(state);state.jobs.push({...aggregate,result});G.layout(state);
  return {analysisKey:aggregate.analysisKey,id:aggregate.id,cards:result.cards.length,batches:finished.length,reusedBatches:finished.filter(item=>item.job.reusedReceipt).length};
 });
}
function recoveryScope(job){
 if(job.synthesisBatch)return job.synthesisBatch;
 return {sourceJobIds:job.sourceJobIds,inputCards:job.cardInputs.map(card=>[card.id,D.hash(card)]),modules:job.modules};
}
async function recover(service,input){
 const action='knowledge.synthesis.recover',fields=['jobId','expectedRawHash','expectedScopeHash','materialVersion','sourceHash','reviewed','reason','output','operationKey'],hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
 if(!input||Object.keys(input).some(key=>!fields.includes(key))||input.reviewed!==true||!hash(input.expectedRawHash)||!hash(input.expectedScopeHash)||!hash(input.sourceHash)||!Number.isSafeInteger(input.materialVersion)||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>2000||!input.output||Object.keys(input.output).some(key=>!['summary','cards','referenceMembers','reviewNotes'].includes(key))||Buffer.byteLength(JSON.stringify(input.output))>512*1024)D.fail('VALIDATION','请明确审核完整归并输出、原回执、来源版本及分批范围。');
 const replay=service.store.operation(input.operationKey,action);if(replay)return replay;
 const K=require('./knowledge.cjs'),G=require('./galaxy.cjs');
 function check(state){
  const job=service.find(state,'jobs',input.jobId,'归并任务'),material=K.fresh(service,state,job);
  if(job.kind!=='knowledge'||!job.consolidation||job.status!=='needsReview'||job.error?.code!=='MODEL_SCHEMA'||typeof job.rawResult!=='string'||!job.usage||!job.runs?.some(run=>run.status==='succeeded')||service.controllers.has(job.id)||!Array.isArray(job.sourceJobIds)||!job.sourceJobIds.length||!Array.isArray(job.cardInputs)||!job.cardInputs.length)D.fail('REVIEW','仅可本地修复已返回且待审核的归并结构。');
  const latestIds=G.latestParts(state,material).map(part=>part.id),expectedLatest=job.synthesisBatch?job.sourceJobIds:[job.id];
  if(D.hash(job.rawResult)!==input.expectedRawHash||D.hash(recoveryScope(job))!==input.expectedScopeHash||job.materialVersion!==input.materialVersion||job.sourceHash!==input.sourceHash||D.hash(latestIds)!==D.hash(expectedLatest))D.fail('CONFLICT','原回执、来源或归并范围已变化。');
  const sources=job.sourceJobIds.map(id=>state.jobs.find(part=>part.id===id));
  if(sources.some(part=>!part||part.status!=='succeeded'||part.materialId!==job.materialId||part.materialVersion!==job.materialVersion||part.sourceHash!==job.sourceHash)||job.cardInputs.some(card=>!sources.some(part=>part.result.cards.some(current=>current.id===card.id&&D.hash(current)===D.hash(card)))))D.fail('CONFLICT','归并所依据的原词条已变化。');
  const inputIds=job.synthesisBatch?job.synthesisBatch.inputIds:sources.flatMap(part=>part.result.cards.map(card=>card.id));
  if(D.hash(job.cardInputs.map(card=>card.id))!==D.hash(inputIds))D.fail('CONFLICT','归并输入未完整匹配原词条。');
  return {job,material};
 }
 const first=check(service.read()),S=require('./knowledge-synthesis.cjs');S.validate(service,first.job,input.output);
 await require('./assistant.cjs').verifyFile(service,{materialId:first.material.id,sourceHash:first.material.hash});
 return service.tx(action,state=>{
  require('./closed-round.cjs').enforce(state,action,input);
  const {job}=check(state),result=S.validate(service,job,input.output);delete result.questions;
  job.synthesisRecovery={rawHash:input.expectedRawHash,scopeHash:input.expectedScopeHash,sourceHash:input.sourceHash,materialVersion:input.materialVersion,outputHash:D.hash(input.output),originalError:job.error,reason:input.reason.trim(),reviewedAt:D.now()};
  job.result=result;job.status='succeeded';job.error=null;job.updatedAt=D.now();
  return {id:job.id,reused:true,recovered:true,cards:result.cards.length};
 },input);
}
module.exports={capacity,closedPrefix,partition,modelPlan,run,recover,recoveryScope};
