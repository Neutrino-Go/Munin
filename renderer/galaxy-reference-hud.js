const types = [
  ['blackhole', '中心黑洞', '黑洞'],
  ['galaxy-core', '星系核心', '星系核心'],
  ['satellite', '卫星', '卫星'],
  ['asteroid', '小行星', '小行星'],
  ['starship', '星舰', '星舰'],
];
const typeLabels = new Map(types.map(([type, label]) => [type, label]));
typeLabels.set('comet', '彗星');
const hierarchyTypes = [
  ['blackhole','知识星系群'],['galaxy-core','星系','field'],['galaxy-core','行星系统','system'],
  ['galaxy-core','星球'],['satellite','卫星'],['asteroid','小行星'],['starship','星舰'],
];
const speeds = [0, 0.25, 1, 2, 5, 10];
const cruiseGears = [1, 2, 3];
const modes = [['free', '自由'], ['top', '俯视'], ['side', '侧面']];
const searchIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/></svg>';
const fullscreenIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>';
const filterIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16l-6 7v5l-4 2v-7z"/></svg>';

const markup = hierarchy => `
  <div class="ref-top-center">
    <div class="ref-title">KNOWLEDGE COSMOS</div>
    <div class="ref-clock"></div>
  </div>
  <div class="ref-top-right">
    <div class="ref-tools" role="group" aria-label="星系工具">
      <button type="button" class="ref-tool-button" data-ref="search" aria-label="搜索天体" aria-expanded="false" title="搜索天体">${searchIcon}</button>
      <button type="button" class="ref-tool-button" data-ref="fullscreen" aria-label="切换全屏" title="切换全屏" hidden>${fullscreenIcon}</button>
      <button type="button" class="ref-tool-button ref-filter-button" data-ref="filter" aria-label="类型过滤" aria-expanded="false" title="类型过滤">${filterIcon}</button>
    </div>
    <div class="ref-search-box ref-panel" role="search" aria-label="星系搜索" hidden>
      <input class="ref-search-input" type="text" placeholder="搜索天体..." aria-label="搜索天体" autocomplete="off">
      <div class="ref-search-results" hidden></div>
    </div>
    <div class="ref-filter-panel ref-panel" hidden>
      <div class="ref-filter-title">类型过滤</div>
      ${(hierarchy ? hierarchyTypes : types.map(([type, , label]) => [type,label])).map(([type,label,marker]) => `<label class="ref-filter-option">
          <input type="checkbox" class="ref-filter-checkbox" value="${hierarchy ? label : type}" checked>
          <span class="ref-filter-check" aria-hidden="true"></span>
          <span class="ref-filter-marker" aria-hidden="true"><span class="ref-filter-dot ${type}${marker ? ' '+marker : ''}"></span></span>
          <span class="ref-filter-label">${label}</span>
        </label>`).join('')}
    </div>
  </div>
  <div class="ref-left-rail">
    <div class="ref-top-left">
      <div class="ref-distance-label">DISTANCE FROM CENTER</div><div class="ref-distance">0.0 AU</div>
    </div>
    <div class="ref-info-slot">
      <aside class="ref-info-panel ref-panel" aria-label="天体详情" aria-hidden="true" inert>
        <header class="ref-info-header"><h3 class="ref-info-name"></h3><button type="button" class="ref-close" data-ref="close" aria-label="关闭天体详情">×</button></header>
        <div class="ref-info-body" role="region" aria-label="天体详情内容" tabindex="0">
          <div class="ref-info-section"><div class="ref-info-label">类型</div><div class="ref-info-type ref-info-value"></div></div>
          <div class="ref-info-section"><div class="ref-info-label">所属领域</div><div class="ref-info-field ref-info-value"></div></div>
          <div class="ref-info-section"><div class="ref-info-label">轨道半径</div><div class="ref-info-radius ref-info-value"></div></div>
          <div class="ref-info-section"><div class="ref-info-label">描述</div><div class="ref-info-description"></div></div>
          <div class="ref-info-section"><div class="ref-info-label">关联节点</div><div class="ref-related"></div></div>
        </div>
        <div class="ref-info-actions">
          <button type="button" class="ref-open" data-ref="open" hidden>查看知识</button>
          <button type="button" class="ref-return-relation" data-ref="return-relation" hidden>返回关联</button>
        </div>
      </aside>
    </div>
    <div class="ref-speed-stack">
      <div class="ref-cruise-picker">
        <button type="button" class="ref-speed-trigger ref-cruise-trigger" data-ref="cruise" aria-label="星舰巡航，当前 1档" aria-expanded="false">星舰巡航 1档</button>
        <div class="ref-speed-menu ref-cruise-menu ref-panel" role="group" aria-label="选择星舰巡航档位" hidden>
          ${cruiseGears.map(gear => `<button type="button" class="ref-speed${gear === 1 ? ' active' : ''}" data-gear="${gear}" aria-pressed="${gear === 1}">${gear}档</button>`).join('')}
        </div>
      </div>
      <div class="ref-speed-picker">
        <button type="button" class="ref-speed-trigger" data-ref="speed" aria-label="公转速度，当前 1×" aria-expanded="false" title="公转速度">1×</button>
        <div class="ref-speed-menu ref-base-menu ref-panel" role="group" aria-label="选择公转速度" hidden>
          ${speeds.map(speed => `<button type="button" class="ref-speed${speed === 1 ? ' active' : ''}" data-speed="${speed}" aria-pressed="${speed === 1}"${speed === 0 ? ' aria-label="0× 暂停" title="暂停"' : ''}>${speed}×</button>`).join('')}
        </div>
      </div>
    </div>
  </div>
  <div class="ref-bottom-right">
    <div class="ref-views">${modes.map(([id, label]) => `<button type="button" class="ref-view${id === 'free' ? ' active' : ''}" data-view="${id}" aria-pressed="${id === 'free'}">${label}</button>`).join('')}</div>
    <div class="ref-mouse-hint">左键点选／拖动旋转 · 右键拖动平移 · 滚轮缩放</div>
  </div>
  <div class="ref-tooltip" hidden role="tooltip"></div>`;

