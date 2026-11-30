'use strict';

const D = require('./domain.cjs');

const assetIdPattern = /^(?:app|domain|hierarchy|home-approved|home-cover|icon-image|model|subject|topic|topic-scene):[^\u0000-\u001f\u007f]+$/u;
const validId = value => typeof value === 'string' && value.length <= 320 && assetIdPattern.test(value);
const validName = value => typeof value === 'string' && !!value.trim() && value.length <= 120 && !/[\u0000-\u001f\u007f]/u.test(value);
const validVersion = value => Number.isSafeInteger(value) && value >= 0;
const systemAsset = id => id.startsWith('app:') || id.startsWith('model:');

function plan(gallery, { id, action, name, expectedVersion }) {
 if (!validId(id) || !['rename','delete','restore','purge'].includes(action) || !validVersion(expectedVersion)) {
  D.fail('VALIDATION','素材操作无效，请重新选择。');
 }
 const current = gallery[id] || { version:0 };
 if (current.version !== expectedVersion) D.fail('CONFLICT','素材显示设置已变化，请重新打开详情。');
 // A prior app version allowed system assets to enter the trash. They can
 // still be cleared from there without changing a live system label or file.
 if (systemAsset(id) && (action !== 'purge' || current.deleted !== true)) {
  D.fail('READ_ONLY','系统标识的名称和图库状态由应用管理。');
 }
 if (current.purged) D.fail('NOT_FOUND','此素材已从图库永久移除。');
 const version = current.version + 1;
 if (!validVersion(version)) D.fail('INTEGRITY','素材版本超出范围。');
 if (action === 'purge') {
  if (current.deleted !== true) D.fail('CONFLICT','请先将素材移入已删除素材。');
  return { id, next:{ version, deleted:true, purged:true } };
 }
 const next = { ...current, version };
 if (action === 'rename') {
  if (current.deleted) D.fail('CONFLICT','请先恢复这项素材。');
  if (!validName(name)) D.fail('VALIDATION','请输入 1 至 120 字的素材名称。');
  next.name = name.trim();
 } else if (action === 'delete') {
  next.deleted = true;
 } else {
  delete next.deleted;
 }
 return { id, next };
}

function edit(state, input) {
 const { id, next } = plan(state.system.assetGallery || {}, input);
 if (input.action === 'rename' && id.startsWith('topic:')) {
  const asset = id.slice('topic:'.length);
  const { ICON_ASSETS, setLabel } = require('./assistant.cjs');
  if (ICON_ASSETS.includes(asset)) {
   if (typeof input.expectedPickerLabel !== 'string') D.fail('CONFLICT','图标名称状态缺失，请重新打开。');
   setLabel(state,{ asset, name:next.name, expectedLabel:input.expectedPickerLabel });
  }
 }
 const gallery = state.system.assetGallery ||= {};
 gallery[id] = next;
 return { id, version:next.version };
}

function batch(state, { action, items }) {
 if (!['delete','restore','purge'].includes(action) || !Array.isArray(items) || !items.length) {
  D.fail('VALIDATION','请选择不重复的素材进行批量操作。');
 }
 const gallery = state.system.assetGallery || {}, seen = new Set(), planned = [];
 for (const item of items) {
  if (!item || typeof item !== 'object' || Array.isArray(item) || seen.has(item.id)) {
   D.fail('VALIDATION','请选择不重复的素材进行批量操作。');
  }
  const { id, expectedVersion } = item;
  planned.push(plan(gallery,{ id, action, expectedVersion }));
  seen.add(id);
 }
 for (const { id, next } of planned) gallery[id] = next;
 state.system.assetGallery = gallery;
 return { items:planned.map(({ id, next })=>({ id, version:next.version })), count:planned.length };
}

function validateStored(gallery) {
 if (gallery === undefined) return;
 if (!gallery || typeof gallery !== 'object' || Array.isArray(gallery) || Object.entries(gallery).some(([id,item])=>
  !validId(id) || !item || typeof item !== 'object' || Array.isArray(item) || !validVersion(item.version) ||
  (item.name !== undefined && !validName(item.name)) || (item.deleted !== undefined && item.deleted !== true) ||
  (item.purged !== undefined && (item.purged !== true || item.deleted !== true)))) {
  D.fail('BACKUP_ASSET','素材图库显示设置无效。');
 }
}

module.exports = { edit, batch, validateStored };
