'use strict';

const {hash}=require('./domain.cjs');

const glossary='00-半导体术语词典.docx';
const mos='MOS器件'; // a document whose name starts with this (see docFor)
const lithography='光刻工艺.docx';
const metrology='量测与控制.docx';
const furnace='炉管工艺.docx';
const dielectric='介质工艺.docx';
const diffusion='扩散工艺.docx';
const wet='湿法工艺.docx';

function anchor(doc,title,needle,before=0,after=0){
 return {doc,title,needle,before,after};
}

const mandrel=anchor(lithography,'工程代价与边界','BEOL 语境里“MD = 芯轴”');
const polyMaterial=anchor(furnace,'炉管术语速查表','同元素不同晶态',2);
const spcRow=anchor(glossary,'沉积工艺与用途','a-Si 经退火转变为 poly-Si',2,1);
const horizontalFurnace=anchor(furnace,'炉管的结构与运行','卧式炉（Horizontal Furnace）',0,3);

const missing=[
 {
  term:'MD',topic:lithography,context:'BEOL 侧墙图形化',zhName:'芯轴',
  meaning:'此处 MD 指侧墙图形化的临时芯轴。选择性去除芯轴后，保留的侧墙可作掩模。',
  source:mandrel,support:[anchor(glossary,'光刻','侧墙图形化中的临时骨架',2,1)]
 },
 {
  term:'Poly',topic:furnace,context:'炉管成膜材料',zhName:'多晶硅',fullName:'Polysilicon',
  meaning:'这里 Poly 指多晶硅，即有晶粒的硅。Poly-Si 与非晶硅（a-Si）是同一元素的不同晶态。',
  source:polyMaterial,support:[anchor(glossary,'沉积工艺与用途','Polysilicon / Poly-Si',1,1)]
 },
 {
  term:'HF',topic:wet,context:'湿法清洗',zhName:'氢氟酸',
  meaning:'在此湿洗语境，HF 指氢氟酸体系，DHF 指稀释后的氢氟酸，用于去除自然氧化层。',
  source:anchor(wet,'湿洗用的化学品各管一件事','去自然氧化层；处理后的硅表面',2),
  support:[anchor(wet,'','HF : H2O = 1:100',1,1)]
 },
 {
  term:'HF',topic:furnace,context:'炉管设备',zhName:'卧式炉',fullName:'Horizontal Furnace',
  meaning:'卧式炉采用水平石英管和水平晶舟，与立式炉管（VF）相对。',
  source:horizontalFurnace,support:[anchor(glossary,'沉积工艺与用途','与卧式炉（HF）相对',2,1)]
 },
 {
  term:'M1',topic:lithography,context:'SADP 侧墙图形化示意',zhName:'第一轮芯轴',
  meaning:'在此 SADP 示意中，M1 是先经光刻形成的第一轮芯轴。沉积并回刻侧墙后，选择性去除 M1，留下侧墙掩模。',
  source:anchor(lithography,'SADP 六步','光刻芯轴 M1：初始节距')
 }
];

// Presentation labels describe the study topic. The source and sense identity stay independent.
const topicsBySense={
 VM:[[mos,'CMOS 反相器'],[metrology,'量测','9d2f0337a7ee28c45958ffde']],
 CVD:[[dielectric,'通用成膜工艺'],[diffusion,'厂内模块','ce06a664a33b2320eceb7f98']],
 VF:[[furnace,'通用炉管设备'],[diffusion,'厂内模块','5e76116664f3a5afc0356c4e']],
 PID:[[dielectric,'栅介质工艺'],[metrology,'设备控制','0811d319cbd836c88171873f']],
 SPC:[[metrology,'量测与过程控制'],[furnace,'炉管退火','2bd819e76aff717b6f4c9b7e']],
 MD:[[mos,'MOL 源漏接触'],[lithography,'BEOL 侧墙图形化']],
 Poly:[[dielectric,'版图层名'],[furnace,'炉管成膜材料']],
 HF:[[wet,'湿法清洗'],[furnace,'炉管设备']]
};

// The MOS document is named differently from library to library: take the one .docx whose name starts with mos.
function docFor(documents,name){
 if(documents.has(name)||name!==mos)return documents.get(name);
 const found=[...documents.keys()].filter(title=>title.startsWith(mos)&&title.endsWith('.docx'));
 return found.length===1?documents.get(found[0]):undefined;
}

