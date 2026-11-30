import {h,icon,button as b,nav,note,empty,field,showDialog} from './ui.js';
import {documentReviewChanges,documentReviewOptions} from './knowledge-workflow.js';
import {demoIssuesByMaterial,demoLinkPanel} from './demo-link-notices.js';
import {scienceHtml} from './science-text.js';
import {textRequestControl,textRequestSelection,textRequestOptions} from './text-request-control.js';

const CHANGES={new:'新增',modified:'内容更新',moved:'仅路径变化',unchanged:'未变化',candidate:'路径待确认',duplicate:'相同内容副本',replacement:'同路径待确认',missing:'旧路径待对应',error:'读取失败'};
const PATH_CHANGES=new Set(['candidate','duplicate','replacement','missing']);
const FINISHED=new Set(['applied','deferred','superseded']);
const list=value=>Array.isArray(value)?value:[];
const count=value=>typeof value==='number'&&Number.isFinite(value)?value:typeof value?.count==='number'?value.count:0;
const GROUPS=[['new','新增'],['content','内容变化'],['path','路径待确认'],['demo','演示关联待核对'],['unchanged','未变化'],['error','读取失败'],['other','其他待核对']];
const demoIssuesForItem=(item,issues)=>issues?.get(item.existingId||item.materialId)||[];
const groupFor=(item,issues)=>item.change==='new'?'new':item.change==='modified'?'content':PATH_CHANGES.has(item.change)||item.change==='moved'?'path':item.change==='unchanged'?(demoIssuesForItem(item,issues).length?'demo':'unchanged'):item.change==='error'?'error':'other';
export const isPendingMaterialUpdate=item=>!!item&&!['applied','superseded'].includes(item.status)&&item.change!=='unchanged';
export const suggestedMaterialTopic=name=>String(name||'').replace(/\.[^.]+$/,'').trim().slice(0,60);
export function materialUpdateItems(batch,{query='',filter='all',pendingOnly=false}={},issues){
 const text=query.trim().toLocaleLowerCase();
 const items=list(batch?.items).filter(item=>{
  if(item.status==='superseded'&&filter!=='done')return false;
  if(text&&!String(item.name||'').toLocaleLowerCase().includes(text))return false;
  const hasDemoIssue=demoIssuesForItem(item,issues).length>0;
  if(pendingOnly&&!isPendingMaterialUpdate(item)&&!hasDemoIssue)return false;
  if(filter==='pending')return (!FINISHED.has(item.status)&&item.change!=='unchanged')||hasDemoIssue;
  if(filter==='content')return item.change==='modified';
  if(filter==='path')return PATH_CHANGES.has(item.change)||item.change==='moved';
  if(filter==='new')return item.change==='new';
  if(filter==='done')return FINISHED.has(item.status);
  if(filter==='unchanged')return item.change==='unchanged';
  return true;
 });
 return GROUPS.flatMap(([key])=>items.filter(item=>groupFor(item,issues)===key));
}
export function materialUpdateGroups(batch,view={},issues){
 const items=materialUpdateItems(batch,view,issues);
 return GROUPS.map(([key,label])=>({key,label:key==='path'&&items.some(item=>item.change==='moved')?'路径变化与确认':label,
  items:items.filter(item=>groupFor(item,issues)===key)})).filter(group=>group.items.length);
}
export function canApplyMaterialUpdate(item){return !!item&&item.status==='ready'&&!['unchanged','missing','error'].includes(item.change);}
function changePill(item){return '<span class="update-status update-'+h(item.change)+'">'+h(item.status==='applied'?(item.managedDecision==='keep'?'已保留托管稿':'已更新索引'):item.status==='deferred'?'稍后处理':item.status==='superseded'?'已关联替代':item.diffKind==='referenceOnly'?'引用更新':item.diffKind==='formatOnly'?'格式更新':item.managed&&item.change==='missing'?'原文件失联':CHANGES[item.change]||'待核对')+'</span>';}
function groupedList(batch,view,item,reading,issues){
 const groups=materialUpdateGroups(batch,view,issues);
 return groups.map(group=>{
  const selected=group.items.some(entry=>entry.id===item?.id);
  const open=Object.hasOwn(view.expandedGroups||{},group.key)?view.expandedGroups[group.key]:!!view.query?.trim()||selected||!['content','unchanged'].includes(group.key);
  const rows=group.items.map(entry=>{
   const active=entry.id===item?.id;
   const hasDemoIssue=demoIssuesForItem(entry,issues).length>0;
   const fileIcon=hasDemoIssue?icon('CircleAlert','update-demo-link-icon'):icon(entry.status==='applied'?'CircleCheck':'FileText');
   const issueLabel=hasDemoIssue?' aria-label="'+h(entry.name+' · 演示关联待核对')+'"':'';
   return '<div class="update-item-row'+(active?' selected':'')+'"><button type="button" class="update-item-select" data-action="material.update.select" data-value="'+h(entry.id)+'"'+issueLabel+(active?' aria-current="true"':'')+'>'+fileIcon+'<span>'+h(entry.name)+'</span>'+changePill(entry)+'</button><button type="button" class="update-row-open" data-action="material.update.select" data-value="'+h(entry.id)+'" aria-label="审阅'+h(entry.name)+'">'+icon('ChevronRight')+'</button></div>';
  }).join('');
  return '<section class="update-item-group update-group-'+group.key+(selected?' contains-current':'')+'" data-update-group="'+group.key+'"><button type="button" class="update-group-toggle" data-action="material.update.group" data-value="'+group.key+'" aria-expanded="'+open+'" aria-controls="update-group-'+group.key+'"><span class="update-group-dot" aria-hidden="true"></span><span class="update-group-label">'+h(group.label)+'</span><span class="update-group-count">'+group.items.length+'</span>'+icon(open?'ChevronDown':'ChevronRight')+'</button><div class="update-group-items" id="update-group-'+group.key+'"'+(!open?' hidden':'')+'>'+rows+'</div></section>';
 }).join('')+(!groups.length?empty(reading?'正在等待扫描结果…':list(batch.items).length?'没有匹配资料。':'本次检查没有对照项目。'):'');
}
function summaryText(item){if(typeof item.summary==='string')return item.summary;const value=item.summary||{};return [['added','新增'],['removed','删除'],['modified','修改']].filter(([key])=>Number(value[key])>0).map(([key,label])=>label+' '+value[key]+' 段').concat(value.structureChanged?['章节结构变化']:[],value.assetsChanged?['图片变化']:[]).join(' · ');}
function diffView(detail){const diff=detail?.diff;if(!diff)return empty('此项没有可对照的正文。可先核对资料对应关系。');const changes=list(diff.changes);if(!changes.length)return empty(diff.kind==='unchanged'?'正文未变化。':diff.kind==='formatOnly'?'仅检测到格式变化，正文内容一致。':'没有逐段正文差异。');return '<div class="update-diff-list">'+changes.map((change,index)=>'<article class="update-diff-row"><header><strong>'+h(({added:'新增',removed:'删除',modified:'修改',moved:'移动',format:'格式',reference:'引用',structure:'结构'}[change.kind]||'变化')+' '+(index+1))+'</strong><span>'+h([change.beforeChapter,change.afterChapter].filter(x=>typeof x==='string').filter((x,i,a)=>a.indexOf(x)===i).join(' → '))+'</span></header><div class="update-diff-columns"><div class="update-before">'+(change.before==null?'<span class="muted">原版无此段落</span>':scienceHtml(String(change.before)))+'</div><div class="update-after">'+(change.after==null?'<span class="muted">新版已删除此段落</span>':scienceHtml(String(change.after)))+'</div></div></article>').join('')+'</div>';}
function structureView(detail){const structure=detail?.diff?.structure;if(!structure)return empty('当前没有可核对的章节结构。');const column=(title,entries)=>'<section><h3>'+title+'</h3><ol>'+list(entries).map(entry=>'<li style="--chapter-depth:'+Math.max(0,Math.min(6,(Number(entry.level)||1)-1))+'">'+icon('Folder')+'<span>'+h(entry.title||entry.path?.join?.(' / ')||'未命名章节')+'</span></li>').join('')+'</ol>'+(!list(entries).length?'<p class="muted">没有可提取的标题层级</p>':'')+'</section>';return '<div class="update-structure">'+column('现有目录',structure.before)+column('新目录',structure.after)+'</div>'+list(detail.diff.notes).slice(0,5).map(text=>'<p class="update-diff-note">'+h(text)+'</p>').join('');}
function impactView(detail,item){const impact=detail?.impact||{};return '<div class="update-impact"><div><strong>'+count(impact.knowledge)+'</strong><span>关联知识</span></div><div><strong>'+count(impact.questions)+'</strong><span>关联题目</span></div><div><strong>'+count(impact.attempts)+'</strong><span>历史作答</span></div></div>'+note(item?.change==='moved'?'仅确认路径时保留现有知识、题目和学习记录。':'内容更新后，关联知识和题目将按来源变化进入待检查状态；历史作答保留。新知识草稿仍需审核。');}
function analysisState(s,item){const analysis=item?.analysis,jobIds=list(analysis?.jobIds),jobs=jobIds.map(id=>s.jobs.find(j=>j.id===id)).filter(Boolean);if(!analysis||analysis.status==='notRequested')return item?.status==='applied'?'<div class="update-analysis-state">'+icon('CircleCheck')+'<span>本次仅更新索引，未发送 AI 分析</span>'+nav('前往知识地图',{name:'map',topic:item.topic,materialId:item.materialId,view:'tasks',returnLocation:{name:'materialUpdate',id:item.batchId,itemId:item.id}})+'</div>':'';const failed=analysis.status==='failed'||jobs.some(j=>['failed','blocked','needsReview','uncertain'].includes(j.status)),complete=jobs.length>0&&jobs.every(j=>j.status==='succeeded');return '<div class="update-analysis-state">'+icon(failed?'CircleAlert':complete?'CircleCheck':'Sparkles')+'<span>'+h(failed?'索引已更新，AI分析需要处理':['requested','starting'].includes(analysis.status)?'索引已更新，分析等待发起':complete?'本次分析任务已完成，知识仍待审核':'索引已更新，AI分析进行中')+'</span>'+(item.materialId?nav('查看分析与审核',{name:'map',topic:item.topic,materialId:item.materialId,view:'tasks',returnLocation:{name:'materialUpdate',id:item.batchId,itemId:item.id}}):jobIds[0]?nav('查看任务',{name:'job',id:jobIds[0]}):'')+(['failed','requested','starting'].includes(analysis.status)?b(analysis.status==='failed'?'重试发起分析':'继续发起分析','material.update.analysis'):'')+'</div>'+(failed&&analysis.error?note(typeof analysis.error==='string'?analysis.error:analysis.error.message||'分析未完成','warn'):'');}

