import {h, icon, nav, heading, pill, spinner, empty, questionCode, closeDialog} from './ui.js';
import {STATUS} from './config.js';
import {highlightText} from './text-match.js';
import {interactiveDemosHtml} from './interactive-demos.js';
import {demoLinkStatus} from './demo-link-notices.js';

const filters = [
  ['all','全部'], ['demo','交互演示'], ['image','图片'], ['animation','动画'], ['text','文字与题目'],
];
const kinds = {
  demo:{label:'交互演示',icon:'Monitor',play:'打开演示'},
  image:{label:'图片',icon:'Image',play:'查看大图'},
  animation:{label:'动画',icon:'Play',play:'播放动画'},
};
const rasterUrl = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i;
const animationUrl = /^data:image\/gif;base64,[a-z0-9+/]+={0,2}$/i;
const demoUrl = /^zhifu-demo:\/\/content\/[a-f0-9]{64}$/;
let stopObserving;
const isPoster = value=>rasterUrl.test(value||'')||animationUrl.test(value||'');

function currentFilter(route) {
  return filters.some(([key])=>key===route.searchMediaFilter) ? route.searchMediaFilter : 'all';
}

function pathFor(item) {
  return [...new Set([item.materialName,item.chapterTitle,item.topicName].filter(Boolean))].join(' · ');
}

function loadingFallback(item) {
  const available = item.current!==false && item.hasThumbnail;
  const status=item.kind==='demo'?demoLinkStatus(item.linkIssue):'来源已变更';
  return `<span class="global-search-fallback" ${available?'aria-hidden="true"':''}>${icon(kinds[item.kind].icon)}<span>${item.current===false?status:available?'':'暂无预览'}</span></span>`;
}

function staleMessage(item) {
  if(item.kind==='demo'){
    const status=demoLinkStatus(item.linkIssue);
    return item.materialId?status+'，可在资料详情查看。':status+'。';
  }
  return '来源已变更，请查看当前资料。';
}

function mediaRow(item,query,selected) {
  const style=kinds[item.kind];
  return `<button type="button" class="global-search-hit${selected?' is-selected':''}" data-search-media-open="${h(item.id)}" data-search-result-key="${h(item.id)}"${selected?' aria-current="true"':''}>
    <span class="global-search-thumb"${item.current!==false&&item.hasThumbnail ? ` data-search-thumbnail="${h(item.id)}"` : ''}>${loadingFallback(item)}${item.kind==='image'?'':`<span class="global-search-thumb-kind" aria-hidden="true">${icon(style.icon)}${h(style.label)}</span>`}</span>
    <span class="global-search-copy"><span class="global-search-kind">${icon(style.icon)}${h(style.label)}</span>
      <strong>${highlightText(item.title,query)}</strong><span class="global-search-path">${highlightText(pathFor(item),query)}</span>
      ${item.current===false?'<span class="global-search-stale">'+h(staleMessage(item))+'</span>':item.matchContext||item.caption&&item.caption!==item.title?`<span class="global-search-summary">${highlightText(item.matchContext||item.caption,query)}</span>`:''}
    </span>${icon('ChevronRight','global-search-chevron')}</button>`;
}

function textRow({key,label,title,subtitle,content,destination,status,action='查看',code},route) {
  const query=route.query||'';
  const actionLabel=`${action} ${title}`;
  const statusStyle=['approved','correct','succeeded','graded','indexed'].includes(status)?'good':['needsReview','needsVerification','failed','uncertain','missing'].includes(status)?'warn':'';
  return `<article class="global-search-text-hit" data-search-result-key="${h(key)}"><div class="global-search-copy">
    <span class="global-search-kind">${icon(code?'NotebookPen':'FileText')}${h(label)}</span><strong>${highlightText(title,query)}</strong>
    <span class="global-search-path">${code ? `<span class="question-code">${highlightText(code,questionCode(query))}</span><span aria-hidden="true"> · </span>`:''}${highlightText(subtitle,query)}</span>
    ${content ? `<span class="global-search-summary">${highlightText(content,query)}</span>`:''}</div>
    ${status ? pill(STATUS[status]||status,statusStyle):''}${nav(h(action),{...destination,returnLocation:{...route}},{cls:'global-search-text-action',aria:actionLabel})}
  </article>`;
}

