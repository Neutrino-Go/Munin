'use strict';
// A human organization review is an overlay, never a rewrite of the model
// receipt, source evidence, knowledge cards, or historical questions.
const D=require('./domain.cjs'),Policy=require('./organization-policy.cjs');
const {fail,hash,clone,id,now}=D;
const MAX_RECORDS=20,MAX_CARDS=6000,MAX_MODULES=64,MAX_PLAN_BYTES=768*1024,MAX_HISTORY_BYTES=20*1024*1024;
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const text=(v,max)=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const unique=(values,max)=>Array.isArray(values)&&values.length<=max&&values.every(v=>text(v,240))&&new Set(values).size===values.length;
function keys(value,allowed,label='审核内容'){
 if(!object(value)||Object.keys(value).some(key=>!allowed.includes(key)))fail('VALIDATION',label+'包含不支持的字段');
}
function ledger(state,materialId){return state.galaxy?.organizationReviews?.[materialId]||null;}
function revisionForParts(parts){return hash(parts.map(j=>[j.id,j.result?.cards]));}
function binding(material,parts){return {materialId:material.id,materialVersion:material.version,sourceHash:material.hash,topic:material.topic,analysisKey:parts[0]?.analysisKey||'',knowledgeRevision:revisionForParts(parts)};}
function same(record,value){return ['materialId','materialVersion','sourceHash','topic','analysisKey','knowledgeRevision'].every(k=>record[k]===value[k]);}
function partsFor(state,material){return require('./galaxy.cjs').latestParts(state,material);}
function status(state,material){
 const history=ledger(state,material.id),record=history?.records?.at(-1)||null;
 if(!record)return {kind:'none',record:null};
 const parts=partsFor(state,material),current=binding(material,parts);
 const valid=material.status==='indexed'&&!material.needsRebind&&require('./knowledge-display.cjs').complete(parts)&&same(record,current);
 return {kind:valid?'active':'stale',record,...(!valid?{reason:'资料版本、来源、归属或知识词条已变化；原人工归组保留为历史，可自动生成新版草案并重新审核。'}:{})};
}
function historical(state,material,parts){
 if(!parts.length)return null;
 const first=parts[0],value={materialId:material.id,materialVersion:first.materialVersion,sourceHash:first.sourceHash,topic:first.topic,analysisKey:first.analysisKey,knowledgeRevision:revisionForParts(parts)};
 return ledger(state,material.id)?.records?.findLast(record=>same(record,value))||null;
}
function assertCurrent(state,material){const manual=status(state,material);if(manual.kind==='stale')fail('ORGANIZATION_REVIEW_STALE',manual.reason,{materialId:material.id,reviewId:manual.record.id});return manual.record;}
function assertModelWriteAllowed(state,material,job){
 const records=ledger(state,material.id)?.records||[];if(!records.length)return;
 // A changed source/content revision may produce a new AI draft. Only the
 // exact reviewed inputs are locked; a draft never overwrites this ledger.
 let requested=null;
 if(job?.kind==='organization')requested={materialId:job.materialId,materialVersion:job.materialVersion,sourceHash:job.sourceHash,topic:job.topic,analysisKey:job.analysisKey,knowledgeRevision:job.knowledgeRevision};
 else if(job?.consolidation&&job.sourceJobIds?.length){const inputs=job.sourceJobIds.map(id=>state.jobs.find(j=>j.id===id));if(inputs.every(Boolean))requested={materialId:job.materialId,materialVersion:job.materialVersion,sourceHash:job.sourceHash,topic:job.topic,analysisKey:inputs[0].analysisKey,knowledgeRevision:revisionForParts(inputs)};}
 if(status(state,material).kind==='active'||requested&&records.some(record=>same(record,requested)))fail('ORGANIZATION_REVIEW_LOCKED','API不能覆盖相同来源与知识revision的人工组织审核；新版内容可生成待审草案。',{materialId:material.id});
}
function editable(plan){return plan?{modules:plan.modules.map(m=>({key:m.key,title:m.title,summary:m.summary,...(m.displayTitle?{displayTitle:m.displayTitle}:{}),memberIds:clone(m.memberIds)})),referenceIds:clone(plan.referenceIds||[]),reviewNotes:clone(plan.reviewNotes||[])}:null;}
function normalizePlan(input,cards){
 keys(input,['modules','referenceIds','reviewNotes'],'人工组织方案');
 if(!Array.isArray(input.modules)||input.modules.length>MAX_MODULES||!Array.isArray(input.referenceIds)||!Array.isArray(input.reviewNotes||[])||(input.reviewNotes||[]).length>64||Buffer.byteLength(JSON.stringify(input))>MAX_PLAN_BYTES)fail('LIMIT','人工组织方案超过有界审核范围');
 for(const module of input.modules){keys(module,['key','title','displayTitle','summary','memberIds'],'模块');if(!text(module.key,80)||!text(module.title,80)||!text(module.summary,500)||['reference','__proto__','constructor','prototype'].includes(module.key))fail('VALIDATION','模块需使用有效的语义标识、标题和摘要，不能占用查阅保留标识');}
 try{const result={...Policy.validatePlan(input,cards),status:'reviewed',reviewSource:'human'};if(result.rejectedSuggestions?.length)fail('VALIDATION','人工组织方案含无效的可选文字，请修正后再审核。');if(Buffer.byteLength(JSON.stringify(result))>MAX_PLAN_BYTES)fail('LIMIT','人工组织方案超过容量边界');return result;}
 catch(error){if(error instanceof D.AppError)throw error;fail('VALIDATION','组织方案必须使用合法模块，并完整、唯一地覆盖当前全部知识卡：'+error.message);}
}
function busy(state,material){return state.jobs.some(j=>j.materialId===material.id&&j.materialVersion===material.version&&j.sourceHash===material.hash&&j.topic===material.topic&&((j.kind==='organization'||j.kind==='knowledge')&&['queued','running','paused','uncertain'].includes(j.status)||j.kind==='knowledgeQuestions'&&['queued','running','paused'].includes(j.status)));}
function currentContext(state,material){
 const parts=partsFor(state,material),manual=status(state,material),raw=require('./organization.cjs').latest(state,material),aiPlan=raw?.status==='succeeded'?(raw.consolidation?raw.result?.organization:raw.result):null;
 const cards=parts.flatMap(j=>j.status==='succeeded'?j.result?.cards||[]:[]);
 const sourceRole=require('./source-role.cjs').forMaterial(state,material),localRolePlan=require('./source-role.cjs').localPlan(state,material,cards),effectivePlan=manual.kind==='active'?manual.record.plan:localRolePlan||aiPlan;
 return {...binding(material,parts),version:ledger(state,material.id)?.version||0,planHash:hash(effectivePlan),reviewStatus:manual.kind,reviewId:manual.record?.id||null,staleReason:manual.reason||null,complete:require('./knowledge-display.cjs').complete(parts),busy:busy(state,material),cards,parts,aiPlan,pendingAiPlan:manual.kind==='stale'?aiPlan:null,aiJobId:aiPlan?raw.id:null,effectivePlan,previousEffectivePlan:manual.record?.plan||localRolePlan||aiPlan,sourceRole:require('./source-role.cjs').context(sourceRole),localRoleDraft:!!localRolePlan&&manual.kind!=='active'};
}
function context(service,input){
 keys(input,['materialId'],'组织审核请求');
 const state=service.read(),material=service.find(state,'materials',input.materialId,'资料'),value=currentContext(state,material);
 return {...Object.fromEntries(['materialId','materialVersion','sourceHash','topic','analysisKey','knowledgeRevision','version','planHash','reviewStatus','reviewId','staleReason','complete','busy','sourceRole','localRoleDraft'].map(key=>[key,value[key]])),editablePlan:editable(value.effectivePlan||value.previousEffectivePlan),aiPlan:clone(value.aiPlan),pendingAiPlan:clone(value.pendingAiPlan),cards:clone(value.cards),rejectedCards:clone(value.parts.flatMap(j=>j.result?.rejectedCards||[])),history:(ledger(state,material.id)?.records||[]).map(r=>({id:r.id,version:r.version,materialVersion:r.materialVersion,analysisKey:r.analysisKey,knowledgeRevision:r.knowledgeRevision,reason:r.reason,reviewedAt:r.reviewedAt,planHash:hash(r.plan)}))};
}
function checkInput(service,state,input){
 const material=service.find(state,'materials',input.materialId,'资料'),value=currentContext(state,material);
 if(material.status!=='indexed'||material.needsRebind)fail('FILE_CHANGED','来源未就绪，请重新绑定并核对当前索引');
 if(['materialVersion','sourceHash','topic','analysisKey','knowledgeRevision'].some(key=>input[key]!==value[key]))fail('CONFLICT','来源版本、归属或知识已变化，请重新载入组织审核');
 service.assertVersion(value.version,input.expectedVersion);
 if(input.expectedPlanHash!==value.planHash)fail('CONFLICT','组织方案已变化，请重新载入后审核');
 if(!value.complete||!value.cards.length)fail('REVIEW','先完成全部知识提取，再审核组织方案');
 if(value.cards.length>MAX_CARDS)fail('LIMIT','当前卡片数超过组织审核上限');
 if(value.busy)fail('BUSY','资料仍有运行中、未发送或结果不确定的分析，请先等待或核对任务');
 return {material,value};
}
async function review(service,input){
 keys(input,['materialId','materialVersion','sourceHash','topic','analysisKey','knowledgeRevision','expectedPlanHash','expectedVersion','reviewed','reason','plan','operationKey'],'组织审核请求');
 if(input.reviewed!==true||!text(input.reason,2000))fail('REVIEW','请明确确认审核，并填写1–2000字的人工调整理由');
 require('./closed-round.cjs').enforce(service.read(),'organization.review',input);
 const replay=service.store.operation(input.operationKey,'organization.review');if(replay)return replay;
 const before=checkInput(service,service.read(),input);
 normalizePlan(input.plan,before.value.cards);
 await require('./assistant.cjs').verifyFile(service,{materialId:before.material.id,sourceHash:before.material.hash});
 return service.tx('organization.review',state=>{
  require('./closed-round.cjs').enforce(state,'organization.review',input);
  const {material,value}=checkInput(service,state,input),plan=normalizePlan(input.plan,value.cards),g=require('./galaxy.cjs').ensure(state);
  g.organizationReviews||={};
  const history=g.organizationReviews[material.id]||{schemaVersion:1,version:0,records:[]};
  if(history.records.length>=MAX_RECORDS)fail('LIMIT','此资料人工组织审核已达20版；保留全部历史，未覆盖旧审核');
  const record={id:id('organization-review'),version:history.version+1,materialId:material.id,materialVersion:material.version,sourceHash:material.hash,topic:material.topic,analysisKey:value.analysisKey,knowledgeRevision:value.knowledgeRevision,sourceJobIds:value.parts.map(j=>j.id),cardIds:value.cards.map(c=>c.id),aiJobId:value.aiJobId,originalAIPlan:clone(value.aiPlan),previousEffectivePlan:clone(value.previousEffectivePlan),plan,reason:input.reason.trim(),reviewedAt:now()};
  record.auditHash=hash(record);
  const next={...history,version:record.version,records:[...history.records,record]},all={...g.organizationReviews,[material.id]:next};
  if(Buffer.byteLength(JSON.stringify(all))>MAX_HISTORY_BYTES)fail('LIMIT','人工组织审核历史超过20MiB；保留原历史，本次未提交');
  g.organizationReviews[material.id]=next;
  validateStored(state);
  // Organization is independently reviewed. Card adoption remains an explicit
  // action, and existing question/session/version records remain untouched.
  require('./organization.cjs').adopt(state,material);
  require('./galaxy.cjs').layout(state);
  const references=new Set(plan.referenceIds),affectedQuestionIds=state.questions.filter(q=>q.status!=='archived'&&q.knowledgeNodeIds?.some(k=>references.has(k))).map(q=>q.id);
  return {reviewed:true,id:record.id,version:record.version,analysisKey:value.analysisKey,planHash:hash(plan),modules:plan.modules.length,referenceCount:plan.referenceIds.length,affectedQuestionIds,questionsUnchanged:true};
 },input);
}
function validateStored(state){
 const all=state.galaxy?.organizationReviews;if(all===undefined)return;
 const invalid=message=>fail('INTEGRITY','人工组织审核历史无效：'+message);
 if(!object(all)||Object.keys(all).length>1000||Buffer.byteLength(JSON.stringify(all))>MAX_HISTORY_BYTES)invalid('目录或容量');
 const recordKeys=['id','version','materialId','materialVersion','sourceHash','topic','analysisKey','knowledgeRevision','sourceJobIds','cardIds','aiJobId','originalAIPlan','previousEffectivePlan','plan','reason','reviewedAt','auditHash'];
 const planKeys=['policyVersion','corpusPolicyVersion','modules','referenceIds','mergeSuggestions','splitSuggestions','reviewNotes','warnings','coverage','sourceCoverage','status','reviewSource','rejectedSuggestions'];
 function checkPlan(plan,cards,manual){
  if(plan===null&&!manual)return;
  try{keys(plan,planKeys);for(const module of plan.modules||[])keys(module,['key','title','summary','displayTitle','displayTitleFor','memberIds']);Policy.validatePlan(plan,cards);}catch{invalid('模块或卡片覆盖');}
  if(Buffer.byteLength(JSON.stringify(plan))>MAX_PLAN_BYTES||manual&&plan.modules.length>MAX_MODULES||manual&&(plan.status!=='reviewed'||plan.reviewSource!=='human'||plan.mergeSuggestions?.length||plan.splitSuggestions?.length))invalid('审核方案边界');
  if(!text(plan.policyVersion,120)||plan.corpusPolicyVersion!==undefined&&!text(plan.corpusPolicyVersion,120)||!['pendingReview','reviewed'].includes(plan.status)||plan.reviewSource!==undefined&&plan.reviewSource!=='human')invalid('方案标识');
  for(const field of ['reviewNotes','warnings'])if(!Array.isArray(plan[field])||plan[field].length>64||plan[field].some(note=>!text(note,1000)))invalid('方案说明');
  if(plan.rejectedSuggestions!==undefined&&(!Array.isArray(plan.rejectedSuggestions)||plan.rejectedSuggestions.length>128||plan.rejectedSuggestions.some(item=>!object(item)||Object.keys(item).some(key=>!['kind','index','message','preview'].includes(key))||!['merge','split','reviewNote','displayTitle','overflow'].includes(item.kind)||item.index!==null&&(!Number.isSafeInteger(item.index)||item.index<0)||!text(item.message,240)||typeof item.preview!=='string'||item.preview.length>500)))invalid('附加建议审核记录');
  for(const field of ['coverage','sourceCoverage'])if(plan[field]!==undefined){const coverage=plan[field];try{keys(coverage,['input','placed','complete']);}catch{invalid('覆盖计数');}if(!Number.isSafeInteger(coverage.input)||coverage.input<1||coverage.input>MAX_CARDS||coverage.placed!==coverage.input||coverage.complete!==true||field==='coverage'&&coverage.input!==cards.length)invalid('覆盖计数');}
  for(const module of plan.modules)if(!text(module.key,80)||!text(module.title,80)||!text(module.summary,500)||module.displayTitleFor!==undefined&&module.displayTitleFor!==hash(module.title))invalid('模块文本');
 }
 for(const [materialId,history] of Object.entries(all)){
  try{keys(history,['schemaVersion','version','records']);}catch{invalid('版本目录');}
  if(!text(materialId,240)||!state.materials?.some(m=>m.id===materialId)||history.schemaVersion!==1||!Number.isSafeInteger(history.version)||history.version<1||!Array.isArray(history.records)||history.records.length!==history.version||history.version>MAX_RECORDS)invalid('资料或版本');
  const ids=new Set();
  history.records.forEach((record,index)=>{
   try{keys(record,recordKeys);if(recordKeys.some(key=>!Object.hasOwn(record,key)))invalid('缺少审计字段');}catch{invalid('审计字段');}
   if(!/^organization-review-[a-f0-9-]{36}$/.test(record.id)||ids.has(record.id)||record.version!==index+1||record.materialId!==materialId||!Number.isSafeInteger(record.materialVersion)||record.materialVersion<1||!text(record.sourceHash,200)||!text(record.topic,240)||!text(record.analysisKey,240)||!text(record.knowledgeRevision,200)||!unique(record.sourceJobIds,100)||!record.sourceJobIds.length||!unique(record.cardIds,MAX_CARDS)||!record.cardIds.length||!text(record.reason,2000)||!Number.isFinite(Date.parse(record.reviewedAt))||record.aiJobId!==null&&!text(record.aiJobId,240))invalid('审计身份');
   ids.add(record.id);
   const unsigned={...record};delete unsigned.auditHash;if(hash(unsigned)!==record.auditHash)invalid('审计校验');
   const cards=record.cardIds.map(id=>({id}));checkPlan(record.plan,cards,true);
   // An older effective/AI plan can belong to a previous source revision; it
   // remains audit data and never activates unless this record's binding fits.
   for(const prior of [record.originalAIPlan,record.previousEffectivePlan])if(prior!==null){if(!object(prior)||!Array.isArray(prior.modules)||!Array.isArray(prior.referenceIds))invalid('原方案结构');const priorIds=[...prior.modules.flatMap(m=>m?.memberIds||[]),...prior.referenceIds];if(!unique(priorIds,MAX_CARDS)||!priorIds.length)invalid('原方案覆盖');checkPlan(prior,priorIds.map(id=>({id})),false);}
  });
 }
}
module.exports={MAX_RECORDS,MAX_CARDS,MAX_MODULES,MAX_PLAN_BYTES,MAX_HISTORY_BYTES,revisionForParts,binding,status,historical,assertCurrent,assertModelWriteAllowed,busy,editable,context,review,validateStored};
