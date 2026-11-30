'use strict';

const { win32: path } = require('node:path');
const D = require('./domain.cjs');

const sessionIdPattern = /^[a-z0-9_-]{16,120}$/i;
const maxReferenceName = 180;
const unsafeFilenameCharacters = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

function referenceBasename(value) {
  if (typeof value !== 'string') return undefined;
  const name = path.basename(value).replace(unsafeFilenameCharacters, '').trim().slice(0, maxReferenceName);
  return name && name !== '.' && name !== '..' ? name : undefined;
}

function generationMetadata({ sessionId, prompt, referenceName }) {
  if (typeof sessionId !== 'string' || !sessionIdPattern.test(sessionId)) {
    D.fail('VALIDATION', '生图会话标识无效，请重新打开生成窗口。');
  }
  const name = referenceBasename(referenceName);
  return { sessionId, prompt: prompt.trim(), ...(name ? { referenceName: name } : {}) };
}

function validGeneration(value) {
  if (value === undefined) return true;
  return !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => ['sessionId', 'prompt', 'referenceName', 'historyKey'].includes(key)) &&
    typeof value.sessionId === 'string' && sessionIdPattern.test(value.sessionId) &&
    typeof value.prompt === 'string' && !!value.prompt.trim() && value.prompt.length <= 300 &&
    (value.historyKey === undefined || typeof value.historyKey === 'string' && /^[a-f0-9]{64}$/.test(value.historyKey)) &&
    (value.referenceName === undefined || typeof value.referenceName === 'string' &&
      value.referenceName === referenceBasename(value.referenceName));
}

function validHistoryState(item) {
  const { historyArchivedAt, historyRemoved, generation } = item;
  return (historyRemoved === undefined || historyRemoved === true && historyArchivedAt === undefined && generation === undefined) &&
    (historyArchivedAt === undefined || typeof historyArchivedAt === 'string' &&
      Number.isFinite(Date.parse(historyArchivedAt)) && new Date(historyArchivedAt).toISOString() === historyArchivedAt);
}

function historyItems(state, kind, target) {
  if (kind === 'cover') {
    return state.covers.filter(item => item.topic === target && !item.historyRemoved && !item.copiedFromAssetId &&
      (item.generation || item.model || item.name?.includes(' · AI 候选 · ')));
  }
  return state.iconImages.filter(item => item.targetKey === target && !item.historyRemoved &&
    (item.generation || item.model !== 'local-import'));
}

function groupKey(item) {
  const { generation } = item;
  if (!generation) return 'legacy-' + item.id;
  const model = generation.historyKey || [item.providerLabel, item.model || item.modelLabel];
  return JSON.stringify([generation.sessionId, model]);
}

function compatibleGroups(members, keys) {
  if (keys.size === 1) return true;
  // A pre-fingerprint turn can be grouped with the one matching connection
  // displayed by the existing model picker. Two known connections stay distinct.
  const session = members[0].generation?.sessionId;
  if (!session || members.some(item => item.generation?.sessionId !== session)) return false;
  const known = new Set(members.map(item => item.generation.historyKey).filter(Boolean));
  const providers = new Set(members.map(item => item.providerLabel).filter(Boolean));
  const models = new Set(members.map(item => item.model || item.modelLabel));
  return known.size === 1 && providers.size <= 1 && models.size === 1 && !!models.values().next().value;
}

function assertGenerationOpen(state, kind, target, sessionId, connection) {
  const archived = historyItems(state, kind, target).some(item => {
    if (!item.historyArchivedAt || (item.generation?.sessionId || 'legacy-' + item.id) !== sessionId) return false;
    return item.generation?.historyKey
      ? item.generation.historyKey === connection.historyKey
      : item.model === connection.model && (!item.providerLabel || item.providerLabel === connection.providerLabel);
  });
  if (archived) D.fail('ARCHIVED', '此生图对话已归档，请先恢复再生成。');
}

function targetKey(state, kind, target) {
  if (kind === 'cover' && D.hasTopic(state.knowledge, target?.topic)) return target.topic;
  if (kind === 'icon') {
    const input = target?.target;
    const key = input?.scope === 'topic' ? 'topic:' + input.key : input?.key;
    if (input?.scope && require('./icon-images.cjs').targets(state).get(key)?.scope === input.scope) return key;
  }
  D.fail('NOT_FOUND', '对话所属位置已变化，请重新打开历史记录。');
}

function update(service, input) {
  const { kind, target, itemIds, action, expectedArchivedAt } = input;
  if (Object.keys(input).some(key => !['kind', 'target', 'itemIds', 'action', 'expectedArchivedAt', 'operationKey'].includes(key)) ||
      !['cover', 'icon'].includes(kind) || !['archive', 'restore', 'delete'].includes(action) ||
      !Array.isArray(itemIds) || !itemIds.length || itemIds.some(id => typeof id !== 'string' || !id || id.length > 200) ||
      new Set(itemIds).size !== itemIds.length ||
      (expectedArchivedAt !== undefined && expectedArchivedAt !== null && !validHistoryState({ historyArchivedAt: expectedArchivedAt }))) {
    D.fail('VALIDATION', '请选择一段有效的生图对话。');
  }
  if (service.imageGenerationInFlight) D.fail('BUSY', '图像任务正在处理，请完成后再管理对话。');
  return service.tx('image.history.update', state => {
    const items = historyItems(state, kind, targetKey(state, kind, target));
    const anchor = items.find(item => item.id === itemIds[0]);
    if (!anchor) D.fail('NOT_FOUND', '生图对话不存在或已删除。');
    const requested = new Set(itemIds);
    const members = items.filter(item => requested.has(item.id));
    const keys = new Set(members.map(groupKey));
    if (members.length !== requested.size || !compatibleGroups(members, keys) ||
        items.some(item => keys.has(groupKey(item)) && !requested.has(item.id)) ||
        (expectedArchivedAt !== undefined && members.some(item => (item.historyArchivedAt || null) !== expectedArchivedAt))) {
      D.fail('CONFLICT', '生图对话已变化，请重新打开历史记录。');
    }
    if (action !== 'archive' && members.some(item => !item.historyArchivedAt)) {
      D.fail('STATUS', '请先归档此对话。');
    }
    const historyArchivedAt = action === 'archive' ? anchor.historyArchivedAt || D.now() : null;
    for (const item of members) {
      if (historyArchivedAt) item.historyArchivedAt = historyArchivedAt;
      else delete item.historyArchivedAt;
      if (action === 'delete') {
        item.historyRemoved = true;
        delete item.generation;
      }
    }
    return { itemIds, historyArchivedAt, historyRemoved: action === 'delete' };
  }, input);
}

module.exports = { generationMetadata, validGeneration, validHistoryState, assertGenerationOpen, update };
