import * as THREE from './assets/vendor/three/three.module.js';
import {createStarshipModel} from './galaxy-starship-model.js';

const LENGTH = 8.5;
// Travel uses a fixed phase span while its duration follows the current route length.
const LEG = 9.5;
const TURN = .85;
const RETURN = LEG + TURN;
const HOME = RETURN + LEG;
const CYCLE = HOME + TURN;
const MIN_TURN_SECONDS = .16;
const ACCELERATE = .19;
const BRAKE = .23;
const CRUISE = 1 / (1 - (ACCELERATE + BRAKE) / 2);
const CRUISE_AU_PER_SECOND = 12;
const PATROL_TIME_SCALE = .25;
const ARC_SEGMENTS = 24;
const SAMPLES = 25;
const CLEARANCE = .15;
const HOLD_SECONDS = .24;
const BODY_CELL_WIDTH = 52;
const MAX_BODY_CELL_SPAN = 64;
const UP = new THREE.Vector3(0, 1, 0);
const ALTERNATE_UP = new THREE.Vector3(0, 0, 1);
const SHIP_SIZE = new THREE.Vector3().setScalar(LENGTH / 2);

function phaseFor(id) {
  let hash = 2166136261;
  for (const character of id) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return ((hash >>> 0) / 0x100000000) * CYCLE;
}

function advance(phase, seconds, rate, arcLength) {
  const flightRate = LEG * CRUISE_AU_PER_SECOND * rate / (Math.max(arcLength, 1e-6) * CRUISE);
  const turnRate = Math.min(rate, TURN / MIN_TURN_SECONDS);
  const cycleTime = 2 * (LEG / flightRate + TURN / turnRate);
  if (seconds >= cycleTime) seconds %= cycleTime;
  while (seconds > 0) {
    const end = phase < LEG ? LEG : phase < RETURN ? RETURN : phase < HOME ? HOME : CYCLE;
    const legRate = end === RETURN || end === CYCLE ? turnRate : flightRate;
    const remaining = (end - phase) / legRate;
    if (seconds < remaining) return phase + seconds * legRate;
    seconds -= remaining;
    phase = end === CYCLE ? 0 : end;
  }
  return phase;
}

function easeLeg(fraction) {
  if (fraction < ACCELERATE) return CRUISE * fraction ** 2 / (2 * ACCELERATE);
  if (fraction > 1 - BRAKE) return 1 - CRUISE * (1 - fraction) ** 2 / (2 * BRAKE);
  return CRUISE * (fraction - ACCELERATE / 2);
}

function turnAngle(fraction) {
  return Math.PI * fraction ** 2 * (3 - 2 * fraction);
}

function positionAlong(entry, fraction, position) {
  const rest = 1 - fraction;
  return position.copy(entry.start).multiplyScalar(rest ** 2)
    .addScaledVector(entry.control, 2 * rest * fraction).addScaledVector(entry.end, fraction ** 2);
}

function parameterAtDistance(entry, distanceFraction) {
  if (distanceFraction <= 0 || entry.arcLength <= 0) return 0;
  if (distanceFraction >= 1) return 1;
  const distance = distanceFraction * entry.arcLength;
  const cumulative = entry.arcDistances;
  let low = 0, high = ARC_SEGMENTS;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (cumulative[middle] <= distance) low = middle;
    else high = middle;
  }
  const segment = cumulative[high] - cumulative[low];
  return (low + (segment > 0 ? (distance - cumulative[low]) / segment : 0)) / ARC_SEGMENTS;
}

function makeRoute() {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SAMPLES * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(SAMPLES), 1).setUsage(THREE.DynamicDrawUsage));
  const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({color: 0x83e6ff, transparent: true,
    opacity: .68, dashSize: 2.6, gapSize: 1.7, depthWrite: false}));
  line.name = 'galaxy-starship-route';
  line.visible = false;
  line.frustumCulled = false;
  return line;
}

// Work in relative coordinates so a moving obstacle's chord is tested at the
// same instants as the patrol. A zero-length step is the current-pose test.
function clearsChord(from, to, obstacleFrom, obstacleTo, envelope) {
  const x = from.x - obstacleFrom.x, y = from.y - obstacleFrom.y, z = from.z - obstacleFrom.z;
  const endX = to.x - obstacleTo.x, endY = to.y - obstacleTo.y, endZ = to.z - obstacleTo.z;
  if ((x > envelope && endX > envelope) || (x < -envelope && endX < -envelope) ||
      (y > envelope && endY > envelope) || (y < -envelope && endY < -envelope) ||
      (z > envelope && endZ > envelope) || (z < -envelope && endZ < -envelope)) return true;
  const dx = endX - x, dy = endY - y, dz = endZ - z;
  const span = dx * dx + dy * dy + dz * dz;
  const time = span ? Math.max(0, Math.min(1, -(x * dx + y * dy + z * dz) / span)) : 0;
  return (x + dx * time) ** 2 + (y + dy * time) ** 2 + (z + dz * time) ** 2 >= envelope ** 2;
}

