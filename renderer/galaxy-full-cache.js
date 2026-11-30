// Bump this version when the solver or its geometric inputs change.
const SOLVER_VERSION = 'full-resonance-1';
const STORAGE_ROOT = 'munin:galaxy:full-orbits:v1:';
const ORBIT_FIELDS = ['orbitRadius','orbitInclination','orbitEccentricity','orbitAngle','orbitSpeed'];

function localStorageOrNull() {
  try { return globalThis.localStorage; }
  catch { return null; }
}

function portableNodes(nodes) {
  return nodes.map(({id,parentId,collisionRadius,orbitParams})=>({
    id, parentId:parentId ?? null, collisionRadius,
    orbitParams:{parentId:parentId ?? null,...Object.fromEntries(ORBIT_FIELDS.map(key=>[key,orbitParams[key]]))},
  }));
}

async function digest(text) {
  if (!globalThis.crypto?.subtle) return null;
  const bytes = await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function fingerprint(nodes, seed, prefix) {
  const input = JSON.stringify([SOLVER_VERSION,seed,nodes]);
  const hash = await digest(input);
  if (hash) return {key:prefix+hash,signature:null};
  // Keep the exact key input when cryptographic hashing is unavailable.
  let fallback = 2166136261;
  for (let index = 0; index < input.length; index++) fallback = Math.imul(fallback ^ input.charCodeAt(index),16777619);
  return {key:prefix+'exact-'+(fallback>>>0).toString(16),signature:input};
}

function usable(record, signature, nodes) {
  if (!record || record.signature !== signature || !Array.isArray(record.params) || record.params.length !== nodes.length ||
      record.report?.plannedCount !== nodes.length) return false;
  const cycle = record.report.cycle;
  let movingCount = 0;
  const valid = record.params.every((params,index)=>{
    const nominal = nodes[index].orbitParams;
    if (!params || (params.parentId ?? null) !== nominal.parentId || !ORBIT_FIELDS.every(key=>Number.isFinite(params[key])) ||
        params.orbitRadius < 0 || params.orbitEccentricity !== nominal.orbitEccentricity ||
        params.orbitInclination !== nominal.orbitInclination || params.orbitEccentricity < 0 || params.orbitEccentricity >= 1) return false;
    if (!nominal.orbitSpeed) return params.orbitSpeed === 0 && params.orbitRadius === nominal.orbitRadius && params.orbitAngle === nominal.orbitAngle;
    movingCount++;
    if (params.resonanceStatus !== 'scheduled' || params.orbitSpeed <= 0 || !Number.isFinite(cycle) || cycle <= 0 ||
        params.resonanceCycle !== cycle || !Number.isSafeInteger(params.resonanceHarmonic) || params.resonanceHarmonic <= 0) return false;
    const expected = 2*Math.PI*params.resonanceHarmonic/cycle;
    return Math.abs(params.orbitSpeed-expected) <= Math.max(1e-12,expected*1e-10);
  });
  return valid && record.report.movingCount === movingCount &&
    (record.report.minFiniteClearance == null || Number.isFinite(record.report.minFiniteClearance) && record.report.minFiniteClearance >= 0);
}

async function readRecord(storage, memory, key, signature, nodes) {
  const cached = memory.get(key);
  if (usable(cached?.record,signature,nodes)) return cached;
  try {
    const raw = storage?.getItem(key);
    const record = raw && JSON.parse(raw);
    if (usable(record,signature,nodes) && (await digest(JSON.stringify(record.params))) === record.checksum) {
      return {record,cacheKind:'persistent'};
    }
  } catch { /* Storage may be disabled or cleared by the browser. */ }
  return null;
}

function writeRecord(storage,prefix,limit,key,record) {
  if (!storage) return 'memory';
  const index=prefix+'keys';
  try {
    const list = JSON.parse(storage.getItem(index) ?? '[]');
    const previous = Array.isArray(list) ? list.filter(item=>typeof item === 'string' && item !== index && item.startsWith(prefix)) : [];
    const keys = [...new Set([key,...previous])];
    for (const old of keys.slice(limit)) storage.removeItem(old);
    storage.setItem(key,JSON.stringify(record));
    storage.setItem(index,JSON.stringify(keys.slice(0,limit)));
    return 'persistent';
  } catch { return 'memory'; }
}

function runWorker(workerUrl, nodes, onProgress) {
  return new Promise((resolve,reject)=>{
    const worker = new Worker(workerUrl,{type:'module'});
    function finish(error, result) {
      worker.terminate();
      if (error) reject(error); else resolve(result);
    }
    worker.addEventListener('error',event=>{
      event.preventDefault();
      finish(new Error(event.message || 'Full orbit worker could not start.'));
    },{once:true});
    worker.addEventListener('messageerror',()=>finish(new Error('Full orbit worker result could not be read.')),{once:true});
    worker.addEventListener('message',({data})=>{
      if (data?.type === 'progress') onProgress(data.progress);
      if (data?.type === 'error') finish(new Error(data.message));
      if (data?.type === 'result') finish(null,data);
    });
    try { worker.postMessage(nodes); }
    catch (error) { finish(error); }
  });
}

function waitForJob(job, signal, onProgress) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    function progress(value) { onProgress?.(value); }
    function finish() {
      signal?.removeEventListener('abort',abort);
      job.listeners.delete(progress);
    }
    function abort() {
      finish();
      reject(signal.reason ?? new DOMException('Cancelled','AbortError'));
    }
    if (onProgress) job.listeners.add(progress);
    signal?.addEventListener('abort',abort,{once:true});
    job.result.then(value=>{finish();resolve(value);},error=>{finish();reject(error);});
  });
}

