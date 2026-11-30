import {moduleTreeLabel, treeLabel} from './galaxy-tree-labels.js';
import {relationExplanation} from './relation-copy.js';
import {APP_NAME} from './config.js';

const GOLD = '#FFD700';
const PALETTE = ['#00bcd4', '#9c27b0', '#4caf50', '#ff9800', '#f44336', '#2196f3', '#e91e63', '#607d8b'];
const CORE_IMPORTANCE = [9, 9, 10, 9, 7, 9, 9, 7];
const SATELLITE_IMPORTANCE = [7, 7, 8, 8, 8, 9];
const POINT_IMPORTANCE = [4, 5, 6, 6, 7, 7, 7, 7, 8, 8];
const CENTER_ID = 'reference:origin';
const topicId = (topic) => `topic:${topic}`;
export const referenceGroupId = (topic, group) => `module:${JSON.stringify([topic, group])}`;
export const referencePointId = (id) => `point:${id}`;

const normalized = (value) => String(value ?? '').normalize('NFKC').replace(/\s/g, '').toLowerCase();

function mosTopicId(topics, names) {
  const ids = [...topics.keys()];
  return ids.find((id) => normalized(names[id]).startsWith('mos器件'));
}

function importanceFor(id, values) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return values[(hash >>> 0) % values.length];
}

export function referenceBodies({nodes, topicNames, level, scopeName}) {
  if (!nodes.length) return [];
  const topics = new Map();
  for (const node of nodes) {
    if (!topics.has(node.topic)) topics.set(node.topic, new Map());
    const groups = topics.get(node.topic);
    if (!groups.has(node.group)) groups.set(node.group, []);
    groups.get(node.group).push(node);
  }

  const overview = level === 'topics';
  const field = scopeName || nodes[0].domain || APP_NAME;
  const goldTopic = overview && field === '半导体' ? mosTopicId(topics, topicNames) : undefined;
  const bodies = [{
    id: CENTER_ID, name: field, type: 'blackhole', color: GOLD,
    importance: 10, field, description: `${nodes.length} 个知识点`,
    kind: 'scope', topic: overview ? null : nodes[0].topic,
    group: level === 'nodes' ? nodes[0].group : undefined, parentId: null, canOpen: false,
    labelKind: level === 'nodes' ? 'group' : 'topic',
  }];

  let topicIndex = 0;
  let groupIndex = 0;
  for (const [topic, groups] of topics) {
    const id = topicId(topic);
    const name = topicNames[topic] || topic;
    const isGold = goldTopic !== undefined && topic === goldTopic;
    const color = isGold ? GOLD : PALETTE[topicIndex % PALETTE.length];
    if (overview) {
      const count = [...groups.values()].reduce((sum, notes) => sum + notes.length, 0);
      bodies.push({id, name, type: 'galaxy-core', kind: 'topic', topic, field, color, parentId: CENTER_ID,
        importance: isGold ? 10 : CORE_IMPORTANCE[topicIndex % CORE_IMPORTANCE.length],
        description: `${[...groups.keys()].filter(Boolean).length} 个分组 · ${count} 个知识点`});
      if (!isGold) topicIndex++;
    }
    for (const [group, notes] of groups) {
      const chapterId = referenceGroupId(topic, group);
      const topicDetail = level === 'modules';
      const groupColor = topicDetail ? PALETTE[groupIndex++ % PALETTE.length] : color;
      if (group && level !== 'nodes') {
        bodies.push({id: chapterId, name: moduleTreeLabel(notes, group), type: topicDetail ? 'galaxy-core' : 'satellite',
          kind: 'group', topic, group, field: name, color: groupColor, parentId: overview ? id : CENTER_ID,
          importance: importanceFor(chapterId, SATELLITE_IMPORTANCE), description: `${notes.length} 个知识点`});
      }
      for (const note of notes) {
        const id = referencePointId(note.id);
        bodies.push({id, name: treeLabel(note), type: topicDetail ? 'satellite' : 'asteroid', kind: 'point',
          topic, group, nodeId: note.id, materialId: note.materialId, field: name, color: groupColor,
          parentId: level === 'nodes' ? CENTER_ID : group ? chapterId : overview ? topicId(topic) : CENTER_ID,
          importance: importanceFor(id, POINT_IMPORTANCE),
          description: note.conclusion || '暂无描述'});
      }
    }
  }
  return bodies;
}

export function referenceStarships(items, relations = [], relationTypes = {}) {
  const points = new Map(items.filter(item => item.kind === 'point').map(item => [item.nodeId, item]));
  const ships = [];
  for (const relation of relations) {
    const source = points.get(relation.source);
    const target = points.get(relation.target);
    if (relation.status !== 'confirmed' || !source || !target || source === target) continue;
    const relationType = relationTypes[relation.type] || '知识关联';
    ships.push({id: `starship:${relation.id}`, kind: 'starship', type: 'starship', relationId: relation.id,
      name: `${source.name} ${relation.directed ? '→' : '↔'} ${target.name}`,
      field: source.field === target.field ? source.field : `${source.field} · ${target.field}`,
      description: relationExplanation(relation), relationType, directed: relation.directed,
      sourceId: source.id, targetId: target.id, sourceName: source.name, targetName: target.name, canOpen: true});
  }
  return ships;
}
