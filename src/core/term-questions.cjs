'use strict';

const D = require('./domain.cjs');
const Labels = require('./question-labels.cjs');
const ORIGIN = 'term-study';
const WORK_FIELDS = [
 'type', 'topic', 'title', 'sourceId', 'anchorId', 'sourceVersion', 'sourceHash',
 'sourceParagraphIndex', 'sourceRefs', 'explanation', 'term', 'fullName', 'rubric'
];
const trim = value => typeof value === 'string' ? value.trim() : '';
const nameKey = value => trim(value).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const contentStamp = question => D.hash(WORK_FIELDS.map(field => question[field] ?? null));
const studyKey = (termId, senseId) => JSON.stringify([termId, senseId || '']);
const questionIdFor = entry => 'question-term-' + D.hash(entry.senseId ? studyKey(entry.id,entry.senseId) : entry.id).slice(0,32);

function sourceReference(source, material){
 const version = source?.materialVersion ?? source?.version;
 if(!material || material.status !== 'indexed' || version !== material.version || !material.hash ||
    source.sourceHash !== material.hash || !material.chapters?.some(chapter => chapter.id === source.chapterId)) return null;
 const index = source.paragraphIndex;
 if(!Number.isSafeInteger(index) || index < 0 || source.paragraphIndexes && !Array.isArray(source.paragraphIndexes)) return null;
 const paragraphIndexes = [...new Set([index, ...(source.paragraphIndexes || [])])];
 if(paragraphIndexes.some(value => !Number.isSafeInteger(value) || value < 0)) return null;
 return {
  materialId:material.id, materialVersion:version, sourceHash:material.hash,
  chapterId:source.chapterId, paragraphIndex:index, paragraphIndexes
 };
}

function hasStaleEvidence(question, materials){
 return !Array.isArray(question.sourceRefs) || !question.sourceRefs.length ||
  question.sourceRefs.some(ref => !sourceReference(ref, materials.find(material => material.id === ref?.materialId)));
}

function reviewedEvidence(question, materials){
 if(question.status !== 'approved' || !Array.isArray(question.sourceRefs) || !question.sourceRefs.length) return null;
 if(!Number.isFinite(Date.parse(question.reviewedAt))) return null;
 const refs = question.sourceRefs.map(ref=>{
  const material = materials.get(ref?.materialId);
  if(material?.needsRebind)return null;
  return sourceReference(ref,material);
 });
 if(refs.some(ref=>!ref) || !refs.some(ref=>ref.materialId===question.sourceId &&
   ref.materialVersion===question.sourceVersion && ref.sourceHash===question.sourceHash &&
   ref.chapterId===question.anchorId && ref.paragraphIndexes.includes(question.sourceParagraphIndex))) return null;
 return refs;
}

function reviewedBindings(state, materials){
 const reviewed=new Map();
 for(const question of state.questions){
  if(question.termStudyOrigin!==ORIGIN)continue;
  const refs=reviewedEvidence(question,materials);
  if(refs)reviewed.set(question,refs);
 }
 return reviewed;
}

function termNames(...values){
 const parts=values.flatMap(value=>{
  const text=trim(value).normalize('NFKC');
  return [text,...text.split(/[()/]|\bvs\.?\s*/iu)];
 });
 return new Set(parts.map(nameKey).filter(Boolean));
}

function sourceContains(parent, child){
 return parent.materialId===child.materialId && parent.materialVersion===child.materialVersion &&
  parent.sourceHash===child.sourceHash && parent.chapterId===child.chapterId &&
  child.paragraphIndexes.every(index=>parent.paragraphIndexes.includes(index));
}

function reviewedAliases(entries, existingKeys, reviewed, materials){
 const aliases=new Map();
 const claimed=new Map();
 for(const entry of entries){
  const key=studyKey(entry.id,entry.senseId);
  if(existingKeys.has(key))continue;
  const source=sourceReference(entry.source,materials.get(entry.source?.materialId));
  if(!source)continue;
  const names=termNames(entry.term,entry.fullName);
  const questionId=questionIdFor(entry);
  const matches=[];
  for(const [question,refs] of reviewed){
   // A published question id can outlive its old sense key. In that case an
   // explicit supporting citation can identify the same reviewed source row.
   const related=question.id===questionId && question.termStudyId===entry.id && entry.studyPromptContext
    ? (entry.sources||[]).map(ref=>sourceReference(ref,materials.get(ref.materialId))).filter(Boolean) : [];
   if(!refs.some(ref=>[source,...related].some(candidate=>sourceContains(ref,candidate))))continue;
   const quoted=[...trim(question.title).matchAll(/“([^”]+)”/gu)].at(-1)?.[1];
   const known=termNames(question.term||quoted,question.fullName);
   if([...names].some(name=>known.has(name)))matches.push(question);
  }
  if(matches.length>1){aliases.set(key,null);continue;}
  if(matches.length===1){
   const match=matches[0], earlier=claimed.get(match.id);
   if(earlier){aliases.set(earlier,null);aliases.set(key,null);}
   else{claimed.set(match.id,key);aliases.set(key,match);}
  }
 }
 return aliases;
}

