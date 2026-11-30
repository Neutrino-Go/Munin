import * as THREE from './assets/vendor/three/three.module.js';
import {OrbitControls} from './assets/vendor/three/OrbitControls.js';
import {referenceGroupId} from './galaxy-reference-data.js';
import {createStarshipFleet} from './galaxy-starship-fleet.js';
import {createFrameScheduler} from './galaxy-frame-scheduler.js';
import {planResonantOrbits,planResonantOrbitsAsync} from './galaxy-resonance.js';
import {createFullGalaxyBatches} from './galaxy-full-batches.js';

// Visuals and orbit equations are derived from the attached Knowledge Cosmos demo.
const TAU = 2 * Math.PI;
const STAR_COUNT = 10_000;
const STAR_RANDOM_DRAWS = 6;
const RADIUS = {'blackhole': 8, 'galaxy-core': 5, satellite: 3, asteroid: 1.5, comet: 2.5};
const ORBIT_RADIUS = {'galaxy-core': 220, satellite: 70, asteroid: 28, comet: 380};
const MASS = {'blackhole': 1000, 'galaxy-core': 150, satellite: 30, asteroid: 8, comet: 15};
const COLOR = {'blackhole': 0x000000, 'galaxy-core': 0xffaa44, satellite: 0xffffff, asteroid: 0x88ccff, comet: 0x00ffcc};
const CAMERAS = {free: [0, 150, 300], top: [0, 400, 0.1], side: [400, 50, 0]};
const orbitOpacity = {'galaxy-core': .25, satellite: .12};
const GLOW_OPACITY = .2;
const DIMMED_OPACITY = .38;
const LABEL_LEVEL = {topic: 1, group: 2, point: 3};
const LABEL_FONT = [0, 14, 13, 12];
const LABEL_MIN_LUMINANCE = .23;
const WHITE = new THREE.Color(0xffffff);

function labelColor(color) {
  const luminance = .2126 * color.r + .7152 * color.g + .0722 * color.b;
  if (luminance >= LABEL_MIN_LUMINANCE) return '#' + color.getHexString();
  const amount = (LABEL_MIN_LUMINANCE - luminance) / (1 - luminance);
  return '#' + color.clone().lerp(WHITE, amount).getHexString();
}

function radiusFor({type, importance}) {
  return (RADIUS[type] ?? 2) * (.8 + importance / 10);
}

function orbitalPosition(params, angle, target) {
  const radius = params.orbitRadius;
  const eccentricity = params.orbitEccentricity;
  const cosine = Math.cos(angle);
  const r = radius * (1 - eccentricity * eccentricity) / (1 + eccentricity * cosine);
  const z = r * Math.sin(angle);
  return target.set(r * cosine, z * Math.sin(params.orbitInclination), z);
}

function groupBy(values, key) {
  const groups = new Map();
  for (const value of values) {
    const id = key(value);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(value);
  }
  return groups;
}

function prepareNodes(input, random) {
  const nodes = input.map(node => ({...node, importance: node.importance || 5}));
  const byId = new Map(nodes.map(node => [node.id, node]));
  const coreId = nodes.find(node => node.type === 'blackhole')?.id ?? null;
  for (const node of nodes) {
    node.mass = (MASS[node.type] ?? 10) * node.importance / 5;
    node.parentId = node.anchored || node.type === 'blackhole' ? null :
      node.parentId !== node.id && byId.has(node.parentId) ? node.parentId : coreId;
  }

  const siblingSets = groupBy(nodes, node => node.parentId);
  const typeSets = groupBy(nodes, node => node.type);
  for (const node of nodes) {
    const siblings = siblingSets.get(node.parentId);
    const index = siblings.indexOf(node);
    let radius = ORBIT_RADIUS[node.type] ?? 50;
    let angle = TAU / siblings.length * index + (random() - .5) * .3;
    let inclination = (random() - .5) * (node.type === 'asteroid' ? 1.4 : .4);
    let eccentricity = node.type === 'comet' ? .5 + random() * .3 : random() * .15;
    if (node.anchored || node.type === 'blackhole') {
      radius = angle = inclination = eccentricity = 0;
    } else if (node.type === 'galaxy-core' || node.type === 'comet') {
      const peers = typeSets.get(node.type);
      const spread = radius * (node.type === 'galaxy-core' ? .6 : .3);
      if (peers.length > 1) radius += (peers.indexOf(node) / (peers.length - 1) - .5) * spread;
    } else if (siblings.length > 1) {
      const gap = node.type === 'satellite' ? 9 : 6;
      const spread = Math.max(radius * .5, (siblings.length - 1) * gap);
      // Large real knowledge groups can have more children than the demo did.
      radius = Math.max(gap, radius - spread / 2) + index / (siblings.length - 1) * spread;
    }
    if (Number.isFinite(node.hierarchyRadius) && !node.anchored) {
      radius *= node.hierarchyRadius / (ORBIT_RADIUS[node.type] ?? 50);
    }
    node.orbitParams = {
      parentId: node.parentId,
      orbitRadius: radius,
      orbitInclination: inclination,
      orbitEccentricity: eccentricity,
      orbitAngle: angle,
      orbitSpeed: radius ? Math.sqrt((byId.get(node.parentId)?.mass ?? 1000) / radius ** 3) : 0,
    };
  }

  // Resolve parents before children on every animation frame, regardless of input order.
  const ordered = [];
  const added = new Set();
  const visiting = new Set();
  function visit(node) {
    if (added.has(node.id)) return;
    visiting.add(node.id);
    const parent = byId.get(node.parentId);
    if (parent && visiting.has(parent.id)) node.parentId = node.orbitParams.parentId = null;
    else if (parent) visit(parent);
    visiting.delete(node.id);
    added.add(node.id);
    ordered.push(node);
  }
  for (const node of nodes) visit(node);
  return ordered;
}

