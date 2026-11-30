'use strict';
const D=require('./domain.cjs'),Chunks=require('./knowledge-chunks.cjs'),Policy=require('./knowledge-policy.cjs');
const VERSION='reviewed-contiguous-extraction-reuse-v1';
const receiptHash=jobs=>D.hash(jobs.map(job=>[job.id,D.hash(job.result?.cards),D.hash(job.sourceParagraphs)]));
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const anchor=p=>p.chapterId+':'+p.originalIndex;
const sentShape=p=>D.hash({text:p.text,table:p.table||null,figures:(p.figures||[]).map(({assetId,caption})=>({assetId,caption}))});

function signature(paragraph,section){
 const original=section?.paragraphs.find(p=>p.index===paragraph.originalIndex);
 if(!original||original.role==='document-instruction')D.fail('REVIEW','旧分析段落缺少有效的原索引依据。');
 return D.hash({title:section.title,role:original.role||'',text:paragraph.text,table:paragraph.table?{row:paragraph.table.row,col:paragraph.table.col,header:paragraph.table.header}:null,figures:(paragraph.figures||[]).map(({assetId,caption})=>({assetId,caption}))});
}
function tableShape(previous,current){
 const forward=new Map(),reverse=new Map();
 for(let index=0;index<previous.length;index++){
  if(!previous[index].table)continue;
  const oldId=previous[index].chapterId+':'+previous[index].table.id,nextId=current[index].chapterId+':'+current[index].table.id;
  if(forward.has(oldId)&&forward.get(oldId)!==nextId||reverse.has(nextId)&&reverse.get(nextId)!==oldId)return false;
  forward.set(oldId,nextId);reverse.set(nextId,oldId);
 }
 return true;
}
function paidAncestor(state,job,seen=new Set()){
 if(seen.has(job.id)||seen.size>=20)return false;seen.add(job.id);
 if(job.runs?.some(run=>run.status==='succeeded')&&job.usage)return true;
 const audit=job.extractionReuse,previous=audit&&state.jobs.find(j=>j.id===audit.previousJobId);
 return !!previous&&previous.kind==='knowledge'&&!previous.consolidation&&audit.previousResultHash===D.hash(previous.result?.cards)&&paidAncestor(state,previous,seen);
}
function prepare(service,material,paragraphs,input){
 const fields=['reviewed','previousVersion','previousHash','currentVersion','currentHash','jobIds','expectedJobsHash'];
 if(!plain(input)||Object.keys(input).some(key=>!fields.includes(key))||input.reviewed!==true||!Number.isSafeInteger(input.previousVersion)||input.previousVersion<1||input.previousVersion>=material.version||input.currentVersion!==material.version||input.currentHash!==material.hash||!/^[a-f0-9]{64}$/.test(input.previousHash||'')||!/^[a-f0-9]{64}$/.test(input.expectedJobsHash||'')||!Array.isArray(input.jobIds)||!input.jobIds.length||input.jobIds.length>100||new Set(input.jobIds).size!==input.jobIds.length)D.fail('VALIDATION','增量复用须明确审核旧新版本、来源哈希与完整的原分析集合。');
 const state=service.read(),jobs=input.jobIds.map(id=>state.jobs.find(job=>job.id===id)).sort((a,b)=>(a?.part??0)-(b?.part??0));
 if(jobs.some((job,index)=>!job||job.kind!=='knowledge'||job.consolidation||job.synthesisBatch||job.materialId!==material.id||job.materialVersion!==input.previousVersion||job.sourceHash!==input.previousHash||job.topic!==material.topic||job.status!=='succeeded'||job.part!==index||job.parts!==jobs.length||job.analysisKey!==jobs[0].analysisKey||!Array.isArray(job.sourceParagraphs)||!job.sourceParagraphs.length||!Array.isArray(job.result?.cards)||!job.result.cards.length||job.result.rejectedCards?.length||!paidAncestor(state,job))||receiptHash(jobs)!==input.expectedJobsHash)D.fail('CONFLICT','原分析回执、来源或完整块集合已变化，不复用其他任务。');
 const sections=new Map(),section=(version,id)=>{const key=version+':'+id;if(!sections.has(key))sections.set(key,service.store.getSection(material.id,version,id));return sections.get(key);};
 const currentSignatures=paragraphs.map(p=>signature(p,section(material.version,p.chapterId))),starts=new Map();
 currentSignatures.forEach((hash,index)=>{if(!starts.has(hash))starts.set(hash,[]);starts.get(hash).push(index);});
 const matches=[];
 for(const job of jobs){
  let request;try{request=JSON.parse(job.request.prompt);}catch{D.fail('REVIEW','旧提取回执缺少可验证的发送范围。');}
  if(request.policyVersion!==Policy.VERSION||request.corpusPolicyVersion!==require('./corpus-policy.cjs').VERSION||request.source?.title!==material.name)D.fail('REVIEW','提取规则或资料标题变化，原回执需重新审核。');
  const sent=new Map((request.source.paragraphs||[]).map(p=>[p.index,p]));
  if(job.sourceParagraphs.some(p=>!sent.has(p.index)||sentShape(sent.get(p.index))!==sentShape(p)))D.fail('REVIEW','旧块含未实际发送的文字、表格或图片范围，不能作为完整块复用。');
  const oldSignatures=job.sourceParagraphs.map(p=>signature(p,section(input.previousVersion,p.chapterId)));
  const images=new Set(job.imageManifest?.map(image=>image.assetId)||[]);
  if(job.sourceParagraphs.some(p=>p.figures?.some(image=>!images.has(image.assetId))))continue;
  const candidates=(starts.get(oldSignatures[0])||[]).filter(start=>start+oldSignatures.length<=paragraphs.length&&oldSignatures.every((hash,index)=>hash===currentSignatures[start+index])&&tableShape(job.sourceParagraphs,paragraphs.slice(start,start+oldSignatures.length)));
  if(candidates.length===1)matches.push({start:candidates[0],end:candidates[0]+oldSignatures.length,previous:job});
 }
 const unique=matches.filter(a=>!matches.some(b=>a!==b&&a.start<b.end&&b.start<a.end)).sort((a,b)=>a.start-b.start),blocks=[];
 let offset=0;
 for(const match of unique){for(const sourceParagraphs of Chunks.chunks(paragraphs.slice(offset,match.start)))blocks.push({sourceParagraphs});blocks.push({...match,sourceParagraphs:paragraphs.slice(match.start,match.end)});offset=match.end;}
 for(const sourceParagraphs of Chunks.chunks(paragraphs.slice(offset)))blocks.push({sourceParagraphs});
 if(blocks.flatMap(block=>block.sourceParagraphs).length!==paragraphs.length)D.fail('INTEGRITY','增量分析没有完整覆盖当前原文。');
 return {blocks,input:D.clone(input),previousJobs:jobs};
}
function apply(service,state,job,match,review){
 const previous=state.jobs.find(candidate=>candidate.id===match.previous.id);
 if(!previous||D.hash(previous)!==D.hash(match.previous))D.fail('CONFLICT','旧回执刚刚变化，未继续复用。');
 const map=new Map();previous.sourceParagraphs.forEach((p,index)=>{const next=job.sourceParagraphs[index],key=anchor(p);if(map.has(key)&&anchor(map.get(key))!==anchor(next))D.fail('REVIEW','拆分段落存在歧义，不能重映射原文依据。');map.set(key,next);});
 const output={summary:previous.result.summary,cards:previous.result.cards.map(card=>({group:card.group,title:card.title,...(card.displayTitle?{displayTitle:card.displayTitle}:{}),conclusion:card.conclusion,details:card.details,caution:card.caution,paragraphs:card.references.map(ref=>{const next=map.get(ref.chapterId+':'+ref.paragraphIndex);if(!next)D.fail('REVIEW','旧卡引用不属于已匹配的原文范围。');return next.index;})})),questions:[]};
 const K=require('./knowledge.cjs'),result=K.validate(service,job,output);
 if(result.rejectedCards?.length)D.fail('REVIEW','重映射的卡片未全部通过当前来源规则。');
 delete result.questions;
 job.status='succeeded';job.result=result;job.reusedFromJobId=previous.id;
 job.extractionReuse={policyVersion:VERSION,previousJobId:previous.id,previousVersion:review.previousVersion,previousHash:review.previousHash,currentVersion:review.currentVersion,currentHash:review.currentHash,previousResultHash:D.hash(previous.result.cards),expectedJobsHash:review.expectedJobsHash,reviewedAt:D.now(),paragraphMap:previous.sourceParagraphs.map((p,index)=>({previousIndex:p.index,index:job.sourceParagraphs[index].index,chapterId:job.sourceParagraphs[index].chapterId,paragraphIndex:job.sourceParagraphs[index].originalIndex}))};
 if(previous.imageManifest?.length)job.imageManifest=previous.imageManifest.map(image=>({...D.clone(image),paragraphs:image.paragraphs.map(ref=>{const next=map.get(ref.chapterId+':'+ref.paragraphIndex);if(!next)D.fail('REVIEW','旧图像引用不属于已匹配范围。');return {index:next.index,chapterId:next.chapterId,paragraphIndex:next.originalIndex};})}));
}
module.exports={VERSION,receiptHash,prepare,apply};
