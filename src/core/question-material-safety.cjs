'use strict';
const D=require('./domain.cjs'),Dependency=require('./material-dependency.cjs');
const norm=value=>String(value||'').normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu,'').toLowerCase();
const labelPattern=/表\s*[A-Z]?\s*[-.]?\s*\d+(?:\s*[-.]\s*\d+)*/gi;
const label=value=>String(value||'').match(labelPattern)?.[0]||'';
function assertRelevant(service,m,q,table,columns,mode){
 const refs=new Set(table.paragraphs.map(p=>p.index));
 const explicit=label(table.label),requested=Dependency.visible(q).flatMap(text=>text.match(labelPattern)||[]),named=!!explicit&&requested.some(value=>norm(value)===norm(explicit)),state=service.read();
 // A named table is a hard source constraint. A broad card may cite several
 // tables, and a chapter may contain unrelated tables; neither can repair a
 // different explicit number. Check before rewriting the student's question.
 if(requested.length&&(!explicit||requested.some(value=>norm(value)!==norm(explicit))))D.fail('MATERIAL_IRRELEVANT','题目明确引用的表号与所选材料不一致；同章或关联知识不能替代指定表格。');
 const linked=(state.jobs?.length?require('./galaxy.cjs').latestParts(state,m):[]).some(job=>job.status==='succeeded'&&job.result?.cards?.some(card=>q.knowledgeNodeIds?.includes(card.id)&&card.references?.some(ref=>ref.chapterId===table.chapterId&&refs.has(ref.paragraphIndex))));
 if(q.anchorId&&q.anchorId!==table.chapterId&&!named&&!linked)D.fail('MATERIAL_IRRELEVANT','材料表格不属于本题来源章节，且没有明确表号或关联知识依据，请移除无关材料或补充准确来源。');
 const first=Math.min(...table.paragraphs.map(p=>p.table.col));if(mode==='inference'&&columns.every(column=>column===first))D.fail('MATERIAL_IRRELEVANT','推理题材料只剩对象名称列，没有实际推理条件；请使用有关材料或改成自足记忆题。');
 return {named:!!named,linked};
}
const atoms=value=>[...new Set((String(value||'').normalize('NFKC').match(/[A-Za-z][A-Za-z0-9-]{1,}/g)||[]).map(s=>s.toLowerCase()).filter(s=>!['the','and','for','from','with','into','that','this','are','not','can','only'].includes(s)))];
const fragments=value=>String(value||'').split(/[，,；;。\n:：()（）]/).map(s=>norm(s.replace(/^\s*\d+\s*[.、)）]\s*/,''))).filter(s=>s.length>=3).slice(0,200);
function assertNoLeak(q,table,columns){
 const cells=table.paragraphs.filter(p=>!p.table.covered&&p.table.row!==0&&columns.includes(p.table.col)).map(p=>String(p.text||'').slice(0,10000)),stem=norm(q.title),options=(q.options||[]).map(option=>option.text||''),targets=[...options,...(q.rubric?[q.rubric]:[]),...(q.fullName?[q.fullName]:[]),...(q.type==='判断'?[q.title]:[])];
 const pieces=targets.flatMap(fragments),targetAtoms=targets.map(atoms);
 for(const cell of cells){
  const value=norm(cell);if(value.length<3)continue;
  // An object already named in the stem is context, rather than an answer.
  // Mechanism names in the first column are not automatically safe context.
  const context=stem.includes(value)&&q.type!=='判断';
  if(!context&&pieces.some(piece=>piece.length>=3&&(piece.includes(value)||value.includes(piece))))D.fail('MATERIAL_LEAK','题前可见材料包含选项事实或评分点，首列机制名称也须检查，不能直接给出或排除答案。');
  const words=new Set(atoms(cell));if(!context&&targetAtoms.some(target=>target.filter(word=>words.has(word)).length>=2))D.fail('MATERIAL_LEAK','题前可见材料包含可判断选项的多项事实线索，请检查全部选项而非只检查正确答案。');
 }
}
module.exports={label,assertRelevant,assertNoLeak};
