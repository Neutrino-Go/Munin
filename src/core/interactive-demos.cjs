'use strict';

const {createHash}=require('node:crypto');
const path=require('node:path');
const {DOMParser}=require('@xmldom/xmldom');
const {fail}=require('./domain.cjs');
const {readStable}=require('../adapters/assistant-attachment-files.cjs');

const MAX_HTML_BYTES=2*1024*1024;
const MAX_TOTAL_BYTES=8*1024*1024;
const digest=html=>createHash('sha256').update(html).digest('hex');
const hashPattern=/^[a-f0-9]{64}$/;
const contentPolicy="sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function prepareHtml(source){
 if(typeof source!=='string'||Buffer.byteLength(source)>MAX_HTML_BYTES)fail('DEMO','交互演示文件过大或内容无效。');
 const wrapper=source.match(/<iframe\b[^>]*\bid=["']codex-visualization["'][^>]*\bdata-srcdoc="([^"]*)"/i);
 if(wrapper){
  const encoded=wrapper[1].replace(/\r/g,'&#13;').replace(/\n/g,'&#10;').replace(/\t/g,'&#9;');
  const document=new DOMParser().parseFromString('<value content="'+encoded+'"/>','application/xml');
  source=document.documentElement.getAttribute('content');
  source=source.replace(/<script\b[^>]*\bid=["']codex-visualization-widget-state["'][^>]*>[\s\S]*?<\/script\s*>/gi,'')
   .replace(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi,(tag,script)=>script.includes('const postHostMessage = MessagePort.prototype.postMessage;')&&script.includes('new ResizeObserver(sendHeight)')?'':tag)
   .replace('if(w>0){width=w;paint(performance.now());}','if(w>0&&w!==width){width=w;requestAnimationFrame(paint);}');
 }
 // The response policy owns execution permissions. Existing page policies may only narrow them.
 source=source.replace(/<meta\b[^>]*http-equiv\s*=\s*["'](?:content-security-policy|refresh)["'][^>]*>/gi,'')
  .replace(/<base\b[^>]*>/gi,'');
 if(!source.trim()||Buffer.byteLength(source)>MAX_HTML_BYTES||/<iframe\b|<frame\b|<frameset\b/i.test(source))fail('DEMO','演示需要整理为单页后再关联。');
 const links='<script>document.addEventListener("click",function(event){const link=event.target.closest?.("a[href]");if(link&&!link.getAttribute("href").startsWith("#"))event.preventDefault();},true);</script>';
 source=/<head\b[^>]*>/i.test(source)?source.replace(/<head\b[^>]*>/i,head=>head+links):links+source;
 return source;
}

function validateStored(state){
 const demos=state.galaxy?.interactiveDemos;
 if(demos===undefined)return;
 if(!Array.isArray(demos)||demos.length>40)fail('DEMO','交互演示清单无效。');
 const ids=new Set();
 const materials=new Map((state.materials||[]).map(material=>[material.id,material]));
 let total=0;
 for(const demo of demos){
  if(!demo||!hashPattern.test(demo.id)||ids.has(demo.id)||typeof demo.html!=='string'||digest(demo.html)!==demo.id
   ||typeof demo.title!=='string'||!demo.title.trim()||demo.title.length>120
   ||typeof demo.sourceName!=='string'||demo.sourceName.length>160
   ||(demo.manual!==undefined&&demo.manual!==true))fail('DEMO','交互演示内容或校验值无效。');
  const bytes=Buffer.byteLength(demo.html);
  total+=bytes;
  if(bytes>MAX_HTML_BYTES||total>MAX_TOTAL_BYTES||!Array.isArray(demo.bindings)||(!demo.manual&&!demo.bindings.length)||demo.bindings.length>40)fail('DEMO','交互演示内容超出范围。');
  for(const binding of demo.bindings){
   if(!materials.has(binding.materialId)||!hashPattern.test(binding.sourceHash)||!Number.isSafeInteger(binding.sourceVersion)||binding.sourceVersion<1
    ||!Array.isArray(binding.nodeIds)||!binding.nodeIds.length||binding.nodeIds.length>200||new Set(binding.nodeIds).size!==binding.nodeIds.length
    ||binding.nodeIds.some(id=>typeof id!=='string'||!id||id.length>200)
    ||!Array.isArray(binding.anchors)||binding.anchors.length>30||binding.anchors.some(anchor=>typeof anchor.chapterId!=='string'||anchor.chapterId.length>160||!Number.isSafeInteger(anchor.paragraphIndex)||anchor.paragraphIndex<0)
    ||!['document-link','related-concept'].includes(binding.kind))fail('DEMO','交互演示的知识点关联无效。');
   const reviewed=binding.reviewedNodeHashes;
   if(reviewed!==undefined&&(!reviewed||typeof reviewed!=='object'||Array.isArray(reviewed)||!Object.keys(reviewed).length||
    Object.entries(reviewed).some(([id,hash])=>!binding.nodeIds.includes(id)||typeof hash!=='string'||!hashPattern.test(hash)))){
    fail('DEMO','演示关联的审核记录无效。');
   }
  }
  ids.add(demo.id);
 }
}

function createRegistration({title,sourceName,html,bindings}){
 const prepared=prepareHtml(html);
 return {id:digest(prepared),title,sourceName,html:prepared,bindings};
}

function register(state,demos){
 const registeredIds=new Set(demos.map(demo=>demo.id));
 const manual=new Map((state.galaxy?.interactiveDemos||[]).filter(demo=>demo.manual).map(demo=>[demo.id,demo]));
 const updated=[...demos.map(demo=>manual.has(demo.id)?{...demo,manual:true}:demo),
  ...[...manual.values()].filter(demo=>!registeredIds.has(demo.id)).map(demo=>({...demo,bindings:[]}))];
 const next={...state,galaxy:{...state.galaxy,interactiveDemos:updated}};
 validateStored(next);
 const nodes=new Map(require('./galaxy.cjs').nodes(state).map(node=>[node.id,node]));
 const materials=new Map(state.materials.map(material=>[material.id,material]));
 for(const demo of demos)for(const binding of demo.bindings){
  const material=materials.get(binding.materialId);
  if(material.hash!==binding.sourceHash||material.version!==binding.sourceVersion)fail('FILE_CHANGED','演示所依据的 Word 版本已变化。');
  for(const id of binding.nodeIds){
   const node=nodes.get(id);
   if(!node||node.materialId!==binding.materialId||node.needsSync||!node.adopted)fail('DEMO','演示须关联到当前版已核对知识点。');
  }
  for(const anchor of binding.anchors)if(!material.chapters.some(chapter=>chapter.id===anchor.chapterId))fail('DEMO','演示的原文定位已变化。');
 }
 state.galaxy.interactiveDemos=updated;
 return {demos:demos.length,knowledgePoints:new Set(demos.flatMap(demo=>demo.bindings.flatMap(binding=>binding.nodeIds))).size};
}

function bindingIssue(material,binding,nodes){
 if(material?.status!=='indexed'||material.needsRebind)return 'sourceUnavailable';
 if(material.hash!==binding.sourceHash||material.version!==binding.sourceVersion)return 'sourceChanged';
 if(nodes&&!nodes.some(node=>currentBindingNode(binding,node)))return 'knowledgePending';
 return null;
}

function currentBindingNode(binding,node){
 if(!node?.adopted||node.materialId!==binding.materialId)return false;
 const reviewed=binding.reviewedNodeHashes;
 // A reviewed association can cite an unchanged concept without adopting
 // the entire previous knowledge extraction for the new Word version.
 return !node.needsSync||!!(reviewed&&Object.hasOwn(reviewed,node.id)&&reviewed[node.id]===node.contentHash);
}

const isCurrentBinding=(material,binding)=>!bindingIssue(material,binding);
const bindingNodes=(binding,byId)=>binding.nodeIds.map(id=>byId.get(id))
 .filter(node=>node?.materialId===binding.materialId);

function linkIssues(state,nodes){
 const materials=new Map(state.materials.map(material=>[material.id,material]));
 const byId=new Map(nodes.map(node=>[node.id,node]));
 const issues=[];
 for(const demo of state.galaxy?.interactiveDemos||[]){
  for(const binding of demo.bindings){
   const material=materials.get(binding.materialId);
   if(!material||material.status==='archived')continue;
   const bound=bindingNodes(binding,byId),reason=bindingIssue(material,binding,bound);
   if(!reason)continue;
   const node=bound.find(node=>node.adopted)||bound[0];
   issues.push({demoId:demo.id,title:demo.title,materialId:material.id,reason,
    sourceVersion:binding.sourceVersion,currentVersion:material.version,...(node&&{nodeId:node.id})});
  }
 }
 return issues;
}

function describe(demo,materials){
 const current=demo.manual===true||demo.bindings.some(binding=>isCurrentBinding(materials.get(binding.materialId),binding));
 return {id:demo.id,title:demo.title,sourceName:demo.sourceName,current,kind:demo.manual?'manual':'related-concept'};
}

function library(state){
 const materials=new Map(state.materials.map(material=>[material.id,material]));
 return (state.galaxy?.interactiveDemos||[]).map(demo=>describe(demo,materials));
}

function available(state,id){
 return hashPattern.test(id)&&library(state).some(demo=>demo.id===id&&demo.current);
}

function forManual(state,ids){
 if(!ids?.length)return [];
 const demos=new Map(library(state).map(demo=>[demo.id,demo]));
 return ids.flatMap(id=>{
  const demo=demos.get(id);
  return demo?[{...demo,...(demo.current&&{url:'zhifu-demo://content/'+id})}]:[];
 });
}

async function importDemo(service,input){
 if(!service.io.pickInteractiveDemo)fail('DESKTOP_ONLY','请在桌面应用中选择交互演示文件。');
 const file=await service.io.pickInteractiveDemo();
 if(!file)return {cancelled:true};
 if(!/\.html?$/i.test(path.extname(file)))fail('DEMO','请选择 HTML 交互演示文件。');
 let html;
 try{
  const bytes=await readStable(file,{maxBytes:MAX_HTML_BYTES});
  const encoding=bytes[0]===0xff&&bytes[1]===0xfe?'utf-16le':bytes[0]===0xfe&&bytes[1]===0xff?'utf-16be':'utf-8';
  html=new TextDecoder(encoding,{fatal:true}).decode(bytes);
 }catch(error){
  if(error.code==='FILE_CHANGED')throw error;
  fail('DEMO','无法读取演示文件。请选择不超过 2 MB 的 UTF-8 或带 BOM 的 UTF-16 HTML 文件。');
 }
 if(!/<(?:!doctype\s+html\b|[a-z][a-z\d:-]*(?:\s|\/?>))/i.test(html))fail('DEMO','所选文件没有可显示的 HTML 内容。');
 const sourceName=path.basename(file).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,160);
 const title=input.title===undefined?sourceName.replace(/\.html?$/i,'').trim().slice(0,120)||'交互演示':
  typeof input.title==='string'?input.title.trim():'';
 if(!title||title.length>120||/[\u0000-\u001f\u007f]/.test(title))fail('DEMO','请填写不超过 120 字的演示名称。');
 const registration={...createRegistration({title,sourceName,html,bindings:[]}),manual:true};
 const action='manual.knowledge.demo.import';
 return service.tx(action,state=>{
  require('./closed-round.cjs').enforce(state,action,input);
  const galaxy=require('./galaxy.cjs').ensure(state);
  const demos=galaxy.interactiveDemos??=[];
  const existing=demos.find(demo=>demo.id===registration.id);
  if(existing)existing.manual=true;
  else demos.push(registration);
  validateStored(state);
  return describe(existing||registration,new Map());
 },input);
}

function forNode(state,node){
 const material=state.materials.find(item=>item.id===node.materialId);
 return (state.galaxy?.interactiveDemos||[]).flatMap(demo=>{
  const binding=demo.bindings.find(item=>item.materialId===node.materialId&&item.nodeIds.includes(node.id));
  if(!binding)return [];
  const current=!bindingIssue(material,binding,[node]);
  return [{id:demo.id,title:demo.title,sourceName:demo.sourceName,kind:binding.kind,current,
   ...(current?{url:'zhifu-demo://content/'+demo.id}:{})}];
 });
}

function redact(state){
 state.demoLinkIssues=linkIssues(state,state.galaxy?.nodes||[]);
 if(state.galaxy?.interactiveDemos)state.galaxy.interactiveDemos=state.galaxy.interactiveDemos.map(({id,title,sourceName,bindings,manual})=>({id,title,sourceName,bindings,...(manual&&{manual})}));
 return state;
}

function demoId(url){
 try{
  const parsed=new URL(url);
  if(parsed.protocol!=='zhifu-demo:'||parsed.hostname!=='content'||parsed.port||parsed.username||parsed.password||parsed.search)return null;
  const id=parsed.pathname.slice(1);
  return hashPattern.test(id)?id:null;
 }catch{return null;}
}

function unavailable(status){
 return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>演示暂不可用</title><body><p>演示暂不可用，请收起后重试或重新关联当前原文。</p></body></html>',{status,headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':contentPolicy,'Cache-Control':'no-store'}});
}

function response(service,url){
 const id=demoId(url);
 if(!id)return unavailable(404);
 if(require('./closed-round.cjs').current(service.store.readRound()))return unavailable(403);
 const row=service.store.db.prepare("SELECT value FROM state_meta,json_each(state_meta.json,'$.galaxy.interactiveDemos') WHERE state_meta.id=1 AND json_extract(value,'$.id')=?").get(id);
 if(!row)return unavailable(404);
 const demo=JSON.parse(row.value);
 if(typeof demo.html!=='string'||Buffer.byteLength(demo.html)>MAX_HTML_BYTES||digest(demo.html)!==id)return unavailable(409);
 const current=demo.manual===true||demo.bindings.some(binding=>{
  const item=service.store.db.prepare("SELECT json_extract(json,'$.hash') AS hash,json_extract(json,'$.version') AS version,json_extract(json,'$.status') AS status,json_extract(json,'$.needsRebind') AS needsRebind FROM entities WHERE collection='materials' AND id=?").get(binding.materialId);
  return item?.hash===binding.sourceHash&&item?.version===binding.sourceVersion&&item.status==='indexed'&&!item.needsRebind;
 });
 if(!current)return unavailable(409);
 return new Response(require('./demo-fullscreen-bridge.cjs').present(demo.html),{headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':contentPolicy,
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()'}});
}

module.exports={createRegistration,register,validateStored,forNode,forManual,library,available,importDemo,redact,demoId,response,contentPolicy,bindingIssue,bindingNodes,currentBindingNode,linkIssues};
