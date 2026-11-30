'use strict';

const {existsSync}=require('node:fs');
const fs=require('node:fs/promises');
const path=require('node:path');
const {setImmediate:yieldSearch}=require('node:timers/promises');
const D=require('./domain.cjs');
const Demos=require('./interactive-demos.cjs');
const {readStable}=require('../adapters/assistant-attachment-files.cjs');

const HASH=/^[a-f0-9]{64}$/;
const ID=/^(image|animation|demo):([a-f0-9]{64})$/;
const SOURCE=/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const PNG=Buffer.from([137,80,78,71,13,10,26,10]);
const APNG=Buffer.from('acTL');
const MAX_IMAGE=8*1024*1024;
const MAX_POSTER=512*1024;
const MAX_THUMBNAIL=160*1024;
const jobs=new WeakMap();
const indexed=new WeakSet();
const thumbnails=new WeakMap();
const writers=new WeakMap();

const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().trim();
const eotAliases=['eot','等效氧化层厚度','等效氧化层','等效sio2厚度','equivalent oxide thickness'];
function nameParts(value){
 if(typeof value!=='string')return [];
 const alternatives=value.split(/[/、;；]/u).flatMap(part=>{
  const label=part.trim().match(/^([^()（）]+)[(（](.+)[)）]$/u);
  // The outer qualifier can name a formula, whose own parentheses are part of its name.
  return label&&(/[\p{Script=Han}]/u.test(label[1])||/\s$/u.test(label[1]))?[part,label[1],label[2]]:[part];
 });
 return [value,...alternatives].map(part=>part.trim()).filter(part=>part.length>=2&&part.length<=100);
}
function conceptAliases(query,glossary=[]){
 const key=normalize(query);
 if(!key)return [];
 const matches=glossary.filter(entry=>!entry.manual).map(entry=>
  new Map([entry.term,entry.fullName,entry.zhName].flatMap(nameParts).map(name=>[normalize(name),name]))
 ).filter(names=>names.has(key));
 // A term can have several senses. Expand only when the matching names agree.
 const common=matches[0];
 const names=common&&matches.every(names=>names.size===common.size&&[...names.keys()].every(name=>common.has(name)))?[...common.values()]:[];
 const known=eotAliases.includes(key)?eotAliases:[];
 const values=[...new Set([...names,...known].map(name=>name.trim()).filter(name=>normalize(name)!==key))];
 const formulas=(names.length?[query,...values]:[]).map(normalize).filter(name=>/^[a-z][a-z\d]*$/u.test(name)&&/\d/u.test(name));
 for(const formula of formulas){
  const subscript=formula.replace(/\d/g,char=>'₀₁₂₃₄₅₆₇₈₉'.charAt(Number(char)));
  for(const variant of [formula,subscript])if(variant.toLowerCase()!==query.toLowerCase()&&!values.some(value=>value.toLowerCase()===variant))values.push(variant);
 }
 return values.slice(0,12);
}

function textMatcher(terms){
 const patterns=[...new Set(terms.map(normalize))].map(term=>{
  const literal=term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const left=/^[a-z0-9]/u.test(term)?'(?<![a-z0-9])':'';
  const right=/[a-z0-9]$/u.test(term)?'(?![a-z0-9])':'';
  return new RegExp(left+literal+right,'u');
 });
 return text=>{
  const value=normalize(text);
  return patterns.some(pattern=>pattern.test(value));
 };
}
function short(value,length=240){return String(value??'').replaceAll(/\s+/g,' ').trim().slice(0,length);}
function anchorKey(material,version,chapter,paragraph){return JSON.stringify([material,version,chapter,paragraph]);}

