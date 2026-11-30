const handleSelector = '[data-tree-subject-handle]';
const rowSelector = '.galaxy-tree-row, .manual-knowledge-select, '+handleSelector;
const itemSelector = '[data-tree-order-id]';
const parentSelector = '[data-tree-order-parent]';
const pointSelector = '.galaxy-tree-leaf-item';
const groupSelector = '[data-tree-group]';
const topicSelector = '[data-tree-topic]';
const siblingsOf = parent => [...parent.children].filter(child => child.matches(itemSelector));
const headerOf = item => item.matches('details, li') ? item.firstElementChild : item;

function rowItem(row) {
  const item = row?.closest(itemSelector);
  if (item?.hasAttribute('data-tree-subject') && !row.matches(handleSelector)) return null;
  return item?.parentElement?.matches(parentSelector) && headerOf(item).contains(row) ? item : null;
}

export function bindGalaxyTreeDrag(root, {canMove, onReorder, onMovePoint, onError}) {
  let active = null;
  let suppressClick = null;
  let movingPoint = false;
  let savingOrder = false;

  function showTarget(item, side, group = null) {
    if (active.target?.item === item && active.target?.side === side) return;
    if (active.target) active.target.item.classList.remove('is-tree-drop-' + active.target.side);
    active.target = item ? {item, side, group} : null;
    if (item) item.classList.add('is-tree-drop-' + side);
  }

  function updateTarget() {
    const {parent, item, point, x, y, scroller} = active;
    const viewport = scroller.getBoundingClientRect();
    if (x < viewport.left || x > viewport.right || y < viewport.top || y > viewport.bottom) {
      showTarget(null);
      return;
    }
    // Pointer capture keeps the drag alive, so the event target isn't the row under the cursor.
    const hit = document.elementFromPoint(x, y);
    const hitItem = hit?.closest(itemSelector);
    if (point && hitItem) {
      const group = hitItem.closest(groupSelector);
      if (group && group !== point.group && group.closest(topicSelector) === point.topic) {
        if (group.hasAttribute('data-tree-local-group')) {
          showTarget(null);
        } else if (hitItem === group && headerOf(group).contains(hit)) {
          showTarget(group, 'group', group);
        } else if (hitItem.matches(pointSelector) && hitItem.parentElement.parentElement === group) {
          const row = hitItem.getBoundingClientRect();
          showTarget(hitItem, y < row.top + row.height / 2 ? 'before' : 'after', group);
        } else {
          showTarget(null);
        }
        return;
      }
    }
    const bounds = parent.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) {
      showTarget(null);
      return;
    }
    if ((hitItem && hitItem.parentElement !== parent) || (!hitItem && hit?.closest(rowSelector))) {
      showTarget(null);
      return;
    }
    const siblings = siblingsOf(parent);
    const source = siblings.indexOf(item);
    let slot = siblings.length;
    let after = null;
    for (const [index, sibling] of siblings.entries()) {
      const row = headerOf(sibling).getBoundingClientRect();
      if (y < row.top) { slot = index; break; }
      if (y <= row.bottom) {
        const midpoint = row.top + row.height / 2;
        if (y < midpoint || (y === midpoint && index < source)) slot = index;
        else { slot = index + 1; after = sibling; }
        break;
      }
      // Descendants of expanded rows are outside this sibling list.
      if (y < sibling.getBoundingClientRect().bottom) { showTarget(null); return; }
    }
    if (slot === source || slot === source + 1) showTarget(null);
    else if (after) showTarget(after, 'after');
    else if (slot === siblings.length) showTarget(siblings.at(-1), 'after');
    else showTarget(siblings[slot], 'before');
  }

  function scrollDrag() {
    if (!active?.dragging) return;
    active.frame = 0;
    const {scroller, x, y, button} = active;
    if (!root.contains(button)) { finish(false); return; }
    const {left, right, top, bottom} = scroller.getBoundingClientRect();
    const edge = Math.min(32, (bottom - top) / 4);
    if (edge <= 0 || x < left || x > right || y < top || y > bottom) return;
    const delta = y < top + edge ? y - top - edge : y > bottom - edge ? y - bottom + edge : 0;
    if (!delta) return;
    const previous = scroller.scrollTop;
    scroller.scrollTop += Math.sign(delta) * Math.ceil(Math.abs(delta) / edge * 9);
    if (scroller.scrollTop !== previous) {
      updateTarget();
      active.frame = requestAnimationFrame(scrollDrag);
    }
  }

  function commit(item, target, side) {
    const parent = item.parentElement;
    if (item === target || parent !== target?.parentElement || !parent?.matches(parentSelector)) return;
    const siblings = siblingsOf(parent);
    const source = siblings.indexOf(item), destination = siblings.indexOf(target);
    if (source < 0 || destination < 0) return;
    const position = destination + Number(side === 'after') - Number(source < destination);
    if (position === source) return;
    const ids = siblings.map(sibling => sibling.dataset.treeOrderId);
    const [id] = ids.splice(source, 1);
    ids.splice(position, 0, id);
    function applyOrder(accepted) {
      if (accepted === false || !root.contains(item) || !root.contains(target) || item.parentElement !== parent || target.parentElement !== parent) return;
      const reference = side === 'after' ? target.nextSibling : target;
      if (parent.moveBefore) parent.moveBefore(item, reference);
      else {
        const focused = item.contains(document.activeElement) ? document.activeElement : null;
        parent.insertBefore(item, reference);
        focused?.focus({preventScroll:true});
      }
    }
    try {
      const result = onReorder(parent.dataset.treeOrderParent, ids, id);
      if (result && typeof result.then === 'function') {
        savingOrder = true;
        void result.then(applyOrder).catch(onError).finally(() => { savingOrder = false; });
      } else applyOrder(result);
    } catch (error) {
      onError(error);
    }
  }

  async function movePoint(item, point, target) {
    movingPoint = true;
    try {
      const onHeader = target.side === 'group';
      await onMovePoint({
        topic: point.topic.dataset.treeTopic, nodeId: item.dataset.treeOrderId,
        fromGroup: point.group.dataset.treeGroup, toGroup: target.group.dataset.treeGroup,
        targetId: onHeader ? null : target.item.dataset.treeOrderId,
        side: onHeader ? 'after' : target.side,
      });
    } catch (error) {
      onError(error);
    } finally {
      movingPoint = false;
    }
  }

  function finish(drop) {
    if (!active) return;
    const {button, pointerId, item, point, scroller, dragging, target, frame, x, y} = active;
    showTarget(null);
    active = null;
    cancelAnimationFrame(frame);
    item.classList.remove('is-tree-dragging');
    scroller.classList.remove('is-reordering-tree');
    if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
    if (!dragging) return;
    suppressClick = {x, y};
    if (!drop || !target || !root.contains(button) || !canMove()) return;
    if (target.group) void movePoint(item, point, target);
    else commit(item, target.item, target.side);
  }

  root.addEventListener('pointerdown', event => {
    suppressClick = null;
    if (event.button !== 0 || event.pointerType !== 'mouse' || movingPoint || savingOrder || !canMove()) return;
    const button = event.target.closest(rowSelector);
    const item = rowItem(button);
    const scroller = item?.closest('.galaxy-tree-scroll') || (item?.closest('.manual-knowledge-tree') ? root : null);
    if (!scroller) return;
    const group = typeof onMovePoint === 'function' && item.matches(pointSelector) && !item.hasAttribute('data-tree-local-point') ? item.closest(groupSelector) : null;
    const topic = group?.closest(topicSelector);
    const point = topic && [...group.parentElement.children].some(sibling => sibling !== group && sibling.matches(groupSelector))
      ? {group, topic} : null;
    if (!point && siblingsOf(item.parentElement).length < 2) return;
    finish(false);
    active = {button, item, point, scroller, parent: item.parentElement, pointerId: event.pointerId,
      startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
      dragging: false, target: null, frame: 0};
  });

  window.addEventListener('pointermove', event => {
    if (!active || event.pointerId !== active.pointerId) return;
    if (!(event.buttons & 1) || !root.contains(active.button)) { finish(false); return; }
    active.x = event.clientX;
    active.y = event.clientY;
    if (!active.dragging) {
      const distance = Math.abs(active.y - active.startY);
      if (distance < 7 || distance < Math.abs(active.x - active.startX)) return;
      if (event.isTrusted) active.button.setPointerCapture(active.pointerId);
      active.dragging = true;
      active.item.classList.add('is-tree-dragging');
      active.scroller.classList.add('is-reordering-tree');
    }
    event.preventDefault();
    updateTarget();
    if (!active.frame) active.frame = requestAnimationFrame(scrollDrag);
  });

  window.addEventListener('pointerup', event => {
    if (!active || event.pointerId !== active.pointerId || event.button !== 0) return;
    if (active.dragging) {
      active.x = event.clientX;
      active.y = event.clientY;
      updateTarget();
    }
    finish(true);
  });
  window.addEventListener('pointercancel', event => { if (event.pointerId === active?.pointerId) finish(false); });
  window.addEventListener('blur', () => finish(false));
  root.addEventListener('lostpointercapture', event => { if (event.pointerId === active?.pointerId) finish(false); });

  root.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    const {x, y} = suppressClick;
    suppressClick = null;
    if (Math.hypot(event.clientX - x, event.clientY - y) > 12) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, {capture: true});

  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && active?.dragging) {
      event.preventDefault();
      finish(false);
      return;
    }
    if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || movingPoint || savingOrder || !canMove()) return;
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    const item = rowItem(event.target.closest(rowSelector));
    if (!step || !item) return;
    event.preventDefault();
    const siblings = siblingsOf(item.parentElement);
    const target = siblings[siblings.indexOf(item) + step];
    commit(item, target, step < 0 ? 'before' : 'after');
  });
}
