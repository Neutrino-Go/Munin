// Navigation follows knowledge scopes, independently of document storage or camera state.
import {topicScopeIdentity} from './sync-review-scope.js';
import {hierarchyParentRoute,hierarchyTargetId} from './galaxy-hierarchy.js';

export function isGalaxyOverview(route) {
 return route?.name==='map'&&(!route.view||route.view==='domain')&&!route.topic&&!route.group&&!route.materialId&&!route.nodeId;
}

export function topicOverviewRoute(state,topic) {
 const {fieldId,domain,subjectId}=topicScopeIdentity(state,topic);
 return scopeRoute({fieldId,domain,subjectId});
}

export function scopeRoute(route={}){
 if(route.topic)return {name:'map',topic:route.topic,...(route.group?{group:route.group,view:'chapter',
  ...(route.groupId&&{groupId:route.groupId}),...(route.groupKind&&{groupKind:route.groupKind})}:{})};
 if(route.fieldId||route.domain||route.subjectId)return {name:'map',view:'domain',...(route.fieldId?{fieldId:route.fieldId}:{}),...(route.domain?{domain:route.domain}:{}),...(route.subjectId?{subjectId:route.subjectId}:{})};
 return {name:'map'};
}
export function isGalaxyScene(route){
 return route?.name==='map'&&(!route.view||['domain','chapter','document'].includes(route.view));
}
export function sameGalaxyScope(state,first,second){
 if(!isGalaxyScene(first)||!isGalaxyScene(second))return false;
 if(first.materialId!==second.materialId)return false;
 if(first.groupId!==second.groupId||first.groupKind!==second.groupKind)return false;
 return hierarchyTargetId(state,{...first,nodeId:undefined})===hierarchyTargetId(state,{...second,nodeId:undefined});
}
export function restoredGalaxyScope(state,route,target){
 for(let previous=route.returnLocation;previous;previous=previous.returnLocation){
  if(sameGalaxyScope(state,previous,target))return previous;
 }
 return target;
}

export function galaxyDirectoryNavigation(state,route,target){
 const point=target.nodeId ? state.galaxy?.nodes?.find(node=>node.id===target.nodeId) : null;
 if(target.nodeId&&!point)return null;
 const destination=scopeRoute(point?{...point,groupId:point.manualGroupId}:target);
 // Directory jumps use knowledge scopes, so a source document cannot exclude the destination.
 const origin=scopeRoute(route);
 const scopeId=location=>hierarchyTargetId(state,location);
 const destinationId=scopeId(destination);
 const originId=scopeId(origin);
 const destinationPath=new Set();
 for(let scope=destination;scope;scope=hierarchyParentRoute(state,scope)){
  destinationPath.add(scopeId(scope));
 }
 for(let scope=origin;scope;scope=hierarchyParentRoute(state,scope)){
  const id=scopeId(scope);
  if(!destinationPath.has(id))continue;
  const goingUp=!point&&id===destinationId&&id!==originId;
  return {scope,focusId:goingUp?originId:hierarchyTargetId(state,target)};
 }
 return null;
}

export function galaxyParentLocation(state,route){
 if(!isGalaxyScene(route))return null;
 if(route.returnLocation?.galaxyResume)return route.returnLocation;
 const parent=hierarchyParentRoute(state,route);
 return parent?restoredGalaxyScope(state,route,parent):null;
}

// Standalone galaxy previews still use the scope transition API.
export function scopeKey(route){const r=scopeRoute(route);return [r.topic||'all',r.fieldId||'',r.domain||'',route.materialId||'',r.group||'','presentation-v2'].join('|');}
function subject(state,topic){
 const a=state.galaxy?.assignments?.[topic],n=state.galaxy?.nodes?.find(n=>n.topic===topic&&n.fieldId&&n.fieldId!=='unclassified'&&n.domain);
 return a?.status==='adopted'&&a.fieldId&&a.domain?{fieldId:a.fieldId,domain:a.domain}:n?{fieldId:n.fieldId,domain:n.domain}:null;
}
function visible(state,r){return (state.galaxy?.nodes||[]).filter(n=>!n.referenceOnly&&(!r.topic||n.topic===r.topic)&&(!r.fieldId||n.fieldId===r.fieldId)&&(!r.domain||n.domain===r.domain)&&(!r.materialId||n.materialId===r.materialId)&&(!r.group||n.group===r.group));}
export function parentScope(state,route){
 const r=scopeRoute(route);
 if(r.group)return scopeRoute({...r,group:undefined});
 if(r.topic){const a=subject(state,r.topic);return a?scopeRoute(a):{name:'map'};}
 if(r.fieldId||r.domain)return {name:'map'};
 return null;
}
export function scopeNavigation(state,route){
 const r=scopeRoute(route),ns=visible(state,{...r,materialId:route.materialId}),groups=new Map();
 const add=(target,title,node)=>{const key=scopeKey(target);if(!groups.has(key))groups.set(key,{key,title,route:target,nodeIds:[]});groups.get(key).nodeIds.push(node.id);};
 if(!r.group)for(const n of ns){
  if(r.topic){if(n.group)add(scopeRoute({...r,group:n.group}),n.group,n);}
  else if(r.fieldId||r.domain)add({name:'map',topic:n.topic},state.knowledge?.[n.topic]||n.topic,n);
  else{const a=subject(state,n.topic);add(a?scopeRoute(a):{name:'map',topic:n.topic},a?.domain||state.knowledge?.[n.topic]||n.topic,n);}
 }
 const parent=parentScope(state,r);
 return {scopeKey:scopeKey(route),parentKey:parent?scopeKey(parent):null,parentRoute:parent,children:[...groups.values()]};
}
export function scopeTransition(state,route,event){
 const nav=scopeNavigation(state,route),target=event.direction==='out'&&event.targetKey===nav.parentKey?nav.parentRoute:event.direction==='in'?nav.children.find(c=>c.key===event.targetKey)?.route:null;
 if(!target)return null;
 const back=event.direction==='in'?scopeRoute(route):parentScope(state,target);
 return {...target,...(route.fullscreen?{fullscreen:true}:{}),...(back?{returnLocation:back}:{})};
}
