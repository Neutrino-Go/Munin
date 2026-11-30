import {referenceGroupId, referencePointId} from './galaxy-reference-data.js';
import {moduleTreeLabel, treeLabel} from './galaxy-tree-labels.js';
import {topicScopeIdentity, scopeBreadcrumb, subjectForScope} from './sync-review-scope.js';

const rootId = 'hierarchy:all';
const pendingId = 'unclassified';
const gold = '#ffd700';
const colors = ['#00bcd4','#9c27b0','#4caf50','#ff9800','#f44336','#2196f3','#e91e63','#607d8b'];
const levels = [
  {kind:'scope', name:'知识星系群', render:'blackhole', radius:0},
  {kind:'field', name:'星系', render:'galaxy-core', radius:200, open:'进入星系'},
  {kind:'subject', name:'行星系统', render:'galaxy-core', radius:143, open:'进入行星系统'},
  {kind:'topic', name:'星球', render:'galaxy-core', radius:220, open:'查看主题'},
  {kind:'group', name:'卫星', render:'satellite', radius:70, open:'查看分组'},
  {kind:'point', name:'小行星', render:'asteroid', radius:28, open:'查看详情'},
];

const fieldIdFor = id => id === 'unknown' ? pendingId : id;
const fieldKey = id => `hierarchy:field:${fieldIdFor(id)}`;
const subjectKey = (field, domain, subject) => subject?.id&&!subject.legacyName ?
  `hierarchy:subject:${subject.id}` : `hierarchy:subject:${JSON.stringify([fieldIdFor(field), subject?.legacyName||domain])}`;
const topicKey = topic => `topic:${topic}`;
const fieldRoute = fieldId => ({name:'map', view:'domain', fieldId});
const subjectRoute = (fieldId, domain, subjectId) => ({...fieldRoute(fieldId), domain, ...(subjectId&&{subjectId})});

function routeField(state, route) {
  return fieldIdFor(route.fieldId || scopeBreadcrumb(state,route).find(part => part.kind === 'field')?.key);
}

function scopeDepth(route) {
  if (route.group && route.topic) return 4;
  if (route.topic) return 3;
  if (route.domain||route.subjectId) return 2;
  if (route.fieldId) return 1;
  return 0;
}

export function hierarchyType(route) { return levels[scopeDepth(route)].name; }

export const hierarchyLegend = [
  ['知识星系群','全部知识'],['星系','领域'],['行星系统','学科'],['星球','主题'],
  ['卫星','章节或分组'],['小行星','知识点'],['星舰','知识关联'],
];

export function hierarchyTargetId(state, route) {
  if (route.nodeId) return referencePointId(route.nodeId);
  if (route.topic) return route.group ? referenceGroupId(route.topic, route.group) : topicKey(route.topic);
  if (route.domain||route.subjectId) {
    const field=routeField(state,route);
    const subject=subjectForScope(state,{...route,fieldId:field});
    return subjectKey(subject?.fieldId||field,subject?.name||route.domain,subject);
  }
  if (route.fieldId) return fieldKey(route.fieldId);
  return rootId;
}

export function hierarchyParentRoute(state, route) {
  if (route.group && route.topic) return {name:'map', topic:route.topic, ...(route.materialId && {materialId:route.materialId})};
  if (route.topic) {
    const {fieldId, domain, subjectId, pending} = topicScopeIdentity(state,route.topic);
    if (pending) return fieldRoute(fieldId||pendingId);
    if (fieldId) return domain ? subjectRoute(fieldId,domain,subjectId) : fieldRoute(fieldId);
  }
  if (route.domain||route.subjectId) {
    const field = routeField(state,route);
    if (field) return fieldRoute(field);
  }
  return scopeDepth(route) ? {name:'map'} : null;
}

export function hierarchyTitle(state, route) {
  if (route.group && route.topic) return moduleTreeLabel(state.galaxy?.nodes?.filter(node => node.topic === route.topic),route.group);
  return scopeBreadcrumb(state,route).filter(item => item.kind !== 'page').at(-1)?.label || '全部知识';
}

function importanceFor(id, base, spread) {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return base + ((hash >>> 0) % spread);
}

function fieldColor(state, id, index) {
  const color = state.galaxy?.fields?.find(field => field.id === id)?.color;
  return /^#[0-9a-f]{6}$/i.test(color ?? '') ? color : colors[index % colors.length];
}

