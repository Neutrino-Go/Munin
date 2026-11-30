const asDate = date => date ? `${Number(date.slice(5,7))}月${Number(date.slice(8))}日` : '—';
const axisDate = date => date ? `${Number(date.slice(5,7))}/${Number(date.slice(8))}` : '—';
const totals = counts=>counts.reduce((sum,value)=>sum+value,0);
const dateSpan = (bucket,format=asDate) => bucket?.end&&bucket.end!==bucket.date?
  `${format(bucket.date)}–${format(bucket.end)}`:format(bucket?.date);
const readoutDateSpan = bucket => bucket?.end&&bucket.date.slice(0,4)!==bucket.end.slice(0,4)?
  dateSpan(bucket,date=>date.slice(0,4)+'年'+asDate(date)):dateSpan(bucket);

function periodTitle({granularity,days}) {
  if(granularity==='week')return {frequency:'按周',volume:'每周作答量'};
  if(granularity==='month')return {
    frequency:'按月汇总',
    volume:days.some(day=>day.end && day.date.slice(0,7)!==day.end.slice(0,7))?'分月段作答量':'每月作答量'
  };
  return {frequency:'',volume:'每日作答量'};
}

function axisBucket(bucket,granularity,showEnd=false) {
  const date=showEnd?bucket?.end||bucket?.date:bucket?.date;
  return granularity==='month'&&date?date.slice(0,7).replace('-','/') : axisDate(date);
}

function dayAction(ctx,bucket) {
  const date=ctx.h(bucket.date);
  return `data-action="report.day" data-value="${date}" data-report-day="${date}"`;
}

function segmentButton(ctx,{kind,name,count,color,bucket,css,position}) {
  const h=ctx.h;
  const payload=bucket?{kind,date:bucket.date}:{kind};
  const label=`${bucket?dateSpan(bucket,date=>date)+' · ':''}${name} ${ctx.fmt(count)} 条`;
  const pressed=ctx.selectedCategory===kind&&(!bucket||ctx.selectedDay===bucket.date);
  return `<button type="button" class="ra-segment ${css}" data-action="report.segment" data-value="${h(JSON.stringify(payload))}" data-report-kind="${h(kind)}"${bucket?` data-report-date="${h(bucket.date)}"`:''} style="--series:${color};${position}" aria-label="${h(label)}" aria-pressed="${pressed}"><span class="ra-segment-number" aria-hidden="true">${h(ctx.fmt(count))} 条</span></button>`;
}

function metric(ctx,label,value,detail,highlight=false) {
  return `<section class="rp-card ra-metric${highlight?' ra-highlight':''}">
    <span class="ra-metric-label">${ctx.h(label)}</span><strong>${ctx.h(value)}</strong>
    <small>${ctx.h(detail)}</small>
  </section>`;
}

function legend(ctx,series,showCounts=true) {
  return `<ul class="ra-legend">${series.map(({name,count,color})=>
    `<li><span><i class="ra-swatch" aria-hidden="true" style="--series:${color}"></i>${ctx.h(name)}</span>${showCounts?`<strong>${ctx.fmt(count)}</strong>`:''}</li>`).join('')}</ul>`;
}

function pointLabel(ctx,day) {
  return `${dateSpan(day,date=>date)} · 作答 ${ctx.fmt(day.answers)} 条 · 客观题 ${ctx.fmt(day.correct)} / ${ctx.fmt(day.objective)}`;
}

