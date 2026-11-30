import {combo,dialogValue,field} from './ui.js';
import {topicScopeIdentity} from './sync-review-scope.js';

const pending='@pending';
const newTopic='@new-topic';
const topicRoot='topic';
const idOf=subject=>subject.id||subject.key||subject.name;

export function pointLocationEditor(state,{topic:initialTopic,fieldId:initialField,subjectId:initialSubject,domain,location:initialLocation,
 fixedTopic=false,fixedLocation=false,locationsFor}){
 const fields=state.galaxy?.fields||[],subjects=state.galaxy?.subjects||[];
 const topics=Object.entries(state.knowledge||{}).map(([id,name])=>{
  const identity=topicScopeIdentity(state,id);
  const fieldId=fields.some(field=>field.id===identity.fieldId)?identity.fieldId:pending;
  const subject=subjects.find(item=>item.fieldId===fieldId&&(identity.subjectId?idOf(item)===identity.subjectId:item.name===identity.domain));
  return {id,name,fieldId,subjectId:subject?idOf(subject):pending};
 });
 const initial=topics.find(item=>item.id===initialTopic);
 const scopedSubject=subjects.find(item=>item.fieldId===initialField&&(initialSubject?idOf(item)===initialSubject:domain&&item.name===domain));
 let topic=initial?.id||'',fieldId=initial?.fieldId||scopedSubject?.fieldId||(fields.some(field=>field.id===initialField)?initialField:pending);
 let subjectId=initial?.subjectId||(scopedSubject?idOf(scopedSubject):pending),location=initialLocation||topicRoot;
 let root,layer,summary,newName='';
 const fieldOptions=[...fields.map(item=>({value:item.id,label:item.name})),{value:pending,label:'归属待确认'}];
 const subjectOptions=()=>[{value:pending,label:'归属待确认'},...subjects.filter(item=>item.fieldId===fieldId)
  .map(item=>({value:idOf(item),label:item.name}))];
 const topicOptions=()=>[...topics.filter(item=>item.fieldId===fieldId&&item.subjectId===subjectId).map(item=>({value:item.id,label:item.name})),
  ...(!fixedTopic?[{value:newTopic,label:'新增主题…'}]:[])];
 const locations=()=>topic&&topic!==newTopic?locationsFor(topic):[];
 function render(focusKey){
  const choices=locations();
  if(!choices.some(item=>item.value===location))location=topicRoot;
  root.innerHTML=combo('领域','manual-point-field',fieldId,fieldOptions,{disabled:fixedTopic,onChange:(_,value)=>{
   if(value!==fieldId){fieldId=value;subjectId=pending;topic='';location=topicRoot;newName='';render('manual-point-field');}
  }})+combo('学科','manual-point-subject',subjectId,subjectOptions(),{disabled:fixedTopic||fieldId===pending,onChange:(_,value)=>{
   if(value!==subjectId){subjectId=value;topic='';location=topicRoot;newName='';render('manual-point-subject');}
  }})+combo('主题','manual-point-topic',topic,topicOptions(),{disabled:fixedTopic,placeholder:'选择或新增主题',onChange:(_,value)=>{
   if(value!==topic){topic=value;location=topicRoot;render('manual-point-topic');}
  }})+combo('分组或上级知识点（选填）','manual-point-location',location,choices,{disabled:fixedLocation||!choices.length,placeholder:'先选择已有主题',onChange:(_,value)=>{
   location=value;updateSummary();
  }})+(topic===newTopic?`<div class="manual-point-new-topic">${field('新主题名称','manual-point-new-topic',newName,{attrs:'maxlength="60" placeholder="例如：网络诊断"'})}</div>`:'');
  updateSummary();
  if(topic===newTopic&&focusKey==='manual-point-topic')root.querySelector('[data-field="manual-point-new-topic"]')?.focus();
  else if(focusKey)root.querySelector(`[data-combo-key="${focusKey}"]`)?.focus({preventScroll:true});
 }
 function updateSummary(){
  const fieldName=fields.find(item=>item.id===fieldId)?.name;
  const subjectName=subjectOptions().find(item=>item.value===subjectId)?.label;
  const topicName=topic===newTopic?(newName.trim()||'新主题'):topics.find(item=>item.id===topic)?.name;
  const locationName=location===topicRoot?'':locations().find(item=>item.value===location)?.label;
  const path=[fieldName,subjectName,topicName,locationName].filter(Boolean).join(' › ');
  if(summary)summary.textContent=path;
 }
 return {
  markup:'<div data-point-location class="manual-point-picker-grid manual-point-location" role="group" aria-label="知识点归属"></div>',
  mount(openLayer){
   layer=openLayer;root=layer.querySelector('[data-point-location]');summary=layer.querySelector('[data-point-location-preview]');
   root.addEventListener('input',event=>{if(event.target.dataset.field==='manual-point-new-topic'){
    newName=dialogValue(layer,'manual-point-new-topic');updateSummary();
   }});
   render();
  },
  value(){
   if(!topic)throw Error('请选择知识主题，或新增一个主题。');
   if(topic===newTopic){
    const name=newName.trim();
    if(!name)throw Error('请填写新主题名称。');
    const selected=subjects.find(item=>idOf(item)===subjectId&&item.fieldId===fieldId);
    return {newTopic:{name,...(fieldId!==pending&&{assignment:{fieldId,domain:selected?.name||'',...(selected&&{subjectId:idOf(selected)})}})}};
   }
   return {topic,groupId:location.startsWith('group:')?location.slice(6):null,parentId:location.startsWith('point:')?location.slice(6):null,
    generatedGroup:location.startsWith('generated:')?location.slice('generated:'.length):null};
  }
 };
}
