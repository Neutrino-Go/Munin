import {openTopicIconPicker} from './topic-icon-picker.js';
import {topicIcon} from './topic-icons.js';
import {homeTopicArtwork} from './home-topic-art.js';
import {h,icon,field,combo,note,showDialog,closeDialog,dialogValue,toast,openActionMenu} from './ui.js';
import {uid} from './config.js';

const subjectInputKey='topic-assignment.name';
const defaultCover='assets/topic-heroes/glossary.png';
const assignmentChoice=(assignment,fields)=>fields?.some(item=>item.id===assignment?.fieldId)&&
 (assignment.status==='adopted'||assignment.status==='pending'&&!assignment.domain)?
 {fieldId:assignment.fieldId,domain:String(assignment.domain||''),subjectId:assignment.subjectId||''}:{fieldId:'',domain:'',subjectId:''};
const sameChoice=(a,b)=>a.fieldId===b.fieldId&&a.domain.trim()===b.domain.trim()&&(!a.subjectId||!b.subjectId||a.subjectId===b.subjectId);

export const topicAssignmentFields=()=>'<div class="field-grid" data-topic-assignment role="group" aria-label="领域归属"><div data-topic-assignment-field></div><div data-topic-assignment-subject hidden></div></div>';

export function mountTopicAssignmentFields(layer,state,initial={},{onChange}={}){
 const root=layer.querySelector('[data-topic-assignment]');
 const fieldHost=root.querySelector('[data-topic-assignment-field]');
 const subjectHost=root.querySelector('[data-topic-assignment-subject]');
 const fields=state.galaxy?.fields||[],subjects=state.galaxy?.subjects||[];
 const fieldOptions=[{value:'',label:'暂不归类'},...fields.map(item=>({value:item.id,label:item.name}))];
 let fieldId=fields.some(item=>item.id===initial.fieldId)?initial.fieldId:'';
 let subjectName=fieldId?initial.domain||'':'';
 let subjectId=fieldId?initial.subjectId||'':'';
 let editingName=false;
 const known=()=>subjects.filter(item=>item.fieldId===fieldId);
 const idFor=item=>item.id||item.key||item.name;
 function renderSubject(forceNew=false){
  subjectHost.hidden=!fieldId;
  if(!fieldId){subjectHost.replaceChildren();return;}
  const records=known(),match=records.find(item=>idFor(item)===subjectId)||records.find(item=>item.name===subjectName);
  editingName=forceNew||!!subjectName&&!match;
  if(match&&!editingName){subjectId=idFor(match);subjectName=match.name;}
  const options=[{value:'',label:'归属待确认'},...records.map(item=>({value:idFor(item),label:item.name}))];
  subjectHost.innerHTML=combo('学科','topic-assignment.subject',editingName?null:subjectId,options,{
   placeholder:editingName?'新增学科':'选择学科',createAction:{label:'新增学科…'},onChange:(_key,value,{create}={})=>{
    subjectId=value||'';
    subjectName=known().find(item=>idFor(item)===subjectId)?.name||'';
    renderSubject(!!create);
    onChange?.();
    subjectHost.querySelector(create?'input':'button')?.focus();
   }
  })+(editingName?nameField(subjectName):'');
 }
 function nameField(value){return field('学科名称',subjectInputKey,value,{attrs:'maxlength="60" placeholder="例如：计算机网络"'});}
 fieldHost.innerHTML=combo('领域','topic-assignment.field',fieldId,fieldOptions,{onChange:(_key,value)=>{
  if(value===fieldId)return;
  fieldId=value;subjectName='';subjectId='';editingName=false;renderSubject(!!fieldId&&!known().length);
  onChange?.();
 }});
 renderSubject(initial.editingName===true);
 const snapshot=()=>({fieldId,domain:fieldId?(editingName?dialogValue(layer,subjectInputKey):subjectName):'',subjectId:fieldId&&!editingName?subjectId:'',editingName});
 return {
  value({clear=false}={}){
   if(!fieldId)return clear?{fieldId:'',domain:''}:undefined;
   const current=snapshot(),domain=current.domain.trim();
   if(current.editingName&&!domain){subjectHost.querySelector('input')?.focus();throw Error('请填写新学科的名称。');}
   return {fieldId,domain,...(current.subjectId&&{subjectId:current.subjectId})};
  },
  snapshot
 };
}

