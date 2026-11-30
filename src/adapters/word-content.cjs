'use strict';
const path=require('node:path');
const {hash,fail,AppError}=require('../core/domain.cjs');
const IMAGE_BYTES=8*1024*1024,DOCUMENT_IMAGE_BYTES=24*1024*1024;
function boundedImage(entry,maxBytes,message){return new Promise((resolve,reject)=>{const stream=entry.nodeStream('nodebuffer'),chunks=[];let size=0,settled=false;stream.on('data',chunk=>{if(settled)return;size+=chunk.length;if(size>maxBytes){settled=true;stream.destroy();reject(new AppError('LIMIT',message));return;}chunks.push(chunk);});stream.on('error',error=>{if(!settled){settled=true;reject(error);}});stream.on('end',()=>{if(!settled){settled=true;resolve(Buffer.concat(chunks,size));}});});}
const MathText=require('./word-math.cjs');
const descendants=(node,name)=>Array.from(node.getElementsByTagName(name));
const text=p=>descendants(p,'w:t').map(n=>n.textContent).join('');
const instruction=t=>/【使用说明】/.test(t)&&/(?:Ctrl|Alt|蓝色文字|单击|点击链接|目录条目)/i.test(t);
async function content(zip,dom,paragraphs,parse){
 const entry=zip.file('word/_rels/document.xml.rels'),relationships=new Map();
 if(entry){const rels=parse(await entry.async('string'));for(const r of descendants(rels,'Relationship'))if(r.getAttribute('TargetMode')!=='External')relationships.set(r.getAttribute('Id'),path.posix.normalize(path.posix.join('word',r.getAttribute('Target'))));}
 const cache=new Map();let total=0;
 async function image(id){const file=relationships.get(id);if(!file||!file.startsWith('word/media/')||!zip.file(file))return null;if(cache.has(file))return cache.get(file);
  const item=zip.file(file),remaining=DOCUMENT_IMAGE_BYTES-total,maxBytes=Math.min(IMAGE_BYTES,remaining),message=remaining<IMAGE_BYTES?'文档插图总量超过24MB':'文档单张插图超过8MB';if(maxBytes<1||item._data?.uncompressedSize>maxBytes)fail('LIMIT',message);const bytes=await boundedImage(item,maxBytes,message);total+=bytes.length;
  const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255,webp=bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
  const gif=bytes.length>=13&&['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));if(!png&&!jpeg&&!webp&&!gif)return null;
  const mime=png?'image/png':jpeg?'image/jpeg':gif?'image/gif':'image/webp',result={assetId:hash(bytes),src:'data:'+mime+';base64,'+bytes.toString('base64')};cache.set(file,result);return result;
 }
 const result=new Map();
 for(let index=0;index<paragraphs.length;index++){const p=paragraphs[index],runs=[],sourceParts=[],mathWarnings=[];
  function walk(n,script=''){if(n.nodeName==='m:oMath'||n.nodeName==='m:oMathPara'){const formula=MathText.extract(n);sourceParts.push(formula.text);runs.push({text:formula.text,math:{format:'omml-v1',latex:formula.latex,mathml:formula.mathml}});mathWarnings.push(...(formula.warnings||[]));return;}if(n.nodeName==='w:r')script=descendants(n,'w:vertAlign')[0]?.getAttribute('w:val')||'';if(n.nodeName==='w:t'){sourceParts.push(n.textContent);runs.push({text:n.textContent,...(['superscript','subscript'].includes(script)?{script}:{})});return;}if(n.nodeName==='w:br'||n.nodeName==='w:cr'){runs.push({text:'\n'});return;}if(n.nodeName==='w:tab'){runs.push({text:'\t'});return;}for(const child of Array.from(n.childNodes||[]))walk(child,script);}
  walk(p);const figures=[];const ids=[...new Set([...descendants(p,'a:blip').map(n=>n.getAttribute('r:embed')),...descendants(p,'v:imagedata').map(n=>n.getAttribute('r:id'))].filter(Boolean))];
  for(const id of ids){const asset=await image(id);if(!asset)continue;const next=paragraphs.slice(index+1,index+4).map(text).find(t=>t.trim()),caption=/^\s*图\s*[A-Z\d一二三四五六七八九十]/i.test(next||'')?next.trim():descendants(p,'wp:docPr')[0]?.getAttribute('descr')||'原文插图';figures.push({...asset,id:'figure-'+index+'-'+id,paragraphIndex:index,caption});}
  const displayText=runs.map(r=>r.text).join(''),preformatted=displayText.includes('\n')&&descendants(p,'w:rFonts').some(n=>/Consolas|Courier|monospace/i.test(n.getAttribute('w:ascii')||''));
  result.set(index,{...(runs.length?{text:sourceParts.join(''),runs,displayText}:{}),...(mathWarnings.length?{mathWarnings:[...new Set(mathWarnings)]}:{}),...(preformatted?{preformatted:true}:{}),...(instruction(text(p))?{role:'document-instruction'}:{}),...(figures.length?{figures}:{})});
 }
 return result;
}
module.exports={content,instruction};
