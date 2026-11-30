'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const D = require('./domain.cjs');
const Closed = require('./closed-round.cjs');
const Appearances = require('./galaxy-appearance.cjs');
const Images = require('./seedream-covers.cjs');
const TopicBinding = require('./topic-icon-binding.cjs');
const { atomicWrite } = require('../adapters/backup.cjs');
const { imageExtension } = require('../adapters/image-generation.cjs');

const generateAction = 'icon.image.generate';
const normalizeAction = 'icon.image.normalize';
const importAction = 'icon.image.import';
const { original } = TopicBinding;
const needsNormalization = item => item.providerLabel === 'Google Gemini' && /\.jpe?g$/i.test(item.filePath);
const hierarchyTargets = [
 ['hierarchy:Folder','文件夹层级'],
 ['hierarchy:ReferenceFolder','参考资料文件夹']
];

function targets(state) {
 const result = new Map(Object.entries(state.knowledge || {}).map(([key,name]) =>
  ['topic:' + key, { scope:'topic', key, name }]));
 const { fields, subjects } = Appearances.catalog(state);
 for (const item of [...fields, ...subjects]) {
  result.set(item.key,{scope:item.scope,key:item.key,name:item.name});
 }
 for (const [key,name] of hierarchyTargets) result.set(key,{scope:'hierarchy',key,name});
 return result;
}

function targetFor(state, input) {
 const key = input?.scope === 'topic' ? 'topic:' + input.key : input?.key;
 const target = targets(state).get(key);
 if (!target || target.scope !== input?.scope) D.fail('NOT_FOUND', '图标所属的知识位置已变化，请重新选择。');
 return { ...target, targetKey:key };
}

function belongsToTarget(image, target, targetKey) {
 return !!image && !!target && (image.targetKey === targetKey ||
  image.scope === 'topic' && target.scope === 'topic');
}

function storedImages(state,images=state.iconImages,bindings=state.iconImageBindings) {
 const valid = targets(state);
 // A topic bitmap remains the same asset when it is used by other topics.
 // If its source topic was deleted, keep it with a surviving use.
 const survivingUses = new Map();
 for (const [key,binding] of Object.entries(bindings || {})) {
  const target = valid.get(key);
  if (target?.scope !== 'topic' || !binding) continue;
  for (const id of [binding.activeId,binding.previousId]) {
   if (id && id !== original && !survivingUses.has(id)) survivingUses.set(id,{key,target});
  }
 }
 const kept = (images || []).flatMap(item=>{
  if (valid.has(item.targetKey)) return [item];
  const use = item.scope === 'topic' && survivingUses.get(item.id);
  return use ? [{...item,targetKey:use.key,key:use.target.key}] : [];
 });
 const byId = new Map(kept.map(item => [item.id,item]));
 const bound = Object.fromEntries(Object.entries(bindings || {}).flatMap(([key,binding])=>{
  if (!valid.has(key) || !binding) return [];
  const belongs = id=>id===original || belongsToTarget(byId.get(id),valid.get(key),key);
  return [[key,{
   activeId:belongs(binding.activeId)?binding.activeId:original,
   previousId:belongs(binding.previousId)?binding.previousId:null
  }]];
 }));
 return {iconImages:kept,iconImageBindings:bound};
}

function publicImages(state) {
 const {iconImages,iconImageBindings} = storedImages(state);
 return {
  iconImages: iconImages.map(item => {
   const {filePath,...visible} = item;
   return {...visible,canNormalize:needsNormalization(item),url:'zhifu-asset://icon/' + item.id};
  }),
  iconImageBindings
 };
}

function checkActive(selection, input) {
 const activeId = selection?.activeId || original;
 if ((input.expectedActiveId || original) !== activeId) {
  D.fail('CONFLICT', '当前图标已变化，请核对后重新选择。');
 }
 return activeId;
}

function requireBindingVersion(input) {
 if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0) {
  D.fail('VALIDATION','请重新打开主题图标后再确认。');
 }
}

async function saveCandidate(service, input, {action,bytes,extension,operationKey,model,modelLabel,providerLabel,generation,historySourceId,label,name}) {
 const id = D.id('icon-image');
 const filePath = path.join(service.directory,'icons',id + extension);
 await atomicWrite(filePath,bytes);
 try {
  const result = service.tx(action,state=>{
   Closed.enforce(state,action,input);
   const current = targetFor(state,input.target);
   let history = generation ? {generation} : {};
   if (historySourceId) {
    const source = state.iconImages.find(item=>item.id===historySourceId && item.targetKey===current.targetKey);
    if (!source) D.fail('CONFLICT','原图标已变化，请重新选择候选。');
    // A derived icon inherits the current conversation state, including a deletion
    // made while the image was being processed.
    history = source.generation ? {
     generation:source.generation,
     ...(source.historyArchivedAt && {historyArchivedAt:source.historyArchivedAt})
    } : {historyRemoved:true};
   }
   state.iconImages.push({
    id, targetKey:current.targetKey, key:current.key, scope:current.scope,
    name:name || current.name + ' · ' + label, model, modelLabel, providerLabel, ...history,
    filePath, hash:D.hash(bytes), createdAt:D.now()
   });
   return {id};
  },{operationKey});
  if (result.id !== id) await fs.unlink(filePath).catch(()=>{});
  return result;
 } catch (error) {
  await fs.unlink(filePath).catch(()=>{});
  throw error;
 }
}

