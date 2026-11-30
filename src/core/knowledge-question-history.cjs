'use strict';
const D=require('./domain.cjs');
// Modules have stable semantic keys; their display order is not an identity.
function sameScope(job,part,{analysisKey,materialOnly=false}){
 return job.kind==='knowledgeQuestions'&&job.analysisKey===analysisKey&&job.materialId===part.materialId&&job.materialVersion===part.materialVersion&&job.sourceHash===part.sourceHash&&job.topic===part.topic&&!!job.materialOnly===!!materialOnly&&Array.isArray(job.allowedKnowledgeCards)&&(part.questionModule?job.questionModule===part.questionModule:!job.questionModule&&job.part===part.part);
}
function lineageCompatible(a,b){return a?.kind==='knowledgeQuestions'&&b?.kind==='knowledgeQuestions'&&['materialId','materialVersion','sourceHash','topic','analysisKey'].every(key=>a[key]===b[key])&&!!a.materialOnly===!!b.materialOnly&&(a.questionModule||b.questionModule?a.questionModule===b.questionModule:a.part===b.part);}
function ancestry(job,byId){
 const chain=[job],seen=new Set([job.id]);let current=job;
 for(let depth=0;current.previousJobId;depth++){
  if(depth>=100||seen.has(current.previousJobId))D.fail('INTEGRITY','出题重试谱系存在循环或超过有界深度');
  const parent=byId.get(current.previousJobId);if(!parent||!lineageCompatible(current,parent))break;
  chain.push(parent);seen.add(parent.id);current=parent;
 }
 return chain;
}
function effective(jobs,candidates){
 const byId=new Map(jobs.map(job=>[job.id,job])),order=new Map(jobs.map((job,index)=>[job.id,index])),roots=new Map(),chains=new Map(candidates.map(job=>[job.id,ancestry(job,byId)])),superseded=new Set([...chains.values()].flatMap(chain=>chain.slice(1).map(job=>job.id)));
 for(const job of candidates){if(superseded.has(job.id))continue;const root=chains.get(job.id).at(-1).id,prior=roots.get(root);if(!prior||(order.get(job.id)??-1)>(order.get(prior.id)??-1))roots.set(root,job);}
 return [...roots.values()].sort((a,b)=>order.get(a.id)-order.get(b.id));
}
function prior(jobs,part,{analysisKey,fingerprint,connectionId,textRequestOptions,materialOnly=false,currentCards=part.result?.cards||[]}){
 const candidates=jobs.filter(job=>sameScope(job,part,{analysisKey,materialOnly})),cards=new Map(currentCards.map(card=>[card.id,D.hash(card)]));
 return effective(jobs,candidates).filter(job=>{
  // Changed knowledge is a new input, not evidence that an obsolete request
  // succeeded. A pending successor for this connection stays visible.
  if(!job.allowedKnowledgeCards.some(card=>cards.get(card.id)===D.hash(card)))return false;
  return job.status!=='succeeded'||(job.connectionFingerprint===fingerprint&&
   (!connectionId||job.connectionId===connectionId)&&D.hash(job.textRequestOptions??null)===D.hash(textRequestOptions??null));
 });
}
module.exports={sameScope,effective,prior};
