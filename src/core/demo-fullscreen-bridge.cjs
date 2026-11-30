'use strict';
// App-owned presentation controls. The scientific HTML snapshot stays unchanged.
function installFullscreenBridge(){
 let active=false;
 const update=()=>{const button=document.getElementById('fullscreen');if(button){button.textContent=active?'退出全屏':'全屏展示';button.setAttribute('aria-pressed',String(active));}};
 const send=action=>window.parent.postMessage({type:'zhifu-demo:fullscreen',action},'*');
 document.addEventListener('click',event=>{
  if(!event.target.closest?.('#fullscreen'))return;
  event.preventDefault();event.stopImmediatePropagation();send('toggle');
 },true);
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&active){event.preventDefault();event.stopImmediatePropagation();send('exit');}
 },true);
 window.addEventListener('message',event=>{
  if(event.source!==window.parent||event.data?.type!=='zhifu-demo:fullscreen-state'||typeof event.data.active!=='boolean')return;
  active=event.data.active;update();
 });
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',update,{once:true});else update();
}
const script='<script id="zhifu-demo-fullscreen-bridge">('+installFullscreenBridge.toString()+')();</script>';
function present(html){return /<head\b[^>]*>/i.test(html)?html.replace(/<head\b[^>]*>/i,head=>head+script):script+html;}
module.exports={present};
