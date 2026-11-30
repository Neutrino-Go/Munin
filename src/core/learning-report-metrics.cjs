'use strict';

const D=require('./domain.cjs');
const Terms=require('./term-study.cjs');

const shanghai=new Intl.DateTimeFormat('sv-SE',{
 timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'
});
const DAY=86400000;
const CHART_BUCKETS=90;
const WEEKLY_MAX_DAYS=366;
const SHANGHAI_OFFSET=8*3600000;
const dateKey=shanghai.format;
const utcDayKey=ms=>new Date(ms).toISOString().slice(0,10);
const subjectiveTypes=new Set(['简答','名词解释']);
const pendingStatuses=new Set(['pending','needsReview']);
const answeredStatuses=new Set(['correct','incorrect','graded',...pendingStatuses]);
const emptyCounts=()=>({answers:0,objective:0,correct:0,subjective:0,pending:0});

function utcDay(key){
 if(typeof key!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(key))D.fail('VALIDATION','报告日期范围无效');
 const stamp=Date.parse(key+'T00:00:00Z');
 if(!Number.isFinite(stamp)||utcDayKey(stamp)!==key)D.fail('VALIDATION','报告日期范围无效');
 return stamp;
}

function windowFor({start='',end='',days=30},now){
 if(!Number.isFinite(now))D.fail('VALIDATION','报告日期范围无效');
 const asOf=dateKey(now);
 const count=Number(days);
 if(!start&&(!Number.isSafeInteger(count)||count<1))D.fail('VALIDATION','报告日期范围无效');
 const firstMs=start?utcDay(start):utcDay(asOf)-(count-1)*DAY;
 if(!Number.isFinite(+new Date(firstMs))||new Date(firstMs).getUTCFullYear()<0)D.fail('VALIDATION','报告日期范围无效');
 const lastMs=utcDay(end||asOf);
 if(firstMs>lastMs)D.fail('VALIDATION','报告日期范围无效');
 return {asOf,start:utcDayKey(firstMs),end:utcDayKey(lastMs),firstMs,lastMs};
}

function monthIndex(stamp){
 const date=new Date(stamp);
 return date.getUTCFullYear()*12+date.getUTCMonth();
}

function monthStart(index){
 const date=new Date(0);
 date.setUTCFullYear(Math.floor(index/12),index%12,1);
 return +date;
}

function chartBuckets(firstMs,lastMs,spanDays){
 let granularity='day',begin=firstMs,advance=stamp=>stamp+DAY;
 if(spanDays>WEEKLY_MAX_DAYS){
  granularity='month';
  const firstMonth=monthIndex(firstMs),lastMonth=monthIndex(lastMs);
  let stride=Math.ceil((lastMonth-firstMonth+1)/CHART_BUCKETS);
  while(Math.floor(lastMonth/stride)-Math.floor(firstMonth/stride)+1>CHART_BUCKETS)stride++;
  begin=monthStart(firstMonth-firstMonth%stride);
  advance=stamp=>monthStart(monthIndex(stamp)+stride);
 }else if(spanDays>CHART_BUCKETS){
  granularity='week';
  begin=firstMs-((new Date(firstMs).getUTCDay()+6)%7)*DAY;
  advance=stamp=>stamp+7*DAY;
 }
 const days=[];
 for(let base=begin;base<=lastMs;){
  const next=advance(base);
  days.push({date:utcDayKey(Math.max(base,firstMs)),end:utcDayKey(Math.min(next-DAY,lastMs)),...emptyCounts()});
  base=next;
 }
 return {granularity,days};
}

function countRow(target,row){
 const {status,correct}=row.result||{};
 target.answers++;
 if(subjectiveTypes.has(row.type))target.subjective++;
 else if(!pendingStatuses.has(status)&&typeof correct==='boolean'){
  target.objective++;
  if(correct)target.correct++;
 }
 if(pendingStatuses.has(status))target.pending++;
}

function summarizeTerms(service,state,topic,now){
 const materialTopic=new Map(state.materials.map(material=>[material.id,material.topic]));
 const matchesTopic=entry=>entry.studyTopic===topic||entry.topic===topic||materialTopic.get(entry.source?.materialId)===topic||
  (entry.sources||[]).some(source=>materialTopic.get(source.materialId)===topic);
 const progress=state.termStudyProgress||{};
 const counts={new:0,due:0,scheduled:0};
 const entries=[];
 let practiced=0;
 for(const term of Terms.catalog(service).terms){
  if(topic&&!matchesTopic(term))continue;
  const {dueAt,revisitQueuedAt}=progress[term.id]||{};
  const reviewed=Number.isFinite(dueAt)&&dueAt>0;
  if(reviewed)practiced++;
  const status=Number.isFinite(revisitQueuedAt)||reviewed&&dueAt<=now?'due':reviewed?'scheduled':'new';
  counts[status]++;
  entries.push({id:term.id,term:term.term,fullName:term.fullName,zhName:term.zhFullName || term.zhName,studyContext:term.studyContext,topic:term.studyTopic||term.topic,status});
 }
 return {counts,entries,practiced};
}

function learningReport(service,input={}, {now=new Date()}={}){
 const time=+now;
 const {firstMs,lastMs,start,end,asOf}=windowFor(input,time);
 const state=service.read();
 const from=firstMs-SHANGHAI_OFFSET;
 const to=lastMs-SHANGHAI_OFFSET+DAY-1;
 const result=D.report(state,input,{from,to:from<=time?Math.min(to,time):to,now:time,dateKey});
 const spanDays=(lastMs-firstMs)/DAY+1;
 const {granularity,days}=chartBuckets(firstMs,lastMs,spanDays);
 const total=emptyCounts();
 const activeDates=new Map();
 for(const row of result.rows){
  if(!answeredStatuses.has(row.result?.status))continue;
  const day=days.find(bucket=>bucket.date<=row.date&&row.date<=bucket.end);
  if(day)countRow(day,row);
  countRow(total,row);
  activeDates.set(row.date,(activeDates.get(row.date)||0)+1);
 }
 const {counts:termState,entries:termEntries,practiced:practicedTerms}=summarizeTerms(service,state,result.topic,time);
 const summary={...total,activeDays:activeDates.size,
  peakAnswers:[...activeDates.values()].reduce((peak,count)=>Math.max(peak,count),0),
  practicedTerms,termTotal:termEntries.length};
 return {...result,dashboard:{start,end,asOf,spanDays,granularity,days,summary,termState,termEntries}};
}

module.exports={learningReport};
