'use strict';
// Choosing/saving a root is configuration only. Indexing remains an explicit scan.
const fs=require('node:fs/promises'),path=require('node:path'),D=require('./domain.cjs'),Closed=require('./closed-round.cjs'),Previews=require('./material-previews.cjs');
const norm=value=>{const resolved=path.resolve(value);return process.platform==='win32'?resolved.toLowerCase():resolved;};
function directory(value){if(typeof value!=='string'||!value.trim()||value.length>1000||/[\u0000-\u001f\u007f]/.test(value)||!path.isAbsolute(value.trim()))D.fail('PATH','请填写有效的绝对目录路径');return path.resolve(value.trim());}
const key=value=>value?norm(value):null;
function checkExpected(root,input){
 if(root&&(!Object.hasOwn(input,'expectedPath')||key(root.path)!==key(input.expectedPath)))D.fail('CONFLICT','根目录已变化，请重新打开后保存。');
 if(!root&&input.expectedPath!=null)D.fail('CONFLICT','原根目录已不存在，请重新选择。');
}
function history(root,next){
 const result=[],seen=new Set([norm(next)]);
 for(const value of [...(Array.isArray(root?.previousPaths)?root.previousPaths:[]),root?.path]){
  if(typeof value!=='string'||value.length>1000||/[\u0000-\u001f\u007f]/.test(value)||!path.isAbsolute(value))continue;
  const resolved=path.resolve(value),identity=norm(resolved);if(seen.has(identity))continue;seen.add(identity);result.push(resolved);
 }
 if(result.length>64)D.fail('LIMIT','根目录历史位置过多，请先核对资料绑定。');
 return result;
}
function confirming(service,state,root,directoryPath){
 return state.batches.some(b=>Previews.source(b)&&service.previewConfirmations?.get(b.id)&&((root&&b.rootId===root.id)||b.rootPath&&[root?.path,directoryPath].filter(Boolean).some(p=>norm(p)===norm(b.rootPath))));
}
async function pick(service,input={}){
 Closed.enforce(service.read(),'root.directory.pick',input);if(!service.io.pickDirectory)D.fail('DESKTOP_ONLY','请在桌面应用中选择资料根目录');
 const selected=await service.io.pickDirectory();return selected?{directoryPath:directory(selected)}:{cancelled:true};
}
function save(service,input={}){
 return require('./knowledge-managed-documents.cjs').withDocumentLocationLock(service,()=>saveRoot(service,input));
}
async function saveRoot(service,input){
 Closed.enforce(service.read(),'root.save',input);
 const directoryPath=directory(input.directoryPath);
 if(input.rootId!==undefined&&(typeof input.rootId!=='string'||!input.rootId||input.rootId.length>200))D.fail('VALIDATION','资料根目录标识无效');
 if(input.expectedPath!=null)directory(input.expectedPath);
 const shape=D.hash({rootId:input.rootId||null,directoryPath:norm(directoryPath),expectedPath:key(input.expectedPath),...(input.activate===true&&{activate:true})}),replay=service.store.operation(input.operationKey,'root.save');
 if(replay){if(replay.shape!==shape)D.fail('OPERATION','此操作键属于另一组根目录设置');const {shape:ignored,...result}=replay;return result;}
 const before=service.read(),root=input.rootId?service.find(before,'roots',input.rootId,'资料根目录'):null;Closed.enforce(before,'root.save',input);checkExpected(root,input);
 if(confirming(service,before,root,directoryPath))D.fail('BUSY','此目录的资料正在确认保存，请完成后再更换根目录。');
 const stat=await fs.stat(directoryPath).catch(()=>D.fail('FILE_MISSING','根目录不存在或无法读取，请重新选择。'));if(!stat.isDirectory())D.fail('PATH','请选择资料文件夹');await fs.access(directoryPath,fs.constants.R_OK).catch(()=>D.fail('PATH','根目录无法读取，请检查目录权限。'));
 const realDirectory=await fs.realpath(directoryPath);
 const {assertRootOutsideManaged}=require('./knowledge-managed-documents.cjs');
 let retired=[];
 const receipt=service.tx('root.save',state=>{
  Closed.enforce(state,'root.save',input);const current=input.rootId?service.find(state,'roots',input.rootId,'资料根目录'):null;checkExpected(current,input);
  assertRootOutsideManaged(state,realDirectory);
  if(confirming(service,state,current,directoryPath))D.fail('BUSY','此目录的资料正在确认保存，请完成后再更换根目录。');
  if(state.roots.some(r=>r.id!==current?.id&&r.path&&norm(r.path)===norm(directoryPath)))D.fail('CONFLICT','此目录已由另一个资料根目录使用，请选择已有根目录。');
  const rootId=current?.id||D.id('root'),changed=!current||key(current.path)!==key(directoryPath)||current.needsRebind===true;
  if(changed){
   const previousPaths=history(current,directoryPath);retired=Previews.retire(service,state,{rootId,rootPath:current?.path||directoryPath});
   const next={...(current||{}),id:rootId,path:directoryPath,name:path.basename(directoryPath),needsRebind:false,previousPaths,updatedAt:D.now(),version:(Number.isSafeInteger(current?.version)?current.version:0)+1};
   if(current)Object.assign(current,next);else state.roots.push({...next,createdAt:D.now()});
  }
  if(input.activate===true)state.system.activeMaterialRootId=rootId;
  return {rootId,directoryPath,saved:true,changed,shape};
 },input);
 if(receipt.shape!==shape)D.fail('OPERATION','此操作键属于另一组根目录设置');
 await Previews.effects(service,retired);const {shape:ignored,...result}=receipt;return result;
}
module.exports={save,pick};
