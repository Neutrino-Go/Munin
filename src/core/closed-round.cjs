'use strict';
const D=require('./domain.cjs');
const TaskSwitches=require('./task-switches.cjs');
// The lock belongs to the saved round, not the currently visible page. Pausing,
// changing renderer routes, and restarting the app must not reveal its sources.
function current(s){
 const id=Object.hasOwn(s.system,'closedRoundId')?s.system.closedRoundId:s.sessions.filter(x=>['active','paused'].includes(x.status)).at(-1)?.id;
 return s.sessions.find(x=>x.id===id&&['active','paused'].includes(x.status))||null;
}
function enforce(s,action,input){
 const round=current(s);if(!round)return;
 let allowed=action==='state.get'||action==='settings.save';
 if(['session.saveDraft','session.position','session.pause','session.abandon','session.resume','session.submit','session.finish'].includes(action))allowed=input.sessionId===round.id||s.sessions.some(x=>x.id===input.sessionId&&x.status==='submitted');
 if(action==='mark.toggle')allowed=round.questions.some(q=>q.id===input.questionId);
 if(action==='question.material')allowed=input.sessionId===round.id&&round.questions.some(q=>q.id===input.questionId)&&input.reveal!==true;
 if(!allowed)D.fail('ROUND_LOCKED','本轮尚未交卷，来源、答案与解析交卷后开放。请先继续本轮作答。',{sessionId:round.id});
}
const question=q=>Object.fromEntries(['id','code','originalCode','type','topic','title','term','options','parameters','unit','version','versionId','sourceId','sourceVersion','materialView'].filter(k=>Object.hasOwn(q,k)).map(k=>[k,D.clone(q[k])]));
function publicState(s,round){
 const out=D.emptyState();out.revision=s.revision;out.knowledge=D.topicCatalog(s);out.settings=D.clone(s.settings);out.marks=D.clone(s.marks);
 out.assistantModel=require('./assistant.cjs').identity(s);out.closedRound={id:round.id,status:round.status,count:round.questions.length};
 const grading=out.tasks.find(task=>task.id==='grading');
 grading.enabled=TaskSwitches.enabled(s,'grading');
 grading.runMode=s.tasks.find(task=>task.id==='grading')?.runMode||grading.runMode;
 out.sessions=[{id:round.id,mode:round.mode,gradingMode:round.gradingMode,status:round.status,questions:round.questions.map(question),attemptIds:D.clone(round.attemptIds),position:round.position,startedAt:round.startedAt,submittedAt:null}];
 out.attempts=s.attempts.filter(a=>a.sessionId===round.id).map(a=>({id:a.id,sessionId:a.sessionId,questionId:a.questionId,questionVersionId:a.questionVersionId,draft:D.clone(a.draft),draftVersion:a.draftVersion,savedAt:a.savedAt,revisions:[],result:null,gradingJobId:null}));
 out.materials=s.materials.map(m=>({id:m.id,name:m.name,type:m.type,topic:m.topic,status:m.status,version:m.version,chapters:[]}));
 out.reviewPlan={topics:[],questions:[],minutes:0};
 // No historical jobs, source paragraphs, question keys, rubrics, old graded
 // attempts, assistant messages or galaxy conclusions enter the renderer.
 return out;
}
module.exports={current,enforce,publicState,question};
