// A saved camera belongs to a particular set of node positions, not just a topic.
export function cameraLayoutRevision(config){
 const points=config.nodes.map(n=>[n.id,n.x,n.y,n.z]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
 // Invalidate only old overview framing once. Topic/module saved orientations
 // keep their previous revision, and future user-defined overview views persist.
 const input=JSON.stringify(config.level==='topics'?[config.key,points,'topics-xz-overview-v2']:[config.key,points]);let hash=2166136261;
 for(let i=0;i<input.length;i++)hash=Math.imul(hash^input.charCodeAt(i),16777619)>>>0;
 return 'camera-v1-'+hash.toString(16).padStart(8,'0');
}
export function compatibleCameraView(config,...candidates){
 const revision=cameraLayoutRevision(config);
 return candidates.find(v=>v?.layoutRevision===revision&&['position','target'].every(k=>Array.isArray(v[k])&&v[k].length===3&&v[k].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e8))&&(v.up===undefined||Array.isArray(v.up)&&v.up.length===3&&v.up.every(n=>Number.isFinite(n)&&Math.abs(n)<=100)&&Math.hypot(...v.up)>=1e-6))||null;
}
