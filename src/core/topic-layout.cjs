'use strict';
// Imported topic layouts may have been created independently with the same center.
// Translate the affected topic as a unit so its internal geometry stays intact.
function ensureTopicRegions(g,nodes){
 g.topicRegions||={};g.positions||={};const placed=[],topics=[...new Set(nodes.map(n=>n.topic))];
 const candidate=i=>{const a=i*2.3999632297;return i===0?{x:0,y:0,z:0}:{x:Math.cos(a)*510*Math.sqrt(i),y:Math.sin(a*.7)*75,z:Math.sin(a)*510*Math.sqrt(i)};};
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
 for(const topic of topics){const prior=g.topicRegions[topic],valid=prior&&['x','y','z'].every(k=>Number.isFinite(prior[k]));let center=prior;
  if(!valid||placed.some(p=>distance(p,prior)<1)){
   let i=0;do{center=candidate(i++);}while(placed.some(p=>distance(p,center)<350));
   if(valid)for(const n of nodes.filter(n=>n.topic===topic)){const p=g.positions[n.id];if(p)for(const k of ['x','y','z'])p[k]+=center[k]-prior[k];}
   g.topicRegions[topic]=center;
  }placed.push(center);
 }
}
module.exports={ensureTopicRegions};