function bodyRadius(body) {
  const scale = body.group.scale;
  return body.radius * (scale ? Math.max(scale.x,scale.y,scale.z) : 1);
}

// The XZ index can only rule out separated swept envelopes. It leaves the
// simultaneous three-dimensional chord test unchanged, including altitude.
function createBodyGrid(obstacles, hullRadius) {
  const cells = new Map();
  const recycled = [], large = [];
  let revision = 0;
  const cell = value => Math.floor(value / BODY_CELL_WIDTH);
  const key = (x,z) => x * 1_048_576 + z;

  function build(moving) {
    for (const list of cells.values()) {
      list.length = 0;
      recycled.push(list);
    }
    cells.clear();
    large.length = 0;
    for (const obstacle of obstacles) {
      const {body,previous,wasVisible} = obstacle;
      if (body.group.visible === false) continue;
      const position = body.group.position;
      const start = moving && wasVisible ? previous : position;
      const padded = bodyRadius(body) + hullRadius + CLEARANCE + 1e-7;
      const x0 = cell(Math.min(start.x,position.x) - padded), x1 = cell(Math.max(start.x,position.x) + padded);
      const z0 = cell(Math.min(start.z,position.z) - padded), z1 = cell(Math.max(start.z,position.z) + padded);
      if (![x0,x1,z0,z1].every(Number.isSafeInteger) || (x1-x0+1)*(z1-z0+1) > MAX_BODY_CELL_SPAN) {
        large.push(obstacle);
        continue;
      }
      for (let x=x0; x<=x1; x++) for (let z=z0; z<=z1; z++) {
        const location = key(x,z);
        let list = cells.get(location);
        if (!list) {
          list = recycled.pop() ?? [];
          cells.set(location,list);
        }
        list.push(obstacle);
      }
    }
  }

  function every(from,to,check) {
    const x0 = cell(Math.min(from.x,to.x)), x1 = cell(Math.max(from.x,to.x));
    const z0 = cell(Math.min(from.z,to.z)), z1 = cell(Math.max(from.z,to.z));
    if (![x0,x1,z0,z1].every(Number.isSafeInteger) || (x1-x0+1)*(z1-z0+1)>MAX_BODY_CELL_SPAN) return obstacles.every(check);
    if (!large.every(check)) return false;
    const queried = ++revision;
    for (let x=x0; x<=x1; x++) for (let z=z0; z<=z1; z++) {
      const list = cells.get(key(x,z));
      if (!list) continue;
      for (const obstacle of list) {
        if (obstacle.query === queried) continue;
        obstacle.query = queried;
        if (!check(obstacle)) return false;
      }
    }
    return true;
  }
  return {build,every};
}