function trend(ctx) {
  const {days,granularity,summary,selectedDay,h,pct,fmt}=ctx;
  const frequency=periodTitle(ctx).frequency;
  const plotted=days.flatMap((day,index)=>day.objective>0?[{
    ...day,
    x:days.length>1?3+94*index/(days.length-1):50,
    y:100-(day.correct/day.objective)*100
  }]:[]);
  const active=days.find(day=>day.date===selectedDay)||plotted.at(-1);
  const points=plotted.map(point=>`${(point.x*10).toFixed(3)},${point.y.toFixed(3)}`).join(' ');
  const area=plotted.length>1?`${plotted[0].x*10},100 ${points} ${plotted.at(-1).x*10},100`:'';
  const marks=[...new Set([0,Math.floor((days.length-1)/2),days.length-1])].filter(index=>index>=0);
  return `<section class="rp-card">
    <div class="ra-section-head"><h2>客观题正确率</h2><p>${frequency?`${frequency} · `:''}${fmt(summary.correct)} / ${fmt(summary.objective)} 题</p></div>
    ${plotted.length?`<div class="ra-trend" style="--bucket-slots:${Math.max(1,days.length-1)}">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="ra-trend-fill" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity=".18"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
        ${[0,25,50,75,100].map(y=>`<path class="ra-gridline" d="M 0 ${y} H 1000"/>`).join('')}
        ${area?`<polygon points="${area}" fill="url(#ra-trend-fill)"/><polyline class="ra-trendline" points="${points}"/>`:''}
      </svg>
      ${[0,50,100].map(y=>`<span aria-hidden="true" class="ra-axis-y" style="--p:${100-y}">${y}%</span>`).join('')}
      ${marks.map(index=>`<span aria-hidden="true" class="ra-axis-x" style="--p:${days.length>1?3+94*index/(days.length-1):50}">${axisBucket(days[index],granularity,index===days.length-1)}</span>`).join('')}
      ${plotted.map(day=>`<button type="button" class="ra-point" ${dayAction(ctx,day)} style="--x:${day.x};--y:${day.y}" aria-label="${h(pointLabel(ctx,day))}" title="${h(pointLabel(ctx,day))}" aria-pressed="${day.date===active?.date}"></button>`).join('')}
    </div>
    <div class="ra-detail-line"><strong>${readoutDateSpan(active)}</strong><span>正确率 ${h(pct(active?.correct??0,active?.objective??0))}</span><span>正确 ${fmt(active?.correct??0)} / ${fmt(active?.objective??0)} 题</span><span>主观题 ${fmt(active?.subjective??0)} 题</span></div>`
    :'<p class="rp-empty">本时段暂无已判定的客观题。</p>'}
  </section>`;
}

function results(ctx) {
  const {summary,fmt}=ctx;
  const series=[
    {kind:'objective-correct',name:'客观正确',count:summary.correct,color:'var(--accent)'},
    {kind:'objective-incorrect',name:'客观错误',count:Math.max(0,summary.objective-summary.correct),color:'var(--orange)'},
    {kind:'subjective',name:'主观题',count:summary.subjective,color:'var(--teal)'},
    {kind:'other',name:'其他记录',count:Math.max(0,summary.answers-summary.objective-summary.subjective),color:'var(--track)'}
  ].filter(item=>item.name!=='其他记录'||item.count>0);
  const total=totals(series.map(item=>item.count));
  return `<section class="rp-card"><div class="ra-section-head"><h2>作答构成</h2><p>${fmt(total)} 条</p></div>
    <div class="ra-breakdown" role="group" aria-label="按作答类型查看">${series.filter(item=>item.count).map(item=>segmentButton(ctx,{...item,css:'ra-breakdown-part',position:`flex:${item.count}`})).join('')}</div>
    ${legend(ctx,series)}
  </section>`;
}

function ringPath(start,end) {
  const center=44,outer=43,inner=30;
  const point=(radius,turn)=>{
    const angle=(turn-.25)*2*Math.PI;
    return `${(center+radius*Math.cos(angle)).toFixed(3)} ${(center+radius*Math.sin(angle)).toFixed(3)}`;
  };
  const arc=(radius,from,to)=>`A${radius} ${radius} 0 ${Number(Math.abs(to-from)>.5)} ${Number(to>from)} ${point(radius,to)}`;
  const edges=end-start===1?[start,(start+end)/2,end]:[start,end];
  const forward=edges.slice(1).map((turn,index)=>arc(outer,edges[index],turn)).join(' ');
  const reversed=[...edges].reverse();
  const back=reversed.slice(1).map((turn,index)=>arc(inner,reversed[index],turn)).join(' ');
  return `M${point(outer,start)} ${forward} L${point(inner,end)} ${back} Z`;
}

