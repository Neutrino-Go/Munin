'use strict';
const {randomUUID,createHash}=require('node:crypto');
const TYPES=['单选','多选','判断','计算','排序','简答','名词解释'];
// Historical IDs remain readable for old libraries and the optional demonstration library.
const TOPICS={band:'能带与界面物理',mos:'MOS器件',ald:'介质沉积与填充',plasma:'等离子体物理',litho:'光刻与图形化',metrology:'量测与工程判断'};
const TASKS=[['summary','知识树与摘要','text'],['questions','出题与评分标准','text'],['grading','简答与名词解释批阅','text'],['round','本轮讲评','text'],['analysis','资料分析','text'],['assistant','学习助手','text'],['cover','主题封面','image'],['icons','子节点固定图标','local'],['search','联网补充','search']];
const SCHEMA=3;
const DEFAULT_TERMS_PER_ROUND=15;
class AppError extends Error{constructor(code,message,details){super(message);this.code=code;this.details=details;}}
const fail=(code,message,details)=>{throw new AppError(code,message,details);};
const id=prefix=>`${prefix}-${randomUUID()}`,now=()=>new Date().toISOString(),clone=x=>structuredClone(x),hash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest('hex');
const finite=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v));
const positiveInt=v=>finite(v)&&Number.isSafeInteger(Number(v))&&Number(v)>0;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const text=(s,max=200000)=>typeof s==='string'&&s.length<=max;
function dateKey(input=new Date()){const d=new Date(input);return Number.isFinite(+d)?`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`:'';}
function emptyState(){return {schemaVersion:SCHEMA,revision:0,codeSequence:1,questions:[],questionVersions:[],sessions:[],attempts:[],materials:[],connections:[],jobs:[],backups:[],batches:[],proposals:[],roots:[],marks:[],covers:[],topicCovers:{},topicIcons:{},iconScenes:{},iconLabels:{},iconDrafts:{},iconAnalyses:[],conversations:[],improvements:[],assistantAttachments:[],assistantDraft:{text:'',product:''},tasks:TASKS.map(([taskId,name,capability])=>({id:taskId,name,capability,version:1,connectionId:taskId==='icons'?'local':'',runMode:taskId==='grading'?'on-finish':'manual',maxTokens:10000,retryPolicy:'manual'})),settings:{theme:'浅色',fontSize:17,minutes:15,maxQuestions:12,termsPerRound:DEFAULT_TERMS_PER_ROUND,priority:'到期复习与薄弱知识点',reminderCycle:'每天',reminderTime:'20:00',reminderDays:[2,4],reminderOnce:'',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,missedReminder:'once',notifications:false,minimizeToTray:false,backupMode:'changed-daily',backupRetention:3,budget:null},system:{lastAutoBackupDate:null,lastBackupRevision:0,lastReminderKey:null,lastReminderCheck:null,backupError:null},knowledge:{}};}
const topicNameKey=name=>String(name).normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('zh-CN');
const hasTopic=(knowledge,key)=>typeof key==='string'&&!!knowledge&&Object.hasOwn(knowledge,key)&&typeof knowledge[key]==='string';
function validateKnowledge(knowledge){
 if(!knowledge||typeof knowledge!=='object'||Array.isArray(knowledge))return ['知识主题结构无效'];
 const entries=Object.entries(knowledge),names=new Set(),errors=[];
 if(entries.length>1000)errors.push('知识主题数量超过上限');
 for(const [key,name] of entries){if(!Object.hasOwn(TOPICS,key)&&!/^topic-[a-f0-9-]{36}$/.test(key))errors.push('知识主题标识无效');if(typeof name!=='string'||!name.trim()||name.length>60||/[\u0000-\u001f\u007f]/.test(name))errors.push('主题名称需为1–60字且不含控制字符');const normalized=topicNameKey(name);if(names.has(normalized))errors.push('知识主题名称重复');names.add(normalized);}
 return errors;
}
function validateQuestion(q,materials=[],knowledge={}){
 if(require('./material-dependency.cjs').questionDepends(q)&&!q.materialView)return ['题干或选项引用材料但未绑定安全题前视图，请重新出题或改写为自足题干'];

 const errors=[];
 if(!text(q.title)||!q.title.trim())errors.push('请填写题干');if(!TYPES.includes(q.type))errors.push('题型无效');if(!hasTopic(knowledge,q.topic))errors.push('请选择有效知识主题');
 if(q.sourceId){const m=materials.find(x=>x.id===q.sourceId);if(!m||!m.chapters?.some(x=>x.id===q.anchorId))errors.push('来源资料与章节不匹配');if(m?.status==='missing'||m?.status==='needsVerification')errors.push('来源资料已变更或失联，请重新核对');}
 if(q.termStudyId&&require('./term-questions.cjs').hasStaleEvidence(q,materials))errors.push('词条原文已更新，请重新核对');
 if(['单选','多选','判断','排序'].includes(q.type)){
  const options=Array.isArray(q.options)?q.options:[],ids=options.map(o=>o.id);
  if(options.length<2||options.length>100||new Set(ids).size!==ids.length||options.some(o=>!text(o.text,10000)||!o.text.trim()||typeof o.id!=='string'))errors.push('至少需要两个完整且标识唯一的选项');
  if(q.type==='判断'&&options.length!==2)errors.push('判断题只能有两个选项');
  if(q.type==='排序'){const order=q.correctOrder;if(!Array.isArray(order)||order.length!==ids.length||new Set(order).size!==ids.length||order.some(k=>!ids.includes(k)))errors.push('请设置完整正确顺序');if(!['linear','cyclic'].includes(q.orderMode||'linear'))errors.push('排序规则无效');}
  else{const correct=q.correctIds;if(!Array.isArray(correct)||!correct.length||correct.some(k=>!ids.includes(k))||new Set(correct).size!==correct.length||q.type!=='多选'&&correct.length!==1)errors.push('请设置有效正确选项');}
 }
 if(q.type==='计算'){
  if(!text(q.parameters)||!q.parameters.trim())errors.push('请填写给定参数与公式');if(!finite(q.correctNumber)||!finite(q.tolerance)||Number(q.tolerance)<0)errors.push('数值答案与容差无效');if(!text(q.unit,40)||!q.unit.trim())errors.push('请填写标准单位');if(!['absolute','relative'].includes(q.toleranceMode))errors.push('容差规则无效');
 }
 if(['简答','名词解释'].includes(q.type)&&(!text(q.rubric)||!q.rubric.trim()))errors.push('请填写审核评分点');
 if(q.type==='名词解释'&&(!text(q.term,200)||!q.term.trim()||!text(q.fullName,2000)||!q.fullName.trim()))errors.push('请填写缩写及英文全称');
 return errors;
}
const UNIT_FACTORS={m:1,cm:.01,mm:.001,'μm':1e-6,'µm':1e-6,um:1e-6,nm:1e-9,pm:1e-12,'Å':1e-10,V:1,mV:.001,kV:1000,s:1,ms:.001,'μs':1e-6,us:1e-6,ns:1e-9,eV:1,meV:.001,keV:1000};
const UNIT_GROUPS={m:'length',cm:'length',mm:'length','μm':'length','µm':'length',um:'length',nm:'length',pm:'length','Å':'length',V:'voltage',mV:'voltage',kV:'voltage',s:'time',ms:'time','μs':'time',us:'time',ns:'time',eV:'energy',meV:'energy',keV:'energy'};
function convertUnit(value,from,to){from=String(from||'').trim();to=String(to||'').trim();if(from===to)return Number(value);if(!UNIT_GROUPS[from]||UNIT_GROUPS[from]!==UNIT_GROUPS[to])fail('UNIT_MISMATCH','答案单位与标准单位不兼容');return Number(value)*UNIT_FACTORS[from]/UNIT_FACTORS[to];}
function validateAnswer(q,a){
 if(!a||typeof a!=='object')return ['请填写回答'];
 if(['单选','多选','判断'].includes(q.type)){
  if(!Array.isArray(a.selected)||!a.selected.length)return ['请先选择答案'];const ids=q.options.map(o=>o.id);if(a.selected.some(k=>!ids.includes(k))||new Set(a.selected).size!==a.selected.length||q.type!=='多选'&&a.selected.length!==1)return ['选择项无效，请重新选择'];
 }
 if(q.type==='排序'&&(!Array.isArray(a.order)||a.order.length!==q.options.length||new Set(a.order).size!==a.order.length||a.order.some(k=>!q.options.some(o=>o.id===k))))return ['排序步骤不完整'];
 if(q.type==='计算'){if(!finite(a.text)||!text(a.unit,40)||!a.unit.trim())return ['请输入有效数值与单位'];try{convertUnit(a.text,a.unit,q.unit);}catch(e){return [e.message];}}
 if(q.type==='简答'&&(!text(a.text)||!a.text.trim()))return ['请填写有效回答'];
 if(q.type==='名词解释'&&(!text(a.fullName,2000)||!a.fullName.trim()||!text(a.explanation)||!a.explanation.trim()))return ['请填写英文全称与中文解释'];
 return [];
}
function grade(q,a){
 if(validateAnswer(q,a).length)return {status:'unanswered',correct:null};
 if(['简答','名词解释'].includes(q.type))return {status:'pending',correct:null};
 let correct=false;
 if(['单选','多选','判断'].includes(q.type))correct=Array.isArray(q.correctIds)&&q.correctIds.length>0&&equal([...a.selected].sort(),[...q.correctIds].sort());
 if(q.type==='排序'){const expected=q.correctOrder;if(!Array.isArray(expected)||expected.length!==q.options.length)return {status:'needsReview',correct:null};correct=q.orderMode==='cyclic'?expected.some((_,shift)=>a.order.every((x,i)=>x===expected[(i+shift)%expected.length])):equal(a.order,expected);}
 if(q.type==='计算'){
  if(!finite(q.correctNumber)||!finite(q.tolerance)||Number(q.tolerance)<0)return {status:'needsReview',correct:null};
  const value=convertUnit(a.text,a.unit,q.unit),target=Number(q.correctNumber);
  const tolerance=q.toleranceMode==='relative'?Math.abs(target)*Number(q.tolerance)/100:Number(q.tolerance);
  const roundingAllowance=Number.EPSILON*Math.max(Math.abs(value),Math.abs(target))*8;
  correct=Math.abs(value-target)<=tolerance+roundingAllowance;
 }
 return {status:correct?'correct':'incorrect',correct};
}
function questionDraft(type='单选',topic=''){const q={id:id('question'),code:null,type,topic,title:'',status:'draft',version:0,sourceId:'',anchorId:'',explanation:'',reason:''};resetType(q,type);return q;}
function resetType(q,type){
 if(!TYPES.includes(type))fail('VALIDATION','题型无效');for(const key of ['options','correctIds','correctOrder','orderMode','parameters','unit','correctNumber','tolerance','toleranceMode','term','fullName','rubric'])delete q[key];q.type=type;
 if(['单选','多选','判断','排序'].includes(type)){q.options=(type==='判断'?['正确','错误']:['','']).map(t=>({id:id('option'),text:t}));q.correctIds=[];if(type==='排序'){q.correctOrder=[];q.orderMode='linear';}}
 if(type==='计算')Object.assign(q,{parameters:'',unit:'nm',correctNumber:'',tolerance:'',toleranceMode:'absolute'});
 if(type==='简答')q.rubric='';if(type==='名词解释')Object.assign(q,{term:'',fullName:'',rubric:''});return q;
}
function allocateCode(state){const max=Math.max(0,...state.questions.map(q=>Number(/^SEM-Q(\d+)$/.exec(q.code||'')?.[1]||0)));const sequence=Math.max(state.codeSequence,max+1);if(!Number.isSafeInteger(sequence))fail('LIMIT','题目编号超出当前整数范围');state.codeSequence=sequence+1;return `SEM-Q${String(sequence).padStart(6,'0')}`;}
function connectionFingerprint(c){return hash({provider:c.provider,protocol:c.protocol,baseUrl:c.baseUrl,model:c.model,timeout:c.timeout,thinking:c.thinking,jsonMode:c.jsonMode,credentialVersion:c.credentialVersion||0});}
function validateConnection(c,{complete=false}={}){
 const errors=[];if(!text(c.name,200)||!c.name.trim())errors.push('请填写连接名称');
 if(!['chat-completions','responses','anthropic'].includes(c.protocol))errors.push('不支持此协议');
 if(c.baseUrl){try{const u=new URL(c.baseUrl);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)errors.push('服务地址无效');if(u.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))errors.push('远程服务请使用HTTPS');}catch{errors.push('服务地址应为完整URL');}}else if(complete)errors.push('请填写服务地址');
 if(c.provider==='本地模型'&&c.baseUrl){try{if(!['localhost','127.0.0.1','[::1]'].includes(new URL(c.baseUrl).hostname))errors.push('本地模型应使用本机服务地址');}catch{}}
 if(complete&&(!text(c.model,200)||!c.model.trim()))errors.push('请填写模型名称');if(!positiveInt(c.timeout)||c.timeout>600)errors.push('超时应为1–600秒整数');return errors;
}
function validateSettings(s,currentDate=new Date()){
 const e=[];if(!['到期复习与薄弱知识点','优先到期','优先薄弱'].includes(s.priority))e.push('优先安排无效');if(!['浅色','深色','跟随系统'].includes(s.theme)||![15,17,19].includes(Number(s.fontSize)))e.push('外观设置无效');if(!positiveInt(s.minutes)||s.minutes>240||!positiveInt(s.maxQuestions)||s.maxQuestions>200)e.push('复习量无效');
 if(s.termsPerRound!==undefined&&(!positiveInt(s.termsPerRound)||s.termsPerRound>100))e.push('每轮词卡数应为 1–100 的整数');
 if(!['每天','工作日','周末','每周指定日','仅一次','不提醒'].includes(s.reminderCycle))e.push('提醒周期无效');
 if(s.reminderCycle!=='不提醒'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.reminderTime||''))e.push('提醒时间无效');
 if(s.reminderCycle==='每周指定日'&&(!Array.isArray(s.reminderDays)||!s.reminderDays.length||s.reminderDays.some(d=>!Number.isInteger(d)||d<0||d>6)))e.push('请至少选择有效的一天');
 if(s.reminderCycle==='仅一次'){const d=new Date(s.reminderOnce+'T'+s.reminderTime);if(!/^\d{4}-\d{2}-\d{2}$/.test(s.reminderOnce||'')||!Number.isFinite(+d)||dateKey(d)!==s.reminderOnce||+d<=+currentDate)e.push('一次性提醒必须是有效的未来时间');}
 if(![2,3].includes(Number(s.backupRetention))||!['changed-daily','manual'].includes(s.backupMode))e.push('备份策略无效');
 if(s.budget){const b=s.budget;if(!finite(b.amount)||Number(b.amount)<=0||!['tokens','currency'].includes(b.mode)||b.mode==='tokens'&&!positiveInt(b.amount)||b.mode==='currency'&&Math.abs(Number(b.amount)*100-Math.round(Number(b.amount)*100))>1e-6)e.push('预算额度无效');}
 return e;
}
function indexAttempts(attempts){
 const byId=new Map();
 for(const attempt of attempts)if(!byId.has(attempt.id))byId.set(attempt.id,attempt);
 return byId;
}
function reviewCandidates(state,{topic='',types=TYPES,questionIds,currentDate=new Date()}={},attempts=indexAttempts(state.attempts)){
 const history=state.sessions.filter(s=>s.status==='submitted').slice().sort((a,b)=>String(a.submittedAt).localeCompare(String(b.submittedAt))),last=new Map();
 for(const session of history){
  const date=dateKey(session.submittedAt);
  for(const q of session.questions){const attempt=attempts.get(session.attemptIds[q.id]);if(attempt)last.set(q.id,{date,version:q.versionId,result:attempt.result});}
 }
 const today=dateKey(currentDate),marked=new Set(state.marks);
 const candidates=state.questions.filter(q=>q.status==='approved'&&(!q.termStudyId||questionIds?.includes(q.id))&&(!topic||q.topic===topic)&&types.includes(q.type)&&(!questionIds||questionIds.includes(q.id))&&validateQuestion(q,state.materials,state.knowledge).length===0).map(question=>{const entry=last.get(question.id),r=entry?.result,markedQuestion=marked.has(question.id),weak=markedQuestion||r?.status==='incorrect'||r?.status==='graded'&&r.verdict!=='准确',due=!entry||entry.version!==question.versionId||entry.date<today||markedQuestion;return {question,weak:!!weak,due,date:entry?.date||''};});
 const weakFirst=state.settings.priority==='优先薄弱';return candidates.sort((a,b)=>weakFirst?Number(b.weak)-Number(a.weak)||Number(b.due)-Number(a.due)||a.date.localeCompare(b.date):Number(b.due)-Number(a.due)||(state.settings.priority==='优先到期'?0:Number(b.weak)-Number(a.weak))||a.date.localeCompare(b.date)).map(x=>({...x.question,reviewHint:{weak:x.weak,due:x.due}}));
}
function reviewPlan(state,currentDate=new Date()){
 const estimates={'单选':45,'多选':60,'判断':30,'计算':120,'排序':90,'简答':180,'名词解释':180};
 const today=dateKey(currentDate),past=[],submittedToday=[];
 for(const session of state.sessions){
  if(session.status!=='submitted')continue;
  const day=dateKey(session.submittedAt);
  if(day===today)submittedToday.push(session);
  else if(day<today)past.push(session);
 }
 const attempts=indexAttempts(state.attempts);
 const questionVersion=q=>JSON.stringify([q.id,q.versionId||q.version||'',q.sourceId||'',q.anchorId||'',q.sourceHash||'',String(q.sourceVersion??'')]);
 const answered=new Set(['correct','incorrect','pending','needsReview','graded']);
 const completed=new Set();
 for(const session of submittedToday){
  for(const q of session.questions){
   const attempt=attempts.get(session.attemptIds[q.id]);
   const status=attempt?.result?.status;
   if(attempt?.questionId===q.id&&answered.has(status))completed.add(questionVersion(q));
  }
 }
 // Apply the day's limits first, then subtract answered questions. Submitting
 // a round should not fill up today's plan from the backlog again.
 const planned=[];
 let seconds=0;
 for(const q of reviewCandidates({...state,sessions:past},{currentDate},attempts)){
  if(!q.reviewHint.due&&!q.reviewHint.weak)continue;
  if(planned.length>=Number(state.settings.maxQuestions))break;
  const duration=estimates[q.type];
  if(seconds+duration>Number(state.settings.minutes)*60)continue;
  planned.push(q);seconds+=duration;
 }
 const questions=planned.filter(q=>!completed.has(questionVersion(q)))
  .map(q=>({id:q.id,topic:q.topic,type:q.type,seconds:estimates[q.type],...q.reviewHint}));
 const remainingSeconds=questions.reduce((total,q)=>total+q.seconds,0);
 return {questions,minutes:Math.ceil(remainingSeconds/60),topics:[...new Set(questions.map(q=>q.topic))],basis:'每日计划；薄弱依据最近已完成判定和手动标记，不把待批阅计为错误。'};
}
function nextReminder(settings,after=new Date()){
 if(!settings.notifications||settings.reminderCycle==='不提醒')return null;
 const [hour,minute]=(settings.reminderTime||'').split(':').map(Number);if(!Number.isInteger(hour)||!Number.isInteger(minute))return null;
 if(settings.reminderCycle==='仅一次'){const d=new Date(settings.reminderOnce+'T'+settings.reminderTime);return Number.isFinite(+d)&&d>after?d:null;}
 for(let offset=0;offset<8;offset++){const d=new Date(after);d.setDate(d.getDate()+offset);d.setHours(hour,minute,0,0);if(d<=after)continue;const day=d.getDay(),cycle=settings.reminderCycle;if(cycle==='工作日'&&[0,6].includes(day)||cycle==='周末'&&![0,6].includes(day)||cycle==='每周指定日'&&!settings.reminderDays.includes(day))continue;return d;}return null;
}
// Old libraries carried six unused starter topics. Keep their historical IDs
// internally, but use one actual map catalog for every user-facing topic list.
// Explicitly activated (including empty) topics stay; old unused custom test
// topics are not silently reintroduced.
function topicCatalog(state){
 const used=new Set([...(state.materials||[]),...(state.questions||[])].map(x=>x.topic));
 const explicit=new Set(Array.isArray(state.system?.mapTopicIds)?state.system.mapTopicIds.filter(id=>hasTopic(state.knowledge,id)):[]);
 return Object.fromEntries(Object.entries(state.knowledge||{}).filter(([id])=>used.has(id)||explicit.has(id))); 
}
function activeTopics(state){return Object.entries(topicCatalog(state)).map(([id,name])=>({id,name}));}
function report(state,{topic='',start='',end='',days=30}={},calendar){
 const topics=activeTopics(state),allowed=new Set(topics.map(t=>t.id));
 const from=calendar?new Date(calendar.from):start?new Date(start+'T00:00:00'):new Date(Date.now()-(days-1)*86400000);
 if(!calendar)from.setHours(0,0,0,0);
 const to=calendar?new Date(calendar.to):end?new Date(end+'T23:59:59.999'):new Date();
 if(!Number.isFinite(+from)||!Number.isFinite(+to)||from>to)fail('VALIDATION','报告日期范围无效');
 const attempts=indexAttempts(state.attempts);
 const labels=require('./question-labels.cjs'),numbering=require('./question-numbering.cjs');
 const rows=[],subjectiveScores=[],daily=new Map();
 let objectiveCount=0,correct=0,pending=0;
 for(const session of state.sessions){
  if(session.status!=='submitted')continue;
  const submittedAt=new Date(session.submittedAt);
  if(!Number.isFinite(+submittedAt)||submittedAt<from||submittedAt>to||calendar?.now!=null&&+submittedAt>calendar.now)continue;
  const date=calendar?calendar.dateKey(submittedAt):dateKey(submittedAt);
  for(const q of session.questions){
   if(!allowed.has(q.topic)||topic&&q.topic!==topic)continue;
   const attempt=attempts.get(session.attemptIds[q.id]);
   if(!attempt)continue;
   const result=attempt.result||{status:'unanswered',correct:null};
   rows.push({sessionId:session.id,questionId:q.id,questionVersionId:q.versionId,title:q.title,
    displayTitle:labels.title(q,state),displayCode:numbering.display(state,q,{kind:'session',id:session.id}),
    type:q.type,topic:q.topic,date,result});
   if(['pending','needsReview'].includes(result.status))pending++;
   if(['简答','名词解释'].includes(q.type)){
    if(finite(result.score))subjectiveScores.push(Number(result.score));
   }else if(result.correct!==null){
    objectiveCount++;
    if(result.correct)correct++;
    const scores=daily.get(date)||{count:0,correct:0};
    scores.count++;
    if(result.correct)scores.correct++;
    daily.set(date,scores);
   }
  }
 }
 const trend=[...daily.keys()].sort().map(date=>{
  const scores=daily.get(date);
  return {date,count:scores.count,accuracy:scores.correct/scores.count};
 });
 return {topics,topic,count:rows.length,objectiveCount,correct,accuracy:objectiveCount?correct/objectiveCount:null,pending,subjectiveScores,rows,trend};
}
function normalizeImportedQuestion(raw,materials=[],knowledge={}){
 if(!raw||!TYPES.includes(raw.type)||!text(raw.title)||!raw.title.trim())fail('IMPORT','题目缺少有效题型或题干');
 const q=questionDraft(raw.type);for(const key of ['title','topic','explanation','reason','sourceId','anchorId','parameters','unit','toleranceMode','term','fullName','rubric','orderMode'])if(raw[key]!==undefined){if(!text(raw[key]))fail('IMPORT',`${key}字段必须是文本`);q[key]=raw[key];}
 if(!hasTopic(knowledge,q.topic))fail('IMPORT','题目知识归属无效');
 if(q.options){if(!Array.isArray(raw.options)||raw.options.length>100)fail('IMPORT','选项格式无效');const map={};q.options=raw.options.map((o,i)=>{const old=typeof o==='string'?String(i):o.id||String(i),t=typeof o==='string'?o:o.text;if(!text(t,10000)||map[old])fail('IMPORT','选项内容或标识无效');const newId=id('option');map[old]=newId;return {id:newId,text:t};});const correct=raw.correctIds||raw.correct;if(correct!==undefined&&!Array.isArray(correct)&&!Number.isInteger(correct))fail('IMPORT','正确答案格式无效');q.correctIds=(Array.isArray(correct)?correct:correct===undefined?[]:[correct]).map(k=>map[k]).filter(Boolean);if(q.type==='排序'){if(raw.correctOrder!==undefined&&!Array.isArray(raw.correctOrder))fail('IMPORT','正确顺序格式无效');q.correctOrder=(raw.correctOrder||[]).map(k=>map[k]).filter(Boolean);}}
 for(const key of ['correctNumber','tolerance'])if(raw[key]!==undefined){if(!finite(raw[key]))fail('IMPORT',`${key}字段不是有效数值`);q[key]=Number(raw[key]);}
 if(q.sourceId&&!materials.some(m=>m.id===q.sourceId&&m.chapters.some(c=>c.id===q.anchorId))){q.sourceId='';q.anchorId='';q.reason='导入来源未绑定，需重新核对。';}if(raw.displayTitle!==undefined&&!require('./question-labels.cjs').valid(raw.displayTitle))fail('IMPORT','题目简称应为1–32个字符，不能包含换行或HTML');require('./question-labels.cjs').assign(q,raw.displayTitle??raw.listTitle);q.originalCode=raw.code||'';q.status='draft';return q;
}
function safeJSON(input){return JSON.parse(input,(key,value)=>{if(['__proto__','prototype','constructor'].includes(key)||/^(api[_-]?key|access[_-]?token|authorization|password|secret)$/i.test(key))fail('IMPORT','文件包含不允许的字段');return value;});}
module.exports={TYPES,TOPICS,TASKS,SCHEMA,DEFAULT_TERMS_PER_ROUND,AppError,fail,id,now,clone,hash,finite,positiveInt,equal,dateKey,emptyState,topicNameKey,hasTopic,topicCatalog,validateKnowledge,validateQuestion,validateAnswer,grade,questionDraft,resetType,allocateCode,connectionFingerprint,validateConnection,validateSettings,reviewCandidates,reviewPlan,nextReminder,activeTopics,report,normalizeImportedQuestion,safeJSON,convertUnit};