export function createStarshipFleet(scene, ships, bodies) {
  const entries = new Map();
  for (const node of ships) {
    const source = bodies.get(node.sourceId), target = bodies.get(node.targetId);
    if (source && target) entries.set(node.id, {node, source, target, phase: phaseFor(node.id),
      position: new THREE.Vector3(), start: new THREE.Vector3(), end: new THREE.Vector3(), control: new THREE.Vector3(),
      sourceAnchor: new THREE.Vector3(), targetAnchor: new THREE.Vector3(), rise: UP.clone(),
      arcDistances: new Float64Array(ARC_SEGMENTS + 1), arcLength: 0, heading: new THREE.Quaternion(),
      previous: new THREE.Vector3(), nominal: new THREE.Vector3(), rendered: false, heldFor: 0});
  }
  if (!entries.size) return null;

  const model = createStarshipModel();
  const bounds = model.geometry.boundingSphere;
  const hullRadius = (bounds.radius + bounds.center.length()) * SHIP_SIZE.x;
  const mesh = new THREE.InstancedMesh(model.geometry, model.material, entries.size);
  mesh.name = 'galaxy-starship-fleet';
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const route = makeRoute();
  scene.add(mesh, route);

  const axis = new THREE.Vector3(), rise = new THREE.Vector3();
  const forward = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3();
  const tangent = new THREE.Vector3(), sample = new THREE.Vector3(), previous = new THREE.Vector3();
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion();
  const color = new THREE.Color();
  const visibleEntries = [];
  const requestedEntries = [];
  const obstacles = [...bodies.values()].map(body => ({body, previous: new THREE.Vector3(), wasVisible: false}));
  const bodyGrid = obstacles.length >= 80 && entries.size >= 8 ? createBodyGrid(obstacles,hullRadius) : null;
  const proposed = new THREE.Vector3(), proposedHeading = new THREE.Quaternion();
  const clearance = {tracked:entries.size, visible:0, holding:0, deferred:0};
  mesh.userData.patrolClearance = clearance;
  mesh.userData.hullRadius = hullRadius;
  const visibleSet = new Set();
  let highlighted = null;
  let matches = null;
  let fadeBrightness = .24;

  function dock(output, body, direction, span) {
    const clearance = body.radius + hullRadius + 1.8;
    const forwardClearance = Math.min(clearance, span * .24);
    const lift = Math.sqrt(clearance ** 2 - forwardClearance ** 2) + 1;
    output.copy(body.group.position).addScaledVector(axis, direction * forwardClearance).addScaledVector(rise, lift);
  }

  function prepareRoute(entry) {
    const source = entry.source.group.position, target = entry.target.group.position;
    if (entry.arcLength > 0 && entry.sourceAnchor.equals(source) && entry.targetAnchor.equals(target)) return;
    entry.sourceAnchor.copy(source);
    entry.targetAnchor.copy(target);
    axis.subVectors(target, source);
    const span = axis.length();
    if (span < .001) axis.set(1, 0, 0);
    else axis.divideScalar(span);
    // Carry the route plane with its moving endpoints, including near-vertical alignments.
    rise.copy(entry.rise).addScaledVector(axis, -entry.rise.dot(axis));
    if (rise.lengthSq() < .0001) {
      const normal = Math.abs(axis.y) < .98 ? UP : ALTERNATE_UP;
      rise.copy(normal).addScaledVector(axis, -normal.dot(axis));
    }
    entry.rise.copy(rise.normalize());
    dock(entry.start, entry.source, 1, span);
    dock(entry.end, entry.target, -1, span);
    if (span < .001) entry.end.addScaledVector(axis, .001);
    entry.control.copy(entry.start).lerp(entry.end, .5).addScaledVector(rise, THREE.MathUtils.clamp(span * .18, 7, 42));
    let length = 0;
    previous.copy(entry.start);
    for (let index = 1; index <= ARC_SEGMENTS; index++) {
      positionAlong(entry, index / ARC_SEGMENTS, sample);
      length += sample.distanceTo(previous);
      entry.arcDistances[index] = length;
      previous.copy(sample);
    }
    entry.arcLength = length;
  }

  function locate(entry) {
    const phase = entry.phase;
    let distanceFraction, rotation;
    if (phase < LEG) {
      distanceFraction = easeLeg(phase / LEG);
      rotation = 0;
    } else if (phase < RETURN) {
      distanceFraction = 1;
      rotation = turnAngle((phase - LEG) / TURN);
    } else if (phase < HOME) {
      distanceFraction = 1 - easeLeg((phase - RETURN) / LEG);
      rotation = Math.PI;
    } else {
      distanceFraction = 0;
      rotation = Math.PI + turnAngle((phase - HOME) / TURN);
    }
    const fraction = parameterAtDistance(entry, distanceFraction);
    positionAlong(entry, fraction, proposed);
    forward.subVectors(entry.control, entry.start).multiplyScalar(1 - fraction)
      .addScaledVector(tangent.subVectors(entry.end, entry.control), fraction).normalize();
    side.crossVectors(forward, entry.rise).normalize();
    up.crossVectors(side, forward);
    proposedHeading.setFromRotationMatrix(matrix.makeBasis(forward, up, side)).multiply(turn.setFromAxisAngle(UP, rotation));
  }

  function paintRoute() {
    route.visible = visibleSet.has(highlighted);
    if (!route.visible) return;
    const points = route.geometry.attributes.position;
    const distances = route.geometry.attributes.lineDistance;
    let length = 0;
    for (let index = 0; index < SAMPLES; index++) {
      positionAlong(highlighted, index / (SAMPLES - 1), sample);
      if (index) length += sample.distanceTo(previous);
      previous.copy(sample);
      points.setXYZ(index, sample.x, sample.y, sample.z);
      distances.setX(index, length);
    }
    points.needsUpdate = true;
    distances.needsUpdate = true;
  }

  function update(seconds = 0, rate = 0) {
    const moving = Number.isFinite(seconds) && seconds > 0 && Number.isFinite(rate) && rate > 0;
    bodyGrid?.build(moving);
    clearance.holding = 0;
    visibleEntries.length = 0;
    for (const entry of requestedEntries) {
      const retained = moving && entry.rendered;
      entry.previous.copy(entry.position);
      prepareRoute(entry);
      if (moving) entry.phase = advance(entry.phase, seconds * PATROL_TIME_SCALE, rate, entry.arcLength);
      locate(entry);
      const nominalStep = proposed.distanceTo(entry.nominal);
      entry.nominal.copy(proposed);
      const resumesSmoothly = !retained || entry.heldFor === 0 ||
        entry.previous.distanceTo(proposed) <= Math.max(.2,nominalStep * 1.6);
      const origin = retained ? entry.previous : proposed;
      if (resumesSmoothly && clearForPatrol(origin, proposed, retained)) {
        entry.position.copy(proposed);
        entry.heading.copy(proposedHeading);
        entry.heldFor = 0;
        entry.rendered = true;
        entry.swept = retained;
      } else if (retained && entry.heldFor < HOLD_SECONDS && clearForPatrol(origin, origin, true)) {
        entry.heldFor += seconds;
        entry.swept = true;
        clearance.holding++;
      } else {
        // Keep the patrol clock running offscreen. Reappear on the original
        // curve only when the flight envelope is clear again.
        entry.position.copy(proposed);
        entry.heading.copy(proposedHeading);
        entry.rendered = false;
        entry.heldFor = 0;
      }
      if (entry.rendered) visibleEntries.push(entry);
    }
    for (const obstacle of obstacles) {
      obstacle.wasVisible = obstacle.body.group.visible !== false;
      if (obstacle.wasVisible) obstacle.previous.copy(obstacle.body.group.position);
    }
    clearance.visible = visibleEntries.length;
    clearance.deferred = requestedEntries.length - clearance.visible;
    paintPositions();
  }

  function clearForPatrol(from, to, swept) {
    const clearsBody = ({body,previous,wasVisible}) => {
      if (body.group.visible === false) return true;
      const position = body.group.position;
      return clearsChord(from,to,swept && wasVisible ? previous : position,position,bodyRadius(body)+hullRadius+CLEARANCE);
    };
    if (!(bodyGrid ? bodyGrid.every(from,to,clearsBody) : obstacles.every(clearsBody))) return false;
    for (const peer of visibleEntries) {
      const previous = swept && peer.swept ? peer.previous : peer.position;
      if (!clearsChord(from,to,previous,peer.position,2*hullRadius+CLEARANCE)) return false;
    }
    return true;
  }

  function paintPositions() {
    const relations = mesh.userData.relationIds ??= [];
    relations.length = visibleEntries.length;
    for (let index = 0; index < visibleEntries.length; index++) {
      const entry = visibleEntries[index];
      mesh.setMatrixAt(index, matrix.compose(entry.position, entry.heading, SHIP_SIZE));
      color.setScalar(!matches || matches(entry) ? 1 : fadeBrightness);
      mesh.setColorAt(index, color);
      relations[index] = entry.node.relationId;
    }
    if (visibleEntries.length) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.boundingSphere = null;
    }
    mesh.count = visibleEntries.length;
    mesh.visible = mesh.count > 0;
    paintRoute();
  }

  function filter(ids) {
    requestedEntries.length = 0;
    visibleSet.clear();
    for (const entry of entries.values()) {
      if (ids && !ids.has(entry.node.id)) {
        entry.rendered = false;
        continue;
      }
      visibleSet.add(entry);
      requestedEntries.push(entry);
    }
    update();
  }

  function capturePatrols() {
    return Array.from(entries.values(), ({node, phase, rise}) => [node.id, phase, rise.toArray()]);
  }

  function restorePatrols(snapshot) {
    if (!Array.isArray(snapshot)) return;
    for (const patrol of snapshot) {
      if (!Array.isArray(patrol)) continue;
      const [id, phase, direction] = patrol;
      const entry = entries.get(id);
      if (!entry || !Number.isFinite(phase) || phase < 0 || phase > CYCLE
        || !Array.isArray(direction) || direction.length !== 3 || !direction.every(Number.isFinite)) continue;
      const length = Math.hypot(...direction);
      if (!Number.isFinite(length) || Math.abs(length - 1) > 1e-6) continue;
      entry.phase = phase === CYCLE ? 0 : phase;
      entry.rise.fromArray(direction);
      // Rebuild the arc with the restored direction even if its endpoints stayed put.
      entry.arcLength = 0;
    }
    update();
  }

  filter(null);
  return {mesh, meshes: [mesh], entries, update, filter, capturePatrols, restorePatrols, isVisible: entry => visibleSet.has(entry),
    clearanceSnapshot: () => ({...clearance}),
    pick: (batchMesh, index) => batchMesh === mesh ? visibleEntries[index] : undefined,
    highlight(entry) { highlighted = entry; paintRoute(); },
    emphasis(predicate, opacity = 1) {
      matches = predicate;
      fadeBrightness = opacity < 1 ? opacity ** 2.2 : .24;
      paintPositions();
    }};
}
