'use strict';
// Public documentation only. Never attach model credentials or use a language model to price.
const {DOMParser}=require('@xmldom/xmldom'),{createHash}=require('node:crypto');
const SOURCE='https://api-docs.deepseek.com/zh-cn/quick_start/pricing/',TTL=6*3600000,BACKOFF=5*60000,TIMEOUT=3000,MAX_BYTES=256*1024;
const compact=value=>String(value||'').normalize('NFKC').replace(/[\s\u200b]/g,'');
const copy=value=>value==null?value:structuredClone(value);
function official(connection){
 if(connection?.provider!=='DeepSeek')return false;
 try{const url=new URL(connection.baseUrl);return url.protocol==='https:'&&url.hostname==='api.deepseek.com'&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/(?:v1\/?|anthropic(?:\/v1)?\/?|(?:v1\/)?(?:chat\/completions|responses)\/?|anthropic\/(?:v1\/)?messages\/?)?$/.test(url.pathname);}catch{return false;}
}
function text(cell){const node=cell.cloneNode(true);for(const sup of [...node.getElementsByTagName('sup')])sup.parentNode.removeChild(sup);return compact(node.textContent);}
function grid(table){
 const rows=[...table.getElementsByTagName('tr')];if(!rows.length||rows.length>100||table.getElementsByTagName('table').length)throw Error('table');
 const result=[];
 rows.forEach((row,r)=>{result[r]||=[];let col=0;for(const cell of [...row.childNodes].filter(n=>n.nodeType===1&&['td','th'].includes(n.localName))){while(result[r][col]!==undefined)col++;const span=name=>{const raw=cell.getAttribute(name)||'1';if(!/^[1-9]\d?$/.test(raw))throw Error('span');return Number(raw);},height=span('rowspan'),width=span('colspan');if(height>20||width>20||r+height>rows.length||col+width>20)throw Error('span');const value=text(cell);for(let dr=0;dr<height;dr++){result[r+dr]||=[];for(let dc=0;dc<width;dc++){if(result[r+dr][col+dc]!==undefined)throw Error('overlap');result[r+dr][col+dc]=value;}}col+=width;}});
 const columns=result[0].length;if(result.some(row=>row.length!==columns||Array.from({length:columns},(_,i)=>row[i]).some(v=>typeof v!=='string')))throw Error('ragged');return result;
}
function parseOfficial(html,{fetchedAt=new Date().toISOString(),ttlMs=TTL}={}){
 if(typeof html!=='string'||Buffer.byteLength(html)>MAX_BYTES||/<!\s*(?:DOCTYPE[^>]*\[|ENTITY)/i.test(html))throw Error('document');
 const errors=[],doc=new DOMParser({onError:level=>errors.push(level)}).parseFromString(html,'text/html');if(errors.length)throw Error('html');
 const articles=[...doc.getElementsByTagName('article')];if(articles.length!==1||![...articles[0].getElementsByTagName('h1')].some(e=>compact(e.textContent)==='模型&价格'))throw Error('article');
 const article=articles[0],unit=[...article.getElementsByTagName('p')].some(e=>compact(e.textContent).startsWith('下表所列模型价格以“百万tokens”为单位。'));if(!unit)throw Error('unit');
 const tables=[...article.getElementsByTagName('table')].filter(t=>compact(t.getElementsByTagName('tr')[0]?.textContent).startsWith('模型deepseek-'));if(tables.length!==1)throw Error('model-table');
 const rows=grid(tables[0]),header=rows[0];if(header.slice(0,3).some(v=>v!=='模型')||header.length<4)throw Error('header');
 const bases=rows.filter(row=>row[0]==='BASEURL(OpenAI格式)');if(bases.length!==1||bases[0].slice(0,3).some(v=>v!=='BASEURL(OpenAI格式)')||bases[0].slice(3).some(v=>v!=='https://api.deepseek.com'))throw Error('api-origin');
 const names=header.slice(3);if(names.some(n=>!/^deepseek-[a-z0-9][a-z0-9.-]{0,79}$/.test(n))||new Set(names).size!==names.length)throw Error('models');
 const priceRows=rows.filter(row=>row[0]==='价格');if(priceRows.length!==6)throw Error('price-rows');
 const expected=[['百万tokens输入(缓存命中)','空闲时段'],['百万tokens输入(缓存命中)','高峰时段'],['百万tokens输入(缓存未命中)','空闲时段'],['百万tokens输入(缓存未命中)','高峰时段'],['百万tokens输出','空闲时段'],['百万tokens输出','高峰时段']];
 const models=Object.fromEntries(names.map(n=>[n,{peak:[],offPeak:[]}]));
 for(let i=0;i<6;i++){const row=priceRows[i];if(row[1]!==expected[i][0]||row[2]!==expected[i][1])throw Error('price-axis');for(let n=0;n<names.length;n++){const value=row[n+3];if(!/^(?:0|[1-9]\d{0,5})(?:\.\d{1,6})?元$/.test(value))throw Error('currency-or-rate');const rate=Number(value.slice(0,-1));if(!Number.isFinite(rate)||rate<0||rate>100000)throw Error('rate');models[names[n]][i%2?'peak':'offPeak'].push(rate);}}
 const notes=[...article.getElementsByTagName('p')].map(p=>({p,value:compact(p.textContent).replace(/^\(\d+\)/,'')}));
 const periods=notes.filter(n=>n.value.includes('为高峰时段'));if(periods.length!==1)throw Error('period');
 const match=periods[0].value.match(/^空闲时段价格为高峰时段价格的一半。北京时间周一至周五\(不含中国法定节假日\)(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})、(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})为高峰时段[;；]其余时段,包括周末及中国法定节假日全天均为空闲时段。$/);
 if(!match)throw Error('period-rule');const clock=(hour,minute)=>{if(+hour>23||+minute>59)throw Error('clock');return +hour*60+(+minute);},m=match.slice(1),windows=[[clock(m[0],m[1]),clock(m[2],m[3])],[clock(m[4],m[5]),clock(m[6],m[7])]];if(windows.some(([a,b])=>a>=b)||windows[0][1]>windows[1][0])throw Error('windows');
 for(const model of Object.values(models))if(model.peak.some((v,i)=>Math.abs(v/2-model.offPeak[i])>1e-9))throw Error('discount-conflict');
 const aliases={};const aliasNote=notes.filter(n=>n.value.startsWith('模型名请使用'));if(aliasNote.length>1)throw Error('alias');if(aliasNote.length){const value=aliasNote[0].value,codes=[...aliasNote[0].p.getElementsByTagName('code')].map(e=>compact(e.textContent));if(!/^模型名请使用deepseek-flash。旧模型名.*仍可调用,但对应模型已下线,请求将由.*模型提供服务,并按Flash价格计费。$/.test(value)||codes[0]!=='deepseek-flash'||!models['deepseek-flash']||codes.length<2)throw Error('alias-rule');for(const name of codes.slice(1)){if(!/^deepseek-[a-z0-9][a-z0-9.-]{0,79}$/.test(name)||models[name]||aliases[name])throw Error('alias-name');aliases[name]='deepseek-flash';}}
 const at=+new Date(fetchedAt);if(!Number.isFinite(at)||!Number.isFinite(ttlMs)||ttlMs<=0||ttlMs>TTL)throw Error('freshness');const sourceHash=createHash('sha256').update(html).digest('hex');
 return {schemaVersion:1,id:'deepseek-cny-'+sourceHash,source:SOURCE,currency:'CNY',sourceHash,fetchedAt:new Date(at).toISOString(),expiresAt:new Date(at+ttlMs).toISOString(),models,aliases,schedule:{kind:'cn-weekdays-excluding-statutory-holidays',timezone:'Asia/Shanghai',peakWindows:windows,weekends:'off-peak',holidays:'off-peak'}};
}
async function download(fetchImpl,signal){
 const response=await fetchImpl(SOURCE,{method:'GET',headers:{Accept:'text/html'},signal,redirect:'error',credentials:'omit'});
 if(!response.ok||response.url&&response.url!==SOURCE||!/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type')||''))throw Error('http');
 if(Number(response.headers.get('content-length'))>MAX_BYTES||!response.body?.getReader)throw Error('size');
 const reader=response.body.getReader(),chunks=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>MAX_BYTES){await reader.cancel();throw Error('size');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}return Buffer.concat(chunks).toString('utf8');
}
function createCache({fetchImpl=globalThis.fetch,now=Date.now,ttlMs=TTL,backoffMs=BACKOFF,timeoutMs=TIMEOUT}={}){
 let policy=null,pending=null,nextAttempt=0,lastFailure=null;
 const current=()=>{const time=now();return policy&&time>=+new Date(policy.fetchedAt)&&time<+new Date(policy.expiresAt)?{status:'ready',policy:copy(policy)}:{status:'unknown',reason:lastFailure||'官方价格尚未核验或缓存已过期'};};
 function warm(){if(current().status==='ready')return Promise.resolve(current());if(pending)return pending;if(now()<nextAttempt)return Promise.resolve(current());
  const controller=new AbortController();let timer;const work=(async()=>parseOfficial(await download(fetchImpl,controller.signal),{fetchedAt:new Date(now()).toISOString(),ttlMs}))(),timeout=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},timeoutMs);timer.unref?.();});
  pending=Promise.race([work,timeout]).then(value=>{policy=value;lastFailure=null;nextAttempt=0;return current();},()=>{lastFailure='官方价格暂时无法核验，费用待核对';nextAttempt=now()+backoffMs;return {status:'unknown',reason:lastFailure};}).finally(()=>{clearTimeout(timer);pending=null;});return pending;
 }
 return {getCached:current,warm};
}
const caches=new WeakMap();function cacheFor(fetchImpl=globalThis.fetch){if(!caches.has(fetchImpl))caches.set(fetchImpl,createCache({fetchImpl}));return caches.get(fetchImpl);}
function capture(connection,{fetchImpl=globalThis.fetch,refresh=true}={}){if(!official(connection))return {status:'unsupported',reason:'该服务尚无已核验的官方价格适配器'};const cache=cacheFor(fetchImpl),quote=cache.getCached();if(refresh&&quote.status!=='ready')void cache.warm();return quote;}
function warm(connection,options={}){return official(connection)?cacheFor(options.fetchImpl).warm():Promise.resolve({status:'unsupported'});}
function warmOfficialCache(options={}){return cacheFor(options.fetchImpl).warm();}
module.exports={SOURCE,TTL,BACKOFF,TIMEOUT,MAX_BYTES,official,parseOfficial,createCache,capture,warm,warmOfficialCache};
