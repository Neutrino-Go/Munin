'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),JSZip=require('jszip');
const {DOMParser,XMLSerializer}=require('@xmldom/xmldom');
const {hash,fail}=require('../core/domain.cjs');
const {styleContext,bodyFormat,formattedParagraph,addText}=require('./word-format.cjs');
const MAX_FILE=40*1024*1024,MAX_XML=12*1024*1024;
const EXT_TYPES={docx:'Word',doc:'Word',pptx:'PPT',ppt:'PPT',xlsx:'Excel',xls:'Excel',html:'HTML',htm:'HTML',txt:'文本',md:'文本',pdf:'PDF',png:'图片',jpg:'图片',jpeg:'图片',webp:'图片'};
function xml(text){if(/<!DOCTYPE|<!ENTITY/i.test(text))fail('DOCUMENT','文档包含不支持的XML声明');let error='';const dom=new DOMParser({onError:(level,msg)=>{if(level==='fatalError')error=msg;}}).parseFromString(text,'application/xml');if(error||dom.getElementsByTagName('parsererror').length)fail('DOCUMENT','文档XML损坏');return dom;}
const nodes=(root,name)=>Array.from(root.getElementsByTagName(name));
const textOf=(root,name)=>nodes(root,name).map(x=>x.textContent).join('');
async function zipText(zip,name){const entry=zip.file(name);if(!entry)return null;if(entry._data?.uncompressedSize>MAX_XML)fail('DOCUMENT','单个文档部分过大');return new Promise((resolve,reject)=>{const stream=entry.nodeStream('nodebuffer'),parts=[];let size=0,settled=false;stream.on('data',chunk=>{if(settled)return;size+=chunk.length;if(size>MAX_XML){settled=true;stream.destroy();reject(new (require('../core/domain.cjs').AppError)('DOCUMENT','文档解压后超过大小限制'));return;}parts.push(chunk);});stream.on('error',error=>{if(!settled){settled=true;reject(error);}});stream.on('end',()=>{if(!settled){settled=true;resolve(Buffer.concat(parts).toString('utf8'));}});});}
function paragraphsToChapters(paragraphs,fallback){
 const chapters=[],outline=[];let current=null;for(const p of paragraphs){if(!p.text.trim()&&!p.table&&!p.figures?.length)continue;if(p.heading||!current){const title=p.heading?p.text:fallback,level=Number.isInteger(p.headingLevel)&&p.headingLevel>=1&&p.headingLevel<=9?p.headingLevel:null;let outlinePath=[title],hierarchyKnown=false;if(level!==null){while(outline.length&&outline.at(-1).level>=level)outline.pop();hierarchyKnown=level===1||outline.at(-1)?.level===level-1&&outline.at(-1).known===true;outlinePath=[...outline.map(entry=>entry.title),title];outline.push({level,title,known:hierarchyKnown});}else outline.length=0;current={id:`chapter-${p.index}`,title,headingLevel:level,outlinePath,hierarchyKnown,paragraphs:[]};chapters.push(current);}const {heading,headingLevel,...body}=p;current.paragraphs.push({id:`p-${p.index}`,...body});}return chapters.length?chapters:[{id:'chapter-0',title:fallback,headingLevel:null,outlinePath:[fallback],hierarchyKnown:false,paragraphs:[]}];
}
// Word style IDs can be arbitrary. Resolve explicit outline levels and inherited
// heading styles; never invent a level from an unrecognised numeric style ID.
function wordHeadingReader(styles){
 const records=new Map(),cache=new Map(),child=(node,name)=>Array.from(node?.childNodes||[]).find(n=>n.nodeName===name),named=value=>{const match=/^(?:heading|标题|標題)\s*([1-9])$/i.exec(String(value||'').replace(/[_-]/g,' ').trim());return match?Number(match[1]):null;};
 for(const style of styles?nodes(styles,'w:style'):[]){const id=style.getAttribute('w:styleId');if(id)records.set(id,{name:child(style,'w:name')?.getAttribute('w:val')||'',basedOn:child(style,'w:basedOn')?.getAttribute('w:val')||'',outline:child(child(style,'w:pPr'),'w:outlineLvl')?.getAttribute('w:val')});}
 const fromOutline=value=>/^\d$/.test(String(value??''))?{defined:true,level:Number(value)<9?Number(value)+1:null}:null;
 function resolve(id,seen=new Set()){if(cache.has(id))return cache.get(id);if(!id||seen.has(id)||seen.size>30)return {defined:false,level:null};seen.add(id);const record=records.get(id),explicit=fromOutline(record?.outline),level=named(record?.name)||named(id),result=explicit||level?explicit||{defined:true,level}:record?.basedOn?resolve(record.basedOn,seen):{defined:false,level:null};cache.set(id,result);return result;}
 return (paragraph,style)=>fromOutline(child(child(paragraph,'w:pPr'),'w:outlineLvl')?.getAttribute('w:val'))||resolve(style);
}
async function extract(filePath){
 const before=await fs.stat(filePath);if(!before.isFile()||before.size>MAX_FILE)fail('DOCUMENT','文件不是普通文件或超过40MB限制');
 const bytes=await fs.readFile(filePath),ext=path.extname(filePath).slice(1).toLowerCase(),name=path.basename(filePath),type=EXT_TYPES[ext]||'其他';let chapters=[],supported=true;
 if(['docx','pptx','xlsx'].includes(ext)){
  const zip=await JSZip.loadAsync(bytes);if(Object.keys(zip.files).length>10000)fail('DOCUMENT','文档内部条目过多');
  if(ext==='docx'){
   const data=await zipText(zip,'word/document.xml');if(!data)fail('DOCUMENT','Word文档缺少正文');const stylesText=await zipText(zip,'word/styles.xml'),headingFor=wordHeadingReader(stylesText?xml(stylesText):null),dom=xml(data),paragraphNodes=nodes(dom,'w:p'),tableMeta=require('./word-structure.cjs').tables(dom,paragraphNodes),rich=await require('./word-content.cjs').content(zip,dom,paragraphNodes,xml),paragraphs=paragraphNodes.map((p,index)=>{const style=nodes(p,'w:pStyle')[0]?.getAttribute('w:val')||'',outline=headingFor(p,style);return {index,text:textOf(p,'w:t'),...(tableMeta.has(index)?{table:tableMeta.get(index)}:{}),...rich.get(index),heading:!tableMeta.has(index)&&(outline.defined?outline.level!==null:/heading|标题|^标题?\d$|^\d$/i.test(style)),headingLevel:tableMeta.has(index)?null:outline.level};});chapters=paragraphsToChapters(paragraphs,name.replace(/\.[^.]+$/,''));
  }else if(ext==='pptx'){
   const files=Object.keys(zip.files).filter(n=>/^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a,b)=>Number(/slide(\d+)/.exec(a)[1])-Number(/slide(\d+)/.exec(b)[1]));
   for(let i=0;i<files.length;i++){const dom=xml(await zipText(zip,files[i])),paras=nodes(dom,'a:p').map((p,index)=>({id:`slide-${i+1}-p-${index}`,index,text:textOf(p,'a:t')})).filter(p=>p.text.trim());chapters.push({id:`slide-${i+1}`,title:`第${i+1}页${paras[0]?.text?' · '+paras[0].text.slice(0,55):''}`,paragraphs:paras});}
  }else{
   const sharedText=await zipText(zip,'xl/sharedStrings.xml'),shared=sharedText?nodes(xml(sharedText),'si').map(si=>textOf(si,'t')):[];
   const files=Object.keys(zip.files).filter(n=>/^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a,b)=>Number(/sheet(\d+)/.exec(a)[1])-Number(/sheet(\d+)/.exec(b)[1]));
   for(let i=0;i<files.length;i++){const dom=xml(await zipText(zip,files[i]));chapters.push({id:`sheet-${i+1}`,title:`工作表 ${i+1}`,paragraphs:nodes(dom,'row').map((row,index)=>({id:`sheet-${i+1}-row-${index}`,index,text:nodes(row,'c').map(c=>{const v=textOf(c,'v');return c.getAttribute('t')==='s'?shared[Number(v)]||'':c.getAttribute('t')==='inlineStr'?textOf(c,'t'):v;}).join('　')}))});}
  }
 }else if(['html','htm','txt','md'].includes(ext)){
  let body=bytes.toString('utf8');if(ext==='html'||ext==='htm')body=body.replace(/<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->/gi,'').replace(/<(?:\/p|\/div|br\s*\/|\/h[1-6]|\/li|\/tr)[^>]*>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/&quot;/g,'"');
  const lines=body.split(/\r?\n/);chapters=paragraphsToChapters(lines.map((text,index)=>({text:text.replace(/^#{1,6}\s+/,''),index,heading:/^#{1,6}\s/.test(text)})),name.replace(/\.[^.]+$/,''));
 }else supported=false;
 const after=await fs.stat(filePath);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)fail('FILE_CHANGED','读取过程中原文件发生变化，请重新扫描。');
 return {name,type,extension:ext,hash:hash(bytes),size:after.size,modifiedAt:after.mtime.toISOString(),supported,chapters,text:chapters.flatMap(c=>c.paragraphs.map(p=>p.text)).join('\n')};
}
async function appendDocx(filePath,{expectedHash,paragraphIndex,text,backupPath}){
 const bytes=await fs.readFile(filePath);if(hash(bytes)!==expectedHash)fail('FILE_CHANGED','原文件已变更，请重新预览。');if(path.extname(filePath).toLowerCase()!=='.docx')fail('UNSUPPORTED','此格式使用关联补充文件，不能直接写回');
 const zip=await JSZip.loadAsync(bytes);if(Object.keys(zip.files).some(name=>/^_xmlsignatures\//i.test(name)))fail('UNSUPPORTED','带数字签名的文档不直接写回，请导出关联补充文件');const original=await zipText(zip,'word/document.xml'),dom=xml(original),paragraphs=nodes(dom,'w:p'),target=paragraphs[paragraphIndex];if(!target)fail('ANCHOR','写入位置已经失效');
 const parent=target.parentNode;if(parent.nodeName!=='w:body')fail('UNSUPPORTED','暂不直接写入表格、文本框或复杂结构，请导出关联补充文件。');
 const styles=await zipText(zip,'word/styles.xml'),format=bodyFormat(target,styleContext(styles?xml(styles):null));
 const p=formattedParagraph(dom,format);addText(dom,p,text,format.run);parent.insertBefore(p,target.nextSibling);
 zip.file('word/document.xml',new XMLSerializer().serializeToString(dom));const out=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
 await fs.writeFile(backupPath,bytes,{flag:'wx'});if(hash(await fs.readFile(filePath))!==expectedHash)fail('FILE_CHANGED','备份后原文件又发生变化，写入已中止。');
 const tmp=filePath+'.zhifu-'+Date.now()+'.tmp';try{await fs.writeFile(tmp,out,{flag:'wx'});await fs.rename(tmp,filePath);}catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}return {backupPath,newHash:hash(out)};
}
module.exports={extract,appendDocx,EXT_TYPES,MAX_FILE,zipText,parseXml:xml};