function reviewSettings(s,item,draft,ready,topic){const settings=((item.change==='new'||(item.resolution?.decision||item.resolution)==='new')&&!FINISHED.has(item.status)?'<div class="update-topic-settings"><label><span>所属主题</span><select data-field="materialUpdate.topicChoice" aria-label="所属主题"><option value="new"'+(draft.topicChoice==='new'?' selected':'')+'>新建主题</option>'+Object.entries(s.knowledge).map(([id,title])=>'<option value="'+h(id)+'"'+(draft.topicChoice===id?' selected':'')+'>'+h(title)+'</option>').join('')+'</select></label>'+(draft.topicChoice==='new'?'<label><span>新主题名称</span><input data-field="materialUpdate.newTopic" maxlength="60" value="'+h(draft.newTopic||'')+'" aria-label="新主题名称"></label>':'')+'</div>':topic?'<p class="update-current-topic">所属主题：'+h(topic)+'</p>':'')+(!item.managed&&ready&&item.change!=='moved'?'<label class="update-ai-choice"><input type="checkbox" data-field="materialUpdate.analyze"'+(draft.analyze?' checked':'')+'>更新索引后提取正文并用 AI 分析</label>':'');return settings?'<section class="update-detail-settings" aria-label="本项主题与分析设置">'+settings+'</section>':'';}

