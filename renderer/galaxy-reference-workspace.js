import {cameraLayoutRevision, compatibleCameraView} from './galaxy-camera-state.js';
import {createReferenceGalaxy,prepareFullOrbitInput,prepareLargeOrbitScene} from './galaxy-reference-engine.js';
import {mountReferenceHud} from './galaxy-reference-hud.js';
import {referenceBodies, referenceGroupId, referencePointId, referenceStarships} from './galaxy-reference-data.js';
import {createFullOrbitCache} from './galaxy-full-cache.js';

const savedViews = new Map();
const savedNavigation = new Map();
const orbitCache = createFullOrbitCache({partition:'overview'});
const LAYOUT_SEED = (Math.imul(1787,1664525)+1013904223)>>>0;
// The full collection and field views include all descendant orbits.
const CAMERA_DISTANCE_FACTORS = [3.2, 2.15, 1.32, .7, .39];
let active = null;
let staged = null;
let playback = null;
let layout = null;
let precomputeTimer = 0;

function layoutSignature(bodies) {
  return JSON.stringify(bodies.map(({id,parentId,type,importance,hierarchyRadius,anchored})=>
    [id,parentId,type,importance,hierarchyRadius,anchored]));
}

function loadLayout(job) {
  if (!job.promise) {
    const nominal = prepareFullOrbitInput(job.bodies,sceneRandom(LAYOUT_SEED));
    job.promise = orbitCache.load({nodes:nominal,seed:LAYOUT_SEED,signal:job.controller.signal,onProgress:progress=>{
      job.progress = progress;
      for (const listener of job.listeners) listener(progress);
    }}).then(result=>({...result,byId:new Map(result.nodes.map(node=>[node.id,node]))})).catch(error=>{
      if (error.name === 'AbortError') job.promise = null;
      throw error;
    });
  }
  return job.promise;
}

export function queueGalaxyPrecompute(config, {schedule = true} = {}) {
  if (!Array.isArray(config?.bodies) || !config.bodies.length) return;
  const signature = layoutSignature(config.bodies);
  if (layout?.signature === signature) return;
  clearTimeout(precomputeTimer);
  layout?.controller.abort();
  const job = {signature,bodies:config.bodies,controller:new AbortController(),promise:null,listeners:new Set(),progress:null};
  layout = job;
  if (schedule) precomputeTimer = setTimeout(()=>{
    if (layout !== job) return;
    loadLayout(job).catch(error=>{if (error.name !== 'AbortError') console.error(error);});
  },120);
}

function projectLayout(result, scopeBodies, seed) {
  const nodes = prepareFullOrbitInput(scopeBodies,sceneRandom(seed));
  if (nodes.length === 1 && nodes[0].anchored && !result.byId.has(nodes[0].id)) return nodes;
  let scale = 1;
  for (const node of nodes) {
    const original = result.byId.get(node.id);
    if (!original || (!node.anchored && node.parentId !== original.parentId)) throw new Error('Incomplete certified orbit scope');
    scale = Math.max(scale,node.collisionRadius/original.collisionRadius);
  }
  // Local views put their anchor at the origin. All other bodies retain their
  // original relative paths. A larger anchor model scales all distances by
  // the same factor, preserving the verified clearance of every pair.
  return nodes.map(node=>{
    if (node.anchored) return node;
    const orbit = result.byId.get(node.id).orbitParams;
    return {...node,orbitParams:{...orbit,orbitRadius:orbit.orbitRadius*scale}};
  });
}

async function sceneOrbits(view) {
  if (!layout) queueGalaxyPrecompute(view.config,{schedule:false});
  const job = layout;
  if (!job) throw new Error('No layout available for this scope');
  const update = ({done,total})=>{
    if (total && !view.events.signal.aborted) view.world.textContent = `正在准备完整星系的公转排程 · ${done} / ${total}`;
  };
  if (job.progress) update(job.progress);
  job.listeners.add(update);
  try {
    const result = await loadLayout(job);
    view.events.signal.throwIfAborted();
    return {result,nodes:projectLayout(result,view.sceneBodies,view.seed)};
  } finally {job.listeners.delete(update);}
}

