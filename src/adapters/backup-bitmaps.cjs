'use strict';
// Scheme A bitmaps only. Never walk materials, reader images or attachment caches.
const fs=require('node:fs/promises'),path=require('node:path');
const D=require('../core/domain.cjs');
const {imageExtension}=require('./image-generation.cjs');
const {validGeneration,validHistoryState}=require('../core/image-history.cjs');
const BUILTINS=Object.freeze([
 ...['ald','band','devices','diffusion','epitaxy','etch','furnace','glossary','lithography','metrology','plasma','wet'].map(n=>'topic-heroes/'+n+'.png'),
 ...['business-balance','computing-loop','humanities-voice'].map(n=>'domains/'+n+'.png')
]);
const LIMITS=Object.freeze({fileBytes:5*1024*1024,totalBytes:256*1024*1024,files:2048});
const record=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const coverId=x=>typeof x==='string'&&/^cover-[a-f0-9-]{36}$/.test(x);
const coverOrigin=x=>typeof x==='string'&&(/^(home-approved:(band|ald|topic-[a-f0-9-]{36}))$/.test(x)||
 (x.startsWith('home-cover:')&&coverId(x.slice('home-cover:'.length))));
const coverPath=x=>typeof x==='string'&&/^covers\/cover-[a-f0-9-]{36}\.(png|jpe?g|webp)$/.test(x);
const iconId=x=>typeof x==='string'&&/^icon-image-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const iconPath=x=>typeof x==='string'&&/^icons\/icon-image-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(png|jpg)$/.test(x);
const builtinPath=x=>typeof x==='string'&&x.startsWith('assets/')&&BUILTINS.includes(x.slice(7));
const iconFields=['id','targetKey','key','scope','name','model','modelLabel','providerLabel','filePath','hash','createdAt','generation','historyArchivedAt','historyRemoved'];
const boundedText=(x,max)=>typeof x==='string'&&!!x.trim()&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x);
function validBitmap(relative,bytes){
 const extension=path.posix.extname(relative);
 return iconPath(relative)?imageExtension(bytes)===extension:image(bytes,extension);
}
function image(bytes,extension){
 return extension==='.png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
 ['.jpg','.jpeg'].includes(extension)?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
 extension==='.webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
}
async function guarded(root,relative){
 const base=path.resolve(root),target=path.resolve(base,relative),rel=path.relative(base,target);
 if(!rel||rel.startsWith('..')||path.isAbsolute(rel))D.fail('BACKUP_ASSET','位图路径超出允许目录');
 let current=base;
 for(const part of ['',...rel.split(path.sep)]){
  if(part)current=path.join(current,part);
  const stat=await fs.lstat(current).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
  if(stat?.isSymbolicLink())D.fail('BACKUP_ASSET','位图路径不能包含符号链接');
 }
 return target;
}

function validateIcons(payload,files){
 if(!Array.isArray(payload.iconImages)||payload.iconImages.length>LIMITS.files||!record(payload.iconImageBindings)) {
  D.fail('BACKUP_ASSET','知识图标引用目录无效');
 }
 const IconImages=require('../core/icon-images.cjs');
 const targets=IconImages.targets(payload),icons=new Map(),referenced=new Set();
 for(const icon of payload.iconImages){
  const target=record(icon)&&targets.get(icon.targetKey);
  if(!target||!iconId(icon.id)||icons.has(icon.id)||icon.key!==target.key||icon.scope!==target.scope||
     Object.keys(icon).some(key=>!iconFields.includes(key))||
     !boundedText(icon.name,200)||!boundedText(icon.model,160)||!boundedText(icon.modelLabel,160)||
     !boundedText(icon.providerLabel,100)||!boundedText(icon.createdAt,35)||!Number.isFinite(Date.parse(icon.createdAt))||
     !validGeneration(icon.generation)||!validHistoryState(icon)||
     !iconPath(icon.filePath)||path.posix.basename(icon.filePath,path.posix.extname(icon.filePath))!==icon.id||
     !files.has(icon.filePath)||files.get(icon.filePath).hash!==icon.hash) {
   D.fail('BACKUP_ASSET','知识图标元数据与位图文件不匹配');
  }
  icons.set(icon.id,icon);
  referenced.add(icon.filePath);
 }
 for(const [key,selection] of Object.entries(payload.iconImageBindings)){
  if(!targets.has(key)||!record(selection)||typeof selection.activeId!=='string'||
     Object.keys(selection).some(field=>field!=='activeId'&&field!=='previousId'))D.fail('BACKUP_ASSET','知识图标绑定无效');
  for(const id of [selection.activeId,selection.previousId]){
   if(id!==undefined&&id!==null&&id!=='original'&&!IconImages.belongsToTarget(icons.get(id),targets.get(key),key)) {
    D.fail('BACKUP_ASSET','知识图标绑定指向缺失或不兼容的图片');
   }
  }
 }
 for(const name of files.keys())if(iconPath(name)&&!referenced.has(name))D.fail('BACKUP_ASSET','位图备份含未登记的知识图标');
}

