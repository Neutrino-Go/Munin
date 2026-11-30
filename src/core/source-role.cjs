'use strict';
// A conservative structural profile of actual indexed/sent source, never of
// model-written card prose or a filename. Unknown prose keeps the learning path.
const D=require('./domain.cjs');
const VERSION='source-role-structure-v1';
const normalize=value=>String(value||'').normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
const heading=value=>normalize(String(value||'').replace(/^\s*(?:\d+[-_.、\s]+|[一二三四五六七八九十]+[、.．])\s*/u,''));
const HEADERS=[new Set(['术语','缩写','缩略语','名词','术语缩写','缩写术语']),new Set(['英文','全称','英文全称','英文名称']),new Set(['含义','定义','解释','中文含义','释义']),new Set(['出处','来源','参考出处','来源章节','关联原文'])];
const LOOKUP_DECLARATION=/^(?:「[^」\r\n]{1,80}」分支全部学习资料的)?(?:统一)?(?:词条|术语|缩略语)(?:索引|速查表)\s*(?:[·，,:：]\s*)?共\s*\d+\s*条[。．.]?$/u;
function originParts(state,material){
 const latest=require('./galaxy.cjs').latestParts(state,material),roots=new Map(),seen=new Set(),visiting=new Set();
 function walk(job){
  if(!job||visiting.has(job.id))return false;if(seen.has(job.id))return true;
  if(job.kind!=='knowledge'||job.materialId!==material.id||job.materialVersion!==material.version||job.sourceHash!==material.hash||job.topic!==material.topic)return false;
  visiting.add(job.id);let valid=true;
  if(job.consolidation||job.synthesisBatch)valid=!!job.sourceJobIds?.length&&job.sourceJobIds.every(id=>walk(state.jobs.find(j=>j.id===id)));
  else roots.set(job.id,job);
  visiting.delete(job.id);if(valid)seen.add(job.id);return valid;
 }
 if(!latest.length||!latest.every(walk))return [];
 const parts=[...roots.values()].sort((a,b)=>a.part-b.part),first=parts[0];
 if(!first||parts.length!==first.parts||parts.some((p,index)=>p.status!=='succeeded'||p.part!==index||p.parts!==parts.length||p.analysisKey!==first.analysisKey||!Array.isArray(p.sourceParagraphs)))return [];
 return parts;
}
function profile({material,paragraphs,outline=[],sourceJobIds=[],analysisKey=''}){
 const titles=new Set(outline.map(value=>heading(typeof value==='string'?value:value?.title)).filter(Boolean)),tables=new Map(),unknown=[],structural=[],declarations=[];
 const ordered=[...(paragraphs||[])].sort((a,b)=>(a.index??0)-(b.index??0));
 let visual=false,collision=false;const original=new Map();
 for(const p of ordered){
  const index=p.originalIndex??p.paragraphIndex??p.index,key=p.chapterId+':'+index,text=String(p.text||'');
  if(original.has(key)){if(D.hash(original.get(key))!==D.hash(p))collision=true;continue;}original.set(key,p);
  if(p.figures?.length||p.math?.length||p.omml?.length)visual=true;
  const table=p.table;
  if(table){const id=table.id??table.table;if(typeof id!=='string'||!Number.isSafeInteger(table.row)||!Number.isSafeInteger(table.col)){unknown.push({chapterId:p.chapterId,paragraphIndex:index,reason:'invalid-table-position'});continue;}
   const tableKey=p.chapterId+'|'+id;if(!tables.has(tableKey))tables.set(tableKey,{key:tableKey,headers:new Map(),rows:new Map(),paragraphs:[]});const record=tables.get(tableKey);record.paragraphs.push({chapterId:p.chapterId,paragraphIndex:index,textHash:D.hash(text)});
   if(table.header&&table.row===0){if(record.headers.has(table.col)&&record.headers.get(table.col)!==normalize(text))collision=true;record.headers.set(table.col,normalize(text));}
   else if(!table.header){if(!record.rows.has(table.row))record.rows.set(table.row,new Set());record.rows.get(table.row).add(table.col);}
   if(text.length>1200||p.figures?.length)unknown.push({chapterId:p.chapterId,paragraphIndex:index,reason:'extended-or-visual-table-content'});
   continue;
  }
  if(!text.trim()||p.role==='document-instruction'){structural.push({chapterId:p.chapterId,paragraphIndex:index,role:'document-instruction-or-empty'});continue;}
  const normalized=heading(text),withoutCount=heading(text.replace(/[（(]\s*\d+\s*条\s*[）)]\s*$/u,''));
  let role=null;
  if(titles.has(normalized)||titles.has(withoutCount))role='heading-or-outline';
  else if(/^本节\s*\d+\s*条[。.．]?$/u.test(text.trim()))role='lookup-count';
  else if(text.length<=240&&LOOKUP_DECLARATION.test(text.normalize('NFKC').trim())){role='explicit-lookup-declaration';declarations.push({chapterId:p.chapterId,paragraphIndex:index,textHash:D.hash(text)});}
  if(role)structural.push({chapterId:p.chapterId,paragraphIndex:index,role});
  else unknown.push({chapterId:p.chapterId,paragraphIndex:index,reason:'unclassified-body',textHash:D.hash(text),preview:text.slice(0,180)});
 }
 const tableProfiles=[...tables.values()].map(table=>{const headers=[...table.headers].sort((a,b)=>a[0]-b[0]),recognized=headers.length===4&&headers.every(([col,text])=>col>=0&&col<4&&HEADERS[col].has(text)),rows=[...table.rows.values()];return {key:table.key,headers:headers.map(([column,value])=>({column,value})),bodyRows:rows.length,lookupSchema:recognized&&rows.length>0&&rows.every(cols=>cols.has(0)&&cols.has(2)&&[...cols].every(col=>col>=0&&col<4)),paragraphs:table.paragraphs};});
 const pure=ordered.length>0&&!collision&&!visual&&unknown.length===0&&tableProfiles.length>0&&tableProfiles.every(t=>t.lookupSchema);
 const value={policyVersion:VERSION,role:pure?'pure-reference':unknown.some(x=>x.reason==='unclassified-body')?'mixed':'unknown',binding:{materialId:material.id,materialVersion:material.version,sourceHash:material.hash,topic:material.topic,analysisKey,sourceJobIds,sourceParagraphsHash:D.hash(ordered)},counts:{paragraphs:ordered.length,tables:tableProfiles.length,lookupTables:tableProfiles.filter(t=>t.lookupSchema).length,lookupRows:tableProfiles.filter(t=>t.lookupSchema).reduce((n,t)=>n+t.bodyRows,0),structuralParagraphs:structural.length,unclassifiedParagraphs:unknown.length},tables:tableProfiles,structuralParagraphs:structural,lookupDeclarations:declarations,unclassified:unknown,hasVisualContent:visual,conflictingParagraphs:collision};
 return {...value,profileHash:D.hash(value)};
}
function forMaterial(state,material){
 const parts=originParts(state,material);
 return profile({material,paragraphs:parts.flatMap(p=>p.sourceParagraphs),outline:material.chapters||[],sourceJobIds:parts.map(p=>p.id),analysisKey:parts[0]?.analysisKey||''});
}
function context(value){return {policyVersion:value.policyVersion,role:value.role,profileHash:value.profileHash,binding:value.binding,counts:value.counts,tables:value.tables.map(t=>({key:t.key,headers:t.headers,bodyRows:t.bodyRows,lookupSchema:t.lookupSchema})),unclassified:value.unclassified.slice(0,24),lookupDeclarations:value.lookupDeclarations,rule:'仅pure-reference可本地派生查阅草案；mixed/unknown不可按文件名、表格比例或字数强制降为查阅。'};}
function localPlan(state,material,cards){
 const value=forMaterial(state,material);if(value.role!=='pure-reference'||!cards?.length)return null;
 return require('./organization-policy.cjs').validatePlan({modules:[],referenceIds:cards.map(c=>c.id),mergeSuggestions:[],splitSuggestions:[],reviewNotes:['实际来源仅含术语四列表、目录/条数及文档操作说明，没有独立教学正文；本地结构校验生成全查阅待审草案，尚未采用，不自动出题。','源角色证据：'+value.profileHash+'；原API回执、知识卡及全部来源保持不变。']},cards);
}
function assertModelPlan(state,material,result){const value=forMaterial(state,material);if(value.role==='pure-reference'&&result.modules?.length)D.fail('SOURCE_ROLE_REVIEW','来源结构为纯术语查阅，API学习模块与源角色不一致。已保留原回执；请在组织审核中采用本地全查阅草案，无需再次调用API。',{profileHash:value.profileHash});}
function assertPaidAllowed(state,job){
 if(job.kind!=='organization'&&!(job.kind==='knowledge'&&(job.consolidation||job.synthesisBatch)))return;
 const material=state.materials.find(m=>m.id===job.materialId);if(!material||material.hash!==job.sourceHash||material.version!==job.materialVersion||material.topic!==job.topic)return;
 const value=forMaterial(state,material);if(value.role!=='pure-reference')return;
 D.fail('SOURCE_ROLE_REVIEW','此来源为纯术语查阅；已拦截额外付费归并。原回执保留，请使用本地全查阅组织草案审核，无需重试API。',{profileHash:value.profileHash,sourceRole:'pure-reference'});
}
function ignoredUnsentConsolidation(state,material,job){
 const guard=job.sourceRoleGuard;
 if(!job.consolidation||job.status!=='blocked'||job.error?.code!=='SOURCE_ROLE_REVIEW'||guard?.kind!=='blocked-unstarted-reference-consolidation'||job.runs?.length||job.usage||job.result||job.rawResult||job.lateResult||!Array.isArray(job.sourceJobIds)||!job.sourceJobIds.length)return false;
 if(['materialId','sourceHash','materialVersion','topic'].some(key=>guard[key]!==job[key])||guard.materialId!==material.id||guard.sourceHash!==material.hash||guard.materialVersion!==material.version||guard.topic!==material.topic)return false;
 const sources=job.sourceJobIds.map(id=>state.jobs.find(j=>j.id===id)).sort((a,b)=>(a?.part??0)-(b?.part??0)),first=sources[0];
 if(!first||sources.length!==first.parts||sources.some((p,i)=>!p||p.kind!=='knowledge'||p.consolidation||p.synthesisBatch||p.status!=='succeeded'||p.part!==i||p.parts!==sources.length||p.analysisKey!==first.analysisKey||p.materialId!==material.id||p.materialVersion!==material.version||p.sourceHash!==material.hash||p.topic!==material.topic))return false;
 const value=profile({material,paragraphs:sources.flatMap(p=>p.sourceParagraphs||[]),outline:material.chapters||[],sourceJobIds:sources.map(p=>p.id),analysisKey:first.analysisKey});
 return value.role==='pure-reference'&&value.profileHash===guard.profileHash;
}
module.exports={VERSION,profile,originParts,forMaterial,context,localPlan,assertModelPlan,assertPaidAllowed,ignoredUnsentConsolidation};