function fitReferenceStage(host) {
  const stage = host.closest('.galaxy-reference-stage');
  const main = host.closest('main');
  if (!stage || !main) return;
  if (stage.classList.contains('expanded')) {
    stage.style.removeProperty('height');
    return;
  }
  const offset = stage.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
  stage.style.height = `${Math.max(420, Math.floor(main.clientHeight - offset - 12))}px`;
}

function capture(view) {
  if (!view?.engine) return null;
  const {camera, controls} = view.engine;
  return {key: view.config.key, layoutRevision: view.revision, position: camera.position.toArray(),
    target: controls.target.toArray(), up: camera.up.toArray()};
}

export function captureGalaxy() { return capture(active); }
export function captureGalaxyPreview() { return ''; }

export function captureGalaxyNavigation() {
  return navigationSnapshot(active);
}

function navigationSnapshot(view) {
  if (!view?.engine || !view.hud) return null;
  return {camera: capture(view), seed: view.seed, engine: view.engine.captureNavigation(), hud: view.hud.getNavigationState()};
}

function applyCamera(view, saved) {
  const {camera, controls} = view.engine;
  camera.position.fromArray(saved.position);
  camera.up.fromArray(saved.up || [0, 1, 0]).normalize();
  controls.target.fromArray(saved.target);
  controls.update();
}

function restoreNavigation(view, snapshot) {
  applyCamera(view, snapshot.camera);
  view.hud.restoreFilters(snapshot.hud.types);
  view.engine.restoreNavigation(snapshot.engine);
  view.hud.setView(snapshot.engine.view);
  view.hud.restoreReturnRelation(snapshot.hud.returnRelationId);
}