function locate(documents,spec){
 const doc=docFor(documents,spec.doc);
 if(!doc)return null;
 const hits=doc.chapters.flatMap(chapter=>{
  if(spec.title&&!chapter.title.includes(spec.title))return [];
  return chapter.paragraphs.flatMap((p,i)=>{
   if(p.role==='document-instruction'||!p.text?.includes(spec.needle))return [];
   const span=chapter.paragraphs.slice(Math.max(i-spec.before,0),i+spec.after+1);
   if(span.some(paragraph=>paragraph.role==='document-instruction'))return [];
   return [{chapter,span}];
  });
 });
 if(hits.length!==1)return null;
 const {chapter,span}=hits[0],{material}=doc;
 const paragraphIndexes=span.map(paragraph=>paragraph.index);
 return {materialId:material.id,chapterId:chapter.id,paragraphIndex:paragraphIndexes[0],paragraphIndexes,
  version:material.version,materialVersion:material.version,sourceHash:material.hash,label:chapter.title};
}

function addSource(sense,source){
 if(!sense?.source||!source)return;
 if([sense.source,...(sense.sources||[])].some(ref=>ref.materialId===source.materialId&&ref.chapterId===source.chapterId&&ref.paragraphIndex===source.paragraphIndex))return;
 (sense.sources||=[]).push(source);
}

function apply(terms,documents){
 const byTerm=new Map(terms.map(term=>[term.term,term]));
 for(const draft of missing){
  const source=locate(documents,draft.source);
  const support=(draft.support||[]).map(spec=>locate(documents,spec));
  if(!source||support.some(ref=>!ref))continue;
  const material=docFor(documents,draft.source.doc).material;
  const sense={fullName:draft.fullName||'',zhName:draft.zhName,zhFullName:draft.zhName,meaning:draft.meaning,source,
   sources:support,category:draft.context,documentTitle:material.name,topic:material.topic,context:draft.context};
  const existing=byTerm.get(draft.term);
  if(existing){
   (existing.senses||=[]).push(sense);
   if(draft.term==='MD'||draft.term==='Poly')existing.keepPrimaryCardId=true;
   continue;
  }
  const term={...sense,term:draft.term,id:'term-'+hash({term:draft.term.toLowerCase()}).slice(0,24),aliases:[]};
  terms.push(term);
  byTerm.set(draft.term,term);
 }
 const poly=byTerm.get('Poly');
 if(poly?.senses?.some(sense=>sense.context==='炉管成膜材料')){
  poly.fullName='';
  poly.zhName=poly.zhFullName='版图栅极线';
  poly.meaning='在版图中，Poly 层指栅极线。先进节点的这层图形可对应伪栅，替换金属栅后，最终栅极材料需按实际工艺确认。';
  addSource(poly,locate(documents,anchor(dielectric,'','POLY（伪栅层）')));
 }
 const spc=byTerm.get('SPC')?.senses?.find(sense=>sense.fullName==='Solid Phase Crystallization');
 const repeat=byTerm.get('固相结晶 SPC');
 const glossaryRow=locate(documents,spcRow);
 if(spc&&repeat&&glossaryRow&&repeat.fullName===spc.fullName){
  addSource(spc,glossaryRow);
  spc.studyAliases=['固相结晶 SPC'];
  terms.splice(terms.indexOf(repeat),1);
 }
 addSource(byTerm.get('MD'),locate(documents,anchor(mos,'待核对的工序名称序列','MD（Metal over Diffusion）指连接源漏有源区的金属接触')));
 // Both equipment meanings in the word list are supported by the full chapter in the originating topic.
 addSource(byTerm.get('VF'),locate(documents,horizontalFurnace));
 for(const term of terms){
  const senses=[term,...(term.senses||[])];
  if(senses.length<2)continue;
  const relevant=topicsBySense[term.term];
  if(!relevant||relevant.length!==senses.length)continue;
  senses.forEach((sense,index)=>{
   const [documentTitle,context,priorSenseId]=relevant[index];
   sense.studyTopic=docFor(documents,documentTitle)?.material.topic||sense.topic;
   sense.studyPromptContext=context;
   sense.studySourceLabel=[sense.documentTitle.replace(/\.docx$/iu,''),sense.source.label].filter(Boolean).join(' · ');
   if(priorSenseId)sense.priorQuestionSenseId=priorSenseId;
  });
 }
 return terms;
}

module.exports={apply};
