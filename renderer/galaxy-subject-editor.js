import {combo,dialogValue,field,h,openActionMenu} from './ui.js';
import {appearanceColorSummary,appearanceIcon} from './galaxy-palette.js';
import {directoryRowActions} from './knowledge-directory-actions.js';

const subjectsIn=(state,fieldId)=> (state.galaxy?.subjects||[]).filter(item=>item.fieldId===fieldId);
const subjectById=(state,id)=>state.galaxy?.subjects?.find(item=>item.id===id);
const fieldName=(state,id)=>state.galaxy?.fields?.find(item=>item.id===id)?.name;
const options=(subjects)=>subjects.map(item=>({value:item.id,label:item.name}));
const location=name=>'<p class="muted subject-editor-location">'+h(name)+'</p>';

export function openSubjectEditor({state,rpc,showDialog,toast,onChanged},{fieldId,id}={}){
 const subject=id?subjectById(state,id):null;
 let targetField=subject?.fieldId||(fieldName(state,fieldId)?fieldId:'');
 if(id&&!subject)throw Error('学科已变化，请重新打开。');
 const action=subject?'rename':'create';
 const nameInput=field('学科名称','subject-editor-name',subject?.name||'',{attrs:'maxlength="60" placeholder="例如：计算机网络"'});
 const body=subject?`<div class="topic-editor-c" data-topic-editor><div class="topic-editor-c-grid">
  <section class="topic-editor-c-section"><h3>基本信息</h3>${nameInput}${field('所属领域','subject-editor-field-label',fieldName(state,targetField),{attrs:'readonly'})}</section>
  <aside class="topic-editor-c-preview" aria-label="学科预览"><header class="topic-editor-c-preview-heading"><h3>学科预览</h3></header>
  <div class="topic-editor-c-card subject-editor-card"><div class="subject-editor-preview-icon">${appearanceIcon(state,subject)}${appearanceColorSummary(subject.color)}</div>
  <h3 class="topic-editor-c-preview-name" data-subject-preview-name>${h(subject.name)}</h3><p class="topic-editor-c-preview-scope">${h(fieldName(state,targetField))}</p></div></aside></div>
  <div class="topic-editor-c-stats">${subjectStats(state,subject.id)}</div></div>`:
  nameInput+combo('所属领域','subject-editor-field',targetField,(state.galaxy?.fields||[]).map(item=>({value:item.id,label:item.name})),{
   placeholder:'选择所属领域',onChange:(_,value)=>{targetField=value;}
  });
 const layer=showDialog({title:subject?'编辑学科':'新增学科',body,wide:!!subject,
  confirm:subject?'保存学科':'创建学科',onConfirm:async layer=>{
   const nextName=dialogValue(layer,'subject-editor-name').trim();
   if(!nextName)throw Error('请填写学科名称。');
   if(!targetField)throw Error('请选择所属领域。');
   const result=await rpc('galaxy.subject.'+action,subject?
    {id:subject.id,name:nextName,expectedVersion:subject.subjectVersion}:{fieldId:targetField,name:nextName});
   await onChanged?.({action,fieldId:targetField,id:result.id||id,name:result.name||nextName,previousName:subject?.name});
   toast(subject?'学科名称已保存。':'学科已创建。');
   return true;
  }});
 if(subject)layer.querySelector('[data-field="subject-editor-name"]').addEventListener('input',event=>{
  layer.querySelector('[data-subject-preview-name]').textContent=event.target.value.trim()||'学科名称';
 });
 return layer;
}

function subjectStats(state,id){
 const topics=new Set(Object.keys(state.knowledge).filter(topic=>state.galaxy?.assignments?.[topic]?.subjectId===id));
 const count=items=>(items||[]).filter(item=>topics.has(item.topic)).length;
 return [[topics.size,'个主题'],[count(state.galaxy?.nodes),'个知识点'],[count(state.materials),'份资料'],[count(state.questions),'道题目']]
  .map(([value,label])=>`<div class="topic-editor-c-stat"><strong>${value}</strong><span>${label}</span></div>`).join('');
}

