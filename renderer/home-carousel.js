import {homeCarouselModel} from './home-pagination.js';

// UI-only position; no question, plan, image file, or application data is modified.
export function mountHomeCarousel(root,{position={},onChange=()=>{}}={}){
 const view=root.ownerDocument?.defaultView||globalThis,scroller=root.querySelector('.home-action-grid');
 if(!scroller)return null;
 const cards=[...scroller.querySelectorAll('[data-plan-key]')],keys=cards.map(card=>card.dataset.planKey),pager=root.querySelector('.home-plan-pagination'),previous=pager?.querySelector('[data-value="-1"]'),next=pager?.querySelector('[data-value="1"]'),indexLabel=pager?.querySelector('.home-page-index');
 let disposed=false,frame=0,width=-1,saved={homePlanPage:position.homePlanPage||1,homePlanAnchor:position.homePlanAnchor||''};
 const listeners=[],listen=(element,type,fn,options)=>{element?.addEventListener(type,fn,options);listeners.push(()=>element?.removeEventListener(type,fn,options));};
 const geometry=()=>{const box=scroller.getBoundingClientRect(),left=scroller.scrollLeft,starts=cards.map(card=>card.getBoundingClientRect().left-box.left+left);return homeCarouselModel(keys,starts,scroller.clientWidth,scroller.scrollWidth-scroller.clientWidth,left);};
 const update=()=>{if(disposed)return;const model=geometry();saved={homePlanAnchor:model.anchor,homePlanPage:model.page};if(pager){pager.hidden=model.pages<2;pager.dataset.pageSize=String(model.size);if(previous)previous.disabled=model.page===1;if(next)next.disabled=model.page===model.pages;if(indexLabel)indexLabel.textContent=model.page+' / '+model.pages;}onChange({...saved});};
 const reduced=()=>view.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const scrollTo=(left,smooth=true)=>{scroller.scrollTo({left,behavior:smooth&&!reduced()?'smooth':'auto'});if(!smooth||reduced())update();};
 const restore=()=>{if(disposed)return;width=scroller.clientWidth;const model=geometry(),anchor=keys.indexOf(saved.homePlanAnchor),target=anchor>=0?model.targetForIndex(anchor):model.targetForPage(saved.homePlanPage);scrollTo(target,false);};
 const schedule=()=>{if(disposed||frame)return;frame=view.requestAnimationFrame(()=>{frame=0;if(scroller.clientWidth!==width)restore();else update();});};
 const move=delta=>{const model=geometry();scrollTo(model.targetForPage(model.page+(Number(delta)<0?-1:1)));};
 listen(scroller,'scroll',schedule,{passive:true});listen(scroller,'scrollend',update,{passive:true});
 listen(scroller,'wheel',event=>{if(!event.shiftKey||Math.abs(event.deltaX)>=Math.abs(event.deltaY)||scroller.scrollWidth<=scroller.clientWidth+1)return;event.preventDefault();const model=geometry();scrollTo(model.targetForIndex(model.anchorIndex+(event.deltaY>0?1:-1)));},{passive:false});
 listen(scroller,'keydown',event=>{if(event.target!==scroller)return;const model=geometry();let target;if(event.key==='ArrowRight')target=model.targetForIndex(model.anchorIndex+1);else if(event.key==='ArrowLeft')target=model.targetForIndex(model.anchorIndex-1);else if(event.key==='Home')target=0;else if(event.key==='End')target=scroller.scrollWidth-scroller.clientWidth;else if(event.key==='PageDown')target=model.targetForPage(model.page+1);else if(event.key==='PageUp')target=model.targetForPage(model.page-1);else return;event.preventDefault();scrollTo(target);});
 const observer=view.ResizeObserver?new view.ResizeObserver(()=>{if(scroller.clientWidth!==width)restore();}):null;
 observer?.observe(scroller);listen(view,'resize',restore);
 width=scroller.clientWidth;restore();
 return {move,capture:()=>({...saved}),dispose(){disposed=true;if(frame)view.cancelAnimationFrame(frame);observer?.disconnect();for(const remove of listeners)remove();}};
}
