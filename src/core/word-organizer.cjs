'use strict';

const D = require('./domain.cjs');
const Manual = require('./manual-knowledge.cjs');
const Subjects = require('./subjects.cjs');
const Topics = require('./topics.cjs');
const Galaxy = require('./galaxy.cjs');
const Groups = require('./chapter-groups.cjs');
const Display = require('./knowledge-display.cjs');
const Rich = require('./material-rich.cjs');

const HISTORY_LIMIT = 40;
const ANNOTATION_LIMIT = 3000;
const RANGE_LIMIT = 256;
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const nameKey = D.topicNameKey;
const records = state => state.system.wordOrganizers || [];

function indexedWord(service, material, sections = material.chapters.map(chapter =>
  service.store.getSection(material.id, material.version, chapter.id)
).filter(Boolean)) {
  const blocks = [];
  let start = 0;
  for (const section of sections) {
    for (const paragraph of section.paragraphs || []) {
      if (!Number.isSafeInteger(paragraph.index) || typeof paragraph.text !== 'string' ||
          !paragraph.text.trim() || paragraph.role === 'document-instruction' || paragraph.table?.covered) continue;
      const end = start + paragraph.text.length;
      blocks.push({
        id: section.id + ':' + paragraph.index,
        chapterId: section.id,
        paragraphIndex: paragraph.index,
        kind: 'paragraph',
        text: paragraph.text,
        start,
        end,
      });
      start = end + 1;
    }
  }
  return { sections, blocks, layoutHash: D.hash(blocks.map(({id,text}) => [id,text])) };
}

function getMaterial(service, state, id) {
  const material = service.find(state, 'materials', id, '资料');
  if (material.extension !== 'docx' || !isHash(material.hash)) D.fail('VALIDATION','请选择具有已索引正文的 Word 资料。');
  return material;
}

function bindingMatches(record, material, layoutHash) {
  return record.materialId === material.id && record.materialVersion === material.version &&
    record.sourceHash === material.hash && record.layoutHash === layoutHash;
}

function currentRecord(state, material, layoutHash) {
  return records(state).find(record => bindingMatches(record,material,layoutHash));
}

function alreadyOrganized(state, material) {
  if (Groups.getGroups(state,material.id).some(group => Groups.currentChapterIds(group,material).length)) return true;
  if (Display.accepted(state,material,Galaxy.latestParts(state,material))) return true;
  const snapshot = material.knowledge;
  if (snapshot?.topic === material.topic && snapshot?.materialVersion === material.version &&
      snapshot?.sourceHash === material.hash && snapshot?.cards?.length) return true;
  return state.jobs.some(job => job.kind === 'materialOrganization' && job.materialId === material.id &&
    job.materialVersion === material.version && job.sourceHash === material.hash && job.adoptedSuggestionIds?.length);
}

function taxonomy(state) {
  const { records: subjects, assignments } = Subjects.project(state);
  return {
    domains: Galaxy.FIELDS.map(({id,name}) => ({id,name})),
    subjects: subjects.map(({id,name,fieldId}) => ({id,name,fieldId})),
    topics: Object.entries(D.topicCatalog(state)).map(([id,name]) => ({
      id, name, fieldId: assignments[id]?.fieldId ?? null, subjectId: assignments[id]?.subjectId ?? null,
    })),
    groups: [
      ...(state.system.manualKnowledge?.groups || []),
      ...Groups.getGroups(state).map(group => ({
        ...group, topic:state.materials.find(material => material.id === group.materialId)?.topic,
      })),
    ].filter(group => group.topic).map(({id,title,topic}) => ({id,name:title,topicId:topic})),
    points: (state.system.manualKnowledge?.points || []).filter(point => point.groupId && !point.parentId)
      .map(({id,title,topic,groupId}) => ({id,name:title,topicId:topic,groupId})),
  };
}

function placement(catalog, node, parent) {
  if (node.level === 0) return catalog.domains.find(item => item.id === node.entityId);
  if (!parent) return null;
  if (node.level === 1) return catalog.subjects.find(item => item.id === node.entityId && item.fieldId === parent.entityId);
  if (node.level === 2) return catalog.topics.find(item => item.id === node.entityId && item.subjectId === parent.entityId);
  if (node.level === 3) return catalog.groups.find(item => item.id === node.entityId && item.topicId === parent.entityId);
  return catalog.points.find(item => item.id === node.entityId && item.groupId === parent.entityId);
}

