'use strict';
const D=require('./domain.cjs'),K=require('./knowledge.cjs'),G=require('./galaxy.cjs'),P=require('./knowledge-policy.cjs');
const TextOptions=require('./text-request-options.cjs');
function unstarted(job){return ['queued','cancelled'].includes(job.status)&&!(job.runs||[]).length&&!job.usage&&!job.rawResult&&!job.result&&!job.lateResult;}
function credentialBlocked(job){return job.status==='blocked'&&job.error?.code==='CREDENTIAL'&&job.error.details?.kind==='credential'&&job.error.details.reason==='decrypt-failed';}
function credentialRecoveryJobs(jobs){return jobs.some(credentialBlocked)&&jobs.every(job=>(unstarted(job)||credentialBlocked(job))&&Array.isArray(job.runs)&&job.runs.length===0&&job.usage==null&&job.rawResult==null&&job.result==null&&job.lateResult==null&&(job.reservedTokens||0)===0);}
function credentialConnection(state,jobs){
 const first=jobs[0],connection=state.connections.find(c=>c.id===first.connectionId);
 if(!connection||jobs.some(job=>job.connectionId!==first.connectionId||job.connectionFingerprint!==first.connectionFingerprint||D.hash(job.textRequestOptions??null)!==D.hash(first.textRequestOptions??null)))D.fail('CAPABILITY','恢复仅适用于原分析绑定的同一连接。');
 if(first.textRequestOptions)TextOptions.retryConnection(state,first);
 const fingerprint=D.connectionFingerprint(connection),version=connection.credentialVersion||0;
 if(connection.testedFingerprint!==fingerprint||!connection.capabilities?.includes('text'))D.fail('CAPABILITY','请先确认原连接已通过文本能力测试。');
 // Re-saving a credential changes the fingerprint. Reconstruct recent older
 // credential-only versions without allowing a changed endpoint or model.
 for(let older=version;older>=Math.max(0,version-16);older--){if(D.connectionFingerprint({...connection,credentialVersion:older})===first.connectionFingerprint)return fingerprint;}
 D.fail('CAPABILITY','原模型或连接配置已变化，未继续原分析。');
}
function continuationOptions(service,m,requestOptions){
 if(requestOptions!==undefined)return requestOptions;
 const state=service.read(),job=G.latestParts(state,m)[0];
 if(!job?.connectionId)return undefined;
 const connection=job.textRequestOptions?TextOptions.retryConnection(state,job):state.connections.find(c=>c.id===job.connectionId);
 if(!job.textRequestOptions){
  if(!TextOptions.verified(connection)||D.connectionFingerprint(connection)!==job.connectionFingerprint)D.fail('CAPABILITY','原分析连接已变化，请重新选择模型');
  const defaultConnection=TextOptions.activeConnection(state);
  if(defaultConnection?.id===connection.id)return undefined;
 }
 const {reasoningEffort='default',serviceTier}=job.textRequestOptions||{};
 return {connectionId:connection.id,connectionFingerprint:D.connectionFingerprint(connection),
  reasoningEffort,...(serviceTier!==undefined&&{serviceTier})};
}
async function finish(service,m,requestOptions){
 const options=continuationOptions(service,m,requestOptions);
 await require('./organization.cjs').organize(service,m.id,options);
 await require('./knowledge-synthesis.cjs').synthesize(service,m.id,undefined,options);
 if(m.galaxyWorkflow?.enabled)await service.commands['galaxy.enrich']({materialId:m.id,requestOptions:options});
}
async function recoverCredential(service,input){
 const action='knowledge.recover-credential',jobIds=input.credentialRecoveryJobIds;
 if(typeof input.operationKey!=='string'||!/^[a-f0-9]{64}$/.test(input.operationKey)||!Array.isArray(jobIds)||!jobIds.length||jobIds.length>100||new Set(jobIds).size!==jobIds.length||jobIds.some(id=>typeof id!=='string'))D.fail('VALIDATION','必须明确确认本次未发送分析块及恢复操作。');
 const replay=service.store.operation(input.operationKey,action);if(replay)return replay;
 const state=service.read(),material=service.find(state,'materials',input.materialId,'资料');
 function validate(snapshot){
  const parts=G.latestParts(snapshot,material),missing=parts.filter(job=>job.status!=='succeeded');
  if(missing.length!==jobIds.length||missing.some(job=>!jobIds.includes(job.id)||service.controllers.has(job.id))||!credentialRecoveryJobs(missing))D.fail('REVIEW','只可恢复本次密钥解密阻断及明确从未发送的分析块。');
  return {missing,fingerprint:credentialConnection(snapshot,missing)};
 }
 validate(state);await require('./assistant.cjs').verifyFile(service,{materialId:material.id,sourceHash:material.hash});
 let queued=false;
 const result=service.tx(action,s=>{
  require('./closed-round.cjs').enforce(s,'knowledge.recover',input);
  const live=service.find(s,'materials',material.id,'资料');if(live.version!==material.version||live.topic!==material.topic||live.hash!==material.hash)D.fail('CONFLICT','资料来源已变化，未恢复原请求。');
  const {missing,fingerprint}=validate(s);
  for(const job of missing){
   job.credentialRecovery={previousFingerprint:job.connectionFingerprint,fingerprint,previousError:job.error||null,previousStatus:job.status,recoveredAt:D.now()};
   job.connectionFingerprint=fingerprint;job.status='queued';job.error=null;job.updatedAt=D.now();
  }
  queued=true;return {jobIds:missing.map(job=>job.id),requests:missing.length,resumed:true,credentialRecovery:true};
 },input);
 if(queued){
  service.knowledgeQueue=(service.knowledgeQueue||Promise.resolve()).catch(()=>{}).then(async()=>{
   for(const id of result.jobIds){if(service.closed)break;await service.runJob(id);if(service.read().jobs.find(job=>job.id===id)?.status!=='succeeded')break;}
   if(!service.closed&&G.latestParts(service.read(),material).every(job=>job.status==='succeeded'))await finish(service,material);
  });
  service.knowledgeQueue.catch(()=>{});
 }
 return result;
}
async function recover(service,materialId,prefixReuse,requestOptions){let state=service.read(),m=service.find(state,'materials',materialId,'资料'),old=G.latestParts(state,m);
 const selected=TextOptions.resolve(state,requestOptions);
 const selectedFields=selected?{connectionId:selected.connection.id,connectionFingerprint:D.connectionFingerprint(selected.connection),...selected.fields}:null;
 const matchesSelection=job=>!selected||job.connectionId===selectedFields.connectionId&&job.connectionFingerprint===selectedFields.connectionFingerprint&&D.hash(job.textRequestOptions??null)===D.hash(selectedFields.textRequestOptions);if(!old.length)D.fail('NOT_FOUND','没有可恢复的分析');if(old.some(j=>['running','uncertain'].includes(j.status)||service.controllers.has(j.id)))D.fail('BUSY','请等待当前请求完成；不确定请求须先核对用量');await require('./assistant.cjs').verifyFile(service,{materialId:m.id,sourceHash:m.hash});
 // Deterministic recovery of a complete paid response is free and preserves source bounds.
 service.tx('knowledge.revalidate-source-index',s=>{for(const j of old){const live=service.find(s,'jobs',j.id,'分析任务');if(live.status==='needsReview'&&live.rawResult){try{live.result=K.complete(service,s,live,K.validate(service,live,require('../adapters/models.cjs').parseModelJSON(live.rawResult)));live.status='succeeded';live.error=null;live.localRevalidatedAt=D.now();}catch{}}}});
 state=service.read();old=G.latestParts(state,m);const missing=old.filter(j=>j.status!=='succeeded');if(old[0]?.consolidation&&missing.length){
  const options=continuationOptions(service,m,requestOptions);
  if(unstarted(missing[0])){
   const jobId=service.tx('knowledge.resume-unstarted-consolidation',s=>{
    const live=service.find(s,'jobs',missing[0].id,'分析任务');
    if(!unstarted(live))D.fail('CONFLICT','未发送任务状态已变化');
    if(matchesSelection(live)){live.status='queued';live.error=null;return live.id;}
    const key=D.hash({kind:'unstarted-consolidation',prior:live.id,...selectedFields});
    const next={...D.clone(live),...selectedFields,id:D.id('job'),key,analysisKey:key,previousJobId:live.id,status:'queued',error:null,createdAt:D.now()};
    live.status='cancelled';
    s.jobs.push(next);
    return next.id;
   });
   await service.runJob(jobId);
   if(service.read().jobs.find(j=>j.id===jobId).status!=='succeeded')D.fail('REVIEW','全文归并待复核');
  }else await require('./knowledge-synthesis.cjs').synthesize(service,m.id,prefixReuse,options);
  if(m.galaxyWorkflow?.enabled)await service.commands['galaxy.enrich']({materialId:m.id,requestOptions:options});
  return {reused:false,stage:'whole-document'};
 }
 if(!missing.length){await finish(service,m,requestOptions);return {reused:true};}
 if(missing.every(j=>unstarted(j)&&matchesSelection(j))){service.tx('knowledge.prepare-unstarted',s=>{for(const j of missing){const live=service.find(s,'jobs',j.id,'分析任务');if(!unstarted(live))D.fail('CONFLICT','未发送任务状态已变化');live.request=P.prepare(live.request);live.status='queued';live.error=null;}});service.knowledgeQueue=(async()=>{for(const j of missing){await service.runJob(j.id);if(service.read().jobs.find(x=>x.id===j.id).status!=='succeeded')break;}if(G.latestParts(service.read(),m).every(j=>j.status==='succeeded'))await finish(service,m,requestOptions);})();service.knowledgeQueue.catch(()=>{});return {jobIds:missing.map(j=>j.id),requests:missing.length,reused:old.length-missing.length,parts:old.length,resumed:true};}
 if(missing.some(j=>!(unstarted(j)||['MODEL_SCHEMA','OUTPUT_LIMIT','REPLAN'].includes(j.error?.code))||j.status==='uncertain'||(j.replanDepth||0)>=2))D.fail('REVIEW','本次错误需要人工复核，未自动重复发送请求');
 const plans=old.flatMap(j=>j.status==='succeeded'?[{prior:j,reuse:true,paragraphs:j.sourceParagraphs}]:unstarted(j)?[{prior:j,reuse:false,paragraphs:j.sourceParagraphs}]:require('./knowledge-chunks.cjs').chunks(j.sourceParagraphs,{targetCharacters:Math.max(2000,Math.floor(j.sourceParagraphs.reduce((n,p)=>n+p.text.length,0)/3)),maxParagraphs:250}).map(paragraphs=>({prior:j,reuse:false,paragraphs}))),analysisKey=D.hash({kind:'bounded-recovery',policy:P.VERSION,old:old.map(j=>j.id),...selectedFields});
 const result=service.tx('knowledge.replan',s=>{const ids=plans.map((p,part)=>{const job=D.clone(p.prior);Object.assign(job,{id:D.id('job'),key:analysisKey+':'+part,analysisKey,part,parts:plans.length,replanDepth:(p.prior.replanDepth||0)+1,reusedFromJobId:p.reuse?p.prior.id:null,replannedFromJobId:p.reuse?null:p.prior.id,createdAt:D.now(),updatedAt:D.now(),runs:[],usage:null,error:null,sourceParagraphs:p.paragraphs});delete job.rawResult;delete job.localRevalidatedAt;if(p.reuse){job.result.cards=job.result.cards.map((c,i)=>({...c,id:job.id+'-card-'+i}));}else{job.status='queued';job.result=null;if(selectedFields){Object.assign(job,selectedFields);const prior=service.find(s,'jobs',p.prior.id,'分析任务');if(unstarted(prior))prior.status='cancelled';}const req=JSON.parse(job.request.prompt);req.part=part+1;req.parts=plans.length;req.source.paragraphs=p.paragraphs;job.request=P.prepare({system:job.request.system,prompt:JSON.stringify(req)});}s.jobs.push(job);return job.id;});return {jobIds:ids,requests:plans.filter(p=>!p.reuse).length,reused:plans.filter(p=>p.reuse).length,parts:plans.length};});
 service.knowledgeQueue=(async()=>{for(const jobId of result.jobIds){await service.runJob(jobId);if(service.read().jobs.find(j=>j.id===jobId)?.status!=='succeeded')break;}if(G.latestParts(service.read(),m).every(j=>j.status==='succeeded'))await finish(service,m,requestOptions);})();service.knowledgeQueue.catch(()=>{});return result;
}
module.exports={recover,recoverCredential,unstarted,credentialRecoveryJobs};
