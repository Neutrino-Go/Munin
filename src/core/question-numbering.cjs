'use strict';
// Display identity only. Question contents, SEM codes and paid evidence are never rewritten.
const {fail,clone,topicCatalog}=require('./domain.cjs');
const own=(o,k)=>Object.hasOwn(o||{},k),key=(kind,id,qid)=>JSON.stringify([kind,id,qid]);
const plain=o=>!!o&&typeof o==='object'&&!Array.isArray(o),id=s=>typeof s==='string'&&s.length>0&&s.length<=240&&!['__proto__','constructor','prototype'].includes(s)&&!/[\u0000-\u001f\u007f]/.test(s);
const validPrefix=s=>typeof s==='string'&&/^[\p{L}\p{N}]{1,8}$/u.test(s),normalize=s=>String(s||'').normalize('NFKC').toLocaleLowerCase('zh-CN');
function oldPrefixes(values,current){const found=new Set([normalize(current)]);return values.filter(v=>{const k=normalize(v);if(found.has(k))return false;found.add(k);return true;});}
function automatic(name){
 const clean=String(name||'题目').normalize('NFKC').replace(/^\d+[-_\s]*/,'');
 for(const [pattern,label]of [[/术语|词典/,'术语'],[/等离子体/,'等离子体'],[/湿法/,'湿法'],[/炉管/,'炉管'],[/外延/,'外延'],[/量测/,'量测'],[/介质沉积|沉积.*填充/,'沉积'],[/光刻/,'光刻'],[/刻蚀/,'刻蚀'],[/能带/,'能带'],[/MOS|器件/i,'器件']])if(pattern.test(clean))return label;
 return Array.from(clean.replace(/[^\p{L}\p{N}]/gu,'')||'题目').slice(0,4).join('');
}
function fresh(){return {schemaVersion:1,topics:{},questions:{},snapshots:{}};}
function unique(registry,label,except){const reserved=new Set(Object.entries(registry.topics).filter(([k])=>k!==except).flatMap(([,v])=>[v.prefix,...v.aliases]).map(normalize));let value=label,n=2;while(reserved.has(normalize(value))){const suffix=String(n++);value=Array.from(label).slice(0,8-suffix.length).join('')+suffix;}return value;}
function topic(registry,topicId,name){if(!own(registry.topics,topicId)){if(Object.keys(registry.topics).length>=10000)fail('LIMIT','题号保留主题已达上限');registry.topics[topicId]={prefix:unique(registry,automatic(name)),aliases:[],next:1};}return registry.topics[topicId];}
function slot(registry,q,state){
 if(!id(q?.id)||!id(q.topic))return null;
 const t=topic(registry,q.topic,state.knowledge[q.topic]||q.topic);if(!own(registry.questions,q.id)){if(Object.keys(registry.questions).length>=100000)fail('LIMIT','保留题号已达上限');registry.questions[q.id]={numbers:{}};}const entry=registry.questions[q.id];
 if(!own(entry.numbers,q.topic)){if(!Number.isSafeInteger(t.next)||t.next<1||t.next>=Number.MAX_SAFE_INTEGER)fail('LIMIT','主题题号已超出安全范围');entry.numbers[q.topic]=t.next++;}
 return {questionId:q.id,topicId:q.topic,number:entry.numbers[q.topic]};
}
function contexts(state){const list=[];for(const s of state.sessions||[])for(const q of s.questions||[])list.push(['session',s.id,q]);for(const v of state.questionVersions||[])if(v.snapshot)list.push(['version',v.id,v.snapshot]);for(const j of state.jobs||[])if(j.question)list.push(['job',j.id,j.question]);return list;}
function needsSync(state){const r=state.questionNumbering;if(!r)return true;validate(state);if(Object.keys(topicCatalog(state)).some(t=>!own(r.topics,t)))return true;if(state.questions.some(q=>r.questions[q.id]?.currentTopic!==q.topic||!own(r.questions[q.id]?.numbers,q.topic)))return true;return contexts(state).some(([kind,parent,q])=>id(q?.id)&&id(q.topic)&&!own(r.snapshots,key(kind,parent,q.id)));}
function synchronize(state){
 if(state.questions.some(q=>!id(q?.id)||!id(q.topic)))fail('INTEGRITY','题目或主题标识不能安全建立显示编号');
 const r=state.questionNumbering||(state.questionNumbering=fresh());
 // Existing slots are never sorted or renumbered. Only genuinely new identities are allocated.
 for(const [t,name]of Object.entries(topicCatalog(state)))topic(r,t,name);
 const unassigned=state.questions.filter(q=>!own(r.questions[q.id]?.numbers,q.topic));unassigned.sort((a,b)=>{const av=String(a.code||'').replace(/^SEM-Q0*/,'')||'0',bv=String(b.code||'').replace(/^SEM-Q0*/,'')||'0';return av.length-bv.length||av.localeCompare(bv)||a.id.localeCompare(b.id);});
 for(const q of unassigned)slot(r,q,state);for(const q of state.questions){const assigned=slot(r,q,state);if(assigned)r.questions[q.id].currentTopic=q.topic;}
 for(const [kind,parent,q]of contexts(state)){if(!id(q?.id)||!id(q.topic))continue;const k=key(kind,parent,q.id);if(!own(r.snapshots,k)){if(Object.keys(r.snapshots).length>=300000)fail('LIMIT','历史题号绑定已达上限');r.snapshots[k]=slot(r,q,state);}}
 return r;
}
function binding(state,q,context){const r=state.questionNumbering;if(!r||!q)return null;if(context){const exact=r.snapshots[key(context.kind,context.id,q.id)];if(exact)return exact;}const e=r.questions[q.id],t=q.topic||e?.currentTopic,n=e?.numbers[t];return Number.isSafeInteger(n)?{questionId:q.id,topicId:t,number:n}:null;}
function display(state,q,context){const r=state.questionNumbering,b=binding(state,q,context),t=r?.topics[b?.topicId];return t&&b?t.prefix+'-'+b.number:null;}
function aliases(state,q){const r=state.questionNumbering,e=r?.questions[q.id];if(!e)return [];return [...new Set(Object.entries(e.numbers).flatMap(([t,n])=>{const entry=r.topics[t];return entry?[entry.prefix,...entry.aliases].map(prefix=>prefix+'-'+n):[];}))];}
function matches(state,q,query){const term=String(query||'').trim().toLocaleLowerCase('zh-CN'),codes=[q.code,q.originalCode,...aliases(state,q)].filter(Boolean),canonical=value=>String(value).normalize('NFKC').toLowerCase().replace(/^([\p{L}\p{N}]{1,20})-(?:q)?0*(\d+)$/u,'$1-$2');if(/^[\p{L}\p{N}]{1,20}-(?:q)?\d+$/iu.test(term))return codes.some(value=>canonical(value)===canonical(term));return [require('./question-labels.cjs').title(q,state),q.title,...codes].join(' ').toLocaleLowerCase('zh-CN').includes(term);}
function projectQuestion(state,q,context){if(!q)return q;const value=display(state,q,context);delete q.displayCode;delete q.displayCodeAliases;if(value){q.displayCode=value;q.displayCodeAliases=aliases(state,q);}return q;}
function project(state,target=state){
 for(const q of target.questions||[])projectQuestion(state,q);for(const s of target.sessions||[])for(const q of s.questions||[])projectQuestion(state,q,{kind:'session',id:s.id});
 for(const v of target.questionVersions||[])projectQuestion(state,v.snapshot,{kind:'version',id:v.id});
 for(const j of target.jobs||[]){projectQuestion(state,j.question,{kind:'job',id:j.id});for(const item of j.result?.items||[])if(id(item.id))projectQuestion(state,item,j.sessionId?{kind:'session',id:j.sessionId}:null);}
 return target;
}
function rename(state,topicId,value,expected){const r=synchronize(state),t=topic(r,topicId,state.knowledge[topicId]),prefix=typeof value==='string'?value.normalize('NFKC').trim():'';if(t.prefix!==expected)fail('CONFLICT','题号简称已变化，请重新打开管理主题');if(!validPrefix(prefix))fail('VALIDATION','题号简称需为1–8个汉字、字母或数字');if(unique(r,prefix,topicId)!==prefix)fail('CONFLICT','该题号简称已被其他主题或旧简称占用，请换一个简称');if(prefix!==t.prefix){const next=oldPrefixes([...t.aliases,t.prefix],prefix);if(next.length>1000)fail('LIMIT','该主题的保留简称已达上限');t.aliases=next;t.prefix=prefix;}return prefix;}
function restore(current,payload){
 const restored=current?clone(current):fresh(),incoming=payload.questionNumbering;
 // Retain every reservation, including retired topics, restored-away questions and old aliases.
 // Backup configuration wins for the current prefix, but cannot take another identity's slot.
 if(incoming){for(const [t,x]of Object.entries(incoming.topics)){const old=restored.topics[t];restored.topics[t]=old?{...clone(x),next:Math.max(x.next,old.next),aliases:oldPrefixes([...x.aliases,old.prefix,...old.aliases],x.prefix)}:clone(x);}
  for(const [qid,x]of Object.entries(incoming.questions)){const old=restored.questions[qid];if(!old){restored.questions[qid]=clone(x);continue;}for(const [t,n]of Object.entries(x.numbers)){if(own(old.numbers,t)&&old.numbers[t]!==n)fail('INTEGRITY','备份中的题号与本机保留号冲突，未覆盖任何编号');old.numbers[t]=n;}if(x.currentTopic!==undefined)old.currentTopic=x.currentTopic;}
  for(const [k,x]of Object.entries(incoming.snapshots)){const old=restored.snapshots[k];if(old&&JSON.stringify(old)!==JSON.stringify(x))fail('INTEGRITY','备份中的历史题号绑定与本机记录冲突，未覆盖历史');restored.snapshots[k]=clone(x);}
 }
 validate({questionNumbering:restored});
 return restored;
}
function validate(state){
 const r=state.questionNumbering;if(r===undefined||r===null)return;
 const invalid=()=>fail('INTEGRITY','主题题号映射无效或存在重复占号');if(!plain(r)||r.schemaVersion!==1||!plain(r.topics)||!plain(r.questions)||!plain(r.snapshots)||Object.keys(r.topics).length>10000||Object.keys(r.questions).length>100000||Object.keys(r.snapshots).length>300000)invalid();
 const labels=new Map(),used=new Map();for(const [t,x]of Object.entries(r.topics)){if(!id(t)||!plain(x)||!validPrefix(x.prefix)||!Array.isArray(x.aliases)||x.aliases.length>1000||x.aliases.some(a=>!validPrefix(a))||new Set(x.aliases.map(normalize)).size!==x.aliases.length||!Number.isSafeInteger(x.next)||x.next<1)invalid();for(const label of [x.prefix,...x.aliases]){const k=normalize(label);if(labels.has(k)&&labels.get(k)!==t)invalid();labels.set(k,t);}used.set(t,new Set());}
 for(const [qid,e]of Object.entries(r.questions)){if(!id(qid)||!plain(e)||!plain(e.numbers)||Object.keys(e.numbers).length>10000||e.currentTopic!==undefined&&!own(e.numbers,e.currentTopic))invalid();for(const [t,n]of Object.entries(e.numbers)){if(!own(r.topics,t)||!Number.isSafeInteger(n)||n<1||n>=r.topics[t].next||used.get(t).has(n))invalid();used.get(t).add(n);}}
 for(const [k,b]of Object.entries(r.snapshots)){let parts;try{parts=JSON.parse(k);}catch{invalid();}if(!Array.isArray(parts)||parts.length!==3||!['session','version','job'].includes(parts[0])||!parts.slice(1).every(id)||JSON.stringify(parts)!==k||!plain(b)||b.questionId!==parts[2]||r.questions[b.questionId]?.numbers?.[b.topicId]!==b.number)invalid();}
}
module.exports={automatic,validPrefix,needsSync,synchronize,display,aliases,matches,project,projectQuestion,rename,restore,validate};
