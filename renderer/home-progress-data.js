// Display-only statistics from the public state. No RPC, storage or mutation.
const TYPES=new Set(['单选','多选','判断','计算','排序','简答','名词解释']);
const SUBJECTIVE=new Set(['简答','名词解释']),DAY=86400000;
const calendar=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
const own=(object,key)=>Object.hasOwn(object||{},key),list=value=>Array.isArray(value)?value:[];
const hasValue=value=>value!==undefined&&value!==null&&value!=='';
const version=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;
const dateKey=milliseconds=>{const parts=Object.fromEntries(calendar.formatToParts(new Date(milliseconds)).map(p=>[p.type,p.value]));return parts.year+'-'+parts.month+'-'+parts.day;};
const blank=()=>({total:0,mastered:0,needsPractice:0,pending:0,unseen:0,reviewed:0,percent:null});
function finish(counts){counts.reviewed=counts.mastered+counts.needsPractice+counts.pending;counts.percent=counts.total?Math.min(counts.reviewed===counts.total?100:99,Math.round(counts.reviewed/counts.total*100)):null;return counts;}

export function homeShanghaiWeek(now=new Date()){
 const milliseconds=+new Date(now);if(!Number.isFinite(milliseconds))throw new RangeError('当前日期无效');
 const today=dateKey(milliseconds),day=Date.parse(today+'T00:00:00Z'),monday=day-(new Date(day).getUTCDay()+6)%7*DAY;
 const dates=Array.from({length:7},(_,i)=>new Date(monday+i*DAY).toISOString().slice(0,10));
 return {timezone:'Asia/Shanghai',start:dates[0],end:dates[6],today,dates};
}

function currentQuestion(q,knowledge,materials,chapters){
 if(!q||q.termStudyId||typeof q.id!=='string'||q.status!=='approved'||!TYPES.has(q.type)||!own(knowledge,q.topic)||q.needsVerification===true||q.needsSync===true)return false;
 if(!q.sourceId)return true; // Source-free, manually reviewed questions remain valid.
 const material=materials.get(q.sourceId);if(!material||material.needsRebind||['missing','needsVerification','outdated'].includes(material.status))return false;
 if(!chapters.get(material.id)?.has(q.anchorId))return false;
 // Legacy approved/manual questions may lack source stamps. Explicit stamps,
 // when present, must match; never credit a known stale source.
 if(hasValue(q.sourceHash)&&q.sourceHash!==material.hash)return false;
 if(hasValue(q.sourceVersion)&&String(q.sourceVersion)!==String(material.version))return false;
 return true;
}
function currentQuestions(state, knowledge, materials){
 const chapters=new Map([...materials.values()].map(material=>[material.id,new Set(list(material.chapters).map(c=>c.id))]));
 return list(state.questions).filter(q=>currentQuestion(q,knowledge,materials,chapters));
}
export function todayReviewTopics(state, progressTopics){
 const knowledge=state.knowledge||{},plan=state.reviewPlan||{},counts=new Map();
 const known=new Set((state.activeTopics||Object.entries(knowledge).map(([id])=>({id}))).map(topic=>topic.id));
 const eligible=new Set(progressTopics
  ?progressTopics.filter(topic=>topic.total>0).map(topic=>topic.topic)
  :currentQuestions(state,knowledge,new Map(list(state.materials).map(item=>[item.id,item]))).map(q=>q.topic));
 for(const q of list(plan.questions))counts.set(q.topic,(counts.get(q.topic)||0)+1);
 return [...new Set(list(plan.topics))].filter(id=>known.has(id)&&eligible.has(id)&&typeof knowledge[id]==='string'&&counts.has(id))
  .map(id=>({id,title:knowledge[id],count:counts.get(id)}));
}
function sameVersion(current,snapshot){
 if(current.id!==snapshot?.id||snapshot.topic!==undefined&&snapshot.topic!==current.topic)return false;
 const a=version(current.version),b=version(snapshot.version),av=hasValue(current.versionId),bv=hasValue(snapshot.versionId);
 if(av&&bv&&current.versionId!==snapshot.versionId||a!==null&&b!==null&&a!==b)return false;
 return av&&bv||a!==null&&b!==null;
}
function sameSource(current,snapshot,material){
 // Re-approving a question after a source update can retain its question version.
 // Explicit historical source stamps must still describe the current source.
 for(const key of ['sourceId','anchorId'])if(snapshot[key]!==undefined&&String(snapshot[key]||'')!==String(current[key]||''))return false;
 if(hasValue(snapshot.sourceHash)&&snapshot.sourceHash!==(hasValue(current.sourceHash)?current.sourceHash:material?.hash))return false;
 if(hasValue(snapshot.sourceVersion)&&String(snapshot.sourceVersion)!==String(hasValue(current.sourceVersion)?current.sourceVersion:material?.version))return false;
 return true;
}
function boundAttempt(attempt,session,snapshot,current){
 if(!attempt||hasValue(attempt.sessionId)&&attempt.sessionId!==session.id||hasValue(attempt.questionId)&&attempt.questionId!==current.id)return false;
 if(hasValue(attempt.questionVersionId)){
  const number=version(snapshot.version)??version(current.version),expected=hasValue(snapshot.versionId)?snapshot.versionId:hasValue(current.versionId)?current.versionId:number!==null?current.id+'@'+number:null;
  if(expected&&attempt.questionVersionId!==expected)return false;
 }
 return true;
}
export function homeAttemptOutcome(result,type){
 if(!result||typeof result!=='object')return 'unseen';
 if(['pending','needsReview'].includes(result.status))return 'pending';
 if(!SUBJECTIVE.has(type))return result.status==='correct'?'mastered':result.status==='incorrect'?'needsPractice':'unseen';
 if(result.status!=='graded')return 'unseen';
 const points=list(result.points),hasFailed=points.some(p=>p?.achieved===false);
 if(hasFailed||['需补充','不准确'].includes(result.verdict))return 'needsPractice';
 if(result.verdict==='准确'||points.length>0&&points.every(p=>p?.achieved===true))return 'mastered';
 // A historical graded record lacking a usable verdict is not proof of mastery.
 return 'pending';
}
const later=(next,previous)=>!previous||next.at>previous.at||next.at===previous.at&&next.order>=previous.order;

