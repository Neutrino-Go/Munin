import {button, combo, dialogValue, empty, field, h, icon, nav, note, pill, showDialog} from './ui.js';
import {materialRoot} from './config.js';
import {showWordTemplatePicker,wordTemplateName} from './word-template-picker.js';

const prefix = 'knowledgeWorkflow.';
const rpcPrefix = 'knowledge.workflow.';
const steps = [
  ['setup', '保存权限'],
  ['chat', '问答落盘'],
  ['review', '差异审核'],
  ['backup', '统一备份'],
];
const modes = {original:'编辑原文件', managed:'创建副本，仅编辑副本'};
const operationLabels = {
  word: {title:'补入 Word', icon:'FileText'},
  term: {title:'补充术语', icon:'BookOpen'},
  link: {title:'添加超链接', icon:'Link'},
  sync: {title:'同步为 Munin 知识点', icon:'Layers'},
  quiz: {title:'生成待审练习题', icon:'NotebookPen'},
};
const sourceChangeCodes = ['FILE_CHANGED','FILE_MISSING','SOURCE_CHANGED','REBIND'];
const vkey = key => prefix+key;
const action = (label, name, value='', options={}) => button(label, vkey(name), value, options);
const wordFile = material => material?.extension==='docx'||material?.type==='Word'&&/\.docx$/i.test(material.name||'');
const completedId = item => typeof item==='string' ? item : item?.id||item?.action;
const itemTitle = id => operationLabels[id]?.title||id;
const isMode = mode => Object.hasOwn(modes,mode);
const asText = value => Array.isArray(value)?value.map(asText).filter(Boolean).join('\n'):typeof value==='string'?value:String(value?.text??value?.content??'');
const locationKey = root => JSON.stringify([root.id,root.version,root.displayPath,root.managedDirectory]);
const blank = rootId => ({
  rootId, mode:'', materialId:'', review:null, decision:'', manualText:'',
  includeOriginals:true, backupKind:'full', backupReceipt:null,
});

