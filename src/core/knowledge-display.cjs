'use strict';
const {hash}=require('./domain.cjs');

// Displaying an accepted snapshot never makes it current analysis input.
function complete(parts){
 if(!parts.length)return false;
 const first=parts[0],count=first.parts;
 return Number.isSafeInteger(count)&&count>0&&parts.length===count&&parts.every((j,i)=>j.part===i&&j.parts===count&&j.status==='succeeded'&&j.materialId===first.materialId&&j.materialVersion===first.materialVersion&&j.sourceHash===first.sourceHash&&j.topic===first.topic&&j.analysisKey===first.analysisKey&&Array.isArray(j.result?.cards)&&j.result.cards.length>0);
}
function accepted(state,material,parts){
 if(!complete(parts))return false;
 const first=parts[0],cards=parts.flatMap(j=>j.result.cards),snapshot=material.knowledge;
 if(new Set(cards.map(c=>c.id)).size!==cards.length)return false;
 if(snapshot?.topic===material.topic&&snapshot.analysisKey===first.analysisKey&&snapshot.materialVersion===first.materialVersion&&snapshot.sourceHash===first.sourceHash&&snapshot.cards?.length===cards.length){
  const recorded=new Map(snapshot.cards.map(c=>[c.id,hash(c)]));
  if(recorded.size===cards.length&&cards.every(c=>recorded.get(c.id)===hash(c)))return true;
 }
 return cards.every(c=>{const review=state.galaxy?.nodeReviews?.[c.id];return review?.status==='adopted'&&review.contentHash===hash(c);});
}
function previousAccepted(state,material){
 const groups=new Map();
 for(const job of state.jobs){
  if(job.kind!=='knowledge'||job.synthesisBatch||job.materialId!==material.id||job.topic!==material.topic||!job.analysisKey||!job.sourceHash||!Number.isSafeInteger(job.materialVersion)||job.materialVersion<1||job.materialVersion>material.version)continue;
  if(!groups.has(job.analysisKey))groups.set(job.analysisKey,new Map());
  groups.get(job.analysisKey).set(job.part,job);
 }
 const candidates=[...groups.values()].map(group=>[...group.values()].sort((a,b)=>a.part-b.part)).reverse().filter(parts=>accepted(state,material,parts));
 return candidates.find(parts=>parts[0].analysisKey===material.knowledge?.analysisKey)||candidates[0]||[];
}
function organization(state,material,parts,isCurrent){
 if(isCurrent)return null;
 const manual=require('./organization-review.cjs').historical(state,material,parts);if(manual)return manual.plan;
 if(parts[0]?.consolidation)return parts[0].result.organization||null;
 const saved=state.galaxy?.organizations?.[material.id],job=state.jobs.find(j=>j.id===saved?.jobId),first=parts[0];
 return saved&&job&&first&&job.materialId===material.id&&job.topic===material.topic&&job.analysisKey===first.analysisKey&&job.sourceHash===first.sourceHash&&job.materialVersion===first.materialVersion? saved:null;
}
function select(state,material,currentParts){
 const currentComplete=complete(currentParts),prior=currentComplete?[]:previousAccepted(state,material),parts=prior.length?prior:currentParts,first=parts[0];
 const needsSync=!!first&&(first.materialVersion!==material.version||first.sourceHash!==material.hash);
 return {parts,organization:organization(state,material,parts,!prior.length),currentAnalysisStatus:currentParts.length?(currentComplete?'complete':'pending'):'none',analysisComplete:complete(parts),needsSync,sourceStatus:needsSync?'outdated':'current',sourceVersion:first?.materialVersion??null,sourceHash:first?.sourceHash??null,currentSourceVersion:material.version};
}
module.exports={complete,accepted,previousAccepted,select};
