import {h,icon,bitmapIcon,sceneIcon,button as b,nav} from './ui.js';
import {activeIconImage} from './asset-ref.js';

const ASSETS=['ComputingLoop','BusinessBalance','HumanitiesVoice','Atom','Network','Settings','HeartPulse','Sprout','UsersRound','Scale','Palette','GraduationCap','ConciergeBell','Cpu','BrainCircuit','Bot','Layers','Lightbulb','BookOpen','Waves','MOSGate','BandDiagram','Zap'];
const COLORS=['#5C7FC2','#3C97AD','#654AFF','#4E9F86','#8F9F55','#C18D59','#AD9653','#AF77A2','#7D6CC2','#D9AB3D','#DC7F6A','#667382'];

export function appearanceIcon(state,item){
 const artwork=bitmapIcon(activeIconImage(state,item.key))||(item.scene
  ?sceneIcon({...item.scene,style:{...item.scene.style,color:item.color,followTheme:false}})
  :icon(item.asset||'Network'));
 return appearanceArtwork(artwork,item.color);
}

export function appearanceArtwork(artwork,value){
 const color=/^#[0-9a-f]{6}$/i.test(value||'')?' style="--appearance-color:'+h(value)+'"':'';
 return '<span class="appearance-icon"'+color+'>'+artwork+'</span>';
}

export function appearanceColorSummary(color,{location='list'}={}){
 const value=String(color||'').trim();
 const fill=/^#[0-9a-f]{6}$/i.test(value)?value:'#654aff';
 const directory=location==='directory';
 const label=directory?'当前领域配色':'当前配色';
 return '<span class="'+(directory?'galaxy-appearance-color-summary':'appearance-color-summary')+
  '" data-appearance-color="'+fill+'" data-testid="'+(directory?'map-appearance-color':'appearance-color-summary')+'"'+
  (location==='drawer'?' data-appearance-context="drawer"':'')+' role="img" title="'+label+'" aria-label="'+label+
  '"><span class="appearance-color-swatch" style="background:'+fill+'" aria-hidden="true"></span></span>';
}

export function galaxyPalette({state,route,form}){
 const {fields=[],subjects=[]}=state.galaxy||{};
 const target=[...fields,...subjects].find(item=>item.key===form?.targetKey);
 const row=item=>'<button type="button" data-action="palette.open" data-value="'+h(item.key)+'" class="appearance-row'+(target?.key===item.key?' selected':'')+'">'+appearanceIcon(state,item)+'<span class="appearance-copy"><strong>'+h(item.name)+'</strong>'+(item.fieldName?'<small>'+h(item.fieldName)+'</small>':'')+'</span>'+appearanceColorSummary(item.color)+icon('ChevronRight')+'</button>';
 let drawer='';
 if(target){
  const {scope,key,name}=target;
  const image=activeIconImage(state,key);
  const studio={name:'iconstudio',custom:true,generateIcon:true,iconTarget:{scope,key,name},returnLocation:{...route}};
  const builtinIcons=image?'':'<div class="appearance-icon-grid">'+ASSETS.map(asset=>b(icon(asset),'palette.asset',asset,{cls:!form.scene&&form.asset===asset?'selected':'',aria:asset})).join('')+'</div>';
  const colors=COLORS.map((color,index)=>b('<span style="background:'+color+'">'+(color.toLowerCase()===form.color.toLowerCase()?icon('Check'):'')+'</span>','palette.color',color,{aria:'选择托盘颜色 '+(index+1)})).join('');
  drawer='<aside class="appearance-drawer" aria-label="图标及配色编辑"><header><h2>'+h(name)+' · 图标与配色</h2>'+appearanceColorSummary(form.color,{location:'drawer'})+'</header>'+
   '<div class="appearance-drawer-body"><div class="appearance-preview">'+appearanceIcon(state,{...target,...form})+'</div><h3>图标</h3>'+builtinIcons+
   nav(icon('Image')+'AI 生成图标',studio,{cls:'appearance-custom'})+
   '<h3>颜色托盘</h3><div class="appearance-swatches">'+colors+'</div>'+
   '<label class="appearance-manual"><span>手动调色</span><input type="color" data-field="color" value="'+h(form.color)+'" aria-label="手动调色盘"></label></div>'+
   '<footer>'+b('取消','palette.close')+b('保存','form.save','',{primary:true})+'</footer></aside>';
 }
 return '<section class="appearance-page'+(target?' editing':'')+'"><div class="appearance-columns"><section><h2>十大领域</h2><p class="muted">领域图标与默认配色</p>'+
  fields.map(row).join('')+'</section><section><h2>学科</h2><p class="muted">当前已学习学科，可独立设置</p>'+
  (subjects.map(row).join('')||'<p class="muted">资料归属确认后，学科显示在这里。</p>')+
  '<details class="appearance-examples"><summary>学科示例（未加入学习）</summary><p>'+icon('BrainCircuit')+'人工智能（示例）</p><p>'+icon('Bot')+'机器人（示例）</p></details></section></div>'+
  drawer+'</section>';
}