function editTopicBody(state,id,info,pending){
 const artwork=homeTopicArtwork(state,id);
 const counts=[['materials','份资料'],['questions','道题目'],['records','条关联记录'],['imports','项导入内容']];
 const name=field('主题名称','topic-name',pending?.name??info.name,{attrs:'maxlength="60" placeholder="例如：计算机入门"'});
 const prefix=field('题号简称','topic-question-prefix',pending?.questionPrefix??info.questionPrefix,{
  attrs:'maxlength="8"',hint:'改简称后，旧题号仍可搜索。'
 });
 const resumed=pending&&(pending.name!==info.name||pending.questionPrefix!==info.questionPrefix||pending.asset||pending.assignmentDraft);
 return `<div class="topic-editor-c" data-topic-editor>
  <div class="topic-editor-c-grid">
   <div class="topic-editor-c-fields">
    <section class="topic-editor-c-section"><h3>基本信息</h3>${name}${prefix}<p class="topic-editor-c-sequence" data-topic-editor-sequence></p></section>
    <section class="topic-editor-c-section"><h3>领域归属</h3>${topicAssignmentFields()}</section>
   </div>
   <aside class="topic-editor-c-preview" aria-label="主题预览">
    <header class="topic-editor-c-preview-heading"><h3>主题预览</h3><span data-topic-editor-number></span></header>
    <div class="topic-editor-c-card">
     <img class="topic-editor-c-cover" src="${h(artwork.src||defaultCover)}" alt="" draggable="false">
     <div class="topic-editor-c-card-content">
      <span class="topic-editor-c-avatar" data-topic-icon-preview data-topic-editor-icon-preview aria-hidden="true">${pending?.asset?icon(pending.asset):topicIcon(state,id)}</span>
      <h3 class="topic-editor-c-preview-name" data-topic-editor-preview-name></h3>
      <p class="topic-editor-c-preview-scope" data-topic-editor-preview-scope></p>
      <div class="topic-editor-c-actions">
       <button type="button" class="action-button" data-topic-icon data-topic-editor-art="icon" aria-haspopup="menu" aria-expanded="false">${icon('Pencil')}更换图标</button>
       <button type="button" class="action-button" data-topic-editor-art="cover" aria-haspopup="menu" aria-expanded="false">${icon('Image')}更换封面</button>
      </div>
     </div>
    </div>
   </aside>
  </div>
  <div class="topic-editor-c-stats" role="group" aria-label="关联内容（题目含归档）">${counts.map(([key,label])=>
   `<div class="topic-editor-c-stat"><strong>${h(info.counts[key])}</strong><span>${label}</span></div>`).join('')}</div>
  ${resumed?`<div class="topic-editor-c-draft">${note('未保存的主题修改已带回，请确认后保存。')}</div>`:''}
 </div>`;
}

function mountTopicPreview(layer,state,assignmentEditor){
 const name=layer.querySelector('[data-topic-editor-preview-name]');
 const scope=layer.querySelector('[data-topic-editor-preview-scope]');
 const sequence=layer.querySelector('[data-topic-editor-sequence]');
 const number=layer.querySelector('[data-topic-editor-number]');
 const cover=layer.querySelector('.topic-editor-c-cover');
 cover.addEventListener('error',()=>{if(cover.getAttribute('src')!==defaultCover)cover.src=defaultCover;},{once:true});
 const fields=new Map((state.galaxy?.fields||[]).map(field=>[field.id,field.name]));
 const update=()=>{
  const {fieldId,domain}=assignmentEditor.snapshot();
  const prefix=dialogValue(layer,'topic-question-prefix').normalize('NFKC').trim();
  const sample=(prefix||'题号')+'-12';
  name.textContent=dialogValue(layer,'topic-name').trim()||'主题名称';
  scope.textContent=[fields.get(fieldId),domain.trim()||'归属待确认'].filter(Boolean).join(' › ');
  sequence.textContent='题号预览 '+sample;
  number.textContent=sample;
 };
 layer.querySelector('[data-topic-editor]').addEventListener('input',update);
 update();
 return update;
}

