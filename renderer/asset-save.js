import {validateDraftForSave,normalizeColor} from './asset-draft.js';

const failure=error=>({ok:false,error,steps:[]});
const save=(command,input,toast,assetId)=>({ok:true,error:null,steps:[{command,input,toast}],assetId});

export function buildAssetSavePlan(draft){
 const checked=validateDraftForSave(draft);
 if(!checked.ok)return failure(checked.error);
 const {category,assetId,source,observed,adoptCoverId,capabilities}=draft;
 const next=draft.draft,previous=draft.committed;
 const name=next.name.trim(),rename=capabilities.rename&&name!==previous.name.trim();
 const color=normalizeColor(next.color),recolor=capabilities.color&&color!==normalizeColor(previous.color);
 const noChanges=()=>failure('没有需要保存的更改');

 if(category==='domain'||category==='subject'){
  if(!source?.key)return failure('缺少外观目标，无法保存');
  if(!recolor&&next.asset===previous.asset&&!next.restoreDefault)return noChanges();
  return save('galaxy.appearance.save',{
   targetKey:source.key,expectedVersion:observed.version,color,asset:next.scene?null:next.asset,scene:next.scene||null,
   ...(category==='subject'&&next.restoreDefault?{expectedDefaultColor:color}:{})
  },next.restoreDefault?'已恢复默认外观。':'领域/学科外观已保存。');
 }

 if(category==='topic'&&assetId.startsWith('topic-scene:')){
  if(!next.restoreDefault&&!recolor&&!rename)return noChanges();
  return save('icon.library.save',{
   selection:{topic:source.key,expectedVersion:observed.version,
    ...(next.restoreDefault?{restore:true}:{}),
    ...(rename?{name,expectedName:observed.name}:{})},
   ...(!next.restoreDefault&&recolor?{color}:{})
  },next.restoreDefault?'已恢复上一版主题图标。':recolor?'主题图标颜色已保存。':'主题名称已更新。',
  next.restoreDefault&&next.asset?'topic:'+next.asset:undefined);
 }

 if(category==='topic'){
  const asset=previous.asset,replaceAsset=next.replaceAsset;
  if(!rename&&!recolor&&!replaceAsset)return noChanges();
  if(!recolor&&!replaceAsset)
   return save('icon.label',{asset,name,expectedLabel:observed.label},'图标名称已保存。');
  if(!observed.bindings?.length)return failure('该图标尚未绑定主题。请先在知识地图为某个主题选择此图标。');
  return save('icon.library.save',{
   asset,bindings:observed.bindings,
   ...(rename?{label:{name,expectedLabel:observed.label}}:{}),
   ...(recolor?{color}:{}),
   ...(replaceAsset?{replaceAsset}:{})
  },recolor?'主题图标颜色已保存。':'主题图标已更新。',!recolor&&replaceAsset?'topic:'+replaceAsset:undefined);
 }

 if(category==='home'){
  const topic=source?.topic;
  if(!topic)return failure('无法确定封面所属的主题');
  const {activeId,previousId,version}=observed;
  const input={topic,expectedActiveId:activeId,expectedPreviousId:previousId,expectedVersion:version};
  if(next.restoreDefault&&previousId){
   const restoredAsset=previousId==='approved'
    ?(draft.restorePreview?.src?'home-approved:'+topic:undefined):'home-cover:'+previousId;
   return save('cover.revert',input,'已撤回到上一版封面。',restoredAsset);
  }
  const id=next.pendingCoverId||adoptCoverId;
  return id?save('cover.adopt',{...input,id},'首页图片已采用。','home-cover:'+id):noChanges();
 }

 return failure(capabilities.readOnlyReason||'当前素材不可保存');
}

export async function executeAssetSavePlan(plan,rpc){
 if(!plan?.ok)throw Error(plan?.error||'保存计划无效');
 const [step]=plan.steps;
 await rpc(step.command,step.input);
 return {toast:step.toast,assetId:plan.assetId};
}
