const TAU = 2 * Math.PI;
const CLEARANCE = .12;

function pose(node, parent, axis, phase, harmonic, wave, steps, depth) {
  const eccentricity = node.orbitParams.orbitEccentricity;
  const inclination = Math.sin(node.orbitParams.orbitInclination);
  const semilatus = axis * (1 - eccentricity ** 2);
  const cosPhase = Math.cos(phase), sinPhase = Math.sin(phase);
  const path = new Float64Array(3 * (steps + 1));
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0, j = 0; i < steps; i++, j += 3) {
    const cos = wave[2 * i] * cosPhase - wave[2 * i + 1] * sinPhase;
    const sin = wave[2 * i + 1] * cosPhase + wave[2 * i] * sinPhase;
    const distance = semilatus / (1 + eccentricity * cos);
    const z = distance * sin;
    const x = distance * cos + (parent?.path[j] ?? 0);
    const y = z * inclination + (parent?.path[j + 1] ?? 0);
    const worldZ = z + (parent?.path[j + 2] ?? 0);
    path[j] = x; path[j + 1] = y; path[j + 2] = worldZ;
    box[0] = Math.min(box[0],x); box[3] = Math.max(box[3],x);
    box[1] = Math.min(box[1],y); box[4] = Math.max(box[4],y);
    box[2] = Math.min(box[2],worldZ); box[5] = Math.max(box[5],worldZ);
  }
  path.set(path.subarray(0,3),3 * steps);
  const ratio = eccentricity / (1 - eccentricity);
  // For r(θ) = p/(1+e cosθ), bound |(r u)''| by |r''|+2|r'|+r.
  const curvature = axis * (1 + eccentricity) * (1 + 3 * ratio + 2 * ratio ** 2) * Math.hypot(1,inclination);
  const deviation = curvature * (harmonic * TAU / steps) ** 2 / 8;
  return {parent,depth,path,box,deviation,sweptDeviation: deviation + (parent?.sweptDeviation ?? 0),
    inner:axis * (1-eccentricity),outer:axis * (1+eccentricity) * Math.hypot(1,inclination)};
}

function relativeDeviation(a,b) {
  let total = 0;
  while (a !== b) {
    if (a && (!b || a.depth >= b.depth)) {
      total += a.deviation;
      a = a.parent;
    } else {
      total += b.deviation;
      b = b.parent;
    }
  }
  return total;
}

function clearanceTo(a,b,gap,cutoff) {
  if (a.parent === b.parent && (a.inner - b.outer >= gap || b.inner - a.outer >= gap)) return Infinity;
  const margin = gap + a.sweptDeviation + b.sweptDeviation;
  for (let i = 0; i < 3; i++) {
    if (a.box[i + 3] + margin < b.box[i] || b.box[i + 3] + margin < a.box[i]) return Infinity;
  }
  // Relative motion lies within a curvature-bounded tube around each chord.
  // Shared ancestors cancel, so their motion does not inflate these tubes.
  const required = gap + relativeDeviation(a,b);
  const limit = required ** 2;
  const early = Math.max(0,required+cutoff) ** 2;
  const p = a.path, q = b.path;
  let x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2];
  let worst = Infinity;
  for (let i = 3; i < p.length; i += 3) {
    const endX = p[i] - q[i], endY = p[i + 1] - q[i + 1], endZ = p[i + 2] - q[i + 2];
    if (!((x > required && endX > required) || (x < -required && endX < -required) ||
          (y > required && endY > required) || (y < -required && endY < -required) ||
          (z > required && endZ > required) || (z < -required && endZ < -required))) {
      const dx = endX - x, dy = endY - y, dz = endZ - z;
      const span = dx * dx + dy * dy + dz * dz;
      const toward = span > 0 ? Math.max(0, Math.min(1, -(x * dx + y * dy + z * dz) / span)) : 0;
      const px = x + toward * dx, py = y + toward * dy, pz = z + toward * dz;
      const length = px * px + py * py + pz * pz;
      if (length < early) return Math.sqrt(length) - required;
      if (length < limit) worst = Math.min(worst,length);
    }
    x = endX; y = endY; z = endZ;
  }
  return Math.sqrt(worst) - required;
}

