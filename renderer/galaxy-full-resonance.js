const TAU = 2 * Math.PI;
const MIN_GAP = .12;
const BLOCK_SIZE = 16;
const AXIS_OFFSETS = [0,.03,-.03,.06,-.06,.09,-.09,.12,-.12,.16,-.16,.20,-.20,.25,-.25];

function offsets(count) {
  return Array.from({length:count},(_,index)=>(index%2 ? 1 : -1)*Math.ceil(index/2)*TAU/count);
}

function trackStorage(steps) {
  return {path:new Float64Array(3*(steps+1)),margin:0,depth:0,box:new Float64Array(6),
    blocks:new Float64Array(6*(steps/BLOCK_SIZE)),parent:null,harmonic:0,inner:0,outer:0};
}

function makeTrack(track,node,parent,harmonic,axis,phase,wave,steps) {
  const {orbitInclination,orbitEccentricity:e} = node.orbitParams;
  const incline = Math.sin(orbitInclination);
  const parameter = axis*(1-e*e);
  const cosPhase=Math.cos(phase),sinPhase=Math.sin(phase);
  const {path,box,blocks}=track;
  const parentPath=parent?.path;
  for (let s=0;s<steps;s++) {
    const w=2*s, p=3*s;
    const cos=wave[w]*cosPhase-wave[w+1]*sinPhase;
    const sin=wave[w+1]*cosPhase+wave[w]*sinPhase;
    const r=parameter/(1+e*cos), z=r*sin;
    path[p]=r*cos+(parentPath?.[p]??0);
    path[p+1]=z*incline+(parentPath?.[p+1]??0);
    path[p+2]=z+(parentPath?.[p+2]??0);
  }
  path.set(path.subarray(0,3),3*steps);
  box.set([Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]);
  for (let step=0,base=0;step<steps;step+=BLOCK_SIZE,base+=6) {
    let loX=Infinity,loY=Infinity,loZ=Infinity,hiX=-Infinity,hiY=-Infinity,hiZ=-Infinity;
    for (let p=3*step;p<=3*(step+BLOCK_SIZE);p+=3) {
      const x=path[p],y=path[p+1],z=path[p+2];
      loX=Math.min(loX,x); loY=Math.min(loY,y); loZ=Math.min(loZ,z);
      hiX=Math.max(hiX,x); hiY=Math.max(hiY,y); hiZ=Math.max(hiZ,z);
    }
    blocks[base]=loX; blocks[base+1]=loY; blocks[base+2]=loZ;
    blocks[base+3]=hiX; blocks[base+4]=hiY; blocks[base+5]=hiZ;
    box[0]=Math.min(box[0],loX); box[1]=Math.min(box[1],loY); box[2]=Math.min(box[2],loZ);
    box[3]=Math.max(box[3],hiX); box[4]=Math.max(box[4],hiY); box[5]=Math.max(box[5],hiZ);
  }
  const ratio=e/(1-e);
  const curvature=axis*(1+e)*(1+3*ratio+2*ratio*ratio)*Math.hypot(1,incline);
  const deviation=curvature*(harmonic*TAU/steps)**2/8;
  Object.assign(track,{axis,phase,harmonic,parent,depth:1+(parent?.depth??-1),radius:node.collisionRadius,
    inner:axis*(1-e),outer:axis*(1+e)*Math.hypot(1,incline),deviation,margin:deviation+(parent?.margin??0)});
  return track;
}

function relativeTube(a,b) {
  let bound=0;
  while (a!==b) {
    if (a && (!b || a.depth>=b.depth)) {bound+=a.deviation;a=a.parent;}
    else {bound+=b.deviation;b=b.parent;}
  }
  return bound;
}

function boxClearance(a,b,offset=0) {
  return Math.max(a[offset]-b[offset+3],b[offset]-a[offset+3],a[offset+1]-b[offset+4],b[offset+1]-a[offset+4],
    a[offset+2]-b[offset+5],b[offset+2]-a[offset+5]);
}