function sourceScope(sense){
 return [sense.source?.materialId, sense.source?.chapterId, trim(sense.context)];
}

function questionSenses(entry){
 const senses = [entry, ...(entry.senses || [])];
 const scopes = senses.map(sense => JSON.stringify(sourceScope(sense)));
 return senses.map((sense,index) => {
  const shared = scopes.filter(scope => scope === scopes[index]).length > 1;
  const senseId = index ? sense.priorQuestionSenseId||D.hash([scopes[index], shared ? sense.source?.paragraphIndex : null]).slice(0, 24) : '';
  const sourceContext = shared ? trim(sense.source?.label) : '';
  const context = senses.length > 1 ? trim(sense.context) || sourceContext || trim(sense.category) : '';
  return {...sense, id:entry.id, term:entry.term, senseId, context};
 });
}

function makeQuestion(state, entry, materials){
 const term = trim(entry.term), meaning = trim(entry.meaning), caution = trim(entry.caution);
 const material = materials.get(entry.source?.materialId);
 const source = sourceReference(entry.source, material);
 if(!term || !meaning || !source || material.workflowDictionaryKey || !D.hasTopic(state.knowledge, material.topic)) return null;
 const originalName = trim(entry.fullName);
 const fullNameSource = entry.fullNameSource && sourceReference(entry.fullNameSource, materials.get(entry.fullNameSource.materialId));
 const zhNameSource = entry.zhNameSource && sourceReference(entry.zhNameSource, materials.get(entry.zhNameSource.materialId));
 const name = !entry.zhNameSource || zhNameSource ? trim(entry.zhName) : '';
 const hasEnglishName = /[a-z]/i.test(originalName) && nameKey(originalName) !== nameKey(term) && (!entry.fullNameSource || !!fullNameSource);
 const sourceRefs = [source];
 const related=(entry.studyPromptContext?entry.sources||[]:[]).map(ref=>sourceReference(ref,materials.get(ref.materialId)));
 for(const supplemental of [hasEnglishName ? fullNameSource : null, name ? zhNameSource : null,...related]){
  if(supplemental && !sourceRefs.some(ref => D.equal(ref,supplemental))) sourceRefs.push(supplemental);
 }
 const alternatives = hasEnglishName && Array.isArray(entry.fullNameAlternatives) ? [...new Set(entry.fullNameAlternatives.map(trim).filter(Boolean))] : [];
 const sourceTitle = trim(material.name).replace(/\.(?:docx?|pdf|txt|md)$/iu, '');
 const promptContext = entry.studyPromptContext||entry.context;
 const contextKey = nameKey(promptContext);
 const context = promptContext && promptContext.length<=40 && contextKey !== nameKey(term) && ![name,originalName].map(nameKey)
  .some(value => value && (contextKey === value || value.length >= 4 && contextKey.includes(value))) ? promptContext : '';
 const termInContext = `${sourceTitle ? `《${sourceTitle}》${context ? `“${context}”语境下` : '中'}的` : ''}“${term}”`;
 const distinctName = nameKey(name) !== nameKey(term) && !/^(?:厂内|通用)定义$/u.test(name) ? name : '';
 const explanation = [distinctName && !meaning.startsWith(distinctName) ? distinctName : '', meaning, caution && !meaning.includes(caution) ? caution : ''].filter(Boolean).join('\n');
 const publicName = /公开(?:资料|文献).*?(?:也称|称为|叫法)/u.test(meaning+' '+caution) ? '公开英文名称' : '英文名称';
 const namePrompt = alternatives.length > 1 ? '任一有原文依据的英文名称' : publicName;
 const nameRubric = alternatives.length > 1 ? `以下英文名称答出任一项即可：${alternatives.join('、')}` : `英文名称：${originalName}`;
 const question = {
  id:questionIdFor(entry),
  type:hasEnglishName ? '名词解释' : '简答',
  topic:D.hasTopic(state.knowledge,entry.studyTopic)?entry.studyTopic:material.topic,
  title:hasEnglishName ? `请写出${termInContext}对应的${namePrompt}，并用中文解释其含义。` : `请用中文解释${termInContext}的含义。`,
  sourceId:material.id, anchorId:source.chapterId, sourceVersion:source.materialVersion,
  sourceHash:source.sourceHash, sourceParagraphIndex:source.paragraphIndex, sourceRefs,
  explanation, rubric:hasEnglishName ? `${nameRubric}\n中文释义：${explanation}` : explanation,
  ...(hasEnglishName ? {term, fullName:originalName} : {}),
  termStudyId:entry.id, termStudyOrigin:ORIGIN, ...(entry.senseId ? {termStudySenseId:entry.senseId} : {})
 };
 const label = Array.from((term + ' · ' + (context || '词条')).replace(/[\r\n<>]/g, ' ')).slice(0,32).join('');
 Labels.assign(question, label);
 question.termStudyStamp = contentStamp(question);
 return D.validateQuestion(question, state.materials, state.knowledge).length ? null : question;
}