function scanNotice(batch,job){
 if(batch.status==='reading'){
  const total=job?.total;
  const hasTotal=Number.isFinite(total)&&total>0;
  const processed=Math.max(0,Math.min(job?.processed||0,total||0));
  const message=job?.message||'正在枚举文件并比较现有索引';
  const progress=hasTotal?'<progress class="top-notice-progress" max="'+total+'" value="'+processed+'" aria-label="资料检查进度"></progress>':'';
  return '<aside class="top-notice" data-notice-kind="progress">'+icon('RefreshCw','top-notice-icon')+
   '<div class="top-notice-copy" role="status"><strong>正在检查资料目录</strong><p>'+h(message)+(hasTotal?' · '+processed+' / '+total:'')+'</p>'+progress+'</div>'+
   '<div class="top-notice-actions">'+b('取消检查','material.update.cancel',batch.id,{cls:'quiet'})+'</div></aside>';
 }
 if(!['failed','cancelled'].includes(batch.status))return '';
 const cancelled=batch.status==='cancelled';
 const title=cancelled?'检查已取消':'检查未完成';
 const detail=job?.error?.message||batch.error?.message||batch.error;
 return '<aside class="top-notice" data-notice-kind="'+(cancelled?'info':'error')+'">'+
  icon(cancelled?'CircleInfo':'CircleX','top-notice-icon')+
  '<div class="top-notice-copy" role="'+(cancelled?'status':'alert')+'"><strong>'+title+'</strong>'+
  (typeof detail==='string'&&detail!==title?'<p>'+h(detail)+'</p>':'')+'</div>'+
  '<div class="top-notice-actions">'+b('重新检查目录','material.update.scan',batch.rootId,{cls:'quiet'})+'</div></aside>';
}