function materialScope(materials, rootId) {
  return (materials||[]).filter(material=>wordFile(material)&&material.rootId===rootId);
}
function selectReviewMaterial(draft, material) {
  draft.materialId=material?.id||'';
  draft.review=null;
  draft.decision='';
  draft.manualText='';
}
function materialCombo(workflow) {
  return combo('审核文档', vkey('materialId'), workflow.draft.materialId, workflow.materials.map(material=>({value:material.id,label:material.name})), {disabled:workflow.busy||!workflow.materials.length,placeholder:'请选择 Word'});
}
function block(title, description, content, className='') {
  return `<section class="card kw-card ${className}">
    <header class="kw-card-head"><h2>${h(title)}</h2>${description?`<p class="muted">${h(description)}</p>`:''}</header>
    ${content}
  </section>`;
}
function stepper(step, configured, busy) {
  return `<nav class="kw-steps" aria-label="知识整理流程">${steps.map(([id,label],index)=>{
    const current=id===step;
    return `<button type="button" class="kw-step" aria-label="第${index+1}步，${h(label)}" data-action="${vkey('step')}" data-value="${id}" ${current?'aria-current="step"':''} ${busy||(!configured&&id==='review')?'disabled':''}>
      <span class="kw-step-number" aria-hidden="true">${index+1}</span>${h(label)}
    </button>`;
  }).join('')}</nav>`;
}
function permissionOption(mode,workflow) {
  const original=mode==='original';
  return `<label class="kw-mode">
    <span class="kw-mode-title"><span class="kw-mode-icon">${icon(original?'FileText':'Copy')}</span>
      <span class="kw-mode-copy"><strong>${h(modes[mode])}</strong><span class="kw-mode-tag ${mode}">${original?'原件可写':'原件只读'}</span></span>
      <input type="radio" name="kw-document-mode" data-field="${vkey('mode')}" value="${mode}" ${workflow.draft.mode===mode?'checked':''} ${workflow.busy?'disabled':''} aria-label="${h(modes[mode])}">
    </span>
    <dl><dt>保存到</dt><dd>${original?'你原来的资料目录':'下方指定的副本目录'}</dd>
      <dt>怎么编辑</dt><dd>${original?'先备份，再写入原 Word 文件':'只写入副本，原件用于检查更新'}</dd></dl>
  </label>`;
}
function setup(workflow, capabilities) {
  const {root,busy,location,copyPath,permissionsChanged,draft,mode}=workflow;
  const rootReady=!!root?.displayPath&&!root.needsRebind;
  const managed=draft.mode==='managed';
  const canEdit=capabilities.desktop&&!busy;
  return `<section class="card kw-card kw-permission-card">
    <div class="kw-permission-root">
      <span class="kw-mode-icon">${icon('Folder')}</span>
      <div class="kw-path"><span>资料根目录</span><strong>${h(root?.displayPath||'尚未选择目录')}${root?.needsRebind?' · 待重新绑定':''}</strong></div>
      ${button(root?'更换目录':'选择目录','root.pick',root?.id||'',{disabled:!canEdit})}
    </div>
    ${rootReady?`<fieldset class="kw-permission-options"><legend>选择可以编辑的文件</legend>
      <div class="kw-mode-grid">${permissionOption('original',workflow)}${permissionOption('managed',workflow)}</div>
    </fieldset>
    ${managed?`<div class="kw-copy-location">
      <div class="kw-path"><span>副本保存路径</span>
        <strong aria-live="polite">${h(copyPath||(location?.error?'暂时无法读取路径':'正在读取目录…'))}</strong>
      </div>
      <div class="kw-permission-controls">
        ${action('更换路径','location.pick','',{disabled:!canEdit})}
        ${copyPath&&location?.defaultPath&&copyPath!==location.defaultPath?action('使用默认路径','location.default','',{cls:'quiet',disabled:!canEdit}):''}
        ${location?.error?action('重试','location.reload','',{cls:'quiet',disabled:!canEdit}):''}
      </div>
    </div>`:''}
    <p class="kw-permission-guard">${icon('ShieldCheck')}两种方式都要预览内容，经你确认后才会写入。</p>
    <footer class="kw-permission-footer">
      <p class="${mode&&!permissionsChanged?'is-saved':''}" aria-live="polite">${mode&&!permissionsChanged?'已保存 · '+h(modes[mode]):'按目录保存此权限。'}</p>
      ${action('保存权限','configure','',{primary:true,disabled:!canEdit||!permissionsChanged||!isMode(draft.mode)||(managed&&!copyPath)})}
    </footer>`:`<p class="kw-permission-guard">选择有效的资料根目录后，即可设置 Word 的保存与编辑权限。</p>`}
  </section>`;
}
function operationTargets(operation) {
  if(operation.id==='term')return operation.targets||[];
  if(operation.id==='link')return (operation.links||[]).flatMap(link=>[link.from,link.to]);
  return operation.target?[operation.target]:[];
}
function requiresWordWrite(operation) {
  return operationTargets(operation).some(target=>target?.kind==='newWord'||target?.kind==='appendedWord');
}
function targetLabel(target) {
  return [target?.materialName||target?.title,target?.chapterTitle,target?.point].filter(Boolean).join(' › ');
}
function operationPlacement(operation) {
  if(operation.id==='word'&&operation.kind==='create') {
    const filename=/\.docx$/i.test(operation.title)?operation.title:operation.title+'.docx';
    return '<small>主题 '+h(operation.topicName)+'</small><small>'+h([...(operation.folders||[]),filename].join('\\'))+'</small>';
  }
  if(operation.id==='link')return (operation.links||[]).map(link=>
    '<small class="kw-link-direction"><span>'+h(targetLabel(link.from))+'</span>'+icon('ArrowRight')+'<span class="kw-sr-only">指向</span><span>'+h(targetLabel(link.to))+'</span></small>').join('');
  const topic=operation.id==='sync'||operation.id==='quiz'?operation.target?.topicName:'';
  return (topic?'<small>主题 '+h(topic)+'</small>':'')+operationTargets(operation).map(target=>'<small>'+h(targetLabel(target))+'</small>').join('');
}
function operationTitle(operation) {
  if(operation.id==='word'&&operation.kind==='create')return '新建 '+operation.title;
  if(operation.id==='term'&&operation.term?.name)return '补充术语「'+operation.term.name+'」';
  return itemTitle(operation.id);
}
function operationRows(context,busy) {
  const {operations,selected,completed,key,templateId}=context;
  const remaining=operations.filter(operation=>!completed.includes(operation.id));
  const all=remaining.length>0&&remaining.every(operation=>selected.includes(operation.id));
  const row=operation=>{
    const id=operation.id;
    const done=completed.includes(id);
    const chosen=selected.includes(id);
    const needsWord=requiresWordWrite(operation)&&!selected.includes('word')&&!completed.includes('word');
    const disabled=done||busy||needsWord;
    const picker=operation.kind==='create'&&chosen&&!done?action(
      icon('FileText')+(wordTemplateName(templateId)||'选择 Word 模板'),'template',key,{cls:'quiet',disabled}):'';
    const fieldKey=vkey('operation.'+id+'.'+key);
    return `<div class="kw-operation-row"><label class="kw-operation">
      <input type="checkbox" data-field="${h(fieldKey)}" ${done||chosen?'checked':''} ${disabled?'disabled':''}>
      ${icon(operationLabels[id].icon)}<span><strong>${h(operationTitle(operation))}</strong>
      ${operationPlacement(operation)}<small class="kw-operation-reason">${h(operation.reason)}</small>
      ${needsWord?'<small>先勾选本轮 Word 操作。</small>':''}</span>
      ${done?pill('已完成'):''}
    </label>${picker}</div>`;
  };
  return `<div class="kw-operation-tools"><strong>整理这轮问答</strong>
    ${action(icon('CopyCheck')+(all?'取消全选':'全选'),'all',key,{cls:'quiet',disabled:busy||!remaining.length})}</div>
    <fieldset class="kw-operations"><legend class="kw-sr-only">选择落盘操作</legend>${operations.map(row).join('')}</fieldset>`;
}
function receiptView(receipt,material,route) {
  if(!receipt)return '';
  const done=(receipt.completed||[]).map(item=>item.title||itemTitle(completedId(item))).filter(Boolean);
  const errors=(receipt.errors||[]).map(item=>item.message||item.error?.message||String(item)).filter(Boolean);
  const returnLocation={...route};
  const links=(receipt.materialId&&receipt.path?nav(icon('FileText')+'查看资料',{name:'material',id:receipt.materialId,returnLocation},{cls:'quiet'}):'')+
    (receipt.nodeId&&material?nav(icon('Layers')+'查看知识点',{name:'map',topic:material.topic,materialId:material.id,nodeId:receipt.nodeId,view:'detail',returnLocation},{cls:'quiet'}):'')+
    (receipt.questionIds?.length?nav(icon('NotebookPen')+'查看待审题目',{name:'edit',id:receipt.questionIds[0],returnLocation},{cls:'quiet'}):'');
  return (done.length?`<div class="kw-result" role="status">${icon('CircleCheck')}<div><strong>已完成所选操作</strong>
    <p>${h(done.join(' · '))}</p>${receipt.path?`<p class="kw-word-result-path">${h(receipt.path)}</p>`:''}${links?`<div class="kw-source-list">${links}</div>`:''}</div></div>`:'')+
    (errors.length?note(errors.join('；'),'warn'):'');
}
function chat(root,mode) {
  const setup=mode?'':'<div class="kw-chat-permission"><p class="muted">你可以先问答，需要整理到 Word 时再设置写入权限。</p>'+
   button(icon('ShieldCheck')+'设置 Word 写入权限',vkey('step'),'setup',{cls:'kw-chat-permission-action'})+'</div>';
  return setup+`<div id="kw-assistant-host" class="kw-assistant-host" data-workflow-root="${h(root?.id)}"></div>`;
}
function compareColumn(title,value,className='') {
  const text=asText(value);
  return `<div class="kw-diff-column ${className}"><h3>${h(title)}</h3><p>${h(text||'（无内容）')}</p></div>`;
}
export function documentReviewChanges(info, mode) {
  const changes=info.changes||[];
  const threeWay=mode==='managed'&&!info.formalOnly;
  return changes.map((change,index)=>`<article class="kw-change">
    <header><strong>${h(change.title||'改动 '+(index+1))}</strong>${pill(change.kind==='conflict'?'内容冲突':info.formalOnly?'托管稿改动':'外部改动',change.kind==='conflict'?'warn':'')}</header>
    <div class="kw-diff-grid ${threeWay?'three-way':''}">
      ${compareColumn(threeWay?'上次纳入的原件':'上次索引',change.baseline,'is-base')}
      ${threeWay?compareColumn('当前托管稿',change.managed):''}
      ${compareColumn(info.formalOnly?'当前托管稿':'现在的原文件',change.external,'is-change')}
    </div>
  </article>`).join('');
}
export function documentReviewOptions(info, mode) {
  if(info?.kind!=='conflict'||mode!=='managed')return [];
  return [
    {id:'keep',label:'保留托管稿'},
    ...(info.canAdopt!==false?[{id:'adopt',label:info.replacement?'使用原文件替换托管稿':'采用原文件'}]:[]),
    ...(info.canManual?[{id:'manual',label:'手动合并'}]:[]),
  ];
}
function reviewBody(workflow) {
  const {draft,busy}=workflow;
  const info=draft.review;
  if(!info)return empty('扫描后查看原文件与已处理版本的差异。');
  if(info.kind==='error')return note(info.message,'warn');
  if(info.kind==='unchanged')return `<div class="kw-result" role="status">${icon('CircleCheck')}<div><strong>${h(info.resolved?'审核结果已保存':'没有新增差异')}</strong><p>${h(info.message||(info.hasSource===false?'当前文档由 Munin 创建，暂无关联原件。':'已检查所选文档。'))}</p></div></div>`;
  if(info.kind==='missing')return note(workflow.mode==='managed'?'原文件失联。仍可使用托管 Word。':'原文件失联。重新关联后可写入 Word，也可以单独同步知识点或生成待审题目。','warn')+
    `<div class="kw-actions">
      ${workflow.mode==='managed'&&workflow.material?button(icon('FileText')+'查看托管稿','material.open',workflow.material.id,{cls:'quiet',disabled:busy}):''}
      ${action(icon('Link')+'重新关联','relink','',{primary:true,disabled:busy})}</div>`;
  const conflict=info.kind==='conflict', managed=workflow.mode==='managed', replacement=info.replacement===true;
  const decisions=documentReviewOptions(info,workflow.mode);
  const noteText=replacement?'采用此改动会用原文件替换当前托管稿，请核对两份内容。':conflict?'原文件与正式稿改了同一个位置。':'核对外部更新，确认后刷新正式稿和索引。';
  return note(info.message||noteText,conflict||replacement?'warn':'')+
    `<div class="kw-changes">${documentReviewChanges(info,workflow.mode)}</div>`+
    (decisions.length?`<fieldset class="kw-decisions"><legend class="kw-sr-only">选择合并结果</legend>
      ${decisions.map(({id,label})=>`<label><input type="radio" name="kw-resolution" data-field="${vkey('decision')}" value="${id}" ${draft.decision===id?'checked':''} ${busy?'disabled':''}>${h(label)}</label>`).join('')}</fieldset>`:'')+
    (draft.decision==='manual'?field('合并后的正文',vkey('manualText'),draft.manualText,{area:true,attrs:'rows="4"'}):'')+
    `<div class="kw-actions">${action(icon('Check')+(info.formalOnly?'更新托管稿索引':conflict&&managed?'确认合并':'采用外部更新'),'resolve','',{primary:true,disabled:busy||(!conflict&&info.canAdopt===false)||(conflict&&managed&&!draft.decision)})}</div>`;
}
function review(workflow,capabilities) {
  const {busy,material}=workflow;
  return block('检查原文件变化','扫描所选文档，审核仍未处理的改动。',
    `<div class="kw-scan-tools">${materialCombo(workflow)}
      ${action(icon('RefreshCw')+'扫描原文件','scan','',{disabled:!material||busy||!capabilities.desktop})}
    </div>${reviewBody(workflow)}
    <div class="kw-actions">${action(icon('ArrowLeft')+'返回问答落盘','step','chat',{cls:'quiet',disabled:busy})}
      ${action(icon('ArrowRight')+'前往统一备份','step','backup',{cls:'quiet',disabled:busy})}</div>`,'kw-review');
}
function backup(workflow,capabilities) {
  const {draft,busy,backupStatus}=workflow;
  const canIncrement=Boolean(backupStatus?.baseName);
  const choose=(id,title,detail,symbol)=>`<label class="kw-mode">
    <span class="kw-mode-icon">${icon(symbol)}</span>
    <span class="kw-mode-copy"><strong>${h(title)}</strong><small>${h(detail)}</small></span>
    <input type="radio" data-field="${vkey('backupKind')}" name="kw-backup-kind" value="${id}" ${draft.backupKind===id?'checked':''} ${busy||id==='incremental'&&!canIncrement?'disabled':''}>
  </label>`;
  const receipt=draft.backupReceipt||backupStatus?.recent?.[0];
  return block('统一备份','Word、资料附件和 Munin 知识库从这里一起备份。',
    `<fieldset class="kw-mode-grid"><legend class="kw-sr-only">备份方式</legend>
      ${choose('incremental','日常增量',canIncrement?'保存自完整备份后的变化。恢复时需对应完整学习包。':backupStatus?'先导出一份完整学习包。':'正在读取备份记录…','Clock')}
      ${choose('full','完整迁移','导出可独立恢复的加密学习包，适合换电脑。','ArchiveBox')}
    </fieldset>
    <label class="kw-include"><input type="checkbox" data-field="${vkey('includeOriginals')}" ${draft.includeOriginals?'checked':''} ${busy?'disabled':''}>
      <span><strong>纳入关联原件</strong><small>托管副本随学习包保存。可选择同时保存资料根目录下的关联原件。</small></span>
    </label>
    <div class="kw-actions">
      ${button(icon('Upload')+'导入学习包','package.import','',{cls:'quiet',disabled:busy||!capabilities.desktop})}
      ${action(icon('ArchiveBox')+'生成备份','backup','',{primary:true,disabled:busy||!capabilities.desktop})}</div>
    ${receipt?`<div class="kw-result" role="status">${icon('CircleCheck')}<div><strong>${draft.backupReceipt?'备份已生成':'最近备份'}</strong><p>${h(receipt.name)}${receipt.baseName?' · 基于 '+h(receipt.baseName):''}</p>
      ${action(icon('Eye')+'预览可恢复内容','backup.preview',receipt.id,{cls:'quiet',disabled:busy||!receipt.id})}</div></div>`:''}`,'kw-backup');
}
export function renderKnowledgeWorkflow({route,workflow,capabilities}) {
  if(!workflow)return '';
  const {step,mode,busy,root}=workflow;
  const parts={setup:()=>setup(workflow,capabilities),chat:()=>chat(root,mode),review:()=>review(workflow,capabilities),backup:()=>backup(workflow,capabilities)};
  const setupStep=step==='setup';
  return `<section class="kw-workspace" aria-label="整理入库" aria-busy="${busy}">
    <header class="kw-title"><div><h1>${setupStep?'资料保存与编辑权限':'整理入库'}</h1><p class="muted">${setupStep?'决定整理后的 Word 存在哪里，以及 Munin 是否可以修改你的原文件。':h(root?.name||'资料库')+(mode?' · '+h(modes[mode]):'')}</p></div>
      ${route.returnLocation?nav(icon('ArrowLeft')+'返回',route.returnLocation,{cls:'quiet'}):''}</header>
    ${stepper(step,mode,busy)}<div class="kw-stage kw-stage-${step}">${parts[step]()}</div>
  </section>`;
}

