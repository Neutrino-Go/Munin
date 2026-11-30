import {h} from './ui.js';

const demoUrl=/^zhifu-demo:\/\/content\/[a-f0-9]{64}$/;

export function interactiveDemosHtml(demos=[]){
 if(!demos.length)return '';
 return '<section class="knowledge-demos"><h2>交互演示</h2>'+demos.map(demo=>
  '<article class="knowledge-demo"><header><div><h3>'+h(demo.title)+'</h3><p>'+h(demo.kind==='manual'?'本地导入演示':demo.kind==='document-link'?'原文关联演示':'相关知识演示')+'</p></div>'+
  (demo.current&&demoUrl.test(demo.url)?'<div class="knowledge-demo-actions"><button type="button" data-demo-fullscreen hidden aria-pressed="false">全屏展示</button><button type="button" data-demo-toggle data-demo-url="'+h(demo.url)+'" aria-expanded="false">展开演示</button></div>':'')+
  '</header>'+(demo.current?'':'<p class="muted">'+(demo.kind==='manual'?'本地演示已不可用。':'原文版本已更新，请重新关联演示。')+'</p>')+
  '<div class="knowledge-demo-player" hidden></div></article>').join('')+'</section>';
}

let fullscreen=null;
function cacheVisiblePoster(frame){
 if(!window.zhifu?.captureDemoPoster||!frame.isConnected||document.visibilityState!=='visible')return;
 const url=frame.getAttribute('src');
 if(!demoUrl.test(url||''))return;
 const bounds=frame.getBoundingClientRect();
 const left=Math.max(0,Math.ceil(bounds.left)+2),top=Math.max(0,Math.ceil(bounds.top)+2);
 const right=Math.min(innerWidth,Math.floor(bounds.right)-2),bottom=Math.min(innerHeight,Math.floor(bounds.bottom)-2);
 const width=right-left,height=bottom-top;
 if(width<240||height<140||width<bounds.width*.75||height<bounds.height*.55)return;
 // Use only the visible, unobscured demo surface. Never copy the assistant or another panel into its poster.
 for(let column=0;column<=8;column++)for(let row=0;row<=6;row++){
  if(document.elementFromPoint(left+width*column/8,top+height*row/6)!==frame)return;
 }
 window.zhifu.captureDemoPoster(url.slice(url.lastIndexOf('/')+1),{x:left,y:top,width,height}).catch(()=>{});
}
function exitFullscreen(restoreFocus=true){
 if(!fullscreen)return;
 const {card,frame,inert,returnFocus,scroll}=fullscreen;fullscreen=null;
 card.classList.remove('is-demo-fullscreen');
 document.documentElement.classList.remove('knowledge-demo-fullscreen');
 for(const [element,previous]of inert)element.inert=previous;
 card.querySelector('.knowledge-demo-fullscreenbar')?.setAttribute('hidden','');
 const button=card.querySelector('[data-demo-fullscreen]');
 if(button){button.textContent='全屏展示';button.setAttribute('aria-pressed','false');}
 frame.contentWindow?.postMessage({type:'zhifu-demo:fullscreen-state',active:false},'*');
 for(const [element,top,left]of scroll){element.scrollTop=top;element.scrollLeft=left;}
 if(restoreFocus&&returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
}
function toggleFullscreen(card){
 if(fullscreen?.card===card){exitFullscreen();return;}
 const frame=card.querySelector('.knowledge-demo-player iframe');
 if(!frame||!demoUrl.test(frame.getAttribute('src')||''))return;
 exitFullscreen(false);
 const inert=[],scroll=[],returnFocus=document.activeElement;
 for(let node=card.parentElement;node;node=node.parentElement)scroll.push([node,node.scrollTop,node.scrollLeft]);
 fullscreen={card,frame,inert,returnFocus,scroll};
 card.classList.add('is-demo-fullscreen');
 document.documentElement.classList.add('knowledge-demo-fullscreen');
 for(let node=card;node?.parentElement&&node.parentElement!==document.documentElement;node=node.parentElement){for(const sibling of node.parentElement.children)if(sibling!==node){inert.push([sibling,sibling.inert]);sibling.inert=true;}}
 card.querySelector('.knowledge-demo-fullscreenbar').removeAttribute('hidden');
 const button=card.querySelector('[data-demo-fullscreen]');
 button.textContent='退出全屏';button.setAttribute('aria-pressed','true');
 frame.contentWindow?.postMessage({type:'zhifu-demo:fullscreen-state',active:true},'*');
 if(returnFocus!==frame)frame.focus({preventScroll:true});
 setTimeout(()=>cacheVisiblePoster(frame),350);
}
function closeDemo(card){
 if(fullscreen?.card===card)exitFullscreen(false);
 const player=card.querySelector('.knowledge-demo-player');
 player.replaceChildren();
 player.hidden=true;
 const button=card.querySelector('[data-demo-toggle]');
 button.textContent='展开演示';
 button.setAttribute('aria-expanded','false');
 card.querySelector('[data-demo-fullscreen]').hidden=true;
}

document.addEventListener('click',event=>{
 const fullscreenButton=event.target.closest?.('[data-demo-fullscreen],[data-demo-exit-fullscreen]');
 if(fullscreenButton){const card=fullscreenButton.closest('.knowledge-demo');if(card)toggleFullscreen(card);return;}
 const button=event.target.closest?.('[data-demo-toggle]');
 if(!button||!demoUrl.test(button.dataset.demoUrl))return;
 const card=button.closest('.knowledge-demo');
 if(button.getAttribute('aria-expanded')==='true'){closeDemo(card);return;}
 for(const open of document.querySelectorAll('.knowledge-demo:has([data-demo-toggle][aria-expanded="true"])'))closeDemo(open);
 const frame=document.createElement('iframe');
 frame.setAttribute('sandbox','allow-scripts');
 frame.setAttribute('referrerpolicy','no-referrer');
 frame.setAttribute('allow','camera \'none\'; microphone \'none\'; geolocation \'none\'; clipboard-read \'none\'; clipboard-write \'none\'');
 frame.title=card.querySelector('h3').textContent;
 frame.src=button.dataset.demoUrl;
 const player=card.querySelector('.knowledge-demo-player');
 const bar=document.createElement('div');
 bar.className='knowledge-demo-fullscreenbar';bar.hidden=true;
 bar.innerHTML='<strong>'+h(frame.title)+'</strong><button type="button" data-demo-exit-fullscreen>退出全屏 <span aria-hidden="true">×</span></button>';
 const loading=document.createElement('div');
 loading.className='knowledge-demo-loading';
 loading.setAttribute('role','status');
 loading.textContent='正在载入演示…';
 frame.addEventListener('load',()=>{loading.remove();frame.contentWindow?.postMessage({type:'zhifu-demo:fullscreen-state',active:fullscreen?.frame===frame},'*');setTimeout(()=>cacheVisiblePoster(frame),420);},{once:true});
 player.replaceChildren(bar,frame,loading);
 player.hidden=false;
 button.textContent='收起演示';
 button.setAttribute('aria-expanded','true');
 card.querySelector('[data-demo-fullscreen]').hidden=false;
});

window.addEventListener('message',event=>{
 if(event.data?.type!=='zhifu-demo:fullscreen'||!['toggle','exit'].includes(event.data.action))return;
 const frame=[...document.querySelectorAll('.knowledge-demo-player iframe')].find(frame=>frame.isConnected&&event.source===frame.contentWindow&&demoUrl.test(frame.getAttribute('src')||''));
 if(!frame)return;
 const card=frame.closest('.knowledge-demo');
 if(event.data.action==='exit'){if(fullscreen?.card===card)exitFullscreen();}else toggleFullscreen(card);
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&fullscreen){event.preventDefault();event.stopImmediatePropagation();exitFullscreen();}},true);
new MutationObserver(()=>{if(fullscreen&&!fullscreen.card.isConnected)exitFullscreen(false);}).observe(document.documentElement,{childList:true,subtree:true});
