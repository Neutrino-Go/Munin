import {materialUpdateWorkspace} from './material-update-workspace.js';
import {demoIssuesByMaterial,demoLinkPanel} from './demo-link-notices.js';
import {questionLibrary} from './question-library.js';
import {renderQuestionDetail} from './question-detail.js';
import {renderGlobalSearch} from './search-media.js';
import {assetLibraryPage} from './asset-library.js';
import {renderKnowledgeWorkflow} from './knowledge-workflow.js';
import {activeTopicOptions} from './topic-scope.js';
import {scienceHtml} from './science-text.js';
import {highlightText} from './text-match.js';
import {formatCny} from './money.js';
import {homeOverview,homeSummary,homeRecent,homePager} from './home-progress.js';
import {todayReviewTopics} from './home-progress-data.js';
import {homePage,HOME_PLAN_PAGE_SIZE} from './home-pagination.js';
import {homeTopicArtwork} from './home-topic-art.js';
import {onboardingExample} from './onboarding-example.js';
import {chapterGroupTabs,renderChapterGroups} from './chapter-groups.js';
import {manualKnowledgeView} from './manual-knowledge.js';
import {questionDirectoryOptions} from './question-directory.js';
import {organizationBanner,organizationConnectionActions,materialOrganizationView} from './material-organization-view.js';
import {galaxyWorkspace,galaxyWrapped} from './galaxy-workspace.js';
import {taskWorkspace} from './task-workspace.js';
import {aiTaskEnabled,aiTaskSwitches} from './ai-task-switches.js';
import {knowledgeWorkspace} from './knowledge-map.js';
import {questionDiagramHtml} from './question-diagrams.js';
import {documentBlocks} from './document-blocks.js';
import {supportsWordOrganizer} from './word-organizer.js';
import {topicIcon} from './topic-icons.js';
import {iconStudio} from './icon-studio.js';
import {connectionStatus,imageConnectionProfiles,imageIdentity,textModelKey,TEXT_TEST_HINT,IMAGE_TEST_HINT} from './model-channel.js';
import {currentConnectionMarkup,connectionNames} from './model-connection-controls.js';
import {imageModelKey} from './image-conversation.js';
import {usageDashboard} from './usage-dashboard.js';
import {learningReportPage} from './learning-report.js';
import {settingsPreviewPage} from './settings-preview.js';
import {h,questionCode,questionMatches,icon,providerIcon,button as b,nav,card,heading as head,field,combo,pill,note,row,empty,spinner,localSearch} from './ui.js';
import {APP_NAME,TYPES,STATUS,materialRoot} from './config.js';
export const topicOptions=(knowledge={})=>Object.entries(knowledge).map(([value,label])=>({value,label}));
const status=(s)=>STATUS[s]||s||'未作答';
const badge=s=>pill(status(s),['approved','correct','succeeded','graded','indexed'].includes(s)?'good':['needsReview','needsVerification','failed','uncertain','missing'].includes(s)?'warn':'');
const backRoute=(r,defaultRoute)=>r.returnLocation||defaultRoute;
const dateLabel=d=>d?new Date(d).toLocaleString('zh-CN',{hour12:false}):'—';
const sizeLabel=n=>n>1024*1024?(n/1024/1024).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
const missing=(label,r)=>head(label+'不存在','请检查对象是否已删除或版本是否失效。')+nav('返回',backRoute(r,{name:'home'}));
const actions=(body,cls='')=>`<div class="actions ${cls}">${body}</div>`;
const withReturn=(route,r)=>({...route,returnLocation:{...r}});
function settingsTabs(active){return `<div class="settings-tabs" role="navigation" aria-label="设置分类">${[['通用','general'],['复习计划','plan'],['提醒联动','reminders'],['备份迁移','backup'],['模型连接','connections'],['Token用量','usage'],['图标与图片','assets']].map(([label,name])=>`<button type="button" data-action="navigate" data-value="${h(JSON.stringify({name}))}"${name===active?' aria-current="page"':''}>${label}</button>`).join('')}</div>`;}
function settingsPageHead(title,active,returnLocation){
 if(!returnLocation)return head(title)+settingsTabs(active);
 const back=nav(icon('ArrowLeft'),returnLocation,{cls:'settings-page-back icon-button',aria:'返回上一页'})
  .replace('<button ','<button title="返回上一页" ');
 return `<header class="settings-page-heading"><h1>${h(title)}</h1>${back}</header>`+settingsTabs(active);
}

function connectionPanel(channel,controls,addAction,connections,emptyMessage,hint,{tasks='',organization=''}={}){
 const controlsMarkup='<div class="model-connection-intro"><h2 tabindex="-1">'+connectionNames[channel]+'</h2>'+addAction+'</div>'+
  currentConnectionMarkup(channel,controls||{key:'',choices:[]})+tasks;
 return '<section class="card model-connection-panel" data-model-connection-channel="'+channel+'">'+
  (organization?'<div class="material-organize-api-frame">'+controlsMarkup+organization+'</div>':controlsMarkup)+
  '<h3 class="model-connection-list-title">已添加连接</h3>'+
  '<div class="model-connection-rows">'+(connections||empty(emptyMessage))+'</div>'+
  '<p class="model-connection-hint muted">'+h(hint)+'</p></section>';
}

function imageSetupGuide(guide,status,profiles){
 if(!guide)return '';
 const iconRequest=guide.kind==='icon';
 const purpose=iconRequest?'生成图标':'生成首页图片';
 const ready=profiles.some(profile=>profile.configured&&profile.test?.state==='passed');
 const hint=status?.available===false?'请在支持加密凭据的 Munin 桌面环境中添加图像助手 API。':
  ready?'连接已通过测试，可以继续。':profiles.some(profile=>profile.configured)?
   '请先测试下方已添加的图像连接。':'请先添加并测试图像助手 API。';
 return `<div class="material-organize-connection" data-image-connection-guide>${icon('Image')}<div>
  <strong>${guide.name?'为「'+h(guide.name)+'」':''}${purpose}</strong>
  <p class="muted">${hint}</p>
  ${ready?'<div class="material-organize-controls">'+b(icon('Image')+'继续'+purpose,'image.connection.resume','',{primary:true})+'</div>':''}
 </div></div>`;
}

function assistantSetupGuide(guide,state){
 if(!guide)return '';
 const area=guide==='workflow'?'问答落盘':'学习助手';
 const ready=state.assistantModel?.requestConnections?.length>0;
 const hasCredentials=state.connections.some(item=>item.hasCredential||item.provider==='本地模型');
 const hint=ready?'连接已通过文本测试，可以回到原对话。':hasCredentials?
  '请在下方测试已添加的文本连接。':'请先添加并测试文本 API。';
 return `<div class="material-organize-connection" data-assistant-connection-guide>${icon('MessageCircle')}<div>
  <strong>为「${area}」配置文本 API</strong>
  <p class="muted">${hint}</p>
  ${ready?'<div class="material-organize-controls">'+b(icon('ArrowLeft')+'返回'+area,'assistant.connection.resume','',{primary:true})+'</div>':''}
 </div></div>`;
}

function connectionRow(title,description,art,controls,status,key,activeKey){
 const active='<span data-current-connection-badge'+(key&&key===activeKey?'':' hidden')+'>'+pill('使用中','model-active-pill')+'</span>';
 return row(title,description,controls,'<div class="model-connection-state" role="status">'+active+status+'</div>')
  .replace('<div class="row">','<div class="row" data-active-connection-key="'+h(key)+'">').replace('<strong>','<strong>'+art);
}

function formFooter(cancel={name:'home'},label='保存设置'){return `<div class="form-footer">${b('取消','discard',cancel)}${b(label,'form.save','',{primary:true})}</div>`;}
const backupDateFormat=new Intl.DateTimeFormat('zh-CN',{
 year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
});
function backupTime(backup){
 const date=new Date(backup.createdAt);
 if(!backup.createdAt||Number.isNaN(date.getTime()))return h(backup.name||'日期未知');
 return `<time datetime="${h(backup.createdAt)}">${backupDateFormat.format(date)}</time>`;
}
const backupSource={auto:'自动',manual:'手动',protection:'保护备份'};
export function backupScopeText(info){
 const parts=[`${info.questionCount} 题`,`${info.sessionCount} 条学习会话`];
 if(info.full)parts.push(`${info.sourceCount} 份原始资料`,`${info.sectionCount} 个已索引章节（含原文插图）`);
 if(info.hasBitmaps)parts.push(`${info.bitmapCount} 张封面与图标`);
 if(info.credentialCount)parts.push(`${info.credentialCount} 项 API 密钥`);
 else if(info.hasLocalCredentials)parts.push('本机加密 API 密钥');
 return parts.join(' · ');
}