function planMarkup(plan, mode) {
  const rows=(plan.operations||[]).map(operation=>`<article class="kw-plan-operation"><strong>${h(operation.title||itemTitle(completedId(operation)))}</strong>
    ${operation.path||operation.location?`<small>${h(operation.path||operation.location)}</small>`:''}
    ${operation.reason?`<small>${h(operation.reason)}</small>`:''}
    ${operation.content||operation.preview?`<p>${h(asText(operation.content||operation.preview))}</p>`:''}</article>`).join('');
  const facts=(plan.references||[]).map(reference=>`<li><strong>${h(reference.materialName)}</strong><p>${h(reference.excerpt)}</p></li>`).join('');
  return (plan.summary?`<p>${h(asText(plan.summary))}</p>`:'')+
    `<div class="kw-plan-operations">${rows}</div>`+
    (plan.before?`<details class="kw-plan-reference"><summary>查看写入位置的原文</summary><p>${h(plan.before)}</p></details>`:'')+
    (facts?`<details class="kw-plan-reference"><summary>核对本轮问答依据</summary><ul>${facts}</ul></details>`:'')+
    (plan.reviewRequired?note('本轮回答没有可定位的本地原文依据，请先人工核对。','warn'):'')+
    (mode==='original'&&plan.operations?.some(item=>['word','link','term'].includes(item.id))?note('写入前检查原件，修改前为原件创建保护备份。'):'')+
    `<label class="kw-confirm"><input type="checkbox" data-field="kw-confirmed">我已核对本次新增的知识内容</label>`;
}
function restoreMarkup(backup) {
  return `<p>${h(backup.name)}${backup.baseName?' · 恢复时需要 '+h(backup.baseName):''}</p>
    <dl class="kw-backup-counts">
      <div><dt>文档</dt><dd>${h(backup.sourceCount||0)} 份</dd></div>
      <div><dt>索引章节</dt><dd>${h(backup.sectionCount||0)} 节</dd></div>
      <div><dt>题库</dt><dd>${h(backup.questionCount||0)} 题</dd></div>
      <div><dt>学习记录</dt><dd>${h(backup.sessionCount||0)} 次</dd></div>
      <div><dt>图片与图标</dt><dd>${h(backup.bitmapCount||0)} 项</dd></div>
      <div><dt>加密凭据</dt><dd>${h(backup.credentialCount||0)} 项</dd></div>
    </dl>${backup.excludedSourceCount?note(backup.excludedSourceCount+' 份未纳入的原件需在恢复后重新关联。'):''}
    ${backup.missingDocumentCount?note(backup.missingDocumentCount+' 项原文或索引未能纳入。','warn'):''}`;
}

