import {combo, h, icon, toast} from './ui.js';

const DEFAULT_REVIEW_LIMIT = 15;
const ratings = [
  {value:'again', label:'忘记了', symbol:'RotateCcw'},
  {value:'hard', label:'有点模糊', symbol:'CircleHelp'},
  {value:'good', label:'记得', symbol:'Check'}
];

const norm = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('zh-CN');
const contextLabel = term => term.studyContext || term.category || term.documentTitle || '';
const chineseName = term => term.zhFullName ?? term.zhName ?? '';
const sourceKey = source => JSON.stringify([source.materialId,source.version,source.chapterId,source.paragraphIndex,source.label]);
const splitNames = /\s*[/／、]\s*/u;
const joinLabels = (...labels) => [...new Set(labels.filter(Boolean))].join(' · ');

function provenance(term) {
  const topic = term.studyTopicName || '';
  const qualifier = term.studyPromptContext || term.context;
  return {
    topic:qualifier && topic && !topic.includes(qualifier) ? joinLabels(topic, qualifier) : topic,
    source:term.studySourceLabel || ''
  };
}

function mentionsTerm(label, term) {
  const expected = norm(term);
  if(!expected) return false;
  if(/[\p{Script=Han}]/u.test(expected)) return norm(label).includes(expected);
  const escaped = expected.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return new RegExp('(?:^|[^a-z0-9])'+escaped+'(?:$|[^a-z0-9])','u').test(norm(label));
}

function abbreviated(value) {
  return value && value.split(splitNames).every(part=>
    /^[A-Za-z0-9][A-Za-z0-9:-]{0,19}$/u.test(part) && /\d|[A-Z].*[A-Z]|^[A-Z][a-z]{1,2}$/u.test(part));
}

function termLabel(term) {
  if(term.manual)return term.term;
  const fullName=term.fullName || '';
  const headwords=[term.term,...(term.aliases || [])].flatMap(label=>
    label.split(/[\p{Script=Han}（）()]+/u).map(piece=>piece.trim()));
  const parenthetical=/[(（]([^()（）]+)[)）](?:\s|$)/u.exec(fullName)?.[1];
  return headwords.find(abbreviated) || [parenthetical,...fullName.split(splitNames)].find(abbreviated) || fullName || term.term;
}

function sourcesFor(term) {
  const sources = [term.source,...(term.sources || []),term.zhFullNameSource].filter(Boolean);
  const values = new Map(sources.map(source=>[sourceKey(source),source]));
  return [...values.values()];
}

function action(name,label,{symbol,primary=false,disabled=false,value='',className=''}={}) {
  return `<button type="button" class="term-button ${primary?'primary ':''}${className}" data-term-action="${name}" data-term-value="${h(value)}"${disabled?' disabled':''}>${symbol?icon(symbol):''}${h(label)}</button>`;
}