export function createFullOrbitCache({workerUrl=new URL('./galaxy-full-cache-worker.js',import.meta.url),storage=localStorageOrNull(),partition='scopes'}={}) {
  if (partition !== 'overview' && partition !== 'scopes') throw new RangeError('Unknown full orbit cache partition.');
  const prefix = `${STORAGE_ROOT}${partition}:`;
  const limit = partition === 'overview' ? 2 : 6;
  const memory = new Map(), jobs = new Map();

  function remember(key, value) {
    memory.delete(key);
    memory.set(key,value);
    if (memory.size > limit) memory.delete(memory.keys().next().value);
  }

  return {
    async load({nodes,seed,signal,mode='auto',onProgress}={}) {
      if (!Array.isArray(nodes) || nodes.length === 0) throw new Error('Full orbit cache requires prepared bodies.');
      if (!['auto','recompute'].includes(mode)) throw new Error('Unknown full orbit cache mode.');
      signal?.throwIfAborted();
      const started = performance.now();
      const nominal = portableNodes(nodes);
      const {key,signature} = await fingerprint(nominal,seed,prefix);
      let hit = mode === 'auto' ? await readRecord(storage,memory,key,signature,nominal) : null;
      signal?.throwIfAborted();
      // A job can finish during the asynchronous persistent lookup.
      const latest = memory.get(key);
      if (!hit && mode === 'auto' && usable(latest?.record,signature,nominal)) hit = latest;
      const lookupMs = performance.now()-started;
      const jobKey = signature ?? key;
      let value = hit;
      if (value) remember(key,value);
      else {
        let job = jobs.get(jobKey);
        if (!job) {
          // Once started, a layout can finish and warm the cache even when an
          // individual window navigation has moved away from that layout.
          const listeners = new Set();
          const result = runWorker(workerUrl,nominal,progress=>{
            for (const listener of listeners) listener(progress);
          }).then(async solved=>{
            const record = {signature,params:solved.params,report:solved.diagnostics};
            if (!usable(record,signature,nominal)) throw new Error('An incomplete or uncertified full orbit plan was returned.');
            record.checksum = await digest(JSON.stringify(record.params));
            const value = {record,cacheKind:writeRecord(storage,prefix,limit,key,record)};
            remember(key,value);
            return {...value,computeMs:solved.computeMs};
          }).finally(()=>jobs.delete(jobKey));
          job = {listeners,result};
          jobs.set(jobKey,job);
        }
        value = await waitForJob(job,signal,onProgress);
      }
      signal?.throwIfAborted();
      return {nodes:nodes.map((node,index)=>({...node,orbitParams:{...value.record.params[index]}})),
        source:hit?'cache':'computed',cacheKind:value.cacheKind,computeMs:hit?0:value.computeMs,lookupMs,
        totalMs:performance.now()-started,key,report:{...value.record.report}};
    },
  };
}
