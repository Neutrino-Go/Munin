'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {extractDocument}=require('../adapters/document-service.cjs');const {EXT_TYPES,appendDocx}=require('../adapters/documents.cjs');const {atomicWrite}=require('../adapters/backup.cjs');
const {id,now,hash,clone,fail,hasTopic}=require('./domain.cjs');
const Previews=require('./material-previews.cjs'),Closed=require('./closed-round.cjs');
const TaskSwitches=require('./task-switches.cjs');
const Managed=require('./knowledge-managed-documents.cjs');
const normalize=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
function analysisBlocks(chapters){let blocks=0,count=0,length=0;for(const p of chapters.flatMap(c=>c.paragraphs))if(p.text.trim())for(let start=0;start<p.text.length;start+=9000){const n=p.text.slice(start,start+9000).length;if(count&&(length+n>12000||count>=60)){blocks++;count=0;length=0;}count++;length+=n;}return blocks+(count?1:0);}
function chapterMeta(chapters){
 return chapters.map(c=>({id:c.id,title:c.title,paragraphCount:c.paragraphs.length,
  ...(c.headingLevel?{headingLevel:c.headingLevel}:{}),...(c.outlinePath?{outlinePath:c.outlinePath}:{}),hierarchyKnown:c.hierarchyKnown===true}));
}
async function hashFile(file){const stat=await fs.stat(file);if(stat.size>40*1024*1024)fail('DOCUMENT','资料超过40MB限制');return hash(await fs.readFile(file));}
function ownedStage(service,batchId){if(!/^batch-[a-f0-9-]+$/.test(batchId))fail('PATH','暂存引用无效');const base=path.resolve(service.directory,'staging'),target=path.resolve(base,batchId);if(!target.startsWith(base+path.sep))fail('PATH','暂存路径无效');return target;}
const commitShape=input=>hash({batchId:input.batchId,selectedIds:input.selectedIds?[...input.selectedIds].sort():null,topics:input.topics||{},analyze:input.analyze===true,galaxy:input.galaxy===true,...(input.analyze===true&&input.requestOptions!==undefined&&{requestOptions:input.requestOptions})});
module.exports={
 async stageFiles(paths,topic,{existingId,rootId,rootPath,signal,jobId}={}){
  if(signal?.aborted||this.closed)fail('CANCELLED','已取消读取');if(!hasTopic(this.read().knowledge,topic)||!Array.isArray(paths)||paths.length>1000)fail('VALIDATION','知识归属或文件数量无效');const state=this.read(),batch={id:id('batch'),kind:'materials',status:'reading',createdAt:now(),topic,rootId:rootId||null,rootPath:rootPath||null,previewScope:existingId?'material:'+existingId:'pick:'+topic,items:[]};
  const controller=new AbortController();signal=signal?AbortSignal.any([signal,controller.signal]):controller.signal;let finishScan;const done=new Promise(resolve=>{finishScan=resolve;});this.previewScans=this.previewScans||new Map();this.previewScans.set(batch.id,{controller,done});
  try{const retired=this.tx('materials.stage',s=>{Closed.enforce(s,'material.pick',{});if(jobId&&s.jobs.find(j=>j.id===jobId)?.status!=='running')fail('CANCELLED','扫描已取消');const retired=Previews.retire(this,s,batch,{excludeJobId:jobId});s.batches.push(clone(batch));return retired;});Previews.effects(this,retired);}catch(error){this.previewScans.delete(batch.id);finishScan();throw error;}const seen=new Set();let totalText=0;
  try{
   for(let index=0;index<paths.length;index++){
    if(signal?.aborted)fail('CANCELLED','已取消读取');const filePath=path.resolve(paths[index]);
    const linked=Managed.findLinkedSource(state,filePath),formal=state.materials.find(m=>m.managedDocument&&m.filePath&&normalize(m.filePath)===normalize(filePath));
    if(linked||formal||state.materials.some(m=>m.id===existingId&&m.managedDocument)){
     if(rootId&&!existingId)continue;
     fail('MANAGED','已托管的资料请在知识整理中检查差异或重新绑定原文件。');
    }
    const document=await extractDocument(filePath,{signal});totalText+=Buffer.byteLength(document.text||'');if(totalText>80*1024*1024)fail('LIMIT','本批正文超过80MB，请分批添加');delete document.text;
    let existing=existingId?state.materials.find(m=>m.id===existingId):state.materials.find(m=>m.filePath&&normalize(m.filePath)===normalize(filePath));
    if(!existing&&rootId){const matches=state.materials.filter(m=>m.rootId===rootId&&!m.managedDocument&&m.hash===document.hash&&!seen.has(m.id));if(matches.length===1)existing=matches[0];}
    if(existingId&&!existing)fail('NOT_FOUND','重新绑定的资料不存在');if(existing&&existing.type!==document.type)fail('DOCUMENT','所选文件类型与已有资料不符');
    const change=existing?(existing.hash!==document.hash?'modified':!existing.filePath||normalize(existing.filePath)!==normalize(filePath)||existing.needsRebind?'moved':'unchanged'):'new';if(existing)seen.add(existing.id);
    const itemId=id('item'),stageFile=path.join(ownedStage(this,batch.id),itemId+'.json');await atomicWrite(stageFile,JSON.stringify(document));
    const item={id:itemId,materialId:existing?.id||id('material'),existingId:existing?.id||null,baseVersion:existing?.version||0,filePath,stageFile,name:document.name,type:document.type,size:document.size,hash:document.hash,topic:existing?.topic||topic,change,supported:document.supported,aiBlocks:analysisBlocks(document.chapters),chapters:chapterMeta(document.chapters)};batch.items.push(item);
    this.tx('materials.stage.progress',s=>{const b=this.find(s,'batches',batch.id,'扫描批次');if(b.status!=='reading'||signal.aborted)fail('CANCELLED','读取预览已取消');b.items.push(item);if(jobId){const j=this.find(s,'jobs',jobId,'扫描任务');j.processed=index+1;j.total=paths.length;j.message=document.name;}});
   }
   if(rootId)for(const material of state.materials.filter(m=>m.rootId===rootId&&!m.managedDocument&&!seen.has(m.id))){batch.items.push({id:id('item'),materialId:material.id,existingId:material.id,baseVersion:material.version,name:material.name,type:material.type,topic:material.topic,change:'missing'});}
   this.tx('materials.stage.ready',s=>{const b=this.find(s,'batches',batch.id,'扫描批次');if(b.status!=='reading'||signal.aborted)fail('CANCELLED','读取预览已取消');b.items=batch.items;b.status='preview';if(jobId){const j=this.find(s,'jobs',jobId,'任务');j.status='succeeded';j.result={batchId:batch.id};j.updatedAt=now();}});
   return {batchId:batch.id,count:batch.items.length};
  }catch(error){if(!this.closed)this.tx('materials.stage.failed',s=>{const b=this.find(s,'batches',batch.id,'批次');if(b.previewAbandoned)return;b.status=error.code==='CANCELLED'?'cancelled':'failed';b.error=error.message;if(jobId){const j=this.find(s,'jobs',jobId,'任务');j.status=b.status;j.error={code:error.code||'DOCUMENT',message:error.message};}});throw error;}finally{this.previewScans.delete(batch.id);finishScan();}
 },
 startScan(directory,rootId,topic){
  if(!hasTopic(this.read().knowledge,topic))fail('VALIDATION','知识归属无效');const job={id:id('job'),kind:'scan',taskId:'local-index',status:'running',createdAt:now(),processed:0,total:null,message:'正在查找资料',directory,rootId,topic};const controller=new AbortController();
  const retired=this.tx('scan.start',s=>{Closed.enforce(s,'root.scan',{});const retired=Previews.retire(this,s,{rootId,rootPath:directory});s.jobs.push(job);return retired;});this.controllers.set(job.id,controller);Previews.effects(this,retired);
  (async()=>{try{const files=[];const walk=async dir=>{for(const entry of await fs.readdir(dir,{withFileTypes:true})){if(controller.signal.aborted)fail('CANCELLED','扫描已取消');if(entry.name.startsWith('.')||entry.name.startsWith('~$'))continue;const full=path.join(dir,entry.name);if(entry.isSymbolicLink())continue;if(entry.isDirectory()){if(!['node_modules','$RECYCLE.BIN','System Volume Information'].includes(entry.name))await walk(full);}else if(EXT_TYPES[path.extname(entry.name).slice(1).toLowerCase()]){files.push(full);if(files.length>1000)fail('LIMIT','单批最多扫描1000份资料，请缩小目录范围');}}};await walk(directory);await this.stageFiles(files,topic,{rootId,rootPath:directory,signal:controller.signal,jobId:job.id});}catch(error){if(!this.closed){const current=this.read().jobs.find(j=>j.id===job.id);if(current&&current.status==='running')this.tx('scan.error',s=>{const j=this.find(s,'jobs',job.id,'任务');j.status=error.code==='CANCELLED'?'cancelled':'failed';j.error={code:error.code||'SCAN',message:error.message};});}}finally{this.controllers.delete(job.id);}})();
  return {jobId:job.id};
 },
 async commitMaterials(input){this.beginMaterialConfirmation(input.batchId);try{return await this._commitMaterials(input);}finally{await this.finishMaterialConfirmation(input.batchId);}},
 async _commitMaterials(input){
  if(input.selectedIds!==undefined&&(!Array.isArray(input.selectedIds)||!input.selectedIds.length||input.selectedIds.some(x=>typeof x!=='string')||new Set(input.selectedIds).size!==input.selectedIds.length))fail('VALIDATION','请选择有效的资料项目');const shape=commitShape(input),replay=this.store.operation(input.operationKey,'materials.commit');if(replay){const batch=this.find(this.read(),'batches',input.batchId,'已确认导入');if(replay.batchId&&replay.batchId!==input.batchId||batch.commitShape&&batch.commitShape!==shape)fail('OPERATION','此操作键属于另一份预览或确认选项');return this.resumeMaterialImportAnalysis(input.batchId,replay);}
  const state=this.read(),batch=this.find(state,'batches',input.batchId,'索引预览');
  const analyze=input.analyze===true&&TaskSwitches.enabled(state,'summary');
  const selectedModel=analyze?require('./text-request-options.cjs').resolve(state,input.requestOptions):null;
  const requestOptions=selectedModel?.requestOptions;
  if(batch.kind!=='materials'||batch.status!=='preview')fail('STATUS','本批扫描不能提交');const selected=batch.items.filter(x=>!input.selectedIds||input.selectedIds.includes(x.id)).map(item=>({...item,topic:input.topics?.[item.id]||item.topic})),documents=new Map();if(selected.some(item=>item.change!=='missing'&&!hasTopic(this.read().knowledge,item.topic)))fail('VALIDATION','资料的知识归属无效');
  for(const item of selected){if(item.change==='missing')continue;if(await hashFile(item.filePath)!==item.hash)fail('FILE_CHANGED',`${item.name}在预览后发生变化，请重新扫描`);const document=JSON.parse(await fs.readFile(item.stageFile,'utf8'));if(document.hash!==item.hash)fail('INTEGRITY','扫描暂存内容校验失败');documents.set(item.id,document);}
  const managedRoots=new Map(),copies=new Map();
  for(const item of selected){if(item.change==='missing'||documents.get(item.id).extension!=='docx')continue;const root=Managed.importRoot(state,batch.rootId,item.filePath);
   if(root?.documentMode==='managed')managedRoots.set(item.id,root);
  }
  const save=async()=>{
   let result;
   try{
    if(batch.rootId)Managed.assertRootOutsideManaged(this.read(),await fs.realpath(batch.rootPath));
    for(const item of selected){
     const root=managedRoots.get(item.id);
     if(!root)continue;
     if(Managed.findLinkedSource(this.read(),item.filePath))fail('MANAGED','已托管的资料请在知识整理中审核差异。');
     copies.set(item.id,await Managed.importManaged(this,root,item.filePath,item.hash));
    }
    result=this.tx('materials.commit',s=>{Closed.enforce(s,'material.commit',input);
   const analyzeChanges=analyze&&TaskSwitches.enabled(s,'summary');
   const live=this.find(s,'batches',batch.id,'索引预览');if(live.status!=='preview')fail('CONFLICT','此预览已被提交或取消');
   if(batch.rootId){const old=s.roots.find(r=>r.id===batch.rootId);if(old){if(old.path&&normalize(old.path)!==normalize(batch.rootPath))fail('CONFLICT','根目录已更换，请重新检查目录');old.path=batch.rootPath;old.name=path.basename(batch.rootPath);old.needsRebind=false;}else s.roots.push({id:batch.rootId,path:batch.rootPath,name:path.basename(batch.rootPath),createdAt:now(),needsRebind:false});}
   for(const item of selected){const existing=s.materials.find(m=>m.id===item.materialId);if(existing&&existing.version!==item.baseVersion)fail('CONFLICT',`${item.name}的索引版本已变化，请重新扫描`);
    const root=item.filePath&&Managed.importRoot(s,batch.rootId,item.filePath),previousRoot=managedRoots.get(item.id),copy=copies.get(item.id);
    const managed=root?.documentMode==='managed'&&documents.get(item.id)?.extension==='docx';
    if(existing?.managedDocument||Managed.findLinkedSource(s,item.filePath))fail('MANAGED','已托管的资料请在知识整理中审核差异。');
    if(Boolean(managed)!==Boolean(copy)||copy&&(root.id!==previousRoot.id||normalize(root.path)!==normalize(previousRoot.path)||root.managedDirectory!==previousRoot.managedDirectory))fail('CONFLICT','资料管理方式或副本保存路径已变更，请重新扫描。');
    if(item.change==='missing'){if(existing){existing.status='missing';existing.needsRebind=true;for(const q of s.questions)if(q.sourceId===existing.id&&q.status==='approved')q.status='needsVerification';}Object.assign(live.items.find(i=>i.id===item.id),{status:'applied',appliedAt:now(),appliedVersion:existing?.version,analysis:{status:'notRequested',jobIds:[]}});continue;}
    const document=documents.get(item.id),version=existing?(item.change==='modified'?existing.version+1:existing.version):1;
    const material={id:item.materialId,name:document.name,type:document.type,extension:document.extension,topic:item.topic,rootId:root?.id||batch.rootId||existing?.rootId||null,filePath:copy?.filePath||item.filePath,...(copy&&{managedDocument:copy.managedDocument}),hash:document.hash,size:document.size,modifiedAt:document.modifiedAt,version,chapters:chapterMeta(document.chapters),supported:document.supported,status:'indexed',needsRebind:false,updatedAt:now()};
    this.store.putSections(material.id,material.version,document.chapters);
    if(existing){Object.assign(existing,material);if(item.change==='modified')for(const q of s.questions)if(q.sourceId===material.id&&q.status==='approved')q.status='needsVerification';}else s.materials.push(material);
    const row=live.items.find(i=>i.id===item.id);Object.assign(row,{status:'applied',appliedVersion:version,appliedAt:now(),analysis:analyzeChanges&&['new','modified'].includes(item.change)&&item.supported&&item.chapters?.length?{status:'requested',jobIds:[],key:'material-import-analysis:'+live.id+':'+item.id+':'+version,galaxy:input.galaxy===true,...(requestOptions&&{requestOptions})}:{status:'notRequested',jobIds:[]}});delete row.stageFile;
   }live.status='committed';live.commitShape=shape;live.committedAt=now();live.discardedPendingCount=live.items.filter(i=>i.status!=='applied').length;live.items=live.items.filter(i=>i.status==='applied');return {batchId:live.id,count:selected.length,changed:selected.filter(x=>x.change!=='unchanged').length};
    },input);
   }catch(error){await Managed.cleanCopies(copies.values());throw error;}
   return result;
  };
  const locked=[...new Set([...managedRoots.values()].map(root=>root.id))].sort().reduceRight((next,rootId)=>()=>Managed.withDocumentLock(this,rootId,next),save);
  const result=batch.rootId?await Managed.withDocumentLocationLock(this,locked):await locked();
  try{await fs.rm(ownedStage(this,batch.id),{recursive:true,force:true});}catch{result.warning='索引已提交；临时缓存清理未完成，下次启动可清理。';}return this.resumeMaterialImportAnalysis(batch.id,result);
 },
 async resumeMaterialImportAnalysis(batchId,result){
  const batch=this.find(this.read(),'batches',batchId,'已确认导入');if(batch.kind!=='materials'||batch.status!=='committed')return result;const rows=batch.items.filter(i=>i.analysis?.key);if(!rows.length)return result;result={...result,analysis:[]};
  for(const item of rows)result.analysis.push(await this.enqueueMaterialImportAnalysis(batchId,item.id));if(result.analysis.some(a=>a.error))result.warning='索引已保存；部分资料未能发起分析，请在知识地图重试。';return result;
 },
 async enqueueMaterialImportAnalysis(batchId,itemId){
  this.materialImportAnalysisLocks=this.materialImportAnalysisLocks||new Map();if(this.materialImportAnalysisLocks.has(itemId))return this.materialImportAnalysisLocks.get(itemId);
  const run=(async()=>{const item=this.find(this.find(this.read(),'batches',batchId,'已确认导入'),'items',itemId,'导入资料');if(!['requested','starting'].includes(item.analysis?.status))return {materialId:item.materialId,jobIds:item.analysis?.jobIds||[],...(item.analysis?.error?{error:item.analysis.error}:{})};
   try{const current=this.read().materials.find(m=>m.id===item.materialId);if(!current||current.version!==item.appliedVersion||current.hash!==item.hash)fail('FILE_CHANGED','索引已再次变化，请分析最新版');this.tx('materials.analysis.start',s=>{Closed.enforce(s,'knowledge.analyze',{});this.find(this.find(s,'batches',batchId,'已确认导入'),'items',item.id,'导入资料').analysis.status='starting';});const cached=this.store.operation(item.analysis.key,'knowledge.analyze'),analysis=cached||await this.commands[item.analysis.galaxy?'galaxy.analyze':'knowledge.analyze']({materialId:item.materialId,questions:true,operationKey:item.analysis.key,requestOptions:item.analysis.requestOptions});this.tx('materials.analysis.ready',s=>{const row=this.find(this.find(s,'batches',batchId,'已确认导入'),'items',item.id,'导入资料');row.analysis={...row.analysis,status:'queued',jobIds:analysis.jobIds||[]};});return analysis;}
   catch(error){if(!this.closed)this.tx('materials.analysis.failed',s=>{const row=this.find(this.find(s,'batches',batchId,'已确认导入'),'items',item.id,'导入资料');row.analysis={...row.analysis,status:'failed',error:error.message};});return {materialId:item.materialId,error:error.message};}
  })();this.materialImportAnalysisLocks.set(itemId,run);try{return await run;}finally{this.materialImportAnalysisLocks.delete(itemId);}
 },
 async importCover(input){
  if(!hasTopic(this.read().knowledge,input.topic))fail('VALIDATION','请选择知识主题');if(!this.io.pickImage)fail('DESKTOP_ONLY','请在桌面应用中选择图片');const file=await this.io.pickImage();if(!file)return {cancelled:true};const stat=await fs.stat(file);if(stat.size>5*1024*1024)fail('LIMIT','封面图片需小于5MB');const bytes=await fs.readFile(file),extension=path.extname(file).toLowerCase();
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255,webp=bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';if(!(png&&extension==='.png'||jpeg&&['.jpg','.jpeg'].includes(extension)||webp&&extension==='.webp'))fail('IMAGE','只接受有效的PNG/JPEG/WebP位图');
  return this.saveCoverCandidate(input,{bytes,extension,name:path.basename(file)});
 },
 async saveCoverCandidate(input,{bytes,extension,name,action='cover.import',connection,generation}){
  const coverId=id('cover'),filePath=path.join(this.directory,'covers',coverId+extension);
  await atomicWrite(filePath,bytes);
  try{
   const result=this.tx(action,s=>{
    Closed.enforce(s,action,input);
    if(!hasTopic(s.knowledge,input.topic))fail('VALIDATION','封面知识归属无效');
    s.covers.push({
     id:coverId,topic:input.topic,filePath,name,hash:hash(bytes),createdAt:now(),
     ...(connection&&{model:connection.model,modelLabel:connection.label,providerLabel:connection.providerLabel}),
     ...(generation&&{generation})
    });
    return {id:coverId};
   },input);
   if(result.id!==coverId)await fs.unlink(filePath).catch(()=>{});
   return result;
  }catch(error){await fs.unlink(filePath).catch(()=>{});throw error;}
 },
 saveProposal(input){return this.tx('proposal.save',s=>{const material=this.find(s,'materials',input.materialId,'目标资料');const chapter=material.chapters.find(c=>c.id===input.chapterId);if(!chapter)fail('NOT_FOUND','章节不存在');if(typeof input.text!=='string'||!input.text.trim()||input.text.length>200000)fail('VALIDATION','新增文本不能为空或过长');let proposal=s.proposals.find(p=>p.id===input.id);if(proposal&&proposal.status==='written')fail('READ_ONLY','已经写入的提案不能覆盖，请新建提案');const next={id:proposal?.id||id('proposal'),materialId:material.id,materialVersion:material.version,sourceHash:material.hash,chapterId:chapter.id,paragraphIndex:input.paragraphIndex,text:input.text,reason:input.reason||'',citation:input.citation||'',status:'draft',version:(proposal?.version||0)+1,previewHash:null,updatedAt:now()};if(proposal){this.assertVersion(proposal.version,input.expectedVersion);Object.assign(proposal,next);}else s.proposals.push(next);return {id:next.id,version:next.version};},input);},
 async previewProposal(input){const state=this.read(),p=this.find(state,'proposals',input.id,'补充提案'),m=this.find(state,'materials',p.materialId,'资料');if(p.materialVersion!==m.version||p.sourceHash!==m.hash)fail('FILE_CHANGED','原文索引版本已变化，请重新核对提案');const section=this.store.getSection(m.id,m.version,p.chapterId);if(!section)fail('NO_CONTENT','没有可核对正文');const index=section.paragraphs.findIndex(x=>x.index===p.paragraphIndex);if(index<0)fail('ANCHOR','插入位置无效');if(!m.filePath||m.needsRebind)fail('REBIND','请先重新绑定原文件');if(await hashFile(m.filePath)!==p.sourceHash)fail('FILE_CHANGED','原文件已变更，请先更新索引');const previewHash=hash({materialId:m.id,hash:p.sourceHash,position:p.paragraphIndex,text:p.text,version:p.version});this.tx('proposal.preview',s=>{const current=this.find(s,'proposals',p.id,'提案');this.assertVersion(current.version,p.version);current.previewHash=previewHash;current.status='previewed';});return {id:p.id,previewHash,before:section.paragraphs[index].text,after:section.paragraphs[index+1]?.text||'（章节末尾）',text:p.text,directWrite:m.extension==='docx'};},
 async writeProposal(input){
  const state=this.read(),proposal=this.find(state,'proposals',input.id,'提案'),material=this.find(state,'materials',proposal.materialId,'资料');
  return Managed.withDocumentLock(this,material.rootId||material.id,()=>this._writeProposal(input));
 },
 async _writeProposal(input){
  const state=this.read(),p=this.find(state,'proposals',input.id,'提案'),material=this.find(state,'materials',p.materialId,'资料');if(p.status!=='previewed'||!p.previewHash||input.previewHash!==p.previewHash)fail('PREVIEW','预览已经失效，请重新核对');if(p.materialVersion!==material.version||p.sourceHash!==material.hash)fail('FILE_CHANGED','资料版本已变更');if(!material.filePath||material.needsRebind)fail('REBIND','原文件未绑定');
  if(material.managedDocument)await Managed.assertSourceReviewed(this,material);
  const backupPath=path.join(this.directory,'document-backups',id('source')+'.docx');await fs.mkdir(path.dirname(backupPath),{recursive:true});const written=await appendDocx(material.filePath,{expectedHash:p.sourceHash,paragraphIndex:p.paragraphIndex,text:p.text,backupPath});
  try{const extracted=await extractDocument(material.filePath);const result=this.tx('proposal.write',s=>{const current=this.find(s,'proposals',p.id,'提案'),target=this.find(s,'materials',material.id,'资料');this.assertVersion(target.version,p.materialVersion);if(current.previewHash!==input.previewHash)fail('PREVIEW','写入预览已失效');target.version++;target.hash=extracted.hash;target.chapters=chapterMeta(extracted.chapters);target.modifiedAt=extracted.modifiedAt;target.updatedAt=now();this.store.putSections(target.id,target.version,extracted.chapters);for(const q of s.questions)if(q.sourceId===target.id&&q.status==='approved')q.status='needsVerification';current.status='written';current.backupPath=written.backupPath;current.writtenAt=now();return {id:p.id,backupAvailable:true};},input);return result;}catch(error){
   try{await atomicWrite(material.filePath,await fs.readFile(backupPath));}catch{fail('RECOVERY','写入后的索引保存失败，自动回滚也失败。原文保护备份保存在：'+backupPath);}
   throw error;
  }
 },
 async exportProposal(input){const p=this.find(this.read(),'proposals',input.id,'提案'),m=this.find(this.read(),'materials',p.materialId,'资料');if(!this.io.saveFile)fail('DESKTOP_ONLY','请在桌面应用中导出补充文件');const file=await this.io.saveFile({name:m.name+'_补充.md',extensions:['md']});if(!file)return {cancelled:true};await atomicWrite(file,`# ${m.name} · 补充\n\n目标章节：${m.chapters.find(c=>c.id===p.chapterId)?.title||p.chapterId}\n\n${p.text}\n\n来源：${p.citation}\n采用理由：${p.reason}\n`);return {saved:true,name:path.basename(file)};}
};
