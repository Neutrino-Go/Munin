import {bitmapIcon, icon} from './ui.js';
import {activeIconImage} from './asset-ref.js';

export const HIERARCHY_ICON_TARGETS = Object.freeze([
 {scope:'hierarchy',key:'hierarchy:Folder',targetKey:'hierarchy:Folder',name:'文件夹层级',asset:'Folder'},
 {scope:'hierarchy',key:'hierarchy:ReferenceFolder',targetKey:'hierarchy:ReferenceFolder',name:'参考资料文件夹',asset:'ReferenceFolder'}
]);

// A folder's role comes from its members, never from a translated or user-editable title.
export function knowledgeGroupIcon(nodes,group){
 const members=(nodes||[]).filter(node=>node.group===group);
 return members.length&&members.every(node=>node.referenceOnly===true)?'ReferenceFolder':'Folder';
}

export function hierarchyIcon(state,asset){
 return bitmapIcon(activeIconImage(state,'hierarchy:'+asset))||icon(asset);
}

export function knowledgeGroupArtwork(state,nodes,group){
 return hierarchyIcon(state,knowledgeGroupIcon(nodes,group));
}
