import {syncReviewScope,syncReviewRoute} from './sync-review-scope.js';
import {h,icon,nav} from './ui.js';
export function syncReviewNotice(C,{compact=false}={}){
 const {state,route={}}=C,scopeRoute=route.summary?{...route,nodeId:undefined}:route,scope=syncReviewScope(state,scopeRoute);if(!scope.needsSync)return '';
 const target={...syncReviewRoute(scope.scope),mapWorkspace:true,returnLocation:{...route}},hasOld=scope.nodes.some(n=>n.needsSync&&n.adopted),copy=hasOld?'本范围保留旧版已核对知识；更新内容需分析与审核。':'资料内容或来源已变化，请先核对更新，再分析与审核。';
 const count=scope.outdatedMaterials.length;
 const title=count+'份资料待同步';
 if(compact)return nav(icon('CircleAlert','top-notice-icon')+'<span>'+title+'</span>',target,{
  cls:'galaxy-sync-compact',
  aria:title+'，查看同步与分析'
 });
 const names=scope.outdatedMaterials.slice(0,3).map(material=>material.name).join('、')+(count>3?' 等':'');
 return '<aside class="top-notice" data-notice-kind="warn" data-sync-material-count="'+count+'">'+
  icon('CircleAlert','top-notice-icon')+
  '<div class="top-notice-copy" role="status"><strong>'+title+'</strong><p>'+h(copy)+'</p><small>'+h(names)+'</small></div>'+
  '<div class="top-notice-actions">'+nav('查看同步与分析',target,{cls:'quiet'})+'</div></aside>';
}
