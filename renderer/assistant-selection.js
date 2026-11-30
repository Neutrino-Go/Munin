import {button,icon} from './ui.js';

export function createSelectionTools(host,{available,canQuote}){
 const toolbar=document.createElement('div');
 toolbar.className='assistant-selection-tools';
 toolbar.hidden=true;
 toolbar.setAttribute('role','group');
 toolbar.setAttribute('aria-label','选中文字的操作');
 toolbar.setAttribute('aria-keyshortcuts','Shift+F8');
 host.closest('#app').append(toolbar);
 let selectionInfo,frame,pointerDown=false;
 const copy=()=>toolbar.querySelector('[data-action="assistant.selection.copy"]');
 const add=()=>toolbar.querySelector('[data-action="assistant.selection.quote"]');
 function hide(){
  toolbar.hidden=true;
  selectionInfo=null;
 }
 function clear(){
  const selection=window.getSelection();
  if(host.contains(selection?.anchorNode))selection.removeAllRanges();
  hide();
 }
 function update(){
  if(!available()||pointerDown){hide();return;}
  const selection=window.getSelection(),anchor=selection?.anchorNode,focus=selection?.focusNode;
  const content=(anchor?.nodeType===1?anchor:anchor?.parentElement)?.closest('.assistant-selectable');
  const selected=selection?.toString().trim();
  if(!selected||!content||!host.contains(content)||!content.contains(focus)){
   if(!toolbar.contains(document.activeElement))hide();
   return;
  }
  const viewport=content.closest('.assistant-chat-scroll')?.getBoundingClientRect();
  if(!viewport){hide();return;}
  const rects=[...selection.getRangeAt(0).getClientRects()].filter(box=>box.width>0&&box.height>0&&box.bottom>viewport.top&&box.top<viewport.bottom&&box.right>viewport.left&&box.left<viewport.right);
  const rect=rects[0];
  if(!rect){hide();return;}
  let ref;
  try{ref=JSON.parse(content.dataset.quoteRef||'null');}catch{}
  selectionInfo={text:selected,source:content.dataset.quoteSource||'对话内容',...ref};
  if(!toolbar.firstChild){
   toolbar.innerHTML=button('添加到对话','assistant.selection.quote','',{cls:'assistant-selection-add'})+
    button(icon('Copy'),'assistant.selection.copy','',{aria:'复制',cls:'assistant-selection-copy'}).replace('<button ','<button title="复制" ');
  }
  add().hidden=!(ref?.threadId&&ref?.messageId&&canQuote());
  toolbar.hidden=false;
  const {height,width}=toolbar.getBoundingClientRect();
  const line=rects.filter(box=>Math.min(rect.bottom,box.bottom)-Math.max(rect.top,box.top)>=Math.min(rect.height,box.height)/2);
  const selectedLeft=Math.max(viewport.left,Math.min(...line.map(box=>box.left)));
  const selectedRight=Math.min(viewport.right,Math.max(...line.map(box=>box.right)));
  const left=Math.max(8,viewport.left+3,Math.min(innerWidth-width-8,viewport.right-width-3,(selectedLeft+selectedRight-width)/2));
  const above=Math.max(rect.top,viewport.top)-height-7;
  const top=above>=8?above:Math.min(innerHeight-height-8,rect.bottom+7);
  toolbar.style.left=Math.round(left)+'px';
  toolbar.style.top=Math.round(top)+'px';
 }
 function requestUpdate(){
  if(frame)return;
  frame=requestAnimationFrame(()=>{frame=0;update();});
 }
 host.addEventListener('pointerdown',event=>{
  if(event.button===0&&event.target.closest('.assistant-selectable')){pointerDown=true;hide();}
 });
 for(const type of ['pointerup','pointercancel'])window.addEventListener(type,()=>{
  if(pointerDown){pointerDown=false;requestUpdate();}
 });
 toolbar.addEventListener('mousedown',event=>{
  if(event.button===0)event.preventDefault();
 });
 toolbar.addEventListener('focusout',requestUpdate);
 document.addEventListener('selectionchange',requestUpdate);
 document.addEventListener('scroll',()=>{if(!toolbar.hidden)requestUpdate();},true);
 window.addEventListener('resize',()=>{if(!toolbar.hidden)requestUpdate();});
 window.addEventListener('blur',hide);
 document.addEventListener('keydown',event=>{
  if(toolbar.hidden)return;
  if(event.key==='Escape')clear();
  if(event.key==='F8'&&event.shiftKey){
   event.preventDefault();
   (add()?.hidden?copy():add())?.focus({preventScroll:true});
  }
 });
 return {hide,clear,current:()=>selectionInfo};
}
