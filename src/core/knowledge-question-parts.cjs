'use strict';
const D=require('./domain.cjs');
const referenceKey=p=>JSON.stringify([p.chapterId,p.originalIndex]);
const tableKey=p=>JSON.stringify([p.chapterId,p.table.id]);

// A paid/in-flight legacy round keeps its original extraction scopes. Merely
// upgrading the module planner must never create a second full question round.
function legacyRound(parts,jobs,{analysisKey=parts[0]?.analysisKey,materialOnly=false}={}){
 const first=parts[0];if(!first||typeof analysisKey!=='string')return false;
 return jobs.some(job=>job.kind==='knowledgeQuestions'&&!job.questionModule&&job.analysisKey===analysisKey&&['materialId','materialVersion','sourceHash','topic'].every(key=>job[key]===first[key])&&!!job.materialOnly===!!materialOnly);
}
function scope(part,cards,sourceParagraphs,module,index,{remap=false,sourceJobIds}={}){
 const refs=new Set(cards.flatMap(card=>(card.references||[]).map(ref=>referenceKey({chapterId:ref.chapterId,originalIndex:ref.paragraphIndex})))),tables=new Set(sourceParagraphs.filter(p=>refs.has(referenceKey(p))&&p.table).map(tableKey));
 const selected=sourceParagraphs.filter(p=>refs.has(referenceKey(p))||p.table&&tables.has(tableKey(p)));
 return {...part,part:index,questionModule:module.key,...(sourceJobIds?{sourceJobIds}:{}),result:{...part.result,cards},sourceParagraphs:remap?selected.map((p,index)=>({...D.clone(p),index})):selected};
}
function completePlan(parts,organization){
 const ids=parts.flatMap(part=>part.result.cards.map(card=>card.id)),all=new Set(ids),placed=new Set(),keys=new Set();
 if(all.size!==ids.length)D.fail('CONTEXT','出题知识范围含重复词条，请核对当前分析。');
 for(const module of organization.modules){
  if(typeof module.key!=='string'||!module.key||keys.has(module.key)||!Array.isArray(module.memberIds)||!module.memberIds.length)D.fail('REVIEW','出题需要完整且唯一的当前模块方案。');
  keys.add(module.key);
  for(const id of module.memberIds){if(!all.has(id)||placed.has(id))D.fail('REVIEW','出题模块的知识主归属不完整或重复。');placed.add(id);}
 }
 for(const id of organization.referenceIds||[]){if(!all.has(id)||placed.has(id))D.fail('REVIEW','出题查阅归属不完整或重复。');placed.add(id);}
 if(placed.size!==all.size)D.fail('REVIEW','出题模块未覆盖当前全部知识，请重新核对归并方案。');
}
function questionParts(parts,organization,{jobs=[],...options}={}){
 const referenceIds=new Set(organization?.referenceIds||[]);
 if(!organization||!Array.isArray(organization.modules)||legacyRound(parts,jobs,options))return parts.filter(part=>part.result.cards.some(card=>!referenceIds.has(card.id)));
 // Preserve established consolidated scopes and their citation indices. Their
 // historical requests are already keyed by the stable semantic module key.
 if(parts.some(part=>part.consolidation))return parts.flatMap(part=>part.consolidation?organization.modules.map((module,index)=>scope(part,part.result.cards.filter(card=>module.memberIds.includes(card.id)),part.sourceParagraphs,module,index)):part.result.cards.some(card=>!referenceIds.has(card.id))?[part]:[]);
 completePlan(parts,organization);
 if(!organization.modules.length)return [];
 const first=parts[0],binding=['analysisKey','materialId','materialVersion','sourceHash','topic'];
 if(parts.some(part=>binding.some(key=>part[key]!==first[key])))D.fail('CONTEXT','跨块出题只能使用同一分析与来源版本。');
 const cards=parts.flatMap(part=>part.result.cards),paragraphs=parts.flatMap(part=>part.sourceParagraphs),byIndex=new Map();
 for(const p of paragraphs){
  const previous=byIndex.get(p.index);if(previous&&D.hash(previous)!==D.hash(p))D.fail('CONTEXT','分析块的来源编号冲突，不能重新解释引用。');
  byIndex.set(p.index,p);
 }
 const source=[...byIndex.values()].sort((a,b)=>a.index-b.index),available=new Set(source.map(referenceKey));
 for(const card of cards.filter(card=>!referenceIds.has(card.id)))if(!card.references?.length||card.references.some(ref=>!available.has(referenceKey({chapterId:ref.chapterId,originalIndex:ref.paragraphIndex}))))D.fail('CONTEXT','模块知识存在未发送的原文依据，不能按模块出题。');
 return organization.modules.map((module,index)=>{const ids=new Set(module.memberIds);return scope(first,cards.filter(card=>ids.has(card.id)),source,module,index,{remap:true,sourceJobIds:parts.map(part=>part.id)});});
}
module.exports={questionParts,legacyRound};
