import {iconImageSource,providerBrandId} from './asset-ref.js';
import {scienceHtml} from './science-text.js';
import {mountComposerParticles} from './composer-model-particles.js';
export const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export {questionCode,questionMatches} from './question-code.js';
let icons={};export function setIcons(value){icons=value;}
const approvedSymbols={ComputingLoop:'computing-loop.png',BusinessBalance:'business-balance.png',HumanitiesVoice:'humanities-voice.png'};
export const icon=(name,cls='')=>approvedSymbols[name]?`<span class="icon approved-symbol ${h(cls)}" style="--symbol-mask:url('assets/domains/${approvedSymbols[name]}')" aria-hidden="true"></span>`:icons[name]?`<span class="icon ${h(cls)}" aria-hidden="true">${icons[name]}</span>`:'';
export function bitmapIcon(image){
 const src=iconImageSource(image);
 return src?'<span class="icon knowledge-bitmap-icon" aria-hidden="true"><img src="'+h(src)+'" alt="" decoding="async"></span>':'';
}
export const button=(label,action,value='',{primary=false,disabled=false,cls='',aria=''}={})=>`<button type="button" class="action-button ${primary?'primary ':''}${h(cls)}" data-action="${h(action)}" data-value="${h(typeof value==='object'?JSON.stringify(value):value)}"${disabled?' disabled':''}${aria?` aria-label="${h(aria)}"`:''}>${label}</button>`;
export const nav=(label,route,options)=>button(label,'navigate',route,options);
export function localSearch(id,placeholder,label,query,action){
 const clear=query?button(icon('X'),action+'.clear','',{cls:'local-search-clear',aria:'清空搜索'})
  .replace('<button ','<button title="清空搜索" '):'';
 return `<div class="local-search" role="search" aria-label="${h(label)}">
  ${icon('Search')}<input id="${h(id)}" type="search" class="text-input" placeholder="${h(placeholder)}"
   aria-label="${h(label)}" aria-description="输入后按 Enter 搜索" data-local-search="${h(action+'.search')}" value="${h(query||'')}">
  <div class="local-search-actions"><kbd aria-hidden="true">Enter</kbd>${clear}</div>
 </div>`;
}
export const card=(title,body,cls='')=>`<section class="card ${cls}"><h2>${scienceHtml(title)}</h2>${body}</section>`;
export const heading=(title,subtitle='')=>`<header><h1>${scienceHtml(title)}</h1>${subtitle?`<p class="muted">${scienceHtml(subtitle)}</p>`:''}</header>`;
export const field=(label,key,value='',{type='text',area=false,disabled=false,attrs='',hint=''}={})=>`<label class="field"><span>${h(label)}</span>${area?`<textarea data-field="${h(key)}"${disabled?' disabled':''} ${attrs}>${h(value)}</textarea>`:`<input data-field="${h(key)}" type="${h(type)}" value="${h(value)}"${disabled?' disabled':''} ${attrs}>`}${hint?'<small>'+h(hint)+'</small>':''}</label>`;
export const pill=(label,cls='')=>{const checked=['已检测','文本已验证','JSON文本已验证'].includes(label);return `<span class="pill ${h(cls)}${checked?' status-verified':''}">${checked?icon('CircleCheck'):''}${h(label)}</span>`;};
export const note=(text,kind='')=>`<div class="notice ${h(kind)}">${icon(kind==='warn'?'CircleAlert':'CircleHelp')}<div>${h(text)}</div></div>`;
export const row=(title,subtitle,actions='',badge='')=>`<div class="row"><div class="copy"><strong>${scienceHtml(title)}</strong>${subtitle?`<p class="muted">${scienceHtml(subtitle)}</p>`:''}</div>${badge}<div class="flex">${actions}</div></div>`;
export const empty=(text,actions='')=>`<div class="empty">${h(text)}${actions?'<div class="actions">'+actions+'</div>':''}</div>`;
export const spinner=(text='正在处理…')=>`<div class="loading-row"><span class="spinner" aria-hidden="true"></span><span>${h(text)}</span></div>`;
let comboSequence=0;const combos=new Map();let activeMenu=null;
export function resetCombos(){closeMenu(false);combos.clear();comboSequence=0;}
export function combo(label,key,value,options,{multiple=false,disabled=false,createAction=null,placeholder='请选择',onChange}={}){
 const id='combo-'+key.replace(/[^\w-]/g,'')+'-'+(++comboSequence),items=options.map(o=>typeof o==='string'?{value:o,label:o}:o),selected=multiple?value||[]:[value],labels=items.filter(o=>selected.map(String).includes(String(o.value))).map(o=>o.label);
 combos.set(id,{id,key,value,multiple,options:items,createAction,placeholder,onChange});
 return `<label class="field"><span id="${id}-label">${h(label)}</span><span class="combo"><button type="button" id="${id}" class="combo-button" data-ui="combo" data-combo="${id}" data-combo-key="${h(key)}" aria-labelledby="${id}-label ${id}-value" aria-haspopup="listbox" aria-controls="${id}-menu" aria-expanded="false"${disabled?' disabled':''}><span class="combo-label" id="${id}-value">${h((multiple?labels.join('、'):labels[0])||placeholder)}</span>${icon('ChevronDown')}</button></span></label>`;
}
export function composerModelPicker({key,value,options,controls=[],speed={},disabled=false,fallback='Bot',iconOnly=false,readSettings,onChange,pickerLabel,closeOnSelect=false}){
 const id='composer-model-'+(++comboSequence);
 const selected=options.find(option=>option.value===value);
 const label=selected?.label||'选择模型';
 combos.set(id,{id,key,value,options,controls,speed,fallback,iconOnly,composer:true,readSettings,onChange,pickerLabel,closeOnSelect});
 return `<button type="button" id="${id}" class="composer-model-trigger${iconOnly?' model-icon-trigger':''}" data-ui="combo" data-combo="${id}" data-combo-key="${h(key)}" aria-label="${h(pickerLabel||'切换模型')} · ${h(label)}" aria-haspopup="dialog" aria-controls="${id}-menu" aria-expanded="false" title="${h(label)}"${disabled?' disabled':''}>${providerIcon(selected?.connection,fallback)}${iconOnly?'':`<span>${h(label)}</span>${icon('ChevronDown','composer-model-chevron')}`}</button>`;
}
export function closeMenu(restore=true){if(!activeMenu)return;const {button,layer,dispose}=activeMenu;dispose?.();button.setAttribute('aria-expanded','false');layer.remove();activeMenu=null;if(restore&&button.isConnected)button.focus();}
export function closeComposerModelMenu(key){
 if(activeMenu?.config?.composer&&activeMenu.config.key===key)closeMenu(false);
}
export function openActionMenu(button,items,{label='主题操作',point,onSelect,preferredWidth=208,header,contextLabel}={}){
 if(!point&&activeMenu?.button===button){closeMenu();return;}closeMenu(false);
 const layer=document.createElement('div');layer.className='menu-layer topic-context-menu';layer.id=header?.id||'topic-actions-menu';layer.dataset.input=header||contextLabel?'keyboard':'pointer';
 const optionsHtml=items.map((item,index)=>{
  const detailId=layer.id+'-hint-'+index;
  const state=item.disabled?` aria-disabled="true" aria-label="${h(item.label)}"${item.detail?` aria-describedby="${detailId}"`:''}`:'';
  return `<button type="button" class="menu-option" ${typeof item.selected==='boolean'?`role="menuitemradio" aria-checked="${item.selected}"`:'role="menuitem"'} data-action-menu-index="${index}" tabindex="-1"${state}>${item.connection?providerIcon(item.connection,'BrainCircuit'):icon(item.icon)}<span class="menu-option-label">${h(item.label)}${item.detail?`<small${item.disabled?` id="${detailId}"`:''}>${h(item.detail)}</small>`:''}</span>${item.selected?icon('Check','menu-selection-check'):item.trailingIcon?icon(item.trailingIcon,'action-menu-next'):''}</button>`;
 }).join('');
 if(header){
  layer.innerHTML=`<div class="action-menu-header"><span class="action-menu-mark" aria-hidden="true">${header.mark?h(header.mark):icon(header.icon)}</span><span class="action-menu-heading"><strong title="${h(header.title)}">${h(header.title)}</strong><small>${h(header.subtitle)}</small></span><button type="button" class="action-menu-close" data-action-menu-close aria-label="关闭资料操作" tabindex="-1">${icon('X')}</button></div><div class="action-menu-list" role="menu" aria-label="${h(label)}">${optionsHtml}</div>`;
 }else{
  layer.setAttribute('role','menu');layer.setAttribute('aria-label',label);
  layer.innerHTML=(contextLabel?`<div class="menu-context-label" aria-hidden="true" title="${h(contextLabel)}">${h(contextLabel)}</div>`:'')+optionsHtml;
 }
 document.getElementById('layers').append(layer);activeMenu={button,layer,kind:'actions'};button.setAttribute('aria-expanded','true');button.setAttribute('aria-controls',layer.id);
 const r=button.getBoundingClientRect(),width=Math.min(preferredWidth,innerWidth-16);
 layer.style.width=width+'px';
 const height=Math.min(layer.scrollHeight+(header?2:0),innerHeight-16);
 const alignToTrigger=header||contextLabel;
 const left=alignToTrigger?r.right-width:r.right-12;
 const top=alignToTrigger?(r.bottom+6+height<=innerHeight-8?r.bottom+6:r.top-height-6):r.bottom-4;
 layer.style.left=Math.max(8,Math.min(point?.x??left,innerWidth-width-8))+'px';layer.style.top=Math.max(8,Math.min(point?.y??top,innerHeight-height-8))+'px';layer.style.maxHeight=Math.max(0,innerHeight-16)+'px';
 const options=[...layer.querySelectorAll('[data-action-menu-index]')];const choose=index=>{const item=items[index];if(!item||item.disabled)return;closeMenu();onSelect(item);};
 layer.addEventListener('pointermove',e=>{layer.dataset.input='pointer';const option=e.target.closest('[data-action-menu-index]');if(option&&document.activeElement!==option)option.focus({preventScroll:true});});
 layer.addEventListener('click',e=>{if(e.target.closest('[data-action-menu-close]')){e.stopPropagation();closeMenu();return;}const option=e.target.closest('[data-action-menu-index]');if(option){e.stopPropagation();choose(Number(option.dataset.actionMenuIndex));}});
 layer.addEventListener('keydown',e=>{
  layer.dataset.input='keyboard';
  const index=options.indexOf(document.activeElement);
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu();return;}
  if(e.key==='Tab'){closeMenu();return;}
  if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation();const next=e.key==='Home'?0:e.key==='End'?options.length-1:e.key==='ArrowDown'?(index+1)%options.length:(index-1+options.length)%options.length;options[next]?.focus();}
  else if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();choose(Math.max(0,index));}
 });
 (options.find(option=>option.getAttribute('aria-checked')==='true')||options[0])?.focus({preventScroll:true});
}
// The caller decides whether a selected icon is a draft or an immediate save.
export function openIconPicker(button,items,selected,{renderIcon,customHint,onChoose,onCustom}){
 if(activeMenu?.button===button){closeMenu();return;}closeMenu(false);
 const layer=document.createElement('div');layer.className='menu-layer topic-icon-picker';layer.setAttribute('role','dialog');layer.setAttribute('aria-label','选择图标');layer.id='topic-icon-picker';
 layer.innerHTML='<div class="icon-picker-heading"><strong>选择图标</strong><button type="button" data-picker-close aria-label="关闭图标选择">'+icon('X')+'</button></div><button type="button" class="icon-custom-tile" data-picker-custom>'+icon('Image')+'<span><strong>图标定制</strong><small>AI 生成图片</small></span></button><p class="muted icon-picker-hint">'+h(customHint)+'</p><div class="icon-picker-grid" role="group" aria-label="已有图标">'+items.map((item,i)=>'<button type="button" data-picker-index="'+i+'" aria-label="'+h(item.label)+'" aria-pressed="'+(item.asset===selected)+'">'+renderIcon(item)+'<span>'+h(item.label)+'</span>'+(item.asset===selected?'<span class="icon-picker-check">'+icon('Check')+'</span>':'')+'</button>').join('')+'</div>';
 document.getElementById('layers').append(layer);activeMenu={button,layer,kind:'icon-picker'};button.setAttribute('aria-expanded','true');button.setAttribute('aria-controls',layer.id);
 const r=button.getBoundingClientRect(),width=Math.min(448,innerWidth-24);layer.style.width=width+'px';const height=Math.min(layer.scrollHeight,innerHeight-24);layer.style.maxHeight=(innerHeight-24)+'px';layer.style.left=Math.max(12,Math.min(r.right+8,innerWidth-width-12))+'px';layer.style.top=Math.max(12,Math.min(r.bottom+6,innerHeight-height-12))+'px';
 const invoke=callback=>{closeMenu();try{Promise.resolve(callback()).catch(error=>toast(error.message,true));}catch(error){toast(error.message,true);}};
 const list=[...layer.querySelectorAll('button')];layer.addEventListener('click',e=>{e.stopPropagation();if(e.target.closest('[data-picker-close]')){closeMenu();return;}if(e.target.closest('[data-picker-custom]')){invoke(onCustom);return;}const el=e.target.closest('[data-picker-index]');if(el){const item=items[Number(el.dataset.pickerIndex)];if(item)invoke(()=>onChoose(item.asset));}});
 layer.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu();}else if(e.key==='Tab'){const i=list.indexOf(document.activeElement);if(e.shiftKey&&i===0){e.preventDefault();list.at(-1)?.focus();}else if(!e.shiftKey&&i===list.length-1){e.preventDefault();list[0]?.focus();}}else if(['ArrowRight','ArrowLeft','ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();const i=list.indexOf(document.activeElement),step=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:e.key==='ArrowDown'?4:-4;list[(i+step+list.length)%list.length]?.focus();}});list.find(x=>x.getAttribute('aria-pressed')==='true')?.focus();
}
// Local asset images load in <img>, while CSS masks require cross-origin access.
function tintReportScopeIcon(image){
 const glyph=image.parentElement;
 const showFallback=()=>{glyph.outerHTML=icon('TopicGeneric');};
 const tint=()=>{
  if(!image.naturalWidth||!image.naturalHeight){showFallback();return;}
  const size=Math.ceil(glyph.clientWidth*devicePixelRatio);
  if(!size)return;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  const context=canvas.getContext('2d');
  if(!context)return;
  const scale=size/Math.max(image.naturalWidth,image.naturalHeight);
  const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
  context.drawImage(image,(size-width)/2,(size-height)/2,width,height);
  context.globalCompositeOperation='source-in';
  context.fillStyle=getComputedStyle(glyph).color;
  context.fillRect(0,0,size,size);
  image.replaceWith(canvas);
 };
 if(image.complete)tint();
 else{
  image.addEventListener('load',tint,{once:true});
  image.addEventListener('error',showFallback,{once:true});
 }
}

export function mountReportScopeIcons(host){
 for(const image of host.querySelectorAll('.scope-icon .knowledge-bitmap-icon > img'))tintReportScopeIcon(image);
}

// A report scope is a searchable single selection, sharing the common close lifecycle.
export function openReportScope(button,items,selected,onChoose,{renderIcon=()=>''}={}){
 if(activeMenu?.button===button){closeMenu();return;}closeMenu(false);
 const layer=document.createElement('div');layer.className='menu-layer report-scope-popover';layer.id='report-scope-menu';layer.setAttribute('role','dialog');layer.setAttribute('aria-label','选择报告范围');
 layer.innerHTML='<div class="report-scope-search">'+icon('Search')+'<input type="search" data-scope-search maxlength="100" aria-label="搜索主题" placeholder="搜索主题" aria-controls="report-scope-options"></div><div class="report-scope-options" id="report-scope-options" role="listbox" aria-label="报告知识范围"></div><p class="muted scope-empty" data-scope-empty role="status" hidden>没有匹配主题</p>';
 document.getElementById('layers').append(layer);activeMenu={button,layer,kind:'report-scope'};button.setAttribute('aria-expanded','true');button.setAttribute('aria-controls',layer.id);
 const search=layer.querySelector('[data-scope-search]'),grid=layer.querySelector('.report-scope-options'),emptyResult=layer.querySelector('[data-scope-empty]');let visible=[];
 const key=text=>String(text).normalize('NFKC').toLocaleLowerCase('zh-CN');
 const place=()=>{
  const anchor=button.getBoundingClientRect(),bounds=button.closest('#main')?.getBoundingClientRect();
  const left=Math.max(8,(bounds?.left??0)+8),right=Math.min(innerWidth-8,(bounds?.right??innerWidth)-12);
  const width=Math.max(0,Math.min(312,right-left));
  layer.style.width=width+'px';
  layer.style.left=Math.max(left,Math.min(anchor.right-width,right-width))+'px';
  layer.style.maxHeight='none';
  const below=Math.min(innerHeight,bounds?.bottom??innerHeight)-anchor.bottom-14;
  const above=anchor.top-Math.max(0,bounds?.top??0)-14;
  const height=Math.min(layer.scrollHeight+2,340,Math.max(below,above));
  layer.style.top=(below>=height?anchor.bottom+7:anchor.top-height-7)+'px';
  layer.style.maxHeight=Math.max(80,height)+'px';
 };
 const options=()=>[...grid.querySelectorAll('[data-scope-index]')];
 const draw=()=>{const query=key(search.value.trim());visible=items.filter(item=>!query||key(item.label).includes(query));grid.innerHTML=visible.map((item,i)=>{
  const current=item.value===selected;
  return `<button type="button" role="option" data-scope-index="${i}" aria-selected="${current}" tabindex="-1"><span class="scope-icon" aria-hidden="true">${renderIcon(item)}</span><span class="scope-name">${h(item.label)}</span>${current?`<span class="scope-check" aria-hidden="true">${icon('Check')}</span>`:''}</button>`;
 }).join('');
  mountReportScopeIcons(grid);
  emptyResult.hidden=!!visible.length;place();
 };
 const choose=index=>{const item=visible[index];if(!item)return;closeMenu();onChoose(item.value);};
 search.addEventListener('input',draw);
 grid.addEventListener('click',e=>{const option=e.target.closest('[data-scope-index]');if(option)choose(Number(option.dataset.scopeIndex));});
 layer.addEventListener('keydown',e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu();return;}
  if(e.key==='Tab'){e.preventDefault();closeMenu();return;}
  const list=options(),current=list.indexOf(document.activeElement),typing=document.activeElement===search;
  if(['ArrowDown','ArrowUp'].includes(e.key)||!typing&&['Home','End'].includes(e.key)){
   e.preventDefault();if(!list.length)return;
   const next=e.key==='Home'?0:e.key==='End'||e.key==='ArrowUp'&&current<0?list.length-1:
    e.key==='ArrowUp'?(current-1+list.length)%list.length:(current+1)%list.length;
   list[next]?.focus();
  }else if(e.key==='Enter'||!typing&&e.key===' '){e.preventDefault();choose(Math.max(0,current));}
  else if(!typing&&e.key.length===1&&!e.ctrlKey&&!e.altKey&&!e.metaKey){search.focus();search.value+=e.key;draw();}
 });
 draw();search.focus({preventScroll:true});
}
function placeMenu(layer,button){const r=button.getBoundingClientRect(),height=Math.min(layer.scrollHeight,360,innerHeight*.6),below=innerHeight-r.bottom-12,width=Math.min(innerWidth-16,Math.max(layer.dataset.createAction?260:170,r.width));layer.style.width=width+'px';layer.style.left=Math.max(8,Math.min(r.left,innerWidth-width-8))+'px';layer.style.top=(below>=height?r.bottom+7:Math.max(8,r.top-height-7))+'px';layer.style.maxHeight=Math.max(120,Math.min(360,below>=height?below:r.top-15))+'px';}
function openComposerModelMenu(button,config,change,focusKey,restoring=false){
 const layer=document.createElement('div'),parent=button.closest('[aria-modal="true"]')||document.getElementById('layers');
 const scope=button.closest('[aria-modal="true"],#assistant-panel,#main')||document;
 const fresh=config.readSettings?.();
 const controls=(fresh?.controls||config.controls).filter(control=>control.options.length>1);
 const speed={...(fresh?.speed||config.speed)};
 const speedOptions=speed.options||[],canPickSpeed=!!speed.key&&speedOptions.length>1;
 const boosted=()=>speed.value==='fast';
 const speedLabel=()=>canPickSpeed?'选择速度 · '+(speedOptions.find(option=>option.value===speed.value)?.label||'跟随项目'):speed.description||'速度固定';
 const resetIndex=control=>Math.max(0,control.options.findIndex(item=>item.value===control.resetValue));
 layer.id=config.id+'-menu';
 layer.className='menu-layer composer-model-menu';
 layer.toggleAttribute('data-accelerated',boosted());
 if(restoring)layer.style.animation='none';
 layer.setAttribute('role','dialog');
 layer.setAttribute('aria-label',config.pickerLabel||'模型与请求设置');
 const models=config.options.map((option,index)=>`<button type="button" class="composer-model-option" role="option" data-menu-index="${index}" aria-selected="${option.value===config.value}" tabindex="-1"${option.disabled?' disabled':''}>${providerIcon(option.connection,config.fallback)}<span><strong>${h(option.label)}</strong>${option.detail?`<small>${h(option.detail)}</small>`:''}</span>${option.value===config.value?icon('Check','composer-model-check'):''}</button>`).join('');
 const settings=controls.map(control=>{
  const selected=control.options.findIndex(item=>item.value===control.value);
  const index=selected<0?resetIndex(control):selected;
  const active=control.options[index],disabled=control.disabled?' disabled':'';
  return `<div class="composer-model-setting"><div class="composer-model-setting-heading"><label for="${config.id}-setting-${h(control.key)}">${h(control.label)}</label><strong class="composer-model-setting-value">${h(active.label)}</strong><button type="button" data-model-reset="${h(control.key)}" aria-label="恢复默认${h(control.label)}" title="恢复默认"${disabled}${index===resetIndex(control)?' data-at-default':''}>${icon('RotateCcw')}</button></div><div class="composer-model-rail" style="--model-position:${index/(control.options.length-1)}"><canvas aria-hidden="true"></canvas><input type="range" id="${config.id}-setting-${h(control.key)}" data-model-setting="${h(control.key)}" min="0" max="${control.options.length-1}" step="1" value="${index}" aria-valuetext="${h(active.label)}"${disabled}></div><div class="composer-model-scale" aria-hidden="true"><span>${h(control.options[0].label)}</span><span>${h(control.options.at(-1).label)}</span></div></div>`;
 }).join('');
 const speedId=config.id+'-speed';
 const speedMenu=canPickSpeed?`<div id="${speedId}" class="composer-model-speed-menu" role="menu" aria-label="速度" hidden>${speedOptions.map(option=>
  `<button type="button" class="menu-option" role="menuitemradio" data-model-speed-tier="${h(option.value)}" aria-checked="${option.value===speed.value}" tabindex="-1">${h(option.label)}${icon('Check','menu-selection-check')}</button>`).join('')}</div>`:'';
 const speedControl=config.iconOnly?'':`<div class="composer-model-speed-wrap" title="${h(speedLabel())}"><button type="button" data-model-speed aria-label="${h(speedLabel())}"${boosted()?' data-accelerated':''}${canPickSpeed?` aria-haspopup="menu" aria-controls="${speedId}" aria-expanded="false"`:' disabled'}>${icon('Zap')}</button>${speedMenu}</div>`;
 const listLabel=config.pickerLabel||'选择模型';
 layer.innerHTML=`<div class="composer-model-toolbar">${speedControl}<span>${h(listLabel)}</span></div><div class="composer-model-options" role="listbox" aria-label="${h(listLabel)}">${models}</div>${settings?`<div class="composer-model-settings">${settings}</div>`:''}`;
 parent.append(layer);
 activeMenu={button,layer,config,dispose:mountComposerParticles(layer)};
 button.setAttribute('aria-expanded','true');
 const bounds=button.getBoundingClientRect(),width=Math.min(320,innerWidth-16);
 layer.style.width=width+'px';
 const above=bounds.top-15,below=innerHeight-bounds.bottom-15;
 const height=Math.min(layer.scrollHeight+2,Math.max(above,below),430);
 layer.style.left=Math.max(8,Math.min(bounds.right-width,innerWidth-width-8))+'px';
 layer.style.top=(above>=height?bounds.top-height-7:bounds.bottom+7)+'px';
 layer.style.maxHeight=height+'px';
 const options=[...layer.querySelectorAll('[role="option"]:not(:disabled)')];
 const speedButton=layer.querySelector('[data-model-speed]:not(:disabled)');
 const speedPanel=layer.querySelector('.composer-model-speed-menu');
 const tiers=[...layer.querySelectorAll('[data-model-speed-tier]')];
 function toggleSpeed(open,restoreFocus=true){
  if(!speedPanel)return;
  speedPanel.hidden=!open;
  speedButton.setAttribute('aria-expanded',String(open));
  if(restoreFocus)(open?tiers.find(tier=>tier.getAttribute('aria-checked')==='true')||tiers[0]:speedButton)?.focus({preventScroll:true});
 }
 const slider=key=>layer.querySelector('[data-model-setting="'+CSS.escape(key)+'"]');
 const focus=()=>((focusKey&&slider(focusKey))||options.find(option=>option.getAttribute('aria-selected')==='true')||options[0]||layer.querySelector('input:not(:disabled)')||layer).focus({preventScroll:true});
 layer.tabIndex=-1;
 focus();
 function reopen(preferred){
  closeMenu(false);
  const next=scope.querySelector('[data-combo-key="'+CSS.escape(config.key)+'"]');
  const current=next&&combos.get(next.dataset.combo);
  if(current&&!next.disabled)openComposerModelMenu(next,current,change,preferred,true);
 }
 function updateSetting(input,control,commit){
  const index=input.valueAsNumber,item=control.options[index];
  if(!item)return;
  input.setAttribute('aria-valuetext',item.label);
  input.parentElement.style.setProperty('--model-position',index/(control.options.length-1));
  const setting=input.closest('.composer-model-setting');
  setting.querySelector('.composer-model-setting-value').textContent=item.label;
  setting.querySelector('[data-model-reset]').toggleAttribute('data-at-default',index===resetIndex(control));
  if(commit&&item.value!==control.value){
   control.value=item.value;
   change?.(control.key,item.value);
   if(!layer.isConnected||!button.isConnected)reopen(control.key);
  }
 }
 function chooseSpeed(value){
  if(!speedOptions.some(option=>option.value===value)||value===speed.value)return;
  speed.value=value;
  const label=speedLabel();
  speedButton.toggleAttribute('data-accelerated',boosted());
  speedButton.setAttribute('aria-label',label);
  speedButton.parentElement.title=label;
  layer.toggleAttribute('data-accelerated',boosted());
  for(const control of tiers)control.setAttribute('aria-checked',String(control.dataset.modelSpeedTier===value));
  change?.(speed.key,value);
 }
 layer.addEventListener('click',event=>{
  if(speedButton?.contains(event.target)){
   toggleSpeed(speedPanel.hidden);
   return;
  }
  const tier=event.target.closest('[data-model-speed-tier]');
  if(tier){
   toggleSpeed(false);
   chooseSpeed(tier.dataset.modelSpeedTier);
   return;
  }
  if(speedPanel&&!speedPanel.hidden)toggleSpeed(false,false);
  const option=event.target.closest('[data-menu-index]');
  if(option){
   if(option.disabled)return;
   const value=config.options[Number(option.dataset.menuIndex)]?.value;
   if(value===undefined)return;
   if(config.closeOnSelect)closeMenu(value===config.value);
   if(value!==config.value){
    config.value=value;
    change?.(config.key,value);
    if(!config.closeOnSelect)reopen();
   }
   return;
  }
  const reset=event.target.closest('[data-model-reset]');
  if(!reset)return;
  const key=reset.dataset.modelReset,input=slider(key);
  const control=controls.find(control=>control.key===key);
  input.value=String(resetIndex(control));
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.dispatchEvent(new Event('change',{bubbles:true}));
 });
 for(const name of ['input','change'])layer.addEventListener(name,event=>{
  const control=controls.find(control=>control.key===event.target.dataset.modelSetting);
  if(control)updateSetting(event.target,control,name==='change');
 });
 layer.addEventListener('keydown',event=>{
  if(speedPanel&&!speedPanel.hidden){
   if(event.key==='Escape'){event.preventDefault();event.stopPropagation();toggleSpeed(false);return;}
   const index=tiers.indexOf(document.activeElement);
   if(event.key==='Tab')toggleSpeed(false);
   else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
    event.preventDefault();event.stopPropagation();
    const next=event.key==='Home'?0:event.key==='End'?tiers.length-1:(index+(event.key==='ArrowDown'?1:-1)+tiers.length)%tiers.length;
    tiers[next]?.focus();return;
   }
  }
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMenu();return;}
  const current=options.indexOf(document.activeElement);
  if(event.key==='Tab'){
   const activeOption=options.find(option=>option.getAttribute('aria-selected')==='true');
   const settingStops=controls.filter(control=>!control.disabled).flatMap(control=>[
    slider(control.key),layer.querySelector('[data-model-reset="'+CSS.escape(control.key)+'"]')
   ]);
   const modelOption=activeOption||options[0];
   const tabbable=[speedButton,modelOption,...settingStops].filter(Boolean);
   const index=tabbable.indexOf(current>=0?modelOption:document.activeElement);
   const next=tabbable[index+(event.shiftKey?-1:1)];
   if(next){event.preventDefault();next.focus();}
   else closeMenu();
   return;
  }
  if(current<0||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  event.preventDefault();
  const next=event.key==='Home'?0:event.key==='End'?options.length-1:(current+(event.key==='ArrowDown'?1:-1)+options.length)%options.length;
  options[next]?.focus();
 });
}
export function openMenu(button,onChange){
 const config=combos.get(button.dataset.combo);if(!config||button.disabled)return;const change=config.onChange||onChange;if(activeMenu?.button===button){closeMenu();return;}closeMenu(false);
 if(config.composer){openComposerModelMenu(button,config,change);return;}
 const layer=document.createElement('div');layer.className='menu-layer';layer.dataset.createAction=config.createAction?'true':'';layer.id=config.id+'-menu';layer.setAttribute('role','listbox');layer.setAttribute('aria-labelledby',config.id+'-label');if(config.multiple)layer.setAttribute('aria-multiselectable','true');const selected=new Set((config.multiple?config.value||[]:[config.value]).map(String));
 const refresh=()=>{layer.innerHTML=config.options.map((option,index)=>`<button type="button" class="menu-option" role="option" data-menu-index="${index}" aria-selected="${selected.has(String(option.value))}" tabindex="-1"><span>${h(option.label)}</span>${selected.has(String(option.value))?icon('Check'):''}</button>`).join('')+(config.createAction?`<div class="menu-create"><button type="button" data-menu-create>${icon('Plus')}${h(config.createAction.label)}</button></div>`:'')+(config.multiple?`<div class="menu-footer"><span>已选 ${selected.size} 项</span><button type="button" data-menu-done>完成</button></div>`:'');};
 refresh();(button.closest('[aria-modal="true"]')||document.getElementById('layers')).append(layer);activeMenu={button,layer,config};button.setAttribute('aria-expanded','true');placeMenu(layer,button);const options=()=>[...layer.querySelectorAll('[role=option],[data-menu-create]')];const index=Math.max(0,config.options.findIndex(o=>selected.has(String(o.value))));
 const focusOption=option=>{
  if(!option)return;
  option.focus({preventScroll:true});
  const frame=layer.getBoundingClientRect(),item=option.getBoundingClientRect();
  if(item.top<frame.top)layer.scrollTop+=item.top-frame.top;
  else if(item.bottom>frame.bottom)layer.scrollTop+=item.bottom-frame.bottom;
 };
 focusOption(options()[index]);
 const choose=i=>{if(config.createAction&&i===config.options.length){closeMenu();change?.(config.key,null,{create:true});return;}const option=config.options[i];if(!option)return;if(config.multiple){const v=String(option.value);selected.has(v)?selected.delete(v):selected.add(v);config.value=config.options.filter(o=>selected.has(String(o.value))).map(o=>o.value);const label=document.getElementById(config.id+'-value');if(label)label.textContent=config.options.filter(o=>selected.has(String(o.value))).map(o=>o.label).join('、')||config.placeholder;refresh();change?.(config.key,config.value,{multiple:true});placeMenu(layer,button);focusOption(options()[i]);}else{config.value=option.value;const label=document.getElementById(config.id+'-value');if(label)label.textContent=option.label;closeMenu();change?.(config.key,option.value);}};
 layer.addEventListener('click',e=>{if(e.target.closest('[data-menu-create]')){choose(config.options.length);return;}const option=e.target.closest('[data-menu-index]');if(option)choose(Number(option.dataset.menuIndex));if(e.target.closest('[data-menu-done]'))closeMenu();});
 let typeahead='',typeTimer;
 layer.addEventListener('keydown',e=>{const items=options();let current=items.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMenu();return;}if(e.key==='Tab'){closeMenu();return;}if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();current=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?(current+1)%items.length:(current-1+items.length)%items.length;focusOption(items[current]);}else if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(Math.max(0,current));}else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey){typeahead+=e.key.toLowerCase();clearTimeout(typeTimer);typeTimer=setTimeout(()=>typeahead='',700);const found=config.options.findIndex(o=>o.label.toLowerCase().startsWith(typeahead));if(found>=0)focusOption(items[found]);}});
}
document.addEventListener('pointerdown',e=>{if(activeMenu&&!activeMenu.layer.contains(e.target)&&!activeMenu.button.contains(e.target))closeMenu(false);});
window.addEventListener('resize',()=>closeMenu(false));
document.addEventListener('scroll',event=>{
 if(!activeMenu||activeMenu.layer.contains(event.target))return;
 const {button, layer, config}=activeMenu;
 if(config&&!config.composer&&event.target instanceof Element&&event.target.contains(button)){
  const bounds=event.target.getBoundingClientRect(),target=button.getBoundingClientRect();
  if(target.bottom>Math.max(0,bounds.top)&&target.top<Math.min(innerHeight,bounds.bottom)&&
   target.right>Math.max(0,bounds.left)&&target.left<Math.min(innerWidth,bounds.right)){
   placeMenu(layer,button);
   return;
  }
 }
 if(config?.composer&&event.target instanceof Element&&!event.target.contains(button))return;
 closeMenu(false);
},true);
let dialogState=null;
document.addEventListener('keydown',event=>{
 if(!dialogState||activeMenu||event.key!=='Tab'||event.defaultPrevented)return;
 const {layer}=dialogState,host=document.getElementById('toasts'),focused=document.activeElement;
 if(!layer.contains(focused)&&!host?.contains(focused))return;
 const controls=[...layer.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]'),
  ...host?.querySelectorAll('button:not(:disabled)')||[]].filter(element=>element.offsetParent!==null&&element.tabIndex>=0);
 const index=controls.indexOf(focused);
 if(index<0)return;
 const next=controls[(index+(event.shiftKey?-1:1)+controls.length)%controls.length];
 event.preventDefault();
 next.focus();
});
export function closeDialog({force=false,restore=true}={}){if(!dialogState)return;if(dialogState.busy&&!force)return;closeMenu(false);const old=dialogState;dialogState=null;for(const button of old.layer.querySelectorAll('[data-ui="combo"]'))combos.delete(button.dataset.combo);old.layer.remove();document.querySelector('.app-shell').inert=false;document.querySelector('.titlebar').inert=false;const assistant=document.getElementById('assistant-panel');if(assistant)assistant.inert=false;if(restore&&old.origin?.isConnected)old.origin.focus();old.onClose?.();}
export function showDialog({title,body,confirm='确定',cancel='取消',onConfirm=()=>true,onClose,wide=false,secondary}){
 closeDialog({force:true,restore:false});const layer=document.createElement('div');layer.className='overlay';
 const confirmLabel=confirm||'';
 const cancelLabel=cancel||'';
 const secondaryLabel=secondary?.label||'';
 layer.innerHTML=`<section class="dialog ${wide?'wide':''}" role="dialog" aria-modal="true" aria-owns="toasts" aria-label="${h(title)}"><button type="button" class="dialog-close" data-dialog="close" aria-label="关闭" data-label="关闭">×</button><h2>${scienceHtml(title)}</h2><div class="dialog-body">${body}</div><div class="dialog-footer">${secondary?`<button type="button" class="action-button secondary-action ${secondary.danger?'danger':''}" data-dialog="secondary" data-label="${h(secondaryLabel)}" aria-label="${h(secondaryLabel)}">${h(secondaryLabel)}</button>`:''}${cancel?`<button type="button" class="action-button" data-dialog="close" data-label="${h(cancelLabel)}" aria-label="${h(cancelLabel)}">${h(cancelLabel)}</button>`:''}${confirm?`<button type="button" class="action-button primary" data-dialog="confirm" data-label="${h(confirmLabel)}" aria-label="${h(confirmLabel)}">${h(confirmLabel)}</button>`:''}</div></section>`;
 document.getElementById('layers').append(layer);document.querySelector('.app-shell').inert=true;document.querySelector('.titlebar').inert=true;const assistant=document.getElementById('assistant-panel');if(assistant)assistant.inert=true;const current={layer,origin:document.activeElement,busy:false,onClose};dialogState=current;
 layer.addEventListener('click',async e=>{
  const action=e.target.closest('[data-dialog]')?.dataset.dialog;
  if(e.target===layer||action==='close'){if(current.busy)return;closeDialog();return;}
  if(!action||current.busy)return;
  const control=e.target.closest('button');
  current.busy=true;
  const siblings=[...layer.querySelectorAll('[data-dialog]')].filter(btn=>btn!==control);
  for(const btn of siblings){btn.disabled=true;btn.dataset.dialogBusyLock='1';}
  const before=control.innerHTML;
  const stableLabel=control.getAttribute('data-label')||control.getAttribute('aria-label')||confirmLabel||'';
  control.disabled=true;
  control.setAttribute('aria-busy','true');
  if(stableLabel){control.setAttribute('data-label',stableLabel);control.setAttribute('aria-label',stableLabel);}
  control.innerHTML='<span class="spinner" aria-hidden="true"></span>正在处理';
  try{const result=action==='secondary'?await secondary.onClick(layer):await onConfirm(layer);if(result!==false&&dialogState===current)closeDialog({force:true});}
  catch(error){toast(error.message,true);}
  finally{
   current.busy=false;
   if(control.isConnected){
    control.disabled=false;
    control.removeAttribute('aria-busy');
    control.innerHTML=before;
    if(stableLabel){control.setAttribute('data-label',stableLabel);control.setAttribute('aria-label',stableLabel);}
   }
   for(const btn of siblings){if(btn.isConnected&&btn.dataset.dialogBusyLock){btn.disabled=false;delete btn.dataset.dialogBusyLock;}}
  }
 });
 layer.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!activeMenu){event.preventDefault();closeDialog();}
 });
 (layer.querySelector('input:not(:disabled),textarea:not(:disabled),.combo-button:not(:disabled)')||layer.querySelector('[data-dialog=confirm]')||layer.querySelector('button')).focus();return layer;
}