// Ordinary knowledge-tree edits can rename, move, or delete an already linked
// entity. Reflect its latest name and quarantine branches whose placement changed.
function projectedAnnotations(record, catalog) {
  const annotations = D.clone(record?.annotations || []);
  const byId = new Map(annotations.map(node => [node.id,node]));
  for (const node of annotations) {
    const parent = byId.get(node.parentId);
    const entity = placement(catalog,node,parent);
    if (node.pending) continue;
    if (entity) node.name = entity.name;
    else if (!parent?.pending) { node.pending = true; node.parentId = null; }
  }
  return annotations;
}

function context(state, material, indexed, currentMaterialVersion = material.version, historical = false) {
  const record = currentRecord(state,material,indexed.layoutHash);
  const catalog = taxonomy(state);
  const historicalVersions = records(state).filter(item => item.materialId === material.id &&
    !bindingMatches(item,material,indexed.layoutHash) && item.annotations.length)
    .map(({materialVersion,sourceHash,layoutHash,annotations,complete}) => ({
      materialVersion,sourceHash,layoutHash,annotationCount:annotations.length,complete,
    }));
  return {
    materialId:material.id, materialVersion:material.version, sourceHash:material.hash,
    currentMaterialVersion, chapters:material.chapters, historical,
    ...indexed,
    revision:record?.revision || 0,
    complete:!!record?.complete || !historical && alreadyOrganized(state,material),
    annotations:historical ? D.clone(record?.annotations || []) : projectedAnnotations(record,catalog),
    taxonomy:catalog,
    writable:!historical && material.status === 'indexed' && !material.needsRebind && indexed.blocks.length > 0,
    canUndo:!historical && !!record?.undo?.length, canRedo:!historical && !!record?.redo?.length,
    stale:historicalVersions.length > 0,
    historicalVersions,
  };
}

function selection(raw, blocks) {
  if (!Array.isArray(raw) || !raw.length || raw.length > RANGE_LIMIT) D.fail('VALIDATION','请选择有效的原文范围。');
  const max = blocks.at(-1)?.end || 0;
  const valid = raw.every(range => range && Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end) &&
    range.start >= 0 && range.end <= max && range.start < range.end &&
    blocks.some(block => block.start < range.end && range.start < block.end));
  if (!valid) D.fail('VALIDATION','所选位置不在当前 Word 正文内。');
  return merged(raw);
}

function merged(raw) {
  const ranges = raw.map(({start,end}) => ({start,end})).sort((a,b) => a.start - b.start || a.end - b.end);
  const output = [];
  for (const range of ranges) {
    const last = output.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end,range.end);
    else output.push(range);
  }
  if (output.length > RANGE_LIMIT) D.fail('LIMIT','一项归类最多可保存 256 段独立原文。');
  return output;
}

function contains(outer, inner) {
  return inner.every(range => outer.some(parent => parent.start <= range.start && range.end <= parent.end));
}

function byId(record, id) {
  const node = record.annotations.find(item => item.id === id);
  if (!node) D.fail('NOT_FOUND','该归类已变化，请重新选择。');
  return node;
}

function activeParent(record, id) {
  if (id === null || id === undefined) return null;
  const parent = byId(record,id);
  for (let ancestor = parent; ancestor; ancestor = ancestor.parentId ? byId(record,ancestor.parentId) : null) {
    if (ancestor.pending) D.fail('CONFLICT','请先恢复上级归类。');
  }
  if (parent.level >= 4) D.fail('VALIDATION','知识点已是最小归类层级。');
  return parent;
}

function sourceRef(material, block) {
  return { materialId:material.id, materialVersion:material.version, sourceHash:material.hash,
    chapterId:block.chapterId, paragraphIndex:block.paragraphIndex };
}

function selectedBlocks(blocks, ranges) {
  return blocks.filter(block => ranges.some(range => block.start < range.end && range.start < block.end));
}

function excerpt(blocks, ranges) {
  return ranges.flatMap(range => selectedBlocks(blocks,[range]).map(block =>
    block.text.slice(Math.max(0,range.start - block.start),range.end - block.start)
  )).join('\n').trim();
}