export function createTopicManager({rpc,getState,afterDelete,onClose,afterAssign=onClose,customize,bind,uploadIcon,generateCover}){
 let target='',deleteButton=null;const drafts=new Map();
 const scope=info=>`<div class="topic-management-summary"><strong>${h(info.name)}</strong><p>${info.counts.materials}份资料 · ${info.counts.questions}道题目（含归档）</p><p class="muted">${info.counts.records}条关联记录 · ${info.counts.imports}项导入内容</p></div>`;
 async function remove(id){
  const info=await rpc('topic.inspect',{id});
  if(info.busy)throw Error('仍有任务正在进行，请完成或停止后再删除主题');
  // Closing the previous dialog re-renders the page and resets combo registrations.
  // Finish that before constructing the new dialog's combo.
  closeDialog({force:true});const operationKey=uid();target='';
  const layer=showDialog({title:info.requiresTarget?'迁移内容并删除主题':'删除空主题',
   body:scope(info)+(info.requiresTarget?combo('接收主题','topic-manager.target','',[{value:'',label:'请选择接收主题'},...Object.entries(getState().knowledge).filter(([key])=>key!==id).map(([value,label])=>({value,label}))])+(Object.keys(getState().knowledge).length===1?'<p class="muted">请先取消并新增一个接收主题，再迁移这些内容。</p>':''):'<p>此主题没有需要迁移的关联内容。</p>')+
    note('只移除主题分类，不删除原始资料文件、题目或作答记录。接收主题保留自己的图标和封面；原主题的图标分析需重新核对。','warn')+
    '<p class="muted">删除后该主题将从各处选择列表中移除。若有学习包恢复预览引用它，该预览会失效，需要重新导入核对。</p>',
   confirm:info.requiresTarget?'确认迁移并删除':'确认删除',onConfirm:async()=>{
    const result=await rpc('topic.delete',{id,expectedName:info.name,expectedRevision:info.revision,targetId:target,confirm:true,operationKey});
    await afterDelete(id,result.targetId);
    toast(result.targetId?'已迁移到“'+result.targetName+'”，并删除主题“'+result.name+'”。':'已删除空主题“'+result.name+'”。');return true;
   },onClose:()=>{deleteButton=null;onClose();}});
  deleteButton=layer.querySelector('[data-dialog="confirm"]');if(info.requiresTarget)deleteButton.disabled=true;
 }
 const manager={
  setField(key,value){if(key!=='topic-manager.target')return false;target=value;if(deleteButton)deleteButton.disabled=!value;return true;},
  remove,
  resume(id){
   const pending=drafts.get(id);
   if(!pending)return;
   const version=getState().topicIcons?.[id]?.version||0;
   if(pending.iconVersion!==version)Object.assign(pending,{asset:undefined,iconVersion:version});
   return manager.manage(id);
  },
  async manage(id){
   const info=await rpc('topic.inspect',{id}),operationKey=uid(),snapshot=getState(),pending=drafts.get(id);
   const expectedAssignment=pending?.assignmentDraft?pending.expectedAssignment:info.assignment;
   const originalChoice=assignmentChoice(expectedAssignment,snapshot.galaxy?.fields);
   const draft={asset:pending?.asset};
   let assignmentEditor,updatePreview,result,leavingForEditor=false;
   const iconVersion=pending?.iconVersion??snapshot.topicIcons?.[id]?.version??0;
   function leaveForEditor(layer,open){
    const choice=assignmentEditor.snapshot();
    drafts.set(id,{name:dialogValue(layer,'topic-name'),questionPrefix:dialogValue(layer,'topic-question-prefix'),
     asset:draft.asset,iconVersion,expectedName:pending?.expectedName??info.name,expectedQuestionPrefix:pending?.expectedQuestionPrefix??info.questionPrefix,
     ...(!sameChoice(choice,originalChoice)&&{assignmentDraft:choice,expectedAssignment})});
    leavingForEditor=true;
    closeDialog({restore:false});
    return open();
   }
   const layer=showDialog({title:'编辑主题',body:editTopicBody(snapshot,id,info,pending),wide:true,
    confirm:'保存主题',
    onConfirm:async layer=>{
     const choice=assignmentEditor.value({clear:true});
     result=await rpc('topic.rename',{id,name:dialogValue(layer,'topic-name'),expectedName:pending?.expectedName??info.name,
      questionPrefix:dialogValue(layer,'topic-question-prefix'),expectedQuestionPrefix:pending?.expectedQuestionPrefix??info.questionPrefix,
      icon:draft.asset,expectedIconVersion:iconVersion,operationKey,...(!sameChoice(choice,originalChoice)&&{assignment:choice,expectedAssignment})});
     toast('主题已保存。');return true;
    },onClose:()=>{
     if(!leavingForEditor)drafts.delete(id);
     if(result&&Object.hasOwn(result,'assignment'))Promise.resolve().then(()=>afterAssign(id,result.assignment)).catch(error=>toast(error.message,true));
     else onClose();
    }});
   assignmentEditor=mountTopicAssignmentFields(layer,snapshot,pending?.assignmentDraft||originalChoice,{onChange:()=>updatePreview()});
   updatePreview=mountTopicPreview(layer,snapshot,assignmentEditor);
   const previewIcon=layer.querySelector('[data-topic-editor-icon-preview]');
   const openBuiltIn=button=>openTopicIconPicker(button,{state:snapshot,topic:id,selected:draft.asset,onChoose:asset=>{
    draft.asset=asset;
    previewIcon.innerHTML=asset===undefined?topicIcon(snapshot,id):icon(asset);
   },onCustom:()=>leaveForEditor(layer,()=>customize(id))});
   const openGallery=category=>{
    leaveForEditor(layer,()=>bind(id,category,saved=>{
     if(saved&&category==='topic'){
      const draft=drafts.get(id);
      if(draft)Object.assign(draft,{asset:undefined,iconVersion:getState().topicIcons?.[id]?.version||0});
     }
     Promise.resolve().then(()=>manager.resume(id)).catch(error=>toast(error.message,true));
    }));
   };
   const iconChoices=[
    {label:'内置图标',icon:'LayoutGrid',select:openBuiltIn},
    {label:'从图库选图标',icon:'Image',select:()=>openGallery('topic')},
    ...(uploadIcon?[{label:'上传图标',icon:'Upload',select:()=>leaveForEditor(layer,()=>uploadIcon(id))}]:[]),
    {label:'AI 生成图标',icon:'ImageModelSparkle',select:()=>leaveForEditor(layer,()=>customize(id))}
   ];
   const coverChoices=[{label:'从图库选封面',icon:'Image',select:()=>openGallery('home')},
    ...(generateCover?[{label:'AI 生成封面',icon:'ImageModelSparkle',select:()=>leaveForEditor(layer,()=>generateCover(id))}]:[])];
   for(const button of layer.querySelectorAll('[data-topic-editor-art]'))button.addEventListener('click',()=>{
    const isIcon=button.dataset.topicEditorArt==='icon';
    openActionMenu(button,isIcon?iconChoices:coverChoices,{label:isIcon?'更换图标':'更换封面',preferredWidth:168,onSelect:item=>item.select(button)});
   });
  }
 };
 return manager;
}