export const dialogValue=(layer,key)=>layer.querySelector(`[data-field="${CSS.escape(key)}"]`)?.value??'';
const toastIcons = {
 success: 'CircleCheck',
 info: 'CircleInfo',
 warn: 'CircleAlert',
 error: 'CircleX'
};

export function toast(text, options = false) {
 const host = document.getElementById('toasts');
 const { kind: requestedKind, detail, action } = typeof options === 'boolean'
  ? { kind: options ? 'error' : 'success' }
  : options;
 const kind = Object.hasOwn(toastIcons, requestedKind) ? requestedKind : 'info';
 const urgent = kind === 'error' || kind === 'warn';
 const notice = document.createElement('div');
 notice.className = 'toast top-notice' + (kind === 'error' ? ' error' : '');
 notice.dataset.noticeKind = kind;
 notice.innerHTML = icon(toastIcons[kind], 'top-notice-icon') +
  '<div class="top-notice-copy" role="' + (urgent ? 'alert' : 'status') + '"><strong>' + h(text) + '</strong>' +
  (detail ? '<p>' + h(detail) + '</p>' : '') + '</div>' +
  '<div class="top-notice-actions">' +
  (action ? '<button class="top-notice-action" type="button">' + h(action.label) + '</button>' : '') +
  '<button class="top-notice-close" type="button" aria-label="关闭提示" title="关闭提示">' + icon('X') + '</button></div>';
 let timeout;
 let returnFocus = document.activeElement;
 function dismiss() {
  clearTimeout(timeout);
  const focused = notice.contains(document.activeElement);
  notice.remove();
  if (focused && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
 }
 function scheduleDismissal() {
  clearTimeout(timeout);
  if (!action && !notice.matches(':hover') && !notice.contains(document.activeElement)) {
   timeout = setTimeout(dismiss, urgent ? 8000 : 4500);
  }
 }
 notice.querySelector('.top-notice-close').addEventListener('click', dismiss);
 if (action) {
  notice.querySelector('.top-notice-action').addEventListener('click', async () => {
   dismiss();
   try {
    await action.run();
   } catch (error) {
    toast(error.message || '操作未完成', true);
   }
  });
 }
 notice.addEventListener('pointerenter', () => clearTimeout(timeout));
 notice.addEventListener('pointerleave', scheduleDismissal);
 notice.addEventListener('focusin', event => {
  if (event.relatedTarget && !notice.contains(event.relatedTarget)) returnFocus = event.relatedTarget;
  clearTimeout(timeout);
 });
 notice.addEventListener('focusout', () => queueMicrotask(scheduleDismissal));
 host.append(notice);
 scheduleDismissal();
}
export const hasMenu=()=>!!activeMenu;
export const dialogOpen=()=>!!dialogState;

export function iconNames(){return [...Object.keys(icons),...Object.keys(approvedSymbols)];}
export function sceneIcon(value){
 const data=value?.scene||value;if(!data?.elements?.length)return icon('TopicGeneric');const color=/^#[0-9a-f]{6}$/i.test(data.style?.color)?data.style.color:'#684bff',stroke=Number(data.style?.stroke);if(!Number.isFinite(stroke)||stroke<.8||stroke>3)return icon('TopicGeneric');
 const layers=data.elements.slice(0,16).map(e=>{const x=Number(e.x),y=Number(e.y),size=Number(e.size),rotation=Number(e.rotation||0);if(!(Object.hasOwn(icons,e.asset)&&typeof icons[e.asset]==='string'||Object.hasOwn(approvedSymbols,e.asset))||![x,y,size,rotation].every(Number.isFinite)||x<0||y<0||size<2||size>24||x+size>24.01||y+size>24.01||Math.abs(rotation)>180)return '';const svg=approvedSymbols[e.asset]?icon(e.asset):icons[e.asset].replace(/stroke-width="[0-9.]+"/g,'stroke-width="'+(stroke*24/size)+'"');return '<span class="scene-layer" style="left:'+(x/24*100)+'%;top:'+(y/24*100)+'%;width:'+(size/24*100)+'%;height:'+(size/24*100)+'%;transform:rotate('+rotation+'deg)">'+svg+'</span>';}).join('');return '<span class="icon topic-scene" aria-hidden="true" style="color:'+h(data.style.followTheme!==false&&color==='#684bff'?'var(--purple)':color)+'">'+layers+'</span>';
}

// Provider identity uses packaged official assets, never remote URLs supplied by a model.
const providerBrands={DeepSeek:{asset:'deepseek.ico',label:'DeepSeek'},OpenAI:{asset:'openai.png',label:'OpenAI'},Anthropic:{asset:'anthropic.png',label:'Claude'},Kimi:{asset:'kimi.png',label:'Kimi'},GLM:{asset:'glm.png',label:'GLM'},'Google Gemini':{asset:'gemini.png',label:'Google Gemini'}};
export function providerIcon(connection,fallback='Bot'){
 const brand=providerBrands[providerBrandId(connection)];
 return brand?`<img class="provider-icon" src="assets/providers/${brand.asset}" alt="${brand.label}" width="24" height="24">`:icon(fallback,'provider-icon');
}
