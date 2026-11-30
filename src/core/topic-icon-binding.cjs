'use strict';

const D = require('./domain.cjs');

const original = 'original';
const keyFor = topic => 'topic:' + topic;
const versionFor = (state, topic) => state.topicIcons?.[topic]?.version || 0;
const activeBitmapId = (state, topic) => state.iconImageBindings?.[keyFor(topic)]?.activeId || original;

function checkVersion(state, topic, expectedVersion) {
 if (!D.hasTopic(state.knowledge, topic)) D.fail('NOT_FOUND', '知识主题不存在或已删除。');
 if (expectedVersion !== undefined && expectedVersion !== versionFor(state, topic)) {
  D.fail('CONFLICT', '主题图标已变化，请重新打开。');
 }
}

function updateVectorRecord(state, topic, changes) {
 const version = versionFor(state, topic) + 1;
 const current = state.topicIcons?.[topic];
 state.topicIcons ||= {};
 state.topicIcons[topic] = {
  active: current?.active || null,
  previous: current?.previous || null,
  canRevert: current?.canRevert || false,
  ...changes, version, adoptedAt: D.now()
 };
 return {topic, version};
}

function setVector(state, topic, candidate, expectedVersion) {
 checkVersion(state, topic, expectedVersion);
 const current = state.topicIcons?.[topic]?.active;
 const bitmapId = activeBitmapId(state, topic);
 if (bitmapId === original && current?.id === candidate.id) {
  return {topic, version:versionFor(state, topic), reused:true};
 }
 const key = keyFor(topic);
 if (bitmapId !== original) state.iconImageBindings[key] = {activeId:original, previousId:bitmapId};
 else if (state.iconImageBindings) delete state.iconImageBindings[key];
 return updateVectorRecord(state, topic, {
  active:D.clone(candidate), previous:bitmapId === original ? current || null : null, canRevert:bitmapId === original
 });
}

function setBitmap(state, topic, id, expectedVersion) {
 checkVersion(state, topic, expectedVersion);
 const activeId = activeBitmapId(state, topic);
 if (activeId === id) return {topic, version:versionFor(state, topic), reused:true};
 state.iconImageBindings ||= {};
 state.iconImageBindings[keyFor(topic)] = {activeId:id, previousId:activeId};
 return updateVectorRecord(state, topic);
}

function revert(state, topic, expectedVersion) {
 checkVersion(state, topic, expectedVersion);
 const key = keyFor(topic), image = state.iconImageBindings?.[key];
 if (image?.previousId && image.previousId !== image.activeId) {
  const previous = image.previousId;
  if (previous !== original && !state.iconImages?.some(item=>item.id===previous && item.scope==='topic')) {
   D.fail('NOT_FOUND', '上一版主题图标已不存在。');
  }
  state.iconImageBindings[key] = {activeId:previous, previousId:image.activeId};
  return {...updateVectorRecord(state, topic), id:previous};
 }
 const current = state.topicIcons?.[topic];
 if (activeBitmapId(state, topic) !== original || !current?.canRevert) D.fail('STATUS', '没有可恢复的上一版图标。');
 if (state.iconImageBindings) delete state.iconImageBindings[key];
 return updateVectorRecord(state, topic, {active:current.previous, previous:current.active});
}

module.exports = { original, activeBitmapId, versionFor, checkVersion, setVector, setBitmap, revert };
