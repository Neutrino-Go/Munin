'use strict';
// Curated reconstructions of two text diagrams in the current Word source.
// Imported documents never supply executable SVG or a free-form diagram model.
const D=require('./domain.cjs');
const specs={
 'anneal-effects':{
  code:'SEM-Q000054',label:'退火三种效果',chapterTitle:'一张图看懂三种退火效果',
  legacyChapterId:'chapter-373',legacyStart:374,length:9,
  textHash:'55fbdf02cdd98aec51e25b115f6f729e6c4bc2a1874ae7e915435880d3ec7e78'
 },
 'gate-stack':{
  code:'SEM-Q000076',label:'高κ栅介质层序',chapterTitle:'① 高 k 栅介质堆栈（最重要的应用）',
  legacyChapterId:'chapter-577',legacyStart:578,length:13,
  textHash:'46dfee40ce74bfd8f45bcf951dbcbfb342d3b72a2ec8ac472d7bced459b80631'
 },
};
const digest=q=>D.hash({code:q.code,type:q.type,title:q.title,options:q.options,parameters:q.parameters});
function source(service,m,view){
 const spec=Object.hasOwn(specs,view.diagramId)?specs[view.diagramId]:null;
 if(!spec)D.fail('MATERIAL_SCHEMA','未审核的示意图');
 const {chapterId}=view;
 const indexes=view.paragraphIndexes===undefined&&chapterId===spec.legacyChapterId
  ? Array.from({length:spec.length},(_,i)=>spec.legacyStart+i) : view.paragraphIndexes;
 if(typeof chapterId!=='string'||!Array.isArray(indexes)||indexes.length!==spec.length||
    indexes.some((index,i)=>!Number.isSafeInteger(index)||index<0||index!==indexes[0]+i)){
  D.fail('MATERIAL_SCHEMA','示意图的原文段落绑定无效');
 }
 const section=service.store.getSection(m.id,m.version,chapterId);
 const paragraphs=(section?.paragraphs||[]).filter(p=>p.index>=indexes[0]&&p.index<=indexes.at(-1));
 // Bookmarks may move when earlier paragraphs change. The redraw only remains
 // valid if all of the originally reviewed source lines are still present.
 if(section?.title!==spec.chapterTitle||paragraphs.length!==spec.length||
    paragraphs.some((p,i)=>p.index!==indexes[i]||p.figures?.length)||
    D.hash(paragraphs.map(p=>p.text))!==spec.textHash){
  D.fail('FILE_CHANGED','重绘示意图的原文结构已变化，需重新审核');
 }
 return {spec,paragraphs};
}
function validate(service,m,view,q){
 const {spec,paragraphs}=source(service,m,view);
 if(q.code!==spec.code)D.fail('MATERIAL_SCHEMA','此示意图未绑定到该题及原文章节');
 if(view.questionDigest&&view.questionDigest!==digest(q))D.fail('MATERIAL_SCHEMA','题目已修改，需重新核对示意图的防泄题视图');
 return {version:1,kind:'diagram',diagramId:view.diagramId,chapterId:view.chapterId,paragraphIndexes:paragraphs.map(p=>p.index),sourceHash:m.hash,materialVersion:m.version,questionDigest:digest(q)};
}
function projection(service,m,q,reveal){
 const v=validate(service,m,q.materialView,q),{spec,paragraphs}=source(service,m,v);
 return {kind:'diagram',diagramId:v.diagramId,title:reveal?'原文示意图与依据':'本题示意图',caption:m.name+' · '+spec.label+'（按原文重绘，非实际比例）',revealed:reveal,paragraphs:reveal?paragraphs:[]};
}
module.exports={validate,projection};