function managedReviewState(item, detail, draft, busy, rootId) {
 if(item.status==='applied'){
  const retained=item.managedDecision==='keep';
  return note(retained?'已保留托管稿，并记录本次原文件的审核结果。':'托管 Word 的索引已更新。');
 }
 if(item.status==='deferred')return '';
 if(item.change==='unchanged')return note('已核对原文件、托管稿和当前索引，没有变化。');
 const review=detail?.managedReview;
 const recheck=()=>b('重新检查目录','material.update.scan',rootId,{cls:'quiet',disabled:busy});
 if(item.change==='missing'||review?.kind==='missing')return note('找不到关联的原文件。恢复文件后请重新检查目录，仍可查看现有托管稿。','warn')+recheck();
 if(item.change==='error')return recheck();
 if(review?.kind==='unchanged')return note('再次核对时已没有差异。重新检查目录可刷新清单。')+recheck();
 if(!review)return '';
 const options=documentReviewOptions(review,'managed');
 const guidance=review.replacement?'原文件与托管稿均有改动。请核对保存哪一份。':review.kind==='conflict'?'两份文件有重叠改动。请先选择如何处理。':'核对外部改动后，采用新版并更新索引。';
 const choices=options.length?'<fieldset class="kw-decisions update-managed-decisions"><legend>处理方式</legend>'+options.map(({id,label})=>
  '<label><input type="radio" name="update-managed-decision" data-field="materialUpdate.managedDecision" value="'+id+'"'+
  (draft.managedDecision===id?' checked':'')+(busy?' disabled':'')+'>'+h(label)+'</label>').join('')+'</fieldset>':'';
 return note(review.message||guidance,review.kind==='conflict'?'warn':'')+
  '<div class="kw-changes" role="region" tabindex="0" aria-label="文档变更明细">'+documentReviewChanges(review,'managed')+'</div>'+choices+
  (options.some(option=>option.id==='manual')&&draft.managedDecision==='manual'?field('合并后的正文','materialUpdate.managedText',draft.managedText||'',{area:true,attrs:'rows="4" maxlength="20000"'+(busy?' disabled':'')}):'');
}

function reviewTabs(detail, item, tab) {
 if(item.managed&&!detail?.managedReview?.token)return '';
 const tabs=item.managed?[['text','文档差异'],['impact','影响范围']]:[['text','正文差异'],['structure','章节结构'],['impact','影响范围']];
 return '<div class="update-detail-tabs" role="tablist" aria-label="对照类型">'+tabs.map(([value,label])=>
  '<button type="button" role="tab" aria-selected="'+(tab===value)+'" data-action="material.update.tab" data-value="'+value+'">'+label+'</button>').join('')+'</div>';
}

function materialReviewFooter(C, batch, item, ui, detail, ready, reading) {
 const {state:s}=C,draft=ui.draft||{},review=detail?.managedReview;
 let label=item?.status==='applied'?'已更新索引':item?.change==='moved'?'确认路径更新':'确认更新本项';
 let disabled=batch.status!=='preview'||!ready||ui.busy||ui.loading||!!ui.error||!detail;
 if(item?.managed){
  label=item.status==='applied'?item.managedDecision==='keep'?'已保留托管稿':'已更新索引':
   review?.formalOnly?'更新托管稿索引':review?.kind==='conflict'?'确认审核结果':'采用外部更新';
  disabled||=!review?.token||!managedDecision(review,draft);
 }
 const defer=item&&batch.status==='preview'&&item.change!=='unchanged'&&!FINISHED.has(item.status)
  ?b('稍后处理','material.update.resolve',{decision:'defer'},{cls:'quiet',disabled:ui.busy}):'';
 const model=batch.status==='preview'&&ready&&!item.managed&&item.change!=='moved'&&draft.analyze
  ?textRequestControl(s,'summary',draft.requestSelection,{activeKey:C.textModelKey,readPreferences:ui.readPreferences,onSelection:selection=>{draft.requestSelection=selection;}}):'';
 const status=item?.status==='applied'?'此项已处理，其他待办保留':reading?'检查完成后可逐项确认':item?.change==='unchanged'?'本文件无需更新索引':item?'仅处理本项，其他待办保留':'';
 const apply=item&&(!item.managed||ready||item.status==='applied')?b(label,'material.update.apply','',{primary:true,disabled}):'';
 return '<footer class="update-detail-footer"><span>'+h(status)+'</span><div>'+defer+model+apply+'</div></footer>';
}

function managedDecision(review, draft) {
 if(!review?.token)return '';
 if(review.kind!=='conflict')return review.canAdopt!==false?'adopt':'';
 return documentReviewOptions(review,'managed').find(option=>option.id===draft.managedDecision)?.id||'';
}

function emptyScanNotice(batch, job) {
 if(!['preview','completed'].includes(batch.status)||list(batch.items).length)return '';
 const estimated=count(job?.total);
 return '<aside class="top-notice" data-notice-kind="info">'+icon('CircleInfo','top-notice-icon')+
  '<div class="top-notice-copy" role="status"><strong>'+
  (estimated?'上次检查未生成对照项目':'此目录没有可对照的资料')+'</strong><p>'+
  (estimated?'重新检查可对照已托管的 Word 文档。':'请核对资料根目录，或添加 Word 文档后重新检查。')+'</p></div>'+
  '<div class="top-notice-actions">'+b('重新检查目录','material.update.scan',batch.rootId,{primary:true})+'</div></aside>';
}