function getEntity(state, catalog, level, parent, name, entityId) {
  const candidates = [catalog.domains, catalog.subjects, catalog.topics, catalog.groups, catalog.points][level];
  const constraint = [null, 'fieldId', 'subjectId', 'topicId', 'groupId'][level];
  const candidate = item => !constraint || item[constraint] === parent?.entityId;
  if (entityId !== undefined && entityId !== null) {
    const existing = candidates.find(item => item.id === entityId && candidate(item));
    if (!existing) D.fail('CONFLICT','目录或归属已变化，请重新选择。');
    return existing;
  }
  return candidates.find(item => candidate(item) && nameKey(item.name) === nameKey(name));
}

function ensureEntity(service, state, material, indexed, level, parent, name, entityId, ranges) {
  const catalog = taxonomy(state);
  const existing = getEntity(state,catalog,level,parent,name,entityId);
  if (existing) return existing;
  if (level === 0) D.fail('VALIDATION','请选择目录中的领域。');
  if (level === 1) {
    const {id,name:subjectName} = Subjects.resolve(state,{fieldId:parent.entityId,domain:name});
    return {id,name:subjectName};
  }
  if (level === 2) {
    const subject = catalog.subjects.find(item => item.id === parent.entityId);
    const topicName = Topics.nameFor(state,name);
    if (Object.keys(state.knowledge).length >= 1000) D.fail('LIMIT','主题数量已达上限。');
    const id = D.id('topic');
    state.knowledge[id] = topicName;
    state.system.mapTopicIds = [...new Set([...(state.system.mapTopicIds || []),id])];
    Topics.setAssignment(state,id,{fieldId:subject.fieldId,subjectId:subject.id});
    return {id,name:topicName};
  }
  if (level === 3) {
    const {id} = Manual.saveGroup(service,state,{topic:parent.entityId,title:name});
    return {id,name};
  }
  const group = catalog.groups.find(item => item.id === parent.entityId);
  const text = excerpt(indexed.blocks,ranges);
  const {id} = Manual.savePoint(service,state,{topic:group.topicId,groupId:group.id,title:name,
    conclusion:text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,' ').slice(0,1200).trim(),
  });
  return {id,name};
}

function add(service,state,material,indexed,record,input) {
  const ranges = selection(input.ranges,indexed.blocks);
  const parent = activeParent(record,input.parentId);
  if (parent && !contains(parent.ranges,ranges)) D.fail('OUTSIDE_PARENT','所选原文必须完整位于直接上级的范围内。');
  const level = parent ? parent.level + 1 : 0;
  const name = typeof input.name === 'string' ? input.name.trim().normalize('NFC') : '';
  if ((!name && !input.entityId) || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) {
    D.fail('VALIDATION','请填写有效的归类名称。');
  }
  const entity = ensureEntity(service,state,material,indexed,level,parent,name,input.entityId,ranges);
  const parentId = parent?.id ?? null;
  const existing = record.annotations.find(node => !node.pending && node.level === level &&
    node.parentId === parentId && node.entityId === entity.id);
  if (existing) {
    existing.ranges = merged([...existing.ranges,...ranges]);
    return;
  }
  if (record.annotations.length >= ANNOTATION_LIMIT) D.fail('LIMIT','这份 Word 的归类数量已达上限。');
  record.annotations.push({id:D.id('word-range'), name:entity.name, level, parentId, ranges, pending:false, entityId:entity.id});
}

function detachChildren(record,node,affected,accepted) {
  if (affected.length && accepted !== true) D.fail('IMPACT','请先确认受影响的下级归类。',{
    annotationId:node.id, affected:D.clone(affected),
  });
  for (const child of affected) { child.pending = true; child.parentId = null; }
}

function resize(record,indexed,input) {
  const node = byId(record,input.annotationId);
  const ranges = selection(input.ranges,indexed.blocks);
  if (node.parentId && !contains(byId(record,node.parentId).ranges,ranges)) {
    D.fail('OUTSIDE_PARENT','新的原文范围必须完整位于直接上级的范围内。');
  }
  detachChildren(record,node,record.annotations.filter(child =>
    child.parentId === node.id && !contains(ranges,child.ranges)),input.detach);
  node.ranges = ranges;
}

