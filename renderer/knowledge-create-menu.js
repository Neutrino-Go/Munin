import {button,icon} from './ui.js';

export function knowledgeCreateMenu({route,scope={},questionBank=false}){
 const {kind,label,topic,group,groupId,groupKind,nodeId,fieldId,domain,subjectId,sourceId}=scope;
 return button(icon('Plus'),'knowledge.directory.add',
  {route,scope:{kind,label,topic,group,groupId,groupKind,nodeId,fieldId,domain,subjectId,sourceId},questionBank},
  {cls:'icon-button',aria:'新增'})
  .replace('<button ','<button aria-haspopup="menu" aria-expanded="false" title="新增" ');
}
