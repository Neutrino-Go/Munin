import {activeTopicOptions} from './topic-scope.js';
import {topicIcon} from './topic-icons.js';
import {h,icon,button as b,nav,note,spinner} from './ui.js';
import {activity,overview} from './report-overview-activity.js';

const renderers={A:overview,B:activity};
const presets=[7,30,90];
const fmt=new Intl.NumberFormat('zh-CN').format;
const formatPercent=new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1});
const pct=(numerator,denominator)=>denominator?formatPercent.format(numerator/denominator):'—';
const reportedResults={correct:'正确',incorrect:'错误',pending:'待批阅',needsReview:'待复核',graded:'已批阅'};
export const reportCategoryNames={
 'objective-correct':'客观正确','objective-incorrect':'客观错误',objective:'客观已判定',subjective:'主观题',other:'其他记录'
};
export const reportTermStatusNames={due:'待复习',scheduled:'已练未到期',new:'未练词条'};
export const reportTermPageSize=12;
const subjectiveTypes=new Set(['简答','名词解释']);
const reportButton=(label,action,value,selected)=>b(label,action,value)
 .replace('<button type="button"','<button type="button" aria-pressed="'+selected+'"');

export const reportScopeIcon=(state,topic)=>topic?topicIcon(state,topic):icon('ChartNoAxesColumn');

function controls(state,route,view){
 const scope=activeTopicOptions(state).find(topic=>topic.id===route.topic);
 const label=scope?.name||'全部知识点';
 const custom=Boolean(route.start&&route.end),selectedDays=Number(route.days)||30;
 const switchView=(id,name)=>reportButton(name,'report.view',id,view===id);
 const scopeGlyph=`<span class="scope-icon" aria-hidden="true">${reportScopeIcon(state,scope?.id)}</span>`;
 const scopeButton=b(scopeGlyph+'<span class="report-scope-label">'+h(label)+'</span>'+icon('ChevronDown'),'report.scope','',{cls:'report-scope-button',aria:'报告范围：'+label})
  .replace('<button type="button"','<button type="button" data-report-scope aria-haspopup="dialog" aria-expanded="false" aria-controls="report-scope-menu"');
 return `<div class="report-controls">
  <div class="report-switches" role="group" aria-label="学习报告视图">${switchView('A','学习总览')}${switchView('B','学习节奏')}</div>
  <div class="report-filters">
   <div class="report-switches" role="group" aria-label="报告日期范围">${presets.map(days=>reportButton(days+' 天','report.days',days,!custom&&selectedDays===days)).join('')}</div>
   ${b(icon('CalendarDays'),'report.range','',{cls:'report-date-control'+(custom?' selected':''),aria:'自定义日期范围'})}
   ${scopeButton}
  </div>
 </div>`;
}

function recordCategory(row){
 if(subjectiveTypes.has(row.type))return 'subjective';
 if(row.result.status==='pending'||row.result.status==='needsReview'||typeof row.result.correct!=='boolean')return 'other';
 return row.result.correct?'objective-correct':'objective-incorrect';
}

function recentRecords(state,route,rows,bucket,category){
 const filtered=Boolean(bucket||category);
 const matches=rows.filter(row=>{
  if(!Object.hasOwn(reportedResults,row.result?.status)||bucket&&(row.date<bucket.date||row.date>(bucket.end||bucket.date)))return false;
  if(!category)return true;
  const kind=recordCategory(row);
  return category==='objective'?kind==='objective-correct'||kind==='objective-incorrect':category===kind;
 });
 const limit=filtered?route.reportRecordLimit||8:8;
 const records=matches.reverse().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,limit);
 const dateLabel=bucket?(bucket.end&&bucket.end!==bucket.date?`${bucket.date} – ${bucket.end}`:bucket.date):'';
 const filter=filtered?`<span class="report-recent-filter"><span role="status">${[dateLabel,reportCategoryNames[category],`${fmt(matches.length)} 条`].filter(Boolean).map(h).join(' · ')}</span>${b('清除筛选','report.clearDay','',{cls:'quiet'})}</span>`:'';
 return `<section class="rp-card report-recent" aria-labelledby="report-recent-title">
  <div class="report-recent-heading"><h2 id="report-recent-title">最近学习记录</h2>${filter}</div>
  ${records.length?`<div class="report-record-scroll"><table class="report-record-table"><thead><tr><th>日期</th><th>主题与题目</th><th>题型</th><th>结果</th><th aria-label="操作"></th></tr></thead>
   <tbody>${records.map(row=>{
    const title=row.displayTitle||row.title,status=reportedResults[row.result.status];
    const result=row.result.status==='graded'?(row.result.verdict||status):status;
    const answer={name:'answer',sessionId:row.sessionId,questionId:row.questionId,readonly:true,returnLocation:{...route}};
    return `<tr><td><time datetime="${h(row.date)}">${h(row.date.slice(5))}</time></td><td><span class="report-record-topic">${h(state.knowledge[row.topic]||'') }</span><span class="report-record-name" title="${h(title)}">${h(title)}</span></td>
     <td>${h(row.type)}</td><td><span class="report-record-result" data-result="${h(row.result.status)}">${h(result)}</span></td><td>${nav('回看',answer,{cls:'quiet'})}</td></tr>`;
   }).join('')}</tbody></table></div>`:'<p class="rp-empty">此范围暂无已作答记录</p>'}
  ${filtered&&limit<matches.length?b('显示更多','report.moreRecords','',{cls:'quiet report-more-records'}):''}
 </section>`;
}