function termStatus(ctx) {
  const {termState,selectedTermStatus,h,fmt}=ctx;
  const series=[
    {status:'due',name:'待复习',count:termState.due,color:'var(--orange)'},
    {status:'scheduled',name:'已练未到期',count:termState.scheduled,color:'var(--teal)'},
    {status:'new',name:'未练词条',count:termState.new,color:'var(--track)'}
  ];
  const count=totals(series.map(item=>item.count));
  const action=(item,source)=>`data-action="report.termStatus" data-value="${item.status}" data-report-term-status="${item.status}" data-report-term-source="${source}" aria-pressed="${selectedTermStatus===item.status}" aria-label="${h(item.name+' '+fmt(item.count)+' 张')}"`;
  let offset=0;
  const sectors=series.filter(item=>item.count>0).map(item=>{
    const start=offset/count;
    offset+=item.count;
    return `<button type="button" class="ra-term-choice ra-ring-sector" ${action(item,'chart')} style="--series:${item.color};--sector:path('${ringPath(start,offset/count)}')"></button>`;
  }).join('');
  return `<section class="rp-card">
    <div class="ra-section-head"><h2>词卡状态</h2><p>当前词卡</p></div>
    <div class="ra-term-box">
      <div class="ra-ring" role="group" aria-label="${fmt(count)} 张词卡">
        ${sectors}<div class="ra-ring-readout" aria-hidden="true"><span class="ra-ring-total"><strong>${fmt(count)}</strong></span>
          ${series.map(item=>`<span data-ring-readout="${item.status}"><strong>${fmt(item.count)}</strong><small>${item.name}</small></span>`).join('')}
        </div>
      </div>
      <ul class="ra-term-legend">${series.map(item=>`<li><button type="button" class="ra-term-choice ra-term-legend-choice" ${action(item,'legend')} ${item.count===0?'disabled':''}><span><i class="ra-swatch" aria-hidden="true" style="--series:${item.color}"></i>${item.name}</span><strong>${fmt(item.count)}</strong></button></li>`).join('')}</ul>
    </div>
  </section>`;
}

export function overview(ctx) {
  const {summary,fmt,pct}=ctx;
  return `<div class="ra-stack">
    <div class="ra-metrics">
      ${metric(ctx,'作答记录',fmt(summary.answers),`覆盖 ${fmt(summary.activeDays)} 个学习日`)}
      ${metric(ctx,'客观题正确率',pct(summary.correct,summary.objective),`判定样本 ${fmt(summary.objective)} 题`,true)}
      ${metric(ctx,'主观题记录',fmt(summary.subjective),`待批阅、待复核 ${fmt(summary.pending)} 题`)}
      ${metric(ctx,'词卡已练习',fmt(summary.practicedTerms),`当前共 ${fmt(summary.termTotal)} 张词卡`)}
    </div>
    ${trend(ctx)}
    <div class="ra-split">${results(ctx)}${termStatus(ctx)}</div>
  </div>`;
}

const heatColors=[
  'var(--track)',
  'color-mix(in srgb,var(--accent) 19%,var(--surface))',
  'color-mix(in srgb,var(--accent) 37%,var(--surface))',
  'color-mix(in srgb,var(--accent) 56%,var(--surface))',
  'color-mix(in srgb,var(--accent) 89%,var(--surface))'
];

function heatCell(ctx,day,label,max,active) {
  const {h}=ctx,level=max&&day.answers>0?Math.ceil(4*day.answers/max):0;
  return `<button type="button" class="ra-heat-cell" style="--heat:${heatColors[level]};${level===4?'color:var(--surface);':''}" ${dayAction(ctx,day)} aria-label="${h(pointLabel(ctx,day))}" title="${h(pointLabel(ctx,day))}" aria-pressed="${day.date===active?.date}">${h(label)}</button>`;
}

function dailyCalendar(ctx,active,max) {
  const {days}=ctx;
  const start=days.length?new Date(days[0].date+'T00:00:00Z').getUTCDay():1;
  const leading=(start+6)%7;
  const weeks=Math.max(1,Math.ceil((leading+days.length)/7));
  const showNumber=weeks<=7;
  const rows=['一','二','三','四','五','六','日'].map((label,weekDay)=>
    `<span class="ra-day-name" aria-hidden="true">${label}</span>`+Array.from({length:weeks},(_,week)=>{
      const day=days[week*7+weekDay-leading];
      if(!day)return '<span class="ra-heat-blank" aria-hidden="true"></span>';
      return heatCell(ctx,day,showNumber?Number(day.date.slice(8)):'',max,active);
    }).join('')).join('');
  const labels=Array.from({length:weeks},(_,week)=>{
    const date=days[Math.max(0,week*7-leading)]?.date;
    return `<span class="ra-heat-label">${weeks<=7||week%Math.ceil(weeks/6)===0?axisDate(date):''}</span>`;
  }).join('');
  return `<div class="ra-calendar" style="--weeks:${weeks}"><span aria-hidden="true"></span>${labels}${rows}</div>`;
}

