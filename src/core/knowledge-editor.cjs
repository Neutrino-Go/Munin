'use strict';

const D=require('./domain.cjs');
const Galaxy=require('./galaxy.cjs');
const Labels=require('./knowledge-labels.cjs');
const Manual=require('./manual-knowledge.cjs');

function storedCard(service,state,nodeId){
 const node=Galaxy.mapNodes(state).find(candidate=>candidate.id===nodeId&&!candidate.manual);
 if(!node)D.fail('NOT_FOUND','知识点不存在或已从知识地图删除。');
 if(node.needsSync)D.fail('FILE_CHANGED','这个知识点来自旧版资料，请打开当前版本后编辑。');
 const material=state.materials.find(candidate=>candidate.id===node.materialId);
 const job=node.jobId?state.jobs.find(candidate=>candidate.id===node.jobId):null;
 const card=(job?job.result?.cards:material?.workflowCards)?.find(candidate=>candidate.id===node.id);
 if(!card)D.fail('NOT_FOUND','知识点的原记录已变化，请重新打开。');
 if(job)require('./knowledge.cjs').fresh(service,state,job);
 const rename=node.manualTitle?state.galaxy.mapEdits.points[JSON.stringify(node.id)]:null;
 const expectedHash=rename?D.hash([node.contentHash,rename.title]):node.contentHash;
 return {node,material,job,card,rename,expectedHash};
}

function contentOf(card) {
 return card.content||{
  body:card.body||'', details:card.details||[], caution:card.caution||'',
  sourceDetails:card.sourceDetails||[], sourceCautions:card.sourceCautions||[],
  sources:[], figures:[], demoIds:[], relatedIds:[]
 };
}

// A synthesized card can inherit many source notes. Keep room for those
// original notes when a user adds a body or other supplementary content.
function limits(card){
 const supplements=[card.sourceDetails||[],card.sourceCautions||[]];
 return {
  maxList:Math.max(32,...supplements.map(rows=>rows.length)),
  maxTotal:24000+supplements.flat().reduce((length,note)=>length+String(note).length,0)
 };
}

function firstSource(service,state,node){
 const cache=new Map();
 for(const ref of node.references||[]){
  try{return Manual.selectSource(service,state,{
   materialId:node.materialId,materialVersion:node.materialVersion,sourceHash:node.sourceHash,
   chapterId:ref.chapterId,paragraphIndex:ref.paragraphIndex
  },cache);}
  catch(error){if(!['VALIDATION','NOT_FOUND','FILE_CHANGED'].includes(error.code))throw error;}
 }
 return null;
}

function context(service,input){
 const state=service.read(),{node,card,expectedHash}=storedCard(service,state,input.nodeId);
 return {id:node.id,title:node.title,displayTitle:Labels.visible(node).displayTitle||'',
  conclusion:node.conclusion,topic:node.topic,group:node.group,expectedHash,
  content:contentOf(card),source:firstSource(service,state,node)};
}

function required(value,limit,label){
 if(typeof value!=='string'||!value.trim()||value.length>limit||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)){
  D.fail('VALIDATION',`请填写有效的${label}（最多 ${limit} 字）。`);
 }
 return value.trim();
}

function save(service,state,input){
 const {node,material,job,card,rename,expectedHash}=storedCard(service,state,input.nodeId);
 if(expectedHash!==input.expectedHash)D.fail('CONFLICT','知识点已变化，请重新打开。');
 if(!input.content||typeof input.content!=='object'||Array.isArray(input.content)){
  D.fail('VALIDATION','知识点正文格式无效。');
 }
 const title=required(input.title,120,'标题');
 if(/[\r\n\t]/u.test(title))D.fail('VALIDATION','标题应写在一行内。');
 const conclusion=required(input.conclusion,1200,'结论');
 const displayTitle=input.displayTitle===undefined?Labels.visible(node).displayTitle||'':input.displayTitle;
 const label=Labels.metadata(displayTitle,title,{allowClear:true});
 const previous=contentOf(card);
 const content=Manual.makeContent(service,state,input,{id:card.id,content:previous},limits(card));
 if(title===node.title&&conclusion===card.conclusion&&label.displayTitle===Labels.visible(node).displayTitle&&D.equal(content,previous)){
  return {id:node.id,saved:true,changed:false,expectedHash};
 }
 const snapshot=material.knowledge;
 const linkedSnapshot=job&&snapshot?.analysisKey===job.analysisKey&&snapshot.sourceHash===job.sourceHash&&
  snapshot.materialVersion===job.materialVersion?snapshot.cards?.findIndex(candidate=>candidate.id===card.id&&D.hash(candidate)===node.contentHash):-1;
 const previousCaution=card.caution||'';
 delete card.displayTitle;
 delete card.displayTitleFor;
 Object.assign(card,{title,...label,conclusion,details:content.details,caution:content.caution,content});
 require('./knowledge-conditions.cjs').review(card,previousCaution);
 if(rename)delete rename.title;
 const contentHash=D.hash(card);
 if(job){
  if(linkedSnapshot>=0)snapshot.cards[linkedSnapshot]=D.clone(card);
  if(node.adopted)Galaxy.ensure(state).nodeReviews[card.id]={status:'adopted',contentHash,reviewedAt:D.now()};
 }
 require('./knowledge.cjs').verifyLinkedQuestions(state,card.id);
 return {id:node.id,saved:true,changed:true,expectedHash:contentHash};
}

function validateStored(state){
 const invalid=()=>D.fail('INTEGRITY','备份中的知识点编辑内容无效。');
 function check(cards){
  for(const card of cards||[]){
   if(card?.content!==undefined)Manual.validateContent(card.content,card.content?.sources?.[0]||null,invalid,limits(card));
  }
 }
 for(const job of state.jobs)if(job.kind==='knowledge')check(job.result?.cards);
 for(const material of state.materials)check(material.workflowCards);
}

module.exports={context,save,validateStored};