function termDrilldown(state,route,entries,status){
 const matching=entries.filter(entry=>entry.status===status);
 const limit=route.reportTermLimit||reportTermPageSize;
 const title=reportTermStatusNames[status];
 const close=b(icon('X'),'report.termStatus',status,{cls:'quiet report-term-close',aria:'关闭词卡筛选'})
  .replace('<button type="button"','<button type="button" data-report-term-source="close"');
 return `<section class="rp-card report-term-drilldown" aria-labelledby="report-term-title" tabindex="-1">
  <div class="report-term-header">
   <h2 id="report-term-title">${h(title)} <span role="status">${fmt(matching.length)} 张</span></h2>${close}
  </div>
  ${matching.length?`<ul class="report-term-list">${matching.slice(0,limit).map(entry=>{
   const topic=route.topic?'':state.knowledge[entry.topic];
   const detail=entry.studyContext?[entry.zhName,entry.studyContext].filter(Boolean).join(' · '):entry.fullName;
   const name=`<span class="report-term-name"><strong>${h(entry.term)}</strong>${detail&&detail!==entry.term?`<small>${h(detail)}</small>`:''}</span>`;
   return `<li>${nav(name+(topic?`<span class="report-term-topic">${h(topic)}</span>`:'')+icon('ChevronRight'),
    {name:'terms',termId:entry.id,returnLocation:{...route}},{cls:'quiet report-term-entry',aria:`复习词卡 ${entry.term}${entry.studyContext?` · ${entry.studyContext}`:''}`})}</li>`;
  }).join('')}</ul>`:'<p class="rp-empty">此范围暂无该状态的词卡</p>'}
  ${limit<matching.length?b('显示更多','report.moreTerms','',{cls:'quiet report-more-records'}):''}
 </section>`;
}

export function learningReportPage({state,route,report,reportError}){
 const view=route.reportView==='B'?'B':'A';
 const dashboard=report?.dashboard;
 const selectedBucket=dashboard?.days.find(day=>day.date===route.reportDay);
 const selectedCategory=(!route.reportDay||selectedBucket)&&Object.hasOwn(reportCategoryNames,route.reportCategory)?route.reportCategory:'';
 const selectedTermStatus=Object.hasOwn(reportTermStatusNames,route.reportTermStatus)?route.reportTermStatus:'';
 const context=dashboard&&{...dashboard,selectedDay:selectedBucket?.date||'',selectedCategory,selectedTermStatus,h,fmt,pct};
 const heading=`<header class="report-heading"><div class="report-title-line">
  <h1>学习报告</h1>
  ${route.returnLocation?nav(icon('ArrowLeft')+'返回上一页',route.returnLocation,{cls:'report-return'}):''}
 </div></header>`;
 return heading+`<section class="learning-report" aria-label="学习报告内容">
  ${controls(state,route,view)}
  ${dashboard?`
   <p class="report-period"><time datetime="${h(dashboard.start)}">${h(dashboard.start)}</time><span aria-hidden="true">–</span><time datetime="${h(dashboard.end)}">${h(dashboard.end)}</time></p>
   ${renderers[view](context)}
   ${view==='A'&&selectedTermStatus?termDrilldown(state,route,dashboard.termEntries||[],selectedTermStatus):''}
   ${recentRecords(state,route,report.rows,selectedBucket,selectedCategory)}
  `:reportError?note(reportError,'warn'):spinner('正在读取学习记录…')}
 </section>`;
}
