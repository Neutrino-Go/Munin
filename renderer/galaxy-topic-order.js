// Keep the same storage key and topic parent IDs so saved topic orders still apply.
const storageKey = 'zhifu.beta.galaxy.topicOrder.v1';

export function readGalaxyTreeOrder() {
  try {
    const order = JSON.parse(localStorage.getItem(storageKey));
    return order && typeof order === 'object' && !Array.isArray(order) ? order : {};
  } catch {
    return {};
  }
}

export const topicParentOrderKey = (fieldId, domain) => JSON.stringify([fieldId, domain]);
export const groupOrderKey = topic => JSON.stringify(['groups', topic]);
export const pointOrderKey = (topic, group) => JSON.stringify(['points', topic, group]);
export const pointChildrenOrderKey = (topic, parentId) => JSON.stringify(['child-points', topic, parentId]);
export const directoryGroupOrderId = ({ambiguous,record,title}) => ambiguous && record ? 'saved:' + record.id : title;

export function orderGalaxyTreeItems(items, orderIds, getId = item => item.id) {
  if (!Array.isArray(orderIds)) return items;
  const rank = new Map(orderIds.map((id, index) => [id, index]));
  return [...items].sort((a, b) => (rank.get(getId(a)) ?? orderIds.length) - (rank.get(getId(b)) ?? orderIds.length));
}

export function saveGalaxyTreeOrder(parentKey, ids) {
  const order = readGalaxyTreeOrder();
  try {
    localStorage.setItem(storageKey, JSON.stringify({...order, [parentKey]: ids}));
  } catch {
    throw new Error('无法保存知识地图顺序。');
  }
}