export function homeProgressData(state={}, {now=new Date()}={}){
 const nowMs=+new Date(now),weekCalendar=homeShanghaiWeek(now),knowledge=state.knowledge||{},topics=Object.entries(knowledge).filter(([,title])=>typeof title==='string').map(([topic,title])=>({topic,title,...blank(),referenceOnly:false,empty:false})),topicById=new Map(topics.map(t=>[t.topic,t]));
 const materials=new Map(list(state.materials).map(m=>[m.id,m]));
 const questions=new Map(currentQuestions(state,knowledge,materials).filter(q=>topicById.has(q.topic)).map(q=>[q.id,q]));
 const attempts=new Map(list(state.attempts).map(a=>[a.id,a])),latest=new Map(),weekLatest=new Map(),dayEntries=new Map(weekCalendar.dates.map(date=>[date,new Map()])),weekAnswered=new Set();
 let order=0;
 for(const session of list(state.sessions)){
  order++;if(session.status!=='submitted')continue;
  const at=Date.parse(session.submittedAt);if(!Number.isFinite(at)||at>nowMs)continue;
  const day=dateKey(at),daily=dayEntries.get(day);
  for(const snapshot of list(session.questions)){
   const q=questions.get(snapshot.id);if(!q||!sameVersion(q,snapshot)||!sameSource(q,snapshot,materials.get(q.sourceId)))continue;
   const attempt=attempts.get(session.attemptIds?.[q.id]);if(!boundAttempt(attempt,session,snapshot,q))continue;
   const entry={at,order,outcome:homeAttemptOutcome(attempt.result,q.type)};
   if(later(entry,latest.get(q.id)))latest.set(q.id,entry);
   if(daily){
    if(later(entry,weekLatest.get(q.id)))weekLatest.set(q.id,entry);
    if(entry.outcome!=='unseen'){weekAnswered.add(q.id);if(later(entry,daily.get(q.id)))daily.set(q.id,entry);}
   }
  }
 }
 const global=blank();for(const q of questions.values()){const outcome=latest.get(q.id)?.outcome||'unseen',topic=topicById.get(q.topic);global.total++;global[outcome]++;topic.total++;topic[outcome]++;}
 const roles=new Map(topics.map(t=>[t.topic,{nodes:0,main:0,materials:0,lookupMaterials:0}]));
 for(const node of list(state.galaxy?.nodes)){const role=roles.get(node.topic);if(!role||node.needsSync===true)continue;role.nodes++;if(node.referenceOnly!==true)role.main++;}
 for(const material of materials.values()){const role=roles.get(material.topic);if(!role)continue;role.materials++;if(material.referenceOnly===true||material.knowledge?.referenceOnly===true)role.lookupMaterials++;}
 for(const topic of topics){finish(topic);const role=roles.get(topic.topic);topic.referenceOnly=topic.total===0&&(role.nodes>0&&role.main===0||role.nodes===0&&role.materials>0&&role.materials===role.lookupMaterials);topic.empty=topic.total===0&&!topic.referenceOnly;}
 const days=weekCalendar.dates.map((date,index)=>{const result={date,weekday:index+1,isToday:date===weekCalendar.today,reviewed:0,mastered:0,needsPractice:0,pending:0};for(const {outcome}of dayEntries.get(date).values()){result[outcome]++;result.reviewed++;}return result;});
 const week={timezone:weekCalendar.timezone,start:weekCalendar.start,end:weekCalendar.end,today:weekCalendar.today,reviewed:days.reduce((sum,d)=>sum+d.reviewed,0),uniqueReviewed:weekAnswered.size,learnedDays:days.filter(d=>d.reviewed>0).length,needsPractice:0,pending:0,mastered:0,days,elapsedMinutes:null,elapsedBasis:'not-recorded'};
 for(const {outcome}of weekLatest.values())if(outcome!=='unseen')week[outcome]++;
 return {global:finish(global),topics,week};
}