function remove(record,input) {
  const node = byId(record,input.annotationId);
  detachChildren(record,node,record.annotations.filter(child => child.parentId === node.id),input.detach);
  record.annotations = record.annotations.filter(item => item.id !== node.id);
}

function reparent(service,state,material,indexed,record,input) {
  const node = byId(record,input.annotationId);
  const parent = activeParent(record,input.parentId);
  if ((parent ? parent.level + 1 : 0) !== node.level) D.fail('VALIDATION','请选择原层级的直接上级。');
  if (parent && !contains(parent.ranges,node.ranges)) D.fail('OUTSIDE_PARENT','归类范围必须完整位于新的上级内。');
  const catalog = taxonomy(state);
  const remap = (item, newParent) => {
    const entity = placement(catalog,item,newParent) ||
      ensureEntity(service,state,material,indexed,item.level,newParent,item.name,undefined,item.ranges);
    item.entityId = entity.id;
    item.name = entity.name;
    for (const child of record.annotations.filter(candidate => candidate.parentId === item.id)) remap(child,item);
  };
  remap(node,parent);
  node.parentId = parent?.id ?? null;
  node.pending = false;
}

function finish(record) {
  if (!record.annotations.some(node => !node.pending && node.level === 0)) {
    D.fail('VALIDATION','请先保存至少一处归类。');
  }
  record.complete = true;
}

function saveHistory(record,before,after) {
  const previous = new Map(before.annotations.map(node => [node.id,node]));
  const next = new Map(after.annotations.map(node => [node.id,node]));
  const changed = [...new Set([...previous.keys(),...next.keys()])].filter(id => !D.equal(previous.get(id),next.get(id)));
  if (!changed.length && before.complete === after.complete) return false;
  const patch = (map,complete) => ({
    nodes:changed.map(id => ({id,value:map.get(id) ?? null})), complete,
  });
  record.undo.push({before:patch(previous,before.complete),after:patch(next,after.complete)});
  if (record.undo.length > HISTORY_LIMIT) record.undo.shift();
  record.redo = [];
  return true;
}

function applyHistory(record,operation) {
  const stack = record[operation];
  const entry = stack.pop();
  if (!entry) return false;
  const patch = entry[operation === 'undo' ? 'before' : 'after'];
  const current = new Map(record.annotations.map(node => [node.id,node]));
  for (const {id,value} of patch.nodes) {
    if (value) current.set(id,D.clone(value));
    else current.delete(id);
  }
  record.annotations = [...current.values()];
  record.complete = patch.complete;
  record[operation === 'undo' ? 'redo' : 'undo'].push(entry);
  return true;
}

function syncPointSources(service,state,material,indexed,record,before,after) {
  const ids = new Set([...before,...after].filter(node => node.level === 4).map(node => node.entityId));
  if (!ids.size) return;
  const ownership = record.pointSources ??= {};
  const locatorKey = ref => D.hash([ref.materialId,ref.materialVersion,ref.sourceHash,ref.chapterId,ref.paragraphIndex]);
  for (const point of state.system.manualKnowledge?.points || []) {
    if (!ids.has(point.id)) continue;
    const newRanges = after.filter(node => node.entityId === point.id).flatMap(node => node.ranges);
    const desired = new Map(selectedBlocks(indexed.blocks,newRanges).map(block => {
      const ref = sourceRef(material,block);
      return [locatorKey(ref),ref];
    }));
    const owned = new Set(ownership[point.id] || []);
    const oldSources = Manual.sourceList(point);
    const sources = oldSources.filter(ref => {
      const key = locatorKey(ref);
      return !owned.has(key) || desired.has(key);
    });
    const retained = new Set(sources.map(locatorKey));
    const nextOwned = new Set([...owned].filter(key => retained.has(key)));
    for (const [key,ref] of desired) {
      if (sources.length >= 24) break;
      if (retained.has(key)) continue;
      sources.push(Manual.selectSource(service,state,ref));
      nextOwned.add(key);
    }
    if (nextOwned.size) ownership[point.id] = [...nextOwned];
    else delete ownership[point.id];
    if (D.equal(oldSources,sources)) continue;
    Manual.savePoint(service,state,{id:point.id,expectedVersion:point.version,title:point.title,
      conclusion:point.conclusion, content:{sources}});
  }
}