// A pose's true trajectory stays inside the curvature tube around each chord.
// The bound applies across the whole common repeat cycle, including between samples.
function pairClearance(a,b) {
  const radius=a.radius+b.radius;
  if (a.parent===b) return a.inner-radius;
  if (b.parent===a) return b.inner-radius;
  if (a.parent===b.parent) {
    const radial=Math.max(a.inner-b.outer,b.inner-a.outer)-radius;
    if (radial>=MIN_GAP) return radial;
  }
  const outside=boxClearance(a.box,b.box)-a.margin-b.margin-radius;
  if (outside>=MIN_GAP) return outside;
  const tube=relativeTube(a,b), required=radius+tube+MIN_GAP;
  const threshold=required*required;
  const {path:p,blocks:ba}=a,{path:q,blocks:bb}=b;
  let lower=Infinity;
  for (let block=0,j=0;block<ba.length;block+=6,j+=3*BLOCK_SIZE) {
    const away=boxClearance(ba,bb,block)-tube-radius;
    if (away>=MIN_GAP) { lower=Math.min(lower,away); continue; }
    let x=p[j]-q[j],y=p[j+1]-q[j+1],z=p[j+2]-q[j+2];
    for(let end=j+3;end<=j+3*BLOCK_SIZE;end+=3) {
      const ex=p[end]-q[end],ey=p[end+1]-q[end+1],ez=p[end+2]-q[end+2];
      const axisGap=Math.max(Math.min(x,ex),-Math.max(x,ex),Math.min(y,ey),-Math.max(y,ey),Math.min(z,ez),-Math.max(z,ez));
      if (axisGap>=required) lower=Math.min(lower,axisGap-tube-radius);
      else {
        const dx=ex-x,dy=ey-y,dz=ez-z;
        const span=dx*dx+dy*dy+dz*dz;
        const f=span ? Math.max(0,Math.min(1,-(x*dx+y*dy+z*dz)/span)) : 0;
        const px=x+f*dx,py=y+f*dy,pz=z+f*dz;
        const squared=px*px+py*py+pz*pz;
        const gap=Math.sqrt(squared)-tube-radius;
        if (squared<threshold) return gap;
        lower=Math.min(lower,gap);
      }
      x=ex;y=ey;z=ez;
    }
  }
  return lower;
}

function candidateRates(desired,parent,siblings) {
  const nominal=Math.max(1,Math.round(desired));
  const close=[nominal];
  for(let delta=1;delta<=5;delta++) close.push(nominal+delta,nominal-delta);
  const extra=[];
  for(const track of siblings) extra.push(track.harmonic);
  for(let ancestor=parent;ancestor?.harmonic;ancestor=ancestor.parent) extra.push(ancestor.harmonic,ancestor.harmonic*2);
  for(const track of siblings) extra.push(2*track.harmonic,Math.round(track.harmonic/2));
  for(const ratio of [.85,1.15,.66,1.5,.5,2]) extra.push(Math.round(nominal*ratio));
  return [...new Set([...close,...extra])].filter(rate=>rate>0&&rate<=160);
}