function installIndex(db){
 db.exec(`CREATE TABLE IF NOT EXISTS visual_figures (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, material_id TEXT NOT NULL, version INTEGER NOT NULL,
  chapter_id TEXT NOT NULL, paragraph_index INTEGER NOT NULL, asset_id TEXT NOT NULL,
  caption TEXT NOT NULL, chapter_title TEXT NOT NULL, match_text TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS visual_figures_chapter ON visual_figures(material_id,version,chapter_id);
 CREATE TABLE IF NOT EXISTS visual_indexed_chapters (
  material_id TEXT NOT NULL, version INTEGER NOT NULL, chapter_id TEXT NOT NULL,
  PRIMARY KEY(material_id,version,chapter_id)
 );`);
}

function indexSection(db,materialId,version,chapter){
 let writer=writers.get(db);
 if(!writer){
  writer={remove:db.prepare('DELETE FROM visual_figures WHERE material_id=? AND version=? AND chapter_id=?'),
   insert:db.prepare('INSERT OR IGNORE INTO visual_figures VALUES (?,?,?,?,?,?,?,?,?,?)'),
   mark:db.prepare('INSERT OR IGNORE INTO visual_indexed_chapters VALUES (?,?,?)')};
  writers.set(db,writer);
 }
 writer.remove.run(materialId,version,chapter.id);
 const chapterTitle=short(chapter.title);
 for(const paragraph of chapter.paragraphs||[]){
  if(paragraph.role==='document-instruction'||!Number.isSafeInteger(paragraph.index)||paragraph.index<0)continue;
  for(const figure of paragraph.figures||[]){
   if(!HASH.test(figure.assetId||'')||!/^data:image\/(?:png|jpeg|webp|gif);base64,/.test(figure.src||''))continue;
   const kind=figure.src.startsWith('data:image/gif;')?'animation':'image';
   const id=kind+':'+D.hash([materialId,version,chapter.id,paragraph.index,figure.assetId]);
   const title=short(figure.caption||'原文插图');
   writer.insert.run(id,kind,materialId,version,chapter.id,paragraph.index,figure.assetId,title,chapterTitle,
    normalize(`${title} ${chapterTitle} ${short(paragraph.text,400)}`));
  }
 }
 writer.mark.run(materialId,version,chapter.id);
}

function backfill(service){
 const store=service.store;
 if(indexed.has(store))return Promise.resolve();
 if(jobs.has(store))return jobs.get(store);
 const task=(async()=>{
  const db=service.store.db;
  while(!service.closed){
   const batch=db.prepare(`SELECT s.material_id AS materialId,s.version,s.id FROM document_sections s
    JOIN entities e ON e.collection='materials' AND e.id=s.material_id AND json_extract(e.json,'$.version')=s.version
    WHERE NOT EXISTS (SELECT 1 FROM visual_indexed_chapters i WHERE i.material_id=s.material_id AND i.version=s.version AND i.chapter_id=s.id)
    ORDER BY s.rowid LIMIT 8`).all();
   if(!batch.length){indexed.add(store);break;}
   for(const row of batch){
    const chapter=service.store.getSection(row.materialId,row.version,row.id);
    if(chapter)indexSection(db,row.materialId,row.version,chapter);
   }
   await yieldSearch();
  }
 })().finally(()=>jobs.delete(store));
 jobs.set(store,task);
 return task;
}

function posterPath(service,demoId){
 if(!HASH.test(demoId||''))D.fail('VALIDATION','演示预览编号无效。');
 return path.join(service.directory,'search-media-posters',demoId+'.png');
}

function validPoster(bytes){
 return Buffer.isBuffer(bytes)&&bytes.length>=33&&bytes.length<=MAX_POSTER&&bytes.subarray(0,8).equals(PNG)&&
  bytes.toString('ascii',12,16)==='IHDR'&&!bytes.includes(APNG)&&boundedDimensions(bytes.readUInt32BE(16),bytes.readUInt32BE(20),4096);
}

