'use strict';
const path=require('node:path'),JSZip=require('jszip'),{DOMParser}=require('@xmldom/xmldom');
const {hash,fail}=require('../core/domain.cjs'),{extractDocument}=require('./document-service.cjs');
const FORMATS={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'};
const LIMITS={fileBytes:20*1024*1024,imageBytes:8*1024*1024,pixels:32*1024*1024,side:16384,textCharacters:300000,paragraphs:12000,embeddedImages:12,embeddedBytes:12*1024*1024,extractedBytes:22*1024*1024};
function imageInfo(bytes){
 let mime,width,height;
 if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.subarray(12,16).toString()==='IHDR'){mime='image/png';width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);}
 else if(bytes.length>=12&&bytes[0]===255&&bytes[1]===216){mime='image/jpeg';let i=2;while(i+4<=bytes.length){if(bytes[i++]!==255)continue;while(bytes[i]===255)i++;const marker=bytes[i++];if(marker===217||marker===218)break;if(marker===1||marker>=208&&marker<=215)continue;const n=bytes.readUInt16BE(i);if(n<2||i+n>bytes.length)break;if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&n>=7){height=bytes.readUInt16BE(i+3);width=bytes.readUInt16BE(i+5);break;}i+=n;}}
 else if(bytes.length>=30&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'){mime='image/webp';const kind=bytes.subarray(12,16).toString();if(kind==='VP8X'){width=1+bytes.readUIntLE(24,3);height=1+bytes.readUIntLE(27,3);}else if(kind==='VP8 '&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42){width=bytes.readUInt16LE(26)&16383;height=bytes.readUInt16LE(28)&16383;}else if(kind==='VP8L'&&bytes[20]===47){const n=bytes.readUInt32LE(21);width=(n&16383)+1;height=((n>>>14)&16383)+1;}}
 if(!mime||!width||!height)fail('ATTACHMENT_FORMAT','图片格式无效或已损坏。');
 if(width>LIMITS.side||height>LIMITS.side||width*height>LIMITS.pixels)fail('ATTACHMENT_LIMIT','图片尺寸过大，请缩小后再添加。');
 return {mime,width,height};
}
async function image(bytes,caption,unit,validateImage){
 if(bytes.length>LIMITS.imageBytes)fail('ATTACHMENT_LIMIT','单张图片超过8MB。');
 const info=imageInfo(bytes);if(validateImage){const valid=await validateImage(bytes);if(!valid||!Number.isSafeInteger(valid.width)||!Number.isSafeInteger(valid.height)||valid.width<1||valid.height<1||valid.width>LIMITS.side||valid.height>LIMITS.side||valid.width*valid.height>LIMITS.pixels)fail('ATTACHMENT_FORMAT','图片无法解码，请另存为PNG或JPEG。');info.width=valid.width;info.height=valid.height;}
 return {...info,assetId:hash(bytes),caption:String(caption||'附件图片').slice(0,300),unit,base64:bytes.toString('base64')};
}
async function zipBytes(entry,max){
 if(entry._data?.uncompressedSize>max)fail('ATTACHMENT_LIMIT','文档内嵌内容超过读取限制。');
 return new Promise((resolve,reject)=>{const stream=entry.nodeStream('nodebuffer'),chunks=[];let size=0;stream.on('data',chunk=>{size+=chunk.length;if(size>max){stream.destroy();reject(Object.assign(Error('文档内嵌内容过大'),{code:'ATTACHMENT_LIMIT'}));}else chunks.push(chunk);});stream.on('error',reject);stream.on('end',()=>resolve(Buffer.concat(chunks)));});
}
function parseXML(body){if(/<!DOCTYPE|<!ENTITY/i.test(body))fail('DOCUMENT','不支持此文档XML声明。');return new DOMParser({onError:(level)=>{if(level==='fatalError')fail('DOCUMENT','文档XML损坏。');}}).parseFromString(body,'application/xml');}
const elements=(root,name)=>Array.from(root.getElementsByTagName(name));
async function extract(snapshotFile,bytes,extension,{validateImage}={}){
 const sourceHash=hash(bytes),warnings=[],paragraphs=[],images=[];let textSize=0,truncated=false,imageSize=0;
 const addParagraph=(text,unit,sourceIndex)=>{text=String(text||'').trim();if(!text)return;if(paragraphs.length>=LIMITS.paragraphs||textSize>=LIMITS.textCharacters){truncated=true;return;}const rest=LIMITS.textCharacters-textSize;if(text.length>rest){text=text.slice(0,rest);truncated=true;}paragraphs.push({localIndex:paragraphs.length,unit:String(unit).slice(0,200),sourceIndex,text});textSize+=text.length;};
 const addImage=async(bytes,caption,unit)=>{if(images.length>=LIMITS.embeddedImages||imageSize+bytes.length>LIMITS.embeddedBytes){truncated=true;return;}try{const item=await image(bytes,caption,unit,validateImage);if(images.some(x=>x.assetId===item.assetId))return;images.push({...item,localIndex:images.length});imageSize+=bytes.length;}catch(error){if(!['ATTACHMENT_LIMIT','ATTACHMENT_FORMAT'].includes(error.code))throw error;warnings.push('部分内嵌图片无法读取或超过图片限制。');truncated=true;}};
 if(FORMATS[extension]?.startsWith('image/')){
  const item=await image(bytes,'所选原图','图片',validateImage);if(item.mime!==FORMATS[extension])fail('ATTACHMENT_FORMAT','图片实际格式与扩展名不一致。');images.push({...item,localIndex:0});
  return {schemaVersion:1,sourceHash,paragraphs,images,warnings:['图片需由支持视觉理解的模型分析；文本提取或OCR不能替代图表理解。'],truncated:false,textCharacters:0};
 }
 let doc;try{doc=await extractDocument(snapshotFile,{signal:AbortSignal.timeout(30000)});}catch(error){if(error.code==='CANCELLED')fail('ATTACHMENT_LIMIT','附件提取超过30秒，请拆分文件后添加。');throw error;}if(!doc.supported||doc.hash!==sourceHash)fail('ATTACHMENT_FORMAT','附件正文无法读取。');warnings.push('Office附件按可读取的正文与栅格插图分析；未渲染的图形或公式不会视为已分析。');
 for(const chapter of doc.chapters)for(const p of chapter.paragraphs){if(p.role==='document-instruction'||require('./word-content.cjs').instruction(p.text))continue;addParagraph(p.displayText||p.text,chapter.title,p.index);for(const f of p.figures||[]){const found=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(f.src||'');if(found&&found[2].length<=Math.ceil(LIMITS.imageBytes*4/3)+4)await addImage(Buffer.from(found[2],'base64'),f.caption,chapter.title);}}
 if(extension!=='docx'){
  const zip=await JSZip.loadAsync(bytes);if(Object.keys(zip.files).length>10000)fail('ATTACHMENT_LIMIT','文档内部条目过多。');
  const locations=new Map();if(extension==='pptx')for(const relName of Object.keys(zip.files).filter(name=>/^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(name)).slice(0,300)){const number=Number(/slide(\d+)/.exec(relName)[1]),chapter=doc.chapters.find(ch=>ch.id==='slide-'+number),dom=parseXML((await zipBytes(zip.file(relName),256*1024)).toString('utf8'));for(const rel of elements(dom,'Relationship')){if(rel.getAttribute('TargetMode')==='External')continue;const target=path.posix.normalize(path.posix.join('ppt/slides',rel.getAttribute('Target')));if(!/^(?:ppt\/media\/|ppt\/charts\/)/.test(target))continue;locations.set(target,{unit:chapter?.title||'第'+number+'页',caption:(chapter?.paragraphs.map(p=>p.text).join(' ')||'演示文稿插图').slice(0,200)});}}
  for(const name of Object.keys(zip.files).filter(name=>/^(?:ppt|xl)\/media\/[^/]+\.(?:png|jpe?g|webp)$/i.test(name)).sort()){
   if(images.length>=LIMITS.embeddedImages||imageSize>=LIMITS.embeddedBytes){truncated=true;break;}const location=locations.get(name);try{await addImage(await zipBytes(zip.file(name),LIMITS.imageBytes),location?.caption||'文档内嵌图片 '+path.posix.basename(name),location?.unit||(extension==='pptx'?'演示文稿内嵌图（未定位页）':'工作簿内嵌图（未定位工作表）'));}catch(error){if(error.code!=='ATTACHMENT_LIMIT')throw error;truncated=true;warnings.push('部分内嵌图片超过读取限制。');}
  }
  let charts=0;for(const name of Object.keys(zip.files).filter(name=>/^(?:ppt|xl)\/charts\/chart\d+\.xml$/.test(name)).sort()){
   if(charts++>=12){truncated=true;break;}const body=(await zipBytes(zip.file(name),512*1024)).toString('utf8'),dom=parseXML(body);const series=elements(dom,'c:ser').map(ser=>({name:elements(ser,'c:tx').flatMap(n=>elements(n,'c:v').map(n=>n.textContent)).join(' '),categories:elements(ser,'c:cat').flatMap(n=>elements(n,'c:v').map(n=>n.textContent)),values:elements(ser,'c:val').flatMap(n=>elements(n,'c:v').map(n=>n.textContent))}));if(series.length)addParagraph('Office图表保存的缓存数据（未重新计算）：'+JSON.stringify(series),locations.get(name)?.unit||path.posix.basename(name),0);
  }
 }
 if(extension==='xlsx')warnings.push('表格与图表使用文件已保存的值，未运行公式、宏或外部链接。');
 if(extension==='pptx'||extension==='xlsx')warnings.push('已提取文字、保存的表格/图表数据及可读栅格插图；未将所有Office图形渲染为图片。');
 if(truncated)warnings.push('附件提取达到本机容量上限，未读取的内容不会被当作已分析。');
 if(!paragraphs.length&&!images.length)fail('NO_CONTENT','附件中没有可读取的正文或支持的图片。');
 return {schemaVersion:1,sourceHash,paragraphs,images,warnings:[...new Set(warnings)],truncated,textCharacters:textSize};
}
module.exports={FORMATS,LIMITS,imageInfo,extract};
