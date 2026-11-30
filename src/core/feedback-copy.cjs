'use strict';
const D=require('./domain.cjs');
// The model selects semantic copy keys. It never supplies files, selectors, or code.
const COPY=Object.freeze({
 'home.learningAdvice':{label:'今日复习 · 学习建议',text:'从薄弱知识点开始，先回看定义，再完成不同表述的题目。',max:300},
 'home.heroSubtitle':{label:'今日复习 · 复习提示',text:'先回顾定义，再完成不同表述的练习。',max:300}
});
const bounded=(v,n)=>typeof v==='string'&&!!v.trim()&&v.length<=n&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const has=key=>Object.hasOwn(COPY,key);
function orderedEvents(state){
 const retained=(state.retainedFeedbackCopy||[]).map(event=>({event}));
 const attached=(state.improvements||[]).flatMap(thread=>(thread.proposals||[]).flatMap(proposal=>(proposal.events||[]).map(event=>({thread,proposal,event}))));
 return retained.concat(attached).sort((a,b)=>a.event.sequence-b.event.sequence);
}
function retainEvents(state,thread){
 const events=(thread.proposals||[]).flatMap(proposal=>proposal.events||[]);
 if(events.length)state.retainedFeedbackCopy=[...(state.retainedFeedbackCopy||[]),...events];
}
function current(state){
 const values=Object.fromEntries(Object.entries(COPY).map(([key,item])=>[key,{key,text:item.text,version:0,proposalId:null,threadId:null}]));
 for(const{thread,proposal,event}of orderedEvents(state))for(const[key,value]of Object.entries(event.values||{}))if(has(key)&&bounded(value.text,COPY[key].max)&&integer(value.version))values[key]={key,text:value.text,version:value.version,proposalId:proposal?.id??null,threadId:thread?.id??null};
 return values;
}
function catalog(state){const values=current(state);return Object.entries(COPY).map(([key,item])=>({key,label:item.label,text:values[key].text,version:values[key].version,maxLength:item.max}));}
function managedCopy(state){return current(state);}
function create(state,job,raw){
 if(raw===undefined)return [];if(!Array.isArray(raw)||raw.length>3)D.fail('MODEL_SCHEMA','每次反馈最多提出3项待审核文案方案');
 return raw.map(item=>{
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(k=>!['title','reason','operations'].includes(k))||!bounded(item.title,120)||!bounded(item.reason||'文案调整',1000)||!Array.isArray(item.operations)||!item.operations.length||item.operations.length>2)D.fail('MODEL_SCHEMA','反馈修改方案结构无效');
  const seen=new Set(),operations=item.operations.map(op=>{if(!op||typeof op!=='object'||Array.isArray(op)||Object.keys(op).some(k=>!['kind','key','text'].includes(k))||op.kind!=='set-ui-copy'||!has(op.key)||seen.has(op.key)||!bounded(op.text,COPY[op.key]?.max||300))D.fail('MODEL_SCHEMA','修改方案只能使用已注册的文案位置及纯文本');seen.add(op.key);const baseline=job.copyBaseline?.find(x=>x.key===op.key);if(!baseline)D.fail('MODEL_SCHEMA','修改方案没有本次文案版本依据');return {kind:'set-ui-copy',key:op.key,before:baseline.text,after:op.text.trim(),expectedVersion:baseline.version};});
  return {id:D.id('feedback-proposal'),version:1,status:'pending',title:item.title.trim(),reason:(item.reason||'文案调整').trim(),jobId:job.id,messageId:job.messageId,assistantMessageId:job.assistantMessageId,operations,events:[],createdAt:D.now()};
 });
}
function find(service,state,input){const thread=service.find(state,'improvements',input.id,'反馈对话'),proposal=(thread.proposals||[]).find(p=>p.id===input.proposalId);if(!proposal)D.fail('NOT_FOUND','待审核修改方案不存在');return {thread,proposal};}
function conflicts(state,proposal,action='apply'){
 const values=current(state),last=proposal.events?.at(-1);
 return proposal.operations.flatMap(op=>{const value=values[op.key],expected=action==='revert'?last?.values?.[op.key]:{text:op.before,version:op.expectedVersion};return expected&&value.version===expected.version&&value.text===expected.text?[]:[{key:op.key,expectedVersion:expected?.version??null,currentVersion:value.version,expectedText:expected?.text??'',currentText:value.text}];});
}
function preview(service,input){const state=service.read(),{thread,proposal}=find(service,state,input),apply=conflicts(state,proposal),revert=conflicts(state,proposal,'revert');return {id:thread.id,proposal:D.clone(proposal),current:catalog(state),canApply:!thread.archivedAt&&proposal.status==='pending'&&!apply.length,canRevert:!thread.archivedAt&&proposal.status==='applied'&&!revert.length,conflicts:proposal.status==='applied'?revert:apply};}
function review(service,input,action){return service.tx('improvement.proposal.'+action,state=>{
 const{thread,proposal}=find(service,state,input);if(thread.archivedAt)D.fail('ARCHIVED','这段反馈已归档，请恢复后再审核修改方案');service.assertVersion(proposal.version,input.expectedVersion);
 const wanted=action==='revert'?'applied':'pending';if(proposal.status!==wanted)D.fail('STATUS',action==='revert'?'此方案当前不能撤回':'此方案已审核，请刷新后查看结果');
 const changed=conflicts(state,proposal,action);if(action!=='reject'&&changed.length)D.fail('CONFLICT','这处文案已被其他方案修改，请重新讨论并核对新版本；本次没有覆盖现有文案。',{conflicts:changed});
 const at=D.now();proposal.version++;proposal.reviewedAt=at;
 if(action==='reject'){proposal.status='rejected';proposal.rejectionReason=String(input.reason||'用户未采用').slice(0,1000);}
 else{const values=current(state),sequence=1+(orderedEvents(state).at(-1)?.event.sequence??0),event={sequence,action,at,values:{}};for(const op of proposal.operations)event.values[op.key]={text:action==='apply'?op.after:op.before,version:values[op.key].version+1};proposal.events.push(event);proposal.status=action==='apply'?'applied':'reverted';proposal[action==='apply'?'appliedAt':'revertedAt']=at;}
 thread.version=(thread.version||1)+1;thread.updatedAt=at;return {id:thread.id,proposal:D.clone(proposal),managedCopy:managedCopy(state)};
},input);}
function validateStored(state){
 const ids=new Set(),sequences=new Set(),events=[];
 const retained=state.retainedFeedbackCopy;
 if(retained!==undefined){
  if(!Array.isArray(retained))D.fail('INTEGRITY','已确认的反馈文案变更无效');
  for(const event of retained){
   if(!event||Object.keys(event).some(key=>!['sequence','action','at','values'].includes(key))||
    !Number.isSafeInteger(event.sequence)||event.sequence<1||sequences.has(event.sequence)||!['apply','revert'].includes(event.action)||
    !Number.isFinite(Date.parse(event.at))||!event.values||typeof event.values!=='object'||Array.isArray(event.values)||
    !Object.keys(event.values).length||Object.entries(event.values).some(([key,value])=>!has(key)||!value||
     Object.keys(value).some(field=>!['text','version'].includes(field))||!bounded(value.text,COPY[key].max)||
     !Number.isSafeInteger(value.version)||value.version<1))D.fail('INTEGRITY','已确认的反馈文案变更无效');
   sequences.add(event.sequence);
   events.push({event});
  }
 }
 for(const thread of state.improvements||[]){
  if(thread.proposals===undefined)continue;if(!Array.isArray(thread.proposals)||thread.proposals.length>300)D.fail('INTEGRITY','反馈修改方案列表无效');
  for(const p of thread.proposals){
   if(!p||!bounded(p.id,200)||ids.has(p.id)||!Number.isSafeInteger(p.version)||p.version<1||!['pending','applied','reverted','rejected'].includes(p.status)||!bounded(p.title,120)||!bounded(p.reason,1000)||!bounded(p.jobId,200)||!bounded(p.messageId,200)||!bounded(p.assistantMessageId,200)||!Number.isFinite(Date.parse(p.createdAt))||!Array.isArray(p.operations)||!p.operations.length||p.operations.length>2||new Set(p.operations.map(o=>o?.key)).size!==p.operations.length||p.operations.some(o=>!o||o.kind!=='set-ui-copy'||Object.keys(o).some(k=>!['kind','key','before','after','expectedVersion'].includes(k))||!has(o.key)||!bounded(o.before,COPY[o.key]?.max||300)||!bounded(o.after,COPY[o.key]?.max||300)||!integer(o.expectedVersion))||!Array.isArray(p.events)||p.events.length>2)D.fail('INTEGRITY','反馈修改方案内容无效');
   const expected=p.status==='pending'?[]:p.status==='rejected'?[]:p.status==='applied'?['apply']:['apply','revert'];
   if(p.events.length!==expected.length||p.events.some((e,i)=>e?.action!==expected[i])||p.version!==(p.status==='pending'?1:p.status==='reverted'?3:2))D.fail('INTEGRITY','反馈方案状态与审核次数不一致');ids.add(p.id);
   for(const e of p.events){
    if(!Number.isSafeInteger(e.sequence)||e.sequence<1||sequences.has(e.sequence)||!Number.isFinite(Date.parse(e.at))||!e.values||typeof e.values!=='object'||Array.isArray(e.values)||Object.keys(e.values).length!==p.operations.length||Object.entries(e.values).some(([key,value])=>!p.operations.some(o=>o.key===key)||!value||Object.keys(value).some(k=>!['text','version'].includes(k))||!bounded(value.text,COPY[key]?.max||300)||!Number.isSafeInteger(value.version)||value.version<1))D.fail('INTEGRITY','反馈修改审核记录无效');
    sequences.add(e.sequence);events.push({proposal:p,event:e});
   }
  }
 }
 // Replay accepted changes chronologically. Imported pending proposals can never
 // smuggle active values, and a revert cannot overwrite a later accepted change.
 const values=current({});for(const {proposal:p,event:e}of events.sort((a,b)=>a.event.sequence-b.event.sequence))for(const [key,value]of Object.entries(e.values)){
  const previous=values[key];
  if(value.version!==previous.version+1)D.fail('INTEGRITY','反馈修改版本或撤回依据不一致');
  if(p){
   const op=p.operations.find(operation=>operation.key===key);
   const expected=e.action==='apply'?{text:op.before,version:op.expectedVersion}:p.events[0].values[key];
   if(previous.text!==expected.text||previous.version!==expected.version||value.text!==(e.action==='apply'?op.after:op.before))D.fail('INTEGRITY','反馈修改版本或撤回依据不一致');
  }
  values[key]=value;
 }
}
function commands(){return {'improvement.proposal.preview':input=>preview(this,input),'improvement.proposal.apply':input=>review(this,input,'apply'),'improvement.proposal.reject':input=>review(this,input,'reject'),'improvement.proposal.revert':input=>review(this,input,'revert')};}
module.exports={COPY,current,catalog,managedCopy,create,preview,review,retainEvents,validateStored,commands};
