'use strict';

const Billing=require('./billing.cjs');
const Pricing=require('../adapters/pricing.cjs');
const {fail}=require('./domain.cjs');

function pricingQuote(state,connection,fetchImpl){
 if(state.settings.budget?.mode==='currency')return Pricing.warm(connection,{fetchImpl});
}

function reservation(state,connection,request,startedAt,quote){
 const inputTokens=Buffer.byteLength(request.prompt)+Buffer.byteLength(request.system||'')+128+(request.imageTokenReserve||0);
 const reservedTokens=inputTokens+request.maxTokens;
 const budget=state.settings.budget;
 const reservedCny=Billing.maxCharge(connection,startedAt,quote,inputTokens,request.maxTokens);
 const hold={requestStartedAt:startedAt,reservedTokens,reservedCny};
 if(!budget)return hold;

 const month=Billing.monthKey(startedAt);
 const runs=state.jobs.flatMap(job=>(job.runs||[]).filter(run=>Billing.monthKey(Billing.runStartedAt(run,job))===month));
 const pending=state.jobs.filter(job=>['running','uncertain'].includes(job.status)&&job.reservedTokens>0&&Billing.monthKey(job.requestStartedAt||job.createdAt)===month);

 if(budget.mode==='tokens'){
  if(runs.some(run=>['succeeded','uncertain'].includes(run.status)&&!Number.isSafeInteger(run.usage?.totalTokens)))fail('BUDGET','本月存在用量未知的请求，暂停新请求，请先核对服务账单或调整预算');
  const used=runs.reduce((sum,run)=>sum+(run.usage?.totalTokens||0),0);
  const reserved=pending.reduce((sum,job)=>sum+job.reservedTokens,0);
  if(used+reserved+reservedTokens>Number(budget.amount))fail('BUDGET','本次预计用量将超过本月 Token 预算');
  return hold;
 }

 if(reservedCny===null)fail('BUDGET','当前模型没有可核验的人民币单价。请改用 Token 预算，或使用有已核验价格的模型');
 if(pending.some(job=>job.status==='running'&&!Number.isFinite(job.reservedCny)))fail('BUDGET','有在途请求尚无费用预估，请等待完成后重试');
 // Legacy unpriced receipts stay pending in usage. Keep the maximum estimate for new unpriced receipts.
 const used=runs.reduce((sum,run)=>sum+(Billing.charge(run.usage,run.tariff)??run.budgetBoundCny??0),0);
 const reserved=pending.reduce((sum,job)=>sum+(job.reservedCny??0),0);
 if(Math.round((used+reserved+reservedCny)*1e12)>Math.round(Number(budget.amount)*1e12))fail('BUDGET','本次预计费用将超过本月金额预算');
 return hold;
}

module.exports={pricingQuote,reservation};