function ordinaryReview(item, detail, ambiguous) {
 const summary=detail?.diff?.summary||{};
 return (item.summary||Object.keys(summary).length?'<p class="update-evidence"><strong>检查依据</strong> '+h(summaryText(item)||[['added','新增'],['removed','删除'],['modified','修改']].filter(([key])=>summary[key]).map(([key,label])=>label+summary[key]+'段').join(' · ')||'已比较提取内容与结构')+'</p>':'')+
  (ambiguous?'<div class="update-candidates'+(list(detail?.candidates).length===1?' single':'')+'">'+(list(detail?.candidates).length===1?b('确认是同一资料','material.update.resolve',{decision:'match',existingId:detail.candidates[0].id},{primary:true}):'<p>选择对应的已有资料。相似度只辅助判断，不会自动合并。</p>'+list(detail?.candidates).map(candidate=>'<div><span><strong>'+h(candidate.name)+'</strong><small>'+h(list(candidate.evidence).join(' · ')||candidate.evidence||'待核对内容与路径')+'</small></span>'+b('确认同一资料','material.update.resolve',{decision:'match',existingId:candidate.id})+'</div>').join(''))+(item.change!=='missing'?b('作为新资料','material.update.resolve',{decision:'new'}):'')+'</div>':'')+
  (detail?.diff?.kind==='referenceOnly'?note('本次主要为引用或操作说明变化。来源版本仍会更新，关联知识与题目需重新核对。'):'');
}