function backupWorkspace({state,form,capabilities,dirty}){
 const backups=state.backups,latest=backups[0],error=state.system.backupError;
 const latestMissing=(latest?.missingDocumentCount||0)+(latest?.missingCredentialCount||0)+(latest?.missingBitmapCount||0);
 const counts=latest?`<div class="backup-overview-counts"><span><strong>${h(latest.questionCount)}</strong> 题</span><span><strong>${h(latest.sessionCount)}</strong> 次复习</span></div>`:'';
 const history=backups.length?`<table class="backup-history-table">
  <thead><tr><th scope="col">备份时间</th><th scope="col">来源</th><th scope="col" aria-label="操作"></th></tr></thead>
  <tbody>${backups.map(item=>`<tr><td>${backupTime(item)}</td><td>${h(backupSource[item.kind]||'备份')}</td><td>${b(icon('Eye')+'预览恢复','backup.preview',item.id)}</td></tr>`).join('')}</tbody>
 </table>`:'<p class="backup-history-empty muted">尚无备份记录</p>';
 const policy=combo('备份方式','backupMode',form.backupMode,[
  {value:'changed-daily',label:'有变更时备份'},{value:'manual',label:'仅手动备份'},
 ])+combo('保留数量','backupRetention',form.backupRetention,[{value:2,label:'2 份'},{value:3,label:'3 份'}]);
 return `<div class="backup-workspace">
  <section class="backup-overview card" aria-label="最近备份">
   <span class="backup-overview-icon">${icon('ArchiveBox')}</span>
   <div class="backup-overview-date" role="status"><span>最近备份</span>${latest?backupTime(latest):'<strong>暂无备份</strong>'}</div>
   ${latestMissing?`<span class="backup-overview-status is-partial" title="部分资料、图片或凭据缺失或已变化">有 ${latestMissing} 项缺失</span>`:
     latest?.checksum?'<span class="backup-overview-status" title="创建时通过校验">已校验</span>':''}
   ${counts}
   ${b('立即备份','backup.create','',{primary:true,cls:'backup-create'})}
  </section>
  ${error?`<div class="backup-warning">${note(error,'warn')}</div>`:''}
  <div class="backup-panels">
   ${card('备份历史',history,'backup-history')}
   ${card('自动备份',policy+b(icon('CircleHelp')+'包含哪些数据','backup.contents','backup',{cls:'quiet backup-policy-info'})+
    `<div class="backup-policy-actions">${dirty?b('取消','discard',{name:'backup'},{cls:'quiet'}):''}${b('保存设置','form.save','',{primary:true})}</div>`,'backup-policy')}
  </div>
  <section class="backup-migration card" aria-label="换机迁移">
   <h2>${icon('ArrowRightLeft')}<span>换机迁移</span></h2>
   <div class="backup-migration-actions">
    ${nav(icon('Archive')+'统一备份',{name:'knowledgeWorkflow',step:'backup'})}
    ${b(icon('Download')+'导出学习包','package.export','',{disabled:!capabilities.desktop})}
    ${b(icon('Upload')+'导入学习包','package.import','',{disabled:!capabilities.desktop})}
   </div>
   ${b(icon('CircleHelp')+'包含哪些数据','backup.contents','package',{cls:'quiet backup-migration-info'})}
  </section>
 </div>`;
}
function knowledgeMap(C){
 const workspace=knowledgeWorkspace(C);if(workspace)return workspace;
 const {state:s,route:r}=C,topics=s.knowledge||{},topic=Object.hasOwn(topics,r.topic)?r.topic:Object.keys(topics)[0],scale=r.scale||1;
 if(!topic)return head('知识地图','按你的学习方向建立知识主题。')+`<section class="card topic-onboarding"><span class="topic-circle">${icon('TopicGeneric')}</span><h2>创建你的第一个知识主题</h2><p class="muted">主题用来组织资料、题目和复习。可以按课程、技能或感兴趣的领域命名。</p>${b(icon('Plus')+'新增知识主题','topic.new','',{primary:true})}</section>`;
 const materials=s.materials.filter(m=>m.topic===topic),questions=s.questions.filter(q=>q.topic===topic&&q.status!=='archived');
 const related=(label,asset,name)=>nav(icon(asset,'map-related-icon')+`<span class="map-related-label">${label}</span>`+icon('ChevronRight','map-related-arrow'),{name,topic},{cls:'map-related-link',aria:topics[topic]+'的'+label});
 return head('知识地图','选择主题后，资料、题目与复习范围保持一致。')+
  `<div class="toolbar"><div class="flex">${b('缩小','map.zoom',-.1,{disabled:scale<=.5})}<span>${Math.round(scale*100)}%</span>${b('放大','map.zoom',.1,{disabled:scale>=1.5})}${b('定位当前节点','map.locate')}</div>${nav(icon('Palette')+'主题图标',{name:'assets',category:'topic',returnLocation:r})}</div>`+
  `<section class="map-topic-context" aria-label="当前知识主题"><div class="map-topic-breadcrumb"><span>知识地图</span><span aria-hidden="true">/</span><strong title="${h(topics[topic])}">${h(topics[topic])}</strong></div></section>`+
  `<div class="map-layout"><section class="card topic-list"><div class="topic-list-heading"><h2>知识主题</h2>${b(icon('Plus')+'新增','topic.new','',{aria:'新增知识主题',cls:'topic-add-inline'})}</div>${Object.entries(topics).map(([id,name])=>`<div class="topic-row" data-topic-row="${h(id)}" data-current="${topic===id}"><button type="button" class="topic-select" data-action="navigate" data-value="${h(JSON.stringify({...r,topic:id,scale}))}" aria-current="${topic===id}">${topicIcon(s,id)}<span class="topic-name">${h(name)}</span></button><button type="button" class="topic-more" data-action="topic.menu" data-value="${h(id)}" data-topic-menu="${h(id)}" aria-label="${h(name)}的主题操作" aria-haspopup="menu" aria-expanded="false" aria-controls="topic-actions-menu">${icon('Ellipsis')}</button></div>`).join('')}</section>`+
  `<section class="card map-detail"><div class="map-viewport"><div id="map-node" class="map-node" style="transform:scale(${scale});width:${100/scale}%"><div class="map-topic-sticky"><div class="map-topic-identity">${topicIcon(s,topic)}<div><h2>${h(topics[topic])}</h2><p class="muted">${questions.length}题 · ${materials.length}份资料</p></div></div>${nav(icon('ChartNoAxesColumn')+'复习本知识点',{name:'setup',topic},{cls:'topic-review-action'})}</div><div class="map-related-links">${related('相关题目','CopyCheck','questions')}${related('相关资料','Inbox','library')}</div>${materials.filter(m=>m.summary&&m.summary.sourceHash===m.hash&&!m.needsRebind).map(m=>'<section class="adopted-summary"><h3>'+h(m.name)+' · 已采用摘要</h3><p>'+h(m.summary.text)+'</p><div class="caps">'+m.summary.nodes.map(node=>pill(node)).join('')+'</div>'+nav('核对原文',withReturn({name:'reader',id:m.id,chapterId:m.summary.chapterId},r))+'</section>').join('')}<div class="map-analysis-sources">${materials.filter(m=>m.chapters.length).map(m=>{const jobs=s.jobs.filter(j=>j.kind==='knowledge'&&j.materialId===m.id&&j.sourceHash===m.hash),latest=jobs.at(-1),parts=latest?jobs.filter(j=>j.analysisKey===latest.analysisKey):[],done=parts.filter(j=>j.status==='succeeded').length;return `<div class="map-analysis-source"><div class="source-identity">${icon('FileText')}<div><strong>${h(m.name)}</strong><p class="muted">${parts.length?'已完成 '+done+'/'+latest.parts+' 块':'尚未分析'} · 来源正文</p></div></div><div class="source-actions">${latest?nav('查看任务',{name:'task',id:'summary',tab:'records',materialId:m.id,returnLocation:{...r}},{cls:'quiet'}):''}${b(icon('Sparkles')+'AI分析资料','knowledge.analyze',m.id,{primary:true})}</div></div>`;}).join('')}</div><h3>资料原文目录</h3><p class="muted">目录用于打开原文；AI分析后将展示知识卡片。</p><div class="chapter-links">${materials.flatMap(m=>m.chapters.map(ch=>nav((/EOT/.test(ch.title)?icon(/串联/.test(ch.title)?'SeriesCapacitors':'Capacitor'):'')+h(ch.title),withReturn({name:'reader',id:m.id,chapterId:ch.id},r)))).join('')||empty('暂无关联资料；可添加资料或手动建题。')}</div></div></div></section></div>`;
}
function home(C){
 const progress=homeOverview(C.state,C.now),{state:s,route:r}=C,topics=Object.fromEntries(activeTopicOptions(s).filter(item=>Object.hasOwn(s.knowledge||{},item.id)).map(item=>[item.id,s.knowledge[item.id]])),resume=s.sessions.filter(x=>['active','paused'].includes(x.status)).at(-1),eligible=progress.topics.filter(t=>t.total>0&&Object.hasOwn(topics,t.topic)),plan=s.reviewPlan||{minutes:0};
 const planned=todayReviewTopics(s,progress.topics).map(({id,title,count})=>({topic:id,title,count})),focus=planned[0]?.topic||eligible[0]?.topic||Object.keys(topics)[0]||'',entries=resume?[{resume:true},...planned]:planned,pagination=homePage(entries,r.homePlanPage||1,HOME_PLAN_PAGE_SIZE);
 const resumeRoute=resume?{name:'answer',sessionId:resume.id,returnLocation:resume.questions.length&&resume.questions.every(q=>q.topic===resume.questions[0].topic&&q.sourceId===resume.questions[0].sourceId)&&s.galaxy?.nodes.some(n=>n.materialId===resume.questions[0].sourceId)?{name:'map',topic:resume.questions[0].topic,materialId:resume.questions[0].sourceId,view:'study'}:{...r}}:null;
 const defaultArt='assets/topic-heroes/glossary.png';
 const heroImage=(src=defaultArt)=>'<img class="home-hero-art" src="'+h(src)+'" alt="" aria-hidden="true" decoding="async">';
 const actionCard=(item,index)=>{
  const topic=item.resume&&resume.questions.length&&resume.questions.every(q=>q.topic===resume.questions[0].topic)?resume.questions[0].topic:item.topic||'';
  const art=homeTopicArtwork(s,topic),title=item.resume?'继续上次练习':item.title;
  const sub=item.resume?'已保存'+s.attempts.filter(a=>a.sessionId===resume.id&&(a.draft?.selected?.length||a.draft?.text||a.draft?.fullName)).length+' / '+resume.questions.length+'题':item.count+'题待复习';
  const target=item.resume?resumeRoute:{name:'setup',topic:item.topic,count:item.count,returnLocation:{...r}};
  return '<section class="hero home-topic-hero home-action-card" data-plan-key="'+h(item.resume?resume.id:item.topic)+'" data-hero-topic="'+h(art.topicId)+'" data-hero-art="'+(art.src?art.kind:'default')+'">'+
   heroImage(art.src||defaultArt)+
   '<h2 title="'+h(title)+'">'+h(title)+'</h2><p class="home-action-count">'+h(sub)+'</p>'+
   (item.resume?'<p class="home-action-note">从第'+(resume.position+1)+'题继续</p>':'')+
   nav(item.resume?'继续练习':index===0?'开始复习':'复习本主题',target,{primary:index===0,cls:'home-action-start'})+'</section>';
 };
 const emptyAction=()=>{
  const hasTopics=Object.keys(topics).length>0;
  const emptyCard='<section class="hero home-topic-hero home-action-empty" data-hero-topic="" data-hero-art="default">'+heroImage();
  if(!s.materials.length&&!eligible.length){
   const firstActions=b(icon('Plus')+'导入第一份资料','onboarding.import','',{primary:true,disabled:!C.capabilities.desktop})+
    nav('用示例练一题',{name:'onboardingExample',returnLocation:{...r}});
   return emptyCard+'<h2>开始使用 Munin</h2><p>给资料选一个主题，或用一道示例题体验练习。两项都可离线完成。</p><div class="actions">'+firstActions+'</div></section>';
  }
  const title=!hasTopics?'建立你的第一个知识主题':eligible.length?'今天还没有复习安排':'建立你的学习资料库';
  const copy=!hasTopics?'先新增主题，再添加资料开始学习。':eligible.length?'可自由练习，或在复习计划中安排主题。':'导入资料并审核题目后，开始第一轮复习。';
  const control=!hasTopics?b(icon('Plus')+'新增知识主题','topic.new','',{primary:true}):eligible.length?nav('自由复习',{name:'setup',topic:focus,returnLocation:{...r}},{primary:true}):b('添加学习资料','material.pick','',{primary:true,disabled:!C.capabilities.desktop});
  return emptyCard+'<h2>'+h(title)+'</h2><p>'+h(copy)+'</p>'+control+'</section>';
 };
 const planLabel=planned.length?planned.length+'项安排 · 预计'+plan.minutes+'分钟'+(resume?'；另有1轮可继续':''):resume?'继续上次练习':'暂无复习安排',reminder='<footer class="home-reminder">'+icon('Clock')+'<span>'+(!s.settings.notifications||s.settings.reminderCycle==='不提醒'?'系统提醒已关闭':h(s.settings.reminderCycle+' '+s.settings.reminderTime))+'</span><span aria-hidden="true">·</span>'+nav('调整计划',{name:'plan',returnLocation:{...r}},{cls:'home-reminder-adjust'})+'</footer>';
 return '<div class="home-dashboard"><header class="home-dashboard-header"><h1>今日复习</h1><p>'+h(planLabel)+'</p></header>'+homeSummary(C,progress)+'<section class="home-plan" aria-label="今日复习计划"><div class="home-action-grid" data-items="'+entries.length+'" tabindex="0" role="region" aria-roledescription="轮播" aria-label="今日复习计划卡片" aria-describedby="home-plan-scroll-help">'+(entries.length?entries.map(actionCard).join(''):emptyAction())+'</div><p id="home-plan-scroll-help" class="home-scroll-hint">可横向滚动；聚焦卡片行后使用左右方向键切换，Home与End前往首尾。</p>'+homePager(r,pagination,{kind:'plan',label:'计划',key:'homePlanPage'})+'</section>'+homeRecent(C,progress)+reminder+'</div>';
}
function library(C){
 const {state:s,route:r}=C,topics=s.knowledge||{},f=r.fileType||'全部',query=(r.query||'').toLowerCase(),sort=r.sort||'name',direction=r.direction||1,scoped=s.materials.filter(m=>!r.topic||m.topic===r.topic),items=scoped.filter(m=>(f==='全部'||m.type===f)&&m.name.toLowerCase().includes(query)).sort((a,b)=>String(a[sort]||'').localeCompare(String(b[sort]||''),'zh-CN')*direction);
 const root=materialRoot(s),rootPath=root?.displayPath||'尚未绑定资料根目录',rootEntry=b(icon('Folder')+'<span class="library-root-path-label">'+h(rootPath)+'</span>','root.pick',root?.id||'',{cls:'library-root-path',aria:'选择资料根目录：'+rootPath,disabled:!C.capabilities.desktop}).replace('<button ','<button title="'+h(rootPath)+'" ');
 const demoIssues=demoIssuesByMaterial(s);
 const affected=scoped.filter(material=>demoIssues.has(material.id));
 const affectedCount=affected.reduce((sum,material)=>sum+demoIssues.get(material.id).length,0);
 const demoNotice=affected.length?note(affected.length+' 份资料有 '+affectedCount+' 条交互演示关联待核对，可在资料详情查看。','warn').replace('<div class="notice','<div data-demo-library-notice class="notice'):'';
 const demoStatus=material=>{
  const issues=demoIssues.get(material.id);
  if(!issues?.length)return '';
  return nav(icon('CircleAlert')+'演示待核对 '+issues.length,withReturn({name:'material',id:material.id},r),{cls:'quiet library-demo-link',aria:material.name+' 有 '+issues.length+' 条交互演示关联待核对'}).replace('<button ','<button data-demo-library-link ');
 };
 return head((r.topic&&topics[r.topic]?topics[r.topic]+' · ':'')+'学习资料')+`<div class="library-heading"><div class="library-root-location">${rootEntry}<p class="muted">${scoped.length}个文件</p></div><div class="flex">${b(icon('RefreshCw')+'更新索引','material.update.scan',root?.id||'',{disabled:!C.capabilities.desktop})}${b(icon('Plus')+'添加资料','material.pick','',{primary:true,disabled:!C.capabilities.desktop})}</div></div>${!C.capabilities.desktop?note('浏览器开发预览不访问系统文件。请在桌面应用中选择目录、导入资料或打开原文件。'):''}${demoNotice}${localSearch('library-query','搜索文件名','资料库搜索',r.query,'library')}<div class="tabs">${['全部','Word','PPT','Excel','HTML','图片','文本','PDF'].map(type=>`<button type="button" data-action="navigate" data-value="${h(JSON.stringify({...r,fileType:type}))}" aria-pressed="${f===type}">${type}　${type==='全部'?scoped.length:scoped.filter(m=>m.type===type).length}</button>`).join('')}</div><section class="card table-card"><div class="table-scroll"><table><thead><tr>${[['名称','name'],['类型','type'],['所属知识','topic'],['索引状态','status'],['更新时间','updatedAt']].map(([label,key])=>`<th scope="col" aria-sort="${sort===key?(direction===1?'ascending':'descending'):'none'}">${b(label+icon('ChevronsUpDown'),'library.sort',key)}</th>`).join('')}<th scope="col">操作</th></tr></thead><tbody>${items.map(m=>`<tr><td><div class="file-name"><span class="file-type ${m.type==='PPT'?'ppt':m.type==='HTML'?'html':''}">${h({Word:'W',PPT:'P',Excel:'X',HTML:'H',PDF:'P'}[m.type]||'T')}</span>${nav(h(m.name),withReturn({name:'material',id:m.id},r))}</div></td><td>${pill(m.type)}</td><td>${h(topics[m.topic])}</td><td><span class="index-status ${m.status!=='indexed'||m.needsRebind?'warn':''}">${m.needsRebind?'待重新绑定':status(m.status)}</span>${demoStatus(m)}</td><td>${h((m.updatedAt||'').replace('T',' ').slice(0,16))}</td><td>${b(icon('Ellipsis'),'material.menu',m.id,{cls:'more-button material-menu-trigger',aria:m.name+'的更多操作'}).replace('<button ','<button aria-haspopup="menu" aria-expanded="false" ')}</td></tr>`).join('')||'<tr><td colspan="6">'+empty('没有匹配资料。添加资料后，先预览提取与索引变更，再确认更新。')+'</td></tr>'}</tbody></table></div></section>`;
}
const questionEditField = (label,key,value,options={}) => field(label,key,value,{...options,attrs:'aria-label="'+h(label)+'" '+(options.attrs||'')});
export function renderQuestionEditor(C,{dialog=false}={}){
 const {state:s,form:q,route:r}=C;if(!q)return missing('题目',r);let controls='';
 if(['单选','多选','判断','排序'].includes(q.type))controls=(q.options||[]).map((o,i)=>`<div class="option-edit">${q.type==='排序'?pill('步骤'+(i+1)):`<label class="check"><input type="${q.type==='多选'?'checkbox':'radio'}" name="correct" data-correct="${h(o.id)}"${q.correctIds.includes(o.id)?' checked':''}>正确项</label>`}${questionEditField('选项 '+(i+1),'option.'+o.id,o.text)}${b(icon('Trash2'),'option.delete',o.id,{cls:'icon-button',disabled:q.type==='判断',aria:'删除选项'+(i+1)})}</div>`).join('')+b(icon('Plus')+'添加选项','option.add','',{disabled:q.type==='判断'})+(q.type==='排序'?'<div class="line"></div><h3>正确顺序</h3>'+combo('排序规则','orderMode',q.orderMode||'linear',[{value:'linear',label:'指定起点，按线性顺序'},{value:'cyclic',label:'无指定起点，允许循环等价'}])+(q.correctOrder||[]).map((id,i)=>`<div class="sort-row"><span class="muted">${i+1}</span><span>${h(q.options.find(o=>o.id===id)?.text||'未填写步骤')}</span><div class="flex">${b(icon('ArrowUp'),'correct.move',{index:i,delta:-1},{disabled:i===0,aria:'上移正确步骤'})}${b(icon('ArrowDown'),'correct.move',{index:i,delta:1},{disabled:i===q.correctOrder.length-1,aria:'下移正确步骤'})}</div></div>`).join('')+b('按当前选项顺序设置','correct.setOrder'):'');
 else if(q.type==='计算')controls=questionEditField('给定参数与公式','parameters',q.parameters,{area:true})+`<div class="field-grid">${questionEditField('标准数值答案','correctNumber',q.correctNumber,{type:'number',attrs:'step="any"'})}${questionEditField('标准单位','unit',q.unit)}${combo('容差方式','toleranceMode',q.toleranceMode,[{value:'absolute',label:'绝对误差'},{value:'relative',label:'相对误差（%）'}])}${questionEditField('允许容差','tolerance',q.tolerance,{type:'number',attrs:'min="0" step="any"'})}</div>`;
 else if(q.type==='名词解释')controls=questionEditField('缩写','term',q.term)+questionEditField('英文全称（审核答案）','fullName',q.fullName)+questionEditField('中文解释与审核评分点','rubric',q.rubric,{area:true,hint:'建议分行填写评分点，AI逐项核对，接受准确的等价表述。'});
 else controls=questionEditField('参考回答与审核评分点','rubric',q.rubric,{area:true});
 const source=s.materials.find(m=>m.id===q.sourceId);
 const directory=questionDirectoryOptions(s,q);
 const directoryPicker=directory.options.length>1?combo('归属目录','questionDirectory',directory.value,directory.options):'';
 const categorization=combo('题型','type',q.type,TYPES)+combo('所属主题','topic',q.topic,topicOptions(s.knowledge),{createAction:{label:'新增主题…'}})+directoryPicker;
 const sourceFields=combo('来源资料','sourceId',q.sourceId,[{value:'',label:'手工编写，暂不关联资料'},...s.materials.map(m=>({value:m.id,label:m.name}))])+combo('章节','anchorId',q.anchorId,[{value:'',label:'请选择章节'},...(source?.chapters||[]).map(c=>({value:c.id,label:c.title}))]);
 const stem=questionEditField('题干','title',q.title,{area:true});
 const explanation=questionEditField('解析','explanation',q.explanation||'',{area:true});
 const reason=questionEditField('修改原因','reason',q.reason||'');
 const tools=actions(b(icon('Atom')+'插入符号','symbol.open')+b(icon('RotateCcw')+'撤销符号插入','symbol.undo','',{disabled:!C.undoEdit}),'question-edit-tools');
 if(dialog)return `<div class="question-editor question-editor-modal"><div class="question-edit-body"><section>${stem}${controls}${explanation}${tools}</section>
  <section class="question-edit-metadata"><h3>题型、归属与来源</h3><div class="field-grid">${categorization}${sourceFields}</div>${reason}</section>
  ${q.status==='approved'?'<p class="muted">保存后需重新审核，已有作答保留原版本。</p>':''}</div>
  <footer class="form-footer">${b('取消','question.detail.edit.close')}${b(icon('Check')+'保存修改','form.save','',{primary:true})}</footer></div>`;
 const pasteNote=note('粘贴按纯文本处理；符号插入到原光标位置。保存草稿不会自动审核通过。');
 return `<section class="question-editor">${head(q.version?'编辑题目 · '+questionCode(q):'新建题目','保存修订后需重新审核，历史作答仍使用当轮固定版本。')}<div class="grid">${card('题目内容',categorization+stem+controls)}${card('解析与出处',sourceFields+explanation+reason+pasteNote+tools)}</div>${formFooter(backRoute(r,{name:'questions'}),'保存草稿')}</section>`;
}
export function questionMaterialHtml(material){return material?'<section class="question-material-view'+(material.revealed?' is-full':'')+'"><p class="muted">'+h(material.caption)+'</p>'+questionDiagramHtml(material)+documentBlocks({paragraphs:material.paragraphs})+'</section>':empty('材料正在读取，请稍候。');}
function answer(C){
 const {state:s,route:r}=C,session=s.sessions.find(x=>x.id===r.sessionId);if(!session)return missing('会话',r);const index=r.readonly&&r.questionId?session.questions.findIndex(q=>q.id===r.questionId):session.position,question=session.questions[index];if(!question)return missing('本轮题目',r);const attempt=s.attempts.find(a=>a.id===session.attemptIds[question.id]);if(!attempt)return missing('作答',r);const readonly=r.readonly||['submitted','abandoned'].includes(session.status),revision=r.answerRevision?attempt.revisions.find(x=>x.number===r.answerRevision):null;if(r.answerRevision&&!revision)return missing('回答修订',r);const a=revision?.answer||C.answerDraft||attempt.draft,result=revision?.grading?.result||(r.answerRevision?null:attempt.result);let body='';
 if(readonly){const value=question.type==='名词解释'?'英文全称：'+(a.fullName||'未填写')+'\n\n中文解释：'+(a.explanation||'未填写'):question.type==='排序'?(a.order||[]).map(id=>question.options.find(o=>o.id===id)?.text||'步骤失效').join(' → '):['单选','多选','判断'].includes(question.type)?(a.selected||[]).map(id=>question.options.find(o=>o.id===id)?.text||'选项失效').join('；'):String(a.text||'未作答')+(question.type==='计算'?' '+(a.unit||''):'');body=`<div class="read-only">${h(value)}</div>`;
 }else if(['单选','多选','判断'].includes(question.type))body=question.options.map((o,i)=>`<button type="button" class="answer-option" data-action="answer.choose" data-value="${h(o.id)}" aria-pressed="${a.selected?.includes(o.id)}"><span class="letter">${String.fromCharCode(65+i)}</span><span>${scienceHtml(o.text)}</span></button>`).join('');
 else if(question.type==='排序')body=(a.order||question.options.map(o=>o.id)).map((id,i)=>`<div class="sort-row"><span class="muted">${i+1}</span><span>${h(question.options.find(o=>o.id===id)?.text||'步骤失效')}</span><div class="flex">${b(icon('ArrowUp'),'answer.move',{index:i,delta:-1},{disabled:i===0,aria:'上移本步骤'})}${b(icon('ArrowDown'),'answer.move',{index:i,delta:1},{disabled:i===question.options.length-1,aria:'下移本步骤'})}</div></div>`).join('');
 else if(question.type==='名词解释')body=field('英文全称','answer.fullName',a.fullName||'')+field('中文解释','answer.explanation',a.explanation||'',{area:true});
 else body=(question.type==='计算'?note(question.parameters):'')+field('我的回答','answer.text',a.text||'',{type:question.type==='计算'?'number':'text',area:question.type!=='计算',attrs:question.type==='计算'?'step="any"':''})+(question.type==='计算'?field('答案单位','answer.unit',a.unit||question.unit):'');
 const feedbackAllowed=session.status==='submitted',info=(feedbackAllowed?pill(['简答','名词解释'].includes(question.type)?'AI批阅':'本地判分'):'')+`<p class="muted">${h(questionCode(question))} · 题目版本 ${question.version}</p>`+(question.materialView?(feedbackAllowed?b('查看完整材料与解析','question.material.reveal'):'<p class="muted">完整材料交卷后开放，题前仅展示本题材料。</p>'):question.sourceId&&feedbackAllowed?nav('查看来源',withReturn({name:'reader',id:question.sourceId,chapterId:question.anchorId,version:question.sourceVersion,paragraphIndex:question.sourceParagraphIndex},r)):!feedbackAllowed?'<div class="round-source-locked">'+icon('ShieldCheck')+'<div><strong>来源与解析交卷后开放</strong><p class="muted">'+h(s.materials.find(m=>m.id===question.sourceId)?.name||'本题未关联资料')+'</p></div></div>':'<p class="muted">来源：手工编写。</p>')+(feedbackAllowed&&result?`<div class="line"></div>${badge(result.status)}${result.verdict?'<h3 style="margin-top:18px">'+h(result.verdict)+'</h3>':''}${result.feedback?'<p>'+h(result.feedback)+'</p>':''}${question.explanation&&result.status!=='pending'?'<p style="margin-top:15px">'+scienceHtml(question.explanation)+'</p>':''}${attempt.gradingJobId?actions(nav('批阅详情',{name:'job',id:attempt.gradingJobId,returnLocation:{...r}})):''}`:'');
 const flag=s.marks.includes(question.id),savePending=!!C.answerPending,roundTitle=question.type;
 const pause=!readonly?b(icon('Pause')+'<span>暂存退出</span>','answer.pause','',{cls:'round-pause',aria:'保存并暂存退出'}):'';
 const saved=!readonly?'<span id="round-save-status" class="round-save-status" role="status">'+(savePending?'正在保存…':icon('CircleCheck')+'已保存')+'</span>':'';
 const flagButton=!readonly?b(icon('Flag'),'answer.mark',question.id,{cls:'round-icon round-flag'+(flag?' is-marked':''),aria:flag?'取消待复习标记':'标记待复习'}).replace('<button ','<button aria-pressed="'+flag+'" '):'';
 return '<section class="round-workspace"><header class="round-header"><div><h1>'+scienceHtml(roundTitle)+'</h1><p class="muted">第 '+(index+1)+' / '+session.questions.length+' 题'+(session.status==='abandoned'?' · 已放弃':readonly?' · 讲评':'')+'</p></div>'+pause+'</header><div class="grid round-grid"><section class="card answer-body"><div class="round-stem-heading"><h2 class="question-stem">'+scienceHtml(question.title)+'</h2>'+flagButton+'</div>'+body+'</section>'+card(question.materialView?'本题材料与信息':'本题信息',(question.materialView?questionMaterialHtml(C.questionMaterial)+b(icon('Image')+'放大材料','question.material.expand')+(C.questionMaterialError?note(C.questionMaterialError,'warn'):''):'')+info,'round-info')+'</div><footer class="round-footer">'+saved+'<nav class="round-dock" aria-label="本轮题目导航">'+b(icon('ArrowLeft'),'answer.step',-1,{disabled:index===0,cls:'round-icon',aria:'上一题'})+b(icon('LayoutGrid')+'<span>'+(index+1)+' / '+session.questions.length+'</span>','answer.jump','',{cls:'round-progress',aria:'打开答题卡，第'+(index+1)+'题，共'+session.questions.length+'题'})+b(icon('ArrowRight'),'answer.step',1,{disabled:index===session.questions.length-1,cls:'round-icon',aria:'下一题'})+'</nav><div class="round-finish">'+(session.status==='abandoned'?nav('返回今日复习',{name:'home'}):readonly?nav(r.returnLocation?.name==='report'?'返回学习报告':'返回本轮讲评',['report','result','mistakes'].includes(r.returnLocation?.name)?r.returnLocation:{name:'result',id:session.id,returnLocation:r.returnLocation}):b(icon('Check')+'交卷','answer.finish','',{primary:true}))+'</div></footer></section>';

}
function importQuestionDetails(q,s,r){
 const m=s.materials.find(m=>m.id===q.sourceId),chapter=m?.chapters?.find(ch=>ch.id===q.anchorId);
 const answer=q.type==='名词解释'?('缩写：'+(q.term||'未提供')+'\n英文全称：'+(q.fullName||'未提供')+'\n评分点：'+(q.rubric||'未提供')):q.type==='简答'?(q.rubric||'未提供评分点'):q.type==='计算'?(String(q.correctNumber??'未提供')+' '+(q.unit||'')+'；容差 '+(q.tolerance??'未提供')):q.type==='排序'?(q.correctOrder||[]).map(id=>q.options?.find(o=>o.id===id)?.text||'失效步骤').join(' → '):(q.correctIds||[]).map(id=>q.options?.find(o=>o.id===id)?.text||'失效选项').join('；');
 return `<details class="import-question-details"><summary>查看答案、解析与来源</summary>${q.options?.length?'<ol>'+q.options.map(o=>'<li>'+scienceHtml(o.text)+'</li>').join('')+'</ol>':''}<h3>答案与评分点</h3><p class="import-answer">${h(answer||'未提供答案')}</p><h3>解析</h3><p>${h(q.explanation||'尚未提供解析')}</p><h3>来源</h3><p>${h(m?m.name+' · '+(chapter?.title||'章节待核对'):'未关联有效来源')}</p>${m?nav('核对原文',{name:'reader',id:m.id,chapterId:q.anchorId,returnLocation:{...r}}):''}</details>`;
}
function materialDetail(C){
 const {state,route,capabilities}=C;
 const material=state.materials.find(item=>item.id===route.id);
 if(!material)return missing('资料',route);

 const chapters=material.chapters;
 const chapterId=route.chapterId||chapters[0]?.id;
 const chapterIndex=chapters.findIndex(chapter=>chapter.id===chapterId);
 const version=route.wordHistory?.materialVersion||route.version||material.version;
 const reader=C.reader;
 const section=reader?.materialId===material.id&&reader.version===version&&reader.section?.id===chapterId
  ?reader.section:null;
 const chapterTitle=section?.title||chapters[chapterIndex]?.title||'正文';
 const fileMark={Word:'W',PPT:'P',Excel:'X',HTML:'H',PDF:'PDF'}[material.type]||icon('FileText');
 const returnLocation=backRoute(route,{name:'library'});
 const returnLabel=returnLocation.name==='library'?'资料库':'返回上一页';
 const outlineOpen=Boolean(route.materialOutlineOpen);
 const disabledWithoutChapters=!chapters.length;
 const menuItemOptions={cls:'material-detail-menu-item',disabled:disabledWithoutChapters};
 const canGuideAnalysis=chapters.length&&version===material.version&&!route.wordHistory&&material.status==='indexed'&&!material.needsRebind;
 const grouped=canGuideAnalysis&&route.chapterOutline==='groups';
 const word=supportsWordOrganizer(material,route);
 const wordReader=word&&!grouped;
 const banner=canGuideAnalysis?organizationBanner({word}):'';
 const paragraphTools=canGuideAnalysis?paragraph=>b(icon('Link'),'material.organize.paragraph',paragraph.index,{cls:'manual-source-trigger',aria:`选用第 ${paragraph.index+1} 段为原文出处`}).replace('<button ','<button aria-haspopup="menu" aria-expanded="false" '):undefined;

 const tools=`<div class="material-detail-tools" aria-label="资料操作">
  ${chapters.length&&!wordReader?`<button type="button" class="action-button material-detail-tool material-detail-outline-toggle"
   id="material-detail-outline-toggle" data-action="material.detail.outline" aria-controls="material-detail-outline" aria-expanded="${outlineOpen}"
   aria-label="${outlineOpen?'收起':'展开'}原文目录" title="${outlineOpen?'收起':'展开'}原文目录">${icon('BookOpen')}</button>`:''}
  ${b(icon('ExternalLink')+'原文件','material.open',material.id,{cls:'material-detail-tool',aria:'打开原文件',disabled:!capabilities.desktop})}
  ${b(icon('NotebookPen')+'关联题目','material.questions',material.id,{cls:'material-detail-tool material-detail-related'})}
  <details class="material-detail-menu">
   <summary class="material-detail-tool material-detail-more" aria-label="更多资料操作" title="更多资料操作">${icon('Ellipsis')}</summary>
   <div class="material-detail-menu-panel">
    ${word&&!route.wordHistory?b(icon('Layers')+(grouped?'返回原文阅读':'管理章节分组'),'chapter.outline',grouped?'source':'groups',menuItemOptions):''}
    ${b(icon('Network')+'提取知识卡片','knowledge.analyze',material.id,menuItemOptions)}
    ${b(icon('NotebookPen')+'从资料出题','job.source',{taskId:'questions',materialId:material.id},menuItemOptions)}
    ${nav(icon('Palette')+'资料分析与专属图标',withReturn({name:'iconstudio',topic:material.topic,custom:true,materialId:material.id},route),{cls:'material-detail-menu-item'})}
    ${b(icon('FileText')+'补充内容','proposal.new',{materialId:material.id},menuItemOptions)}
    ${nav(icon('MessageCircle')+'问答落盘',{name:'knowledgeWorkflow',step:'chat',rootId:material.rootId,materialId:material.id,returnLocation:{name:'material',id:material.id,chapterId:route.chapterId}},{cls:'material-detail-menu-item'})}
    ${nav(icon('ArrowRightLeft')+'差异审核',{name:'knowledgeWorkflow',step:'review',rootId:material.rootId,materialId:material.id},{cls:'material-detail-menu-item'})}
    <hr>
    ${b(icon('Link')+'重新绑定文件','material.bind',material.id,{cls:'material-detail-menu-item',disabled:!capabilities.desktop})}
   </div>
  </details>
 </div>`;

 let reading=empty('此资料暂无可读正文，请打开原文件查看。');
 if(chapterId){
  const body=C.readerError?note(C.readerError,'warn'):section
   ?documentBlocks(section,route.paragraphIndexes||route.paragraphIndex,route.query,paragraphTools)||empty('本章节没有可读正文。')
   :spinner('正在读取正文…');
  reading=`<article class="material-detail-document" aria-labelledby="material-detail-chapter-title">
   ${chapterIndex>=0?`<div class="material-detail-chapter-marker">${icon('BookOpen')}第 ${chapterIndex+1} 章</div>`:''}
   <h2 id="material-detail-chapter-title" tabindex="-1">${highlightText(chapterTitle,route.query)}</h2>
   ${version!==material.version?note('当前为历史索引版本，原文件显示最新内容。'):''}
   <div class="material-detail-body"${section&&!C.readerError?' data-material-content-ready':''}>${body}</div>
  </article>`;
 }

 return `<section class="material-detail" data-outline-open="${outlineOpen}">
  <nav class="material-detail-crumb" aria-label="当前位置">
   ${nav(icon('ArrowLeft')+returnLabel,returnLocation,{cls:'material-detail-back'})}
   ${icon('ChevronRight')}<span aria-current="page">资料详情</span>
  </nav>
  <header class="material-detail-header">
   <div class="material-detail-id">
    <span class="material-detail-file" title="${h(material.type)}" aria-hidden="true">${fileMark}</span>
    <div><h1>${h(material.name)}</h1>
     <div class="material-detail-meta">
      ${state.knowledge?.[material.topic]?`<span>${h(state.knowledge[material.topic])}</span><span aria-hidden="true">·</span>`:''}
      <span>${sizeLabel(material.size||0)}</span><span aria-hidden="true">·</span>
      <span>索引版本 ${h(version)}</span><span aria-hidden="true">·</span>
      ${route.firstImportCompleted?'<span class="material-detail-link-state" role="status">'+icon('CircleCheck')+'已导入</span><span aria-hidden="true">·</span>':''}
      <span class="material-detail-link-state${material.needsRebind?' is-warning':''}">
       ${material.needsRebind||!route.firstImportCompleted?icon(material.needsRebind?'CircleAlert':'CircleCheck'):''}${material.needsRebind?'原文件待重新绑定':'原文件已关联'}
      </span>
     </div>
    </div>
   </div>
   ${tools}
  </header>
  ${demoLinkPanel(demoIssuesByMaterial(state).get(material.id),{material,returnLocation:{...route}})}
  ${banner}
  ${!material.supported?note('此文件格式暂不支持提取正文。可以打开原文件，或另存为 DOCX、PPTX 或 XLSX 后导入。'):''}
  ${wordReader?`<div class="word-organizer-host" data-word-host>${C.wordOrganizer?'':C.readerError?note(C.readerError,'warn')+(route.wordHistory?b('返回当前版本','word.organizer.history'):b('重新读取','word.organizer.reload')):spinner('正在读取全文…')}</div>`:`<div class="material-detail-workspace${chapters.length?'':' material-detail-empty'}">
   ${chapters.length?`<aside class="material-detail-outline" id="material-detail-outline" aria-label="${grouped?'知识分组':'原文目录'}">
    <div class="material-detail-outline-head">
     <div class="material-detail-outline-heading"><h2>${icon('BookOpen')}原文目录</h2>
      <span id="material-detail-chapter-count">${chapters.length} 章</span>
     </div>
     ${canGuideAnalysis?chapterGroupTabs(route):''}
     <div class="material-detail-search">${icon('Search')}
      <input id="material-detail-search" type="search" aria-label="搜索章节" placeholder="搜索章节"
       autocomplete="off" value="${h(route.chapterQuery||'')}">
      <button type="button" class="material-detail-clear" data-action="material.detail.clear"
       aria-label="清空章节搜索" title="清空搜索"${route.chapterQuery?'':' hidden'}>${icon('X')}</button>
     </div>
    </div>
    <nav class="material-detail-chapters" id="material-detail-chapters" aria-label="${grouped?'知识分组':'原文章节'}">
     ${grouped?renderChapterGroups({state,material,chapterId,route}):chapters.map(chapter=>{
      const depth=chapter.hierarchyKnown&&Number.isInteger(chapter.headingLevel)?Math.max(0,Math.min(3,chapter.headingLevel-1)):0;
      return `<button type="button" class="action-button material-detail-chapter"
      data-action="material.chapter" data-value="${h(chapter.id)}" data-chapter-title="${h(chapter.title)}"
      title="${h(chapter.title)}"${depth?` style="--detail-chapter-depth:${depth}"`:''}
      ${chapter.id===chapterId?'aria-current="location"':''}>
      ${icon(depth?'CornerDownRight':'BookOpen','material-detail-chapter-icon')}
      <span class="material-detail-chapter-title">${h(chapter.title)}</span>
      <span class="material-detail-chapter-meta">${h(chapter.paragraphCount??0)} 段</span>
     </button>`;
     }).join('')}
     <p id="material-detail-no-results" class="muted" hidden>未找到匹配的章节</p>
    </nav>
   </aside>`:''}
   <section class="material-detail-reader" aria-label="索引正文">
    <div class="material-detail-scroll" id="material-detail-scroll" tabindex="0" aria-label="正文阅读区">${reading}</div>
    ${chapterIndex>=0?`<div class="material-detail-pager">
     ${b(icon('ChevronRight','material-detail-arrow-left')+'上一章','material.chapter',chapters[chapterIndex-1]?.id||'',{disabled:chapterIndex===0,cls:'material-detail-prev'})}
     <output aria-label="当前章节">${chapterIndex+1} / ${chapters.length}</output>
     ${b('下一章'+icon('ChevronRight'),'material.chapter',chapters[chapterIndex+1]?.id||'',{disabled:chapterIndex===chapters.length-1,cls:'material-detail-next'})}
    </div>`:''}
   </section>
  </div>`}
 </section>`;
}
function renderLegacyView(C){
 const {state:s,route:r,form:f,capabilities:c}=C;const topics=s.knowledge||{},n=r.name;if(n==='iconstudio')return iconStudio(C);
 if(n==='home')return home(C);
 if(n==='onboardingExample')return onboardingExample(r);
 if(n==='library')return library(C);
 if(n==='knowledgeWorkflow')return renderKnowledgeWorkflow(C);
 if(n==='questions')return questionLibrary(C);
 if(n==='terms')return (r.returnLocation?'<div class="report-term-return">'+nav(icon('ArrowLeft')+(r.returnLocation.name==='report'?'返回学习报告':r.returnLocation.name==='material'?'返回原文':'返回上一页'),r.returnLocation,{cls:'quiet'})+'</div>':'')+
  '<div id="term-study">'+(C.termError?note(C.termError,'warn'):C.termStudy?'':spinner('正在读取词条…'))+'</div>';
 if(n==='question'){
  const q=s.questions.find(q=>q.id===r.id);
  return q?renderQuestionDetail(C,q,questionMaterialHtml(C.questionMaterial)):missing('题目',r);
 }
 if(n==='edit')return renderQuestionEditor(C);
 if(n==='setup'){
  const available=s.questions.filter(q=>q.status==='approved'&&(!f.topic||q.topic===f.topic)&&f.types.includes(q.type));return head('开始一轮复习','只抽取已审核且满足范围与题型的题目。')+`<div class="grid">${card('本轮安排',combo('复习范围','topic',f.topic,[{value:'',label:'全部已审核知识点'},...topicOptions(s.knowledge)])+combo('题目数量','count',f.count,[...new Set([f.count,6,8,12,16,20])].sort((a,b)=>a-b).map(v=>({value:v,label:String(v)})))+combo('模式','mode',f.mode,[{value:'practice',label:'练习'},{value:'exam',label:'考试'}])+combo('题型（可多选）','types',f.types,TYPES,{multiple:true})+`<p class="muted" id="setup-count">范围内有${available.length}题可用，本轮实际${Math.min(f.count,available.length)}题。</p>`+b('开始复习','session.start','',{primary:true,disabled:!available.length||!f.types.length}))}${card('AI批阅','<p>简答与名词解释按审核评分点批阅；客观题在本地判分。</p><p class="muted">交卷后统一批阅；待批阅不计为错误。</p>'+nav('管理模型连接',{name:'connections',returnLocation:{...r}}))}</div>`;
 }
 if(n==='answer')return answer(C);
 if(n==='result'||n==='mistakes'){
  const session=s.sessions.find(x=>x.id===r.id);if(!session)return missing('会话',r);const entries=session.questions.map(q=>({q,a:s.attempts.find(a=>a.id===session.attemptIds[q.id])})).filter(x=>n!=='mistakes'||x.a?.result?.status==='incorrect'||x.a?.result?.status==='graded'&&x.a.result.verdict!=='准确');return head(n==='mistakes'?'本轮需巩固回看':'本轮复习结果','按固定题目版本与本轮作答记录展示。')+card('本轮作答',entries.map(({q,a})=>row(q.displayTitle||q.listTitle||q.title,q.type,nav('回看',{name:'answer',sessionId:session.id,questionId:q.id,readonly:true,returnLocation:{...r,name:n,id:session.id}}),badge(a?.result?.status||'unanswered')+(a?.result?.verdict?pill(a.result.verdict,a.result.verdict==='准确'?'good':'warn'):''))).join('')||empty('本轮没有已判定需巩固的题目。待批阅与未答单列，不计为错题。'))+actions(nav(n==='mistakes'?'查看全部结果':'只看需巩固题',{name:n==='mistakes'?'result':'mistakes',id:session.id,returnLocation:r.returnLocation})+b('重新练习本轮','session.repeat',session.id)+(entries.some(({a})=>s.jobs.some(j=>j.id===a?.gradingJobId&&j.status==='awaitingConsent'))?b('使用API批阅本轮待评回答','galaxy.session.grade',session.id,{primary:true}):'')+b('生成本轮讲评','job.round',session.id,{disabled:session.status!=='submitted'})+nav('查看任务记录',{name:'jobs',returnLocation:{...r}})+nav(r.returnLocation?.name==='map'?'返回学习范围':'返回今日复习',r.returnLocation||{name:'home'}));
 }
 if(n==='material')return materialDetail(C);
 if(n==='reader'){
  const m=s.materials.find(m=>m.id===r.id);if(!m)return missing('资料',r);const section=C.reader?.section,chapterId=r.chapterId||m.chapters[0]?.id;return '<section class="reader-page"><header class="reader-titlebar"><div><h1>原文阅读与定位</h1><p class="muted">'+h(m.name)+'</p></div>'+'<div class="reader-header-actions">'+nav(icon('ArrowLeft')+(r.returnLocation?.name==='search'?'返回搜索结果':['answer','result','mistakes','job'].includes(r.returnLocation?.name)?'返回讲评':'返回上一页'),backRoute(r,{name:'material',id:m.id}))+'<div class="reader-tools">'+b(icon('Link')+'打开原文件','material.open',m.id,{disabled:!c.desktop,cls:'reader-tool'})+b(icon('RefreshCw')+'重新定位','reader.relocate',m.id,{cls:'reader-tool',aria:'重新查找原文位置'})+'</div></div></header>'+`<div class="reader-grid reader-scroll"><details class="reader-toc reader-toc-compact"><summary>章节目录</summary>${m.chapters.map(ch=>{const next={...r,chapterId:ch.id,version:r.version||m.version};if(ch.id!==chapterId){delete next.paragraphIndex;delete next.paragraphIndexes;}return '<button type="button" data-action="navigate" data-value="'+h(JSON.stringify(next))+'"'+(ch.id===chapterId?' aria-current="location"':'')+'>'+highlightText(ch.title,r.query)+'</button>';}).join('')||empty('无可提取章节')}</details><section class="card reader-article"><div class="reader-head"><div><h2>${highlightText(section?.title||m.chapters.find(ch=>ch.id===chapterId)?.title||'正文',r.query)}</h2>${pill('提取正文')}</div></div><div class="reader-text">${C.readerError?note(C.readerError,'warn'):!section?spinner('正在读取正文…'):documentBlocks(section,r.paragraphIndexes||r.paragraphIndex,r.query)||empty('本章节没有可读正文。')}</div><p class="muted reader-source">${r.version&&r.version!==m.version?'当前展示历史索引版本；打开原文件会显示现有文件。':'提取内容供阅读；准确位置以关联原文件为准。'}</p></section></div></section>`;
 }
 if(n==='map')return knowledgeMap(C);
 if(n==='report')return learningReportPage(C);
 if(n==='search')return renderGlobalSearch(C);
 if(n==='assets'){
  const back=r.returnLocation;
  const backLabel=back?.resumeTopicEditor?'返回编辑主题':
   back?.name==='connections'?'返回模型连接':back?.name==='map'?'返回知识地图':'返回上一页';
  const backButton=back&&!r.assetLibraryReturn?'<div class="asset-library-return">'+nav(icon('ArrowLeft')+backLabel,back,{cls:'quiet'})+'</div>':'';
  return backButton+settingsPageHead('图标与图片',n)+assetLibraryPage(C);
 }
 if(['general','plan','reminders'].includes(n)){
  const title={general:'通用设置',plan:'复习计划',reminders:'提醒联动'}[n];
  return settingsPageHead(title,n)+settingsPreviewPage(n,f,c,C.appVersion);
 }
 if(n==='backup')return settingsPageHead('备份与迁移',n)+backupWorkspace(C);
 if(n==='connections'){
  const imageStatus=C.imageConnectionStatus;
  const {text:textControls,image:imageControls}=C.modelConnectionControls||{};
  const imageProfiles=imageConnectionProfiles(imageStatus,s.imageConnection);
  const learning=s.connections.map(connection=>connectionRow(
   connection.name,
   connection.modelDisplayName||connection.model||'尚未填写模型',
   providerIcon(connection),
   b('编辑','text.connection.open',{id:connection.id})+
    b('测试连接','text.connection.test',connection.id,{disabled:c.demo||!(connection.hasCredential||connection.provider==='本地模型')}),
   connectionStatus('text',connection),textModelKey(connection),textControls?.key
  )).join('');
  const imageDetails=imageProfiles.map(profile=>{
   const image=imageIdentity({imageConnection:profile.connection});
   return connectionRow(
    image?.name||'图像连接',
    image?.model||'尚未填写模型',
    providerIcon(image,'Image'),
    b('编辑','image.connection.open',{profileId:profile.id})+
     b('测试连接','image.connection.test',profile.connection.fingerprint,{disabled:!imageStatus?.available||!profile.configured}),
    connectionStatus('image',profile),imageModelKey(profile.connection),imageControls?.key
   );
  }).join('');
  const textPanel=connectionPanel('text',textControls,
   b(icon('Plus')+'新增API','text.connection.open',{add:true},{primary:true}),
   learning,'还没有文本连接。',TEXT_TEST_HINT,{
    tasks:aiTaskSwitches(s,textControls?.key),
    organization:assistantSetupGuide(r.assistantConnectionGuide,s)||
     organizationConnectionActions({state:s,route:r,extractionEnabled:aiTaskEnabled(s,'summary')})
   });
  const imagePanel=connectionPanel('image',imageControls,
   b(icon('Plus')+'新增API','image.connection.open',{add:true},{primary:true}),
   imageDetails,'还没有图像连接。',IMAGE_TEST_HINT,{
    organization:imageSetupGuide(r.imageConnectionGuide,imageStatus,imageProfiles)
   });
  return settingsPageHead('模型连接',n,r.returnLocation)+'<div class="grid model-connection-panels">'+textPanel+imagePanel+'</div>';
 }
 if(n==='task')return taskWorkspace(C)||missing('任务规则',r);
 if(n==='jobs'&&r.taskId&&!['assistant','cover','icons'].includes(r.taskId))return taskWorkspace(C)||missing('任务记录',r);
 if(n==='usage')return settingsPageHead('Token用量',n)+'<div class="usage-page">'+
  usageDashboard(s,r,C.billing)+(r.returnLocation?actions(nav('返回上一页',r.returnLocation)):'')+'</div>';
 if(n==='jobs'){
  const jobs=s.jobs.filter(j=>!r.taskId||j.taskId===r.taskId);
  return head('任务记录',r.taskId?'当前任务：'+(s.tasks.find(t=>t.id===r.taskId)?.name||r.taskId):'')+settingsTabs('connections')+`<div class="card" style="margin-top:24px">${jobs.slice().reverse().map(j=>row(j.kind==='apiVerification'?'真实API验收回执':j.kind==='scan'?'资料索引扫描':j.kind==='connectionTest'?'连接能力测试':s.tasks.find(t=>t.id===j.taskId)?.name||j.taskId,j.kind==='scan'?(j.total==null?'正在查找文件':`${j.processed||0} / ${j.total}份 · ${j.message||''}`):dateLabel(j.createdAt),nav('详情',{name:'job',id:j.id,returnLocation:{...r}}),badge(j.status))).join('')||empty('暂无任务记录。')}</div>`+actions(nav('返回上一页',backRoute(r,{name:r.taskId&&!['assistant','cover','icons'].includes(r.taskId)?'task':'connections',...(r.taskId?{id:r.taskId}:{})})));
 }
 if(n==='job'){
  const job=s.jobs.find(j=>j.id===r.id);if(!job)return missing('任务记录',r);const lastRun=job.runs?.at(-1);const material=s.materials.find(m=>m.id===job.materialId);return head((s.tasks.find(t=>t.id===job.taskId)?.name||'本地任务')+' · '+status(job.status),dateLabel(job.createdAt))+`<div class="grid">${card('任务状态',badge(job.status)+(job.kind==='round'&&job.status==='succeeded'&&!job.result?.stats?note('此旧版讲评未校验题数和逐题对应关系，请返回本轮结果重新生成讲评。','warn'):'')+(job.result?.rejectedQuestions?.length?note('有'+job.result.rejectedQuestions.length+'题因来源或结构无效未纳入题库；有效题仍需审核。','warn')+'<details><summary>查看未纳入题目的原因</summary>'+job.result.rejectedQuestions.map(q=>'<p>'+scienceHtml(q.title)+'：'+h(q.error.message)+'</p>').join('')+'</details>':'')+(job.error?note(job.error.message,'warn'):'')+(job.kind==='scan'?`<p style="margin-top:18px">${job.total==null?'正在枚举资料':`已处理${job.processed||0} / ${job.total}份`}</p>`:'')+actions((job.kind==='knowledge'&&job.result?.cards?nav('查看知识卡片',{name:'map',topic:job.topic,materialId:job.materialId,returnLocation:{...r}}):'')+(job.result?.batchId?nav('查看待确认内容',withReturn({name:s.batches.find(batch=>batch.id===job.result.batchId)?.kind==='materialUpdate'?'materialUpdate':'batch',id:job.result.batchId},r)):'')+(job.attemptId?nav('查看原回答',withReturn({name:'answer',sessionId:job.sessionId,questionId:job.questionId,answerRevision:job.answerRevision,readonly:true},r)):'')+(['queued','running','blocked','awaitingConsent'].includes(job.status)?b('取消任务','job.cancel',job.id):'')+(!job.threadDeleted&&!['apiVerification','iconComposition','galaxyIconDesign','iconAnalysis','topicIconAnalysis'].includes(job.kind)&&['blocked','failed','uncertain','cancelled','interrupted','awaitingConsent','needsReview'].includes(job.status)?b('重试此任务','job.retry',job.id):'')+(job.taskId==='assistant'?b('连接配置','text.connection.open',s.connections.some(c=>c.id===job.connectionId)?{id:job.connectionId}:{assistant:true}):s.tasks.some(t=>t.id===job.taskId)?nav('配置此任务',{name:'task',id:job.taskId,returnLocation:{...r}}):s.connections.some(c=>c.id===job.connectionId)?b('连接配置','text.connection.open',{id:job.connectionId}):'')))}${card('依据与用量',(job.question?`<h3>${h(job.question.title)}</h3><p class="muted">${h(questionCode(job.question))} · 固定版本${job.question.version} · 回答修订${job.answerRevision}</p>`:material?'<p>'+h(material.name)+'</p>':'')+`${lastRun?'<p class="muted">响应模型：'+h(lastRun.model||'历史未记录')+' · 本次按价费用：'+(lastRun.billedCny==null?'待核对':formatCny(lastRun.billedCny))+'</p>':''}<p class="muted">${job.usage?'已知Token：'+job.usage.totalTokens:'用量：未知或尚未调用'}</p>`+(job.result?.feedback?`<h3>${h(job.result.verdict||'待复核')}</h3><p>${scienceHtml(job.result.feedback)}</p>`:'')+(job.result?.points||[]).map(point=>`<div class="review-detail"><strong>${point.achieved?'符合':'需补充'} · ${h(point.id)}</strong><p>${scienceHtml(point.reason)}</p></div>`).join('')+(job.result?.summary?job.kind==='round'&&job.result.items?'<div class="round-review-list"><p>'+h(job.result.summary.split('\n\n')[0])+'</p><p class="muted">AI学习建议可校对；题数、判分和批阅结论保持本轮固定记录。</p>'+job.result.items.map(item=>'<article class="review-detail"><h3>第'+item.number+'题 · '+h(questionCode(item))+' · '+h(item.verdict)+'</h3><strong>'+h(item.title)+'</strong><p>'+scienceHtml(item.feedback)+'</p>'+b(job.result.reviews?.[item.id]?'再次校对建议':'校对建议','galaxy.round.edit',{jobId:job.id,questionId:item.id})+'</article>').join('')+'</div>':'<div class="read-only">'+scienceHtml(job.result.summary)+'</div>'+(job.kind==='summary'?actions(b(job.result.adoptedAt?'已采用此摘要':'核对并采用摘要','summary.adopt',job.id,{disabled:!!job.result.adoptedAt||job.status!=='succeeded'})):''):'')+(job.rawResult?'<h3>待复核原始输出</h3><div class="read-only">'+h(job.rawResult)+'</div>':'')+(job.kind==='grading'?actions(b('对批阅有异议','job.dispute',job.id)):''))}</div>${actions(nav('返回任务记录',backRoute(r,{name:'jobs'})))}`;
 }
 if(n==='batch'){
  if(r.migrationPreview){
   const preview=r.migrationPreview;
   return head('学习包恢复确认')+card('恢复范围',
    `<p>${h(backupScopeText(preview))}</p>`+
    note('确认后先备份当前数据，再恢复学习包。已收录的原始资料和图片会保存到本机，密钥由系统加密保存。','warn')+
    (preview.excludedSourceCount?note(`${preview.excludedSourceCount} 份未纳入的原件需在恢复后重新关联。`):'')+
    (preview.changedDocumentCount?note(`${preview.changedDocumentCount} 份原件比索引新。恢复后保留现有索引和审核结果，可按需同步。`):'')+
    ((preview.missingDocumentCount||preview.missingCredentialCount)?note('此包中有不可用的资料或凭据，恢复后需补齐相应项目。','warn'):'')+
    actions(b('取消','package.preview.cancel',preview.id)+b('保护当前数据并恢复','package.commit',preview.id,{primary:true}),'right'));
  }
  const batch=s.batches.find(x=>x.id===r.id);if(!batch)return missing('预览批次',r);const isQuestions=batch.kind==='questions';
  if(batch.kind==='package'){
   if(batch.status!=='preview')return head('学习包恢复确认')+note(batch.invalidatedReason||'此预览已失效，请重新导入学习包。','warn');
   const {questions,sessions,bitmapAssets}=batch.payload;
   const scope=backupScopeText({questionCount:questions.length,sessionCount:sessions.length,hasBitmaps:!!bitmapAssets,bitmapCount:bitmapAssets?.files.length||0});
   return head('学习包恢复确认')+card('恢复范围',`<p>${h(scope)}</p>`+
    note('确认后先备份当前数据，再恢复所列内容。恢复后请重新绑定原始资料，并核对模型连接与密钥。','warn')+
    b('保护当前数据并恢复','package.commit',batch.id,{primary:true}));
  }
  return head(isQuestions?'题库导入与校验':r.firstImport?'预览第一份资料':'索引变更预览',r.firstImport?'确认后在本机建立索引，原文件仍保留在所选位置。':'预览不会修改正式数据；确认提交后才采用。')+(isQuestions&&s.jobs.find(j=>j.id===batch.jobId)?.result?.rejectedQuestions?.length?note('本批另有'+s.jobs.find(j=>j.id===batch.jobId).result.rejectedQuestions.length+'题来源或结构无效，未纳入本次导入；原因见原任务详情。','warn'):'')+card('本批内容',batch.status!=='preview'?empty('批次状态：'+(status(batch.status)||batch.status)):batch.items.map(item=>isQuestions?`<div class="row"><div class="copy"><strong>${h(item.question.title)}</strong><p class="muted">${h(item.question.type)} · ${item.errors?.length?h(item.errors.join('；')):'结构完整，导入后仍需人工审核'}</p>${importQuestionDetails(item.question,s,r)}</div>${item.existingId?combo('冲突处理','decision.'+item.id,C.decisions?.[item.id]||item.decision,[{value:'skip',label:'保留现有，跳过'},{value:'new',label:'作为新题导入，重新编号'}]):pill('新题目')}</div>`:`<div class="row material-import-row"><label class="check"><input type="checkbox" data-batch-item="${item.id}"${C.selectedIds?.includes(item.id)?' checked':''}></label><div class="copy"><strong>${h(item.name)}</strong><p class="muted">${pill({new:'新增',modified:'内容修改',moved:'路径移动',unchanged:'未变化',missing:'失联'}[item.change],'import-status')} ${h(item.type)} · ${item.change==='missing'?'原文件失联，不删除学习记录':sizeLabel(item.size||0)+(item.supported?' · 可提取正文':' · 仅外部打开')}</p></div>${item.change!=='missing'?combo('所属知识','materialTopic.'+item.id,C.materialTopics?.[item.id]||item.topic,topicOptions(s.knowledge),{createAction:{label:'新增主题…'}}):''}</div>`).join('')||empty('没有变更项。'))+(isQuestions?'':r.firstImport?note('本次只更新本地索引。之后可在资料详情发起 AI 分析。'):combo('确认索引后的AI处理','import.ai',C.importAI!==false,[{value:true,label:'自动提炼知识、建议领域与关联；审核采用后生成待审题'},{value:false,label:'只更新本地索引，本次不发送AI'}])+note('本批预计 '+batch.items.filter(item=>C.selectedIds?.includes(item.id)&&['new','modified'].includes(item.change)).reduce((n,item)=>n+(item.aiBlocks||0),0)+' 次知识提取请求，符合条件的每份资料另有1次全文模块归并，随后按实际知识数量分析领域与候选关联。你集中审核采用知识后，系统再生成待审核题目。只处理勾选且新增或内容变更的资料，发送提取正文并按实际Token计费；相同内容和配置的任务复用，不重复发送。'))+actions(b('取消本批','batch.discard',batch.id)+b(isQuestions?'确认导入':r.firstImport?'确认导入到资料库':'确认更新索引','batch.commit',batch.id,{primary:true,disabled:batch.status!=='preview'}),'right');
 }
 if(n==='proposal'){
  if(!f)return missing('补充提案',r);const m=s.materials.find(m=>m.id===f.materialId),section=C.reader?.section,anchor=section?.paragraphs.findIndex(p=>p.index===Number(f.paragraphIndex)),before=anchor>=0?section.paragraphs[anchor].text:'尚无可核对的位置',after=anchor>=0?section.paragraphs[anchor+1]?.text||'（章节末尾）':'请重新选择章节';return head('补充内容写入预览','核对准确目标、插入位置与新增文本。')+`<div class="write-target">${combo('目标文件','materialId',f.materialId,s.materials.map(m=>({value:m.id,label:m.name})))}${combo('插入章节','chapterId',f.chapterId,(m?.chapters||[]).map(ch=>({value:ch.id,label:ch.title})))}</div><div class="write-grid">${card('当前内容与前后文',combo('在此段落之后插入','paragraphIndex',f.paragraphIndex,(section?.paragraphs||[]).map(p=>({value:p.index,label:p.text.slice(0,70)})))+`<div class="write-context"><p>前文：${h(before)}</p><div class="insertion">在此插入补充内容</div><p>后文：${h(after)}</p></div>`)}${card('拟新增内容',field('精确新增文本','text',f.text||'',{area:true})+field('采用理由','reason',f.reason||'')+field('来源与依据','citation',f.citation||''),'write-proposal')}</div><div class="write-footer"><p class="muted">DOCX支持受控写入；复杂位置和其他格式使用关联补充文件。直接写入前先核对hash并备份。</p><div class="actions">${b('取消','discard',backRoute(r,{name:'material',id:f.materialId}))}${b('保存提案','form.save')}${b('核对并写入','proposal.preview','',{primary:true,disabled:!c.desktop||!section})}${b('导出补充文件','proposal.export','',{disabled:!c.desktop})}</div></div>`;
 }
 return missing('页面',r);
}
export {planPreview} from './settings-preview.js';