function calendarCells(ctx,active) {
  const {days,granularity}=ctx;
  const max=days.reduce((highest,day)=>Math.max(highest,day.answers),0);
  const grouped=granularity==='week'||granularity==='month';
  const grid=grouped?
    `<div class="ra-group-calendar">${days.map(day=>{
      const sameMonth=day.date.slice(0,7)===(day.end||day.date).slice(0,7);
      const caption=granularity==='month'?(sameMonth?axisBucket(day,granularity):
        dateSpan(day,date=>`${date.slice(2,4)}/${Number(date.slice(5,7))}`)):dateSpan(day,axisDate);
      return heatCell(ctx,day,caption,max,active);
    }).join('')}</div>`:dailyCalendar(ctx,active,max);
  return `<div>${grid}<div class="ra-heat-key">${max?`<span>0</span>${heatColors.map(color=>`<i aria-hidden="true" style="--heat:${color}"></i>`).join('')}<span>${ctx.fmt(max)} 条</span>`:'本时段暂无作答'}</div></div>`;
}

function dayReadout(ctx,day) {
  const {fmt,pct,h}=ctx;
  return `<aside class="ra-day-readout"><h3>${readoutDateSpan(day)}</h3><dl>
    <div><dt>作答记录</dt><dd>${fmt(day?.answers??0)} 条</dd></div>
    <div><dt>客观正确</dt><dd>${fmt(day?.correct??0)} / ${fmt(day?.objective??0)} 题</dd></div>
    <div><dt>客观题正确率</dt><dd>${h(pct(day?.correct??0,day?.objective??0))}</dd></div>
    <div><dt>主观题</dt><dd>${fmt(day?.subjective??0)} 题</dd></div>
    <div><dt>待批阅、待复核</dt><dd>${fmt(day?.pending??0)} 题</dd></div>
  </dl></aside>`;
}

function volume(ctx) {
  const {days,fmt,granularity}=ctx;
  const max=Math.max(2,Math.ceil(days.reduce((highest,day)=>Math.max(highest,day.answers),0)/2)*2);
  const series=[
    {kind:'objective',name:'客观已判定',color:'var(--accent)',read:day=>day.objective},
    {kind:'subjective',name:'主观题',color:'var(--teal)',read:day=>day.subjective},
    {kind:'other',name:'其他记录',color:'var(--track)',read:day=>Math.max(0,day.answers-day.objective-day.subjective)}
  ].filter(item=>item.name!=='其他记录'||days.some(day=>item.read(day)>0));
  const stacked=[...series].reverse(),title=periodTitle(ctx).volume;
  return `<section class="rp-card">
    <div class="ra-section-head"><h2>${title}</h2></div>
    <div class="ra-volume-chart">
      <div class="ra-volume-values" aria-hidden="true"><span>${fmt(max)}</span><span>${fmt(max/2)}</span><span>0</span></div>
      <div class="ra-volume-scroll" style="--days:${Math.max(1,days.length)};--bar-gap:${days.length>35?'2px':'clamp(1px,0.5vw,7px)'}"><div class="ra-volume">
        ${days.map(day=>`<div class="ra-volume-column">
          ${stacked.map(item=>({...item,count:item.read(day)})).filter(item=>item.count).map(item=>
            segmentButton(ctx,{...item,bucket:day,css:'ra-volume-part',position:`--height:${100*item.count/max}%`})).join('')}
        </div>`).join('')}
      </div><div class="ra-volume-dates">${days.length>1?`<span>${axisBucket(days[0],granularity)}</span>`:''}<span>${axisBucket(days.at(-1),granularity,true)}</span></div></div>
    </div>
    <div class="ra-volume-footer">${legend(ctx,series,false)}</div>
  </section>`;
}

export function activity(ctx) {
  const {selectedDay,summary,fmt,days,spanDays}=ctx;
  const frequency=periodTitle(ctx).frequency;
  const active=days.find(day=>day.date===selectedDay)||days.findLast(day=>day.answers>0)||days.at(-1);
  return `<div class="ra-stack">
    <section class="rp-card ra-rhythm-strip">
      <div><span>活跃天数</span><strong>${fmt(summary.activeDays)} / ${fmt(spanDays)}</strong></div>
      <div><span>活跃日均作答</span><strong>${summary.activeDays?fmt(Math.round(summary.answers/summary.activeDays*10)/10):'—'}</strong></div>
      <div><span>单日最高作答</span><strong>${fmt(summary.peakAnswers)} 条</strong></div>
    </section>
    <section class="rp-card">
      <div class="ra-section-head"><h2>学习日历</h2><p>${frequency?`${frequency} · `:''}颜色表示作答记录数</p></div>
      <div class="ra-calendar-layout">${calendarCells(ctx,active)}${dayReadout(ctx,active)}</div>
    </section>
    ${volume(ctx)}
  </div>`;
}