function phaseOffsets(steps) {
  const result = [0];
  for (let i = 1; i <= steps / 2; i++) {
    result.push(TAU * i / steps);
    if (i * 2 < steps) result.push(-TAU * i / steps);
  }
  return result;
}

function choices(desired, parent, peers, extended) {
  const nearest = Math.max(1,Math.round(desired));
  const values = new Set([nearest]);
  for (let i = 1; i <= (extended ? 5 : 1); i++) {
    values.add(nearest - i);
    values.add(nearest + i);
  }
  if (extended) {
    for (const settled of peers) {
      if (settled.parent !== parent) continue;
      for (const ratio of [1, 2 / 3, 3 / 2, 1 / 2, 2]) {
        const harmonic = settled.harmonic * ratio;
        if (Number.isInteger(harmonic) && Math.abs(harmonic - desired) <= Math.max(2,desired * .32)) values.add(harmonic);
      }
    }
  }
  return [...values].filter(value=>value>=1).sort((a,b)=>Math.abs(a-desired)-Math.abs(b-desired)).slice(0,extended?18:3);
}

function* planForCycle(arranged, bodyRadius, fundamental, fast, phaseBias = 0) {
  const large = arranged.length > 150;
  const steps = Math.min(large ? 1024 : 2048, Math.max(256, 2 ** Math.ceil(Math.log2((fast / fundamental + 3) * 17))));
  const cycle = TAU / fundamental;
  const waveCache = new Map();
  function wave(harmonic) {
    if (!waveCache.has(harmonic)) {
      const track = new Float64Array(steps * 2);
      for (let i = 0; i < steps; i++) {
        const angle = TAU * harmonic * i / steps;
        track[2 * i] = Math.cos(angle);
        track[2 * i + 1] = Math.sin(angle);
      }
      waveCache.set(harmonic,track);
    }
    return waveCache.get(harmonic);
  }
  const depth = new Map();
  for (const node of arranged) depth.set(node.id,(depth.get(node.parentId) ?? -1) + 1);
  const placements = new Map(), placed = [], result = new Map();
  const regularPhases = phaseOffsets(12), extraPhases = phaseOffsets(large ? 16 : 24);
  for (const node of arranged) {
    const params = node.orbitParams;
    const parent = placements.get(node.parentId);
    const own = bodyRadius(node);
    const level = depth.get(node.id);
    if (!params.orbitSpeed) {
      const fixed = {...pose(node,parent,0,0,0,wave(0),steps,level),radius:own,harmonic:0};
      placed.push(fixed); placements.set(node.id,fixed);
      continue;
    }
    const preferredAxis = params.orbitRadius;
    const floor = parent ? (parent.radius + own + CLEARANCE) / (1 - params.orbitEccentricity) : 0;
    const axis = Math.max(preferredAxis,floor);
    const desired = params.orbitSpeed / fundamental;
    let best = null, accepted = null, attempts = 0;
    function* search(radius, harmonics, phases) {
      for (const harmonic of harmonics) for (const offset of phases) {
        if (large && attempts >= (radius === axis ? 86 : 125)) return false;
        const phase = params.orbitAngle + offset + phaseBias * (level > 0 ? level : 0);
        const trial = {...pose(node,parent,radius,phase,harmonic,wave(harmonic),steps,level),radius:own,harmonic};
        let lowest = Infinity;
        for (let i = placed.length - 1; i >= 0; i--) {
          const other = placed[i];
          if (other === parent) continue; // The analytical pericenter floor covers this pair.
          lowest = Math.min(lowest,clearanceTo(trial,other,own+other.radius+CLEARANCE,best?.gap ?? -Infinity));
          if (lowest < (best?.gap ?? -Infinity)) break;
        }
        attempts++;
        if (lowest >= 0) {accepted={trial,phase,radius};return true;}
        if (!best || lowest > best.gap && radius === axis) best={trial,phase,radius,gap:lowest};
        if (attempts % 8 === 0) yield;
      }
      return false;
    }
    let found = yield* search(axis,choices(desired,parent,placed,false),regularPhases);
    if (!found) found = yield* search(axis,choices(desired,parent,placed,true),extraPhases);
    if (!found) {
      const ancestorRates = new Set();
      for (let ancestor = parent; ancestor?.harmonic; ancestor = ancestor.parent) {
        ancestorRates.add(ancestor.harmonic);
        ancestorRates.add(2 * ancestor.harmonic);
      }
      found = yield* search(axis,[...ancestorRates].filter(rate=>rate >= desired * .55 && rate <= desired * 1.55),extraPhases);
    }
    if (!found) {
      const adjustment = Math.max(.75,preferredAxis * .045);
      for (const delta of [adjustment,-adjustment,2*adjustment,-2*adjustment,3*adjustment]) {
        if (axis+delta>=floor && (yield* search(axis+delta,choices(desired,parent,placed,true),regularPhases))) break;
      }
    }
    const {trial,phase,radius} = accepted ?? best;
    const status = accepted ? 'scheduled' : 'unresolved';
    result.set(node.id,{orbitRadius:radius,orbitAngle:phase,orbitSpeed:trial.harmonic*fundamental,
      resonanceCycle:cycle,resonanceHarmonic:trial.harmonic,resonanceStatus:status,resonanceAttempts:attempts});
    placed.push(trial); placements.set(node.id,trial);
    yield;
  }
  return result;
}

