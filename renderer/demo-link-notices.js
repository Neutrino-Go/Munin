import {h,icon,nav} from './ui.js';

export function demoIssuesByMaterial(state) {
 const byMaterial=new Map();
 for(const issue of state?.demoLinkIssues||[]){
  if(!byMaterial.has(issue.materialId))byMaterial.set(issue.materialId,[]);
  byMaterial.get(issue.materialId).push(issue);
 }
 return byMaterial;
}

export function demoLinkStatus(reason) {
 if(reason==='sourceUnavailable')return '来源资料暂不可用';
 if(reason==='knowledgePending')return '关联知识待核对';
 return '演示来源待核对';
}

function demoLinkReason(issue) {
 if(issue.reason==='sourceUnavailable')return '演示来源资料暂不可用，请核对文件是否已关联。';
 if(issue.reason==='knowledgePending')return '演示关联的知识点需在当前索引版本中核对。';
 if(Number.isSafeInteger(issue.sourceVersion)&&Number.isSafeInteger(issue.currentVersion)&&issue.sourceVersion!==issue.currentVersion){
  return '演示依据索引第 '+issue.sourceVersion+' 版，资料已是第 '+issue.currentVersion+' 版。';
 }
 return '演示依据的来源与当前资料索引不一致。';
}

export function demoLinkPanel(issues,{material,returnLocation}={}) {
 if(!issues?.length)return '';
 return '<section class="notice warn demo-link-panel" data-demo-link-panel aria-label="交互演示关联待核对">'+icon('CircleAlert')+
  '<div><h3>交互演示关联待核对</h3><ul>'+issues.map(issue=>{
   const link=material?.topic&&issue.nodeId?nav('查看关联知识',{name:'map',topic:material.topic,materialId:material.id,nodeId:issue.nodeId,view:'detail',returnLocation},{cls:'quiet',aria:'查看 '+issue.title+' 的关联知识'}):'';
   return '<li><div><strong>'+h(issue.title)+'</strong><p>'+h(demoLinkReason(issue))+'</p></div>'+link+'</li>';
  }).join('')+'</ul></div></section>';
}