function textResults(data,topics) {
  return [
    ...(data.terms||[]).map(item=>({key:`term:${item.id}`,label:'词条',title:item.term,subtitle:[item.studyContext,item.fullName,item.zhName,item.meaning].filter(Boolean).join(' · '),destination:{name:'terms',termId:item.id},action:item.manual&&!item.reviewEnabled?'查看词条':'复习此词'})),
    ...(data.nodes||[]).map(item=>({key:`node:${item.id}`,label:'知识点',title:item.title,subtitle:topics[item.topic],content:item.excerpt||item.conclusion,destination:item.manual?{name:'manualKnowledge',topic:item.topic,selected:item.id}:{name:'map',topic:item.topic,materialId:item.materialId,nodeId:item.id,view:'detail'},action:'查看知识点'})),
    ...(data.topics||[]).map(item=>({key:`topic:${item.id}`,label:'知识主题',title:item.name,subtitle:'知识地图',destination:{name:'map',topic:item.id}})),
    ...(data.materials||[]).map(item=>({key:`file:${item.id}`,label:'资料',title:item.name,subtitle:[item.type,topics[item.topic]].filter(Boolean).join(' · '),destination:{name:'material',id:item.id},action:'打开'})),
    ...(data.sections||[]).map(item=>({key:`section:${item.material_id}:${item.id}`,label:'章节正文',title:item.title,subtitle:item.excerpt,destination:{name:'reader',id:item.material_id,chapterId:item.id,version:item.version},action:'阅读'})),
    ...(data.questions||[]).map(item=>({key:`question:${item.id}`,label:'题目',title:item.displayTitle||item.listTitle||item.title,subtitle:item.type+' · '+(topics[item.topic]||'未归类'),code:questionCode(item),status:item.status,destination:{name:'question',id:item.id}})),
  ];
}

export function renderGlobalSearch({search:data,route,state,searchError}) {
  const query=route.query||'';
  const back=nav(icon('ArrowLeft')+'返回',route.returnLocation||{name:'home'},{cls:'quiet global-search-back'});
  const header=heading('搜索结果',query?'“'+query+'”':'本地视觉素材与文字');
  if(searchError)return `<section class="global-search-page">${back}${header}${empty(searchError)}</section>`;
  if(!data)return `<section class="global-search-page">${back}${header}${spinner('正在搜索本地内容…')}</section>`;
  const media=(data.media||[]).filter(item=>Object.hasOwn(kinds,item.kind));
  const text=textResults(data,state?.knowledge||{});
  const filter=currentFilter(route), total=media.length+text.length;
  const totals={all:total,text:text.length};
  for(const item of media)totals[item.kind]=(totals[item.kind]??0)+1;
  const filterButtons=filters.map(([key,label])=>`<button type="button" data-search-filter="${key}" aria-pressed="${key===filter}">${h(label)} <span>${totals[key]??0}</span></button>`).join('');
  return `<section class="global-search-page" data-global-search-page>${back}${header}
    <div class="global-search-toolbar"><div class="global-search-filters" role="group" aria-label="按结果类型筛选">${filterButtons}</div>
    <p class="global-search-count muted" role="status">${(totals[filter]??0)} 条结果</p></div>
    <div class="global-search-list">${media.map(item=>`<div data-search-group="${item.kind}"${filter!=='all'&&filter!==item.kind?' hidden':''}>${mediaRow(item,query,route.searchSelection===item.id)}</div>`).join('')}
    ${text.map(item=>`<div data-search-group="text"${filter!=='all'&&filter!=='text'?' hidden':''}>${textRow({...item,destination:{...item.destination,query}},route)}</div>`).join('')}</div>
    <p class="global-search-empty empty" data-search-empty${totals[filter]?' hidden':''}>${total?'此类型没有匹配结果，可切换到「全部」。':'没有匹配结果，可以试试演示标题、图片图注或较短的关键词。'}</p></section>`;
}

function setThumbnail(wrapper,value) {
  const fallback=wrapper.querySelector('.global-search-fallback');
  if(!isPoster(value)){
    if(fallback){fallback.removeAttribute('aria-hidden');fallback.lastElementChild.textContent='暂无预览';}
    return;
  }
  const image=document.createElement('img');
  image.alt='';image.decoding='async';image.src=value;
  image.addEventListener('load',()=>fallback?.remove(),{once:true});
  image.addEventListener('error',()=>{image.remove();setThumbnail(wrapper,null);},{once:true});
  wrapper.prepend(image);
}