function buildPlan(nodes,fundamental,steps,onProgress,preferredRates = []) {
  const cycle=TAU/fundamental;
  const placements=new Map(), ordered=[], byParent=new Map(), waves=new Map();
  const params=new Map(),coarsePhases=offsets(12),detailedPhases=offsets(24).filter((_,i)=>i%4>1);
  let pairTests=0,relocatedCount=0,movingCount=0,minFiniteClearance=Infinity,maxRadiusChange=0,maxSpeedChange=0,totalAttempts=0;
  function wave(harmonic) {
    if (!waves.has(harmonic)) {
      const values=new Float64Array(steps*2);
      for(let i=0;i<steps;i++) {const angle=TAU*harmonic*i/steps;values[2*i]=Math.cos(angle);values[2*i+1]=Math.sin(angle);}
      waves.set(harmonic,values);
    }
    return waves.get(harmonic);
  }
  for(const node of nodes) {
    const nominal=node.orbitParams, parent=placements.get(node.parentId);
    if (node.parentId!=null&&!parent) throw Error('Full orbit planning requires parents before descendants');
    const siblings=byParent.get(node.parentId)??[];
    const track=trackStorage(steps);
    let attempts=0;
    if (!nominal.orbitSpeed) {
      makeTrack(track,node,parent,0,0,0,wave(0),steps);
      if (ordered.some(previous=>pairClearance(track,previous)<MIN_GAP)) return {blocked:{id:node.id,count:ordered.length,reason:'fixed collision'}};
      params.set(node.id,{...nominal});
    } else {
      movingCount++;
      const desired=nominal.orbitSpeed/fundamental;
      const tier=1+(parent?.depth??-1);
      const preferred=preferredRates[tier]??[];
      const rates=[...new Set([...preferred,...candidateRates(desired,parent,siblings)])];
      const radiusFloor=parent ? (parent.radius+node.collisionRadius+MIN_GAP+.00001)/(1-nominal.orbitEccentricity) : 0;
      const blockers=[];
      let found=false;
      function search(axis,rateOptions,phases) {
        for(const harmonic of rateOptions) for(const phaseDelta of phases) {
          attempts++;
          makeTrack(track,node,parent,harmonic,axis,nominal.orbitAngle+phaseDelta,wave(harmonic),steps);
          let minimum=Infinity,blocked=false;
          // Recheck tracks which rejected earlier candidates before the broad scan.
          for(const previous of blockers) {
            pairTests++;
            const gap=pairClearance(track,previous);
            if (gap<MIN_GAP) {blocked=true;break;}
            minimum=Math.min(minimum,gap);
          }
          if (blocked) continue;
          for(let i=ordered.length-1;i>=0;i--) {
            const previous=ordered[i];
            if (blockers.includes(previous)) continue;
            pairTests++;
            const gap=pairClearance(track,previous);
            if (gap<MIN_GAP) {blockers.unshift(previous);blocked=true;break;}
            minimum=Math.min(minimum,gap);
          }
          if (!blocked) {minFiniteClearance=Math.min(minFiniteClearance,minimum);return true;}
        }
        return false;
      }
      const axes=[...new Set(AXIS_OFFSETS.map(change=>Math.max(radiusFloor,nominal.orbitRadius*(1+change))))];
      for(let i=0;i<axes.length;i++) {
        const configuration=i ? [rates.slice(0,7),coarsePhases] : [rates,coarsePhases];
        found=search(axes[i],...configuration);
        if (!found && i===0) found=search(axes[i],rates,detailedPhases);
        if (found) break;
      }
      if (!found) for(const axis of axes.slice(1)) if (search(axis,rates,coarsePhases)||search(axis,rates,detailedPhases)) {found=true;break;}
      if (!found) return {blocked:{id:node.id,count:ordered.length,attempts,blockers:blockers.length}};
      const radiusChange=Math.abs(track.axis/nominal.orbitRadius-1);
      maxRadiusChange=Math.max(maxRadiusChange,radiusChange);
      if (radiusChange>1e-10) relocatedCount++;
      const speed=track.harmonic*fundamental;
      maxSpeedChange=Math.max(maxSpeedChange,Math.abs(speed/nominal.orbitSpeed-1));
      params.set(node.id,{...nominal,orbitRadius:track.axis,orbitAngle:track.phase,orbitSpeed:speed,
        resonanceStatus:'scheduled',resonanceCycle:cycle,resonanceHarmonic:track.harmonic,resonanceAttempts:attempts});
      totalAttempts+=attempts;
    }
    placements.set(node.id,track);
    ordered.push(track);
    if (!byParent.has(node.parentId)) byParent.set(node.parentId,siblings);
    siblings.push(track);
    onProgress?.(ordered.length,nodes.length);
  }
  return {params,diagnostics:{plannedCount:nodes.length,movingCount,relocatedCount,maxRadiusChange,maxSpeedChange,cycle,steps,
    placedPairTests:pairTests,attempts:totalAttempts,minFiniteClearance:Number.isFinite(minFiniteClearance)?minFiniteClearance:null}};
}

export function planFullResonance(nodes,{onProgress,onRetry}={}) {
  const speeds=nodes.filter(node=>node.orbitParams.orbitSpeed>0).map(node=>node.orbitParams.orbitSpeed);
  if (!speeds.length) {
    if (nodes.length>1) throw Error('Fixed bodies occupy the same origin');
    return {params:nodes.map(node=>({...node.orbitParams})),diagnostics:{plannedCount:nodes.length,movingCount:0,relocatedCount:0}};
  }
  const fundamental=Math.max(Math.min(...speeds),Math.max(...speeds)/92);
  const depths=new Map();
  for (const node of nodes) depths.set(node.id,1+(depths.get(node.parentId)??-1));
  const breadth=[...nodes].sort((a,b)=>depths.get(a.id)-depths.get(b.id));
  const reverse=nodes.toReversed().sort((a,b)=>depths.get(a.id)-depths.get(b.id));
  let last;
  const balanced=[[],[1,2,3],[2,3,1],[2,3,4,1],[5,4,6,3],[12,10,8,16]];
  const paired=[[],[2,1],[2,3,1],[2,3,1],[4,6,3],[8,12,16,20]];
  const tandem=[[],[1],[1,2],[1,2,3],[3,2,4],[6,8,12,16]];
  for(const [arranged,rate,style] of [[breadth,1,tandem],[breadth,1,balanced],[breadth,1,paired],[nodes,.94],
    [reverse,1,tandem],[reverse,1,balanced],[reverse,1,paired],[breadth,1],[reverse,1],[breadth,1.07],[reverse,.94],[nodes,1.07]]) {
    const result=buildPlan(arranged,fundamental*rate,1536,onProgress,style);
    if (!result.blocked) return {...result,params:nodes.map(node=>result.params.get(node.id))};
    last=result.blocked;
    onRetry?.(last);
  }
  throw Error(`Full resonance plan stopped at ${last.count}/${nodes.length} verified tracks (${last.id}, ${last.attempts??0} trials, ${last.blockers??0} blockers)`);
}
