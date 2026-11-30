'use strict';
const fs=require('node:fs');const path=require('node:path');const sqlite=require('node:sqlite');
const {emptyState,SCHEMA,DEFAULT_TERMS_PER_ROUND,now,equal,AppError,fail}=require('./domain.cjs');
const Database=sqlite.DatabaseSync||sqlite.Database;
const COLLECTIONS=['questions','questionVersions','sessions','attempts','materials','connections','tasks','jobs','backups','batches','proposals','roots','covers','iconAnalyses','conversations','improvements','assistantAttachments','iconImages'];
// These paid-request inputs are only used by backend validation/recovery. The
// renderer consumes the preserved result, raw receipt, runs and semanticNodes.
// sourceParagraphs stays available until the source-role/map projection is done.
const JOB_INTERNAL_FIELDS=['request','cardInputs','evidence','stimulusCatalog','allowedKnowledgeCards','workflowContext'];
const VisualSearch=require('./search-media.cjs');
class Store{
 constructor(file,{beforeCommit}={}){
  this.file=file;this.beforeCommit=beforeCommit;if(file!==':memory:')fs.mkdirSync(path.dirname(file),{recursive:true});this.db=new Database(file);
  this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
  this.db.exec(`CREATE TABLE IF NOT EXISTS state_meta(id INTEGER PRIMARY KEY CHECK(id=1),schema_version INTEGER NOT NULL,revision INTEGER NOT NULL,json TEXT NOT NULL);CREATE TABLE IF NOT EXISTS entities(collection TEXT NOT NULL,id TEXT NOT NULL,display_code TEXT,json TEXT NOT NULL,PRIMARY KEY(collection,id),UNIQUE(collection,display_code));CREATE TABLE IF NOT EXISTS operations(operation_key TEXT PRIMARY KEY,action TEXT NOT NULL,result TEXT NOT NULL,created_at TEXT NOT NULL);CREATE TABLE IF NOT EXISTS audit_log(id INTEGER PRIMARY KEY,action TEXT NOT NULL,entity_id TEXT,code TEXT,created_at TEXT NOT NULL);`);
  this.db.exec('CREATE TABLE IF NOT EXISTS document_sections(material_id TEXT NOT NULL,version INTEGER NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,json TEXT NOT NULL,PRIMARY KEY(material_id,version,id));CREATE INDEX IF NOT EXISTS document_section_material ON document_sections(material_id,version);');
  VisualSearch.installIndex(this.db);
  if(!this.db.prepare('SELECT id FROM state_meta WHERE id=1').get()){this.db.exec('BEGIN IMMEDIATE');try{this._write(emptyState());this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
  const version=this.db.prepare('SELECT schema_version FROM state_meta WHERE id=1').get().schema_version;if(version!==SCHEMA)fail('SCHEMA','数据版本不兼容，请保留数据库后联系升级。');
  if(this.read().system.taskTokenPolicy!==1)this.transaction('tasks.output-default-10000',s=>{for(const t of s.tasks)t.maxTokens=10000;s.system.taskTokenPolicy=1;});
 }
 read(){const meta=this.db.prepare('SELECT json,revision FROM state_meta WHERE id=1').get();const state=JSON.parse(meta.json),orders=state._order||{};delete state._order;state.settings={termsPerRound:DEFAULT_TERMS_PER_ROUND,...state.settings};state.revision=Number(meta.revision);for(const key of COLLECTIONS)state[key]=[];for(const row of this.db.prepare('SELECT collection,json FROM entities ORDER BY rowid').all()){if(!COLLECTIONS.includes(row.collection))fail('SCHEMA','数据库集合不兼容');state[row.collection].push(JSON.parse(row.json));}for(const key of COLLECTIONS){const positions=new Map((orders[key]||[]).map((value,index)=>[value,index]));state[key].sort((a,b)=>(positions.get(a.id)??Number.MAX_SAFE_INTEGER)-(positions.get(b.id)??Number.MAX_SAFE_INTEGER));}const analysis=state.tasks.find(t=>t.id==='analysis');if(analysis?.name==='资料分析与图标方向')analysis.name='资料分析';state.topicIcons=state.topicIcons||{};state.assistantDraft=state.assistantDraft||{text:'',product:''};for(const [taskId,name] of [['analysis','资料分析'],['assistant','学习助手']])if(!state.tasks.some(t=>t.id===taskId))state.tasks.push({id:taskId,name,capability:'text',version:1,connectionId:state.tasks.find(t=>t.id==='summary')?.connectionId||'',runMode:'manual',maxTokens:10000,retryPolicy:'manual'});return state;}
 // Closed-round authorization depends only on saved round identity and sessions.
 // Read it afresh for every command; no revision cache can mask a second writer.
 readRound(sessionId){
  const requested=typeof sessionId==='string'?sessionId:null;
  const row=this.db.prepare("SELECT json_type(json,'$.system.closedRoundId') AS kind,json_extract(json,'$.system.closedRoundId') AS id FROM state_meta WHERE id=1").get();
  if(row.kind!==null){
   const active=typeof row.id==='string'?row.id:null;
   const sessions=active||requested?this.db.prepare("SELECT json FROM entities WHERE collection='sessions' AND id IN (?,?)").all(active,requested).map(entry=>JSON.parse(entry.json)):[];
   return {system:{closedRoundId:row.id},sessions};
  }
  // Older libraries inferred the last active round from the saved order.
  const ordering=this.db.prepare("SELECT json_extract(json,'$._order.sessions') AS sessions FROM state_meta WHERE id=1").get().sessions;
  const positions=new Map(JSON.parse(ordering||'[]').map((id,index)=>[id,index]));
  const sessions=this.db.prepare("SELECT json FROM entities WHERE collection='sessions' AND (id=? OR json_extract(json,'$.status') IN ('active','paused')) ORDER BY rowid").all(requested).map(entry=>JSON.parse(entry.json));
  sessions.sort((a,b)=>(positions.get(a.id)??Number.MAX_SAFE_INTEGER)-(positions.get(b.id)??Number.MAX_SAFE_INTEGER));
  return {system:{},sessions};
 }
 readRuntimeSettings(){const row=this.db.prepare("SELECT revision,json_extract(json,'$.settings') AS settings,json_extract(json,'$.system') AS system FROM state_meta WHERE id=1").get();return {revision:Number(row.revision),settings:{termsPerRound:DEFAULT_TERMS_PER_ROUND,...JSON.parse(row.settings||'{}')},system:JSON.parse(row.system||'{}')};}
 readTextConnections(){return this.db.prepare("SELECT json FROM entities WHERE collection='connections'").all().map(row=>JSON.parse(row.json));}
 readTodayReviewInput(){
  const row=this.db.prepare("SELECT revision,json_extract(json,'$.settings') AS settings,json_extract(json,'$.system.closedRoundId') AS closedRoundId,json_type(json,'$.system.closedRoundId') AS closedRoundType,json_extract(json,'$.system.mapTopicIds') AS mapTopicIds,json_extract(json,'$.knowledge') AS knowledge,json_extract(json,'$._order') AS ordering,json_extract(json,'$.marks') AS marks FROM state_meta WHERE id=1").get();
  const system={mapTopicIds:JSON.parse(row.mapTopicIds||'[]')};
  if(row.closedRoundType!==null)system.closedRoundId=row.closedRoundId;
  const state={revision:Number(row.revision),system,settings:JSON.parse(row.settings||'{}'),knowledge:JSON.parse(row.knowledge||'{}'),marks:JSON.parse(row.marks||'[]'),questions:[],materials:[],sessions:[],attempts:[]};
  const entities=this.db.prepare("SELECT collection,json FROM entities WHERE collection IN ('questions','materials','sessions','attempts') ORDER BY rowid").all();
  for(const entry of entities)state[entry.collection].push(JSON.parse(entry.json));
  const orders=JSON.parse(row.ordering||'{}');
  for(const collection of ['questions','sessions']){
   const position=new Map((orders[collection]||[]).map((id,index)=>[id,index]));
   state[collection].sort((a,b)=>(position.get(a.id)??Number.MAX_SAFE_INTEGER)-(position.get(b.id)??Number.MAX_SAFE_INTEGER));
  }
  return state;
 }
 readRevision(){return Number(this.db.prepare('SELECT revision FROM state_meta WHERE id=1').get().revision);}
 readTopicIcons(){const row=this.db.prepare("SELECT json_extract(json,'$.knowledge') AS knowledge,json_extract(json,'$.topicIcons') AS topicIcons FROM state_meta WHERE id=1").get();return {knowledge:JSON.parse(row.knowledge||'{}'),topicIcons:JSON.parse(row.topicIcons||'{}')};}
 readCover(value){if(typeof value!=='string')return null;const row=this.db.prepare("SELECT json FROM entities WHERE collection='covers' AND id=?").get(value);return row?JSON.parse(row.json):null;}
 readIconImage(value){if(typeof value!=='string')return null;const row=this.db.prepare("SELECT json FROM entities WHERE collection='iconImages' AND id=?").get(value);return row?JSON.parse(row.json):null;}
 recordImageUsage(requestId,action,row){this.db.prepare('INSERT INTO operations VALUES(?,?,?,?) ON CONFLICT(operation_key) DO UPDATE SET result=excluded.result WHERE operations.action=excluded.action').run('image-usage:'+requestId,action,JSON.stringify(row),row.at);}
 readImageUsage(actions){
  const operations=this.db.prepare('SELECT operation_key,action,result,created_at FROM operations WHERE action IN ('+actions.map(()=>'?').join(',')+')').all(...actions).map(row=>({...row,result:JSON.parse(row.result)}));
  const candidates=this.db.prepare("SELECT id, CASE collection WHEN 'covers' THEN 'cover' ELSE 'icon' END AS kind,json_extract(json,'$.model') AS model,json_extract(json,'$.providerLabel') AS providerLabel,json_extract(json,'$.name') AS name,json_extract(json,'$.createdAt') AS createdAt,json_type(json,'$.generation')='object' AS generated FROM entities WHERE collection IN ('covers','iconImages')").all();
  return {operations,candidates};
 }
 readBillingJobs(){
  const order=this.db.prepare("SELECT json_extract(json,'$._order.jobs') AS jobs FROM state_meta WHERE id=1").get().jobs;
  const positions=new Map(JSON.parse(order||'[]').map((id,index)=>[id,index]));
  const rows=this.db.prepare("SELECT id,json_extract(json,'$.runs') AS runs,json_extract(json,'$.createdAt') AS createdAt,json_extract(json,'$.requestStartedAt') AS requestStartedAt FROM entities WHERE collection='jobs' ORDER BY rowid").all();
  rows.sort((a,b)=>(positions.get(a.id)??Number.MAX_SAFE_INTEGER)-(positions.get(b.id)??Number.MAX_SAFE_INTEGER));
  return rows.filter(row=>row.runs).map(({runs,...job})=>({...job,runs:JSON.parse(runs)}));
 }
 _write(state){
  // Serialize only metadata. Cloning all historical request bodies merely to
  // delete the collections made every small draft/mark write scale with them.
  const meta=Object.fromEntries(Object.entries(state).filter(([key])=>!COLLECTIONS.includes(key)));meta._order=Object.fromEntries(COLLECTIONS.map(key=>[key,(state[key]||[]).map(value=>value.id)]));
  this.db.prepare('INSERT INTO state_meta(id,schema_version,revision,json) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET schema_version=excluded.schema_version,revision=excluded.revision,json=excluded.json').run(SCHEMA,state.revision,JSON.stringify(meta));
  // Compare unchanged JSON inside SQLite instead of copying every old paid
  // receipt to JS for a second time during each small transaction.
  const existing=new Set(this.db.prepare('SELECT collection,id FROM entities').all().map(x=>x.collection+':'+x.id));
  const desired=new Set(COLLECTIONS.flatMap(key=>(state[key]||[]).map(value=>key+':'+value.id))),remove=this.db.prepare('DELETE FROM entities WHERE collection=? AND id=?');
  for(const key of [...existing.keys()])if(!desired.has(key)){const split=key.indexOf(':');remove.run(key.slice(0,split),key.slice(split+1));existing.delete(key);}
  const upsert=this.db.prepare('INSERT INTO entities(collection,id,display_code,json) VALUES(?,?,?,?) ON CONFLICT(collection,id) DO UPDATE SET display_code=excluded.display_code,json=excluded.json WHERE entities.json IS NOT excluded.json OR entities.display_code IS NOT excluded.display_code');
  for(const key of COLLECTIONS){const seen=new Set();for(const value of state[key]||[]){if(typeof value.id!=='string'||!value.id||seen.has(value.id))fail('INTEGRITY','数据标识缺失或重复');seen.add(value.id);const json=JSON.stringify(value),compound=key+':'+value.id;upsert.run(key,value.id,key==='questions'?value.code:null,json);existing.delete(compound);}}
  for(const key of existing.keys()){const split=key.indexOf(':');remove.run(key.slice(0,split),key.slice(split+1));}
 }
 transaction(action,mutate,{expectedRevision,operationKey,entityId}={}){
  this.db.exec('BEGIN IMMEDIATE');try{
   if(operationKey){const cached=this.db.prepare('SELECT action,result FROM operations WHERE operation_key=?').get(operationKey);if(cached){if(cached.action!==action)fail('OPERATION','操作键已用于其他动作');this.db.exec('COMMIT');return {result:JSON.parse(cached.result),state:this.read(),replayed:true};}}
   const state=this.read();if(expectedRevision!==undefined&&state.revision!==expectedRevision)fail('CONFLICT','数据已被其他操作修改，请重新载入后再保存。');
   const result=mutate(state);if(result&&typeof result.then==='function')fail('TRANSACTION','数据库事务内不能执行异步操作');state.revision++;this.beforeCommit?.(state);this._write(state);
   if(operationKey)this.db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(operationKey,action,JSON.stringify(result??null),now());
   this.db.prepare('INSERT INTO audit_log(action,entity_id,code,created_at) VALUES(?,?,?,?)').run(action,entityId||null,'OK',now());this.db.exec('COMMIT');return {state,result:result??null,replayed:false};
  }catch(error){this.db.exec('ROLLBACK');if(error instanceof AppError)throw error;if(error.code?.includes('CONSTRAINT'))fail('INTEGRITY','题目编号或对象标识冲突，保存未提交。');throw new AppError('STORAGE','保存失败，请检查磁盘空间及数据目录权限。');}
 }
 // Camera preferences are not a business-state mutation. Keep their own revision
 // and touch only the bounded metadata map, never historical jobs/entities.
 saveGalaxyView(input={}){
  const action='galaxy.view.save';this.db.exec('BEGIN IMMEDIATE');try{
   require('./closed-round.cjs').enforce(this.readRound(),action,input);
   if(input.operationKey){const cached=this.db.prepare('SELECT action,result FROM operations WHERE operation_key=?').get(input.operationKey);if(cached){if(cached.action!==action)fail('OPERATION','操作键已用于其他动作');this.db.exec('COMMIT');return JSON.parse(cached.result);}}
   const row=this.db.prepare("SELECT revision,json_type(json,'$.galaxy') AS galaxyType,json_type(json,'$.galaxy.views') AS viewsType,json_extract(json,'$.galaxy.views') AS views,json_extract(json,'$.galaxy.viewRevision') AS viewRevision FROM state_meta WHERE id=1").get();
   if(input.expectedRevision!==undefined&&Number(row.revision)!==input.expectedRevision)fail('CONFLICT','数据已被其他操作修改，请重新载入后再保存。');
   if(row.galaxyType!==null&&row.galaxyType!=='null'&&row.galaxyType!=='object'||row.viewsType!==null&&row.viewsType!=='null'&&row.viewsType!=='object')fail('SCHEMA','相机视图数据格式无效，请保留数据库后联系修复。');
   const {key,value}=require('./galaxy.cjs').validateCameraView(input),views=JSON.parse(row.views||'{}'),removedKeys=[];views[key]=value;while(Object.keys(views).length>200){const oldest=Object.keys(views)[0];delete views[oldest];removedKeys.push(oldest);}
   const viewRevision=(Number.isSafeInteger(row.viewRevision)&&row.viewRevision>=0?row.viewRevision:0)+1;if(!Number.isSafeInteger(viewRevision))fail('INTEGRITY','相机视图版本超出范围。');
   if(row.galaxyType===null||row.galaxyType==='null')this.db.prepare("UPDATE state_meta SET json=json_set(json,'$.galaxy',json(?)) WHERE id=1").run(JSON.stringify({version:1,layoutVersion:1,positions:{},assignments:{},nodeReviews:{},relations:[],views:{}}));
   this.db.prepare("UPDATE state_meta SET json=json_set(json,'$.galaxy.views',json(?),'$.galaxy.viewRevision',?) WHERE id=1").run(JSON.stringify(views),viewRevision);
   // The optional fault-injection hook retains its normal upcoming-state view.
   // Production has no hook, so this does not read any entity rows on the hot path.
   if(this.beforeCommit)this.beforeCommit(this.read());
   const result={saved:true,key,value,viewRevision,stateRevision:Number(row.revision),...(removedKeys.length?{removedKeys}:{})};
   if(input.operationKey)this.db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(input.operationKey,action,JSON.stringify(result),now());
   this.db.prepare('INSERT INTO audit_log(action,entity_id,code,created_at) VALUES(?,?,?,?)').run(action,input.entityId||null,'OK',now());this.db.exec('COMMIT');return result;
  }catch(error){this.db.exec('ROLLBACK');if(error instanceof AppError)throw error;if(error.code?.includes('CONSTRAINT'))fail('INTEGRITY','相机视图保存冲突，未提交修改。');throw new AppError('STORAGE','保存失败，请检查磁盘空间及数据目录权限。');}
 }
 saveAnswerDraft(input){
  const action='session.saveDraft';
  this.db.exec('BEGIN IMMEDIATE');
  try{
   const scope=this.readRound(input.sessionId);
   require('./closed-round.cjs').enforce(scope,action,input);
   const replay=this.operation(input.operationKey,action);
   if(replay){this.db.exec('COMMIT');return replay;}
   if(input.expectedRevision!==undefined&&this.readRevision()!==input.expectedRevision)fail('CONFLICT','数据已被其他操作修改，请重新载入后再保存。');
   const session=scope.sessions.find(row=>row.id===input.sessionId);
   if(!session)fail('NOT_FOUND','会话不存在或已删除');
   if(!session.questions.some(question=>question.id===input.questionId))fail('NOT_FOUND','该题不属于当前会话');
   if(!['active','paused'].includes(session.status))fail('READ_ONLY',session.status==='abandoned'?'本轮已放弃，不能恢复或批阅':'本轮已交卷，历史回答不能修改');
   const attemptId=session.attemptIds[input.questionId];
   const row=this.db.prepare("SELECT json FROM entities WHERE collection='attempts' AND id=?").get(attemptId??null);
   if(!row)fail('NOT_FOUND','作答记录不存在或已删除');
   const attempt=JSON.parse(row.json);
   if(!Number.isSafeInteger(input.expectedVersion)||attempt.draftVersion!==input.expectedVersion)fail('CONFLICT','内容版本已变化，请重新载入，未覆盖你的输入。');
   if(!input.answer||JSON.stringify(input.answer).length>250000)fail('VALIDATION','回答格式无效或过长');
   attempt.draft=input.answer;
   attempt.draftVersion++;
   attempt.savedAt=now();
   this.db.prepare("UPDATE entities SET json=? WHERE collection='attempts' AND id=?").run(JSON.stringify(attempt),attemptId);
   this.db.prepare('UPDATE state_meta SET revision=revision+1 WHERE id=1').run();
   if(this.beforeCommit)this.beforeCommit(this.read());
   const result={attemptId,version:attempt.draftVersion,savedAt:attempt.savedAt,revision:this.readRevision()};
   if(input.operationKey)this.db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(input.operationKey,action,JSON.stringify(result),now());
   this.db.prepare('INSERT INTO audit_log(action,entity_id,code,created_at) VALUES(?,?,?,?)').run(action,input.entityId||null,'OK',now());
   this.db.exec('COMMIT');
   return result;
  }catch(error){
   this.db.exec('ROLLBACK');
   if(error instanceof AppError)throw error;
   throw new AppError('STORAGE','保存失败，请检查磁盘空间及数据目录权限。');
  }
 }
 saveTaskToggle(input){
  const action='task.toggle';
  this.db.exec('BEGIN IMMEDIATE');
  try{
   require('./closed-round.cjs').enforce(this.readRound(),action,input);
   const replay=this.operation(input.operationKey,action);
   if(replay){this.db.exec('COMMIT');return replay;}
   const baseRevision=this.readRevision();
   if(input.expectedRevision!==undefined&&input.expectedRevision!==baseRevision)fail('CONFLICT','数据已被其他操作修改，请重新载入后再保存。');
   const row=this.db.prepare("SELECT json FROM entities WHERE collection='tasks' AND id=?").get(input.id);
   if(!row)fail('NOT_FOUND','任务规则不存在或已删除');
   const task=JSON.parse(row.json);
   if(input.expectedVersion!==undefined&&(!Number.isSafeInteger(input.expectedVersion)||task.version!==input.expectedVersion))fail('CONFLICT','内容版本已变化，请重新载入，未覆盖你的输入。');
   if((task.enabled!==false)!==input.enabled){
    task.enabled=input.enabled;
    task.version++;
    this.db.prepare("UPDATE entities SET json=? WHERE collection='tasks' AND id=?").run(JSON.stringify(task),task.id);
   }
   this.db.prepare('UPDATE state_meta SET revision=revision+1 WHERE id=1').run();
   if(this.beforeCommit)this.beforeCommit(this.read());
   const result={id:task.id,enabled:input.enabled,version:task.version,baseRevision,revision:baseRevision+1};
   if(input.operationKey)this.db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(input.operationKey,action,JSON.stringify(result),now());
   this.db.prepare('INSERT INTO audit_log(action,entity_id,code,created_at) VALUES(?,?,?,?)').run(action,input.entityId||null,'OK',now());
   this.db.exec('COMMIT');
   return result;
  }catch(error){
   this.db.exec('ROLLBACK');
   if(error instanceof AppError)throw error;
   throw new AppError('STORAGE','AI 任务开关未保存，请重试。');
  }
 }
 putSections(materialId,version,chapters){const insert=this.db.prepare('INSERT OR REPLACE INTO document_sections VALUES(?,?,?,?,?,?)');for(const chapter of chapters){insert.run(materialId,version,chapter.id,chapter.title,chapter.paragraphs.filter(p=>p.role!=='document-instruction').map(p=>p.text).join('\n'),JSON.stringify(chapter));VisualSearch.indexSection(this.db,materialId,version,chapter);}}
 operation(key,action){if(!key)return null;const row=this.db.prepare('SELECT action,result FROM operations WHERE operation_key=?').get(key);if(!row)return null;if(row.action!==action)fail('OPERATION','此操作键已用于其他命令');return JSON.parse(row.result);}
 assistantThreadLookup(){
  const statement=this.db.prepare('SELECT 1 FROM entities WHERE collection=? AND id=?');
  const checked=new Map();
  return (mode,id)=>{
   const key=mode+':'+id;
   if(!checked.has(key))checked.set(key,!!statement.get(mode==='study'?'conversations':'improvements',id));
   return checked.get(key);
  };
 }
 readAssistantQuoteSources(quoteGroups){
  const query=this.db.prepare('SELECT json FROM entities WHERE collection=? AND id=?');
  const records={conversations:new Map(),improvements:new Map(),jobs:new Map(),materials:new Map()};
  const lookup=(collection,id)=>{
   if(!id)return null;
   const cache=records[collection];
   if(!cache.has(id)){
    const row=query.get(collection,id);
    cache.set(id,row?JSON.parse(row.json):null);
   }
   return cache.get(id);
  };
  for(const {quotes} of quoteGroups)for(const quote of quotes){
   const thread=lookup(quote.mode==='study'?'conversations':'improvements',quote.threadId);
   const message=thread?.messages?.find(message=>message.id===quote.messageId);
   if(quote.role==='assistant')lookup('jobs',message?.jobId);
   const binding=quote.mode==='study'?message?.binding:null;
   if(binding)for(const source of binding.mode==='retrieval'?binding.sources||[]:[binding])lookup('materials',source.materialId);
  }
  return Object.fromEntries(Object.entries(records).map(([collection,items])=>[collection,[...items.values()].filter(Boolean)]));
 }
 saveAssistantDraft(input,prepare){
  const action='assistant.draft';
  this.db.exec('BEGIN IMMEDIATE');
  try{
   require('./closed-round.cjs').enforce(this.readRound(),action,input);
   const replay=this.operation(input.operationKey,action);
   if(replay){this.db.exec('COMMIT');return replay;}
   const baseRevision=this.readRevision();
   if(input.expectedRevision!==undefined&&input.expectedRevision!==baseRevision)fail('CONFLICT','数据已被其他操作修改，请重新载入后再保存。');
   const draft=prepare();
   this.db.prepare("UPDATE state_meta SET revision=revision+1,json=json_set(json,'$.assistantDraft',json(?)) WHERE id=1").run(JSON.stringify(draft));
   if(this.beforeCommit)this.beforeCommit(this.read());
   const result={saved:true,baseRevision,revision:baseRevision+1};
   if(input.operationKey)this.db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(input.operationKey,action,JSON.stringify(result),now());
   this.db.prepare('INSERT INTO audit_log(action,entity_id,code,created_at) VALUES(?,?,?,?)').run(action,input.entityId||null,'OK',now());
   this.db.exec('COMMIT');
   return result;
  }catch(error){
   this.db.exec('ROLLBACK');
   if(error instanceof AppError)throw error;
   throw new AppError('STORAGE','草稿未保存，请重试。');
  }
 }
 runtime(patch){this.db.exec('BEGIN IMMEDIATE');try{const row=this.db.prepare('SELECT json FROM state_meta WHERE id=1').get(),meta=JSON.parse(row.json);Object.assign(meta.system,patch);this.db.prepare('UPDATE state_meta SET json=? WHERE id=1').run(JSON.stringify(meta));this.db.exec('COMMIT');}catch(error){this.db.exec('ROLLBACK');throw error;}}
 getSection(materialId,version,chapterId){const row=this.db.prepare('SELECT json FROM document_sections WHERE material_id=? AND version=? AND id=?').get(materialId,version,chapterId);return row?JSON.parse(row.json):null;}
 getSections(materialId,version){return this.db.prepare('SELECT json FROM document_sections WHERE material_id=? AND version=? ORDER BY rowid').all(materialId,version).map(row=>JSON.parse(row.json));}
 getTermMaterials(){
  return this.db.prepare(`SELECT id,json_extract(json,'$.name') AS name,json_extract(json,'$.topic') AS topic,
   json_extract(json,'$.version') AS version,json_extract(json,'$.hash') AS hash,json_extract(json,'$.type') AS type,
   json_extract(json,'$.status') AS status FROM entities WHERE collection='materials'
   AND json_extract(json,'$.status')='indexed' ORDER BY rowid`).all();
 }
 readTermQuestionLinkInput(){
  const materials=this.db.prepare(`SELECT id,json_extract(json,'$.version') AS version,
   json_extract(json,'$.hash') AS hash,json_extract(json,'$.status') AS status,
   json_extract(json,'$.needsRebind') AS needsRebind,json_extract(json,'$.updatedAt') AS updatedAt,
   json_extract(json,'$.chapters') AS chapters FROM entities WHERE collection='materials'
   AND json_extract(json,'$.status')='indexed'`).all().map(row=>({...row,chapters:JSON.parse(row.chapters||'[]')}));
  const questions=this.db.prepare(`SELECT json FROM entities WHERE collection='questions'
   AND json_extract(json,'$.termStudyOrigin')='term-study'`).all().map(row=>JSON.parse(row.json));
  return {materials,questions};
 }
 readTermStudy(){
  const row=this.db.prepare("SELECT json_extract(json,'$.termStudyProgress') AS progress,json_extract(json,'$.termStudyFingerprint') AS fingerprint FROM state_meta WHERE id=1").get();
  return {progress:JSON.parse(row.progress||'{}'),fingerprint:row.fingerprint};
 }
 saveTermReview(input,update){
  return this.changeTermReview('terms.rate',input,(previous,auditId)=>{
   const progress=update(previous);
   const result=input.withUndo&&input.operationKey
    ? {progress,undoKey:input.operationKey,priorProgress:previous??null,termId:input.termId,auditId}
    : progress;
   return {progress,result};
  });
 }
 undoTermReview(input){
  return this.changeTermReview('terms.undo',input,(current,auditId)=>{
   const receipt=this.operation(input.undoKey,'terms.rate');
   const latest=this.db.prepare("SELECT id FROM audit_log WHERE id<? AND entity_id=? AND action IN ('terms.rate','terms.undo') ORDER BY id DESC LIMIT 1").get(auditId,input.termId);
   if(!receipt?.undoKey||receipt.termId!==input.termId||latest?.id!==receipt.auditId||!equal(current,receipt.progress)){
    fail('CONFLICT','这张词卡的复习进度已变化，无法撤销。');
   }
   return {progress:receipt.priorProgress,result:{progress:receipt.priorProgress}};
  });
 }
 changeTermReview(action,input,change){
  this.db.exec('BEGIN IMMEDIATE');
  try{
   require('./closed-round.cjs').enforce(this.readRound(),action,input);
   const replay=this.operation(input.operationKey,action);
   if(replay){this.db.exec('COMMIT');return replay;}
   const {progress}=this.readTermStudy();
   const audit=this.db.prepare('INSERT INTO audit_log(action,entity_id,code,created_at) VALUES(?,?,?,?)').run(action,input.termId,'OK',now());
   const {progress:updated,result}=change(progress[input.termId],audit.lastInsertRowid);
   if(updated===null)delete progress[input.termId];
   else progress[input.termId]=updated;
   this.db.prepare("UPDATE state_meta SET revision=revision+1,json=json_set(json,'$.termStudyProgress',json(?)) WHERE id=1").run(JSON.stringify(progress));
   if(this.beforeCommit)this.beforeCommit(this.read());
   if(input.operationKey)this.db.prepare('INSERT INTO operations VALUES(?,?,?,?)').run(input.operationKey,action,JSON.stringify(result),now());
   this.db.exec('COMMIT');return result;
  }catch(error){this.db.exec('ROLLBACK');if(error instanceof AppError)throw error;throw new AppError('STORAGE','词卡进度未保存，请重试。');}
 }
 searchSections(term,limit=30,extraTerms=[],preferredSections=[]){
  const query=term.trim();
  if(!query||limit<=0)return [];
  const aliases=[...new Map(extraTerms.filter(value=>typeof value==='string'&&value.trim()&&value.trim().toLowerCase()!==query.toLowerCase())
   .map(value=>[value.trim().toLowerCase(),value.trim()])).values()];
  const sectionKey=(materialId,version,chapterId)=>JSON.stringify([materialId,version,chapterId]);
  const preferred=new Set(preferredSections.map(({materialId,version,chapterId})=>sectionKey(materialId,version,chapterId)));
  const currentSections=`FROM document_sections s JOIN entities m ON m.collection='materials' AND m.id=s.material_id
   AND json_extract(m.json,'$.version')=s.version AND json_extract(m.json,'$.status')='indexed'
   AND NOT coalesce(json_extract(m.json,'$.needsRebind'),0)`;
  if(!aliases.length&&!preferred.size){
   return this.db.prepare(`SELECT s.material_id,s.version,s.id,s.title,
    substr(s.body,MAX(1,INSTR(lower(s.body),lower(?))-65),200) AS excerpt
    ${currentSections}
    WHERE INSTR(lower(s.title),lower(?))>0 OR INSTR(lower(s.body),lower(?))>0
    ORDER BY INSTR(lower(s.title),lower(?))>0 DESC,s.rowid LIMIT ?`).all(query,query,query,query,limit);
  }
  const terms=[query,...aliases];
  // SQL finds literal candidates. Check token boundaries before ranking or
  // limiting, since a short abbreviation may be embedded in a longer word.
  const [directPattern,...aliasPatterns]=terms.map(value=>{
   const literal=value.replace(/[\\^$*+?.()|[\]{}]/g,'\\$&');
   const start=aliases.length&&/^[a-z0-9]/i.test(value.normalize('NFKC'))?'(?<![a-z0-9])':'';
   const end=aliases.length&&/[a-z0-9]$/i.test(value.normalize('NFKC'))?'(?![a-z0-9])':'';
   return new RegExp(start+literal+end,'iu');
  });
  const match=text=>{
   const direct=directPattern.exec(text);
   if(direct)return {rank:0,index:direct.index};
   let first=Infinity;
   for(const pattern of aliasPatterns){
    const found=pattern.exec(text);
    if(found&&found.index<first)first=found.index;
   }
   return Number.isFinite(first)?{rank:1,index:first}:null;
  };
  const ranked=[[],[],[],[],[]];
  const candidates=this.db.prepare(`SELECT s.material_id,s.version,s.id,s.title,s.body
   ${currentSections}
   WHERE EXISTS(SELECT 1 FROM json_each(?) q
    WHERE INSTR(lower(s.title),lower(q.value))>0 OR INSTR(lower(s.body),lower(q.value))>0)
   ORDER BY s.rowid`).iterate(JSON.stringify(terms));
  for(const {body,...row} of candidates){
   const title=match(row.title), evidence=match(body);
   if(!title&&!evidence)continue;
   const backedByFigure=preferred.has(sectionKey(row.material_id,row.version,row.id));
   const rank=title?.rank===0?0:backedByFigure?1:title?2:evidence.rank===0?3:4;
   if(ranked[rank].length>=limit)continue;
   const start=Math.max(0,(evidence?.index??0)-65);
   ranked[rank].push({...row,excerpt:body.slice(start,start+200)});
  }
  return ranked.flat().slice(0,limit);
 }
 close(){this.db.close();}
}
module.exports={Store,COLLECTIONS,JOB_INTERNAL_FIELDS};