function sourceLocation(item,route,selection) {
  const returnLocation={...route,searchSelection:selection};
  if(item.kind==='demo'&&item.current===false&&item.linkIssue&&item.materialId)return {name:'material',id:item.materialId,returnLocation};
  if(item.current!==false&&item.materialId&&item.chapterId)return {name:'reader',id:item.materialId,chapterId:item.chapterId,version:item.version,paragraphIndex:item.paragraphIndex,query:route.query,returnLocation};
  if(item.nodeId)return {name:'map',topic:item.topic,materialId:item.materialId,nodeId:item.nodeId,view:'detail',query:route.query,returnLocation};
  if(item.materialId)return {name:'material',id:item.materialId,returnLocation};
  return null;
}

function renderExpandedImage(stage,src,title) {
  const image=document.createElement('img');
  image.alt=title||'视觉素材预览';image.decoding='async';image.src=src;
  image.addEventListener('error',()=>{if(image.isConnected)stage.textContent='素材暂时无法预览，仍可查看来源。';},{once:true});
  stage.replaceChildren(image);
}

function openMedia(item,{route,read,navigate,showDialog,thumbnail}) {
  const kind = kinds[item.kind];
  const target = sourceLocation(item,route,item.id);
  const layer = showDialog({
    title:item.title,wide:true,confirm:target?(item.current===false&&target.name==='material'?'查看资料':'查看来源'):'',cancel:'返回搜索结果',
    onConfirm:async()=>{closeDialog({force:true});return (await navigate(target))!==false;},
    secondary:item.nodeId&&item.kind==='demo'&&target?.name==='reader'?{label:'查看知识点',onClick:async()=>{
      closeDialog({force:true});return (await navigate({name:'map',topic:item.topic,materialId:item.materialId,nodeId:item.nodeId,view:'detail',query:route.query,returnLocation:target.returnLocation}))!==false;
    }}:undefined,
    body:`<div class="global-search-dialog"><div class="global-search-kind">${icon(kind.icon)}${h(kind.label)}</div>
      <p class="global-search-path">${h(pathFor(item))}</p>${item.caption&&item.caption!==item.title?`<p class="global-search-summary">${h(item.caption)}</p>`:''}
      ${item.current===false?'<p class="global-search-stale">'+h(staleMessage(item))+'</p>':''}
      <div class="global-search-preview-stage" data-search-preview-stage>${loadingFallback(item)}</div>
      ${item.current!==false?`<button type="button" class="global-search-play">${icon(item.kind==='image'?'Image':'Play')}${h(kind.play)}</button>`:''}
      <p class="muted global-search-viewer-status" aria-live="polite" data-search-viewer-status></p></div>`,
  });
  const stage=layer.querySelector('[data-search-preview-stage]');
  const indicator=layer.querySelector('[data-search-viewer-status]');
  const play=layer.querySelector('.global-search-play');
  let expanded=false;
  function loadPoster(){
    if(item.hasThumbnail&&item.current!==false)thumbnail(item.id).then(response=>{
      if(stage.isConnected&&!expanded){
        if(isPoster(response?.thumbnail))renderExpandedImage(stage,response.thumbnail,item.title);
        else setThumbnail(stage,null);
      }
    });
  }
  loadPoster();
  play?.addEventListener('click',async()=>{
    if(expanded&&item.kind==='animation'){
      expanded=false;stage.innerHTML=loadingFallback(item);loadPoster();play.innerHTML=icon('Play')+kind.play;indicator.textContent='';return;
    }
    play.disabled=true;play.setAttribute('aria-busy','true');indicator.textContent='正在读取素材…';
    try{
      const response=await read('search.media.preview',{id:item.id,playable:true});
      if(!stage.isConnected)return;
      if(response?.current===false){indicator.textContent=staleMessage(item);play.hidden=true;return;}
      const address=response?.mediaUrl||'';
      if(item.kind==='demo' && demoUrl.test(address)){
        expanded=true;stage.innerHTML=interactiveDemosHtml([{title:item.title,kind:'document-link',url:address,current:true}]);
        stage.querySelector('[data-demo-toggle]')?.click();play.hidden=true;
      }else if(item.kind==='animation' && animationUrl.test(address)){
        expanded=true;renderExpandedImage(stage,address,item.title);play.innerHTML=icon('Pause')+'停止播放';
      }else if(item.kind==='image' && rasterUrl.test(address||response?.thumbnail||'')){
        expanded=true;renderExpandedImage(stage,address||response.thumbnail,item.title);play.hidden=true;
      }else{
        indicator.textContent='素材暂时无法预览，仍可查看来源。';return;
      }
      indicator.textContent='';
    }catch(error){
      indicator.textContent=error.message||'暂时无法读取素材，可以返回来源。';
    }finally{
      play.disabled=false;play.removeAttribute('aria-busy');
    }
  });
}

