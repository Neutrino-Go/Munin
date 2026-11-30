const labels={mastered:'已掌握',needsPractice:'需巩固',pending:'待批阅',unseen:'未复习'},colors={mastered:'mastered',needsPractice:'practice',pending:'pending',unseen:'unseen'};
/** Progress card width below this (px) enters Scheme A narrow center (percent only). */
export const NARROW_PROGRESS_MAX=450;
/** True when the progress summary's available width is tight, or its content overflows horizontally. */
export function progressSummaryIsNarrow(width,scrollWidth=width){
 return Number.isFinite(width)&&width>0&&(width<NARROW_PROGRESS_MAX||(Number.isFinite(scrollWidth)&&scrollWidth>width+1));
}
export function overallReviewPercent(values,total){
 if(!total)return null;
 const reviewed=values.reduce((n,v)=>n+(v.key==='unseen'?0:Number(v.count)||0),0);
 return Math.min(reviewed===total?100:99,Math.round(reviewed/total*100));
}
export function donutHit(values,total,x,y){
 const dx=x-60,dy=y-60,r=Math.hypot(dx,dy);if(!total||r<35.5||r>57)return '';
 const fraction=((Math.atan2(dx,-dy)+Math.PI*2)%(Math.PI*2))/(Math.PI*2);let end=0;
 for(const value of values){end+=value.count/total;if(value.count>0&&fraction<end)return value.key;}
 return '';
}
export function mountHomeDonut(root){
 const summary=root.querySelector('.home-progress-summary'),donut=summary?.querySelector('.home-donut'),svg=donut?.querySelector('svg[data-donut-values]');if(!svg)return null;
 let values;try{values=JSON.parse(svg.dataset.donutValues).filter(v=>Object.hasOwn(labels,v.key)&&Number.isSafeInteger(v.count)&&v.count>=0).map(v=>({...v,label:labels[v.key],cls:colors[v.key]}));}catch{return null;}
 const total=Number(svg.dataset.donutTotal)||0,center=donut.querySelector('.home-donut-center'),name=center.querySelector('[data-donut-label]'),percent=center.querySelector('[data-donut-percent]'),count=center.querySelector('[data-donut-count]'),arc=svg.querySelector('.home-donut-active-arc'),buttons=[...summary.querySelectorAll('.home-legend-hit')],listeners=[];
 let hovered='',focused='',locked='',lastType='mouse',last='';
 const listen=(element,type,fn)=>{element.addEventListener(type,fn);listeners.push(()=>element.removeEventListener(type,fn));};
 const show=()=>{const key=locked||hovered||focused,signature=key+'|'+locked;if(signature===last)return;last=signature;const value=total>0?values.find(v=>v.key===key):null;donut.classList.toggle('is-preview',!!value);donut.dataset.activeGroup=value?.key||'';name.textContent=value?value.label:total?'整体':'暂无';percent.textContent=value?Math.round(value.count/total*100)+'%':(total?(narrow?(overallReviewPercent(values,total)+'%'):'复习'):'题目');count.hidden=!value;count.textContent=value?value.count+'题':'';
  for(const button of buttons){button.closest('[data-home-legend]').classList.toggle('is-active',button.dataset.donutGroup===key);button.setAttribute('aria-pressed',String(button.dataset.donutGroup===locked));}
  if(value&&value.count&&total){const start=values.slice(0,values.indexOf(value)).reduce((n,v)=>n+v.count,0)/total,length=2*Math.PI*56;arc.setAttribute('class','home-donut-active-arc '+value.cls);arc.setAttribute('stroke-dasharray',value.count/total*length+' '+length);arc.setAttribute('stroke-dashoffset',String(-start*length));arc.setAttribute('visibility','visible');}else arc.setAttribute('visibility','hidden');
 };
 const hit=event=>{const box=svg.getBoundingClientRect();return donutHit(values,total,(event.clientX-box.left)*120/box.width,(event.clientY-box.top)*120/box.height);};
 let narrow=false;const syncNarrow=()=>{const width=summary.clientWidth||0,scroll=summary.scrollWidth||width,next=progressSummaryIsNarrow(width,scroll);summary.classList.toggle('is-narrow',next);if(next!==narrow){narrow=next;last='';show();}else narrow=next;};
 let narrowObserver=null;
 if(typeof ResizeObserver==='function'){narrowObserver=new ResizeObserver(syncNarrow);narrowObserver.observe(summary);}
 syncNarrow();
 listen(donut,'pointermove',event=>{lastType=event.pointerType||'mouse';hovered=hit(event);if(lastType==='mouse'){focused='';if(hovered&&hovered!==locked)locked='';}show();});listen(donut,'pointerleave',()=>{hovered='';show();});listen(donut,'pointerdown',event=>{lastType=event.pointerType||'mouse';});
 listen(donut,'click',event=>{if(event.target.closest?.('.home-donut-center'))return;const key=hit(event);if(!key)return;event.preventDefault();event.stopPropagation();if(lastType==='touch'||lastType==='pen'){locked=locked===key?'':key;hovered=focused='';}else{locked=focused='';hovered=key;}show();});
 for(const button of buttons){const key=button.dataset.donutGroup,hover=event=>{if(!event.pointerType||event.pointerType==='mouse'){focused='';if(key!==locked)locked='';}hovered=key;show();};listen(button,'pointerenter',hover);listen(button,'pointermove',hover);listen(button,'pointerleave',()=>{hovered='';show();});listen(button,'focus',()=>{locked=hovered='';focused=key;show();});listen(button,'blur',()=>{focused='';show();});listen(button,'click',()=>{locked=locked===key?'':key;hovered=focused='';show();});}
 listen(summary,'keydown',event=>{if(event.key==='Escape'){locked=hovered=focused='';show();}});show();
 return {dispose(){narrowObserver?.disconnect();for(const remove of listeners)remove();}};
}