function boundedDimensions(width,height,max=8192){return width>0&&height>0&&width<=max&&height<=max&&width*height<=24_000_000;}
function gifHeader(bytes){return ['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6));}
function imageDimensions(bytes,type){
 if(type==='png'&&bytes.length>=33&&bytes.subarray(0,8).equals(PNG)&&bytes.toString('ascii',12,16)==='IHDR')
  return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
 if(type==='gif'&&bytes.length>=13&&gifHeader(bytes))return [bytes.readUInt16LE(6),bytes.readUInt16LE(8)];
 if(type==='jpeg'&&bytes[0]===255&&bytes[1]===216){
  for(let cursor=2;cursor+4<=bytes.length;){
   if(bytes[cursor++]!==255)break;
   while(bytes[cursor]===255)cursor++;
   const marker=bytes[cursor++];
   if(marker===217||marker===218||cursor+2>bytes.length)break;
   const size=bytes.readUInt16BE(cursor);
   if(size<2||cursor+size>bytes.length)break;
   if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&size>=8)
    return [bytes.readUInt16BE(cursor+5),bytes.readUInt16BE(cursor+3)];
   cursor+=size;
  }
 }
 if(type==='webp'&&bytes.length>=30&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
  const codec=bytes.toString('ascii',12,16);
  if(codec==='VP8X')return [bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1];
  if(codec==='VP8L'&&bytes[20]===47){const bits=bytes.readUInt32LE(21);return [(bits&16383)+1,((bits>>>14)&16383)+1];}
  if(codec==='VP8 '&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42)return [bytes.readUInt16LE(26)&16383,bytes.readUInt16LE(28)&16383];
 }
 return [];
}

function decodeImage(src,requiredHash){
 if(typeof src!=='string'||src.length>Math.ceil(MAX_IMAGE/3)*4+32)return null;
 const match=SOURCE.exec(src);
 if(!match)return null;
 const [,type,encoded]=match;
 const bytes=Buffer.from(encoded,'base64');
 if(bytes.length>MAX_IMAGE||bytes.toString('base64')!==encoded||(requiredHash&&D.hash(bytes)!==requiredHash))return null;
 const dimensions=imageDimensions(bytes,type);
 return boundedDimensions(...dimensions)?{type,bytes,dimensions}:null;
}

function staticGif(bytes){
 // Keep the first raster frame and its transparency control. Omit all loop,
 // text, and application extensions so a list thumbnail cannot animate.
 const headerEnd=13+(bytes[10]&128?3*(2**((bytes[10]&7)+1)):0);
 if(headerEnd>=bytes.length)return null;
 const skipBlocks=offset=>{
  while(offset<bytes.length){const length=bytes[offset++];if(!length)return offset;offset+=length;}
  return -1;
 };
 let control;
 for(let offset=headerEnd;offset<bytes.length;){
  const marker=bytes[offset];
  if(marker===33){
   const end=skipBlocks(offset+2);
   if(end<0)return null;
   if(bytes[offset+1]===249&&end-offset===8)control=bytes.subarray(offset,end);
   offset=end;continue;
  }
  if(marker!==44||offset+10>=bytes.length)return null;
  const imageStart=offset+10+(bytes[offset+9]&128?3*(2**((bytes[offset+9]&7)+1)):0);
  if(!boundedDimensions(bytes.readUInt16LE(offset+5),bytes.readUInt16LE(offset+7),4096)||imageStart>=bytes.length)return null;
  const end=skipBlocks(imageStart+1);
  if(end<0||headerEnd+(control?.length||0)+end-offset+1>MAX_THUMBNAIL)return null;
  return Buffer.concat([bytes.subarray(0,headerEnd),...(control?[control]:[]),bytes.subarray(offset,end),Buffer.from([59])]);
 }
 return null;
}

function sourceUrl(type,bytes){return `data:image/${type};base64,${bytes.toString('base64')}`;}

function visualRows(service,state,nodes,topicNames,query,extraTerms=conceptAliases(query)){
 const hasQuery=Boolean(normalize(query));
 const terms=[query,...extraTerms],matches=textMatcher(terms),literalMatch=textMatcher([query]);
 const materials=new Map(state.materials.map(item=>[item.id,item]));
 const byId=new Map(nodes.map(node=>[node.id,node]));
 const byAnchor=new Map();
 const manualDemos=new Map(),manualDemoStatus=new Map(Demos.library(state).map(demo=>[demo.id,demo]));
 const matchingMaterials=new Set(state.materials.filter(item=>matches(`${item.name} ${topicNames[item.topic]??''}`)).map(item=>item.id));
 const querySections=new Set();
 for(const node of nodes){
  if(node.manual&&node.adopted)for(const id of node.content?.demoIds||[]){
   if(!manualDemos.has(id))manualDemos.set(id,[]);
   manualDemos.get(id).push(node);
  }
  if(!node.adopted||node.needsSync)continue;
  const hit=matches([node.title,node.conclusion,node.body].join(' '));
  for(const ref of node.references||[]){
   const materialId=ref.materialId||node.materialId,version=ref.materialVersion||node.materialVersion;
   const key=anchorKey(materialId,version,ref.chapterId,ref.paragraphIndex);
   byAnchor.set(key,node.id);
   if(hit)querySections.add([materialId,version,ref.chapterId].join('\n'));
  }
 }
 const escape=term=>'%'+term.toLowerCase().replace(/[\\%_]/g,'\\$&')+'%';
 const candidates=[...new Set([...terms,...terms.map(normalize)])].map(escape);
 const clause="EXISTS (SELECT 1 FROM json_each(?) t WHERE v.match_text LIKE t.value ESCAPE '\\')";
 const figures=service.store.db.prepare(`SELECT v.* FROM visual_figures v JOIN entities e
  ON e.collection='materials' AND e.id=v.material_id AND json_extract(e.json,'$.version')=v.version
  AND json_extract(e.json,'$.status')='indexed' AND NOT coalesce(json_extract(e.json,'$.needsRebind'),0)
  JOIN document_sections s ON s.material_id=v.material_id AND s.version=v.version AND s.id=v.chapter_id
  WHERE ${clause}
   OR v.material_id IN (SELECT value FROM json_each(?))
   OR (v.material_id||char(10)||v.version||char(10)||v.chapter_id) IN (SELECT value FROM json_each(?))
   OR (? AND EXISTS (SELECT 1 FROM json_each(?) t WHERE s.body LIKE t.value ESCAPE '\\'))
  ORDER BY ${clause} DESC, v.rowid LIMIT 120`).all(JSON.stringify(candidates),JSON.stringify([...matchingMaterials]),JSON.stringify([...querySections]),
   Number(hasQuery),JSON.stringify(candidates),JSON.stringify(candidates));
 const sections=new Map();
 const pictures=figures.flatMap(row=>{
  const material=materials.get(row.material_id),sectionKey=[material.id,row.version,row.chapter_id].join('\n');
  const direct=matches(row.match_text),related=querySections.has(sectionKey);
  let context='';
  if(!direct&&hasQuery){
   if(!sections.has(sectionKey))sections.set(sectionKey,service.store.getSection(material.id,row.version,row.chapter_id));
   const paragraphs=sections.get(sectionKey)?.paragraphs||[];
   const figureIndex=paragraphs.findIndex(item=>item.index===row.paragraph_index);
   if(figureIndex>=0){
    const nearby=[-1,1,-2,2].map(distance=>paragraphs[figureIndex+distance]).find(p=>
     p&&p.role!=='document-instruction'&&!p.figures?.length&&matches(p.text));
    if(nearby)context=short(nearby.displayText||nearby.text,190);
   }
  }
  if(!direct&&!context&&!related&&!matchingMaterials.has(material.id))return [];
  const nodeId=byAnchor.get(anchorKey(material.id,row.version,row.chapter_id,row.paragraph_index));
  return [{rank:literalMatch(row.match_text)?4:context?3:direct?2:1,key:material.id+'\n'+row.asset_id,
   item:{id:row.id,kind:row.kind,title:row.caption,caption:row.caption,materialId:material.id,materialName:material.name,
   topic:material.topic,topicName:topicNames[material.topic],chapterId:row.chapter_id,chapterTitle:row.chapter_title,
   paragraphIndex:row.paragraph_index,version:row.version,current:true,hasThumbnail:true,
   ...(context&&{matchContext:context}),...(nodeId?{nodeId}:{chapterRelated:related})}}];
 });
 const demos=(state.galaxy?.interactiveDemos||[]).flatMap(demo=>{
  if(!HASH.test(demo.id))return [];
  const options=demo.bindings.flatMap(binding=>{
   const material=materials.get(binding.materialId);
   if(!material||material.status==='archived')return [];
   const bound=Demos.bindingNodes(binding,byId);
   const currentNodes=bound.filter(node=>Demos.currentBindingNode(binding,node));
   const candidate=bound.find(node=>matches(`${node.title} ${node.conclusion}`));
   const linkIssue=Demos.bindingIssue(material,binding,bound),current=!linkIssue;
   const anchor=binding.anchors.find(item=>material.chapters.some(chapter=>chapter.id===item.chapterId))||binding.anchors[0];
   const chapter=material.chapters.find(ch=>ch.id===anchor?.chapterId);
   const hit=matches(`${demo.title} ${demo.sourceName} ${material.name} ${chapter?.title??''} ${topicNames[material.topic]??''}`);
   if(!hit&&!candidate)return [];
   const node=(candidate&&currentNodes.includes(candidate)?candidate:currentNodes[0])||candidate||bound[0];
   return [{material,current,linkIssue,anchor,chapter,node,score:Number(current)*2+Number(!!candidate)}];
  }).sort((left,right)=>right.score-left.score);
  const authors=manualDemos.get(demo.id)||[];
  const matchingPoint=authors.find(node=>matches([node.title,node.conclusion,node.body].join(' ')));
  const manualPoint=matchingPoint||(!options.length&&authors.find(node=>matches([demo.title,demo.sourceName,topicNames[node.topic]].join(' '))));
  if(manualPoint){
   const current=manualDemoStatus.get(demo.id)?.current===true;
   return [{id:'demo:'+demo.id,demoId:demo.id,kind:'demo',title:demo.title,
    materialId:manualPoint.materialId,nodeId:manualPoint.id,topic:manualPoint.topic,topicName:topicNames[manualPoint.topic],
    chapterTitle:manualPoint.title,chapterId:'',current,hasThumbnail:current&&existsSync(posterPath(service,demo.id))}];
  }
  const best=options[0];
  if(!best)return [];
  const {material,current,linkIssue,anchor,chapter,node}=best;
  return [{id:'demo:'+demo.id,demoId:demo.id,kind:'demo',title:demo.title,materialId:material.id,materialName:material.name,
   topic:material.topic,topicName:topicNames[material.topic],chapterId:chapter?.id??anchor?.chapterId??'',
   chapterTitle:chapter?.title??'',paragraphIndex:anchor?.paragraphIndex??null,version:material.version,current,
   hasThumbnail:current&&existsSync(posterPath(service,demo.id)),...(linkIssue&&{linkIssue}),...(node&&{nodeId:node.id})}];
 });
 const seen=new Set();
 const visuals=pictures.sort((a,b)=>b.rank-a.rank).filter(({key})=>{
  if(seen.has(key))return false;
  seen.add(key);return true;
 }).map(({item})=>item);
 if(extraTerms.length){
  const named=demos.filter(item=>matches(item.title)),related=demos.filter(item=>!matches(item.title));
  return [...named,...visuals,...related].slice(0,60);
 }
 return [...demos,...visuals].slice(0,60);
}

function currentFigure(service,id){
 return service.store.db.prepare(`SELECT v.* FROM visual_figures v JOIN entities e
  ON e.collection='materials' AND e.id=v.material_id AND json_extract(e.json,'$.version')=v.version
  AND json_extract(e.json,'$.status')='indexed' AND NOT coalesce(json_extract(e.json,'$.needsRebind'),0)
  WHERE v.id=?`).get(id);
}

function figureSource(service,row){
 const chapter=service.store.getSection(row.material_id,row.version,row.chapter_id);
 const paragraph=chapter?.paragraphs.find(item=>item.index===row.paragraph_index);
 const figure=paragraph?.figures?.find(item=>item.assetId===row.asset_id);
 return figure?decodeImage(figure.src,row.asset_id):null;
}

async function thumbnail(service,asset){
 if(asset.type==='gif'){
  const staticBytes=staticGif(asset.bytes);
  return staticBytes?sourceUrl('gif',staticBytes):null;
 }
 if(asset.bytes.length<=MAX_THUMBNAIL&&Math.max(...asset.dimensions)<=680&&asset.type!=='webp'&&
  (asset.type!=='png'||!asset.bytes.includes(APNG)))return sourceUrl(asset.type,asset.bytes);
 if(typeof service.io?.createAssistantThumbnail!=='function')return null;
 const result=await service.io.createAssistantThumbnail(asset.bytes,{maxSize:560,maxBytes:MAX_THUMBNAIL});
 const decoded=decodeImage(result?.dataUrl);
 return decoded&&decoded.type!=='gif'&&decoded.bytes.length<=MAX_THUMBNAIL?result.dataUrl:null;
}

function ensureCanRead(service){require('./closed-round.cjs').enforce(service.store.readRound(),'search.media.preview',{});}

function currentDemo(service,key){
 const row=service.store.db.prepare(`SELECT json_extract(value,'$.bindings') AS bindings,json_extract(value,'$.manual') AS manual FROM state_meta,
  json_each(state_meta.json,'$.galaxy.interactiveDemos') WHERE state_meta.id=1 AND json_extract(value,'$.id')=?`).get(key);
 return !!row&&(row.manual===1||JSON.parse(row.bindings).some(binding=>{
  const item=service.store.db.prepare("SELECT json FROM entities WHERE collection='materials' AND id=?").get(binding.materialId);
  return item&&!Demos.bindingIssue(JSON.parse(item.json),binding);
 }));
}

async function preview(service,input){
 const match=typeof input.id==='string'&&ID.exec(input.id);
 if(!match)D.fail('VALIDATION','搜索预览编号无效。');
 const [,kind,key]=match,playable=input.playable===true;
 if(kind==='demo'){
  if(!currentDemo(service,key))return {current:false};
  let raw;
  try{raw=await readStable(posterPath(service,key),{maxBytes:MAX_POSTER,rootReal:await fs.realpath(service.directory)});}catch{}
  let poster;
  if(validPoster(raw)){
   const decoded=decodeImage(sourceUrl('png',raw));
   poster=raw.length<=MAX_THUMBNAIL?sourceUrl('png',raw):await thumbnail(service,decoded);
  }
  ensureCanRead(service);
  if(!currentDemo(service,key))return {current:false};
  return {current:true,...(poster&&{thumbnail:poster}),...(playable&&{mediaUrl:'zhifu-demo://content/'+key})};
 }
 const row=currentFigure(service,input.id);
 if(!row)return {current:false};
 let cache=thumbnails.get(service);
 if(!cache){cache=new Map();thumbnails.set(service,cache);}
 let poster=cache.get(input.id);
 if(!playable&&poster!==undefined)return {current:true,...(poster&&{thumbnail:poster})};
 const asset=figureSource(service,row);
 if(!asset)return {current:false};
 if(poster===undefined){
  poster=await thumbnail(service,asset);
  if(cache.size>=32)cache.delete(cache.keys().next().value);
  cache.set(input.id,poster);
 }
 ensureCanRead(service);
 if(!currentFigure(service,input.id))return {current:false};
 return {current:true,...(poster&&{thumbnail:poster}),...(playable&&{mediaUrl:sourceUrl(asset.type,asset.bytes)})};
}

module.exports={installIndex,indexSection,backfill,visualRows,preview,posterPath,validPoster,conceptAliases,textMatcher};