function planInWorker(nodes, signal) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(new URL('./galaxy-resonance.js',import.meta.url),{type:'module'});
    function finish(error,params) {
      signal.removeEventListener('abort',abort);
      worker.terminate();
      if (error) reject(error); else resolve(params);
    }
    function abort() { finish(null,null); }
    signal.addEventListener('abort',abort,{once:true});
    worker.addEventListener('error',event=>{event.preventDefault();finish(new Error(event.message));},{once:true});
    worker.addEventListener('message',({data})=>finish(data.error?new Error(data.error):null,data.params),{once:true});
    worker.postMessage(nodes.map(node=>({id:node.id,parentId:node.parentId,orbitParams:node.orbitParams,collisionRadius:radiusFor(node)})));
  });
}

export async function prepareLargeOrbitScene(input, random, signal) {
  // Match the seeded draws made by the renderer before its nominal layout.
  for (let i = 0; i < STAR_COUNT * STAR_RANDOM_DRAWS; i++) random();
  const nodes = prepareNodes(input,random);
  try {
    const params = await planInWorker(nodes,signal);
    if (!params || signal.aborted) return null;
    nodes.forEach((node,index)=>Object.assign(node.orbitParams,params[index]));
    return nodes;
  } catch {
    return await planResonantOrbitsAsync(nodes,radiusFor,signal) ? nodes : null;
  }
}

export function prepareFullOrbitInput(input, random = Math.random) {
  // The renderer consumes this portion of the same sequence for the starfield.
  for (let i = 0; i < STAR_COUNT * STAR_RANDOM_DRAWS; i++) random();
  return prepareNodes(input,random).map(node=>({...node, collisionRadius:radiusFor(node)}));
}

export function prepareOverviewOrbitScene(input, renderedIds, random, priorityId = null) {
  // Derive the nominal axes, inclinations and spacing from the complete scope.
  // The visible subset keeps those shapes when it is scheduled on its own.
  for (let i = 0; i < STAR_COUNT * STAR_RANDOM_DRAWS; i++) random();
  const nominal = prepareNodes(input,random);
  const byId = new Map(nominal.map(node=>[node.id,node]));
  const requested = new Set(renderedIds);
  for (const id of requested) {
    const parent = byId.get(id)?.parentId;
    if (parent != null) requested.add(parent);
  }
  const priority = new Set();
  for (let id=priorityId; id!=null && byId.has(id) && !priority.has(id); id=byId.get(id).parentId) priority.add(id);
  const visible = nominal.filter(node=>requested.has(node.id));
  const ordered = priority.size ? [
    ...visible.filter(node=>priority.has(node.id)),
    ...visible.filter(node=>!priority.has(node.id)),
  ] : visible;
  planResonantOrbits(ordered,radiusFor);

  // Accepted tracks are certified against every earlier track through the
  // common repeat period. A deferred parent also defers its entire subtree.
  const verified = new Set();
  return ordered.filter(node=>{
    const parentVisible = node.parentId == null || verified.has(node.parentId);
    const protectedTrack = !node.orbitParams.orbitSpeed || node.orbitParams.resonanceStatus === 'scheduled';
    if (!parentVisible || !protectedTrack) return false;
    verified.add(node.id);
    return true;
  });
}

