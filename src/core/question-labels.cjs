'use strict';
const {createHash}=require('node:crypto');
const fingerprint=title=>createHash('sha256').update(String(title||'')).digest('hex');
const valid=value=>typeof value==='string'&&value.trim().length>0&&Array.from(value.trim()).length<=32&&!/[\r\n<>]/.test(value);
const rule='每道题另提供displayTitle：用2–16个汉字或等量中英文概括考查主题，最多32个字符。使用中性的名词短语，例如“栅介质材料”“CD与OVL分工”；不要保留“根据原文/结合所学/下列正确的是”等套话，不要复述整个题干，不得把正确选项、计算结果或判断结论写入简称。title仍需保留完整题干。';
function fallback(q){
 let value=String(q.type==='名词解释'&&q.term?q.term:q.title||'题目').trim();
 const lead=/^(?:结合所学[，,：:]?\s*|根据(?:所给资料|本资料|原文)(?:的[“”\w\u4e00-\u9fff]{1,16})?[，,：:]?\s*|依据本资料(?:的量级参考)?[，,：:]?\s*|按本资料的工艺条件与口径[，,：:]?\s*|请(?:根据原文)?(?:简述|解释|说明)?\s*|(?:判断|名词解释)[：:]\s*)/u;
 for(let i=0;i<8;i++){const next=value.replace(lead,'');if(next===value)break;value=next;}
 value=value.replace(/^关于\s*/,'').replace(/[？?。；;！!]$/u,'').replace(/[（(]多选[）)]/g,'').replace(/[，,]\s*(?:以下|下列|请|判断|其).*/u,'').replace(/(?:的)?(?:下列)?(?:说法|描述|表述)?(?:正确的)?(?:是|有哪些|包括哪些|是什么|的含义)[？?]?$/u,'').trim();
 return Array.from(value||'题目').slice(0,28).join('');
}
function title(q,state){
 const hash=fingerprint(q.title);if(valid(q.listTitle)&&q.listTitleFor===hash)return q.listTitle.trim();
 const live=state?.questions?.find(x=>x.id===q.id&&x.title===q.title);if(live&&valid(live.listTitle)&&live.listTitleFor===hash)return live.listTitle.trim();
 return fallback(q);
}
function assign(q,value){q.listTitle=valid(value)?value.trim():title(q);q.listTitleFor=fingerprint(q.title);return q;}
function project(state){for(const q of state.questions)q.displayTitle=title(q,state);for(const ss of state.sessions)for(const q of ss.questions)q.displayTitle=title(q,state);return state;}
module.exports={fingerprint,valid,rule,fallback,title,assign,project};