async function openDeleteSubject({state,rpc,showDialog,toast,onChanged},subject){
 const snapshot=await rpc('galaxy.subject.inspect',{id:subject.id});
 const {name,fieldId,counts,revision,subjectVersion}=snapshot;
 const containing=counts.topics>0;
 let destination;
 const choices=[...options(subjectsIn(state,fieldId).filter(item=>item.id!==subject.id)),{value:'',label:'归属待确认（保留在原领域）'}];
 const affected=containing?'<p>'+h(`${counts.topics} 个主题 · ${counts.points} 个知识点 · ${counts.materials} 份资料 · ${counts.questions} 道题目`)+'</p>':'';
 const form=containing?combo('主题迁往','subject-delete-destination',undefined,choices,{
  placeholder:'请选择接收位置',onChange:(_,value)=>{destination=value;}
 })+'<p class="muted">主题、分组、知识点、资料、题目和学习记录会一并保留。</p>':'<p class="muted">此学科下暂无主题。</p>';
 const layer=showDialog({title:'删除学科？',body:'<p><strong>'+h(name)+'</strong></p>'+affected+form,confirm:'删除学科',onConfirm:async()=>{
  if(containing&&destination===undefined)throw Error('请选择主题的接收位置。');
  await rpc('galaxy.subject.delete',{id:subject.id,expectedVersion:subjectVersion,expectedRevision:revision,confirmed:true,
   ...(containing&&{destinationSubjectId:destination})});
  await onChanged?.({action:'delete',fieldId,id:subject.id,name,previousName:name,destinationSubjectId:destination});
  toast(containing?'学科已删除，主题和学习内容已保留。':'学科已删除。');
  return true;
 }});
 const control=layer.querySelector('[data-dialog="confirm"]');
 control?.classList.replace('primary','danger');
 return layer;
}

export function openSubjectMenu(context,id,trigger,point){
 const subject=subjectById(context.state,id);
 if(!subject||!trigger?.isConnected)return;
 return openActionMenu(trigger,directoryRowActions('subject'),{
  label:'学科操作',contextLabel:subject.name,point,onSelect:({id:action})=>{
   if(action==='topic')return context.onCreateTopic(subject);
   if(action==='edit')return openSubjectEditor(context,{id});
   void openDeleteSubject(context,subject).catch(error=>context.toast(error.message,true));
  }
 });
}

export function openSubjectAssignment({state,rpc,showDialog,toast,onChanged},{fieldId}){
 const candidates=subjectsIn(state,fieldId),name=fieldName(state,fieldId);
 const pending=Object.entries(state.knowledge).filter(([id])=>{
  const assignment=state.galaxy?.assignments?.[id];
  return assignment?.fieldId===fieldId&&assignment.status==='pending'&&assignment.source==='manual';
 }).map(([value,label])=>({value,label}));
 if(!name||!pending.length)return;
 if(!candidates.length){toast('请先在此领域新增一个学科。',true);return;}
 let topicIds=pending.length===1?[pending[0].value]:[],subjectId='';
 return showDialog({title:'分配学科',body:location(name)+combo('待分配主题','subject-assign-topics',topicIds,pending,{
  multiple:true,placeholder:'请选择主题',onChange:(_,value)=>{topicIds=value;}
 })+combo('接收学科','subject-assign-destination',subjectId,options(candidates),{
  placeholder:'请选择接收学科',onChange:(_,value)=>{subjectId=value;}
 }),confirm:'确认分配',onConfirm:async()=>{
  if(!topicIds.length||!subjectId)throw Error('请选择主题和接收学科。');
  await rpc('galaxy.subject.assign',{fieldId,topicIds,subjectId,expectedRevision:state.revision});
  await onChanged?.({action:'assign',fieldId,id:subjectId,destinationSubjectId:subjectId});
  toast('已分配 '+topicIds.length+' 个主题。');
  return true;
 }});
}