function createStarfield(random, pixelRatio) {
  const count = STAR_COUNT;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);
  for (let index = 0; index < count; index++) {
    const offset = index * 3;
    const radius = 500 + random() * 4500;
    const theta = random() * TAU;
    const phi = Math.acos(2 * random() - 1);
    positions[offset] = radius * Math.sin(phi) * Math.cos(theta);
    positions[offset + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[offset + 2] = radius * Math.cos(phi);
    const tint = random();
    colors[offset] = .6 + tint * .4;
    colors[offset + 1] = .7 + tint * .3;
    colors[offset + 2] = 1;
    sizes[index] = .5 + random() * 1.5;
    phases[index] = random() * TAU;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phases, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {uTime: {value: 0}, uPixelRatio: {value: pixelRatio}},
    vertexShader: `
      attribute float size;
      attribute float phase;
      varying vec3 vColor;
      uniform float uTime;
      uniform float uPixelRatio;
      void main() {
        vColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float twinkle = 0.7 + 0.3 * sin(uTime * 2.0 + phase);
        gl_PointSize = size * uPixelRatio * twinkle * (300.0 / -mvPosition.z);
        gl_Position = projectionMatrix * mvPosition;
      }`,
    fragmentShader: `
      varying vec3 vColor;
      void main() {
        float dist = length(gl_PointCoord - vec2(0.5));
        if (dist > 0.5) discard;
        float alpha = 1.0 - smoothstep(0.3, 0.5, dist);
        gl_FragColor = vec4(vColor, alpha * 0.8);
      }`,
    transparent: true, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  return new THREE.Points(geometry, material);
}

function measureLabel(context, text, level) {
  const fontSize = LABEL_FONT[level];
  const font = `${level === LABEL_LEVEL.topic ? 600 : 500} ${fontSize}px Inter, "Microsoft YaHei UI", sans-serif`;
  context.font = font;
  const maxTextWidth = level === LABEL_LEVEL.topic ? 280 : 220;
  if (context.measureText(text).width > maxTextWidth) {
    const chars = Array.from(text);
    while (chars.length > 1 && context.measureText(chars.join('') + '…').width > maxTextWidth) chars.pop();
    text = chars.join('') + '…';
  }
  const width = Math.ceil(context.measureText(text).width + 12);
  const height = fontSize + 8;
  return {text, font, width, height};
}

function createLabel({text, font, width, height}, color, level) {
  const canvas = document.createElement('canvas');
  canvas.width = width * 2;
  canvas.height = height * 2;
  const context = canvas.getContext('2d');
  context.scale(2, 2);
  context.fillStyle = 'rgba(0,0,0,.83)';
  context.beginPath();
  context.roundRect(0, 0, width, height, 4);
  context.fill();
  context.fillStyle = color;
  context.font = font;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, width / 2, height / 2);
  const map = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false,
  }));
  sprite.frustumCulled = false;
  sprite.renderOrder = 10 + LABEL_LEVEL.point - level;
  return sprite;
}

function createBody(node, geometry, pickMaterial) {
  const radius = radiusFor(node);
  const color = new THREE.Color(node.color ?? COLOR[node.type] ?? 0xffffff);
  const group = new THREE.Group();
  const surface = new THREE.Mesh(geometry, pickMaterial ?? new THREE.MeshBasicMaterial({color}));
  surface.scale.setScalar(radius);
  group.add(surface);
  let glow = null;
  const hasGlow = node.importance >= 7;
  if (hasGlow && !pickMaterial) {
    glow = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color, transparent: true, depthWrite: false, opacity: GLOW_OPACITY, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(radius * 1.5);
    group.add(glow);
  }
  const labelLevel = node.name ? LABEL_LEVEL[node.labelKind ?? node.kind] : undefined;
  return {node, group, surface, glow, label: null, labelLevel, labelLayout: null, fade: 1,
    radius, color, angleAtZero: node.orbitParams.orbitAngle, meshDetail: 2,
    hasGlow, surfaceColor: pickMaterial ? color.clone() : surface.material.color,
    glowColor: glow?.material.color ?? color.clone(), glowOpacity: GLOW_OPACITY,
    orbitEnabled: !node.anchored && node.type !== 'blackhole', orbitVisible: true};
}

function createOrbit(body) {
  const params = body.node.orbitParams;
  const points = Array.from({length: 129}, (_, index) => orbitalPosition(params, TAU * index / 128, new THREE.Vector3()));
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({
    color: body.color, transparent: true, depthWrite: false, opacity: orbitOpacity[body.node.type] ?? .06,
  }));
}

