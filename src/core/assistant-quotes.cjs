'use strict';
const {displayName}=require('../../package.json');
const D=require('./domain.cjs');
const LIMITS={count:5,text:3000,total:6000,label:500};
const keys=['id','text','sourceLabel','mode','threadId','messageId','role'];
const string=(value,max,required=true)=>typeof value==='string'&&value.length<=max&&(!required||!!value.trim());
function valid(quotes){return Array.isArray(quotes)&&quotes.length<=LIMITS.count&&new Set(quotes.map(q=>q?.id)).size===quotes.length&&quotes.every(q=>q&&typeof q==='object'&&!Array.isArray(q)&&Object.keys(q).every(k=>keys.includes(k))&&string(q.id,200)&&string(q.text,LIMITS.text)&&string(q.threadId,200)&&string(q.messageId,200)&&['study','product'].includes(q.mode)&&(['user','assistant'].includes(q.role)&&q.mode==='study'||['user','receipt','assistant'].includes(q.role)&&q.mode==='product')&&(q.sourceLabel===undefined||string(q.sourceLabel,LIMITS.label,false)))&&quotes.reduce((sum,q)=>sum+q.text.length,0)<=LIMITS.total;}
function comparison(value){const greek={alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',theta:'θ',lambda:'λ',mu:'μ',pi:'π',rho:'ρ',sigma:'σ',tau:'τ',phi:'φ',omega:'ω'};return String(value||'').normalize('NFKC').replace(/\\([a-zA-Z]+)/g,(_m,name)=>greek[name]||'').replace(/[^\p{Letter}\p{Number}]/gu,'');}
function displayedAnswer(value){
 return value
  .replace(/\uE200cite\uE202turn\d+(?:[a-z]+\d+)?(?:\uE202turn\d+(?:[a-z]+\d+)?)*\uE201/gu,'')
  .replace(/!?\[([^\[\]\r\n]+)\]\((?:[^()\r\n]|\([^()\r\n]*\))*\)/gu,'$1');
}
function contentOf(message){return (message.text||'')+'\n'+(message.quotes||[]).map(q=>q.text).join('\n');}
function scopeLabel(state,binding){if(!binding)return '一般问答';const sources=binding.mode==='retrieval'?binding.sources||[]:[binding];return [...new Set(sources.map(source=>{const material=state.materials?.find(m=>m.id===source.materialId),stale=!material||material.version!==source.materialVersion||material.hash!==source.sourceHash||material.topic!==source.topic;return (material?.name||source.materialName||'历史资料')+' · 索引v'+source.materialVersion+(stale?'（旧版）':'');}))].join('；');}
function target(state,quote){
 if(quote.mode==='study'){
  const thread=state.conversations?.find(c=>c.id===quote.threadId),message=thread?.messages?.find(m=>m.id===quote.messageId);if(!thread||!message)return null;
  if(quote.role==='user')return {text:contentOf(message),label:(thread.title||'历史问答')+' · 我 · '+scopeLabel(state,message.binding)};
  const job=state.jobs?.find(j=>j.id===message.jobId);if(job?.kind!=='assistant'||job.conversationId!==thread.id||job.messageId!==message.id||job.status!=='succeeded'||typeof job.result?.answer!=='string')return null;
  return {text:job.result.answer,label:(thread.title||'历史问答')+' · '+displayName+' 回答 · '+scopeLabel(state,message.binding)};
 }
 const thread=state.improvements?.find(r=>r.id===quote.threadId);if(!thread)return null;let message=thread.messages?.find(m=>m.id===quote.messageId&&m.role===quote.role);
 if(quote.role==='assistant'){
  const job=state.jobs?.find(j=>j.id===message?.jobId);if(!message||job?.kind!=='feedback'||job.improvementId!==thread.id||job.assistantMessageId!==message.id||job.messageId!==message.replyTo||job.status!=='succeeded'||typeof job.result?.answer!=='string'||!job.result.answer.trim())return null;
  return {text:job.result.answer,label:(thread.title||thread.problem||'历史反馈')+' · '+displayName+' 回答 · '+(thread.page||'反馈')};
 }
 if(!message&&quote.messageId===thread.id+'-original'&&quote.role==='user'){const original=thread.messages?.find(m=>m.label==='原反馈'),expected=thread.messages?.find(m=>m.label==='原期望效果');if(!thread.messages||original)message={text:(original?.text||thread.problem)+(expected?.text||!thread.messages&&thread.expected?'\n\n希望：'+(expected?.text||thread.expected):'')};}
 if(!message&&quote.messageId===thread.id+'-receipt'&&quote.role==='receipt'&&(!thread.messages||thread.messages.some(m=>m.label==='原反馈')))message={text:'历史反馈已保存在本机。'};
 return message?{text:contentOf(message),label:(thread.title||thread.problem||'历史反馈')+' · '+(quote.role==='receipt'?'本机回执':'我')+' · '+(message.page||thread.page||'反馈')}:null;
}
function resolve(state,quotes,{draft=false}={}){
 if(quotes===undefined)return undefined;if(!valid(quotes))D.fail('VALIDATION','引用最多5条，单条3000字、合计6000字；请选择有效的对话内容');
 return quotes.map(quote=>{
  const found=target(state,quote);
  if(!found){if(draft)return D.clone(quote);D.fail('QUOTE_SOURCE','这条引用的历史消息已失联或回答未成功，请重新选择要引用的文字；问题和草稿仍保留。');}
  if(!draft){
   const selected=comparison(quote.text),original=comparison(found.text);
   const matches=selected&&(original.includes(selected)||quote.role==='assistant'&&comparison(displayedAnswer(found.text)).includes(selected));
   if(!matches)D.fail('QUOTE_SOURCE','引用文字与历史消息不一致，请重新选择文字；问题和草稿仍保留。');
  }
  return {...D.clone(quote),sourceLabel:found.label.slice(0,LIMITS.label)};
 });
}
function context(quotes){return (quotes||[]).map(q=>({...q,kind:'historical-quote',evidence:'仅为用户选择的历史对话文字，不是本次原文依据；旧版索引不能证明当前事实。'}));}
function format(quotes){return (quotes||[]).map(q=>'引用「'+(q.sourceLabel||'历史对话')+'」：\n'+q.text.split('\n').map(line=>'> '+line).join('\n')).join('\n\n');}
module.exports={LIMITS,valid,resolve,context,format};