function validate(payload){
 const bundle=payload.bitmapAssets;if(bundle===undefined)return;
 if(!record(bundle)||![1,2].includes(bundle.version)||!Array.isArray(bundle.files)||bundle.files.length>LIMITS.files)D.fail('BACKUP_ASSET','位图备份版本或数量无效');
 let total=0;const files=new Map();
 for(const f of bundle.files){
  if(!record(f)||!(coverPath(f.path)||builtinPath(f.path)||bundle.version===2&&iconPath(f.path))||files.has(f.path)||!Number.isSafeInteger(f.size)||f.size<1||f.size>LIMITS.fileBytes||typeof f.hash!=='string'||!/^[a-f0-9]{64}$/.test(f.hash)||typeof f.data!=='string'||f.data.length!==4*Math.ceil(f.size/3))D.fail('BACKUP_ASSET','位图备份清单无效');
  total+=f.size;if(total>LIMITS.totalBytes)D.fail('BACKUP_ASSET','位图备份总容量超过256MB');
  const bytes=Buffer.from(f.data,'base64');
  if(bytes.length!==f.size||bytes.toString('base64')!==f.data||D.hash(bytes)!==f.hash||!validBitmap(f.path,bytes))D.fail('BACKUP_ASSET','位图文件内容或校验和无效');
  files.set(f.path,f);
 }
 if(!Array.isArray(payload.covers)||!record(payload.topicCovers))D.fail('BACKUP_ASSET','封面引用目录无效');
 const covers=new Map();
 for(const c of payload.covers){
  if(!record(c)||!coverId(c.id)||covers.has(c.id)||!D.hasTopic(payload.knowledge,c.topic)||!coverPath(c.filePath)||path.posix.basename(c.filePath,path.posix.extname(c.filePath))!==c.id||!files.has(c.filePath)||files.get(c.filePath).hash!==c.hash||!validGeneration(c.generation)||!validHistoryState(c)||(c.copiedFromAssetId!==undefined&&!coverOrigin(c.copiedFromAssetId)))D.fail('BACKUP_ASSET','封面元数据与位图文件不匹配');
  covers.set(c.id,c);
 }
 for(const [topic,selection]of Object.entries(payload.topicCovers)){
  if(!D.hasTopic(payload.knowledge,topic)||!record(selection)||typeof selection.activeId!=='string'||
     (selection.version!==undefined&&(!Number.isSafeInteger(selection.version)||selection.version<0)))D.fail('BACKUP_ASSET','封面绑定无效');
  for(const id of [selection.activeId,selection.previousId])if(id!==undefined&&id!==null&&id!=='approved'&&covers.get(id)?.topic!==topic)D.fail('BACKUP_ASSET','封面绑定指向缺失或跨主题图片');
 }
 const referenced=new Set(payload.covers.map(c=>c.filePath));
 for(const name of files.keys())if(coverPath(name)&&!referenced.has(name))D.fail('BACKUP_ASSET','位图备份含未登记的封面文件');
 if(bundle.version===2)validateIcons(payload,files);
}
async function collect(state,{dataDirectory,assetDirectory,allowMissing=false}){
 const covers=[],iconImages=[],files=[],missing=[];let total=0;
 async function add(relative,root,source,expected){
  const file=await guarded(root,source);let bytes;
  try{const stat=await fs.stat(file);if(!stat.isFile()||stat.size>LIMITS.fileBytes){if(allowMissing){missing.push(relative);return null;}D.fail('BACKUP_ASSET','位图文件无效或超过5MB');}bytes=await fs.readFile(file);}
  catch(e){if(allowMissing&&e.code==='ENOENT'){missing.push(relative);return null;}throw e;}
  if(!bytes.length||bytes.length>LIMITS.fileBytes||!validBitmap(relative,bytes)){if(allowMissing){missing.push(relative);return null;}D.fail('BACKUP_ASSET','备份只接受有效的位图文件');}
  const digest=D.hash(bytes);if(expected&&expected!==digest){if(allowMissing)missing.push(relative);else D.fail('BACKUP_ASSET','位图文件已变化，请核对素材后备份');}
  total+=bytes.length;if(total>LIMITS.totalBytes||files.length>=LIMITS.files)D.fail('BACKUP_ASSET','位图备份容量或数量超出限制');
  files.push({path:relative,size:bytes.length,hash:digest,data:bytes.toString('base64')});return digest;
 }
 for(const c of state.covers||[]){
  if(!D.hasTopic(state.knowledge,c.topic))continue;
  if(!coverId(c.id)||typeof c.filePath!=='string')D.fail('BACKUP_ASSET','本地封面引用无效');
  const extension=path.extname(c.filePath).toLowerCase(),relative='covers/'+c.id+extension;
  if(!coverPath(relative))D.fail('BACKUP_ASSET','封面文件扩展名无效');
  const source=path.relative(path.resolve(dataDirectory),path.resolve(c.filePath));
  if(source.split(path.sep)[0]!=='covers')D.fail('BACKUP_ASSET','封面文件必须位于本库covers目录');
  const digest=await add(relative,dataDirectory,source,c.hash);
  if(digest){const copy={...D.clone(c),filePath:relative,hash:digest};delete copy.url;covers.push(copy);}
 }
 const IconImages=require('../core/icon-images.cjs');
 const targets=IconImages.targets(state);
 for(const icon of state.iconImages||[]){
  if(!targets.has(icon.targetKey))continue;
  if(!iconId(icon.id)||typeof icon.filePath!=='string')D.fail('BACKUP_ASSET','本地知识图标引用无效');
  const relative='icons/'+icon.id+path.extname(icon.filePath).toLowerCase();
  if(!iconPath(relative))D.fail('BACKUP_ASSET','知识图标文件扩展名无效');
  const source=path.relative(path.resolve(dataDirectory),path.resolve(icon.filePath));
  if(source.split(path.sep)[0]!=='icons')D.fail('BACKUP_ASSET','知识图标文件必须位于本库icons目录');
  const digest=await add(relative,dataDirectory,source,icon.hash);
  if(digest){
   const copy=Object.fromEntries(iconFields.map(key=>[key,icon[key]]));
   iconImages.push({...copy,filePath:relative,hash:digest});
  }
 }
 for(const file of BUILTINS)await add('assets/'+file,assetDirectory,file);
 const topicCovers=D.clone(state.topicCovers||{});
 for(const [topic,value]of Object.entries(topicCovers)){
  if(!D.hasTopic(state.knowledge,topic)){delete topicCovers[topic];continue;}
  if(!record(value))D.fail('BACKUP_ASSET','封面绑定无效');
  for(const key of ['activeId','previousId'])if(value[key]&&value[key]!=='approved'&&!covers.some(c=>c.id===value[key]&&c.topic===topic)){
   if(allowMissing)value[key]='approved';else D.fail('BACKUP_ASSET','封面绑定指向缺失图片');
  }
 }
 const iconImageBindings=D.clone(state.iconImageBindings||{});
 const iconsById=new Map(iconImages.map(icon=>[icon.id,icon]));
 for(const [targetKey,value] of Object.entries(iconImageBindings)){
  if(!targets.has(targetKey)){delete iconImageBindings[targetKey];continue;}
  if(!record(value))D.fail('BACKUP_ASSET','知识图标绑定无效');
  for(const key of ['activeId','previousId']){
   if(value[key]&&value[key]!=='original'&&!IconImages.belongsToTarget(iconsById.get(value[key]),targets.get(targetKey),targetKey)){
    if(allowMissing)value[key]='original';
    else D.fail('BACKUP_ASSET','知识图标绑定指向缺失图片');
   }
  }
 }
 return {covers,topicCovers,iconImages,iconImageBindings,bitmapAssets:{version:2,files},missing};
}
async function restore(payload,{dataDirectory,assetDirectory,atomicWrite}){
 validate(payload);const restored=D.clone(payload),journal=[];
 // Old packets intentionally keep the pre-stage4, same-library cover behavior.
 if(!restored.bitmapAssets)return {payload:restored,rollback:async()=>{}};
 const {version,files:entries}=restored.bitmapAssets;delete restored.bitmapAssets;
 const managed=new Map([...restored.covers,...(version===2?restored.iconImages:[])].map(asset=>[asset.filePath,asset]));
 const rollback=async()=>{
  const errors=[];for(const entry of [...journal].reverse())try{
   if(entry.before)await atomicWrite(entry.file,entry.before);else await fs.unlink(entry.file).catch(e=>{if(e.code!=='ENOENT')throw e;});
  }catch(e){errors.push(e.message);}
  if(errors.length)D.fail('RECOVERY','位图回滚未完成：'+errors.join('；'));
 };
 try{
  for(const f of entries){
   const asset=managed.get(f.path),directory=asset?path.posix.dirname(f.path):null;
   const relative=asset?directory+'/restored-'+f.hash+'-'+path.posix.basename(f.path):f.path.slice(7);
   const root=asset?dataDirectory:assetDirectory;
   let file=await guarded(root,relative);const bytes=Buffer.from(f.data,'base64');
   let before=await fs.readFile(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
   // A damaged content-addressed file may still be referenced by the current DB.
   // Keep it intact for protection/rollback and restore into a fresh local file.
   if(asset&&before&&D.hash(before)!==f.hash){file=await guarded(root,directory+'/restored-'+D.id('copy')+'-'+path.posix.basename(f.path));before=await fs.readFile(file).catch(e=>{if(e.code==='ENOENT')return null;throw e;});}
   if(!before||D.hash(before)!==f.hash){
    // Content-addressed managed destinations never overwrite existing live files.
    if(asset&&before)D.fail('BACKUP_ASSET','恢复目标已被改动，未覆盖现有位图');
    await atomicWrite(file,bytes);journal.push({file,before});if(D.hash(await fs.readFile(file))!==f.hash)D.fail('BACKUP_ASSET','位图写回后的校验失败');
   }
   if(asset)asset.filePath=file;
  }
  return {payload:restored,rollback};
 }catch(error){await rollback();throw error;}
}
module.exports={BUILTINS,LIMITS,validate,collect,restore};