export function materialUpdateWorkspace(C){
 const {state:s,route:r}=C;
 const batch=s.batches.find(batch=>batch.id===r.id&&batch.kind==='materialUpdate');
 if(!batch)return '<section class="material-update-workspace"><header><h1>资料更新检查</h1>'+nav(icon('ArrowLeft')+'返回资料库',{name:'library'})+'</header>'+empty('此扫描批次已不存在。可重新检查资料目录。',b('重新检查','material.update.scan','',{primary:true,disabled:!C.capabilities?.desktop}))+'</section>';
 const issues=demoIssuesByMaterial(s);
 const ui=C.materialUpdate||{},view=ui.view||{},items=materialUpdateItems(batch,view,issues),all=list(batch.items);
 const item=items.find(row=>row.id===(r.itemId||view.itemId))||items[0],index=items.indexOf(item);
 const detail=ui.detail?.item?.id===item?.id?ui.detail:null,draft=ui.draft||{};
 const job=s.jobs.find(j=>j.id===(batch.jobId||r.jobId))||s.jobs.find(j=>j.kind==='scan'&&j.result?.batchId===batch.id);
 const reading=batch.status==='reading',failed=['failed','cancelled'].includes(batch.status);
 const actionable=all.filter(row=>row.change!=='unchanged'&&row.status!=='superseded'),applied=actionable.filter(row=>row.status==='applied').length;
 const pending=actionable.filter(isPendingMaterialUpdate).length,deferred=actionable.filter(row=>row.status==='deferred').length;
 const fileCount=all.filter(row=>row.change!=='missing').length,missingCount=all.filter(row=>row.change==='missing'&&row.status!=='superseded').length;
 const demoFileCount=new Set(all.filter(row=>row.status!=='superseded'&&demoIssuesForItem(row,issues).length).map(row=>row.existingId||row.materialId)).size;
 const status=reading?'正在检查':failed?(batch.status==='cancelled'?'检查已取消':'检查未完成'):
  !all.length?'没有对照项目':batch.status==='completed'&&deferred?'仍有稍后处理项':
  batch.status==='completed'&&!demoFileCount?'本次检查已处理':pending?'待确认更新':demoFileCount?'演示关联待核对':'没有待更新项';
 const directory=batch.displayPath||batch.rootName||batch.rootDisplayPath||s.roots.find(root=>root.id===batch.rootId)?.displayPath||'资料目录';
 const counts=reading||failed?'':(all.length?' · '+fileCount+' 个文件':count(job?.total)?' · 已发现 '+job.total+' 个文件':'')+
  (missingCount?' · '+missingCount+' 项未找到原文件':'')+
  (demoFileCount?' · '+demoFileCount+' 份资料有演示关联待核对':'');
 const ready=canApplyMaterialUpdate(item);
 const ambiguous=item&&!item.managed&&(batch.status==='preview'||batch.status==='completed'&&item.status==='deferred')&&
  !['applied','superseded'].includes(item.status)&&PATH_CHANGES.has(item.change)&&!['match','new'].includes(item.resolution?.decision||item.resolution);
 const tab=item?.managed?(view.tab==='impact'?'impact':'text'):(view.tab||'structure');

 const demoPanel=item?demoLinkPanel(demoIssuesForItem(item,issues)):'';
 let content;
 if(!item)content=empty(all.length?'清单中没有符合当前条件的资料。':reading?'正在等待扫描结果…':'有对照项目后会显示在这里。');
 else if(ui.loading&&!detail&&(!item.managed||item.change!=='unchanged'))content=demoPanel+'<div class="update-detail-loading" role="status">正在读取对照内容…</div>';
 else if(ui.error)content=demoPanel+note(ui.error,'warn')+b('重新读取对照','material.update.refresh');
 else {
  const oldName=detail?.oldName||s.materials.find(m=>m.id===item.existingId)?.name,newName=detail?.newName||item.name;
  const topic=s.knowledge[item.topic]||'';
  const showOld=oldName&&item.change!=='missing'&&!item.managed;
  const deferredNotice=item.status==='deferred'?note(['missing','error'].includes(item.change)?'此项已保留，请恢复原文件或修复读取问题后重新检查目录。':'此项已保留，可继续核对后再更新。')+
   (['new','modified','moved'].includes(item.change)?b('继续处理此项','material.update.resume',item.id,{disabled:ui.busy}):''):'';
  const compare=item.managed?managedReviewState(item,detail,draft,ui.busy,batch.rootId):tab==='text'?diffView(detail):structureView(detail);
  const showTabContent=!item.managed||detail?.managedReview?.token;
  content='<div class="update-detail-body">'+reviewSettings(s,item,draft,ready,topic)+
   '<div class="update-file-pair">'+(showOld?'<span>'+icon('FileText')+'<strong>'+h(oldName)+'</strong></span>'+icon('ArrowRight'):'')+
   '<span>'+icon('FileText')+'<strong>'+h(newName)+'</strong></span>'+changePill(item)+(item.managed?'<span class="update-managed-tag">托管 Word</span>':'')+'</div>'+
   demoPanel+(item.error?note(typeof item.error==='string'?item.error:item.error.message||'请重新检查文件','warn'):'')+
   (!item.managed?ordinaryReview(item,detail,ambiguous):'')+deferredNotice+
   reviewTabs(detail,item,tab)+
   (showTabContent?'<div class="update-tab-content" role="tabpanel">'+(tab==='impact'?impactView(detail,item):compare)+'</div>':
    '<div class="update-managed-state">'+compare+'</div>')+
   (item.replacesId?note('本项将建立独立的新资料。原资料、旧题与作答历史保留。原路径解除绑定后，原资料需重新绑定文件，旧题待复核。','warn'):'')+
   (!item.managed?analysisState(s,{...item,batchId:batch.id}):'')+'</div>';
 }
 return '<section class="material-update-workspace" aria-label="资料更新对照审阅"><header class="update-page-heading"><div><h1>对照审阅工作台</h1><span class="update-local-badge">'+status+'</span></div>'+nav(icon('ArrowLeft')+'资料库',{name:'library'},{cls:'quiet'})+'</header>'+
  '<div class="update-overview"><div><h2>资料更新检查</h2><p>'+h(directory+counts)+'</p></div></div>'+scanNotice(batch,job)+emptyScanNotice(batch,job)+
  '<div class="update-review-grid"><aside class="update-list-panel" aria-label="资料清单"><div class="update-list-heading"><h2>资料清单</h2><label class="update-pending-switch"><span>仅看待处理</span><input type="checkbox" role="switch" aria-label="仅看待处理" data-field="materialUpdate.pendingOnly"'+(view.pendingOnly?' checked':'')+'><span class="update-switch-track" aria-hidden="true"></span></label></div><label class="update-search">'+icon('Search')+'<input type="search" data-field="materialUpdate.query" value="'+h(view.query||'')+'" aria-label="搜索本次扫描文件名" placeholder="搜索文件名"></label><div class="update-item-list">'+groupedList(batch,view,item,reading,issues)+'</div><footer>索引已处理 '+applied+' 项 · 索引待更新 '+pending+' 项'+(deferred?'（含稍后 '+deferred+' 项）':'')+'</footer></aside>'+
  '<section class="update-detail-panel" aria-label="当前资料对照"><header><h2>'+(ambiguous?'确认资料对应':'资料变更对照')+'</h2><div>'+b(icon('ChevronLeft')+'上一项','material.update.step',-1,{disabled:index<=0})+b('下一项'+icon('ChevronRight'),'material.update.step',1,{disabled:index<0||index>=items.length-1})+'</div></header>'+content+
  materialReviewFooter(C,batch,item,ui,detail,ready,reading)+'</section></div></section>';
}

