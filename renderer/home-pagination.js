export const HOME_PLAN_PAGE_SIZE=2;
export const HOME_PROGRESS_PAGE_SIZE=4;

export function homePage(items,requested=1,size=HOME_PROGRESS_PAGE_SIZE){
 const pageSize=Number.isSafeInteger(size)&&size>0?size:HOME_PROGRESS_PAGE_SIZE,pages=Math.max(1,Math.ceil(items.length/pageSize)),value=Number(requested),page=Math.min(pages,Math.max(1,Number.isSafeInteger(value)?value:1)),start=(page-1)*pageSize;
 return {page,pages,pageSize,start,items:items.slice(start,start+pageSize),total:items.length};
}
// Keep the first visible item when an available-width change alters capacity.
export function homePageForSize(page,previousSize,size){
 const value=Number(page),oldSize=Number(previousSize);
 return Number.isSafeInteger(value)&&value>0&&Number.isSafeInteger(oldSize)&&oldSize>0&&oldSize!==size?Math.floor((value-1)*oldSize/size)+1:page;
}

// A continuous row may end on an overlapping viewport when its final group is short.
export function homeCarouselModel(keys,starts,viewport,maxLeft,left=0){
 const total=keys.length,limit=Math.max(0,Number(maxLeft)||0),bounded=Math.max(0,Math.min(limit,Number(left)||0)),step=total>1?Math.max(1,starts[1]-starts[0]):Math.max(1,viewport),size=Math.max(1,Math.min(total||1,Math.round(viewport/step)||1)),stops=[];
 for(let index=0;index<total;index+=size){const stop=Math.min(limit,Math.max(0,starts[index]||0));if(!stops.length||Math.abs(stops.at(-1)-stop)>.5)stops.push(stop);}
 if(!stops.length)stops.push(0);
 const nearest=values=>values.reduce((best,value,index)=>Math.abs(value-bounded)<=Math.abs(values[best]-bounded)?index:best,0),anchorIndex=total?nearest(starts):0,page=nearest(stops)+1;
 return {page,pages:stops.length,size,anchorIndex,anchor:keys[anchorIndex]||'',left:bounded,stops,targetForPage:page=>stops[Math.max(0,Math.min(stops.length-1,(Number(page)||1)-1))],targetForIndex:index=>Math.max(0,Math.min(limit,starts[Math.max(0,Math.min(total-1,index))]||0))};
}