export function renderTermStudy(host,{
  terms=[], topics={}, materials=[], progress={}, termsPerRound, onRate, onUndo, onSource, onQuestions, onCreate, onEdit,
  initialTermId, initialTermView, initialListQuery, sessionState={}
}={}) {
  const limit = Number.isInteger(termsPerRound) && termsPerRound > 0 && termsPerRound <= 100 ? termsPerRound : DEFAULT_REVIEW_LIMIT;
  const entries = new Map(terms.map(term=>[term.id, term]));
  const hasManual=terms.some(term=>term.manual);
  const levels = {...progress};
  const sourceTopics = new Map(materials.map(material=>[material.id,material.topic]));
  const contextTopics = new Map(terms.map(term=>[term.id,new Set([
    term.studyTopic, term.topic, sourceTopics.get(term.source?.materialId),
    ...(term.sources || []).map(source=>sourceTopics.get(source.materialId))
  ].filter(Boolean))]));
  const availableTopics = new Set([...contextTopics.values()].flatMap(ids=>[...ids]));
  const topicOptions = Object.entries(topics).filter(([id])=>availableTopics.has(id))
    .map(([value,label])=>({value,label})).sort((a,b)=>a.label.localeCompare(b.label,'zh-CN'));
  const topicIds = new Set(topicOptions.map(option=>option.value));
  const state = {
    tab:sessionState.tab || 'review',
    topic:topicIds.has(sessionState.topic)?sessionState.topic:'',
    query:sessionState.query || '',
    reverse:!!sessionState.reverse,
    selected:sessionState.selected || null,
    manualOnly:hasManual&&!!sessionState.manualOnly
  };
  let batch = [];
  let size = 0;
  let shown = false;
  let lastReview = null;
  let saving = false;
  let disposed = false;
  let listPage = sessionState.listPage || 0;

  const inScope = term => !state.topic || contextTopics.get(term.id).has(state.topic);
  const matching = () => terms.filter(inScope);
  const reviewable = term => term.reviewEnabled!==false;
  const reviewTerms = () => matching().filter(reviewable);
  const queued = term => Number.isFinite(levels[term.id]?.revisitQueuedAt);
  const practiced = term => Number.isFinite(levels[term.id]?.dueAt) && levels[term.id].dueAt > 0;

  function counts(current) {
    let due=0, fresh=0, reviewed=0;
    const now = Date.now();
    for(const term of current){
      const wasPracticed=practiced(term);
      if(wasPracticed)reviewed++;
      if(queued(term) || wasPracticed && levels[term.id].dueAt<=now)due++;
      else if(!wasPracticed)fresh++;
    }
    return {due,fresh,practiced:reviewed};
  }

  function buildBatch({all=false, startId}={}) {
    lastReview = null;
    const current = reviewTerms();
    const now = Date.now();
    const revisit = current.filter(queued).sort((a,b)=>levels[a.id].revisitQueuedAt-levels[b.id].revisitQueuedAt);
    const due = current.filter(term=>!queued(term) && practiced(term) && levels[term.id].dueAt<=now)
      .sort((a,b)=>levels[a.id].dueAt-levels[b.id].dueAt);
    const fresh = current.filter(term=>!queued(term) && !practiced(term));
    const ready=[...revisit,...due,...fresh];
    const candidates=all && !ready.length ? [...current].sort((a,b)=>levels[a.id].dueAt-levels[b.id].dueAt) : ready;
    batch = startId && entries.has(startId)&&reviewable(entries.get(startId)) ? [startId] : candidates.slice(0,limit).map(term=>term.id);
    size = batch.length;
    shown = false;
  }

  function store() {
    Object.assign(sessionState,state,{listPage, review:{batch:[...batch],size,shown,lastReview,topic:state.topic,limit}});
  }

  function changeScope(value) {
    state.topic = value;
    state.selected = null;
    listPage = 0;
    buildBatch();
    drawBody();
  }

  const initialTerm=entries.get(initialTermId);
  const openList = initialTerm&&(initialTermView==='list'||!reviewable(initialTerm));
  const options=initialTerm&&!openList?{startId:initialTermId}:{};
  if(openList){
    Object.assign(state,{tab:'list',topic:'',query:initialTerm.term,selected:initialTerm.id,manualOnly:initialTerm.manual===true});
    listPage=0;
  }else if(options.startId){
    state.tab='review';
    if(!inScope(entries.get(options.startId)))state.topic='';
  }else if(initialListQuery){
    Object.assign(state,{tab:'list',topic:'',query:initialListQuery,selected:null,manualOnly:false});
    listPage=0;
  }
  const saved = sessionState.review;
  if(saved?.topic===state.topic && saved.limit===limit && saved.batch.every(id=>entries.has(id)&&inScope(entries.get(id))&&reviewable(entries.get(id))) && (!options.startId || (saved.batch[0] || saved.lastReview?.id)===options.startId)){
    ({batch,size,shown}=saved);
    batch=[...batch];
    const previous=entries.get(saved.lastReview?.id);
    if(previous && inScope(previous) && reviewable(previous))lastReview=saved.lastReview;
  }else buildBatch(options);
  host.innerHTML = `<section class="term-study" aria-labelledby="term-study-title">
    <header class="term-study-heading">
      <div><h1 id="term-study-title">词条学习</h1><p class="muted">${terms.length} 个词条</p></div>
      <div class="term-header-actions">${onQuestions?action('questions','练习词条题',{symbol:'NotebookPen'}):''}
        ${onCreate?action('create','新增词条',{symbol:'Plus',primary:true}):''}</div>
    </header>
    <div class="term-study-tools">
      <div class="term-tabs" role="group" aria-label="词条学习视图">
        <button type="button" data-term-action="review">${icon('Layers')}复习词卡</button>
        <button type="button" data-term-action="list">${icon('BookOpen')}词条列表</button>
      </div>
      <div class="term-filters">${combo('主题','term-topic',state.topic,[{value:'',label:'全部主题'},...topicOptions],{onChange:(_key,value)=>changeScope(value)})}</div>
    </div>
    <div data-term-content></div>
  </section>`;
  const content = host.querySelector('[data-term-content]');

  function sourceMarkup(term,{includeNotes=false}={}) {
    const sources = sourcesFor(term);
    if (!sources.length) return term.sourceStale?'<small class="term-manual-meta muted">'+icon('CircleAlert')+'原文索引已更新</small>':'';
    const notes = includeNotes && term.caution
      ? `<aside class="term-caution">${icon('CircleAlert')}<span>${h(term.caution)}</span></aside>` : '';
    return `<details class="term-source">
      <summary>${icon('FileText')}原文依据${icon('ChevronDown')}</summary>
      ${notes}
      <ul>${sources.map((source,i)=>`<li>${onSource && source.materialId
        ? action('source',source.label || term.documentTitle || '查看资料',{value:i,symbol:'ExternalLink',className:'term-source-button'})
        : h(source.label || term.documentTitle || '')}</li>`).join('')}</ul>
    </details>`;
  }

  function answerMarkup(term) {
    const name=chineseName(term);
    if (!term.fullName && !name && !term.meaning && !term.caution) return '<p class="muted">原文未提供释义</p>';
    return `<div class="term-answer-sense">
      ${term.fullName?`<strong class="term-full-name">${h(term.fullName)}</strong>`:''}
      ${name?`<div class="term-zh-name">${h(name)}</div>`:''}
      ${term.meaning?`<p>${h(term.meaning)}</p>`:''}
      ${term.caution?`<aside class="term-caution">${icon('CircleAlert')}<span>${h(term.caution)}</span></aside>`:''}
    </div>`;
  }

  function statsMarkup(current) {
    const {due,fresh,practiced} = counts(current);
    return `<aside class="term-overview card" aria-label="当前范围学习情况">
      <h2>复习概览</h2>
      <dl>
        <div><dt>${icon('Clock')}待复习</dt><dd>${due}</dd></div>
        <div><dt>${icon('Layers')}新词条</dt><dd>${fresh}</dd></div>
        <div><dt>${icon('CircleCheck')}已练习</dt><dd>${practiced}</dd></div>
      </dl>
    </aside>`;
  }

  function reviewMarkup() {
    const term=entries.get(batch[0]), current=reviewTerms();
    const pulled=size-batch.length;
    const undo=lastReview?action('undo','撤销上一步',{symbol:'RotateCcw',disabled:saving,className:'term-undo'}):'';
    if(!term)return `<div class="term-review-grid">
      <section class="term-complete card" tabindex="-1">
        ${icon(current.length?'CircleCheck':'BookOpen')}
        <h2>${current.length?(size?'本组结束':'暂无到期词卡'):'此范围暂无复习词卡'}</h2>
        ${current.length?action('continue','继续复习',{symbol:'ArrowRight',primary:true}):''}
        ${undo}
        ${action('list','查看词条列表')}
      </section>${statsMarkup(current)}
    </div>`;
    const {topic,source}=provenance(term);
    const context=topic || contextLabel(term);
    const termText=termLabel(term);
    const safeLabel=label=>shown || !state.reverse || !mentionsTerm(label,termText) ? label : '';
    const clue=safeLabel(context);
    const sourceLabel=safeLabel(source);
    const fullNameRows=[['中文全称',chineseName(term)],['英文全称',term.fullName!==termText ? term.fullName : '']]
      .filter(([,name])=>name)
      .map(([label,name])=>`<div><dt>${label}</dt><dd>${h(name)}</dd></div>`).join('');
    const prompt=state.reverse?(term.meaning || '原文未提供释义'):termText;
    const [from,to]=state.reverse?['含义','术语']:['术语','含义'];
    const answer=state.reverse?`<strong class="term-recall-word">${h(termText)}</strong>`:
      term.meaning?`<p class="term-recall-meaning">${h(term.meaning)}</p>`:'<p class="muted">原文未提供释义</p>';
    return `<div class="term-review-grid">
      <div class="term-deck">
        <div class="term-review-status">
          <div class="term-meter"><progress value="${pulled}" max="${size}" aria-label="本组复习进度"></progress><span>${pulled+1} / ${size}</span></div>
          <button type="button" class="term-button term-direction" data-term-action="direction" aria-label="切换复习方向，当前${from}到${to}" ${saving?'disabled':''}><span>${from}</span>${icon('ArrowRightLeft')}<span>${to}</span></button>
        </div>
        <article class="term-flashcard card ${shown?'term-revealed':''}" aria-label="当前词卡">
          ${clue||sourceLabel?`<div class="term-card-category" title="${h(joinLabels(clue,sourceLabel))}">
            ${clue?`<span class="term-context">${h(clue)}</span>`:''}
            ${sourceLabel?`<span class="term-card-source">${icon('FileText')}${h(sourceLabel)}</span>`:''}
          </div>`:''}
          <div class="term-prompt${state.reverse?' term-prompt-reverse':''}" aria-live="polite">
            <h2>${h(prompt)}</h2>
            ${shown?'':`<p>回想${to}</p>`}
          </div>
          ${shown?`<div class="term-answer" aria-label="${to}">${answer}</div>`:''}
          ${shown&&fullNameRows?`<dl class="term-full-names">${fullNameRows}</dl>`:''}
          ${shown?'':action('reveal','显示答案',{symbol:'Eye',primary:true})}
          ${shown?`<div class="term-evidence-row">${sourceMarkup(term,{includeNotes:true})}${onQuestions&&term.hasQuestion!==false?action('questions','练习此词',{value:term.id,symbol:'NotebookPen',className:'term-source-button'}):''}</div>`:''}
        </article>
        ${shown?`<section class="term-ratings" aria-label="记忆程度"><div>${ratings.map(rating=>`<button type="button" class="term-rate term-rate-${rating.value}" data-term-action="rate" data-term-value="${rating.value}" ${saving?'disabled':''}>${icon(rating.symbol)}<span>${rating.label}</span></button>`).join('')}</div></section>`:''}
        <div class="term-deck-footer">${undo}<small><kbd>空格</kbd> 翻卡</small>${action('skip','稍后复习',{symbol:'ArrowRight',disabled:saving,className:'term-skip'})}</div>
      </div>${statsMarkup(current)}
    </div>`;
  }

  function listMarkup() {
    const tokens=norm(state.query).split(/\s+/u).filter(Boolean);
    const filtered=matching().filter(term=>{
      if(state.manualOnly&&!term.manual)return false;
      const haystack=norm([term.term,term.fullName,term.zhName,term.zhFullName,term.meaning,term.studyContext,term.context,term.category,term.documentTitle,term.studyTopicName,term.studySourceLabel,...(term.studyAliases||[])].join(' '));
      return tokens.every(token=>haystack.includes(token));
    });
    const pageSize=40, pageCount=Math.ceil(filtered.length/pageSize);
    const visible=filtered.slice(listPage*pageSize,(listPage+1)*pageSize);
    return `<div class="term-list card"><div class="term-list-toolbar">
      <label class="term-search">${icon('Search')}<input type="search" value="${h(state.query)}" data-term-query placeholder="搜索缩写、全称或中文释义" aria-label="搜索词条" aria-controls="term-list-results"></label>
      <span class="muted">${filtered.length} 个词条</span>
      ${hasManual?`<button type="button" class="term-button term-manual-filter" data-term-action="manual-filter" aria-pressed="${state.manualOnly}">${icon('Pencil')}手动词条</button>`:''}
    </div><div class="term-list-rows" id="term-list-results">${visible.map(term=>{
      const {topic,source}=provenance(term);
      const context=topic || contextLabel(term);
      const expanded=term.id===state.selected;
      return `<article class="term-list-item${expanded?' term-list-selected':''}">
        <button class="term-entry-summary" type="button" data-term-action="detail" data-term-value="${h(term.id)}" aria-expanded="${expanded}">
          <strong>${h(term.term)}</strong><span>${h(chineseName(term) || term.fullName || term.meaning || '')}</span>
          <small${term.studyContext||topic||source?' class="term-list-context"':''} title="${h(joinLabels(context,source))}">
            ${h(context)}${source?`<span class="term-list-source">${h(source)}</span>`:''}
          </small>${icon('ChevronDown')}
        </button>
        ${expanded?`<div class="term-entry-detail">${answerMarkup(term)}
          ${term.manual?`<p class="term-manual-meta muted">${icon('Pencil')}手动词条 · ${term.reviewEnabled?'已加入词卡复习':'仅保存在词条列表'}</p>`:''}
          ${term.legacyProgressSaved?`<p class="term-legacy-progress">${icon('Clock')}拆分前的复习记录已保留</p>`:''}
          <div class="term-entry-actions">${sourceMarkup(term)}
            ${reviewable(term)?action('study','复习此词',{value:term.id,symbol:'Layers',primary:true}):''}
            ${term.manual&&onEdit?action('edit','编辑词条',{value:term.id,symbol:'Pencil'}):''}
            ${onQuestions&&term.hasQuestion!==false?action('questions','练习此词',{value:term.id,symbol:'NotebookPen'}):''}
          </div>
        </div>`:''}
      </article>`;
    }).join('')||'<p class="term-list-empty muted">未找到匹配词条</p>'}</div>
      ${pageCount>1?`<div class="term-list-pages" role="group" aria-label="词条列表分页">${action('previous','上一页',{symbol:'ArrowLeft',disabled:listPage===0})}<span>${listPage+1} / ${pageCount}</span>${action('next','下一页',{symbol:'ArrowRight',disabled:listPage>=pageCount-1})}</div>`:''}
    </div>`;
  }

  function drawBody(focus) {
    store();
    for(const tab of host.querySelectorAll('.term-tabs > button')) {
      tab.setAttribute('aria-pressed',String(tab.dataset.termAction===state.tab));
    }
    content.innerHTML = state.tab==='review' ? reviewMarkup() : listMarkup();
    if(focus){
      content.querySelector(focus)?.focus({preventScroll:true});
    }
  }

  function nextCard() {
    batch.shift();
    shown=false;
    drawBody('[data-term-action="reveal"], .term-complete');
  }

  function setSaving(value) {
    saving=value;
    for(const button of host.querySelectorAll('.term-rate, .term-direction, .term-skip, .term-undo, .term-tabs button, .term-filters button, [data-term-action="continue"]')){
      button.disabled=value;
    }
  }

  async function rate(value) {
    const id=batch[0];
    if(!id || saving || !shown && value!=='later')return;
    setSaving(true);
    try{
      const result=await onRate?.(id,value);
      if(disposed)return;
      const updated=result?.undoKey?result.progress:result;
      lastReview=onUndo&&result?.undoKey?{id,key:result.undoKey,shown,reverse:state.reverse}:null;
      const now=Date.now();
      levels[id]=updated || (value==='later'?{...levels[id],revisitQueuedAt:now}:
        {level:value==='good'?1:0,dueAt:now+60000,...(value!=='good'&&{revisitQueuedAt:now})});
      setSaving(false);
      nextCard();
    }catch(error){
      if(disposed)return;
      setSaving(false);
      drawBody(value==='later'?'[data-term-action="skip"]':'[data-term-action="rate"]');
      toast(error.message || '无法保存复习进度', true);
    }
  }

  async function undoReview() {
    if(!lastReview || saving)return;
    const {id,key,shown:wasShown,reverse}=lastReview;
    setSaving(true);
    try{
      const progress=await onUndo(id,key);
      if(disposed)return;
      if(progress===null)delete levels[id];
      else levels[id]=progress;
      batch.unshift(id);
      shown=wasShown;
      state.reverse=reverse;
      lastReview=null;
      setSaving(false);
      drawBody(shown?'[data-term-action="rate"]':'[data-term-action="reveal"]');
    }catch(error){
      if(disposed)return;
      setSaving(false);
      drawBody('[data-term-action="undo"]');
      toast(error.message || '无法撤销复习操作',true);
    }
  }

  function flip() {
    if(saving || !batch.length)return;
    shown=!shown;
    drawBody(shown?'[data-term-action="rate"]':'[data-term-action="reveal"]');
  }

  function click(event){
    const control=event.target.closest('[data-term-action]');
    if(!control || !host.contains(control) || saving)return;
    const {termAction:name,termValue:value}=control.dataset;
    switch(name){
      case 'create': onCreate?.();break;
      case 'edit': onEdit?.(entries.get(value));break;
      case 'manual-filter': state.manualOnly=!state.manualOnly;state.selected=null;listPage=0;drawBody('[data-term-action="manual-filter"]');break;
      case 'list':
      case 'review':
        state.tab=name;
        drawBody(name==='list' && !control.closest('.term-tabs')?'.term-search input':null);
        break;
      case 'reveal': flip(); break;
      case 'direction': state.reverse=!state.reverse;shown=false;drawBody('[data-term-action="direction"]');break;
      case 'skip': void rate('later');break;
      case 'rate': void rate(value);break;
      case 'undo': void undoReview();break;
      case 'continue': buildBatch({all:true});drawBody('[data-term-action="reveal"]');break;
      case 'study':
        if(!entries.has(value)||!reviewable(entries.get(value)))break;
        buildBatch({startId:value});
        state.tab='review';
        drawBody('[data-term-action="reveal"]');
        break;
      case 'detail':
        state.selected=state.selected===value?null:value;
        drawBody(`[data-term-action="detail"][data-term-value="${CSS.escape(value)}"]`);
        break;
      case 'source': {
        const term=entries.get(state.tab==='list'?state.selected:batch[0]);
        const source=term&&sourcesFor(term)[Number(value)];
        if(source)onSource?.(source);
        break;
      }
      case 'questions': onQuestions?.(value || undefined);break;
      case 'previous':
      case 'next':
        listPage+=name==='next'?1:-1;
        state.selected=null;
        drawBody('.term-search input');
        content.querySelector('.term-list')?.scrollIntoView({block:'start'});
        break;
    }
  }

  function input(event) {
    const search=event.target.closest('[data-term-query]');
    if(!search)return;
    state.query=search.value;
    state.selected=null;
    listPage=0;
    store();
    const start=search.selectionStart;
    const end=search.selectionEnd;
    const list=document.createElement('template');
    list.innerHTML=listMarkup();
    const next=list.content.querySelector('.term-list');
    for(const section of ['.term-list-toolbar > span','.term-list-rows','.term-list-pages']){
      const old=content.querySelector(section), updated=next.querySelector(section);
      if(old&&updated)old.replaceWith(updated);
      else if(old)old.remove();
      else if(updated)content.querySelector('.term-list').append(updated);
    }
    if(start!==null&&end!==null)search.setSelectionRange(start,end);
  }

  function keydown(event) {
    if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.repeat || state.tab!=='review' || disposed || saving || !batch.length)return;
    if(!host.isConnected || !host.contains(event.target) && event.target!==host.closest('#main') && event.target!==document.body)return;
    if(event.target.closest('input,select,textarea,[contenteditable="true"],[data-ui="combo"]'))return;
    if(event.code==='Space' && (!event.target.closest('button') || event.target.matches('[data-term-action="reveal"],[data-term-action="rate"]'))){
      event.preventDefault();
      flip();
    }else if(shown && /^[123]$/.test(event.key)){
      event.preventDefault();
      void rate(ratings[Number(event.key)-1].value);
    }
  }

  host.addEventListener('click',click);
  host.addEventListener('input',input);
  document.addEventListener('keydown',keydown);
  drawBody();
  return ()=>{
    disposed=true;
    host.removeEventListener('click',click);
    host.removeEventListener('input',input);
    document.removeEventListener('keydown',keydown);
  };
}