function reverseBranches(ordered) {
  const children = new Map();
  for (const node of ordered) {
    if (!children.has(node.parentId)) children.set(node.parentId,[]);
    children.get(node.parentId).push(node);
  }
  const result = [];
  function visit(parent) {
    for (const node of (children.get(parent) ?? []).toReversed()) {
      result.push(node);
      visit(node.id);
    }
  }
  visit(null);
  return result.length === ordered.length ? result : ordered;
}

function* planOrbitSchedule(ordered, bodyRadius) {
  const moving = ordered.filter(node=>node.orbitParams.orbitSpeed>0);
  if (!moving.length) return;
  const slow = Math.min(...moving.map(node=>node.orbitParams.orbitSpeed));
  const fast = Math.max(...moving.map(node=>node.orbitParams.orbitSpeed));
  const fundamental = Math.max(slow,fast / 92);
  const score = plan => moving.reduce((total,node) => {
    const chosen = plan.get(node.id), original = node.orbitParams;
    const radiusChange = Math.abs(chosen.orbitRadius-original.orbitRadius) / original.orbitRadius;
    const speedChange = Math.abs(chosen.orbitSpeed-original.orbitSpeed) / original.orbitSpeed;
    return total + radiusChange + .06 * speedChange + (chosen.resonanceStatus==='unresolved'?1000:0);
  },0);
  // Positive integer harmonics give one repeat window across all levels. If a
  // greedy branch order crowds a later path, try two other whole-cycle plans.
  let best = yield* planForCycle(ordered,bodyRadius,fundamental,fast);
  let bestScore = score(best);
  if (bestScore >= 1000 && moving.length <= 150) {
    const alternatives = [[reverseBranches(ordered),1.06,0],[ordered,1.19,Math.PI/13]];
    if (moving.length<=120) alternatives.push([ordered,1.23,-Math.PI/17],[reverseBranches(ordered),.88,Math.PI/11]);
    for (const [arranged,rate,bias] of alternatives) {
      const trial = yield* planForCycle(arranged,bodyRadius,fundamental*rate,fast,bias);
      const trialScore = score(trial);
      if (trialScore < bestScore) {best=trial;bestScore=trialScore;}
      if (bestScore < 1000) break;
    }
  }
  for (const node of moving) Object.assign(node.orbitParams,best.get(node.id));
}

export function planResonantOrbits(ordered, bodyRadius) {
  for (const _ of planOrbitSchedule(ordered,bodyRadius)) { /* consume the bounded planning steps */ }
}

export async function planResonantOrbitsAsync(ordered, bodyRadius, signal) {
  let nextYield = performance.now() + 9;
  for (const _ of planOrbitSchedule(ordered,bodyRadius)) {
    if (signal.aborted) return false;
    if (performance.now() < nextYield) continue;
    await new Promise(resolve=>setTimeout(resolve,0));
    nextYield = performance.now() + 9;
  }
  return !signal.aborted;
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.addEventListener('message',({data})=>{
    try {
      planResonantOrbits(data,node=>node.collisionRadius);
      self.postMessage({params:data.map(node=>node.orbitParams)});
    } catch (error) {
      self.postMessage({error:error.message});
    }
  });
}