export function searchReturnState(main,route) {
  return {searchMediaFilter:currentFilter(route),searchSelection:route.searchSelection||main.querySelector('.global-search-hit[aria-current="true"]')?.dataset.searchResultKey};
}

export function restoreGlobalSearch(main,route) {
  if(route.scrollTop)main.scrollTo({top:route.scrollTop,behavior:'instant'});
  if(route.searchSelection){
    const hit=[...main.querySelectorAll('[data-search-result-key]')].find(element=>element.dataset.searchResultKey===route.searchSelection);
    (hit?.matches('button')?hit:hit?.querySelector('button'))?.focus({preventScroll:true});
  }
}

export function mountGlobalSearch(main,{route,read,navigate,showDialog,search}) {
  stopObserving?.();stopObserving=null;
  if(route.name!=='search')return;
  const input=document.getElementById('global-search');
  if(input&&document.activeElement!==input)input.value=route.query;
  const page=main.querySelector('[data-global-search-page]');
  if(!page)return;
  const media=new Map((search?.media||[]).filter(item=>Object.hasOwn(kinds,item.kind)).map(item=>[item.id,item]));
  const requests=new Map();
  function thumbnail(id){
    if(!requests.has(id))requests.set(id,read('search.media.preview',{id}).catch(()=>null));
    return requests.get(id);
  }
  const load=wrapper=>thumbnail(wrapper.dataset.searchThumbnail).then(response=>{
    if(wrapper.isConnected)setThumbnail(wrapper,response?.current===false?null:response?.thumbnail);
  });
  const targets=[...page.querySelectorAll('[data-search-thumbnail]')];
  if(typeof IntersectionObserver==='function'){
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);load(entry.target);}
    },{root:main,rootMargin:'180px'});
    for(const target of targets)observer.observe(target);
    stopObserving=()=>observer.disconnect();
  }else for(const target of targets)if(!target.closest('[hidden]'))load(target);

  page.addEventListener('click',event=>{
    const group=event.target.closest('[data-search-filter]');
    if(group){
      route.searchMediaFilter=group.dataset.searchFilter;
      for(const control of page.querySelectorAll('[data-search-filter]'))control.setAttribute('aria-pressed',String(control===group));
      let visible=0;
      for(const result of page.querySelectorAll('[data-search-group]')){
        result.hidden=group.dataset.searchFilter!=='all'&&group.dataset.searchFilter!==result.dataset.searchGroup;
        if(!result.hidden)visible++;
      }
      page.querySelector('.global-search-count').textContent=`${visible} 条结果`;
      page.querySelector('[data-search-empty]').hidden=visible>0;
      if(!stopObserving)for(const target of targets)if(!target.closest('[hidden]')&&!target.querySelector('img'))load(target);
      return;
    }
    const row=event.target.closest('[data-search-result-key]');
    if(!row)return;
    route.searchSelection=row.dataset.searchResultKey;
    if(!row.hasAttribute('data-search-media-open'))return;
    const item=media.get(row.dataset.searchMediaOpen);
    if(!item)return;
    for(const prior of page.querySelectorAll('[data-search-media-open][aria-current]')){prior.removeAttribute('aria-current');prior.classList.remove('is-selected');}
    row.classList.add('is-selected');row.setAttribute('aria-current','true');
    openMedia(item,{route,read,navigate,showDialog,thumbnail});
  });
}
