'use strict';
// Every new request keeps its own immutable tariff snapshot. Never reprice old runs.
const Pricing=require('../adapters/pricing.cjs');
const POLICY={id:'official-pricing-cache-v1',source:Pricing.SOURCE,currency:'CNY',mode:'official-cache'};
const holidays=new Set();
for(const [month,start,end] of [[1,1,3],[2,15,23],[4,4,6],[5,1,5],[6,19,21],[9,25,27],[10,1,7]])for(let d=start;d<=end;d++)holidays.add(`2026-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
function chinaTime(value){const d=new Date(value);if(!Number.isFinite(+d))return null;return new Date(+d+8*3600000);}
function monthKey(value){return chinaTime(value)?.toISOString().slice(0,7)||null;}
function runStartedAt(run,job){return run.startedAt||run.createdAt||job.requestStartedAt||job.createdAt;}
function period(value,schedule){const d=chinaTime(value);if(!d)return null;const day=d.toISOString().slice(0,10),week=d.getUTCDay(),minute=d.getUTCHours()*60+d.getUTCMinutes();if(week===0||week===6)return 'off-peak';if(d.getUTCFullYear()!==2026)return null;if(holidays.has(day))return 'off-peak';const windows=schedule?.peakWindows||[[540,720],[840,1080]];return windows.some(([a,b])=>minute>=a&&minute<b)?'peak':'off-peak';}
function verifiedPolicy(pricing,at){
 const p=pricing?.policy,fetched=+new Date(p?.fetchedAt),expires=+new Date(p?.expiresAt),schedule=p?.schedule;
 return pricing?.status==='ready'&&p?.source===Pricing.SOURCE&&p.currency==='CNY'&&p.schemaVersion===1
  &&Number.isFinite(at)&&Number.isFinite(fetched)&&Number.isFinite(expires)&&expires>fetched&&expires-fetched<=Pricing.TTL&&at>=fetched&&at<expires
  &&schedule?.kind==='cn-weekdays-excluding-statutory-holidays'&&schedule.timezone==='Asia/Shanghai'&&Array.isArray(schedule.peakWindows)&&schedule.peakWindows.length===2
  &&schedule.peakWindows.every(w=>Array.isArray(w)&&w.length===2&&w.every(Number.isSafeInteger)&&w[0]>=0&&w[1]<=1440&&w[0]<w[1])?p:null;
}
function modelRate(policy,name){
 const model=Object.hasOwn(policy.aliases||{},name)?policy.aliases[name]:name;
 return {model,rate:Object.hasOwn(policy.models||{},model)?policy.models[model]:null};
}
function validRates(rates){return Array.isArray(rates)&&rates.length===3&&rates.every(n=>Number.isFinite(n)&&n>=0);}
function snapshot(connection,startedAt,completedAt=startedAt,quote){
 if(!Pricing.official(connection))return null;
 const pricing=quote||Pricing.capture(connection,{refresh:false}),at=+new Date(startedAt),end=+new Date(completedAt),base={...POLICY,model:connection.model,startedAt,completedAt};
 const p=verifiedPolicy(pricing,at);
 if(!p||!Number.isFinite(end)||end<at)return {...base,status:'unknown',reason:pricing.reason||'官方价格尚未核验或缓存已过期'};
 const {model,rate}=modelRate(p,connection.model),slot=period(startedAt,p.schedule),policy={...base,id:p.id,model,checkedAt:p.fetchedAt,expiresAt:p.expiresAt,sourceHash:p.sourceHash,schedule:structuredClone(p.schedule),calendar:'CN-statutory-holidays-2026'};
 if(!rate||!slot)return {...policy,status:'unknown',reason:'模型或节假日价目未覆盖'};
 if(period(completedAt,p.schedule)!==slot)return {...policy,status:'unknown',reason:'请求跨越高峰与空闲时段，需核对服务账单'};
 const perMillion=rate[slot==='peak'?'peak':'offPeak'];if(!validRates(perMillion))return {...policy,status:'unknown',reason:'官方价格结构待核对'};
 return {...policy,period:slot,status:'priced',perMillion:[...perMillion]};
}
function charge(usage,tariff){
 if(!usage||tariff?.status!=='priced')return null;
 if(!validRates(tariff.perMillion))return null;
 const {inputTokens:input,outputTokens:output,cachedInputTokens:hit}=usage;
 if(![input,output,hit].every(Number.isSafeInteger)||input<0||output<0||hit<0||hit>input)return null;
 const [cached,uncached,out]=tariff.perMillion;
 const scale=1e6,rates=[cached,uncached,out].map(n=>Math.round(n*scale));if(rates.some((n,i)=>!Number.isSafeInteger(n)||Math.abs(tariff.perMillion[i]*scale-n)>1e-6))return null;
 const units=hit*rates[0]+(input-hit)*rates[1]+output*rates[2];return Number.isSafeInteger(units)?units/1e12:null;
}
function maxCharge(connection,startedAt,quote,inputTokens,outputTokens){
 if(!Pricing.official(connection))return null;
 const policy=verifiedPolicy(quote,+new Date(startedAt));if(!policy)return null;
 const {rate}=modelRate(policy,connection.model);
 if(!validRates(rate?.peak)||!validRates(rate?.offPeak))return null;
 const input=Math.max(rate.peak[0],rate.peak[1],rate.offPeak[0],rate.offPeak[1]);
 const output=Math.max(rate.peak[2],rate.offPeak[2]);
 return charge({inputTokens,outputTokens,cachedInputTokens:0},{status:'priced',perMillion:[input,input,output]});
}
function monthly(state,date=new Date()){
 const month=monthKey(date),rows=[];
 for(const job of state.jobs)for(const run of job.runs||[]){const createdAt=runStartedAt(run,job);if(monthKey(createdAt)!==month)continue;const amount=charge(run.usage,run.tariff);rows.push({jobId:job.id,model:run.model||run.tariff?.model||null,amount,usage:run.usage||null,tariff:run.tariff||null,createdAt});}
 return {month,currency:'CNY',amount:rows.reduce((n,r)=>n+(r.amount??0),0),unpriced:rows.filter(r=>r.amount===null).length,knownTokens:rows.reduce((n,r)=>n+(r.usage?.totalTokens||0),0),unknownUsage:rows.filter(r=>!r.usage).length,rows,policy:POLICY};
}
module.exports={POLICY,monthKey,runStartedAt,period,snapshot,charge,maxCharge,monthly};
