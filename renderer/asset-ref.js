/** Scheme A stage 2/3: AssetRef normalization. Stage-3 adds color projection; still no materials table. */
export const FIELD_DEFAULTS=Object.freeze([
 {id:'science',name:'数学与自然科学',asset:'Atom'},
 {id:'information',name:'计算机与信息技术',asset:'ComputingLoop'},
 {id:'engineering',name:'工程与制造',asset:'Settings'},
 {id:'health',name:'医学与健康',asset:'HeartPulse'},
 {id:'agriculture',name:'农业与生态资源',asset:'Sprout'},
 {id:'social',name:'社会与行为科学',asset:'UsersRound'},
 {id:'business',name:'经济、商业与法律',asset:'BusinessBalance'},
 {id:'humanities',name:'人文、语言与艺术',asset:'HumanitiesVoice'},
 {id:'education',name:'教育与学习科学',asset:'GraduationCap'},
 {id:'services',name:'服务领域',asset:'ConciergeBell'}
]);
export const domainAssetId=field=>'domain:'+(field.id||field.key||field.asset);
// Preserve stage-1 IDs, including the subject:<subject:key> prefix for projected subjects.
export const subjectAssetId=subject=>'subject:'+(subject.key||(subject.fieldId+'|'+subject.name));
export const topicAssetId=(topic,active,asset)=>active&&(active.scene||!active.asset)?'topic-scene:'+topic:'topic:'+(active?.asset||asset||'TopicGeneric');
export const iconImageAssetId=id=>'icon-image:'+id;

export function iconImageSource(image){
 const id=image?.id;
 if(typeof id!=='string'||!/^[a-zA-Z0-9_-]+$/.test(id))return null;
 const url='zhifu-asset://icon/'+id;
 return image.url===url?url:null;
}

export function activeIconImage(state,targetKey){
 const id=state?.iconImageBindings?.[targetKey]?.activeId;
 if(!id)return null;
 const image=(state.iconImages||[]).find(item=>item.id===id&&
  (item.targetKey===targetKey||targetKey?.startsWith('topic:')&&item.targetKey?.startsWith('topic:')));
 return iconImageSource(image)?image:null;
}
export const subjectDefaultAsset=subject=>/半导体/.test(subject.name||'')?'Cpu':/人工智能/.test(subject.name||'')?'BrainCircuit':/机器人/.test(subject.name||'')?'Bot':'Network';
export function appearanceFor(state,item,scope){
 const key=item.key||(scope==='field'?'field:'+item.id:'');
 return {...item,...(state.galaxy?.appearances?.[key]||{})};
}
export const defaultAssetRef=asset=>({kind:'svg',storagePointer:{type:'builtin',asset}});
export function normalizeAssetRef(partial){
 const kind=partial.kind||'svg',displayName=partial.displayName||partial.name||partial.id;
 const storagePointer=partial.storagePointer||(kind==='scene'
  ?{type:'state-scene',key:partial.id}
  :partial.asset?{type:'builtin',asset:partial.asset}
  :partial.src?{type:partial.src.startsWith('zhifu-asset:')?'local-protocol':'packaged',url:partial.src}:null);
 const color=typeof partial.color==='string'&&/^#[0-9a-fA-F]{6}$/.test(partial.color)?partial.color.toLowerCase():null;
 return {...partial,id:String(partial.id),kind,category:partial.category,displayName,name:displayName,
  storagePointer,source:partial.source||{type:'packaged'},defaultRef:partial.defaultRef||null,
  colorable:!!partial.colorable,color,asset:partial.asset||null,src:partial.src||null,
  scene:partial.scene||null,candidate:partial.candidate||null,
  inUse:false,usages:[],appliedSummary:'',readOnly:true,
  searchText:[displayName,partial.asset,partial.id].filter(Boolean).join(' ')};
}

// Shared with providerIcon: inferred response/model identity wins over configured provider.
export function providerBrandId(connection){
 const model=String(connection?.lastResponseModel||connection?.model||'').toLowerCase();
 const inferred=/^deepseek/.test(model)?'DeepSeek':/^(gpt-|chatgpt-|o[134](?:-|$))/.test(model)?'OpenAI':/^claude/.test(model)?'Anthropic':/^(kimi|moonshot)/.test(model)?'Kimi':/^glm/.test(model)?'GLM':null;
 const id=inferred||connection?.provider;
 return ['DeepSeek','OpenAI','Anthropic','Kimi','GLM','Google Gemini'].includes(id)?id:null;
}
