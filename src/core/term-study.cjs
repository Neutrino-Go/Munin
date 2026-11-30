'use strict';

const {fail,hash}=require('./domain.cjs');
const termQuestions=require('./term-questions.cjs');
const manualGlossary=require('./manual-glossary.cjs');

const versions=new WeakMap();
const intervals=[1,3,7,14,30,60];
const ratings=new Set(['again','hard','good','later']);

const searchText=value=>String(value??'').normalize('NFKC').trim().toLowerCase();

function senseIdentity(term,sense){
 const context=searchText(sense.context);
 // The device meaning was recorded under its Chinese name before the glossary added its English full name.
 const existingName=term==='VM' && sense.zhName==='翻转阈值' ? sense.zhName : '';
 const name=searchText(existingName || sense.fullName || sense.zhName || sense.meaning);
 return JSON.stringify([context,name]);
}

function contextLabel(sense){
 if(sense.context)return sense.context;
 const label=sense.source?.label?.replace(/\s+/gu,' ').trim();
 const document=sense.documentTitle?.replace(/\.(?:docx?|pdf|txt|md)$/iu,'');
 if(label&&!label.startsWith('附录'))return label;
 return [document,label].filter(Boolean).join(' · ') || sense.category;
}

function studyCards(terms,topicNames){
 return terms.flatMap(term=>{
  if(!term.senses?.length)return [term];
  const {senses,...primary}=term;
  const glossarySenses=[primary,...senses];
  const questionSenses=termQuestions.questionSenses(term);
  const identities=glossarySenses.map(sense=>senseIdentity(term.term,sense));
  return glossarySenses.map((sense,index)=>{
   const questionSenseId=questionSenses[index].senseId;
   const identity=identities[index];
   const sharedIdentity=identities.indexOf(identity)!==identities.lastIndexOf(identity);
   const id=index===0&&term.keepPrimaryCardId ? term.id :
    term.id+'-'+hash([identity,sharedIdentity?questionSenseId:null]).slice(0,16);
   const zhFullName=term.term==='VM' && sense.zhFullName==='翻转阈值' ? '翻转电压' : sense.zhFullName;
   const studyTopic=sense.studyTopic||sense.topic;
   return {...sense,id,term:term.term,zhFullName,studyTopic,studyTopicName:topicNames[studyTopic],
    studyContext:sense.studyPromptContext||contextLabel(sense),questionTermId:term.id,questionSenseId};
  });
 });
}

function catalog(service) {
 const materials=service.store.getTermMaterials();
 const topicNames=service.store.readTopicIcons?.().knowledge||{};
 const includeLegacyDemo=service.demo===true;
 const fingerprint=hash({version:includeLegacyDemo?5:4,materials:materials.map(({id,version,hash,topic,name})=>[id,version,hash,topic,name])});
 const prior=versions.get(service.store);
 const topicStamp=hash(topicNames);
 const records=manualGlossary.readStored(service.store);
 const manualStamp=hash(records);
 const reuseSource=prior?.fingerprint===fingerprint&&prior.topicStamp===topicStamp;
 if(reuseSource&&prior.manualStamp===manualStamp)return prior;
 const result=reuseSource?null:require('./term-source.cjs').extract(materials,material=>service.store.getSections(material.id,material.version),{includeLegacyDemo});
 const sourceTerms=result?.terms??prior.sourceTerms;
 const sourceCards=reuseSource?prior.sourceCards:studyCards(sourceTerms,topicNames);
 const terms=[...sourceCards,...manualGlossary.cards(service,records,materials,topicNames)];
 // Questions already track individual senses using the original glossary IDs.
 const current={terms,sourceTerms,sourceCards,skipped:result?.skipped??prior?.skipped,fingerprint,topicStamp,manualStamp,
  byId:new Map(terms.map(term=>[term.id,term]))};
 versions.set(service.store,current);
 return current;
}

function nextReview(previous,rating,now=Date.now()) {
 if(!ratings.has(rating))fail('VALIDATION','请选择词卡熟悉度');
 if(rating==='later')return {...previous,revisitQueuedAt:now};
 const oldLevel=Number.isInteger(previous?.level)?Math.min(intervals.length,Math.max(0,previous.level)):0;
 const level=rating==='again'?0:rating==='hard'?Math.max(0,oldLevel-1):Math.min(oldLevel+1,intervals.length);
 const due=new Date(now);
 if(rating==='again')due.setMinutes(due.getMinutes()+10);
 else due.setDate(due.getDate()+(rating==='hard'?1:intervals[level-1]));
 return {level,dueAt:due.getTime(),reviewedAt:now,...(rating!=='good'&&{revisitQueuedAt:now})};
}

function sync(service,current=catalog(service)){
 if(service.store.readTermStudy().fingerprint===current.fingerprint)return null;
 return service.tx('terms.sync',state=>{
  if(state.termStudyFingerprint===current.fingerprint)return null;
  const result=termQuestions.sync(state,current.sourceTerms);
  state.termStudyFingerprint=current.fingerprint;
  return result;
 });
}

function commands(service) {
 return {
  'terms.list':()=>{
   const current=catalog(service);
   sync(service,current);
   const {progress}=service.store.readTermStudy();
   const links=termQuestions.questionLinks(service.store.readTermQuestionLinkInput(),current.sourceTerms);
   const terms=current.terms.map(term=>{
    const link=term.manual?null:links.get(JSON.stringify([term.questionTermId||term.id,term.questionSenseId||'']));
    const result=link?{...term,questionTermId:link.termId,questionSenseId:link.senseId}:term;
    return result.questionTermId&&result.id!==result.questionTermId&&!current.byId.has(result.questionTermId)&&
     Object.hasOwn(progress,result.questionTermId)?{...result,legacyProgressSaved:true}:result;
   });
   return {terms,progress};
  },
  'terms.rate':input=>{
   const card=catalog(service).byId.get(input.termId);
   if(!card)fail('NOT_FOUND','词条已更新，请重新打开词条页');
   if(card.reviewEnabled===false)fail('VALIDATION','请先把这条词条加入词卡复习');
   if(!ratings.has(input.rating))fail('VALIDATION','请选择词卡熟悉度');
   return service.store.saveTermReview(input,previous=>nextReview(previous,input.rating));
  },
  'terms.undo':input=>{
   if(typeof input.undoKey!=='string'||!input.undoKey||!catalog(service).byId.has(input.termId))fail('VALIDATION','找不到可撤销的词卡记录');
   return service.store.undoTermReview(input);
  },
  'terms.manual.save':input=>service.tx('terms.manual.save',state=>manualGlossary.saveInState(service,state,input),input)
 };
}

function search(service,query){
 const key=searchText(query), tokens=key.split(/\s+/u).filter(Boolean);
 return catalog(service).terms.filter(entry=>{
  const names=searchText([entry.term,entry.fullName,entry.zhName,entry.zhFullName,entry.studyTopicName,entry.studyContext,
   entry.manual?entry.meaning:'', ...(entry.studyAliases||[])].filter(Boolean).join(' '));
  return tokens.every(token=>names.includes(token));
 }).sort((a,b)=>Number(searchText(b.term)===key)-Number(searchText(a.term)===key)).slice(0,20)
 .map(({id,term,fullName,zhName,zhFullName,meaning,studyContext,studyTopicName,studySourceLabel,manual,reviewEnabled})=>
  ({id,term,fullName,zhName:zhFullName || zhName,meaning,studyContext:[studyTopicName,studyContext,studySourceLabel].filter(Boolean).join(' · '),
   ...(manual&&{manual,reviewEnabled})}));
}

module.exports={catalog,commands,nextReview,search,sync};