async function importCandidate(service,input) {
 targetFor(service.read(),input.target);
 const operationKey = input.operationKey;
 const replay = service.store.operation(operationKey,importAction);
 if (replay) return replay;
 if (typeof service.io.pickImage !== 'function') D.fail('DESKTOP_ONLY','请在桌面应用选择图标文件。');
 const file = await service.io.pickImage({kind:'icon'});
 if (!file) return {cancelled:true};
 const limit = 5 * 1024 * 1024;
 const stat = await fs.stat(file);
 if (!stat.isFile() || stat.size > limit) D.fail('LIMIT','图标应为不超过 5 MB 的图片文件。');
 const bytes = await fs.readFile(file);
 if (bytes.length > limit) D.fail('LIMIT','图标应为不超过 5 MB 的图片文件。');
 const extension = imageExtension(bytes);
 const selectedExtension = path.extname(file).toLowerCase().replace(/^\.jpeg$/,'.jpg');
 if (!extension || selectedExtension !== extension ||
     service.io.validateAssistantImage && !await service.io.validateAssistantImage(bytes)) {
  D.fail('IMAGE','请选择有效的 PNG 或 JPEG 图标。');
 }
 const name = path.basename(file,path.extname(file)).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,120);
 return saveCandidate(service,input,{
  action:importAction,bytes,extension,operationKey,name,label:'本地导入',model:'local-import',modelLabel:'本地导入',providerLabel:'本地导入'
 });
}

async function normalizeBytes(service,bytes) {
 if (typeof service.io.normalizeKnowledgeIcon !== 'function') D.fail('DESKTOP_ONLY','请在桌面应用处理透明图标。');
 return await service.io.normalizeKnowledgeIcon(bytes);
}

async function generate(service, input) {
 const target = targetFor(service.read(),input.target);
 return Images.generateAsset(service,input,{
  kind:'icon',
  action:generateAction,
  targetKey:target.targetKey,
  verifyTarget:state=>targetFor(state,input.target),
  candidateExists:result=>!!service.store.readIconImage(result.id),
  saveCandidate:async ({bytes,extension,connection,operationKey,generation}) => {
   if (connection.providerLabel === 'Google Gemini') {
    bytes = await normalizeBytes(service,bytes);
    extension = '.png';
   }
   return saveCandidate(service,input,{action:generateAction,bytes,extension,operationKey,generation,
    model:connection.model,modelLabel:connection.label,providerLabel:connection.providerLabel,label:'AI 图标'});
  }
 });
}

async function readManagedImage(service,source) {
 if (typeof source.filePath !== 'string' || !/^icon-image-[a-f0-9-]{36}$/i.test(source.id)) D.fail('IMAGE','图标文件引用无效。');
 const extension = path.extname(source.filePath).toLowerCase();
 const fileName = source.id + extension;
 const expectedPath = path.resolve(service.directory,'icons',fileName);
 if (!['.jpg','.jpeg','.png'].includes(extension) || path.resolve(source.filePath) !== expectedPath) {
  D.fail('IMAGE','图标文件引用无效。');
 }
 const info = await fs.lstat(expectedPath).catch(()=>D.fail('IMAGE','原图标文件不存在。'));
 const libraryPath = await fs.realpath(service.directory);
 if (!info.isFile() || info.size > 5 * 1024 * 1024 ||
     await fs.realpath(expectedPath) !== path.join(libraryPath,'icons',fileName)) D.fail('IMAGE','图标文件引用无效。');
 const originalBytes = await fs.readFile(expectedPath);
 if (D.hash(originalBytes) !== source.hash) D.fail('IMAGE','图标文件已变化，请重新选择候选。');
 return originalBytes;
}

async function normalizeCandidate(service,input) {
 const state = service.read();
 const {targetKey} = targetFor(state,input.target);
 const source = state.iconImages.find(item=>item.id===input.id && item.targetKey===targetKey);
 if (!source || source.providerLabel !== 'Google Gemini') D.fail('NOT_FOUND','找不到该主题的 Gemini 图标候选。');
 const operationKey = normalizeAction + ':' + source.id;
 const replay = service.store.operation(operationKey,normalizeAction);
 if (replay) return replay;
 const originalBytes = await readManagedImage(service,source);
 const bytes = await normalizeBytes(service,originalBytes);
 if (bytes.equals(originalBytes)) return {id:source.id};
 const {model,modelLabel,providerLabel} = source;
 return saveCandidate(service,input,{action:normalizeAction,bytes,extension:'.png',operationKey,
  model,modelLabel,providerLabel,historySourceId:source.id,label:'透明修正版'});
}