function createAccretion() {
  const group = new THREE.Group();
  group.add(new THREE.Mesh(new THREE.SphereGeometry(8, 64, 64), new THREE.MeshBasicMaterial({color: 0x000000})));
  group.add(new THREE.Mesh(new THREE.SphereGeometry(10, 64, 64), new THREE.MeshBasicMaterial({
    color: 0xff2200, transparent: true, depthWrite: false, opacity: .6, side: THREE.BackSide, blending: THREE.AdditiveBlending,
  })));
  const disk = new THREE.Mesh(new THREE.RingGeometry(12, 20, 64), new THREE.MeshBasicMaterial({
    color: 0xff4400, transparent: true, depthWrite: false, opacity: .3, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  disk.rotation.x = Math.PI / 2;
  group.add(disk);
  return {group, disk};
}

/**
 * Nodes have id, name, type, field, description, color, importance, and parentId.
 * onSelect/body and onHover/body receive the node plus orbit/relationship data.
 * onFrame receives the simulation time in seconds, distance, fps, playing and speed.
 */
export function createReferenceGalaxy(host, input, options = {}) {
  const random = options.random ?? Math.random;
  const distanceFactor = options.cameraDistanceFactor ?? 1;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, .0003);
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 100_000);
  camera.position.fromArray(CAMERAS.free).multiplyScalar(distanceFactor);
  const renderer = new THREE.WebGLRenderer({antialias: true, powerPreference: 'high-performance'});
  const canvas = renderer.domElement;
  canvas.className = 'galaxy-reference-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;display:block;touch-action:none';
  canvas.setAttribute('aria-label', '知识星系三维画布');
  host.append(canvas);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelRatio);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = .05;
  controls.minDistance = 10;
  controls.maxDistance = 50_000;
  controls.autoRotate = false;
  controls.zoomSpeed = .8;
  controls.rotateSpeed = .6;
  controls.update();

  const ambientLight = new THREE.AmbientLight(0xffffff, .5);
  const centerLight = new THREE.PointLight(0xff4400, 3, 800);
  const directionalLight = new THREE.DirectionalLight(0xffffff, .3);
  directionalLight.position.set(100, 200, 100);
  const starfield = createStarfield(random, pixelRatio);
  scene.add(ambientLight, centerLight, directionalLight, starfield);

  const nodes = options.orbitNodes?.map(node=>({...node,orbitParams:{...node.orbitParams}})) ?? prepareNodes(input, random);
  if (!options.orbitNodes) planResonantOrbits(nodes,radiusFor);
  const sphere = new THREE.SphereGeometry(1, 32, 32);
  const smallSphere = new THREE.SphereGeometry(1, 12, 8);
  const mediumSphere = new THREE.SphereGeometry(1, 20, 14);
  const detailGeometries = [smallSphere,mediumSphere,sphere];
  const pickMaterial = options.batch === false ? null : new THREE.MeshBasicMaterial();
  const bodies = new Map();
  const pickable = [];
  const children = groupBy(nodes, node => node.parentId);
  for (const node of nodes) {
    const body = createBody(node, sphere, pickMaterial);
    body.surface.userData.bodyId = node.id;
    bodies.set(node.id, body);
    if (pickMaterial) continue;
    pickable.push(body.surface);
    scene.add(body.group);
    if (body.orbitEnabled) {
      body.orbit = createOrbit(body);
      scene.add(body.orbit);
    }
  }
  const bodyList = [...bodies.values()];
  for (const body of bodyList) body.orbitParent = bodies.get(body.node.parentId);
  const batches = pickMaterial ? createFullGalaxyBatches(scene,detailGeometries,bodyList,orbitOpacity) : null;
  const labeledBodies = [...bodies.values()].filter(body => body.labelLevel).sort((left, right) =>
    left.labelLevel - right.labelLevel || right.node.importance - left.node.importance);
  const labelMetrics = document.createElement('canvas').getContext('2d');
  const cameraRight = new THREE.Vector3();
  const cameraUp = new THREE.Vector3();
  const viewPosition = new THREE.Vector3();
  let viewportWidth = 1;
  let viewportHeight = 1;
  let labelUnit = 1;
  const center = nodes.find(node => node.type === 'blackhole');
  const accretion = center ? createAccretion() : null;
  if (accretion) scene.add(accretion.group);
  const accretionMaterials = (accretion?.group.children ?? [])
    .filter(({material}) => material.transparent)
    .map(({material}) => ({material, opacity: material.opacity}));

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const hits = [];
  const visibleMeshes = [];
  let tween = null;
  let disposed = false;
  let lastFrame = null;
  let lastFpsTime = performance.now();
  let frameCount = 0;
  let fps = 0;
  let time = 0;
  let elapsed = 0;
  let playing = !options.paused;
  let speed = options.speed ?? 1;
  let cruiseGear = options.cruiseGear ?? 1;
  let view = 'free';
  let hovered = null;
  let selected = null;
  let focusedPoint = null;
  let virtualTopic = null;
  let virtualGroup = null;
  let visibleIds = null;
  let down = null;
  let pendingHover = null;
  let inViewport = true;
  let needsDraw = true;
  const fleet = createStarshipFleet(scene, options.starships || [], bodies);
  if (fleet) pickable.push(...fleet.meshes);
  const scheduler = createFrameScheduler(tick, {isVisible: () => !document.hidden && inViewport && host.isConnected});

  const observer = new ResizeObserver(() => resize());
  observer.observe(host);
  const intersection = new IntersectionObserver(([entry]) => {
    inViewport = entry.isIntersecting;
    syncRendering();
  });
  intersection.observe(host);
  document.addEventListener('visibilitychange', syncRendering);
  controls.addEventListener('change', requestDraw);
  resize();
  updatePositions();
  fleet?.update();

  function requestDraw() {
    needsDraw = true;
    scheduler.request();
  }

  function syncRendering() {
    if (document.hidden || !inViewport) {
      scheduler.pause();
      pendingHover = null;
      lastFrame = null;
      lastFpsTime = performance.now();
      frameCount = 0;
    } else {
      needsDraw = true;
      scheduler.resume();
    }
  }

  function resize() {
    if (disposed) return;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    if (width === viewportWidth && height === viewportHeight) return;
    viewportWidth = width;
    viewportHeight = height;
    camera.aspect = viewportWidth / viewportHeight;
    camera.updateProjectionMatrix();
    labelUnit = 2 / (viewportHeight * camera.projectionMatrix.elements[5]);
    renderer.setSize(viewportWidth, viewportHeight);
    requestDraw();
  }

  function updateBodyDetail() {
    const matrix = camera.matrixWorldInverse.elements;
    const pixels = pixelRatio / labelUnit;
    for (const body of bodies.values()) {
      if (!body.group.visible) continue;
      const {x, y, z} = body.group.position;
      const depth = -(matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14]);
      const radius = body.radius * body.group.scale.x * (body.hasGlow ? 1.5 : 1);
      // At these projected sizes each coarser outline differs from a circle by less than one pixel.
      const projected = depth > camera.near ? radius * pixels / depth : Infinity;
      body.meshDetail = projected <= 8 ? 0 : projected <= 20 ? 1 : 2;
      const geometry = detailGeometries[body.meshDetail];
      body.surface.geometry = geometry;
      if (body.glow) body.glow.geometry = geometry;
    }
  }

  function updateLabels() {
    const distance = camera.position.length();
    const level = distance > 300 ? LABEL_LEVEL.topic : distance < 200 ? LABEL_LEVEL.point : LABEL_LEVEL.group;
    const fontScale = 1 + .24 * THREE.MathUtils.clamp((500 - distance) / 420, 0, 1);
    const occupied = [];
    camera.updateMatrixWorld();
    cameraRight.setFromMatrixColumn(camera.matrixWorld, 0);
    cameraUp.setFromMatrixColumn(camera.matrixWorld, 1);

    function reserve(x, y, halfWidth, halfHeight) {
      const box = {left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight};
      if (box.left < 0 || box.right > viewportWidth || box.top < 0 || box.bottom > viewportHeight) return false;
      const overlaps = occupied.some(other => box.left < other.right + 2 && box.right > other.left - 2 &&
        box.top < other.bottom + 2 && box.bottom > other.top - 2);
      if (overlaps) return false;
      occupied.push(box);
      return true;
    }

    for (const body of labeledBodies) {
      const {labelLevel} = body;
      if (body.label) body.label.visible = false;
      if (!body.group.visible || labelLevel > level) continue;
      viewPosition.copy(body.group.position).applyMatrix4(camera.matrixWorldInverse);
      const depth = -viewPosition.z;
      if (depth <= camera.near || depth >= camera.far) continue;
      const layout = body.labelLayout ??= measureLabel(labelMetrics, body.node.name, labelLevel);
      const width = layout.width * fontScale, height = layout.height * fontScale;
      const worldPerPixel = labelUnit * depth;
      const x = viewportWidth / 2 + viewPosition.x / worldPerPixel;
      const y = viewportHeight / 2 - viewPosition.y / worldPerPixel;
      const radius = Math.min(60, body.radius * body.group.scale.x / worldPerPixel);
      let horizontal = 0;
      let vertical = -(radius + height / 2 + 4);
      if (!reserve(x, y + vertical, width / 2, height / 2)) {
        vertical = -vertical;
        if (!reserve(x, y + vertical, width / 2, height / 2)) {
          if (labelLevel !== LABEL_LEVEL.topic) continue;
          vertical = 0;
          horizontal = radius + width / 2 + 4;
          if (!reserve(x + horizontal, y, width / 2, height / 2)) {
            horizontal = -horizontal;
            if (!reserve(x + horizontal, y, width / 2, height / 2)) continue;
          }
        }
      }
      // A label outside the current distance tier or covered by others does not need a texture yet.
      if (!body.label) {
        body.label = createLabel(layout, labelColor(body.color), labelLevel);
        body.label.material.opacity = body.fade;
        scene.add(body.label);
      }
      const label = body.label;
      label.position.copy(body.group.position)
        .addScaledVector(cameraRight, horizontal * worldPerPixel)
        .addScaledVector(cameraUp, -vertical * worldPerPixel);
      label.scale.set(width * labelUnit, height * labelUnit, 1);
      label.visible = true;
    }
  }

  function detail(body) {
    if (!body) return null;
    if (body.node.kind === 'starship') return {...body.node, position: body.position.toArray()};
    return {...body.node, orbitParams: {...body.node.orbitParams}, position: body.group.position.toArray(),
      children: (children.get(body.node.id) ?? []).map(({id, name, type}) => ({id, name, type}))};
  }

  function updatePositions() {
    for (const body of bodies.values()) {
      const params = body.node.orbitParams;
      const orbitalTime = params.resonanceCycle ? time % params.resonanceCycle : time;
      params.orbitAngle = body.angleAtZero + params.orbitSpeed * orbitalTime;
      const parent = bodies.get(params.parentId);
      orbitalPosition(params, params.orbitAngle, body.group.position);
      if (parent) body.group.position.add(parent.group.position);
    }
    if (!batches) {
      for (const body of bodyList) {
        if (body.orbit && body.orbitParent) body.orbit.position.copy(body.orbitParent.group.position);
      }
    }
    if (accretion) accretion.disk.rotation.z = time * .1;
  }

  function tick(now) {
    if (disposed) return;
    const delta = lastFrame === null ? 0 : Math.min((now - lastFrame) / 1000, .1);
    lastFrame = now;
    if (playing) {
      elapsed += delta;
      time += delta * speed;
      updatePositions();
      fleet?.update(delta, speed * cruiseGear);
      starfield.material.uniforms.uTime.value = elapsed;
    }
    const transitioning = !!tween;
    if (tween) {
      const progress = Math.min(1, (now - tween.start) / tween.duration);
      const eased = progress < .5 ? 4 * progress ** 3 : 1 - (-2 * progress + 2) ** 3 / 2;
      camera.position.lerpVectors(tween.fromPosition, tween.position, eased);
      controls.target.lerpVectors(tween.fromTarget, tween.target, eased);
      if (progress === 1) {
        const done = tween.done;
        cancelTween();
        done?.();
      }
    }
    const cameraChanged = controls.update();
    if (pendingHover) {
      const point = pendingHover;
      pendingHover = null;
      hover(bodyAt(point), point);
    }
    if (!(playing || transitioning || cameraChanged || needsDraw)) {
      lastFrame = null;
      return false;
    }
    needsDraw = false;
    updateLabels();
    updateBodyDetail();
    batches?.update(camera);
    renderer.render(scene, camera);
    frameCount++;
    if (now - lastFpsTime >= 1000) {
      fps = frameCount;
      frameCount = 0;
      lastFpsTime = now;
    }
    options.onFrame?.(getState());
    return playing || !!tween || cameraChanged;
  }

  function getState() {
    return {time, elapsed, distance: camera.position.length(), fps, playing, paused: !playing, speed, cruiseGear, view,
      selectedId: selected?.node.id ?? null, focusedTopic: focusedTopic(), focusedGroup: focusedGroup(), focusedPoint,
      focusedStarship: focusedStarship()?.node.id ?? null};
  }

  function bodyAt(event) {
    const rect = canvas.getBoundingClientRect();
    mouse.set((event.clientX - rect.left) / rect.width * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    camera.updateMatrixWorld();
    scene.updateMatrixWorld();
    raycaster.setFromCamera(mouse, camera);
    visibleMeshes.length = 0;
    hits.length = 0;
    if (batches) {
      for (const body of bodyList) {
        const radius = body.radius * body.group.scale.x;
        if (!body.group.visible || raycaster.ray.distanceSqToPoint(body.group.position) > radius * radius) continue;
        body.group.updateMatrixWorld(true);
        visibleMeshes.push(body.surface);
      }
    }
    for (const mesh of pickable) if (mesh.visible && mesh.parent.visible) visibleMeshes.push(mesh);
    const [hit] = raycaster.intersectObjects(visibleMeshes, false, hits);
    if (!hit) return null;
    return fleet?.meshes.includes(hit.object) ? fleet.pick(hit.object, hit.instanceId) : bodies.get(hit.object.userData.bodyId);
  }

  function hover(body, event) {
    if (hovered !== body) {
      const previous = hovered;
      hovered = body;
      paintBodySurface(previous);
      paintBodySurface(hovered);
      canvas.style.cursor = body ? 'pointer' : '';
      highlightShip();
      needsDraw = true;
    }
    options.onHover?.(detail(body), event ? {x: event.clientX, y: event.clientY} : null);
  }

  function focusedTopic() {
    const node = selected?.node;
    const isTopic = node?.kind === 'topic' || (node?.kind === 'scope' && node.group === undefined);
    return virtualTopic ?? (isTopic ? node.topic ?? null : null);
  }

  function focusedGroup() {
    if (virtualGroup !== null) return virtualGroup;
    const node = selected?.node;
    if (node?.kind === 'group') return node.id;
    return node?.kind === 'scope' && node.group !== undefined ? referenceGroupId(node.topic, node.group) : null;
  }

  function focusedStarship() {
    return selected?.node.kind === 'starship' ? selected : null;
  }

  function isShipEndpoint(ship, id) {
    return id === ship?.node.sourceId || id === ship?.node.targetId;
  }

  function highlightShip() {
    const active = focusedStarship() ?? (focusedPoint === null && hovered?.node.kind === 'starship' ? hovered : null);
    fleet?.highlight(active);
  }

  function paintBodySurface(body) {
    if (!body?.surface) return;
    const active = focusedPoint === null && body === selected && body.node.kind === 'point';
    const color = active ? 0x00ff88 : body.color;
    const surfaceColor = body.surfaceColor.set(color);
    if (body === hovered) surfaceColor.lerp(WHITE, .22);
    // Emphasize selections by dimming the opaque surface so it can still hide objects behind it.
    surfaceColor.multiplyScalar(body.fade ** 2.2);
    if (body.hasGlow) {
      body.glowColor.set(color);
      body.glowOpacity = body.fade * (active ? .9 : GLOW_OPACITY);
      if (body.glow) body.glow.material.opacity = body.glowOpacity;
    }
  }

  function paintSelection() {
    const topic = focusedTopic();
    const group = focusedGroup();
    const ship = focusedStarship();
    const matches = node => {
      if (ship) return isShipEndpoint(ship, node.id);
      if (focusedPoint !== null) return node.id === focusedPoint;
      if (selected && options.matchesHierarchy) return options.matchesHierarchy(node.id, selected.node.id);
      if (group !== null) return referenceGroupId(node.topic, node.group) === group;
      return topic === null || node.topic === topic;
    };
    syncBodyVisibility();
    if (hovered?.group?.visible === false) hover(null, null);
    for (const body of bodies.values()) {
      const fade = matches(body.node) ? 1 : DIMMED_OPACITY;
      body.fade = fade;
      paintBodySurface(body);
      if (body.label) body.label.material.opacity = fade;
      if (body.orbit) body.orbit.material.opacity = fade * (orbitOpacity[body.node.type] ?? .06);
    }
    const coreFade = center && !matches(center) ? DIMMED_OPACITY : 1;
    for (const {material, opacity} of accretionMaterials) {
      material.opacity = opacity * coreFade;
    }
    if (ship) fleet?.emphasis(entry => entry === ship, DIMMED_OPACITY);
    else if (focusedPoint !== null) fleet?.emphasis(() => false, DIMMED_OPACITY);
    else fleet?.emphasis(entry => matches(entry.source.node) || matches(entry.target.node));
    highlightShip();
    requestDraw();
  }

  function select(id, {notify = true, pointFocus = false} = {}) {
    virtualTopic = null;
    virtualGroup = null;
    selected = bodies.get(id) ?? fleet?.entries.get(id) ?? null;
    focusedPoint = pointFocus && selected?.node.kind === 'point' ? id : null;
    if ((selected && options.matchesHierarchy) || focusedTopic() !== null || focusedGroup() !== null || focusedPoint !== null || focusedStarship()) cancelTween();
    paintSelection();
    const data = detail(selected);
    if (notify) options.onSelect?.(data);
    return data;
  }

  function setTopicFocus(topicId, {notify = true} = {}) {
    cancelTween();
    selected = null;
    focusedPoint = null;
    virtualTopic = topicId ?? null;
    virtualGroup = null;
    paintSelection();
    if (notify) options.onSelect?.(null);
  }

  function setGroupFocus(groupId) {
    cancelTween();
    selected = null;
    focusedPoint = null;
    virtualTopic = null;
    virtualGroup = groupId;
    paintSelection();
    options.onSelect?.(null);
  }

  function cancelTween() {
    if (!tween) return;
    controls.enableDamping = tween.damping;
    tween = null;
  }

  function moveCamera(position, target, duration, done) {
    cancelTween();
    if (!duration) {
      camera.position.copy(position);
      controls.target.copy(target);
      controls.update();
      done?.();
      return;
    }
    tween = {position, target, duration, done, start: performance.now(), damping: controls.enableDamping,
      fromPosition: camera.position.clone(), fromTarget: controls.target.clone()};
    controls.enableDamping = false;
    requestDraw();
  }

  function focus(id, {immediate = false, select: activate = true, pointFocus = false} = {}) {
    const body = bodies.get(id);
    if (!body) return false;
    const target = body.group.position.clone();
    const offset = immediate ? new THREE.Vector3(0, 50, 100) : new THREE.Vector3(0, 30, 60);
    moveCamera(target.clone().add(offset), target, immediate ? 0 : 600, activate ? () => select(id, {pointFocus}) : null);
    return true;
  }

  function setView(preset) {
    view = Object.hasOwn(CAMERAS, preset) ? preset : 'free';
    moveCamera(new THREE.Vector3().fromArray(CAMERAS[view]).multiplyScalar(distanceFactor), new THREE.Vector3(), 800);
  }

  function setTime(value) {
    if (Number.isFinite(value)) time = Math.max(0, value);
    updatePositions();
    fleet?.update();
    requestDraw();
  }

  function captureNavigation() {
    return {time, elapsed, view, selectedId: selected?.node.id ?? null, focusedPoint,
      virtualTopic, virtualGroup, patrols: fleet?.capturePatrols()};
  }

  function restoreNavigation(snapshot) {
    cancelTween();
    time = snapshot.time;
    elapsed = snapshot.elapsed;
    view = snapshot.view;
    starfield.material.uniforms.uTime.value = elapsed;
    updatePositions();
    if (snapshot.patrols) fleet?.restorePatrols(snapshot.patrols);
    else fleet?.update();
    if (snapshot.virtualTopic !== null) setTopicFocus(snapshot.virtualTopic);
    else if (snapshot.virtualGroup !== null) setGroupFocus(snapshot.virtualGroup);
    else select(snapshot.selectedId, {pointFocus: snapshot.focusedPoint !== null});
  }

  function syncBodyVisibility() {
    const ship = focusedStarship();
    for (const [id, body] of bodies) {
      const included = !visibleIds || visibleIds.has(id);
      body.group.visible = included || id === focusedPoint || isShipEndpoint(ship, id);
      body.orbitVisible = included;
      if (!body.group.visible && body.label) body.label.visible = false;
      if (body.orbit) body.orbit.visible = included;
    }
    if (accretion) accretion.group.visible = !visibleIds || visibleIds.has(center.id);
  }

  function setFilter(ids) {
    const next = ids == null ? null : new Set(ids);
    const hidesFocusedPoint = focusedPoint !== null && (!visibleIds || visibleIds.has(focusedPoint)) && next && !next.has(focusedPoint);
    visibleIds = next;
    syncBodyVisibility();
    fleet?.filter(visibleIds);
    const shows = entry => entry.group?.visible ?? fleet?.isVisible(entry);
    if (hovered && !shows(hovered)) hover(null, null);
    if (hidesFocusedPoint || (selected && !shows(selected))) select(null);
    requestDraw();
  }

  function pointerDown(event) {
    pendingHover = null;
    down = {x: event.clientX, y: event.clientY, dragged: false};
    cancelTween();
  }

  function pointerMove(event) {
    if (event.buttons) {
      pendingHover = null;
      if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) down.dragged = true;
      if (hovered) {
        hover(null, null);
        requestDraw();
      }
      return;
    }
    pendingHover = {clientX: event.clientX, clientY: event.clientY};
    scheduler.request();
  }

  function pointerClick(event) {
    if (down && (down.dragged || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5)) return;
    select(bodyAt(event)?.node.id ?? null, {pointFocus: true});
  }

  function pointerLeave() {
    pendingHover = null;
    if (hovered) {
      hover(null, null);
      requestDraw();
    }
  }

  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointermove', pointerMove);
  canvas.addEventListener('pointerleave', pointerLeave);
  canvas.addEventListener('click', pointerClick);
  canvas.addEventListener('wheel', cancelTween);

  function getAuditSnapshot() {
    const snapshot = {bodies: [], ships: [], drawCalls: renderer.info.render.calls};
    for (const body of bodyList) {
      if (body.group.visible) snapshot.bodies.push({
        id:body.node.id, position:body.group.position.toArray(), radius:body.radius * body.group.scale.x,
      });
    }
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3(), scale = new THREE.Vector3();
    for (const mesh of fleet?.meshes ?? []) {
      const bounds = mesh.geometry.boundingSphere;
      if (!mesh.visible || !bounds) continue;
      for (let index = 0; index < mesh.count; index++) {
        const ship = fleet.pick(mesh,index);
        if (!ship) continue;
        mesh.getMatrixAt(index,matrix);
        position.copy(bounds.center).applyMatrix4(matrix);
        scale.setFromMatrixScale(matrix);
        const radius = bounds.radius * Math.max(scale.x,scale.y,scale.z);
        if (radius > .001) snapshot.ships.push({id:ship.node.id, position:position.toArray(), radius});
      }
    }
    return snapshot;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    scheduler.dispose();
    observer.disconnect();
    intersection.disconnect();
    document.removeEventListener('visibilitychange', syncRendering);
    controls.removeEventListener('change', requestDraw);
    controls.dispose();
    canvas.removeEventListener('pointerdown', pointerDown);
    canvas.removeEventListener('pointermove', pointerMove);
    canvas.removeEventListener('pointerleave', pointerLeave);
    canvas.removeEventListener('click', pointerClick);
    canvas.removeEventListener('wheel', cancelTween);
    batches?.dispose();
    pickMaterial?.dispose();
    for (const mesh of fleet?.meshes || []) mesh.dispose();
    const geometries = new Set([sphere, smallSphere, mediumSphere]);
    const materials = new Set();
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) {
      material.map?.dispose();
      material.dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return {canvas, camera, controls, dispose, resize, getState, setView, setTime, setFilter, select, setTopicFocus, setGroupFocus, focus,
    captureNavigation, restoreNavigation, getAuditSnapshot,
    setPaused: paused => { playing = !paused; lastFrame = null; requestDraw(); },
    setSpeed: value => { if (Number.isFinite(value) && value > 0) { speed = value; requestDraw(); } },
    setCruiseGear: value => { if (Number.isInteger(value) && value >= 1 && value <= 3) { cruiseGear = value; requestDraw(); } },
    seek: seconds => { if (Number.isFinite(seconds)) setTime(time + seconds); },
    getBody: id => detail(bodies.get(id) ?? fleet?.entries.get(id)),
    getBodies: () => [...bodies.values(), ...(fleet?.entries.values() || [])].map(detail),
  };
}