function saveVersion(state, question){
 if(!state.questionVersions.some(row => row.id === question.versionId)){
  state.questionVersions.push({id:question.versionId, questionId:question.id, snapshot:D.clone(question)});
 }
}

function nextVersion(state, question, timestamp){
 saveVersion(state, question);
 const version = question.version + 1;
 return {id:question.id, code:question.code, version, versionId:question.id + '@' + version, updatedAt:timestamp};
}

function questionLinks(state,terms){
 const materials=new Map(state.materials.map(material=>[material.id,material]));
 const existingKeys=new Set(state.questions.filter(q=>q.termStudyOrigin===ORIGIN)
  .map(q=>studyKey(q.termStudyId,q.termStudySenseId)));
 const aliases=reviewedAliases(terms.flatMap(questionSenses),existingKeys,reviewedBindings(state,materials),materials);
 return new Map([...aliases].filter(([,question])=>question).map(([key,question])=>[key,{termId:question.termStudyId,senseId:question.termStudySenseId||''}]));
}

function sync(state, terms, {reviewedAt = D.now()} = {}){
 const materials = new Map(state.materials.map(material => [material.id, material]));
 const generated = new Map(state.questions.filter(question => question.termStudyOrigin === ORIGIN)
  .map(question => [studyKey(question.termStudyId,question.termStudySenseId), question]));
 const entries=terms.flatMap(term=>trim(term?.id)?questionSenses(term):D.fail('INTEGRITY','词条需要唯一标识'));
 const reviewed=reviewedBindings(state,materials);
 const aliases=reviewedAliases(entries,generated,reviewed,materials);
 const knownQuestions = new Map(state.questions.map(question => [question.id,question]));
 const seen = new Set(), current = new Set();
 const report = {added:0, updated:0, unchanged:0, needsVerification:0, skipped:0, explanations:0, shortAnswers:0};

 for(const entry of entries){
  const key = studyKey(entry.id,entry.senseId);
  if(seen.has(key)) D.fail('INTEGRITY', '词条释义需要唯一标识');
  seen.add(key);
  const question = makeQuestion(state, entry, materials);
  if(!question){report.skipped++;continue;}
  current.add(key);
  if(aliases.has(key)){
   const alias=aliases.get(key);
   if(alias){current.add(studyKey(alias.termStudyId,alias.termStudySenseId));report.unchanged++;}
   else report.skipped++;
   continue;
  }
  const old = generated.get(key);
  if(!old){
   const collision=knownQuestions.get(question.id);
   if(collision){
    if(collision.termStudyOrigin!==ORIGIN || collision.termStudyId!==question.termStudyId) D.fail('INTEGRITY', '词条题目与已有题目标识冲突');
    // A different sense must not replace a historically identified question.
    report.skipped++;
    continue;
   }
   const versionId = question.id + '@1';
   state.questions.push({...question, code:D.allocateCode(state), version:1, versionId, status:'approved', reviewedAt, updatedAt:reviewedAt});
   knownQuestions.set(question.id,state.questions.at(-1));
   report.added++;
   report[question.type === '名词解释' ? 'explanations' : 'shortAnswers']++;
  } else if(old.status === 'archived' || reviewed.has(old) || old.termStudyStamp === question.termStudyStamp){
   report.unchanged++;
  } else if(contentStamp(old) !== old.termStudyStamp){
   // A hand-edited question keeps its wording and needs a reviewer to reconcile the source.
   if(old.status === 'approved'){
    Object.assign(old, nextVersion(state, old, reviewedAt), {status:'needsVerification', reviewReason:'词条来源已更新，请核对这道手动修改的题目。'});
    report.needsVerification++;
   } else report.unchanged++;
  } else {
   const version = nextVersion(state, old, reviewedAt);
   for(const key of ['term', 'fullName']) if(!Object.hasOwn(question, key)) delete old[key];
   Object.assign(old, question, version, {status:'needsVerification', reviewReason:'词条内容或原文位置已更新，请核对新版答案和出处。'});
   delete old.reviewedAt;
   report.updated++;
   report.needsVerification++;
  }
 }

 for(const [key, question] of generated){
  if(current.has(key) || question.status !== 'approved' || reviewed.has(question)) continue;
  Object.assign(question, nextVersion(state, question, reviewedAt), {status:'needsVerification', reviewReason:'当前词条索引中没有可核对的原文，请重新核对。'});
  report.needsVerification++;
 }
 return report;
}

module.exports = {sync,hasStaleEvidence,questionSenses,questionLinks};
