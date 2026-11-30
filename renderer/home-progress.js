import {h,icon,nav,empty,button as b} from './ui.js';
import {homeProgressData} from './home-progress-data.js';
import {homePage,homePageForSize,HOME_PROGRESS_PAGE_SIZE} from './home-pagination.js';

const groups=[['mastered','已掌握','mastered'],['needsPractice','需巩固','practice'],['pending','待批阅','pending'],['unseen','未复习','unseen']];
export const homeOverview=(state,now)=>homeProgressData(state,{now:now||new Date()});

export function homeWeek(data){
 const week=data.week,max=Math.max(1,...week.days.map(d=>d.reviewed)),names=['一','二','三','四','五','六','日'];
 return `<section class="home-week" aria-label="本周学习"><h2>本周学习</h2><div class="home-week-metrics"><div><span>已学</span><strong>${week.learnedDays}<small>天</small></strong></div><div title="本周已复习的不同题目，同题重复作答只计一次"><span>复习</span><strong>${week.uniqueReviewed}<small>题</small></strong></div><div><span>需巩固</span><strong>${week.needsPractice}<small>题</small></strong></div></div><div class="home-week-days" role="img" aria-label="${h(week.days.map((d,i)=>'周'+names[i]+' '+d.date+' 已复习'+d.reviewed+'题').join('；'))}">${week.days.map((d,i)=>`<div class="home-week-day${d.date===week.today?' is-today':''}" title="${h(d.date+' · 已复习'+d.reviewed+'题')}"><div class="home-week-bar"><span style="height:${Math.max(9,d.reviewed/max*100)}%"${d.reviewed?' class="has-learning"':''}></span></div><span>${names[i]}</span></div>`).join('')}</div></section>`;
}

export function homePager(route,pagination,{kind='progress',label='主题进度',key='homeProgressPage'}={}){
 const target=page=>({...route,[key]:page,...(kind==='progress'?{homeProgressPageSize:pagination.pageSize}:{})});
 if(kind==='plan')return `<nav class="home-plan-pagination home-page-dock round-dock" aria-label="计划分页" data-page-size="${pagination.pageSize}" data-total="${pagination.total}"${pagination.pages===1?' hidden':''}>${b(icon('ArrowLeft'),'home.plan.move',-1,{cls:'round-icon',aria:'上一页计划',disabled:pagination.page===1})}<span class="round-progress home-page-index" aria-live="polite">${pagination.page} / ${pagination.pages}</span>${b(icon('ArrowRight'),'home.plan.move',1,{cls:'round-icon',aria:'下一页计划',disabled:pagination.page===pagination.pages})}</nav>`;
 return `<nav class="home-${kind==='progress'?'progress':'plan'}-pagination home-page-dock round-dock" aria-label="${h(label)}分页" data-page-size="${pagination.pageSize}" data-total="${pagination.total}">${nav(icon('ArrowLeft'),target(pagination.page-1),{cls:'round-icon',aria:'上一页'+label,disabled:pagination.page===1})}<span class="round-progress home-page-index" aria-live="polite">${pagination.page} / ${pagination.pages}</span>${nav(icon('ArrowRight'),target(pagination.page+1),{cls:'round-icon',aria:'下一页'+label,disabled:pagination.page===pagination.pages})}</nav>`;
}

function donut(global,route){
 const total=global.total,shown=groups.filter(([key])=>key!=='pending'||global.pending>0),radius=44,length=2*Math.PI*radius;let offset=0;
 const segments=groups.map(([key,label,cls])=>{const portion=total?global[key]/total:0,start=offset;offset+=portion;return portion?`<circle class="home-donut-segment ${cls}" cx="60" cy="60" r="${radius}" fill="none" stroke-width="17" stroke-dasharray="${portion*length} ${length}" stroke-dashoffset="${-start*length}" transform="rotate(-90 60 60)"/>`:'';}).join('');
 const values=groups.map(([key,label,cls])=>({key,label,cls,count:global[key]})),center=`<strong data-donut-label>${total?'整体':'暂无'}</strong><span data-donut-percent>${total?'复习':'题目'}</span><small data-donut-count hidden></small>`,graphic=`<svg viewBox="0 0 120 120" role="img" data-donut-total="${total}" data-donut-values="${h(JSON.stringify(values))}" aria-label="${h(total?groups.map(([key,label])=>label+global[key]+'题').join('；'):'暂无可复习题目')}"><circle class="home-donut-track" cx="60" cy="60" r="${radius}" fill="none" stroke-width="17"/>${segments}<circle class="home-donut-active-arc" cx="60" cy="60" r="56" fill="none" stroke-width="2" transform="rotate(-90 60 60)" visibility="hidden" aria-hidden="true"/></svg>`;
 return `<div class="home-progress-summary"><div class="home-donut">${graphic}${nav(center,{name:'report',returnLocation:route},{cls:'home-donut-center',aria:'查看整体学习报告'})}</div><div class="home-progress-legend"><p>有效题目 <strong>${total}</strong></p>${shown.map(([key,label,cls])=>`<div data-home-legend="${key}"><span class="home-progress-swatch ${cls}"></span><span>${label}</span><strong>${total?global[key]:'—'}${total?'<small> / '+total+'</small>':''}</strong><span class="home-legend-percent">${total?Math.round(global[key]/total*100)+'%':'—'}</span><button type="button" class="home-legend-hit" data-donut-group="${key}" aria-pressed="false" aria-label="${h(total?label+'，'+global[key]+'题，占'+Math.round(global[key]/total*100)+'%；点击锁定或取消查看':label+'，暂无有效题目')}"${!total?' disabled':''}></button></div>`).join('')}</div></div>`;
}

export function homeSummary(C,data){return `<section class="card home-summary" aria-label="学习概览">${homeWeek(data)}${donut(data.global,C.route)}</section>`;}

export function homeRecent(C,data){
 const topics=data.topics.filter(topic=>!topic.referenceOnly);
 const size=C.homeProgressPageSize===2?2:HOME_PROGRESS_PAGE_SIZE,pagination=homePage(topics,homePageForSize(C.route.homeProgressPage||1,C.route.homeProgressPageSize,size),size),items=pagination.items;
 const rows=items.map(t=>{const available=t.total>0,filled=available?Math.floor(t.percent/5):0,description=available?'已复习 '+t.reviewed+' / '+t.total+'题':'暂无可复习题目';
  return nav(`<span class="home-progress-topic-copy"><strong title="${h(t.title)}">${h(t.title)}</strong><small>${description}</small></span><span class="home-progress-grid" role="progressbar" aria-label="${h(t.title+'的复习覆盖率')}"${available?` aria-valuemin="0" aria-valuemax="100" aria-valuenow="${t.percent}"`:' aria-valuetext="'+h(description)+'"'}>${Array.from({length:20},(_,i)=>`<i${i<filled?' class="filled"':''}></i>`).join('')}</span><span class="home-progress-percent">${available?t.percent+'%':'—'}</span>`,{name:'report',topic:t.topic,returnLocation:C.route},{cls:'home-progress-topic',aria:t.title+'，'+description+'，查看学习报告'});
 }).join('');
 return `<section class="home-recent" aria-label="各主题复习进度"><div class="home-recent-heading"><h2>最近学习情况 <span aria-hidden="true">/</span> 各主题复习进度</h2>${homePager(C.route,pagination)}</div><div class="home-progress-topics" data-page-size="${size}">${rows||empty('添加资料并审核题目后，这里会显示复习进度。')}</div></section>`;
}