export function hierarchyConfig(state, route, topicIds, nodes, catalogNodes = nodes) {
  const depth = scopeDepth(route);
  const selectedId = hierarchyTargetId(state,{...route,nodeId:undefined});
  const scopeName = hierarchyTitle(state,route);
  const serializedKey = JSON.stringify(['hierarchy-v1',selectedId,route.materialId ?? '',
    ...(route.groupId||route.groupKind?[route.groupId??'',route.groupKind??'']:[])]);
  let key = serializedKey;
  if (key.length > 200) {
    let hash = 14695981039346656037n;
    for (const char of key) hash = BigInt.asUintN(64,(hash ^ BigInt(char.codePointAt(0))) * 1099511628211n);
    key = `hierarchy-v1:${hash.toString(16)}`;
  }
  const all = new Map();
  const byTopic = new Map();
  for (const node of catalogNodes) {
    if (!byTopic.has(node.topic)) byTopic.set(node.topic,new Map());
    const byGroup = byTopic.get(node.topic);
    if (!byGroup.has(node.group)) byGroup.set(node.group,[]);
    byGroup.get(node.group).push(node);
  }
  const nodeIds = new Set(nodes.map(node => node.id));
  const colorIndexes = new Map();

  function add(id, name, level, parent, extras = {}) {
    if (all.has(id)) return all.get(id);
    const item = {id,name,level,parent,children:[],...extras};
    all.set(id,item);
    parent?.children.push(item);
    return item;
  }

  const root = add(rootId,'全部知识',0,null,{color:gold});
  const ensureField = id => add(fieldKey(id),id === pendingId ? '归属待确认' : state.galaxy?.fields?.find(field => field.id === id)?.name || id,1,root,{
    color:fieldColor(state,id,root.children.length), scopeRoute:fieldRoute(id),
  });
  const subjects=state.galaxy?.subjects||[],subjectsById=new Map(subjects.map(subject=>[subject.id,subject]));
  const ensureSubject = (field,domain,subjectId) => {
    const subject=subjectsById.get(subjectId)||subjects.find(item=>item.fieldId===field&&item.name===domain);
    return add(subjectKey(field,domain,subject),domain,2,field ? ensureField(field) : root,{
      color:gold, scopeRoute:subjectRoute(field,domain,subject?.id),
    });
  };

  for (const topic of topicIds) {
    const {fieldId,domain,subjectId,pending} = topicScopeIdentity(state,topic);
    const parent = domain && !pending ? ensureSubject(fieldId,domain,subjectId) : fieldId ? ensureField(fieldId) : root;
    const index = colorIndexes.get(parent.id) ?? 0;
    colorIndexes.set(parent.id,index+1);
    const name = treeLabel(state.knowledge?.[topic] || topic,'topic');
    const color = /^MOS器件/i.test(name.replace(/\s/g,'')) && domain === '半导体' ? gold : colors[index % colors.length];
    const topicBody = add(topicKey(topic),name,3,parent,{topic,color});
    for (const [group,groupNodes] of byTopic.get(topic) || []) {
      const item = group?add(referenceGroupId(topic,group),moduleTreeLabel(groupNodes,group),4,topicBody,{color,topic,group}):topicBody;
      for (const node of groupNodes) if (nodeIds.has(node.id)) {
        add(referencePointId(node.id),treeLabel(node),5,item,{color,topic,group,point:node});
      }
    }
  }

  const selectedSubject=subjectForScope(state,route);
  const anchor = all.get(selectedId) || (depth === 1 ? ensureField(fieldIdFor(route.fieldId)) : depth === 2 ? ensureSubject(selectedSubject?.fieldId||routeField(state,route),selectedSubject?.name||route.domain,selectedSubject?.id) :
    add(selectedId,scopeName,depth,null,{color:depth === 3 || depth === 4 ? colors[0] : gold,topic:route.topic,group:route.group}));
  const bodies = [];
  function flatten(item, parents = []) {
    const level = levels[item.level];
    const centered = item === anchor;
    const point = item.point;
    const type = centered && item.level <= 2 ? 'blackhole' : level.render;
    const importance = centered ? 10 : item.level === 5 ? importanceFor(item.id,4,5) : importanceFor(item.id,7,4);
    const childType = levels[item.level + 1]?.name ?? '';
    const description = point?.conclusion || (item.children.length ? `${item.children.length} 个${childType}` : '暂无下级天体');
    bodies.push({
      id:item.id, name:item.name, kind:level.kind, type, color:item.color, importance,
      topic:item.topic, group:item.group, nodeId:point?.id, materialId:point?.materialId,
      field:item.parent?.name ?? '全部知识', description,
      parentId:centered ? null : item.parent?.id,
      hierarchyParents:parents, hierarchyDepth:item.level,
      hierarchyFilter:level.name, scopeLabel:level.name, openLabel:level.open, scopeRoute:item.scopeRoute,
      anchored:centered, canOpen:!centered, hierarchyRadius:centered ? 0 : level.radius,
      labelKind:item.level <= depth + 1 ? 'topic' : item.level === 5 ? 'point' : 'group',
    });
    item.children.forEach(child => flatten(child,[...parents,item.id]));
  }
  flatten(anchor);
  return {key,level:['fields','subjects','topics','modules','nodes'][depth],scopeName:anchor.name,
    scopeType:levels[depth].name,scopeDepth:depth,rootId:anchor.id,bodies};
}