const write = (element, value) => {
  if (element.textContent !== value) element.textContent = value;
};
const setActive = (element, state) => {
  element.classList.toggle('active', state);
  element.setAttribute('aria-pressed', String(state));
};
const searchText = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase();
const pad = value => String(value).padStart(2, '0');

function formatLocalTime(date) {
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('.');
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join(':');
  const offset = -date.getTimezoneOffset();
  const minutes = Math.abs(offset);
  const zone = offset === 0 ? 'UTC' : `UTC${offset > 0 ? '+' : '-'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  return `${day} ${time} ${zone}`;
}

// Adapter events carry real knowledge items. A speed of zero pauses simulation.
export function mountReferenceHud(stage, options = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'reference-galaxy-hud';
  overlay.innerHTML = markup(options.hierarchy);
  stage.append(overlay);
  const query = selector => overlay.querySelector(selector);
  query('[data-ref="fullscreen"]').hidden = !options.onFullscreen;
  const input = query('.ref-search-input');
  const results = query('.ref-search-results');
  const info = query('.ref-info-panel');
  const infoName = query('.ref-info-name');
  const infoBody = query('.ref-info-body');
  const infoType = query('.ref-info-type');
  const infoField = query('.ref-info-field');
  const infoRadius = query('.ref-info-radius');
  const infoDescription = query('.ref-info-description');
  const related = query('.ref-related');
  const open = query('.ref-open');
  const returnRelation = query('.ref-return-relation');
  const filterPanel = query('.ref-filter-panel');
  const filters = [...overlay.querySelectorAll('.ref-filter-checkbox')];
  const speedButtons = [...overlay.querySelectorAll('[data-speed]')];
  const gearButtons = [...overlay.querySelectorAll('[data-gear]')];
  const speedTrigger = query('[data-ref="speed"]');
  const cruiseTrigger = query('[data-ref="cruise"]');
  query('.ref-cruise-picker').hidden = typeof options.onCruise !== 'function';
  const viewButtons = [...overlay.querySelectorAll('.ref-view')];
  const popups = {
    search: {button: query('[data-ref="search"]'), panel: query('.ref-search-box')},
    filter: {button: query('[data-ref="filter"]'), panel: filterPanel},
    speed: {button: speedTrigger, panel: query('.ref-base-menu'), choices: speedButtons},
    cruise: {button: cruiseTrigger, panel: query('.ref-cruise-menu'), choices: gearButtons},
  };
  const clock = query('.ref-clock');
  const updateClock = () => write(clock, formatLocalTime(new Date()));
  updateClock();
  const clockInterval = setInterval(updateClock, 1000);
  const distanceDisplay = query('.ref-distance');
  const tooltip = query('.ref-tooltip');

  let items = options.items || [];
  let itemById = new Map(items.map(item => [String(item.id), item]));
  let selected;
  let returnRelationId = null;
  let playing = true;
  let speed = 1;
  let cruiseGear = 1;
  let lastFrame = 0;
  let hoveredId;
  let activePopup = null;

  function setSelected(item) {
    if (typeof item === 'string') item = itemById.get(item);
    selected = item ? {...itemById.get(String(item.id)), ...item} : null;
    restoreReturnRelation(null);
    info.classList.toggle('visible', Boolean(selected));
    info.setAttribute('aria-hidden', String(!selected));
    info.inert = !selected;
    if (!selected) return;
    const {id, name, type, field, description, orbitParams, parentId, children} = selected;
    const ship = selected.kind === 'starship';
    write(infoName, String(name ?? ''));
    infoName.title = infoName.textContent;
    infoBody.scrollTop = 0;
    write(infoType.previousElementSibling, ship ? '关联类型' : '类型');
    write(infoType, ship ? String(selected.relationType || field || '知识关联') : selected.scopeLabel ?? typeLabels.get(type) ?? String(type ?? ''));
    infoType.className = 'ref-info-type ref-info-value';
    if (typeLabels.has(type)) infoType.classList.add(type);
    infoField.parentElement.hidden = ship;
    if (options.hierarchy) write(infoField.previousElementSibling, '所属范围');
    infoRadius.parentElement.hidden = ship;
    write(infoField, String(field ?? '—'));
    write(infoDescription.previousElementSibling, ship ? '关联依据' : '描述');
    write(infoDescription, String(ship ? selected.evidence || description || '暂无关联依据' : description || '暂无描述'));
    const radius = orbitParams?.orbitRadius ?? selected.orbitRadius;
    write(infoRadius, Number.isFinite(radius) ? radius.toFixed(1) + ' AU' : '中心');

    related.replaceChildren();
    write(related.previousElementSibling, ship ? '航线端点' : '关联节点');
    if (ship) {
      appendEndpoint(selected, 'source', '起点');
      appendEndpoint(selected, 'target', '终点');
    } else {
      const parent = itemById.get(String(parentId ?? orbitParams?.parentId));
      const descendants = children ?? items.filter(child => String(child.parentId) === String(id));
      if (parent) appendRelated(parent, true);
      for (const child of descendants) {
        const entry = typeof child === 'object' ? child : itemById.get(String(child));
        if (entry) appendRelated(entry, false);
      }
    }
    if (!related.children.length) related.textContent = '无';
    open.hidden = typeof options.onOpen !== 'function' || selected.canOpen === false;
    write(open, selected.openLabel || (ship ? '查看关联依据' : selected.kind === 'topic' ? '查看主题' : selected.kind === 'group' ? '查看分组' : '查看详情'));
  }

  function setHover(item, point) {
    if (typeof item === 'string') item = itemById.get(item);
    if (!item || !point) {
      hoveredId = undefined;
      tooltip.hidden = true;
      return;
    }
    if (hoveredId !== item.id) {
      const data = {...itemById.get(String(item.id)), ...item};
      const {name, type, field, orbitParams, parentId} = data;
      const radius = orbitParams?.orbitRadius ?? data.orbitRadius;
      const parent = itemById.get(String(parentId ?? orbitParams?.parentId));
      const title = document.createElement('strong');
      title.textContent = name;
      tooltip.replaceChildren(title);
      const lines = data.kind === 'starship'
        ? [endpointName(data, 'source') + ' → ' + endpointName(data, 'target'), '关联类型: ' + (data.relationType || field || '知识关联')]
        : ['类型: ' + (data.scopeLabel ?? typeLabels.get(type) ?? type), (options.hierarchy ? '所属范围: ' : '领域: ') + (field ?? '—')];
      if (data.kind !== 'starship') {
        if (Number.isFinite(radius)) lines.push('轨道半径: ' + radius.toFixed(1) + ' AU');
        if (orbitParams || parentId) lines.push('父天体: ' + (parent?.name || '无'));
      }
      for (const text of lines) {
        const line = document.createElement('div');
        line.textContent = text;
        tooltip.append(line);
      }
      hoveredId = item.id;
    }
    tooltip.hidden = false;
    const bounds = overlay.getBoundingClientRect();
    const x = Math.max(0, Math.min(bounds.width - tooltip.offsetWidth - 6, point.x - bounds.left + 15));
    const y = Math.max(0, Math.min(bounds.height - tooltip.offsetHeight - 6, point.y - bounds.top + 15));
    tooltip.style.left = x + 'px';
    tooltip.style.top = y + 'px';
  }

  function endpointName(item, side) {
    return item[side + 'Name'] || itemById.get(String(item[side + 'Id']))?.name || '知识点';
  }

  function appendEndpoint(ship, side, label) {
    const body = itemById.get(String(ship[side + 'Id']));
    const name = label + ' · ' + endpointName(ship, side);
    if (body) {
      appendRelated({...body, name}, side === 'source', '');
    } else {
      const text = document.createElement('span');
      text.className = 'ref-info-value';
      text.textContent = name;
      related.append(text);
    }
  }

  function appendRelated(item, parent, prefix = parent ? '⬆ ' : '⬇ ') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ref-related-tag ' + (parent ? 'parent-tag' : 'child-tag');
    button.dataset.related = String(item.id);
    button.textContent = prefix + item.name;
    related.append(button);
  }

  function updateSearch() {
    const value = searchText(input.value);
    const found = value.length >= 2 ? items.filter(item => {
      const labels = item.kind === 'starship'
        ? [item.name, item.sourceName, item.targetName, item.relationType, '星舰']
        : [item.name];
      return labels.some(label => searchText(label).includes(value));
    }) : [];
    results.replaceChildren();
    for (const item of found) {
      const result = document.createElement('button');
      result.type = 'button';
      result.className = 'ref-result';
      result.dataset.result = String(item.id);
      result.textContent = item.name;
      results.append(result);
    }
    results.hidden = found.length === 0;
  }

  function setPopup(next, restoreFocus = false) {
    const previous = popups[activePopup];
    if (previous) {
      previous.panel.hidden = true;
      previous.button.setAttribute('aria-expanded', 'false');
      previous.button.classList.remove('active');
    }
    activePopup = next;
    const current = popups[activePopup];
    if (current) {
      current.panel.hidden = false;
      current.button.setAttribute('aria-expanded', 'true');
      current.button.classList.add('active');
      if (next === 'search') input.focus({preventScroll: true});
      if (current.choices) current.panel.scrollLeft = 0;
    } else if (restoreFocus) previous?.button.focus({preventScroll: true});
  }

  function togglePopup(popup) {
    setPopup(activePopup === popup ? null : popup);
  }

  function checkedTypes() {
    return filters.filter(control => control.checked).map(control => control.value);
  }

  function notifyFilter() {
    options.onFilter?.(new Set(checkedTypes()));
  }

  function getNavigationState() {
    return {types: checkedTypes(), returnRelationId};
  }

  function restoreFilters(types) {
    if (!Array.isArray(types)) return;
    const checked = new Set(types);
    for (const control of filters) control.checked = checked.has(control.value);
    notifyFilter();
  }

  function restoreReturnRelation(id) {
    const relation = id == null ? null : itemById.get(String(id));
    const endpointId = selected && String(selected.id);
    const relevant = relation?.kind === 'starship' && endpointId && itemById.has(endpointId)
      && (String(relation.sourceId) === endpointId || String(relation.targetId) === endpointId);
    returnRelationId = relevant ? String(relation.id) : null;
    returnRelation.hidden = returnRelationId === null;
  }

  function revealType(type) {
    const control = filters.find(filter => filter.value === type);
    if (control && !control.checked) {
      control.checked = true;
      notifyFilter();
    }
  }

  function choose(item, mode) {
    if (!item) return;
    const origin = mode === 'endpoint' && selected?.kind === 'starship' ? selected.id : null;
    if (mode !== 'endpoint') revealType(item.hierarchyFilter ?? item.type);
    if (mode === 'search') {
      input.value = '';
      results.hidden = true;
      setPopup(null, true);
    }
    if (options.onSelect) options.onSelect(item, {mode, immediate: mode === 'related'});
    else setSelected(item);
    if (origin) restoreReturnRelation(origin);
  }

  function setView(view) {
    for (const button of viewButtons) setActive(button, button.dataset.view === view);
  }

  function showSpeed() {
    const current = playing ? speed : 0;
    write(speedTrigger, current + '×');
    speedTrigger.setAttribute('aria-label', '公转速度，当前 ' + current + '×');
    const cruiseLabel = `星舰巡航 ${cruiseGear}档`;
    const effectiveSpeed = `实际航速 ${current * cruiseGear}×`;
    write(cruiseTrigger, cruiseLabel);
    cruiseTrigger.setAttribute('aria-label', `${cruiseLabel}，${effectiveSpeed}`);
    cruiseTrigger.title = `${effectiveSpeed}（${current}× × ${cruiseGear}档）`;
    for (const button of speedButtons) setActive(button, Number(button.dataset.speed) === current);
    for (const button of gearButtons) setActive(button, Number(button.dataset.gear) === cruiseGear);
  }
  showSpeed();

  function setFrame(frame = {}) {
    const nextPlaying = typeof frame.playing === 'boolean' ? frame.playing : playing;
    const nextSpeed = Number.isFinite(frame.speed) ? frame.speed : speed;
    const nextCruise = cruiseGears.includes(frame.cruiseGear) ? frame.cruiseGear : cruiseGear;
    if (nextPlaying !== playing || nextSpeed !== speed || nextCruise !== cruiseGear) {
      playing = nextPlaying;
      speed = nextSpeed;
      cruiseGear = nextCruise;
      showSpeed();
    }
    const now = performance.now();
    if (frame.playing !== false && now - lastFrame < 90) return;
    lastFrame = now;
    if (Number.isFinite(frame.distance)) write(distanceDisplay, frame.distance.toFixed(1) + ' AU');
  }

  overlay.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.speed) {
      const value = Number(button.dataset.speed);
      if (value > 0) speed = value;
      playing = value > 0;
      showSpeed();
      setPopup(null, true);
      options.onSpeed?.(value);
      return;
    }
    if (button.dataset.gear) {
      cruiseGear = Number(button.dataset.gear);
      showSpeed();
      setPopup(null, true);
      options.onCruise?.(cruiseGear);
      return;
    }
    if (button.dataset.view) {
      setView(button.dataset.view);
      options.onView?.(button.dataset.view);
    }
    if (button.dataset.result) choose(itemById.get(button.dataset.result), 'search');
    if (button.dataset.related) choose(itemById.get(button.dataset.related), selected?.kind === 'starship' ? 'endpoint' : 'related');
    switch (button.dataset.ref) {
      case 'search': togglePopup('search'); break;
      case 'filter': togglePopup('filter'); break;
      case 'speed': togglePopup('speed'); break;
      case 'cruise': togglePopup('cruise'); break;
      case 'close':
        setSelected(null);
        options.onClose?.();
        break;
      case 'open': if (selected) options.onOpen?.(selected); break;
      case 'return-relation': if (returnRelationId) choose(itemById.get(returnRelationId), 'return-relation'); break;
      case 'fullscreen': options.onFullscreen?.(); break;
    }
  });
  input.addEventListener('input', updateSearch);
  input.addEventListener('focus', updateSearch);
  overlay.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activePopup) {
      event.preventDefault();
      event.stopPropagation();
      setPopup(null, true);
      return;
    }
    if (event.isComposing) return;
    const picker = popups[activePopup];
    if (picker?.choices && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      const {choices} = picker;
      const index = choices.indexOf(event.target);
      if (index < 0 && event.target !== picker.button) return;
      event.preventDefault();
      const last = choices.length - 1;
      const next = {ArrowLeft: index < 0 ? last : Math.max(0, index - 1),
        ArrowRight: Math.min(last, index + 1), Home: 0, End: last}[event.key];
      choices[next]?.focus();
      return;
    }
    if (activePopup !== 'search' || results.hidden) return;
    const matches = [...results.querySelectorAll('button')];
    const index = matches.indexOf(event.target);
    if (event.key === 'Enter' && event.target === input) {
      event.preventDefault();
      choose(itemById.get(matches[0]?.dataset.result), 'search');
    } else if (event.key === 'ArrowDown' && (event.target === input || index >= 0)) {
      event.preventDefault();
      matches[Math.min(index + 1, matches.length - 1)]?.focus();
    } else if (event.key === 'ArrowUp' && index >= 0) {
      event.preventDefault();
      (matches[index - 1] || input).focus();
    }
  });
  filterPanel.addEventListener('change', notifyFilter);
  function onOutsidePointer(event) {
    const popup = popups[activePopup];
    if (popup && !popup.panel.contains(event.target) && !popup.button.contains(event.target)) setPopup(null);
  }
  document.addEventListener('pointerdown', onOutsidePointer, true);

  return {
    setFrame, setSelected, setHover, setView, revealType,
    getNavigationState, restoreFilters, restoreReturnRelation,
    setItems(next) {
      items = next;
      itemById = new Map(items.map(item => [String(item.id), item]));
      restoreReturnRelation(returnRelationId);
      updateSearch();
    },
    dispose() {
      clearInterval(clockInterval);
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      overlay.remove();
    },
  };
}
