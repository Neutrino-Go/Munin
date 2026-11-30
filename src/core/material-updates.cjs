'use strict';
// A scan is a disposable review plan. Confirmed indexes and analysis intents stay durable.
const fs=require('node:fs/promises'),path=require('node:path');
const D=require('./domain.cjs'),Closed=require('./closed-round.cjs'),Diff=require('./material-update-diff.cjs');
const {extractDocument}=require('../adapters/document-service.cjs'),{EXT_TYPES}=require('../adapters/documents.cjs'),{atomicWrite}=require('../adapters/backup.cjs');
const {id,now,clone,hash,fail}=D;
const Previews=require('./material-previews.cjs');
const TaskSwitches=require('./task-switches.cjs');
const Managed=require('./knowledge-managed-documents.cjs');
const norm=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const inside=(base,target)=>norm(target)===norm(base)||norm(target).startsWith(norm(base)+path.sep);
const chaptersMeta=cs=>cs.map(c=>({id:c.id,title:c.title,paragraphCount:c.paragraphs.length,...(c.headingLevel?{headingLevel:c.headingLevel}:{}),...(c.outlinePath?{outlinePath:c.outlinePath}:{}),hierarchyKnown:c.hierarchyKnown===true}));
function stageDir(service,batchId){if(!/^batch-[a-f0-9-]+$/.test(batchId))fail('PATH','更新批次标识无效');return path.join(service.directory,'staging',batchId);}
function getBatch(service,state,batchId){const b=service.find(state,'batches',batchId,'更新检查');if(b.kind!=='materialUpdate')fail('STATUS','这不是资料更新检查');return b;}
function getItem(service,batch,itemId){return service.find(batch,'items',itemId,'检查项目');}
function assertPreview(b){if(b.status!=='preview')fail('STATUS','检查尚未完成或已经取消，请重新检查目录');}
function sections(service,m){return (m.chapters||[]).map(c=>service.store.getSection(m.id,m.version,c.id)).filter(Boolean);}
function scope(state,rootId,directory){const root=state.roots.find(r=>r.id===rootId),locations=[directory,...(Array.isArray(root?.previousPaths)?root.previousPaths:[])].filter(p=>typeof p==='string'&&p.length<=1000&&!/[\u0000-\u001f\u007f]/.test(p)&&path.isAbsolute(p));return state.materials.filter(m=>m.rootId===rootId||!m.rootId&&m.filePath&&locations.some(p=>inside(p,m.filePath)));}
function busy(state,materialId){return state.jobs.some(j=>j.materialId===materialId&&['queued','running','paused'].includes(j.status));}
function expected(item,m){if(!m||m.version!==item.baseVersion||m.hash!==item.baseHash||m.topic!==item.baseTopic||norm(m.filePath||'.')!==item.basePath)fail('CONFLICT',item.name+'的索引、路径或归属已经变化，请重新检查');}
async function validPath(directory,file){const realRoot=await fs.realpath(directory),real=await fs.realpath(file);if(!inside(realRoot,real))fail('PATH','资料路径已移到根目录之外，请重新检查目录');const stat=await fs.stat(real);if(!stat.isFile()||stat.size>40*1024*1024)fail('DOCUMENT','文件不可读取或超过40MB限制');return real;}
async function loadStage(service,b,item){if(!/^item-[a-f0-9-]+$/.test(item.id))fail('PATH','暂存项目标识无效');const file=path.join(stageDir(service,b.id),item.id+'.json'),raw=await fs.readFile(file,'utf8').catch(()=>fail('STAGING_MISSING','检查缓存缺失，请重新检查目录'));if(hash(raw)!==item.stageDigest)fail('INTEGRITY','检查缓存已变化，请重新检查目录');const doc=D.safeJSON(raw);if(doc.hash!==item.hash)fail('INTEGRITY','检查缓存校验失败');return doc;}
function matchBaseline(item,m){item.existingId=m.id;item.materialId=m.id;item.baseVersion=m.version;item.baseHash=m.hash;item.baseTopic=m.topic;item.basePath=norm(m.filePath||'.');item.topic=m.topic;}
function managedScope(state,rootId,directory){
 const roots=new Map(state.roots.map(root=>[root.id,root]));
 return state.materials.flatMap(material=>{
  if(!material.managedDocument)return [];
  const root=roots.get(material.rootId),relative=material.managedDocument.sourceRelative;
  const sourcePath=root?.path&&relative?path.resolve(root.path,relative):null;
  return material.rootId===rootId||sourcePath&&inside(directory,sourcePath)?[{material,root}]:[];
 });
}
function managedUpdate(service,state,input){
 const batch=getBatch(service,state,input.batchId),item=getItem(service,batch,input.itemId);
 assertPreview(batch);
 if(!item.managed||item.change!=='modified'||item.status!=='ready')fail('REVIEW','请先检查并选择待更新的托管文档。');
 const root=service.find(state,'roots',batch.rootId,'根目录');
 if(!root.path||norm(root.path)!==norm(batch.rootPath))fail('CONFLICT','根目录已变化，请重新检查。');
 return {batch,item};
}
function operationShape(input){return hash({batchId:input.batchId,selectedIds:[...(input.selectedIds||[])].sort(),topics:input.topics||{},newTopics:input.newTopics||{},expectedRows:input.expectedRows||{},analyze:input.analyze===true,...(input.analyze===true&&input.requestOptions!==undefined&&{requestOptions:input.requestOptions})});}
function publicResult(b,ids){return {batchId:b.id,count:ids.length,items:ids.map(value=>{const i=b.items.find(x=>x.id===value);return {id:i.id,materialId:i.materialId,analysis:clone(i.analysis)};})};}
function reportSummary(items){return Object.fromEntries(['new','modified','moved','unchanged','candidate','duplicate','replacement','missing','error'].map(kind=>[kind,items.filter(i=>i.change===kind).length]));}
function compare(m,oldChapters,doc){const diff=Diff.compareDocuments(oldChapters,doc.chapters);if(m&&m.hash===doc.hash){diff.kind='unchanged';diff.changes=[];diff.summary={added:0,removed:0,modified:0,moved:0,structureChanged:false,assetsChanged:false};diff.similarity=1;diff.notes=['整文件哈希一致，未检测到原文件变化。新旧解析器补充的目录元数据不作为正文变化。'];}return diff;}
function ready(item){return item.status==='ready'&&!['missing','error'].includes(item.change);}
function finishIfReviewed(batch){
 if(batch.items.every(i=>['applied','deferred','superseded'].includes(i.status)||i.change==='unchanged'))batch.status='completed';
 batch.updatedAt=now();
}
const methods={
 async scanMaterialUpdates(input={}){
  const state=this.read();let root=input.rootId?this.find(state,'roots',input.rootId,'资料根目录'):state.roots.find(r=>r.path&&!r.needsRebind),directory=root?.path;
  if(input.directoryPath!==undefined){if(typeof input.directoryPath!=='string'||!input.directoryPath.trim()||input.directoryPath.length>1000||/[\u0000-\u001f]/.test(input.directoryPath)||!path.isAbsolute(input.directoryPath.trim()))fail('PATH','请填写有效的绝对目录路径');directory=input.directoryPath.trim();}
  else if(input.chooseRoot===true||!directory){if(!this.io.pickDirectory)fail('DESKTOP_ONLY','请在桌面应用中选择资料根目录');directory=await this.io.pickDirectory();if(!directory)return {cancelled:true};}
  directory=path.resolve(directory);const rootStat=await fs.stat(directory).catch(()=>fail('FILE_MISSING','根目录不存在，请重新选择'));if(!rootStat.isDirectory())fail('PATH','请选择资料文件夹');
  const current=this.read();if(!root)root=current.roots.find(r=>r.path&&norm(r.path)===norm(directory));const rootId=root?.id||id('root'),batchId=id('batch'),jobId=id('job'),controller=new AbortController();
  const realDirectory=await fs.realpath(directory);
  const retired=await Managed.withDocumentLocationLock(this,()=>this.tx('material.update.scan',s=>{Closed.enforce(s,'material.update.scan',input);Managed.assertRootOutsideManaged(s,realDirectory);const retired=Previews.retire(this,s,{rootId,rootPath:directory});let r=s.roots.find(r=>r.id===rootId);if(!r){r={id:rootId,createdAt:now()};s.roots.push(r);}Object.assign(r,{path:directory,name:path.basename(directory),needsRebind:false});s.batches.push({id:batchId,kind:'materialUpdate',status:'reading',jobId,rootId,rootPath:directory,createdAt:now(),items:[],summary:{}});s.jobs.push({id:jobId,kind:'scan',updateScan:true,taskId:'local-index',status:'running',rootId,directory,createdAt:now(),processed:0,total:null,message:'正在检查根目录',result:{batchId}});return retired;}));Previews.effects(this,retired);
  this.controllers.set(jobId,controller);
  const task=this._scanMaterialUpdates({batchId,jobId,rootId,directory,includeOtherFormats:input.includeOtherFormats===true,signal:controller.signal}).finally(()=>this.controllers.delete(jobId));this.materialUpdateTasks=this.materialUpdateTasks||new Map();this.materialUpdateTasks.set(batchId,task);task.finally(()=>this.materialUpdateTasks.delete(batchId)).catch(()=>{});
  return {batchId,jobId};
 },
 async _scanMaterialUpdates({batchId,jobId,rootId,directory,includeOtherFormats=false,signal}){
  try{
   const knownPaths=new Set(scope(this.read(),rootId,directory).filter(m=>m.filePath).map(m=>norm(m.filePath))),files=[];const walk=async(dir,depth=0)=>{if(depth>40)fail('LIMIT','目录层级超过40层，请缩小根目录');for(const entry of await fs.readdir(dir,{withFileTypes:true})){if(signal.aborted||this.closed)fail('CANCELLED','已取消检查');if(entry.isSymbolicLink()||entry.name.startsWith('.')||entry.name.startsWith('~$'))continue;const full=path.join(dir,entry.name);if(entry.isDirectory()){if(!['node_modules','$RECYCLE.BIN','System Volume Information'].includes(entry.name))await walk(full,depth+1);}else if(entry.isFile()&&EXT_TYPES[path.extname(entry.name).slice(1).toLowerCase()]&&(includeOtherFormats||/\.docx?$/i.test(entry.name)||knownPaths.has(norm(full)))){files.push(full);if(files.length>1000)fail('LIMIT','一次最多检查1000份资料，请缩小根目录');}}};await walk(directory);files.sort((a,b)=>a.localeCompare(b,'zh-CN'));
   const baseline=this.read(),old=scope(baseline,rootId,directory).filter(m=>!m.managedDocument).map(m=>({...m,chapters:sections(this,m)})),entries=[],items=[],errors=[];
   const managed=managedScope(baseline,rootId,directory);
   const formalPaths=new Set(baseline.materials.filter(m=>m.managedDocument&&m.filePath).map(m=>norm(m.filePath)));
   const regularFiles=files.filter(file=>!formalPaths.has(norm(file))&&!Managed.findLinkedSource(baseline,file));
   const total=regularFiles.length+managed.length;
   if(total>1000)fail('LIMIT','一次最多检查1000份资料，请缩小根目录');
   let textBytes=0,lastProgress=0,processed=0;
   const checkCancelled=()=>{if(signal.aborted||this.closed)fail('CANCELLED','已取消检查');};
   const progress=name=>{
    processed++;
    if(processed===total||Date.now()-lastProgress<=1000)return;
    checkCancelled();
    this.tx('material.update.progress',s=>{const b=getBatch(this,s,batchId);if(b.status!=='reading')fail('CANCELLED','已取消检查');const j=this.find(s,'jobs',jobId,'检查任务');j.processed=processed;j.total=total;j.message=name;});
    lastProgress=Date.now();
   };
   for(const filePath of regularFiles){
    checkCancelled();
    const itemId=id('item');
    try{await validPath(directory,filePath);const document=await extractDocument(filePath,{signal});textBytes+=Buffer.byteLength(document.text||'');if(textBytes>80*1024*1024)fail('LIMIT','本批正文超过80MB，请缩小根目录');delete document.text;const raw=JSON.stringify(document);await atomicWrite(path.join(stageDir(this,batchId),itemId+'.json'),raw);entries.push({filePath,document,itemId,stageDigest:hash(raw)});}
    catch(error){if(['CANCELLED','LIMIT'].includes(error.code))throw error;errors.push({id:itemId,name:path.basename(filePath),filePath,change:'error',status:'pending',error:error.message,analysis:{status:'notRequested',jobIds:[]}});}
    progress(path.basename(filePath));
   }
   for(const {material,root} of managed){
    checkCancelled();
    const item={id:id('item'),name:material.name,managed:true,type:material.type,analysis:{status:'notRequested',jobIds:[]}};
    matchBaseline(item,material);
    try {
     item.change=await Managed.scanManagedStatus(this,baseline,material,root);
    } catch(error) {
     item.change='error';
     item.error=error.message;
    }
    item.status=['missing','error'].includes(item.change)?'pending':'ready';
    items.push(item);
    progress(material.name);
   }
   const matched=Diff.matchInventory(old,[...entries,...errors.map(e=>({filePath:e.filePath,document:{name:e.name,chapters:[]}}))]),claimed=new Set();
   for(const match of matched.entries){const entry=entries.find(e=>norm(e.filePath)===norm(match.filePath));if(!entry)continue;const doc=entry.document,m=old.find(m=>m.id===match.existingId);const change=match.match==='path'?(m.hash===doc.hash?'unchanged':'modified'):match.match==='hash'?'moved':match.match;
    const item={id:entry.itemId,name:doc.name,filePath:entry.filePath,stageDigest:entry.stageDigest,materialId:m?.id||id('material'),existingId:null,baseVersion:0,hash:doc.hash,size:doc.size,type:doc.type,supported:doc.supported,change,match:match.match,evidence:match.evidence||[],candidates:match.candidates||[],status:['candidate','duplicate','replacement'].includes(change)?'pending':'ready',topic:m?.topic||'',suggestedTopic:path.basename(doc.name,path.extname(doc.name)),analysis:{status:'notRequested',jobIds:[]}};
    if(m){matchBaseline(item,m);claimed.add(m.id);const diff=compare(m,m.chapters,doc);item.summary=diff.summary;item.diffKind=diff.kind;item.resolution={decision:'match',existingId:m.id,automatic:true};}else if(change==='new')item.resolution={decision:'new',automatic:true};items.push(item);
   }
   // An unreadable file still occupies its original path. Never describe it as a deletion.
   for(const e of errors){const m=old.find(m=>m.filePath&&norm(m.filePath)===norm(e.filePath));if(m){matchBaseline(e,m);claimed.add(m.id);}items.push(e);}
   for(const m of old.filter(m=>!claimed.has(m.id)))items.push({id:id('item'),name:m.name,materialId:m.id,existingId:m.id,baseVersion:m.version,baseHash:m.hash,baseTopic:m.topic,basePath:norm(m.filePath||'.'),topic:m.topic,change:'missing',status:'pending',analysis:{status:'notRequested',jobIds:[]}});
   checkCancelled();this.tx('material.update.ready',s=>{const b=getBatch(this,s,batchId);if(b.status!=='reading')fail('CANCELLED','已取消检查');const r=this.find(s,'roots',rootId,'根目录');if(norm(r.path)!==norm(directory))fail('CONFLICT','根目录已变化，请重新检查');Object.assign(b,{status:'preview',items,summary:reportSummary(items),scannedAt:now()});const j=this.find(s,'jobs',jobId,'检查任务');Object.assign(j,{status:'succeeded',processed:total,total,updatedAt:now(),result:{batchId},message:'检查完成，尚未更新资料'});});
  }catch(error){if(!this.closed)this.tx('material.update.failed',s=>{const b=getBatch(this,s,batchId);if(b.previewAbandoned)return;if(b.status!=='cancelled'){b.status=error.code==='CANCELLED'?'cancelled':'failed';b.error=error.message;}const j=this.find(s,'jobs',jobId,'检查任务');Object.assign(j,{status:b.status,error:{code:error.code||'SCAN',message:error.message},updatedAt:now()});});}
 },
 async materialUpdateDetail(input){const s=this.read(),b=getBatch(this,s,input.batchId),item=getItem(this,b,input.itemId),oldId=item.existingId||item.candidates?.[0]?.id,m=s.materials.find(m=>m.id===oldId);let diff=null,managedReview=null;
  if(!b.previewAbandoned){
   if(item.managed){
    if(b.status==='preview'&&item.change==='modified'&&item.status==='ready'){
     expected(item,m);
     managedReview=await this.commands['knowledge.workflow.document.scan']({materialId:m.id});
    }
   }else if(!['missing','error'].includes(item.change)){
    const document=await loadStage(this,b,item);diff=compare(m,m?sections(this,m):[],document);
   }
  }
  const safe={...item};delete safe.filePath;delete safe.stageDigest;delete safe.basePath;return {batchId:b.id,item:safe,oldName:m?.name||'',newName:item.name,diff,...(item.managed&&{managedReview}),candidates:clone(item.candidates||[]),impact:{knowledge:m?.knowledge?.cards?.length||0,questions:s.questions.filter(q=>q.sourceId===oldId&&q.status!=='archived').length,attempts:s.attempts.filter(a=>s.questions.some(q=>q.id===a.questionId&&q.sourceId===oldId)||s.sessions.some(round=>round.questions.some(q=>q.id===a.questionId&&q.sourceId===oldId))).length},topicOptions:Object.entries(D.topicCatalog(s)).map(([id,name])=>({id,name}))};
 },
 resolveMaterialUpdate(input){return this.tx('material.update.resolve',s=>{Closed.enforce(s,'material.update.resolve',input);const b=getBatch(this,s,input.batchId),i=getItem(this,b,input.itemId);if(b.status==='completed'&&i.status==='deferred')b.status='preview';assertPreview(b);if(['applied','superseded'].includes(i.status))fail('READ_ONLY','此项已经处理');if(input.expectedRowRevision!==undefined&&input.expectedRowRevision!==(i.rowRevision||0))fail('CONFLICT','此项确认选项已变化，请重新读取对照');i.rowRevision=(i.rowRevision||0)+1;
   if(i.managed){
    if(input.decision==='defer'&&i.change!=='unchanged')i.status='deferred';
    else if(input.decision==='resume'&&i.status==='deferred'&&i.change==='modified')i.status='ready';
    else fail('VALIDATION','请审核托管文档的差异。');
    finishIfReviewed(b);
    return {id:i.id,status:i.status};
   }
   if(!['match','new','defer'].includes(input.decision))fail('VALIDATION','请选择同一资料、新资料或暂不处理');
   for(const prior of b.items.filter(x=>x.change==='missing'&&x.matchedBy===i.id)){prior.status='pending';delete prior.matchedBy;}
   if(input.decision==='defer'){i.status='deferred';i.resolution={decision:'defer'};return {id:i.id};}if(['missing','error'].includes(i.change))fail('VALIDATION','文件未找到或读取失败，请修复原文件后重新检查');
   if(input.decision==='match'){const targetId=input.existingId||i.existingId;if(!targetId||targetId!==i.existingId&&!(i.candidates||[]).some(c=>c.id===targetId))fail('MATCH','只能选择本次检查提供的候选资料');const m=this.find(s,'materials',targetId,'原资料');if(b.items.some(x=>x.id!==i.id&&x.change!=='missing'&&x.existingId===m.id&&!['deferred','superseded'].includes(x.status)))fail('MATCH','另一份文件已关联此资料，不能重复绑定');const missing=b.items.find(x=>x.change==='missing'&&x.existingId===m.id);if(i.existingId===m.id)expected(i,m);else if(!missing)fail('MATCH','原资料仍占用有效路径，不能把副本替换成原资料');if(missing){expected(missing,m);missing.status='superseded';missing.matchedBy=i.id;}matchBaseline(i,m);delete i.replacesId;i.change=m.hash===i.hash?'moved':'modified';i.resolution={decision:'match',existingId:m.id,automatic:false};}
   else {if(i.existingId&&i.resolution?.automatic)fail('MATCH','已确定原路径的资料不能重复创建，请先重新检查');const previous=i.existingId;if(previous){const missing=b.items.find(x=>x.change==='missing'&&x.existingId===previous&&x.matchedBy===i.id);if(missing){missing.status='pending';delete missing.matchedBy;}}const occupants=s.materials.filter(m=>m.filePath&&norm(m.filePath)===norm(i.filePath));if(occupants.length>1)fail('MATCH','原路径对应多个旧资料，请先核对绑定');const replaced=occupants[0];if(replaced){if(!(i.candidates||[]).some(c=>c.id===replaced.id)&&previous!==replaced.id)fail('MATCH','这不是已核对的原路径资料');matchBaseline(i,replaced);i.replacesId=replaced.id;}else {delete i.replacesId;i.baseVersion=0;delete i.baseHash;delete i.baseTopic;delete i.basePath;}i.existingId=null;i.materialId=id('material');i.topic='';i.change='new';i.resolution={decision:'new',automatic:false};}i.status='ready';return {id:i.id,status:i.status};},input);},
 async applyMaterialUpdates(input){this.beginMaterialConfirmation(input.batchId);try{return await this._applyMaterialUpdates(input);}finally{await this.finishMaterialConfirmation(input.batchId);}},
 async applyManagedMaterialUpdate(input){
  this.beginMaterialConfirmation(input.batchId);
  try {
   const state=this.read(),{item}=managedUpdate(this,state,input);
   const material=this.find(state,'materials',item.materialId,'资料'),rowHash=hash(item);
   expected(item,material);
   if(!material.managedDocument)fail('CONFLICT','资料托管方式已变化，请重新检查。');
   return await Managed.resolve(this,{materialId:material.id,token:input.token,decision:input.decision,text:input.text},(live,updated)=>{
    const {batch,item:row}=managedUpdate(this,live,input);
    if(hash(row)!==rowHash)fail('CONFLICT','此项的确认选项已变化，请重新检查。');
    Object.assign(row,{status:'applied',appliedAt:now(),appliedVersion:updated.version,managedDecision:input.decision});
    finishIfReviewed(batch);
    return publicResult(batch,[row.id]);
   });
  } finally {
   await this.finishMaterialConfirmation(input.batchId);
  }
 },
 async _applyMaterialUpdates(input){
  const shape=operationShape(input),replay=this.store.operation(input.operationKey,'material.update.apply');if(replay){if(replay.shape!==shape)fail('OPERATION','此操作键对应另一组资料，请重新提交');for(const itemId of replay.ids){const row=getItem(this,getBatch(this,this.read(),input.batchId),itemId);if(['requested','starting'].includes(row.analysis?.status))await this.enqueueMaterialUpdateAnalysis({batchId:input.batchId,itemId});}return publicResult(getBatch(this,this.read(),input.batchId),replay.ids);}
  if(!Array.isArray(input.selectedIds)||!input.selectedIds.length||new Set(input.selectedIds).size!==input.selectedIds.length)fail('VALIDATION','请选择尚未处理的资料');const state=this.read(),b=getBatch(this,state,input.batchId);assertPreview(b);const selected=input.selectedIds.map(value=>getItem(this,b,value)),docs=new Map(),fingerprints=new Map();
  const analyze=input.analyze===true&&TaskSwitches.enabled(state,'summary');
  const selectedModel=analyze?require('./text-request-options.cjs').resolve(state,input.requestOptions):null;
  const requestOptions=selectedModel?.requestOptions;
  for(const i of selected){if(i.managed)fail('MANAGED','请先阅读并确认托管文档的差异。');if(input.expectedRows?.[i.id]!==undefined&&input.expectedRows[i.id]!==(i.rowRevision||0))fail('CONFLICT','此项确认选项已变化，请重新读取对照');if(!ready(i))fail('REVIEW',i.name+'尚未确认身份，或已经处理');if(i.existingId||i.replacesId){const priorId=i.existingId||i.replacesId;expected(i,state.materials.find(m=>m.id===priorId));if(busy(state,priorId))fail('BUSY',i.name+'仍有分析任务，请完成或停止后再更新');}await validPath(b.rootPath,i.filePath);if(hash(await fs.readFile(i.filePath))!==i.hash)fail('FILE_CHANGED',i.name+'在检查后又有变化，请重新检查');docs.set(i.id,await loadStage(this,b,i));fingerprints.set(i.id,hash(i));}
  const beforeRoot=this.find(state,'roots',b.rootId,'根目录'),copies=new Map();
  const confirm=async()=>{
   try {
    if(beforeRoot.documentMode==='managed')for(const item of selected){
     if(docs.get(item.id).extension!=='docx')continue;
     if(Managed.findLinkedSource(this.read(),item.filePath))fail('MANAGED','已托管的资料请在知识整理中审核差异。');
     copies.set(item.id,await Managed.importManaged(this,beforeRoot,item.filePath,item.hash));
    }
    return this.tx('material.update.apply',s=>{Closed.enforce(s,'material.update.apply',input);const live=getBatch(this,s,b.id);assertPreview(live);const root=this.find(s,'roots',live.rootId,'根目录');if(norm(root.path)!==norm(b.rootPath)||root.documentMode!==beforeRoot.documentMode||root.managedDirectory!==beforeRoot.managedDirectory)fail('CONFLICT','根目录或资料管理方式已更换，请重新检查');const topicCache=new Map();
   const analyzeChanges=analyze&&TaskSwitches.enabled(s,'summary');
   for(const old of selected){const i=getItem(this,live,old.id);if(!ready(i)||hash(i)!==fingerprints.get(i.id))fail('CONFLICT','处理选项已经变化，请重新核对');let m=i.existingId?s.materials.find(m=>m.id===i.existingId):null;if(m){expected(i,m);if(busy(s,m.id))fail('BUSY',i.name+'仍有分析任务');}
    const copy=copies.get(i.id);
    if(m?.managedDocument||Managed.findLinkedSource(s,i.filePath)||s.materials.some(material=>material.managedDocument&&material.filePath&&norm(material.filePath)===norm(i.filePath)))fail('MANAGED','已托管的资料请在知识整理中审核差异。');
    const occupants=s.materials.filter(x=>x.filePath&&norm(x.filePath)===norm(i.filePath)&&x.id!==m?.id);if(occupants.length){if(occupants.length!==1||occupants[0].id!==i.replacesId)fail('CONFLICT','该路径已由其他操作导入，请重新检查');const displaced=occupants[0];expected(i,displaced);if(busy(s,displaced.id))fail('BUSY','原资料仍有分析任务');displaced.filePath=null;displaced.needsRebind=true;displaced.status='missing';displaced.updatedAt=now();for(const q of s.questions)if(q.sourceId===displaced.id&&q.status==='approved'){q.status='needsVerification';q.reviewReason='原路径已被确认为另一份新资料，请重新绑定并核对';}const missing=live.items.find(x=>x.change==='missing'&&x.existingId===displaced.id);if(missing){missing.status='superseded';missing.matchedBy=i.id;}}
    let topic=m?.topic||input.topics?.[i.id]||i.topic;if(m&&input.topics?.[i.id]&&input.topics[i.id]!==m.topic)fail('CONFLICT','资料归属请在管理主题中修改');
    if(!m&&input.newTopics?.[i.id]){const value=String(input.newTopics[i.id]).normalize('NFKC').trim().replace(/\s+/gu,' '),key=D.topicNameKey(value);topic=topicCache.get(key);if(!topic){const found=Object.entries(s.knowledge).find(([,name])=>D.topicNameKey(name)===key);if(found){topic=found[0];}else {const name=require('./topics.cjs').nameFor(s,value);topic=id('topic');s.knowledge[topic]=name;}topicCache.set(key,topic);}}
    if(!D.hasTopic(s.knowledge,topic))fail('TOPIC_REQUIRED','请为'+i.name+'选择现有主题或填写新主题');s.system.mapTopicIds=[...new Set([...(s.system.mapTopicIds||[]),topic])];
    const doc=docs.get(i.id),changed=!m||m.hash!==doc.hash,version=m?(changed?m.version+1:m.version):1;
    const next={id:m?.id||i.materialId,name:doc.name,type:doc.type,extension:doc.extension,topic,rootId:live.rootId,filePath:copy?.filePath||i.filePath,...(copy&&{managedDocument:copy.managedDocument}),hash:doc.hash,size:doc.size,modifiedAt:doc.modifiedAt,version,chapters:!changed&&m?clone(m.chapters):chaptersMeta(doc.chapters),supported:doc.supported,status:'indexed',needsRebind:false,updatedAt:now()};
    if(changed)this.store.putSections(next.id,version,doc.chapters);if(m)Object.assign(m,next);else {m=next;s.materials.push(m);}if(changed)for(const q of s.questions)if(q.sourceId===m.id&&q.status==='approved'){q.status='needsVerification';q.reviewReason='原资料已更新，请核对新版来源、答案及题前材料';}
    Object.assign(i,{status:'applied',materialId:m.id,topic,appliedAt:now(),appliedVersion:version});i.analysis=analyzeChanges&&changed&&doc.supported&&doc.chapters.length?{status:'requested',jobIds:[],key:'material-update-analysis:'+live.id+':'+i.id+':'+version,...(requestOptions&&{requestOptions})}:{status:'notRequested',jobIds:[]};
   }
   finishIfReviewed(live);return {batchId:live.id,ids:selected.map(i=>i.id),shape};},input);
   } catch(error){await Managed.cleanCopies(copies.values());throw error;}
  };
  const receipt=await Managed.withDocumentLock(this,b.rootId,confirm);
  // The persisted intent and child operation key close the commit/enqueue crash gap.
  // A replay returns the original jobs; it cannot resend a failed/uncertain paid request.
  for(const itemId of receipt.ids)await this.enqueueMaterialUpdateAnalysis({batchId:b.id,itemId});const result=publicResult(getBatch(this,this.read(),b.id),receipt.ids);if(result.items.some(i=>i.analysis.status==='failed'))result.warning='索引已保存；部分分析未能发起，可在知识地图查看并重试。';return result;
 },
 async enqueueMaterialUpdateAnalysis(input){
  const s=this.read(),b=getBatch(this,s,input.batchId),i=getItem(this,b,input.itemId);if(i.status!=='applied'||!['requested','starting','failed'].includes(i.analysis?.status))return {id:i.id,analysis:i.analysis};const m=this.find(s,'materials',i.materialId,'资料');if(m.version!==i.appliedVersion||m.hash!==i.hash)fail('FILE_CHANGED','索引已再次变化，请在知识地图分析最新版');
  this.materialAnalysisLocks=this.materialAnalysisLocks||new Map();if(this.materialAnalysisLocks.has(i.id))return this.materialAnalysisLocks.get(i.id);
  const run=(async()=>{this.tx('material.update.analysis.start',state=>{Closed.enforce(state,'material.update.analysis',input);const row=getItem(this,getBatch(this,state,b.id),i.id);row.analysis.status='starting';delete row.analysis.error;});try{const cached=this.store.operation(i.analysis.key,'knowledge.analyze'),result=cached||await this.commands['galaxy.analyze']({materialId:m.id,questions:true,operationKey:i.analysis.key,requestOptions:i.analysis.requestOptions});this.tx('material.update.analysis.ready',state=>{const row=getItem(this,getBatch(this,state,b.id),i.id);row.analysis={...row.analysis,status:'queued',jobIds:result.jobIds||[]};});return {id:i.id,analysis:getItem(this,getBatch(this,this.read(),b.id),i.id).analysis};}catch(error){if(!this.closed)this.tx('material.update.analysis.failed',state=>{getItem(this,getBatch(this,state,b.id),i.id).analysis={...i.analysis,status:'failed',error:error.message};});return {id:i.id,error:error.message};}})();this.materialAnalysisLocks.set(i.id,run);try{return await run;}finally{this.materialAnalysisLocks.delete(i.id);}
 },
 cancelMaterialUpdate(input){getBatch(this,this.read(),input.batchId);return this.abandonMaterialPreview(input);}
};
function commands(){return {'material.preview.abandon':input=>this.abandonMaterialPreview(input),'material.update.scan':input=>this.scanMaterialUpdates(input),'material.update.detail':input=>this.materialUpdateDetail(input),'material.update.resolve':input=>this.resolveMaterialUpdate(input),'material.update.apply':input=>this.applyMaterialUpdates(input),'material.update.managed.apply':input=>this.applyManagedMaterialUpdate(input),'material.update.analysis':input=>this.enqueueMaterialUpdateAnalysis(input),'material.update.cancel':input=>this.cancelMaterialUpdate(input)};}
module.exports={commands,methods,reportSummary};