function change(service,state,input) {
  const material = getMaterial(service,state,input.id);
  const indexed = indexedWord(service,material);
  if (input.materialVersion !== material.version || input.sourceHash !== material.hash ||
      input.layoutHash !== indexed.layoutHash) D.fail('FILE_CHANGED','Word 正文已更新，请重新打开后再归类。');
  if (material.status !== 'indexed' || material.needsRebind || !indexed.blocks.length) {
    D.fail('READ_ONLY','资料索引不可用，请重新绑定或更新后再整理。');
  }
  const previous = currentRecord(state,material,indexed.layoutHash);
  service.assertVersion(previous?.revision || 0,input.expectedRevision);
  const record = previous || {
    materialId:material.id, materialVersion:material.version, sourceHash:material.hash, layoutHash:indexed.layoutHash,
    chapterIds:indexed.sections.map(section => section.id),
    revision:0, complete:false, annotations:[], undo:[], redo:[],
  };
  record.annotations = projectedAnnotations(record,taxonomy(state));
  const before = {annotations:D.clone(record.annotations),complete:record.complete};
  let changed;
  if (input.operation === 'undo' || input.operation === 'redo') changed = applyHistory(record,input.operation);
  else {
    switch (input.operation) {
      case 'add': add(service,state,material,indexed,record,input); break;
      case 'resize': resize(record,indexed,input); break;
      case 'remove': remove(record,input); break;
      case 'reparent': reparent(service,state,material,indexed,record,input); break;
      case 'finish': finish(record); break;
      default: D.fail('VALIDATION','未知的 Word 整理操作。');
    }
    changed = saveHistory(record,before,record);
  }
  if (changed) {
    syncPointSources(service,state,material,indexed,record,before.annotations,record.annotations);
    record.revision++;
    if (!previous) (state.system.wordOrganizers ||= []).push(record);
  }
}

function historicalContext(service,state,material,version,layoutHash) {
  const saved = records(state).findLast(record => record.materialId === material.id &&
    record.materialVersion === version && (!layoutHash || record.layoutHash === layoutHash));
  if (!saved) D.fail('NOT_FOUND','找不到这份 Word 的历史归类。');
  const sections = service.store.getSections(material.id,version);
  if (!sections.length) D.fail('NO_CONTENT','这一版的原文索引已不可用，归类记录仍已保留。');
  const byId = new Map(sections.map(section => [section.id,section]));
  const ordered = saved.chapterIds ? saved.chapterIds.map(id => byId.get(id)).filter(Boolean) : sections;
  const historical = {
    ...material, version, hash:saved.sourceHash,
    chapters:ordered.map(section => ({
      id:section.id, title:section.title, paragraphCount:section.paragraphs?.length || 0,
      ...(section.headingLevel && {headingLevel:section.headingLevel}),
      ...(section.outlinePath && {outlinePath:section.outlinePath}),
      hierarchyKnown:section.hierarchyKnown === true,
    })),
  };
  const indexed = indexedWord(service,historical,ordered);
  if (indexed.layoutHash !== saved.layoutHash) {
    D.fail('FILE_CHANGED','这一版的原文索引与保存时不同，归类记录仍已保留。');
  }
  return context(state,historical,indexed,material.version,true);
}

async function get(service,input) {
  if (input.version !== undefined && (!Number.isSafeInteger(input.version) || input.version < 1) ||
      input.layoutHash !== undefined && !isHash(input.layoutHash)) D.fail('VALIDATION','Word 索引版本无效。');
  const startingState = service.read();
  const initial = getMaterial(service,startingState,input.id);
  if (input.version !== undefined && input.version !== initial.version) {
    return historicalContext(service,startingState,initial,input.version,input.layoutHash);
  }
  await Rich.refresh(service,initial);
  const state = service.read();
  const material = getMaterial(service,state,input.id);
  const indexed = indexedWord(service,material);
  if (input.version !== undefined && input.version !== material.version ||
      input.layoutHash !== undefined && input.layoutHash !== indexed.layoutHash) {
    return historicalContext(service,state,material,input.version ?? material.version,input.layoutHash);
  }
  return context(state,material,indexed);
}

