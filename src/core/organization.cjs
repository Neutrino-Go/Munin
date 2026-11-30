'use strict';
const D=require('./domain.cjs'),policy=require('./organization-policy.cjs'),Labels=require('./knowledge-labels.cjs');
const {hash,fail,id,now,connectionFingerprint}=D;
const modulePolicy=module=>({key:module.key,title:module.title,summary:module.summary,...Labels.visible(module)});
function parts(s,m){return require('./galaxy.cjs').latestParts(s,m);}
function revision(s,m){return hash(parts(s,m).map(j=>[j.id,j.result?.cards]));}
function latest(s,m){const ps=parts(s,m);if(ps[0]?.consolidation)return ps[0];const r=revision(s,m);return s.jobs.filter(j=>j.kind==='organization'&&j.materialId===m.id&&j.sourceHash===m.hash&&j.materialVersion===m.version&&j.topic===m.topic&&j.knowledgeRevision===r).at(-1);}
function plan(s,m){const manual=require('./organization-review.cjs').status(s,m);if(manual.kind==='active')return manual.record.plan;const local=require('./source-role.cjs').localPlan(s,m,parts(s,m).flatMap(j=>j.status==='succeeded'?j.result?.cards||[]:[]));if(local)return local;const j=latest(s,m);return j?.status==='succeeded'?(j.consolidation?j.result.organization:j.result):null;}
function required(s,m){return parts(s,m).some(j=>j.organizationRequired);}
function ready(s,m){return require('./organization-review.cjs').status(s,m).kind!=='stale'&&(!required(s,m)||!!plan(s,m));}
function validate(service,job,raw){const s=service.read(),m=require('./knowledge.cjs').fresh(service,s,job);require('./organization-review.cjs').assertModelWriteAllowed(s,m,job);if(job.knowledgeRevision!==revision(s,m))fail('FILE_CHANGED','知识词条已修改，请重新归并');const cards=parts(s,m).flatMap(j=>j.result.cards),result=policy.validatePlan(raw,cards);require('./source-role.cjs').assertModelPlan(s,m,result);if(job.approvedModules?.length&&result.modules.some(module=>!job.approvedModules.some(a=>a.key===module.key&&a.title===module.title)))fail('MODEL_POLICY','API归并偏离了用户已审核的模块骨架，结果已拦截；请重试归并步骤');return result;}
function deduplicatePlacement(raw){
 if(!raw||!Array.isArray(raw.modules)||raw.referenceIds!==undefined&&!Array.isArray(raw.referenceIds))fail('REVIEW','保存的归并回执不具备可核对的主归属结构。');
 const locations=new Map();let duplicate=false,crossDestination=false;
 function collect(values,destination){
  if(!Array.isArray(values))fail('REVIEW','保存的归并回执包含无效主归属。');
  for(const value of values){
   if(locations.has(value)){duplicate=true;if(locations.get(value)!==destination)crossDestination=true;}
   else locations.set(value,destination);
  }
  return [...new Set(values)];
 }
 const modules=raw.modules.map((module,index)=>({...module,memberIds:collect(module?.memberIds,index)})),referenceIds=collect(raw.referenceIds||[],modules.length);
 if(!duplicate)fail('REVIEW','原回执不存在可恢复的重复主归属。');
 return {plan:{...raw,modules,referenceIds},crossDestination};
}
async function recover(service,input){
 const action='organization.recover',plain=value=>value&&typeof value==='object'&&!Array.isArray(value),keys=(value,allowed)=>plain(value)&&Object.keys(value).every(key=>allowed.includes(key));
 if(!keys(input,['jobId','expectedRawHash','expectedKnowledgeRevision','reviewed','reason','plan','operationKey'])||input.reviewed!==true||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>2000||!/^[a-f0-9]{64}$/.test(input.expectedRawHash||'')||!/^[a-f0-9]{64}$/.test(input.expectedKnowledgeRevision||''))fail('VALIDATION','请明确审核归并原回执、知识版本及修正理由。');
 if(input.plan!==undefined&&(!keys(input.plan,['modules','referenceIds','mergeSuggestions','splitSuggestions','reviewNotes'])||!Array.isArray(input.plan.modules)||input.plan.modules.length>64||!input.plan.modules.every(m=>keys(m,['key','title','displayTitle','summary','memberIds']))||!Array.isArray(input.plan.referenceIds)||Buffer.byteLength(JSON.stringify(input.plan))>768*1024))fail('VALIDATION','人工修正须为有界、完整的归并方案。');
 const replay=service.store.operation(input.operationKey,action);if(replay)return replay;
 function check(state){
  const job=service.find(state,'jobs',input.jobId,'归并任务'),material=require('./knowledge.cjs').fresh(service,state,job);
  if(job.kind!=='organization'||job.status!=='needsReview'||job.error?.code!=='MODEL_SCHEMA'||typeof job.rawResult!=='string'||!job.usage||!job.runs?.some(run=>run.status==='succeeded')||service.controllers.has(job.id))fail('REVIEW','仅可恢复已经返回且待审核的归并结构回执。');
  if(input.expectedRawHash!==hash(job.rawResult)||input.expectedKnowledgeRevision!==job.knowledgeRevision||latest(state,material)?.id!==job.id||revision(state,material)!==job.knowledgeRevision)fail('CONFLICT','原回执或知识来源已变化，请重新核对。');
  return {job,material};
 }
 const first=check(service.read());let proposed=input.plan;
 if(proposed===undefined){
  if(first.job.error.message!=='Duplicate primary placement')fail('REVIEW','此结构错误须提供经审核的完整归并方案。');
  const draft=deduplicatePlacement(require('../adapters/models.cjs').parseModelJSON(first.job.rawResult));
  if(draft.crossDestination)fail('REVIEW','词条跨模块或查阅重复，须明确审核其唯一主归属。');
  proposed=draft.plan;
 }
 function validated(job){try{return validate(service,job,proposed);}catch(error){if(error instanceof D.AppError)throw error;fail('VALIDATION','修正后仍未满足完整、唯一主归属：'+error.message);}}
 validated(first.job);await require('./assistant.cjs').verifyFile(service,{materialId:first.material.id,sourceHash:first.material.hash});
 return service.tx(action,state=>{
  require('./closed-round.cjs').enforce(state,action,input);
  const {job}=check(state),result=validated(job);
  job.organizationRecovery={mode:input.plan===undefined?'same-destination-dedup':'reviewed-plan',rawHash:input.expectedRawHash,planHash:hash(result),reason:input.reason.trim(),originalError:job.error,recoveredAt:now()};
  job.result=result;job.status='succeeded';job.error=null;job.updatedAt=now();
  return {id:job.id,reused:true,modules:result.modules.length,planHash:job.organizationRecovery.planHash};
 },input);
}
function adopt(s,m){const manual=require('./organization-review.cjs').assertCurrent(s,m),j=latest(s,m),result=manual?.plan||plan(s,m);if(!result){if(required(s,m))fail('REVIEW','全文模块归并尚未完成，请继续分析');return;}const g=require('./galaxy.cjs').ensure(s);g.organizations||={};g.organizations[m.id]={jobId:manual?.aiJobId||j?.id||parts(s,m)[0]?.id,knowledgeRevision:revision(s,m),analysisKey:parts(s,m)[0]?.analysisKey,sourceHash:m.hash,materialVersion:m.version,...(manual?{manualReviewId:manual.id,reviewSource:'human'}:{}),topic:m.topic,modules:result.modules,referenceIds:result.referenceIds,policyVersion:policy.VERSION,reviewedAt:now()};g.modulePolicies||={};const prior=g.modulePolicies[m.topic]?.modules||[],combined=[...new Map([...prior,...result.modules].map(module=>[module.key,modulePolicy(module)])).values()];g.modulePolicies[m.topic]={...g.modulePolicies[m.topic],modules:combined,reviewedAt:now(),source:manual?'人工组织审核':'集中审核采用'};g.organizations[m.id].acceptedPolicyHash=hash(combined);}
async function organize(service,materialId,requestOptions){
 let s=service.read(),m=service.find(s,'materials',materialId,'资料'),ps=parts(s,m),reviewStatus=require('./organization-review.cjs').status(s,m),manual=reviewStatus.kind==='active'?reviewStatus.record:null;if(manual){await require('./assistant.cjs').verifyFile(service,{materialId:m.id,sourceHash:m.hash});const live=service.find(service.read(),'materials',materialId,'资料'),current=require('./organization-review.cjs').assertCurrent(service.read(),live);if(current?.id!==manual.id)fail('CONFLICT','组织审核刚刚变化，请重新载入');return {id:manual.id,manualReviewId:manual.id,modules:manual.plan.modules.length,reused:true};}if(!ps.length||ps.length!==ps[0].parts||ps.some(j=>j.status!=='succeeded'))fail('REVIEW','先完成整份资料知识提取');
 const sourceRole=require('./source-role.cjs').forMaterial(s,m);
 if(sourceRole.role==='pure-reference'){
  await require('./assistant.cjs').verifyFile(service,{materialId:m.id,sourceHash:m.hash});
  const live=service.read(),material=service.find(live,'materials',materialId,'资料');if(revision(live,material)!==revision(s,m)||require('./source-role.cjs').forMaterial(live,material).profileHash!==sourceRole.profileHash)fail('CONFLICT','来源或知识已变化，请重新载入查阅草案');
  return {local:true,referenceOnly:true,modules:0,referenceCount:ps.flatMap(p=>p.result.cards).length,reused:true,sourceRole:require('./source-role.cjs').context(sourceRole)};
 }
 if(ps[0]?.consolidation&&ps[0].status==='succeeded')return {id:ps[0].id,modules:ps[0].result.organization.modules.length,reused:true};
 await require('./assistant.cjs').verifyFile(service,{materialId:m.id,sourceHash:m.hash});
 const selected=require('./text-request-options.cjs').resolve(s,requestOptions);
 const cards=ps.flatMap(j=>j.result.cards),r=revision(s,m),rule=s.tasks.find(t=>t.id==='summary'),c=selected?.connection||require('./text-request-options.cjs').defaultConnection(s,rule),fingerprint=c?connectionFingerprint(c):'unassigned';
 const approvedModules=(s.galaxy?.modulePolicies?.[m.topic]?.modules||Object.values(s.galaxy?.organizations||{}).filter(o=>o.topic===m.topic).flatMap(o=>o.modules)).map(modulePolicy);
 const approvedPolicyHash=hash(approvedModules),prior=latest(s,m),adopted=s.galaxy?.organizations?.[m.id];if(prior?.status==='succeeded'&&prior.policyVersion===policy.VERSION&&(prior.approvedPolicyHash===approvedPolicyHash||adopted?.jobId===prior.id&&adopted.acceptedPolicyHash===approvedPolicyHash))return {id:prior.id,modules:prior.result.modules.length,reused:true};
 const request=policy.buildRequest({document:{title:m.name,outline:m.chapters.map(ch=>ch.title),topic:s.knowledge[m.topic]},cards,approvedModules,sourceRole:require('./source-role.cjs').context(sourceRole)});
 if(approvedModules.length)request.system+='\n本主题已有用户确认的长期模块骨架，必须复用当前资料适用的已给模块key和title，不得把已认可模块擅自拆成多个一级模块。并非每份资料都填满所有模块。确有新内容无法放入时，写入reviewNotes说明新模块建议，先交用户审核。';
 if(Buffer.byteLength(request.prompt)>1500000)fail('LIMIT','全文归并上下文过大，请分成多个学习主题后分析；未截断知识点');
 const key=hash({kind:'organization',policy:policy.VERSION,revision:r,fingerprint,approvedModules,...(selected&&{connectionId:c.id,...selected.fields})});
 let old=s.jobs.find(j=>j.kind==='organization'&&j.key===key);
 const jobId=service.tx('organization.prepare',state=>{if(old){const j=state.jobs.find(j=>j.id===old.id);if(j.status==='needsReview'&&j.rawResult){try{j.result=validate(service,j,require('../adapters/models.cjs').parseModelJSON(j.rawResult));j.status='succeeded';j.error=null;}catch{}}if(['blocked','failed','interrupted','cancelled'].includes(j.status)&&!(j.runs||[]).some(r=>r.status==='uncertain')){j.status='queued';j.error=null;}return j.id;}
 const j={id:id('job'),kind:'organization',taskId:'summary',key,approvedModules,approvedPolicyHash,policyVersion:policy.VERSION,materialId:m.id,materialVersion:m.version,topic:m.topic,sourceHash:m.hash,knowledgeRevision:r,analysisKey:ps[0].analysisKey,...selected?.fields,connectionId:c?.id||'',connectionFingerprint:fingerprint,maxTokens:rule.maxTokens,status:'queued',createdAt:now(),request,runs:[],usage:null,result:null};state.jobs.push(j);return j.id;});
 await service.runJob(jobId);s=service.read();const j=s.jobs.find(j=>j.id===jobId);if(j.status!=='succeeded')fail('REVIEW',j.error?.message||'全文归并未完成，请查看任务记录后继续');return {id:jobId,modules:j.result.modules.length};
}
module.exports={parts,revision,latest,plan,required,ready,validate,adopt,organize,recover};
