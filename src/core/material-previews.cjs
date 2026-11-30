'use strict';
// Source previews are disposable; committed indexes and model work are not.
const fs=require('node:fs/promises'),path=require('node:path'),D=require('./domain.cjs');
const source=b=>['materials','materialUpdate'].includes(b?.kind);
const norm=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
const pending=b=>source(b)&&!b.previewAbandoned&&b.status!=='committed'&&(b.status!=='completed'||b.items.some(i=>!['applied','superseded'].includes(i.status)));
function sameScope(b,scope){return source(b)&&(scope.rootId||scope.rootPath?scope.rootId&&b.rootId===scope.rootId||scope.rootPath&&b.rootPath&&norm(b.rootPath)===norm(scope.rootPath):!b.rootId&&!b.rootPath&&scope.previewScope&&b.previewScope===scope.previewScope);}
function discard(service,state,b,reason){
 if(!source(b))D.fail('STATUS','这不是资料导入或更新预览');
 if(b.previewAbandoned||b.status==='committed'){delete b.abandonRequested;return {batchId:b.id,discardedPending:0,preservedApplied:b.items.filter(i=>i.status==='applied').length,alreadyAbandoned:b.previewAbandoned===true};}
 if(service.previewConfirmations?.get(b.id)){b.abandonRequested=true;b.abandonReason=reason;return {batchId:b.id,discardedPending:0,preservedApplied:b.items.filter(i=>i.status==='applied').length,deferred:true};}
 const applied=new Set(b.items.filter(i=>i.status==='applied').map(i=>i.id)),kept=b.items.filter(i=>applied.has(i.id)||i.status==='superseded'&&applied.has(i.matchedBy)),count=b.items.length-kept.length;
 b.items=kept;b.previewAbandoned=true;b.abandonedAt=D.now();b.abandonReason=reason;b.discardedPendingCount=(b.discardedPendingCount||0)+count;delete b.abandonRequested;
 if(b.status!=='completed')b.status='cancelled';
 for(const j of state.jobs)if(j.kind==='scan'&&(j.id===b.jobId||j.result?.batchId===b.id)&&['running','queued','paused'].includes(j.status)){j.status='cancelled';j.updatedAt=D.now();}
 return {batchId:b.id,discardedPending:count,preservedApplied:applied.size};
}
function retire(service,state,scope,{excludeBatchId,excludeJobId}={}){
 const results=[];for(const b of state.batches)if(b.id!==excludeBatchId&&pending(b)&&sameScope(b,scope))results.push(discard(service,state,b,'superseded'));
 for(const j of state.jobs)if(j.id!==excludeJobId&&j.kind==='scan'&&j.status==='running'&&(scope.rootId&&j.rootId===scope.rootId||scope.rootPath&&j.directory&&norm(j.directory)===norm(scope.rootPath))){j.status='cancelled';j.updatedAt=D.now();}
 return results;
}
function ownedStage(service,batchId){if(typeof batchId!=='string'||!/^batch-[a-f0-9-]+$/.test(batchId))D.fail('PATH','暂存批次标识无效');const base=path.resolve(service.directory,'staging'),target=path.resolve(base,batchId);if(!target.startsWith(base+path.sep))D.fail('PATH','暂存目录无效');return target;}
async function cleanup(service,batchId){
 // Wait for local extraction writes, then remove only this owned cache. A
 // symlink is unlinked itself, never recursively followed to another directory.
 await service.previewScans?.get(batchId)?.done;
 await service.materialUpdateTasks?.get(batchId);
 const target=ownedStage(service,batchId),base=await fs.lstat(path.dirname(target)).catch(e=>{if(e.code!=='ENOENT')throw e;});if(!base)return;if(base.isSymbolicLink())D.fail('PATH','暂存根目录不可为链接');const stat=await fs.lstat(target).catch(e=>{if(e.code!=='ENOENT')throw e;});
 if(stat?.isSymbolicLink())await fs.unlink(target);else if(stat)await fs.rm(target,{recursive:true,force:true});
}
function effects(service,results){
 const snapshot=service.closed?null:service.read();
 for(const j of snapshot?.jobs||[])if(j.kind==='scan'&&j.status==='cancelled')service.controllers.get(j.id)?.abort();
 const tasks=results.filter(r=>!r.deferred).map(r=>{service.previewScans?.get(r.batchId)?.controller.abort();return cleanup(service,r.batchId).catch(()=>{});});
 const done=Promise.all(tasks);service.previewCleanup=Promise.all([service.previewCleanup,done]);return done;
}
const methods={
 async abandonMaterialPreview(input={}){
  if(typeof input.batchId!=='string')D.fail('VALIDATION','请选择资料预览');
  const replay=this.store.operation(input.operationKey,'material.preview.abandon');if(replay&&replay.batchId!==input.batchId)D.fail('OPERATION','此操作键属于另一份预览');
  const result=this.tx('material.preview.abandon',s=>{require('./closed-round.cjs').enforce(s,'material.preview.abandon',input);return discard(this,s,this.find(s,'batches',input.batchId,'资料预览'),'left-preview');},input);
  await effects(this,[result]);return result;
 },
 beginMaterialConfirmation(batchId){this.previewConfirmations=this.previewConfirmations||new Map();this.previewConfirmations.set(batchId,(this.previewConfirmations.get(batchId)||0)+1);},
 async finishMaterialConfirmation(batchId){
  const count=(this.previewConfirmations?.get(batchId)||1)-1;if(count){this.previewConfirmations.set(batchId,count);return;}this.previewConfirmations?.delete(batchId);
  if(this.closed)return;const b=this.read().batches.find(b=>b.id===batchId);if(b?.abandonRequested){const result=this.tx('material.preview.finalize',s=>discard(this,s,this.find(s,'batches',batchId,'资料预览'),b.abandonReason||'left-preview'));await effects(this,[result]);}
 },
 recoverMaterialPreviews(){
  const batches=this.store.db.prepare("SELECT json FROM entities WHERE collection='batches'").all().map(row=>D.safeJSON(row.json));
  const terminal=batches.filter(b=>source(b)&&(b.previewAbandoned||b.status==='committed'));
  if(!batches.some(pending)){if(terminal.length)effects(this,terminal.map(b=>({batchId:b.id})));return;}
  const results=this.tx('material.preview.recover',s=>s.batches.filter(pending).map(b=>discard(this,s,b,'restart')));effects(this,[...results,...terminal.map(b=>({batchId:b.id}))]);
 }
};
module.exports={source,pending,retire,effects,discard,methods};
