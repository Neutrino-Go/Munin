/**
 * Scheme A stage 3: per-leaf write capability matrix.
 * First period = library UI + existing RPC shell. No forged Folder bindings; no model/app writes.
 */
export function assetCapabilities(item){
 if(!item)return caps();
 if(item.source?.collection==='iconImages')return caps({readOnlyReason:'可在图标定制中采用或更换。'});
 const cat=item.category;
 if(!item.id&&['domain','subject','topic','hierarchy'].includes(cat))return caps({add:true});
 if(cat==='domain'||cat==='subject'){
  // Browse-only subject examples have no appearance key.
  if(cat==='subject'&&!item.source?.key&&item.source?.type!=='state')
   return caps({readOnlyReason:'示例学科未加入学习，不能保存外观。'});
  return caps({replace:true,restore:!!item.restorePreview,color:true,save:true,colorMode:'appearance',replaceMode:'library-asset'});
 }
 if(cat==='topic'){
  if(item.kind==='scene')
   return caps({rename:true,restore:!!item.restorePreview,restoreLabel:'恢复上一版',color:!!item.scene,save:true,colorMode:'scene',
    note:'可调整已有图标的名称和颜色。生成新图标请打开图标定制。'});
  return caps({rename:true,replace:!item.id||!!item.observed?.bindings?.length,color:!item.id||!!item.observed?.bindings?.length,add:true,save:true,colorMode:'topic-asset-scene',replaceMode:'library-asset',
   note:'主题图标来自内置图标库；不支持上传任意 SVG 文件入库。'});
 }
 if(cat==='hierarchy')
  return caps({readOnlyReason:'可在图标定制中为这个层级选择位图图标。'});
 if(cat==='home'&&item.editable===false)
  return caps({add:true,readOnlyReason:'所属主题尚未加入学习，当前图片仅供预览。'});
 if(cat==='home')
  return caps({replace:true,restore:!!item.restorePreview,restoreLabel:'恢复上一版',add:true,save:true,replaceMode:'cover-import',
   note:'首页图片为位图，色板隐藏；替换先导入候选，点保存后才采用。'});
 if(cat==='model'||cat==='app')
  return caps({readOnlyReason:'模型/应用标识无真实替换 API，本阶段保持只读。'});
 return caps({readOnlyReason:'当前分类未开放写路径。'});
}

function caps(partial={}){
 return {
  rename:false,replace:false,restore:false,color:false,add:false,save:false,
  colorMode:null,replaceMode:null,restoreLabel:'恢复默认',note:null,readOnlyReason:null,
  ...partial
 };
}

export const COLOR_SWATCHES=Object.freeze([
 '#5C7FC2','#3C97AD','#654AFF','#4E9F86','#8F9F55','#C18D59',
 '#AD9653','#AF77A2','#7D6CC2','#D9AB3D','#DC7F6A','#667382'
]);

export const LIBRARY_REPLACE_ASSETS=Object.freeze([
 'ComputingLoop','BusinessBalance','HumanitiesVoice','Atom','Network','Settings','HeartPulse','Sprout',
 'UsersRound','GraduationCap','ConciergeBell','Cpu','BrainCircuit','Bot','Layers','BookOpen','Waves',
 'MOSGate','BandDiagram','TopicGeneric','Deposition','Lithography','Capacitor','EtchProcess','EpitaxyProcess',
 'WetProcess','TubeFurnace','SeriesCapacitors'
]);
