'use strict';
const fs=require('node:fs/promises'),{existsSync}=require('node:fs'),path=require('node:path'),{EventEmitter}=require('node:events');
const D=require('./domain.cjs');const {Store,JOB_INTERNAL_FIELDS}=require('./store.cjs');const {BackupService,validate:validatePacket,normalizeTopicIcons}=require('../adapters/backup.cjs');const {extractDocument}=require('../adapters/document-service.cjs');const {EXT_TYPES,appendDocx}=require('../adapters/documents.cjs');const Models=require('../adapters/models.cjs');
const {fail,id,now,clone,hash,equal,positiveInt,finite,dateKey}=D;
const QuestionNumbering=require('./question-numbering.cjs');
const Subjects=require('./subjects.cjs');
const ImageConnection=require('./seedream-covers.cjs');
const IconImages=require('./icon-images.cjs');
const CoverBindings=require('./cover-bindings.cjs');
const VerifiedModelIdentities=require('./verified-model-identities.cjs');
const TextConnections=require('./text-connections.cjs');
const LearningPackage=require('./learning-package.cjs');
const TermStudy=require('./term-study.cjs');
const VisualSearch=require('./search-media.cjs');
const TaskSwitches=require('./task-switches.cjs');
const BackupDocuments=require('./backup-documents.cjs');
const BackupCredentials=require('./backup-credentials.cjs');
const {version:appVersion,productName}=require('../../package.json');
const databaseName='munin.sqlite';
const databaseNames=Object.freeze([databaseName,'zhifu.sqlite']);
function databaseFile(directory){
 const name=databaseNames.find(candidate=>existsSync(path.join(directory,candidate)))||databaseName;
 return path.join(directory,name);
}
function missingBackupEntries(backup){
 return (backup.missingDocumentCount||0)+(backup.missingCredentialCount||0)+(backup.missingBitmapCount||0);
}
function rotateBackups(backups,retention){
 const completeIndex=backups.findIndex(backup=>missingBackupEntries(backup)===0);
 if(completeIndex<retention)return backups.splice(retention);

 // Keep the most recent complete copy even if several newer backups are partial.
 const [complete]=backups.splice(completeIndex,1);
 const removed=backups.splice(retention-1);
 backups.push(complete);
 return removed;
}
class AppService extends EventEmitter{
 constructor({directory,compactDocumentPaths=false,io={},vault,fetchImpl,storeOptions={},demo=false,review=false}){
  super();this.directory=directory;this.io=io;this.vault=vault;this.fetchImpl=fetchImpl;this.demo=demo;this.review=review;this.store=new Store(databaseFile(directory),storeOptions);this.backups=new BackupService(path.join(directory,'backups'));this.controllers=new Map();this.serial=Promise.resolve();this.closed=false;
  this.compactDocumentPaths=compactDocumentPaths;
  if(QuestionNumbering.needsSync(this.store.read()))this.tx('questions.numbering.initialize',()=>{});
  if(Subjects.needsSync(this.store.read()))this.tx('galaxy.subjects.initialize',s=>{Subjects.synchronize(s);});
  const interrupted=this.store.read().jobs.some(j=>['running','paused'].includes(j.status));if(interrupted)this.tx('jobs.recover',s=>{for(const j of s.jobs)if(['running','paused'].includes(j.status)){j.status=j.kind==='scan'?'interrupted':'uncertain';if(j.updateScan){const batch=s.batches.find(b=>b.id===j.result?.batchId&&b.kind==='materialUpdate');if(batch?.status==='reading'){batch.status='failed';batch.error='上次目录检查中断，请重新检查。';}}j.error={code:'INTERRUPTED',message:j.kind==='scan'?'上次扫描中断，可重新扫描。':'上次请求中断，结果未知；请核对服务用量后手动重试。'};}});
  const iconState=this.store.readTopicIcons(),legacyIcons=Object.entries(iconState.topicIcons||{}).filter(([topic,value])=>D.hasTopic(iconState.knowledge,topic)&&typeof value==='string'&&require('./assistant.cjs').ICON_ASSETS.includes(value));if(legacyIcons.length)this.tx('icons.normalize-legacy-assets',s=>{for(const [topic,asset] of legacyIcons)require('./assistant.cjs').setAsset(s,topic,asset);});
  if(this.store.read().system.questionMaterialPolicy!==1)this.tx('questions.material-policy',s=>{for(const q of s.questions)if(q.status==='approved'&&D.validateQuestion(q,s.materials,s.knowledge).some(e=>e.includes('安全题前视图'))){q.status='needsVerification';q.reviewReason='图表材料尚未绑定防泄题视图，请重新审核';q.version++;q.versionId=q.id+'@'+q.version;}s.system.questionMaterialPolicy=1;});this.commands=this.createCommands();this.recoverMaterialPreviews();
 }
 read(){return this.store.read();}
 publicState(){const s=this.read(),closed=require('./closed-round.cjs'),round=closed.current(s);delete s.system.wordOrganizers;if(round){const out=QuestionNumbering.project(s,closed.publicState(s,round));out.topicIconDefaults=require('./topic-icon-defaults.cjs').project(s,out.knowledge);return out;}QuestionNumbering.project(s);s.assistantModel=require('./assistant.cjs').identity(s);s.imageConnection=ImageConnection.publicConfig(this,s.system);s.verifiedModelIdentities=VerifiedModelIdentities.project(this,s);Object.assign(s,IconImages.publicImages(s));delete s.system.imageConnection;s.assistantAttachments=(s.assistantAttachments||[]).map(require('./assistant-attachments.cjs').publicMetadata);s.managedCopy=require('./feedback-copy.cjs').managedCopy(s);s.galaxy=require('./galaxy.cjs').snapshot(s);s.reviewPlan=D.reviewPlan(s);s.activeTopics=D.activeTopics(s);s.knowledge=D.topicCatalog(s);s.topicIconDefaults=require('./topic-icon-defaults.cjs').project(s,s.knowledge);require('./question-labels.cjs').project(s);s.connections=TextConnections.publicConnections(s);s.jobs=s.jobs.map(j=>{const visible={...j};for(const key of [...JOB_INTERNAL_FIELDS,'sourceParagraphs'])delete visible[key];return {...visible,runs:(j.runs||[]).map(run=>({...run,billedCny:require('./billing.cjs').charge(run.usage,run.tariff)}))};});s.materials=s.materials.map(({filePath,managedDocument,...m})=>({...m,...(managedDocument&&{managedDocument:{hasSource:!!managedDocument.sourceRelative}})}));s.roots=s.roots.map(({path,previousPaths,...r})=>({...r,displayPath:path}));s.batches=s.batches.map(({rootPath,...b})=>({...b,...(rootPath?{displayPath:rootPath}:{}),items:b.items.map(({filePath,stageFile,stageDigest,basePath,...x})=>x)}));s.covers=s.covers.map(({filePath,...c})=>({...c,url:'zhifu-asset://cover/'+c.id}));return require('./interactive-demos.cjs').redact(s);}
 tx(action,fn,input={}){const result=this.store.transaction(action,s=>{QuestionNumbering.synchronize(s);const value=fn(s);QuestionNumbering.synchronize(s);return value;},{operationKey:input.operationKey,entityId:input.entityId,expectedRevision:input.expectedRevision});this.emit('change',{action,revision:result.state.revision});return result.result;}
 async execute(action,input={},knownRevision){if(this.closed)fail('CLOSED','应用已关闭');const handler=this.commands[action];if(!handler)fail('UNKNOWN_ACTION','没有注册此操作');if(!input||typeof input!=='object'||Array.isArray(input))fail('VALIDATION','操作参数无效');
  if(action!=='state.get')require('./closed-round.cjs').enforce(this.store.readRound(action.startsWith('session.')?input.sessionId:undefined),action,input);
  if(action==='search.media.preview'||action==='manual.knowledge.demo.list')return {result:await handler(input)};
  if(action==='knowledge.editor.get'||action==='galaxy.subject.inspect'||action==='material.organizer.get')return {result:await handler(input)};
  const critical=['proposal.write','backup.restore','package.import.commit','material.commit','material.update.apply','material.update.managed.apply','root.save','connection.save','connection.credential','package.export','cover.seedream.credential','cover.seedream.generate','cover.image.save','cover.image.profile.save','cover.image.test','cover.image.generate','cover.bind','icon.image.generate','icon.image.normalize','knowledge.workflow.plan.commit','knowledge.workflow.document.configure','knowledge.workflow.document.resolve','knowledge.workflow.document.relink','knowledge.workflow.backup'].includes(action);if(critical)this.activeWrites=(this.activeWrites||0)+1;try{const result=await handler(input);if(action==='terms.rate'||action==='terms.undo'||action==='task.toggle'&&input.compact===true){this.planBackup();return {result};}if(['session.saveDraft','assistant.draft'].includes(action)&&input.compactDraft===true){this.planBackup();return {result};}if(action==='model.text.select'||action==='model.image.select')return {result};if(action==='galaxy.view.save')return {result:result??null};if(!action.startsWith('state.')&&!['terms.list','report.get','usage.get','search','material.read','knowledge.sources','backup.preview','topic.inspect','galaxy.view.save','galaxy.sync','material.update.detail','material.sync.review','root.directory.pick','cover.seedream.status','cover.seedream.credential','cover.image.status','cover.image.save','cover.image.profile.save','cover.image.test','knowledge.workflow.plan.preview','knowledge.workflow.document.scan','knowledge.workflow.document.location','knowledge.workflow.document.location.pick','knowledge.workflow.backup.preview','knowledge.workflow.backup.status'].includes(action))this.planBackup();
  const state=Number.isSafeInteger(knownRevision)&&knownRevision===this.store.readRevision()?undefined:this.publicState();
  return {result:result??null,...(state&&{state}),capabilities:{desktop:!!this.io.pickFiles,credentials:!!this.vault&&await this.vault.available(),notifications:!!this.io.notify,demo:this.demo,review:this.review}};}finally{if(critical)this.activeWrites--;}}
 find(s,collection,value,label){const entity=s[collection].find(x=>x.id===value);if(!entity)fail('NOT_FOUND',`${label}不存在或已删除`);return entity;}
 question(s,value){return this.find(s,'questions',value,'题目');}
 attempt(s,sessionId,questionId){const session=this.find(s,'sessions',sessionId,'会话'),question=session.questions.find(q=>q.id===questionId);if(!question)fail('NOT_FOUND','该题不属于当前会话');const attempt=this.find(s,'attempts',session.attemptIds[questionId],'作答记录');return {session,question,attempt};}
 mutableSession(session){if(!['active','paused'].includes(session.status))fail('READ_ONLY',session.status==='abandoned'?'本轮已放弃，不能恢复或批阅':'本轮已交卷，历史回答不能修改');}
 assertVersion(actual,expected){if(!Number.isSafeInteger(expected)||actual!==expected)fail('CONFLICT','内容版本已变化，请重新载入，未覆盖你的输入。');}
 enqueue(s,session,question,attempt,requestAI,selected){
  const revision=attempt.revisions.at(-1),rule=s.tasks.find(t=>t.id==='grading'),connection=selected?.connection||require('./text-request-options.cjs').defaultConnection(s,rule),fingerprint=connection?D.connectionFingerprint(connection):'unassigned';
  const operation=hash({attemptId:attempt.id,answerRevision:revision.number,rubricVersion:question.versionId,connection:fingerprint,...(selected&&{connectionId:connection.id,...selected.fields})});let job=s.jobs.find(j=>j.key===operation);if(job){attempt.gradingJobId=job.id;if(requestAI&&job.status==='awaitingConsent')job.status='queued';if(job.status==='succeeded'&&job.result)attempt.result=clone(job.result);return job;}
  job={id:id('job'),kind:'grading',taskId:'grading',key:operation,sessionId:session.id,attemptId:attempt.id,questionId:question.id,questionVersionId:question.versionId,answerRevision:revision.number,question:clone(question),answer:clone(revision.answer),...selected?.fields,connectionId:connection?.id||'',connectionFingerprint:fingerprint,maxTokens:rule.maxTokens,status:requestAI?'queued':'awaitingConsent',createdAt:now(),usage:null,result:null,error:null};s.jobs.push(job);attempt.gradingJobId=job.id;return job;
 }
 recordSubmission(attempt){const last=attempt.revisions.at(-1);if(last&&equal(last.answer,attempt.draft))return last;const revision={number:(last?.number||0)+1,answer:clone(attempt.draft),submittedAt:now()};attempt.revisions.push(revision);return revision;}
 createCommands(){const command=Object.create(null);
  command['model.text.select']=input=>require('./text-request-options.cjs').selectActive(this,input);
  command['task.toggle']=input=>{
   const receipt=TaskSwitches.toggle(this,input);
   if(input.compact===true)return receipt;
   this.emit('change',{action:'task.toggle',revision:this.store.readRevision()});
   const {id,enabled,version}=receipt;
   return {id,enabled,version};
  };
  command['material.sync.review']=input=>require('./sync-review.cjs').review(this,input);
  Object.assign(command,this.assistCommands(),require('./assistant-attachments.cjs').commands.call(this),require('./topics.cjs').commands.call(this),require('./knowledge.cjs').commands.call(this),require('./icon-scenes.cjs').commands.call(this),require('./galaxy-appearance.cjs').commands.call(this),require('./galaxy.cjs').commands.call(this),require('./question-material.cjs').commands.call(this),require('./material-updates.cjs').commands.call(this));
  command['state.get']=()=>({version:appVersion});
  Object.assign(command,TermStudy.commands(this),
   Subjects.commands(this),
   require('./knowledge-managed-documents.cjs').commands(this),require('./knowledge-workflow.cjs').commands(this),
   require('./chapter-groups.cjs').commands(this),require('./manual-knowledge.cjs').commands(this),
   require('./material-organization-ai.cjs').commands(this),require('./word-organizer.cjs').commands(this));
  const workflowBackup=require('./knowledge-workflow-backup.cjs');
  command['knowledge.workflow.backup']=input=>workflowBackup.create(this,input);
  command['knowledge.workflow.backup.preview']=input=>workflowBackup.preview(this,input);
  command['knowledge.workflow.backup.status']=()=>workflowBackup.status(this);
  command['knowledge.sources']=input=>require('./source-evidence.cjs').sources(this,input);
  const knowledgeEditor=require('./knowledge-editor.cjs');
  command['knowledge.editor.get']=input=>knowledgeEditor.context(this,input);
  command['knowledge.editor.save']=input=>this.tx('knowledge.editor.save',s=>knowledgeEditor.save(this,s,input),input);
  command['asset.gallery.edit']=input=>this.tx('asset.gallery.edit',s=>require('./asset-gallery.cjs').edit(s,input),input);
  command['asset.gallery.batch']=input=>this.tx('asset.gallery.batch',s=>require('./asset-gallery.cjs').batch(s,input),input);
  command['icon.label']=input=>this.tx('icon.label',s=>require('./assistant.cjs').setLabel(s,input),input);
  command['topic.create']=input=>this.tx('topic.create',s=>{
   const existing=typeof input.name==='string'?Object.entries(s.knowledge).find(([,name])=>D.topicNameKey(name)===D.topicNameKey(input.name)):null,visible=D.topicCatalog(s);
   const topics=require('./topics.cjs'),name=topics.nameFor(s,input.name,existing&&!D.hasTopic(visible,existing[0])?existing[0]:undefined);
   if(Object.keys(s.knowledge).length>=1000)fail('LIMIT','主题数量已达上限');let item;
   if(input.batchId||input.itemId){const batch=this.find(s,'batches',input.batchId,'索引预览');if(batch.kind!=='materials'||batch.status!=='preview')fail('STATUS','索引预览已变化，请重新打开');item=batch.items.find(x=>x.id===input.itemId);if(!item||item.change==='missing')fail('CONTEXT','当前资料不能设置知识主题');}
   const topicId=existing?.[0]||id('topic');s.knowledge[topicId]=name;s.system.mapTopicIds=[...new Set([...(s.system.mapTopicIds||[]),topicId])];if(input.icon!==undefined)require('./assistant.cjs').setAsset(s,topicId,input.icon,s.topicIcons?.[topicId]?.version||0);if(item)item.topic=topicId;
   const prior=existing?topics.assignmentFor(s,topicId):null;
   const assignment=prior||(input.assignment===undefined?null:topics.setAssignment(s,topicId,input.assignment));
   return {id:topicId,name,icon:'TopicGeneric',...(assignment&&{assignment}),...(prior&&input.assignment&&{assignmentRetained:true})};
  },input);
  command['question.save']=input=>this.tx('question.save',s=>{
   const incoming=clone(input.question);if(!incoming||!D.TYPES.includes(incoming.type)||!D.hasTopic(s.knowledge,incoming.topic)||typeof incoming.title!=='string'||!incoming.title.trim())fail('VALIDATION','请填写有效题型、知识归属和题干');if(incoming.sourceId&&!s.materials.some(m=>m.id===incoming.sourceId&&m.chapters.some(c=>c.id===incoming.anchorId)))fail('VALIDATION','来源与章节不匹配');
   const existing=s.questions.find(q=>q.id===incoming.id);if(input.isNew&&existing)fail('CONFLICT','此题目已经建立');if(!input.isNew&&!existing)fail('NOT_FOUND','编辑的题目不存在');
   if(existing){this.assertVersion(existing.version,input.expectedVersion);s.questionVersions.push({id:existing.versionId,questionId:existing.id,snapshot:clone(existing)});incoming.code=existing.code;incoming.originalCode=existing.originalCode;incoming.version=existing.version+1;incoming.status=existing.status==='approved'?'pendingReview':'draft';}
   else{if(input.expectedVersion!==0)fail('CONTEXT','新建题缺少初始版本');incoming.id=id('question');incoming.code=D.allocateCode(s);incoming.version=1;incoming.status='draft';}
   require('./question-labels.cjs').assign(incoming);delete incoming.displayTitle;delete incoming.displayCode;delete incoming.displayCodeAliases;incoming.versionId=incoming.id+'@'+incoming.version;incoming.updatedAt=now();delete incoming.history;delete incoming.apiKey;
   if(existing)s.questions[s.questions.findIndex(x=>x.id===existing.id)]=incoming;else s.questions.push(incoming);return {id:incoming.id,code:incoming.code,version:incoming.version};
  },input);
  command['question.approve']=input=>this.tx('question.approve',s=>{const q=this.question(s,input.id);this.assertVersion(q.version,input.expectedVersion);const errors=D.validateQuestion(q,s.materials,s.knowledge);if(errors.length)fail('VALIDATION',errors.join('；'));require('./question-material.cjs').assertSafe(this,q);q.status='approved';q.reviewedAt=now();q.sourceHash=s.materials.find(m=>m.id===q.sourceId)?.hash||null;q.sourceVersion=s.materials.find(m=>m.id===q.sourceId)?.version||null;return {id:q.id,version:q.version};},input);
  command['question.return']=input=>this.tx('question.return',s=>{const q=this.question(s,input.id);this.assertVersion(q.version,input.expectedVersion);if(typeof input.reason!=='string'||!input.reason.trim())fail('VALIDATION','请填写修改意见');q.status='returned';q.reason=input.reason;return {id:q.id};},input);
  command['question.archive']=input=>this.tx('question.archive',s=>{const q=this.question(s,input.id);this.assertVersion(q.version,input.expectedVersion);q.status='archived';return {id:q.id};},input);
  command['settings.save']=input=>this.tx('settings.save',s=>{this.assertVersion(s.settings.version||1,input.expectedVersion);const allowed=['theme','fontSize','minutes','maxQuestions','termsPerRound','priority','reminderCycle','reminderTime','reminderDays','reminderOnce','timezone','missedReminder','notifications','minimizeToTray','backupMode','backupRetention','budget'];const next={...s.settings};for(const key of allowed)if(Object.hasOwn(input.patch,key))next[key]=clone(input.patch[key]);next.fontSize=Number(next.fontSize);next.backupRetention=Number(next.backupRetention);next.minutes=Number(next.minutes);next.maxQuestions=Number(next.maxQuestions);const errors=D.validateSettings(next);if(errors.length)fail('VALIDATION',errors.join('；'));next.termsPerRound=Number(next.termsPerRound);next.version=(s.settings.version||1)+1;s.settings=next;return {version:next.version};},input);
  command['task.save']=input=>this.tx('task.save',s=>{const t=this.find(s,'tasks',input.id,'任务规则');this.assertVersion(t.version,input.expectedVersion);if(input.connectionId&&input.connectionId!=='local'&&!s.connections.some(c=>c.id===input.connectionId))fail('NOT_FOUND','模型连接不存在');if(t.id!=='icons'&&!positiveInt(input.maxTokens))fail('VALIDATION','输出上限应为正整数');t.connectionId=t.id==='icons'?'local':input.connectionId||'';t.maxTokens=Number(input.maxTokens||t.maxTokens);t.runMode=t.id==='grading'&&['manual','on-submit','on-finish'].includes(input.runMode)?input.runMode:'manual';t.version++;return {id:t.id,version:t.version};},input);
  command['connection.save']=input=>TextConnections.save(this,input);
  command['connection.credential']=input=>TextConnections.saveCredential(this,input);
  command['connection.remove']=async input=>{const c=this.find(this.read(),'connections',input.id,'连接');const result=this.tx('connection.remove',s=>{const target=this.find(s,'connections',c.id,'连接');this.assertVersion(target.version,input.expectedVersion);if(s.jobs.some(j=>j.connectionId===c.id&&j.status==='running'))fail('BUSY','连接仍有任务运行，请先取消任务');s.connections=s.connections.filter(x=>x.id!==c.id);for(const t of s.tasks)if(t.connectionId===c.id){t.connectionId='';t.version++;}return {id:c.id};},input);await this.vault?.remove(c.credentialRef);return result;};
  command['connection.test']=input=>this.testConnection(input);
  command['connection.models']=async input=>{const c=this.find(this.read(),'connections',input.id,'连接');if(c.provider!=='DeepSeek'||!/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(c.baseUrl))fail('CAPABILITY','此入口只获取DeepSeek官方模型信息');const fingerprint=D.connectionFingerprint(c),key=await this.vault.get(c.credentialRef),response=await (this.fetchImpl||fetch)('https://api.deepseek.com/models',{headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(20000),redirect:'error'});if(!response.ok)fail('HTTP','模型信息获取失败：HTTP '+response.status);const out=await response.json();const model=out.data?.find(x=>x.id===c.model);if(!model)fail('MODEL','官方模型列表中没有当前模型，请核对模型ID');return this.tx('connection.models',s=>{const saved=this.find(s,'connections',c.id,'连接');if(D.connectionFingerprint(saved)!==fingerprint)fail('CONFLICT','连接配置已变化，请重新获取');saved.modelDisplayName=String(model.name||model.id).slice(0,160);saved.modelDiscoveredAt=now();if(Array.isArray(model.input_modalities)){saved.modelInputModalities=model.input_modalities.filter(x=>['text','image'].includes(x));saved.modelMetadataFingerprint=fingerprint;}else{delete saved.modelInputModalities;delete saved.modelMetadataFingerprint;}return {id:c.id,name:saved.modelDisplayName};},input);};

  command['summary.adopt']=input=>this.tx('summary.adopt',s=>{const job=this.find(s,'jobs',input.id,'摘要任务');if(job.kind!=='summary'||job.status!=='succeeded'||!job.result?.summary)fail('STATUS','此摘要尚不能采用');const material=this.find(s,'materials',job.materialId,'来源资料');if(material.hash!==job.sourceHash||material.needsRebind||material.status!=='indexed')fail('FILE_CHANGED','来源已变化或失联，请重新核对原文再生成');material.summary={jobId:job.id,chapterId:job.chapterId,text:job.result.summary,nodes:job.result.nodes||[],sourceHash:material.hash,adoptedAt:now()};job.result.adoptedAt=material.summary.adoptedAt;return {topic:material.topic};},input);
  const startSession=(s,input,currentDate=new Date(),plannedIds)=>{
   if(!Array.isArray(input.types)||!input.types.length||input.types.some(t=>!D.TYPES.includes(t))||!positiveInt(input.count)||input.count>200||!['practice','exam'].includes(input.mode))fail('VALIDATION','请检查题型、题量及模式');
   const candidates=D.reviewCandidates(s,{topic:input.topic,types:input.types,questionIds:input.questionIds,currentDate});if(!candidates.length)fail('EMPTY','所选范围没有审核通过的可用题目');
   const byId=plannedIds&&new Map(candidates.map(question=>[question.id,question]));
   const chosen=plannedIds?plannedIds.map(questionId=>byId.get(questionId)):candidates.slice(0,input.count);
   if(chosen.some(question=>!question))fail('TODAY_PLAN_GONE','今日复习计划已更新。');
   if(input.gradingMode!==undefined&&!['manual','on-submit','on-finish'].includes(input.gradingMode))fail('VALIDATION','本轮批阅方式无效');const questions=chosen.map(clone),session={id:id('session'),mode:input.mode,gradingMode:input.gradingMode==='manual'||!input.gradingMode&&s.tasks.find(t=>t.id==='grading')?.runMode==='manual'?'manual':'on-finish',status:'active',questions,attemptIds:{},position:0,startedAt:now(),submittedAt:null};
   for(const q of questions){const attempt={id:id('attempt'),sessionId:session.id,questionId:q.id,questionVersionId:q.versionId,draft:{selected:[],order:q.type==='排序'?q.options.map(o=>o.id):[],text:'',fullName:'',explanation:'',unit:q.unit||''},draftVersion:1,revisions:[],result:null,gradingJobId:null};s.attempts.push(attempt);session.attemptIds[q.id]=attempt.id;}s.sessions.push(session);s.system.closedRoundId=session.id;return {id:session.id,count:questions.length};
  };
  command['session.start']=input=>this.tx('session.start',s=>startSession(s,input),input);
  command['session.startToday']=input=>this.tx('session.startToday',s=>{
   if(s.sessions.some(round=>['active','paused'].includes(round.status)))fail('ROUND_LOCKED','已有一轮复习未交卷，请先继续本轮。');
   const topic=input.topic;
   if(!D.hasTopic(s.knowledge,topic))fail('TODAY_PLAN_GONE','该主题已不在今日复习计划中。');
   const currentDate=new Date(),plan=D.reviewPlan(s,currentDate);
   const {todayReviewTopics}=require('../../renderer/home-progress-data.js');
   const listed=todayReviewTopics({...s,knowledge:D.topicCatalog(s),reviewPlan:plan});
   if(!listed.some(item=>item.id===topic))fail('TODAY_PLAN_GONE','该主题已不在今日复习计划中。');
   const plannedIds=plan.questions.filter(item=>item.topic===topic).map(item=>item.id);
   return startSession(s,{topic,types:D.TYPES,questionIds:plannedIds,count:plannedIds.length,mode:'practice'},currentDate,plannedIds);
  },input);
  command['session.saveDraft']=input=>{
   const receipt=this.store.saveAnswerDraft(input);
   if(input.compactDraft===true)return receipt;
   this.emit('change',{action:'session.saveDraft',revision:this.store.readRevision()});
   return {attemptId:receipt.attemptId,version:receipt.version};
  };
  command['session.position']=input=>this.tx('session.position',s=>{const session=this.find(s,'sessions',input.sessionId,'会话');this.mutableSession(session);if(!Number.isInteger(input.position)||input.position<0||input.position>=session.questions.length)fail('VALIDATION','题目位置无效');session.position=input.position;return {id:session.id,position:session.position};},input);
  command['session.pause']=input=>this.tx('session.pause',s=>{const session=this.find(s,'sessions',input.sessionId,'会话');this.mutableSession(session);session.status='paused';return {id:session.id};},input);
  command['session.abandon']=input=>this.tx('session.abandon',s=>{const session=this.find(s,'sessions',input.sessionId,'会话');if(session.status==='abandoned')return {id:session.id,alreadyAbandoned:true};this.mutableSession(session);session.status='abandoned';session.abandonedAt=now();if(s.system.closedRoundId===session.id||!Object.hasOwn(s.system,'closedRoundId'))s.system.closedRoundId=null;return {id:session.id};},input);
  command['session.resume']=input=>this.tx('session.resume',s=>{const session=this.find(s,'sessions',input.sessionId,'会话');this.mutableSession(session);session.status='active';s.system.closedRoundId=session.id;return {id:session.id,position:session.position};},input);
  // Kept for older clients: this command saves only. Grading is exclusively at finish.
  command['session.submit']=input=>this.tx('session.submit',s=>{const {session,question,attempt}=this.attempt(s,input.sessionId,input.questionId);this.mutableSession(session);this.assertVersion(attempt.draftVersion,input.expectedVersion);const errors=D.validateAnswer(question,attempt.draft);if(errors.length)fail('VALIDATION',errors.join('；'));const revision=this.recordSubmission(attempt);return {attemptId:attempt.id,revision:revision.number,result:{status:'saved',correct:null}};},input);
  command['session.finish']=input=>{
   const result=this.tx('session.finish',s=>{const session=this.find(s,'sessions',input.sessionId,'会话');if(session.status==='submitted')return {id:session.id,jobIds:[],alreadySubmitted:true};this.mutableSession(session);const jobIds=[];
   const requestAI=TaskSwitches.enabled(s,'grading')&&input.requestAI!==false&&(session.gradingMode||s.tasks.find(t=>t.id==='grading').runMode)!=='manual';
   let selected;
   for(const q of session.questions){const a=this.find(s,'attempts',session.attemptIds[q.id],'作答');a.result=D.grade(q,a.draft);if(a.result.status!=='unanswered'){this.recordSubmission(a);if(a.result.status==='pending'){
    if(requestAI&&selected===undefined)selected=require('./text-request-options.cjs').resolve(s,input.requestOptions);
    jobIds.push(this.enqueue(s,session,q,a,requestAI,selected).id);
   }}}session.status='submitted';session.submittedAt=now();if(require('./closed-round.cjs').current(s)?.id===session.id||s.system.closedRoundId===session.id||!Object.hasOwn(s.system,'closedRoundId'))s.system.closedRoundId=null;return {id:session.id,jobIds};},input);for(const jobId of result.jobIds)queueMicrotask(()=>this.runJob(jobId));return result;
  };
  command['mark.toggle']=input=>this.tx('mark.toggle',s=>{if(!s.questions.some(q=>q.id===input.questionId)&&!s.sessions.some(x=>x.questions.some(q=>q.id===input.questionId)))fail('NOT_FOUND','题目不存在');s.marks=s.marks.includes(input.questionId)?s.marks.filter(x=>x!==input.questionId):[...s.marks,input.questionId];return {marked:s.marks.includes(input.questionId)};},input);
  command['usage.get']=()=>({...require('./billing.cjs').monthly({jobs:this.store.readBillingJobs()}),images:require('./image-usage.cjs').billing(this.store)});
  command['report.get']=input=>require('./learning-report-metrics.cjs').learningReport(this,input);
  command.search=async input=>{
   await VisualSearch.backfill(this);
   require('./closed-round.cjs').enforce(this.store.readRound(),'search',input);
   const term=String(input.query||'').trim().slice(0,200),s=this.read(),allNodes=require('./galaxy.cjs').mapNodes(s),topicNames=D.topicCatalog(s);
   const termHits=term?TermStudy.search(this,term):[],extraTerms=VisualSearch.conceptAliases(term,termHits);
   const media=VisualSearch.visualRows(this,s,allNodes,topicNames,term,extraTerms);
   if(!term)return {topics:[],questions:[],materials:[],sections:[],media};
   const termKey=term.toLowerCase(),matches=value=>String(value).toLowerCase().includes(termKey);
   const hits=[];
   for(const {id,title,displayTitle,conclusion,topic,materialId,adopted,content} of allNodes){
    let excerpt='';
    if(!matches(title+' '+conclusion)){
     if(!content)continue;
     const body=content?.body?.replace(/\(munin-source:[^)]+\)/g,'');
     const detail=[displayTitle,body,content?.caution,...(content?.details||[]),...(content?.sourceDetails||[]),...(content?.sourceCautions||[]),
      ...(content?.sources||[]).map(source=>source.label)].find(value=>value&&matches(value));
     if(!detail)continue;
     const index=detail.toLowerCase().indexOf(termKey),start=Math.max(0,index-45),end=index+term.length+85;
     excerpt=(start?'…':'')+detail.slice(start,end).replace(/\s+/g,' ')+(end<detail.length?'…':'');
    }
    hits.push({id,title,conclusion,topic,materialId,adopted,...(excerpt&&{excerpt})});
   }
   const nodes=hits.sort((a,b)=>Number(b.title.toLowerCase()===termKey)-Number(a.title.toLowerCase()===termKey)).slice(0,30);
   const conceptMatch=extraTerms.length?VisualSearch.textMatcher([term,...extraTerms]):null;
   const terms=conceptMatch?termHits.filter(entry=>conceptMatch([entry.term,entry.fullName,entry.zhName,entry.studyContext,
    entry.manual?entry.meaning:''].join(' '))):termHits;
   const linkedSections=media.filter(item=>item.matchContext);
   return {nodes,terms,topics:Object.entries(topicNames).filter(([key,name])=>matches(key+' '+name)).map(([key,name])=>({id:key,name})),
    questions:s.questions.filter(q=>q.status!=='archived'&&QuestionNumbering.matches(s,q,term)).map(q=>QuestionNumbering.projectQuestion(s,{...q,displayTitle:require('./question-labels.cjs').title(q,s)})),
    materials:s.materials.filter(m=>matches(m.name)),sections:this.store.searchSections(term,30,extraTerms,linkedSections),media};
  };
  command['search.media.preview']=input=>VisualSearch.preview(this,input);
  command['material.read']=input=>require('./material-rich.cjs').read(this,input);
  command['material.pick']=async input=>{if(!this.io.pickFiles)fail('DESKTOP_ONLY','请在桌面应用中选择原文件');const topic=input.topic||Object.keys(D.topicCatalog(this.read()))[0];if(!D.hasTopic(this.read().knowledge,topic))fail('TOPIC_REQUIRED','请先新增知识主题，再导入资料');const files=await this.io.pickFiles();if(!files?.length)return {cancelled:true};return this.stageFiles(files,topic);};
  command['root.save']=input=>require('./roots.cjs').save(this,input);
  command['root.directory.pick']=input=>require('./roots.cjs').pick(this,input);
  command['root.pick']=async input=>{if(!this.io.pickDirectory)fail('DESKTOP_ONLY','请在桌面应用中选择目录');const topic=input.topic||Object.keys(D.topicCatalog(this.read()))[0];if(!D.hasTopic(this.read().knowledge,topic))fail('TOPIC_REQUIRED','请先新增知识主题，再导入资料');const selected=await this.io.pickDirectory();if(!selected)return {cancelled:true};let rootId=input.rootId;if(rootId)this.find(this.read(),'roots',rootId,'资料根目录');else rootId=id('root');return this.startScan(selected,rootId,topic);};
  command['root.scan']=input=>{const root=this.find(this.read(),'roots',input.rootId,'资料根目录');if(!root.path)fail('REBIND','请先重新绑定目录');return this.startScan(root.path,root.id,input.topic||Object.keys(D.topicCatalog(this.read()))[0]);};
  command['material.commit']=input=>this.commitMaterials(input);
  command['material.bind']=async input=>{const material=this.find(this.read(),'materials',input.id,'资料');if(!this.io.pickFiles)fail('DESKTOP_ONLY','请在桌面应用中重新绑定原文件');const paths=await this.io.pickFiles({single:true});if(!paths?.length)return {cancelled:true};return this.stageFiles(paths,material.topic,{existingId:material.id});};
  command['material.open']=async input=>{const material=this.find(this.read(),'materials',input.id,'资料');if(!material.filePath||material.needsRebind)fail('REBIND','原文件尚未绑定，请先重新关联文件');await fs.access(material.filePath).catch(()=>fail('FILE_MISSING','原文件不存在，请重新定位'));if(!this.io.openPath)fail('DESKTOP_ONLY','系统打开只在桌面应用中可用');const error=await this.io.openPath(material.filePath);if(error)fail('OS_OPEN','系统无法打开原文件，请检查默认应用与文件权限');return {opened:true,id:material.id};};
  command['batch.discard']=input=>{const b=this.find(this.read(),'batches',input.id,'导入批次');if(require('./material-previews.cjs').source(b))return this.abandonMaterialPreview({...input,batchId:b.id});return this.tx('batch.discard',s=>{const b=this.find(s,'batches',input.id,'导入批次');if(b.status==='committed')fail('READ_ONLY','批次已经提交');b.status='discarded';return {id:b.id};},input);};
  command['questions.import.preview']=input=>this.previewQuestionImport(input);
  command['questions.import.commit']=input=>this.commitQuestionImport(input);
  command['questions.import.pick']=async()=>{if(!this.io.pickJSON)fail('DESKTOP_ONLY','请在桌面应用中选择题库文件');const file=await this.io.pickJSON();if(!file)return {cancelled:true};const raw=await fs.readFile(file,'utf8');if(Buffer.byteLength(raw)>20*1024*1024)fail('IMPORT','文件超过20MB');return this.previewQuestionImport({text:raw});};
  command['package.export']=input=>LearningPackage.exportPackage(this,input);
  command['package.import.pick']=()=>LearningPackage.pick(this);
  command['package.import.unlock']=input=>LearningPackage.unlock(this,input);
  command['package.import.cancel']=input=>{LearningPackage.discard(this,input.id);return {cancelled:true};};
  command['package.import.preview']=input=>this.previewPackage(input.text);
  command['package.import.commit']=input=>this.restorePackage(input);
  command['backup.create']=()=>this.createBackup();
  command['backup.preview']=async input=>{const b=this.find(this.read(),'backups',input.id,'备份');const packet=await this.backups.read(b);LearningPackage.validateDocuments(packet.payload);return {id:b.id,name:b.name,size:b.size,checksum:packet.checksum,missingBitmapCount:b.missingBitmapCount||0,...LearningPackage.describe(packet)};};
  command['backup.restore']=input=>this.restoreBackup(input);
  command['job.cancel']=input=>{const job=this.find(this.read(),'jobs',input.id,'任务');if(!['queued','running','paused','blocked','awaitingConsent'].includes(job.status))fail('STATUS','此任务不能取消');this.controllers.get(job.id)?.abort();return this.tx('job.cancel',s=>{const j=this.find(s,'jobs',job.id,'任务');j.status=j.kind==='scan'?'cancelled':job.status==='running'?'uncertain':'cancelled';j.updatedAt=now();return {id:j.id,status:j.status};},input);};
  command['job.retry']=input=>this.retryJob(input);
  command['job.dispute']=input=>this.tx('job.dispute',s=>{const j=this.find(s,'jobs',input.id,'批阅记录');if(typeof input.reason!=='string'||!input.reason.trim())fail('VALIDATION','请填写异议依据');j.dispute={reason:input.reason,createdAt:now()};j.status='needsReview';return {id:j.id};},input);
  command['job.generate']=input=>this.generateJob(input);
  command['cover.import']=input=>this.importCover(input);
  Object.assign(command,ImageConnection.commands(this),IconImages.commands(this));
  for(const action of ['icon.compose','galaxy.icon.design'])command[action]=()=>fail('CAPABILITY','请在知识图标的定制页使用图像生成 API。');
  command['cover.adopt']=input=>CoverBindings.adopt(this,input);
  command['cover.bind']=input=>CoverBindings.bind(this,input);
  command['cover.revert']=input=>CoverBindings.revert(this,input);
  command['proposal.save']=input=>this.saveProposal(input);
  command['proposal.preview']=input=>this.previewProposal(input);
  command['proposal.write']=input=>this.writeProposal(input);
  command['proposal.export']=input=>this.exportProposal(input);
  command['reminder.test']=async()=>{if(!this.io.notify)fail('DESKTOP_ONLY','此环境不支持系统通知');await this.io.notify({title:productName+' · 提醒测试',body:'系统通知已触发，点击可打开今日复习。',route:{name:'home'}});return {sent:true};};
  return command;
 }
 planBackup(){if(this.closed||this.seeding)return;clearTimeout(this.autoTimer);this.autoTimer=setTimeout(()=>this.autoBackup().catch(error=>{if(!this.closed){this.store.runtime({backupError:error.message});this.emit('change',{action:'backup.error'});}}),1000);this.autoTimer.unref?.();}
 async autoBackup(){const s=this.store.readRuntimeSettings();if(s.settings.backupMode!=='changed-daily'||s.system.lastAutoBackupDate===dateKey()||s.system.lastBackupRevision>=s.revision||this.backupRunning||this.restoreRunning||this.learningPackage?.packet)return;this.backupRunning=true;try{await this.createBackup('auto');}finally{this.backupRunning=false;}}
 async cleanupBackups(removed){
  const pending=[...(this.read().system.backupCleanup||[]),...removed],failed=[];
  for(const old of new Map(pending.map(b=>[b.id,b])).values())try{await this.backups.remove(old);}catch{failed.push(old);}
  const warning=failed.length?'新备份已保存；'+failed.length+'份旧备份暂未清理，将在下次备份重试。':null;
  this.store.runtime({backupCleanup:failed,backupError:warning});return warning;
 }
 async createBackup(kind='manual',name){
  this.activeWrites=(this.activeWrites||0)+1;
  try{const state=this.read(),meta=await LearningPackage.createLocal(this,state,{kind,name}),removed=[];
   try{this.tx('backup.create',s=>{s.backups.unshift(meta);removed.push(...rotateBackups(s.backups,Number(s.settings.backupRetention)));s.system.lastBackupRevision=state.revision+1;s.system.backupError=null;if(kind==='auto')s.system.lastAutoBackupDate=dateKey();return {id:meta.id};});}catch(e){await this.backups.remove(meta);throw e;}
   const cleanup=await this.cleanupBackups(removed);
   const missing=missingBackupEntries(meta);
   const warning=[cleanup,missing?`备份已保存，有 ${missing} 项源文件、图片或凭据缺失或已变化。可在恢复预览查看范围。`:null].filter(Boolean).join(' ');
   if(warning)this.store.runtime({backupError:warning});
   return {id:meta.id,size:meta.size,...(warning?{warning}:{})};
  }finally{this.activeWrites--;}
 }
 async restoreBackup(input){const state=this.read(),meta=this.find(state,'backups',input.id,'备份'),packet=await this.backups.read(meta);return this.applySnapshot(packet.payload,{name:'恢复前保护备份',expectedRevision:input.expectedRevision,operationKey:input.operationKey});}
 async applySnapshot(payload,{name,expectedRevision,operationKey,credentials}){
  const replay=this.store.operation(operationKey,'data.restore');if(replay)return replay;
  if(this.restoreRunning)fail('BUSY','已有恢复操作正在进行。');
  this.restoreRunning=true;
  try{
   const current=this.read();
   if(current.jobs.some(job=>job.status==='running'))fail('BUSY','请先取消运行中的任务再恢复');
   if(expectedRevision!==undefined&&current.revision!==expectedRevision)fail('CONFLICT','预览后数据发生变化，请重新查看恢复范围');
   LearningPackage.validateDocuments(payload);
   const credentialData=await LearningPackage.credentialsFor(this,payload,credentials);
   const protect=await LearningPackage.createLocal(this,current,{kind:'protection',name});
   return await this.restoreSnapshotFiles(payload,current,protect,credentialData,operationKey);
  }finally{this.restoreRunning=false;}
 }
 async restoreSnapshotFiles(payload,current,protect,credentialData,operationKey){
  const {documentAssets,localCredentials,missingCredentialCount,...archive}=payload;
  const hasBitmaps=!!archive.bitmapAssets,hasIconBitmaps=archive.bitmapAssets?.version===2,removed=[];
  let assetRestore,documentRestore,credentialRestore;
  try{
   assetRestore=await this.backups.restoreAssets(archive);
   if(documentAssets)documentRestore=await BackupDocuments.stage(this,archive,documentAssets);
   if(credentialData)credentialRestore=await BackupCredentials.stage(this,archive,credentialData);
   const next=assetRestore.payload;
   next.topicIcons=normalizeTopicIcons(next.topicIcons);
   this.tx('data.restore',s=>{
    const existing=s.backups,covers=s.covers,topicCovers=s.topicCovers,imageConnection=s.system.imageConnection;
    const iconImages=s.iconImages,iconImageBindings=s.iconImageBindings;
    const numbering=QuestionNumbering.restore(s.questionNumbering,next);
    Object.assign(s,{topicIcons:{},iconLabels:{},iconDrafts:{},iconScenes:{},iconAnalyses:[],conversations:[],
     improvements:[],retainedFeedbackCopy:[],assistantAttachments:[],assistantDraft:{text:'',product:''}},next);
    if(credentialRestore){
     s.system.imageConnection=credentialRestore.imageConnection;
     s.connections=credentialRestore.connections;
    }else{
     if(imageConnection!==undefined)s.system.imageConnection=imageConnection;
     else delete s.system.imageConnection;
     for(const c of s.connections){c.credentialRef=null;c.testedFingerprint=null;c.capabilities=[];}
    }
    if(documentRestore){
     s.materials=documentRestore.materials;
     s.roots=documentRestore.roots;
     if(documentRestore.proposals)s.proposals=documentRestore.proposals;
     documentRestore.writeSections();
    }else{
     for(const m of s.materials){delete m.filePath;m.needsRebind=true;}
     for(const r of s.roots){delete r.path;delete r.previousPaths;delete r.managedDirectory;r.needsRebind=true;}
    }
    Object.assign(s,IconImages.storedImages(s,hasIconBitmaps?s.iconImages:iconImages,hasIconBitmaps?s.iconImageBindings:iconImageBindings||{}));
    s.questionNumbering=numbering;
    if(s.system.taskTokenPolicy!==1){for(const t of s.tasks)t.maxTokens=10000;s.system.taskTokenPolicy=1;}
    s.revision=current.revision;
    s.codeSequence=Math.max(current.codeSequence,s.codeSequence);
    s.backups=[protect,...existing];
    removed.push(...rotateBackups(s.backups,Number(s.settings.backupRetention)));
    s.covers=(hasBitmaps?s.covers:covers).filter(c=>D.hasTopic(s.knowledge,c.topic));
    s.topicCovers=Object.fromEntries(Object.entries(hasBitmaps?s.topicCovers:topicCovers).filter(([topic])=>D.hasTopic(s.knowledge,topic)));
    s.batches=[];
    for(const j of s.jobs)if(['running','queued','paused'].includes(j.status))j.status='awaitingConsent';
    return {restored:true,full:!!documentRestore};
   },{operationKey,expectedRevision:current.revision});
  }catch(error){
   const rollback=await Promise.allSettled([credentialRestore,documentRestore,assetRestore].filter(Boolean).map(item=>item.rollback()));
   if(error.code==='RECOVERY'||rollback.some(result=>result.status==='rejected'))fail('RECOVERY','恢复未全部回滚，请保留保护备份文件：'+protect.fileName);
   await this.backups.remove(protect);
   throw error;
  }
  this.structuredDocuments?.clear();
  const incomplete=missingBackupEntries(protect);
  const warning=[await this.cleanupBackups(removed),incomplete?`恢复前有 ${incomplete} 项文件或凭据不可用，保护备份已收录当时可读内容。`:null].filter(Boolean).join(' ');
  return {restored:true,full:!!documentRestore,...(warning?{warning}:{})};
 }
 previewPackage(text){if(typeof text!=='string'||Buffer.byteLength(text)>80*1024*1024)fail('IMPORT','学习包格式无效或过大');const packet=D.safeJSON(text);validatePacket(packet);if(packet.payload.documentAssets||packet.payload.localCredentials)return LearningPackage.previewLocal(this,packet);const batch={id:id('batch'),kind:'package',status:'preview',createdAt:now(),payload:packet.payload,items:[],checksum:packet.checksum};this.tx('package.stage',s=>s.batches.push(batch));return {batchId:batch.id,questionCount:packet.payload.questions.length,sessionCount:packet.payload.sessions.length,checksum:batch.checksum};}
 async restorePackage(input){const replay=this.store.operation(input.operationKey,'data.restore');if(replay)return replay;if(typeof input.batchId==='string'&&input.batchId.startsWith('learning-package-'))return LearningPackage.commit(this,input);const batch=this.find(this.read(),'batches',input.batchId,'学习包批次');if(batch.kind!=='package'||batch.status!=='preview'||hash(batch.payload)!==batch.checksum)fail('IMPORT','学习包预览已失效');return this.applySnapshot(batch.payload,{name:'导入前保护备份',expectedRevision:input.expectedRevision,operationKey:input.operationKey});}
 previewQuestionImport(input){if(typeof input.text!=='string'||Buffer.byteLength(input.text)>20*1024*1024)fail('IMPORT','题库文件无效或过大');const parsed=D.safeJSON(input.text),raw=Array.isArray(parsed)?parsed:parsed.questions;if(!Array.isArray(raw)||!raw.length||raw.length>10000)fail('IMPORT','题库需包含1–10000题');const s=this.read(),items=raw.map((x,index)=>{const question=D.normalizeImportedQuestion(x,s.materials,s.knowledge),existing=s.questions.find(q=>q.id===x.id||q.code&&q.code===x.code);return {id:id('item'),index,question,existingId:existing?.id||null,decision:existing?'skip':'new',errors:D.validateQuestion(question,s.materials,s.knowledge)};});const batch={id:id('batch'),kind:'questions',createdAt:now(),status:'preview',items};this.tx('questions.import.stage',s=>s.batches.push(batch));return {batchId:batch.id,count:items.length};}
 commitQuestionImport(input){return this.tx('questions.import.commit',s=>{const b=this.find(s,'batches',input.batchId,'导入批次');if(b.kind!=='questions'||b.status!=='preview')fail('STATUS','导入批次不可提交');let count=0;const total=b.items.length;for(const item of b.items){const decision=input.decisions?.[item.id]||item.decision;if(decision==='skip')continue;if(decision!=='new')fail('VALIDATION','导入冲突处理无效');const q=clone(item.question);q.code=D.allocateCode(s);q.version=1;q.versionId=q.id+'@1';q.status='draft';q.updatedAt=now();s.questions.push(q);count++;}b.status='committed';b.committedAt=now();b.imported=count;b.items=[];return {count,skipped:total-count};},input);}
 async close(){if(this.closed)return;this.closed=true;clearTimeout(this.autoTimer);LearningPackage.discard(this);for(const c of this.controllers.values())c.abort();await new Promise(resolve=>setTimeout(resolve,20));this.store.close();}
}
Object.assign(AppService.prototype,require('./materials.cjs'),require('./ai-workflows.cjs'),require('./assistant.cjs').methods,require('./material-updates.cjs').methods,require('./material-previews.cjs').methods);
module.exports={AppService,databaseNames};