function closedRoundHome(C){const ss=C.state.sessions.find(x=>x.id===C.state.closedRound.id);return '<section class="closed-round-home">'+head(ss?.status==='paused'?'本轮已暂存':'本轮作答进行中','回答与题目位置已保存，可继续作答或放弃本轮。')+card('继续本轮复习','<p>第 '+((ss?.position||0)+1)+' / '+(ss?.questions.length||0)+' 题</p><p class="muted">作答期间暂不开放来源与解析。</p>'+'<div class="actions">'+nav(icon('Play')+'继续作答',{name:'answer',sessionId:ss.id},{primary:true})+b('放弃本轮','answer.abandon',ss.id,{cls:'quiet-danger'})+'</div>')+ '</section>';}
export function renderView(C){if(C.state.closedRound&&C.route.name!=='answer')return closedRoundHome(C);if(C.route.name==='manualKnowledge')return manualKnowledgeView(C);if(C.route.name==='materialOrganization')return materialOrganizationView(C);if(C.route.name==='materialUpdate')return materialUpdateWorkspace(C);if(C.route.name==='map'){const r=C.route;return galaxyWorkspace(r.topic&&!Object.hasOwn(C.state.knowledge,r.topic)?{...C,route:{...r,topic:Object.keys(C.state.knowledge)[0],materialId:undefined,nodeId:undefined}}:C);}const body=renderLegacyView(C);return C.route.mapWorkspace&&C.route.name!=='questions'?galaxyWrapped(C,body):body;}