export function createMaterialUpdateController({rpc,getState,getRoute,navigate,render,toast,readPreferences}){
 const views=new Map(),drafts=new Map();let detail=null,detailKey='',loading=false,error='',busy=false,serial=0;
 const doc=globalThis.document,host=doc?.getElementById('main');
 function batch(){return getState().batches.find(b=>b.id===getRoute().id&&b.kind==='materialUpdate');}
 function view(){const id=getRoute().id;if(!views.has(id))views.set(id,{query:'',filter:'all',pendingOnly:false,expandedGroups:{},tab:'structure'});return views.get(id);}
 function rows(){return materialUpdateItems(batch(),view(),demoIssuesByMaterial(getState()));}
 function current(){const items=rows();return items.find(i=>i.id===(getRoute().itemId||view().itemId))||items[0];}
 function draft(item=current()){if(!item)return {};const key=getRoute().id+'|'+item.id;if(!drafts.has(key))drafts.set(key,{topicChoice:item.existingId&&getState().knowledge[item.topic]?item.topic:'new',newTopic:suggestedMaterialTopic(item.name),analyze:false});return drafts.get(key);}
 const displayedRevision=item=>(detail?.item?.id===item.id?detail.item.rowRevision:item.rowRevision)??0;
 const sameBatch=id=>getRoute().name==='materialUpdate'&&getRoute().id===id;
 const location=()=>{const r=getRoute();return r.name==='materialUpdate'?r.id+'|'+(current()?.id||''):'';};
 async function load(force=false){
  const item=current(),r=getRoute(),key=location(),stamp=key+'|'+getState().revision;
  if(!item||batch()?.status==='reading'){serial++;detail=null;detailKey='';loading=false;error='';return;}
  if(!force&&detailKey===stamp&&detail)return;
  const request=++serial;
  loading=true;error='';render();
  try{
   const value=await rpc('material.update.detail',{batchId:r.id,itemId:item.id});
   if(request!==serial||location()!==key)return;
   if(item.managed){
    const edit=draft(item),reviewToken=value.managedReview?.token;
    if(edit.managedToken!==reviewToken)Object.assign(edit,{managedToken:reviewToken,managedDecision:'',managedText:''});
   }
   detail=value;detailKey=key+'|'+getState().revision;
  }catch(e){
   if(request!==serial||location()!==key)return;
   error=e.message;detail=null;
  }finally{
   if(request===serial&&location()===key){loading=false;render();}
  }
 }
 async function select(id){const item=rows().find(i=>i.id===id);if(!item)return;view().expandedGroups||={};view().expandedGroups[groupFor(item,demoIssuesByMaterial(getState()))]=true;await navigate({...getRoute(),itemId:id});}
 async function resolve(value){if(busy)return;const item=current(),r=getRoute(),key=location();if(!item||!(batch()?.status==='preview'||batch()?.status==='completed'&&item.status==='deferred'))return;const wasDeferred=item.status==='deferred';busy=true;render();try{await rpc('material.update.resolve',{batchId:r.id,itemId:item.id,expectedRowRevision:displayedRevision(item),decision:value.decision,...(value.existingId?{existingId:value.existingId}:{})});if(!sameBatch(r.id))return;detailKey='';if(value.decision!=='defer'&&!wasDeferred)drafts.delete(r.id+'|'+item.id);await load(true);}finally{busy=false;if(sameBatch(r.id))render();}}
 async function applyManaged(item,r){
  const review=detail.managedReview,edit=draft(item),decision=managedDecision(review,edit);
  if(!decision)return;
  const text=edit.managedText?.trim();
  if(decision==='manual'&&!text)throw Error('请填写合并后的正文。');
  const input={batchId:r.id,itemId:item.id,token:review.token,decision,...(decision==='manual'?{text}:{})};
  const confirm=async()=>{
   if(busy||!sameBatch(r.id)||current()?.id!==item.id||detail?.managedReview?.token!==review.token)throw Error('对照内容已变化，请重新核对。');
   busy=true;render();
   try{
    await rpc('material.update.managed.apply',input);
    toast(decision==='keep'?'已保留托管稿并保存审核结果。':'已更新托管 Word 的索引。',{kind:'info'});
    if(sameBatch(r.id))await load(true);
   }finally{busy=false;if(sameBatch(r.id))render();}
   return true;
  };
  if(decision==='adopt'&&review.replacement){
   showDialog({title:'采用原文件并替换托管稿？',body:note('请确认使用当前原文件作为正式版本。','warn'),
    confirm:'采用原文件',onConfirm:confirm});
   return;
  }
  await confirm();
 }
 async function apply(){if(busy)return;const item=current(),r=getRoute();if(batch()?.status!=='preview'||!canApplyMaterialUpdate(item)||loading||error||detail?.item?.id!==item.id)return;if(item.managed)return applyManaged(item,r);const value=draft(item),isNew=item.change==='new'||(item.resolution?.decision||item.resolution)==='new',input={batchId:r.id,selectedIds:[item.id],expectedRows:{[item.id]:displayedRevision(item)},topics:{},newTopics:{},analyze:item.change!=='moved'&&value.analyze===true};if(input.analyze){const requestOptions=textRequestOptions(getState(),'summary',textRequestSelection(host)||value.requestSelection);if(requestOptions)input.requestOptions=requestOptions;}if(isNew){if(value.topicChoice==='new'){const title=value.newTopic.trim();if(!title)throw Error('请填写新主题名称。');input.newTopics[item.id]=title;}else{if(!Object.hasOwn(getState().knowledge,value.topicChoice))throw Error('请选择有效主题。');input.topics[item.id]=value.topicChoice;}}busy=true;render();try{const result=await rpc('material.update.apply',input);toast('已更新'+(result.count||0)+'项索引；知识与题目仍按审核流程处理。',{kind:'info'});if(!sameBatch(r.id))return;detailKey='';await load(true);}finally{busy=false;if(sameBatch(r.id))render();}}
 return {context:()=>({view:view(),detail,loading,error,busy,draft:draft(),readPreferences}),load,select,resolve,apply,
  async resume(){const item=current();if(!item||item.status!=='deferred'||!['new','modified','moved'].includes(item.change))return;if(item.managed)return resolve({decision:'resume'});await resolve({decision:item.existingId?'match':'new',...(item.existingId?{existingId:item.existingId}:{})});},
  async scan(rootId,directoryPath,chooseRoot=false){const originalRoute=getRoute(),origin=originalRoute.name==='materialUpdate'?(originalRoute.returnLocation||{name:'library'}):{...originalRoute},result=await rpc('material.update.scan',{...(rootId?{rootId}:{}),...(directoryPath?{directoryPath}:{}),...(chooseRoot?{chooseRoot:true}:{})});if(getRoute()!==originalRoute){if(result.batchId)await rpc('material.preview.abandon',{batchId:result.batchId});return;}if(!result.cancelled)await navigate({name:'materialUpdate',id:result.batchId,jobId:result.jobId,returnLocation:origin});},
  async analyze(){const item=current(),r=getRoute(),key=location();if(!item||item.status!=='applied'||!['failed','requested','starting'].includes(item.analysis?.status)||busy)return;busy=true;render();try{await rpc('material.update.analysis',{batchId:r.id,itemId:item.id});if(sameBatch(r.id))await load(true);}finally{busy=false;if(sameBatch(r.id))render();}},
  async cancel(){const r=getRoute();await rpc('material.update.cancel',{batchId:r.id});if(!sameBatch(r.id))return;await load(true);render();},
  async step(offset){const items=rows(),index=items.indexOf(current()),next=items[index+Number(offset)];if(next)await select(next.id);},
  async toggleGroup(key){const group=materialUpdateGroups(batch(),view(),demoIssuesByMaterial(getState())).find(g=>g.key===key);if(!group)return;const expanded=view().expandedGroups||{},open=Object.hasOwn(expanded,key)?expanded[key]:!!view().query?.trim()||group.items.some(i=>i.id===current()?.id)||!['content','unchanged'].includes(key);view().expandedGroups={...expanded,[key]:!open};const doc=globalThis.document,restoreFocus=doc?.activeElement?.dataset?.action==='material.update.group'&&doc.activeElement.dataset.value===key;render();if(restoreFocus)doc.querySelector?.('[data-action="material.update.group"][data-value="'+key+'"]')?.focus?.({preventScroll:true});},async filter(value){view().filter=value;view().pendingOnly=false;await load();render();},tab(value){if(['text','structure','impact'].includes(value)){view().tab=value;render();}},
  setField(key,value){if(!key.startsWith('materialUpdate.'))return false;const field=key.slice(15);if(field==='query'){view().query=String(value);view().expandedGroups={};load().catch(e=>toast(e.message,true));render();}else if(field==='pendingOnly'){if(view().pendingOnly===(value===true)&&view().filter==='all')return true;view().pendingOnly=value===true;view().filter='all';load().catch(e=>toast(e.message,true));render();}else if(field==='topicChoice'){draft().topicChoice=String(value);render();}else if(field==='newTopic')draft().newTopic=String(value);else if(field==='analyze'&&draft().analyze!==(value===true)){const focused=doc?.activeElement?.dataset.field===key;draft().analyze=value===true;render();if(focused)host?.querySelector('[data-field="materialUpdate.analyze"]')?.focus({preventScroll:true});}
   else if(field==='managedText'&&!busy)draft().managedText=String(value);
   else if(field==='managedDecision'&&!busy&&documentReviewOptions(detail?.managedReview,'managed').some(option=>option.id===value)&&draft().managedDecision!==value){
    const focused=doc?.activeElement?.dataset.field===key;
    const previous=host?.querySelector('.update-detail-body');
    const detailTop=previous?.scrollTop||0;
    const diffTop=previous?.querySelector('.kw-changes')?.scrollTop||0;
    draft().managedDecision=value;render();
    const next=host?.querySelector('.update-detail-body');
    const changes=next?.querySelector('.kw-changes');
    if(next)next.scrollTop=detailTop;
    if(changes)changes.scrollTop=diffTop;
    if(focused)host?.querySelector('[data-field="materialUpdate.managedDecision"]:checked')?.focus({preventScroll:true});
   }
   return true;
  }
 };
}