function commands(service) {
  return {
    'material.organizer.get':input => get(service,input),
    'material.organizer.change':input => {
      const {operationKey,...request} = input;
      const requestHash = D.hash(request);
      // Reuse the standard operation journal while keeping its receipt small.
      // Rich chapters and annotation context are read after the transaction.
      const receipt = service.tx('material.organizer.change',state => {
        change(service,state,request);
        return {requestHash};
      },{operationKey,entityId:input.id});
      if (receipt.requestHash !== requestHash) D.fail('OPERATION','此操作键已用于另一处原文归类。');
      const state = service.read();
      const material = getMaterial(service,state,input.id);
      const indexed = indexedWord(service,material);
      if (material.version !== input.materialVersion || material.hash !== input.sourceHash ||
          indexed.layoutHash !== input.layoutHash) D.fail('FILE_CHANGED','Word 正文已更新，请重新打开后再归类。');
      return context(state,material,indexed);
    },
  };
}

function validateStored(state) {
  const saved = state.system?.wordOrganizers;
  if (saved === undefined) return;
  const invalid = () => D.fail('INTEGRITY','备份中的 Word 原文归类无效。');
  const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(id);
  const keys = new Set();

  function validNode(node) {
    return node && validId(node.id) && validId(node.entityId) && typeof node.name === 'string' &&
      !!node.name.trim() && node.name.length <= 120 && Number.isInteger(node.level) &&
      node.level >= 0 && node.level <= 4 && (node.parentId === null || validId(node.parentId)) &&
      typeof node.pending === 'boolean' && (!node.pending || node.parentId === null) &&
      Array.isArray(node.ranges) && node.ranges.length > 0 && node.ranges.length <= RANGE_LIMIT &&
      node.ranges.every((range,index) => range && Number.isSafeInteger(range.start) && Number.isSafeInteger(range.end) &&
        range.start >= 0 && range.start < range.end && (!index || node.ranges[index-1].end < range.start));
  }

  function validPatch(patch) {
    return patch && typeof patch.complete === 'boolean' && Array.isArray(patch.nodes) &&
      patch.nodes.length <= ANNOTATION_LIMIT && new Set(patch.nodes.map(item => item?.id)).size === patch.nodes.length &&
      patch.nodes.every(item => item && validId(item.id) &&
        (item.value === null || validNode(item.value) && item.value.id === item.id));
  }

  if (!Array.isArray(saved)) invalid();
  for (const record of saved) {
    if (!record || !validId(record.materialId) || !Number.isSafeInteger(record.materialVersion) || record.materialVersion < 1 ||
        !isHash(record.sourceHash) || !isHash(record.layoutHash) || !Number.isSafeInteger(record.revision) || record.revision < 1 ||
        typeof record.complete !== 'boolean' || !Array.isArray(record.annotations) || record.annotations.length > ANNOTATION_LIMIT ||
        !record.annotations.every(validNode)) invalid();
    if (record.chapterIds !== undefined && (!Array.isArray(record.chapterIds) ||
      record.chapterIds.some(id => !validId(id)) || new Set(record.chapterIds).size !== record.chapterIds.length)) invalid();
    const key = D.hash([record.materialId,record.materialVersion,record.sourceHash,record.layoutHash]);
    if (keys.has(key)) invalid();
    keys.add(key);
    const nodes = new Map(record.annotations.map(node => [node.id,node]));
    if (nodes.size !== record.annotations.length) invalid();
    for (const node of nodes.values()) {
      if (node.pending || node.level === 0 && node.parentId === null) continue;
      const parent = nodes.get(node.parentId);
      if (!parent || parent.level !== node.level - 1 || !contains(parent.ranges,node.ranges)) invalid();
    }
    for (const stack of [record.undo,record.redo]) {
      if (!Array.isArray(stack) || stack.length > HISTORY_LIMIT ||
          !stack.every(entry => entry && validPatch(entry.before) && validPatch(entry.after))) invalid();
    }
    if (record.pointSources !== undefined && (!record.pointSources || typeof record.pointSources !== 'object' ||
        Array.isArray(record.pointSources) || Object.entries(record.pointSources).some(([id,refs]) => !validId(id) ||
          !Array.isArray(refs) || refs.length > 24 || new Set(refs).size !== refs.length || !refs.every(isHash)))) invalid();
  }
}

module.exports = { commands, validateStored };