function adopt(service,input) {
 return service.tx('icon.image.adopt',state=>{
  const target = targetFor(state,input.target), {targetKey} = target;
  const candidate = state.iconImages.find(item=>item.id===input.id && belongsToTarget(item,target,targetKey));
  if (!candidate) D.fail('NOT_FOUND','图标候选已删除或不属于当前对象。');
  const selection = state.iconImageBindings?.[targetKey];
  const activeId = checkActive(selection,input);
  if (target.scope === 'topic') TopicBinding.checkVersion(state,target.key,input.expectedVersion);
  if (activeId !== candidate.id) {
   if (needsNormalization(candidate)) D.fail('IMAGE_BACKGROUND','请先修正为透明图标，再采用修正版。');
   if (target.scope === 'topic') return {...TopicBinding.setBitmap(state,target.key,candidate.id,input.expectedVersion),id:candidate.id};
   state.iconImageBindings ||= {};
   state.iconImageBindings[targetKey] = {activeId:candidate.id,previousId:activeId};
  }
  return {id:candidate.id};
 },input);
}

function revert(service,input) {
 return service.tx('icon.image.revert',state=>{
  const target = targetFor(state,input.target), {targetKey} = target;
  const selection = state.iconImageBindings?.[targetKey];
  const activeId = checkActive(selection,input);
  const previousId = selection?.previousId;
  if (!previousId || previousId !== original && !state.iconImages.some(item=>item.id===previousId&&belongsToTarget(item,target,targetKey))) {
   D.fail('NOT_FOUND','没有可恢复的上一版图标。');
  }
  if (target.scope === 'topic') return TopicBinding.revert(state,target.key,input.expectedVersion);
  state.iconImageBindings[targetKey] = {activeId:previousId,previousId:activeId};
  return {id:previousId};
 },input);
}

function assertGallerySource(state, id) {
 if (state.system?.assetGallery?.[id]?.deleted) D.fail('NOT_FOUND','素材已从图库删除，请恢复后再绑定。');
}

function topicBitmap(state, topic, id) {
 const target = targetFor(state,{scope:'topic',key:topic});
 const candidate = state.iconImages.find(item=>item.id===id && D.hasTopic(state.knowledge,item.key) &&
  belongsToTarget(item,target,target.targetKey));
 if (!candidate) D.fail('NOT_FOUND','知识图标已变化，请重新选择。');
 if (needsNormalization(candidate)) D.fail('IMAGE_BACKGROUND','请先修正为透明图标，再采用修正版。');
 assertGallerySource(state,'icon-image:'+id);
 return candidate;
}

async function bindTopic(service,input) {
 const {topic,asset,bitmapId,sourceTopic,expectedVersion,expectedSourceVersion} = input;
 requireBindingVersion(input);
 if ([asset,bitmapId,sourceTopic].filter(value=>value!==undefined).length!==1) {
  D.fail('VALIDATION','请选择一个主题图标。');
 }
 let verifiedBitmap;
 if (bitmapId!==undefined) {
  const replay = service.store.operation(input.operationKey,'icon.topic.bind');
  if (replay) return replay;
  const state = service.read();
  TopicBinding.checkVersion(state,topic,expectedVersion);
  verifiedBitmap = topicBitmap(state,topic,bitmapId);
  await readManagedImage(service,verifiedBitmap);
 }
 return service.tx('icon.topic.bind',state=>{
  Closed.enforce(state,'icon.topic.bind',input);
  TopicBinding.checkVersion(state,topic,expectedVersion);
  if (verifiedBitmap) {
   const candidate = topicBitmap(state,topic,bitmapId);
   if (candidate.hash!==verifiedBitmap.hash || candidate.filePath!==verifiedBitmap.filePath) {
    D.fail('CONFLICT','图标文件已变化，请重新选择。');
   }
   return TopicBinding.setBitmap(state,topic,candidate.id,expectedVersion);
  }
  const A = require('./assistant.cjs');
  if (asset!==undefined) {
   assertGallerySource(state,'topic:'+asset);
   return A.setAsset(state,topic,asset,expectedVersion);
  }
  requireBindingVersion({expectedVersion:expectedSourceVersion});
  TopicBinding.checkVersion(state,sourceTopic,expectedSourceVersion);
  const candidate = state.topicIcons?.[sourceTopic]?.active;
  if (candidate?.asset || !A.validIcon(candidate)) {
   D.fail('CONFLICT','来源主题图标已变化，请重新打开。');
  }
  assertGallerySource(state,'topic-scene:'+sourceTopic);
  return TopicBinding.setVector(state,topic,candidate,expectedVersion);
 },input);
}

function commands(service) {
 return {
  [importAction]:input=>importCandidate(service,input),
  [generateAction]:input=>generate(service,input),
  [normalizeAction]:input=>normalizeCandidate(service,input),
  'icon.image.adopt':input=>adopt(service,input),
  'icon.image.revert':input=>revert(service,input),
  'icon.topic.bind':input=>bindTopic(service,input),
  'icon.topic.revert':input=>{
   requireBindingVersion(input);
   return service.tx('icon.topic.revert',state=>TopicBinding.revert(state,input.topic,input.expectedVersion),input);
  }
 };
}

module.exports = { commands, publicImages, storedImages, targets, belongsToTarget };
