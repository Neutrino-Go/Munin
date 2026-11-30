/**
 * Scheme A stage 3: draft vs committed detail state. Pure helpers; no RPC.
 */
import {assetCapabilities} from './asset-capabilities.js';

const HEX=/^#[0-9a-fA-F]{6}$/;

export function committedFromItem(item){
 if(!item)return null;
 return {
  name:String(item.name||item.displayName||''),
  color:normalizeColor(item.color)||defaultColorFor(item),
  asset:item.asset||null,
  scene:item.scene?clone(item.scene):null,
  src:item.src||null,
  kind:item.kind,
  candidate:item.candidate||null,
  neutral:!!item.neutral
 };
}

export function createAssetDraft(item){
 if(!item)return null;
 const committed=committedFromItem(item);
 return {
  assetId:item.id,
  category:item.category,
  source:item.source?{...item.source}:null,
  restorePreview:item.restorePreview||null,
  observed:clone(item.observed)||{},
  adoptCoverId:item.adoptCoverId||null,
  usages:Array.isArray(item.usages)?item.usages.map(u=>({...u,route:{...u.route}})):[],
  capabilities:assetCapabilities(item),
  committed,
  draft:{...committed,previewUrl:null,pendingCoverId:null,restoreDefault:false,replaceAsset:null},
  dirty:false
 };
}

export function isAssetDraftDirty(draft){
 if(!draft)return false;
 const a=draft.committed,b=draft.draft;
 if(!a||!b)return false;
 return a.name.trim()!==b.name.trim()||normalizeColor(a.color)!==normalizeColor(b.color)
  ||a.asset!==b.asset||JSON.stringify(a.scene)!==JSON.stringify(b.scene)
  ||a.src!==b.src||!!b.previewUrl||!!b.pendingCoverId||!!b.restoreDefault||!!b.replaceAsset;
}

export function canSaveAssetDraft(draft){
 return !!(draft?.capabilities.save&&(isAssetDraftDirty(draft)||draft.adoptCoverId));
}

export function markDraft(draft,patch){
 if(!draft)return null;
 const next={...draft,draft:{...draft.draft,...patch}};
 next.dirty=isAssetDraftDirty(next);
 return next;
}

export function draftSetName(draft,name){
 return markDraft(draft,{name:String(name??'')});
}

export function draftSetColor(draft,color){
 if(!draft||!HEX.test(String(color||'')))return draft;
 color=String(color).toLowerCase();
 const current=draft.draft.restoreDefault?draft.committed:draft.draft;
 const scene=current.scene&&color===draft.committed.color?draft.committed.scene:
  current.scene?{...current.scene,style:{...current.scene.style,color,followTheme:false}}:null;
 return markDraft(draft,{...current,name:draft.draft.name,color,scene,restoreDefault:false});
}

export function draftSetLibraryAsset(draft,asset){
 if(!asset)return draft;
 return markDraft(draft,{
  asset,scene:null,kind:['ComputingLoop','BusinessBalance','HumanitiesVoice'].includes(asset)?'mask':'svg',
  replaceAsset:asset===draft.committed.asset?null:asset,restoreDefault:false,previewUrl:null,pendingCoverId:null
 });
}

export function draftSetCoverCandidate(draft,{coverId,url,name}={}){
 if(!coverId)return draft;
 return markDraft(draft,{
  pendingCoverId:coverId,previewUrl:url||null,src:url||draft.draft.src,
  name:name||draft.draft.name,restoreDefault:false,kind:'bitmap',neutral:false
 });
}

export function draftRestoreDefault(draft){
 if(!draft?.restorePreview)return draft;
 const preview=draft.restorePreview;
 return markDraft(draft,{
  restoreDefault:true,pendingCoverId:null,previewUrl:null,replaceAsset:null,
  asset:preview.asset||null,scene:preview.scene||null,candidate:preview.candidate||null,
  color:normalizeColor(preview.color)||draft.committed.color,src:preview.src||null,
  kind:preview.kind,neutral:!!preview.neutral,name:preview.name||draft.draft.name
 });
}

export function validateDraftForSave(draft){
 if(!draft)return {ok:false,error:'没有可保存的草稿'};
 if(!draft.capabilities?.save)return {ok:false,error:draft.capabilities?.readOnlyReason||'当前素材不可保存'};
 const name=String(draft.draft.name||'').trim();
 if(draft.capabilities.rename&&!name)return {ok:false,error:'名称不能为空'};
 if(draft.capabilities.color&&draft.draft.color&&!HEX.test(draft.draft.color))
  return {ok:false,error:'请选择有效颜色'};
 return {ok:true,error:null};
}

export function displayItemFromDraft(item,draft){
 if(!item)return null;
 if(!draft||draft.assetId!==item.id)return item;
 const {name,color,asset,scene,kind,candidate,neutral,previewUrl,src}=draft.draft;
 return {...item,name,color,asset,scene,kind,candidate,neutral,src:previewUrl||src,draftDirty:isAssetDraftDirty(draft)};
}

export function formatUsageRowLabel(moduleName,label){
 const mod=String(moduleName||'').trim();
 const rest=String(label||'').trim();
 if(!mod)return rest;
 if(!rest)return mod;
 if(rest.startsWith(mod))return rest;
 return mod+' · '+rest;
}

export function normalizeColor(value){
 const v=String(value||'').trim();
 return HEX.test(v)?v.toLowerCase():null;
}

function defaultColorFor(item){
 if(item?.color&&HEX.test(item.color))return item.color.toLowerCase();
 if(item?.scene?.style?.color&&HEX.test(item.scene.style.color))return item.scene.style.color.toLowerCase();
 return '#654aff';
}

function clone(value){return value==null?value:JSON.parse(JSON.stringify(value));}