export function createKnowledgeWorkflowController({rpc,getState,getRoute,navigate,render,canWrite=()=>true}) {
  let draft=blank(''), entry='', busy=false, backupStatus=null, backupStatusPending=false;
  const locations=new Map();
  const proposalDrafts=new Map();
  const getCurrent=()=>snapshot(getState(),getRoute());
  const repaint=()=>{if(getRoute().name==='knowledgeWorkflow')render();};
  function snapshot(state,route) {
    const roots=state.roots||[], materials=state.materials||[];
    const selectedMaterial=materials.find(material=>material.id===route.materialId);
    const contextRoot=roots.find(root=>root.id===selectedMaterial?.rootId);
    const activeRoot=roots.find(root=>root.id===route.rootId)||contextRoot||materialRoot(state);
    const nextEntry=JSON.stringify([activeRoot?.id,activeRoot?.displayPath,activeRoot?.needsRebind,route.materialId]);
    if(nextEntry!==entry) {
      entry=nextEntry;
      const root=activeRoot;
      draft=blank(root?.id||'');
      draft.mode=isMode(root?.documentMode)?root.documentMode:'';
      const eligible=materialScope(materials,draft.rootId);
      selectReviewMaterial(draft,eligible.find(material=>material.id===selectedMaterial?.id)||eligible[0]);
    }
    const root=roots.find(root=>root.id===draft.rootId);
    const matching=materialScope(materials,root?.id);
    const material=matching.find(item=>item.id===draft.materialId);
    const mode=isMode(root?.documentMode)?root.documentMode:'';
    const requestedStep=route.step||(mode?'setup':'chat');
    const step=steps.some(([id])=>id===requestedStep)&&(mode||requestedStep!=='review')?requestedStep:'setup';
    const location=step==='setup'&&draft.mode==='managed'&&root?.displayPath&&!root.needsRebind?loadLocation(root):null;
    const copyPath=draft.copyDirectory===null?location?.defaultPath:draft.copyDirectory||location?.path;
    const permissionsChanged=draft.mode!==mode||draft.mode==='managed'&&draft.copyDirectory!==undefined&&copyPath!==location?.path;
    if(step==='backup'&&!backupStatus&&!backupStatusPending)loadBackupStatus();
    return {draft,root,roots,materials:matching,material,mode,step,busy,backupStatus,location,copyPath,permissionsChanged};
  }
  function readProposal(record,message,job,root) {
    const proposal=job?.result?.workflowProposal;
    if(!record?.id||!message?.id||job?.status!=='succeeded'||!root||proposal?.rootId!==root.id||!Array.isArray(proposal.operations))return null;
    const operations=proposal.operations.filter(operation=>operation&&Object.hasOwn(operationLabels,operation.id)&&typeof operation.reason==='string'&&operation.reason.trim());
    if(!operations.length)return null;
    const key=encodeURIComponent(JSON.stringify([record.id,message.id]));
    const saved=proposalDrafts.get(key);
    const completed=[...new Set([...(job.result.workflowCompleted||[]),...(saved?.receipt?.completed||[])].map(completedId).filter(Boolean))];
    const selected=(saved?.selected||[]).filter(id=>operations.some(operation=>operation.id===id)&&!completed.includes(id));
    return {key,record,message,operations,completed,selected,templateId:saved?.templateId,receipt:saved?.receipt,root};
  }
  function findProposal(key,current) {
    if(getRoute().name!=='knowledgeWorkflow'||current.step!=='chat'||!current.mode||!canWrite()||busy||!key)return null;
    const [threadId,messageId]=JSON.parse(decodeURIComponent(key));
    const state=getState();
    const record=state.conversations?.find(item=>item.id===threadId);
    if(record?.archivedAt)return null;
    const message=record?.messages?.find(item=>item.id===messageId);
    const job=message&&state.jobs?.find(item=>item.id===message.jobId);
    return readProposal(record,message,job,current.root);
  }
  function answerPlan(record,message,job) {
    const route=getRoute();
    if(route.name!=='knowledgeWorkflow'||route.step!=='chat')return '';
    const state=getState();
    const root=state.roots?.find(item=>item.id===draft.rootId);
    const context=readProposal(record,message,job,root);
    if(!context)return '';
    const receipt=context.receipt;
    const material=receipt&&state.materials?.find(item=>item.id===receipt.materialId);
    const disabled=busy||!canWrite()||!!record.archivedAt;
    const templateNeeded=needsTemplate(context);
    return `<section class="kw-answer-plan" aria-label="整理这轮问答">
      ${operationRows(context,disabled)}
      ${receiptView(receipt,material,route)}
      ${context.operations.some(operation=>!context.completed.includes(operation.id))?`<footer class="kw-actions">
        <span role="status">已选 ${context.selected.length} 项</span>
        ${action('预览所选操作'+icon('ArrowRight'),'preview',context.key,{primary:true,disabled:disabled||!context.selected.length||templateNeeded&&!context.templateId})}
      </footer>`:''}
    </section>`;
  }
  function needsTemplate(context) {
    return context.selected.includes('word')&&context.operations.some(operation=>operation.id==='word'&&operation.kind==='create');
  }
  function saveProposal(context,patch) {
    proposalDrafts.set(context.key,{selected:context.selected,templateId:context.templateId,receipt:context.receipt,...patch});
  }
  function focusProposalAction(name,key) {
    const controls=document.getElementById('kw-assistant-host')?.querySelectorAll('button[data-action]:not(:disabled)')||[];
    [...controls].find(control=>control.dataset.action===vkey(name)&&control.dataset.value===key)?.focus({preventScroll:true});
  }
  function pickTemplate(context) {
    showWordTemplatePicker({
      templateId:context.templateId,
      onSelect:templateId=>{saveProposal(context,{templateId});repaint();},
      onClose:()=>focusProposalAction('template',context.key),
    });
  }
  function fieldChanged(key,value) {
    if(!key.startsWith(prefix))return false;
    const name=key.slice(prefix.length), current=getCurrent();
    if(busy)return true;
    if(name.startsWith('operation.')) {
      const [,id]=name.split('.',2);
      const context=findProposal(name.slice(('operation.'+id+'.').length),current);
      if(!context||!context.operations.some(operation=>operation.id===id)||context.completed.includes(id))return true;
      const selected=value===true?[...new Set([...context.selected,id])]:context.selected.filter(item=>item!==id);
      const next={...context,selected:selected.filter(item=>value===true||id!=='word'||!requiresWordWrite(context.operations.find(operation=>operation.id===item)))};
      saveProposal(next,{});
      repaint();
      if(id==='word'&&value===true&&needsTemplate(next)&&!next.templateId)pickTemplate(next);
      return true;
    } else if(name==='materialId') selectReviewMaterial(draft,current.materials.find(material=>material.id===value));
    else if(['manualText','includeOriginals'].includes(name)) {
      draft[name]=value;
      return true;
    } else if((name==='mode'&&isMode(value))||(name==='backupKind'&&['full','incremental'].includes(value))||
      (name==='decision'&&['adopt','keep','manual'].includes(value))) draft[name]=value;
    else return true;
    const origin=typeof document==='undefined'?null:document.activeElement;
    repaint();
    if(origin?.dataset.field===key&&!origin.isConnected){
      const controls=document.querySelectorAll('.kw-workspace input[data-field]');
      [...controls].find(input=>input.dataset.field===key&&input.value===origin.value)?.focus({preventScroll:true});
    }
    return true;
  }
  async function run(work) {
    if(busy)return;
    busy=true;
    repaint();
    try { return await work(); }
    finally { busy=false; repaint(); }
  }
  const command=(name,data)=>rpc(rpcPrefix+name,data);
  const go=step=>navigate({...getRoute(),name:'knowledgeWorkflow',step});
  function loadLocation(root) {
    const key=locationKey(root);
    if(!locations.has(key)) {
      locations.set(key,null);
      Promise.resolve().then(()=>command('document.location',{rootId:root.id})).then(result=>{
        locations.set(key,result);
      }).catch(error=>{locations.set(key,{error:error.message});}).finally(repaint);
    }
    return locations.get(key);
  }
  function loadBackupStatus() {
    backupStatusPending=true;
    Promise.resolve().then(()=>command('backup.status',{})).then(result=>{
      backupStatus=result||{};
      if(backupStatus.baseName===null)draft.backupKind='full';
    }).catch(()=>{backupStatus={};}).finally(()=>{backupStatusPending=false;repaint();});
  }
  async function scanReview(current, target) {
    target.review=await command('document.scan',{materialId:missingMaterial(current)});
    target.decision='';
    target.manualText='';
  }
  async function handleSourceChange(error,current,context) {
    const target=current.draft;
    if(!sourceChangeCodes.includes(error.code)||draft!==target||getRoute().name!=='knowledgeWorkflow')return false;
    const pathTargets=context.operations.filter(operation=>context.selected.includes(operation.id)).flatMap(operationTargets);
    const id=error.details?.materialId||error.materialId||pathTargets.find(item=>item?.materialId)?.materialId;
    const material=current.materials.find(item=>item.id===id);
    if(!material)return false;
    selectReviewMaterial(target,material);
    await go('review');
    try { await run(()=>scanReview(getCurrent(),target)); }
    catch { target.review={kind:'error',message:error.message}; repaint(); }
    return true;
  }
  function missingMaterial(current) {
    if(!current.material) throw Error('请选择要审核的 Word。');
    return current.material.id;
  }
  async function handle(name,value) {
    if(!name.startsWith(prefix))return false;
    const current=getCurrent();
    const actionName=name.slice(prefix.length);
    if(actionName==='step') {
      if(steps.some(([id])=>id===value)&&(current.mode||value!=='review'))await go(value);
      return true;
    }
    if(actionName==='template') {
      const context=findProposal(value,current);
      if(context&&needsTemplate(context))pickTemplate(context);
      return true;
    }
    if(actionName==='location.pick'&&current.root) {
      await run(async()=>{
        const result=await command('document.location.pick',{rootId:current.root.id});
        if(!result.cancelled&&result.path&&getCurrent().draft===current.draft)draft.copyDirectory=result.path;
      });
    }
    if(actionName==='location.default'&&current.location?.defaultPath) {
      draft.copyDirectory=null;
      repaint();
    }
    if(actionName==='location.reload'&&current.root) {
      locations.delete(locationKey(current.root));
      repaint();
    }
    if(actionName==='configure') {
      if(!current.root||!isMode(draft.mode)||!current.permissionsChanged)return true;
      const mode=draft.mode;
      const managed=mode==='managed';
      const input={rootId:current.root.id,mode,expectedRootVersion:current.root.version??0};
      if(managed&&draft.copyDirectory!==undefined)input.managedDirectory=draft.copyDirectory;
      const destination=managed?current.copyPath:current.root.displayPath;
      if(!destination)throw Error('请先选择保存路径。');
      showDialog({
        title:'确认保存权限',
        body:`<div class="kw-path kw-confirm-destination"><span>${managed?'副本保存路径':'原文件目录'}</span><strong>${h(destination)}</strong></div>`+note(managed?
          'Munin 会创建 Word 副本，只编辑副本。原件用于检查更新。':
          '整理内容经你确认后，Munin 会先备份，再写入原 Word 文件。',managed?'info':'warn'),
        confirm:'确认保存',
        onConfirm:async()=>{
          await run(async()=>{
            await command('document.configure',input);
            locations.clear();
            if(draft===current.draft)delete draft.copyDirectory;
          });
          return true;
        },
      });
    }
    if(actionName==='all') {
      const context=findProposal(value,current);
      if(!context)return true;
      const available=context.operations.map(operation=>operation.id).filter(id=>!context.completed.includes(id));
      const selected=available.every(id=>context.selected.includes(id))?[]:available;
      const next={...context,selected};
      saveProposal(next,{});
      repaint();
      if(needsTemplate(next)&&!next.templateId)pickTemplate(next);
      else focusProposalAction('all',context.key);
    }
    if(actionName==='preview') {
      const context=findProposal(value,current);
      if(!context?.selected.length||needsTemplate(context)&&!context.templateId)return true;
      const data={threadId:context.record.id,messageId:context.message.id,rootId:current.root.id,actions:context.selected,templateId:context.templateId};
      let plan;
      try { plan=await run(()=>command('plan.preview',data)); }
      catch(error) { if(await handleSourceChange(error,current,context))return true; throw error; }
      if(!plan||draft!==current.draft||getRoute().name!=='knowledgeWorkflow'||getRoute().step!=='chat')return true;
      showDialog({title:'核对所选操作',body:planMarkup(plan,current.mode),wide:true,confirm:'执行所选操作',cancel:'返回修改',
        onConfirm:async layer=>{
          if(!layer.querySelector('[data-field="kw-confirmed"]')?.checked)throw Error('请先勾选「我已核对本次新增的知识内容」。');
          let result;
          try { result=await run(()=>command('plan.commit',{token:plan.token,confirmed:true})); }
          catch(error) { if(await handleSourceChange(error,current,context))return true; throw error; }
          const done=(result?.completed||[]).map(completedId).filter(Boolean);
          saveProposal(context,{receipt:result,selected:context.selected.filter(id=>!done.includes(id))});
          repaint();
          return true;
        }});
    }
    if(actionName==='scan') {
      const target=draft;
      await run(()=>scanReview(current,target));
    }
    if(actionName==='resolve') {
      const target=draft, info=target.review;
      if(!info?.token)throw Error('请重新扫描原文件。');
      const decision=info.kind==='conflict'&&current.mode==='managed'?target.decision:'adopt';
      const text=target.manualText.trim();
      if(decision==='manual'&&!text)throw Error('请填写合并后的正文。');
      const resolve=async()=>run(async()=>{
        const result=await command('document.resolve',{materialId:missingMaterial(current),token:info.token,decision,...(decision==='manual'?{text}:{})});
        target.review={kind:'unchanged',resolved:true,message:result?.message};
        target.decision='';
        target.manualText='';
      });
      if(decision==='adopt'&&info.replacement)showDialog({
        title:'采用原文件并替换托管稿？',body:note('请确认使用当前原文件作为正式版本。','warn'),confirm:'采用原文件',
        onConfirm:async()=>{await resolve();return true;}
      });else await resolve();
    }
    if(actionName==='relink') {
      const target=draft;
      await run(async()=>{
        const result=await command('document.relink',{materialId:missingMaterial(current)});
        if(result?.batchId){
          await navigate({name:'batch',id:result.batchId,returnLocation:{...getRoute()}});
        } else if(!result?.cancelled)await scanReview(current,target);
      });
    }
    if(actionName==='backup') {
      const target=draft, full=draft.backupKind==='full';
      showDialog({title:full?'导出完整加密学习包':'导出增量加密学习包',
        body:field(full?'设置学习包密码':'输入完整学习包的原密码','kw-password','',{type:'password',attrs:'maxlength="256" autocomplete="new-password"'})+
          (full?field('再次输入密码','kw-password-repeat','',{type:'password',attrs:'maxlength="256" autocomplete="new-password"'}):'')+
          note(full?'密码至少 8 个字符。导入时需要此密码。':'恢复时需要原完整包，并使用相同密码。'),
        confirm:'选择保存位置',onConfirm:async layer=>{
          const password=dialogValue(layer,'kw-password');
          if([...password].length<8||!password.trim())throw Error('请输入至少 8 个字符的学习包密码。');
          if(full&&password!==dialogValue(layer,'kw-password-repeat'))throw Error('两次密码输入不一致。');
          const result=await run(()=>command('backup',{kind:target.backupKind,includeOriginals:target.includeOriginals,password}));
          if(result?.saved){
            target.backupReceipt=result;
            loadBackupStatus();
          }
          repaint();
          return true;
        }});
    }
    if(actionName==='backup.preview') {
      const result=await command('backup.preview',{id:value});
      showDialog({title:'可恢复内容',body:restoreMarkup(result),confirm:'关闭',cancel:''});
    }
    return true;
  }
  return {
    snapshot,
    handle,
    field:fieldChanged,
    answerPlan,
    actions:['step','configure','location.pick','location.default','location.reload','template','all','preview','scan','resolve','relink','backup','backup.preview'].map(vkey),
  };
}