function sceneRandom(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

function hierarchyVisibleIds(view, types) {
  const visible = new Set();
  for (const body of view.sceneBodies) {
    if (types.has(body.hierarchyFilter)) visible.add(body.id);
  }
  if (types.has('星舰')) {
    for (const ship of view.sceneStarships) {
      if (visible.has(ship.sourceId) && visible.has(ship.targetId)) visible.add(ship.id);
    }
  }
  return visible;
}

function updateVisibility(view, types = view.types) {
  view.types = types;
  const ids = view.hierarchy
    ? hierarchyVisibleIds(view, types)
    : view.items.filter(item => types.has(item.type)).map(item => item.id);
  view.engine?.setFilter(ids);
}

function reflectFocus(view) {
  const {selectedId, focusedTopic, focusedGroup, focusedPoint} = view.engine?.getState() || {};
  const workspace = view.host.closest('.galaxy-workspace');
  for (const button of workspace?.querySelectorAll('[data-focus-body], [data-focus-topic], [data-focus-group], [data-focus-point]') || []) {
    const {focusBody, focusTopic, focusGroup, focusPoint} = button.dataset;
    const pressed = focusBody ? focusBody === selectedId : focusTopic ? focusTopic === focusedTopic
      : focusGroup ? focusGroup === focusedGroup : focusPoint === focusedPoint;
    button.setAttribute('aria-pressed', String(pressed));
  }
}

function revealHierarchyPath(view, item) {
  if (item.kind === 'starship') {
    for (const id of [item.sourceId,item.targetId]) {
      const endpoint = view.byId.get(id);
      if (endpoint) revealHierarchyPath(view,endpoint);
    }
  }
  for (const id of item.hierarchyParents ?? []) {
    const ancestor = view.byId.get(id);
    if (ancestor) view.hud.revealType(ancestor.hierarchyFilter);
  }
  view.hud.revealType(item.hierarchyFilter);
}

function setHudSelection(view,item) {
  if (view.hierarchy && item && item.kind !== 'starship') {
    view.hud.setSelected({...item,children:view.childrenById.get(item.id) ?? []});
  } else view.hud.setSelected(item);
}

function selectItemInView(view,item) {
  if (!item) return;
  if (view.hierarchy) revealHierarchyPath(view,item);
  view.engine.select(item.id,{pointFocus:item.kind === 'point'});
}

export function focusGalaxyBody(id) {
  const view = active;
  const item = view?.byId.get(id);
  if (!item) return false;
  if (!view.engine) {
    view.pendingFocus = id;
    return true;
  }
  selectItemInView(view,item);
  return true;
}

export function focusGalaxyTopic(topic) {
  if (!active?.engine || !active.config.focusTopics.includes(topic)) return false;
  const item = active.items.find(body => body.topic === topic &&
    (body.kind === 'topic' || (body.kind === 'scope' && body.group === undefined)));
  if (!item && active.config.level !== 'topics') return false;
  if (item) return focusGalaxyBody(item.id);
  else {
    active.engine.setTopicFocus(topic);
    const sidebar = active.host.closest('.galaxy-workspace');
    const branch = sidebar?.querySelector(`[data-focus-topic="${CSS.escape(topic)}"]`)?.closest('details');
    if (branch) branch.open = true;
  }
  return true;
}

export function focusGalaxyGroup(topic, group) {
  const id = referenceGroupId(topic, group);
  if (!active?.engine || !active.config.focusGroups.has(id)) return false;
  const visibleTypes = new Set(active.items.filter(item => item.topic === topic && item.group === group)
    .map(item => active.hierarchy ? item.hierarchyFilter : item.type));
  for (const type of visibleTypes) active.hud.revealType?.(type);
  const groupBody = active.items.find(body => body.id === id || (body.kind === 'scope' && body.topic === topic && body.group === group));
  if (groupBody) return focusGalaxyBody(groupBody.id);
  else active.engine.setGroupFocus(id);
  return true;
}

export function focusGalaxyPoint(nodeId) {
  return focusGalaxyBody(referencePointId(nodeId));
}

export function clearGalaxyFocus() {
  const {selectedId, focusedTopic, focusedGroup, focusedPoint, focusedStarship} = active?.engine?.getState() || {};
  if (selectedId || focusedTopic || focusedGroup || focusedPoint || focusedStarship) active.engine.select(null);
}

export function disposeGalaxy() {
  releaseView(staged);
  staged = null;
  const view = active;
  active = null;
  if (!view) return;
  const camera = capture(view);
  if (camera) savedViews.set(camera.key, camera);
  if (view.hierarchy) {
    const snapshot = navigationSnapshot(view);
    if (snapshot) savedNavigation.set(camera.key, snapshot);
  }
  releaseView(view);
}

function releaseView(view) {
  if (!view) return;
  view.events.abort();
  view.engine?.dispose();
  view.hud?.dispose();
  view.layer.remove();
}

export function resetGalaxy() {
  if (!active?.engine) return;
  savedViews.delete(active.config.key);
  savedNavigation.delete(active.config.key);
  active.engine.setView('free');
  active.hud.setView('free');
}

export function updateGalaxy(next, snapshot = null) {
  if (!active) return;
  if (staged?.config.key === next.key) Object.assign(staged.config,next);
  const previousId = active.config.selectedId;
  Object.assign(active.config, next);
  if (snapshot?.camera.key === next.key && snapshot.seed === active.seed) {
    if (active.engine) restoreNavigation(active, snapshot);
  } else if (Object.hasOwn(next, 'selectedId') && next.selectedId !== previousId && active.engine) {
    const id = next.selectedId ? referencePointId(next.selectedId) : null;
    if (id) focusGalaxyBody(id);
    else active.engine.select(null);
  }
  fitReferenceStage(active.host);
  active.engine?.resize();
  reflectFocus(active);
}

export function mountGalaxy(host, config, snapshot = null, targetId = null) {
  disposeGalaxy();
  return buildGalaxy(host,config,snapshot,targetId);
}

export function replaceGalaxy(host, config, snapshot = null) {
  if (!active?.engine || active.host !== host || active.config.key !== config.key) return mountGalaxy(host,config,snapshot);
  releaseView(staged);
  staged = null;
  return buildGalaxy(host,config,snapshot,null,active);
}

async function buildGalaxy(host, config, snapshot, targetId, previous = null) {
  if (!host) return;
  fitReferenceStage(host);
  const hierarchy = Array.isArray(config.bodies);
  const bodies = hierarchy ? config.bodies : referenceBodies(config);
  const layer = document.createElement('div');
  layer.className = 'galaxy-reference-world';
  const world = document.createElement('div');
  world.className = 'galaxy-reference-world';
  layer.append(world);
  if (previous) {
    layer.inert = true;
    layer.style.visibility = 'hidden';
    host.append(layer);
  } else {
    for (const key of ['presentation','orbitFailed','orbitSource','orbitCacheKind','orbitComputeMs','orbitPrepareMs','catalogBodies','renderedBodies','renderedShips']) delete host.dataset[key];
    host.replaceChildren(layer);
  }
  if (!bodies.length) {
    world.classList.add('galaxy-reference-empty');
    world.textContent = '本范围还没有可显示的知识点。';
    config.onReady?.();
    return;
  }
  const ships = referenceStarships(bodies, config.relations, config.relationTypes);
  const starships = hierarchy ? ships.map(ship => ({...ship, hierarchyFilter: '星舰'})) : ships;
  const items = [...bodies, ...starships];
  playback ??= {speed: 1, cruiseGear: 1, paused: matchMedia('(prefers-reduced-motion: reduce)').matches};

  // Old root/field camera saves were framed for just one visible level.
  const cameraLayout = hierarchy && config.scopeDepth < 2 ? 'reference-full-overview-v1' : 'reference-v1';
  const cameraConfig = {...config, key: `${config.key}|${cameraLayout}`};
  const candidates = [snapshot, hierarchy ? savedNavigation.get(config.key) : null];
  let resume = candidates.find(saved => saved?.camera.key === config.key && compatibleCameraView(cameraConfig, saved.camera));
  const seed = LAYOUT_SEED;
  const byId = new Map(items.map(item => [item.id, item]));
  const childrenById = new Map();
  for (const body of bodies) {
    if (!childrenById.has(body.parentId)) childrenById.set(body.parentId,[]);
    childrenById.get(body.parentId).push(body);
  }
  const view = {host, layer, world, config, hierarchy, bodies, starships, items, byId, seed,
    engine:null,hud:null,types:new Set(),revision:cameraLayoutRevision(cameraConfig),events:new AbortController(),
    childrenById,pendingFocus:null,sceneBodies:bodies,sceneStarships:starships};
  if (previous) staged = view;
  else active = view;
  const isCurrent=()=>!view.events.signal.aborted&&(previous ? staged===view : active===view);
  try {
    let orbitNodes;
    let metrics;
    if (hierarchy) {
      world.classList.add('galaxy-reference-empty');
      world.setAttribute('aria-busy','true');
      world.textContent = '正在准备完整星系的公转排程…';
      const setupStart = performance.now();
      const {result,nodes} = await sceneOrbits(view);
      if (!isCurrent()) return;
      orbitNodes = nodes;
      if (orbitNodes.length !== bodies.length) throw new Error('Incomplete full orbit schedule');
      metrics = {orbitSource:result.source,orbitCacheKind:result.cacheKind ?? '',orbitComputeMs:result.computeMs ?? 0,
        orbitPrepareMs:performance.now()-setupStart,catalogBodies:bodies.length,renderedBodies:orbitNodes.length,renderedShips:starships.length,
        orbitRadiusAdjustments:result.report?.relocatedCount ?? 0,orbitMaxRadiusChange:result.report?.maxRadiusChange ?? 0,
        orbitMaxSpeedChange:result.report?.maxSpeedChange ?? 0,orbitCertifiedGap:result.report?.minFiniteClearance ?? ''};
      world.classList.remove('galaxy-reference-empty');
      world.removeAttribute('aria-busy');
      world.textContent = '';
      fitReferenceStage(host);
    } else if (bodies.length > 120) {
      world.classList.add('galaxy-reference-empty');
      world.setAttribute('aria-busy','true');
      world.textContent = '正在计算星体公转相位…';
      orbitNodes = await prepareLargeOrbitScene(bodies,sceneRandom(seed),view.events.signal);
      if (!isCurrent() || !orbitNodes) return;
      world.classList.remove('galaxy-reference-empty');
      world.removeAttribute('aria-busy');
      world.textContent = '';
      fitReferenceStage(host);
    }
    view.hud = mountReferenceHud(layer, {
      items, hierarchy,
      onSpeed: (speed) => {
        if (speed > 0) {
          playback.speed = speed;
          view.engine.setSpeed(speed);
        }
        playback.paused = speed === 0;
        view.engine.setPaused(playback.paused);
      },
      onCruise: (gear) => {
        playback.cruiseGear = gear;
        view.engine.setCruiseGear(gear);
      },
      onView: (preset) => view.engine.setView(preset),
      onSelect: (item, options) => {
        if (hierarchy) return focusGalaxyBody(item.id);
        if (!hierarchy && options.mode === 'search' && (item.kind === 'point' || item.kind === 'scope')) {
          return view.engine.focus(item.id, {pointFocus: item.kind === 'point'});
        }
        return view.engine.select(item.id, {pointFocus: item.kind === 'point'});
      },
      onFilter: (types) => updateVisibility(view, types),
      onClose: () => view.engine.select(null),
      onOpen: (item) => view.config.onOpenBody?.(item),
      onFullscreen: () => view.config.onFullscreen?.(),
    });
    let firstFrame;
    const painted = previous ? new Promise(resolve=>{
      firstFrame = resolve;
      view.events.signal.addEventListener('abort',resolve,{once:true});
    }) : null;
    view.engine = createReferenceGalaxy(world, view.sceneBodies, {
      ...playback, starships:view.sceneStarships, orbitNodes, random: sceneRandom(seed),
      ...(hierarchy ? {
        cameraDistanceFactor: CAMERA_DISTANCE_FACTORS[config.scopeDepth],
        matchesHierarchy: (id, focusId) => id === focusId || byId.get(id)?.hierarchyParents?.includes(focusId),
      } : {}),
      onHover: (item, point) => view.hud.setHover(item, point),
      onSelect: (item) => {
        setHudSelection(view,item);
        if (active === view) reflectFocus(view);
      },
      onFrame: ({time, ...frame}) => {
        view.hud.setFrame({...frame, elapsed: time});
        firstFrame?.();
        firstFrame = null;
      },
    });
    view.types = new Set(view.hud.getNavigationState().types);
    if (previous) resume = navigationSnapshot(previous) ?? resume;
    if (resume) restoreNavigation(view, resume);
    else {
      const restored = compatibleCameraView(cameraConfig, savedViews.get(config.key), config.savedView);
      if (restored) applyCamera(view, restored);
    }
    if (hierarchy) updateVisibility(view);
    const canvas = view.engine.canvas;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '三维知识星系，左键旋转，右键平移，滚轮缩放');
    canvas.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const {selectedId, focusedTopic, focusedGroup} = view.engine.getState();
        if (selectedId || focusedTopic || focusedGroup) view.engine.select(null);
        else if (view.config.fullscreen) view.config.onEscape?.();
      }
      if (event.key === 'Home') { event.preventDefault(); resetGalaxy(); }
    }, {signal: view.events.signal});
    view.engine.controls.addEventListener('end', () => view.config.onViewChange?.(capture(view)));
    window.addEventListener('resize', () => fitReferenceStage(host), {signal: view.events.signal});
    if (previous) {
      await painted;
      if (!isCurrent()) return;
      staged = null;
      active = view;
      layer.inert = false;
      layer.style.removeProperty('visibility');
      releaseView(previous);
      reflectFocus(view);
    }
    Object.assign(host.dataset,metrics);
    delete host.dataset.orbitFailed;
    host.dataset.presentation = 'reference-cosmos';
    config.onReady?.();
    const focusId = targetId ?? view.pendingFocus ?? (resume !== snapshot && config.selectedId ? referencePointId(config.selectedId) : null);
    if (focusId) focusGalaxyBody(focusId);
  } catch (error) {
    if (!isCurrent() || error.name === 'AbortError') return;
    if (previous) staged = null;
    else active = null;
    releaseView(view);
    console.error(error);
    host.dataset.orbitFailed = 'true';
    if (previous) {
      config.onPlanError?.(error,{retained:true});
      return;
    }
    host.replaceChildren(world);
    world.classList.add('galaxy-reference-empty');
    world.removeAttribute('aria-busy');
    world.textContent = '全量排程未通过校验，可通过左侧目录继续查看知识。';
    config.onReady?.();
  }
}
