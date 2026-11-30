'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),D=require('./domain.cjs'),Files=require('../adapters/assistant-attachment-files.cjs'),Extract=require('../adapters/assistant-attachment-extract.cjs');
const LIMITS={files:24,totalBytes:64*1024*1024,registry:400,registryBytes:512*1024*1024,entries:2000,depth:8,characters:12000,paragraph:1600,images:24,imageBytes:24*1024*1024};
const CITATION_RULE='附件依据仅引用本轮attachments.paragraphs[].id（文字段落）或attachments.images[].id（实际发送图片）；写入attachmentCitations字符串数组，未引用时返回空数组，不混入资料库citations段号，也不引用未列出的图片。';
function validateCitations(context,value){const citations=value??[],allowed=new Set([...(context?.paragraphs||[]),...(context?.images||[])].map(item=>item.id));if(!Array.isArray(citations)||citations.length>30||citations.some(id=>typeof id!=='string'||!allowed.has(id)))D.fail('MODEL_SCHEMA','回答引用了本轮未发送的附件段落或图片');return [...new Set(citations)];}
const ID=/^attachment-[a-f0-9-]{36}$/,HASH=/^[a-f0-9]{64}$/,KEYS=new Set(['id','version','name','extension','mime','kind','size','cacheBytes','sourceHash','extractionHash','createdAt','status','needsRebind','snapshotFile','extractedFile','paragraphCount','imageCount','textCharacters','truncated','warning','width','height']);
const nameFor=file=>path.basename(file).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,200)||'附件';
function validateIds(ids){if(ids===undefined)return [];if(!Array.isArray(ids)||ids.length>LIMITS.files||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!ID.test(id)))D.fail('VALIDATION','附件引用无效，最多选择24个不同附件。');return ids;}
function publicMetadata(item){return Object.fromEntries(['id','name','extension','mime','kind','size','sourceHash','createdAt','status','paragraphCount','imageCount','textCharacters','truncated','warning','width','height'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]]).concat(item.kind==='image'?[['requiresVision',true]]:[]));}
function portableMetadata(item){return {...publicMetadata(item),version:1,extractionHash:item.extractionHash,status:'unavailable',needsRebind:true};}
function validateStored(state,{portable=false}={}){
 const items=state.assistantAttachments;if(items===undefined)return;if(!Array.isArray(items)||items.length>LIMITS.registry||new Set(items.map(x=>x?.id)).size!==items.length)D.fail('INTEGRITY','附件目录无效。');
 let total=0;for(const item of items){
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(key=>!KEYS.has(key)&&key!=='requiresVision')||!ID.test(item.id)||item.version!==1||typeof item.name!=='string'||!item.name.trim()||item.name.length>200||/[\\/\u0000-\u001f\u007f]/.test(item.name)||!Object.hasOwn(Extract.FORMATS,item.extension)||item.mime!==Extract.FORMATS[item.extension]||item.kind!==(item.mime.startsWith('image/')?'image':'document')||!Number.isSafeInteger(item.size)||item.size<1||item.size>(item.kind==='image'?Extract.LIMITS.imageBytes:Extract.LIMITS.fileBytes)||!HASH.test(item.sourceHash)||!HASH.test(item.extractionHash)||typeof item.createdAt!=='string'||!Number.isFinite(Date.parse(item.createdAt))||!['ready','unavailable'].includes(item.status))D.fail('INTEGRITY','附件元数据无效。');
  if(item.cacheBytes!==undefined&&(!Number.isSafeInteger(item.cacheBytes)||item.cacheBytes<item.size||item.cacheBytes>Extract.LIMITS.fileBytes+Extract.LIMITS.extractedBytes))D.fail('INTEGRITY','附件缓存容量无效。');if(item.status==='ready')total+=item.cacheBytes||item.size;for(const key of ['paragraphCount','imageCount','textCharacters'])if(!Number.isSafeInteger(item[key])||item[key]<0)D.fail('INTEGRITY','附件提取计数无效。');
  if(item.paragraphCount>Extract.LIMITS.paragraphs||item.imageCount>Extract.LIMITS.embeddedImages||item.textCharacters>Extract.LIMITS.textCharacters||item.truncated!==undefined&&typeof item.truncated!=='boolean'||item.warning!==undefined&&(typeof item.warning!=='string'||item.warning.length>1200)||item.needsRebind!==undefined&&typeof item.needsRebind!=='boolean'||item.requiresVision!==undefined&&(typeof item.requiresVision!=='boolean'||item.requiresVision!==(item.kind==='image'))||['width','height'].some(key=>item[key]!==undefined&&(!Number.isSafeInteger(item[key])||item[key]<1||item[key]>Extract.LIMITS.side)))D.fail('INTEGRITY','附件内容范围无效。');
  if(portable){if(item.status!=='unavailable'||item.needsRebind!==true||item.snapshotFile!==undefined||item.extractedFile!==undefined)D.fail('INTEGRITY','学习包附件不能指定本机缓存路径。');}
  else if(item.status==='ready'&&(item.needsRebind||item.snapshotFile!==item.id+'.'+item.extension||item.extractedFile!==item.id+'.json'))D.fail('INTEGRITY','附件快照引用无效。');
  else if(item.status==='unavailable'&&(item.snapshotFile!==undefined||item.extractedFile!==undefined||item.needsRebind!==true))D.fail('INTEGRITY','失效附件不能引用本机路径。');
 }
 if(total>LIMITS.registryBytes)D.fail('INTEGRITY','附件目录超出总容量限制。');
}
async function cacheRoot(service,{create=false}={}){
 const root=path.resolve(service.directory,'assistant-attachments');if(create)await fs.mkdir(root,{recursive:true,mode:0o700});
 try{const st=await fs.lstat(root);if(st.isSymbolicLink()||!st.isDirectory())D.fail('ATTACHMENT_INTEGRITY','附件缓存目录无效。');const parent=await fs.realpath(service.directory),real=await fs.realpath(root);if(!Files.inside(parent,real)||path.relative(parent,real)!=='assistant-attachments')D.fail('ATTACHMENT_INTEGRITY','附件缓存位置已变化。');}catch(error){if(error.code==='ATTACHMENT_INTEGRITY')throw error;D.fail('ATTACHMENT_UNAVAILABLE','附件快照不在本机，请重新添加文件。');}return root;
}
function safeReason(error){return ({ATTACHMENT_LIMIT:'文件、图片或提取内容超过容量限制',LIMIT:'文档内容超过安全读取限制',ATTACHMENT_FORMAT:'文件格式无效或图片已损坏',DOCUMENT:'文档无法提取，请检查格式或另存为新版Office文件',FILE_CHANGED:'读取期间文件发生变化，请保存后重试',NO_CONTENT:'没有可读取的正文或支持的图片',ATTACHMENT_INTEGRITY:'附件缓存校验未通过'})[error.code]||'文件无法读取或本机保存未完成';}
async function ingest(service,selected,kind){
 const scan=await Files.selection(selected,kind,{maxFiles:LIMITS.files,maxEntries:LIMITS.entries,maxDepth:LIMITS.depth,formats:Object.keys(Extract.FORMATS)});
 return persistSelections(service,scan,kind==='folder'?{folderName:nameFor(selected[0])}:{});
}
async function persistSelections(service,scan,extra={}){
 const skipped=[...scan.skipped],records=[],created=[],registry=service.read().assistantAttachments||[],deadline=Date.now()+60000;let total=0,stored=registry.filter(a=>a.status==='ready').reduce((n,a)=>n+(a.cacheBytes||a.size),0),root;
 try{for(const entry of scan.files){const {filePath,rootReal}=entry,name=entry.name||nameFor(filePath),extension=entry.extension||path.extname(filePath).slice(1).toLowerCase();if(Date.now()>deadline){scan.truncated=true;skipped.push({name,reason:'本批读取达到时间上限，请分批添加剩余文件'});break;}if(!Object.hasOwn(Extract.FORMATS,extension)){skipped.push({name,reason:/^(?:doc|ppt|xls)$/.test(extension)?'旧版Office格式暂不支持，请先另存为docx、pptx或xlsx':'此文件格式暂不支持'});continue;}
   let sourceFile,extractedFile;try{
    const mime=Extract.FORMATS[extension],kind=mime.startsWith('image/')?'image':'document',maxBytes=kind==='image'?Extract.LIMITS.imageBytes:Extract.LIMITS.fileBytes,bytes=entry.bytes||await Files.readStable(filePath,{maxBytes,rootReal});if(!bytes.length)D.fail('NO_CONTENT','文件为空。');if(total+bytes.length>LIMITS.totalBytes){skipped.push({name,reason:'本批附件已达到64MB总量限制'});continue;}total+=bytes.length;
    const sourceHash=D.hash(bytes),same=[...records,...registry].find(a=>a.sourceHash===sourceHash&&a.name===name&&a.extension===extension);if(same?.status==='ready'){let readable=true;try{await load(service,same);}catch{readable=false;}if(readable){if(!records.some(a=>a.id===same.id))records.push(same);continue;}}
    if(!same&&registry.length+records.filter(r=>!registry.some(a=>a.id===r.id)).length>=LIMITS.registry||!same&&stored+bytes.length>LIMITS.registryBytes){skipped.push({name,reason:'本机附件缓存已达到数量或总容量上限'});continue;}
    root||=await cacheRoot(service,{create:true});const attachmentId=same?.id||D.id('attachment');sourceFile=path.join(root,attachmentId+'.'+extension);extractedFile=path.join(root,attachmentId+'.json');
    await require('../adapters/backup.cjs').atomicWrite(sourceFile,bytes);created.push(sourceFile);const document=await Extract.extract(sourceFile,bytes,extension,{validateImage:service.io?.validateAssistantImage}),encoded=Buffer.from(JSON.stringify(document));if(encoded.length>Extract.LIMITS.extractedBytes)D.fail('ATTACHMENT_LIMIT','附件提取快照过大。');const cacheBytes=bytes.length+encoded.length,previousBytes=same?.status==='ready'?(same.cacheBytes||same.size):0;if(stored-previousBytes+cacheBytes>LIMITS.registryBytes)D.fail('ATTACHMENT_LIMIT','本机附件缓存总容量已满。');await require('../adapters/backup.cjs').atomicWrite(extractedFile,encoded);created.push(extractedFile);
    const item={id:attachmentId,version:1,name,extension,mime,kind,size:bytes.length,cacheBytes,sourceHash,extractionHash:D.hash(encoded),createdAt:same?.createdAt||D.now(),status:'ready',snapshotFile:path.basename(sourceFile),extractedFile:path.basename(extractedFile),paragraphCount:document.paragraphs.length,imageCount:document.images.length,textCharacters:document.textCharacters,truncated:!!document.truncated,...(document.warnings.length?{warning:document.warnings.join('；').slice(0,1200)}:{}),...(kind==='image'?{width:document.images[0].width,height:document.images[0].height}:{})};records.push(item);stored=stored-previousBytes+cacheBytes;
   }catch(error){for(const file of [sourceFile,extractedFile].filter(Boolean))await fs.unlink(file).catch(()=>{});skipped.push({name,reason:safeReason(error)});}
  }
  if(records.some(r=>!registry.some(a=>a.id===r.id&&D.hash(a)===D.hash(r))))service.tx('assistant.attachments.pick',state=>{state.assistantAttachments||=[];for(const item of records){const at=state.assistantAttachments.findIndex(a=>a.id===item.id);if(at>=0)state.assistantAttachments[at]=item;else state.assistantAttachments.push(item);}validateStored(state);return {ids:records.map(r=>r.id)};});
 }catch(error){for(const file of created)await fs.unlink(file).catch(()=>{});throw error;}
 return {attachments:records.map(publicMetadata),skipped:skipped.slice(0,100),truncated:scan.truncated||skipped.length>100,...extra};
}
async function load(service,item){
 if(!item||item.status!=='ready'||item.needsRebind)D.fail('ATTACHMENT_UNAVAILABLE','附件快照不在本机，请重新添加文件。');validateStored({assistantAttachments:[item]});
 const root=await cacheRoot(service);let bytes,encoded;try{bytes=await Files.readStable(path.join(root,item.snapshotFile),{maxBytes:Extract.LIMITS.fileBytes,rootReal:await fs.realpath(root)});encoded=await Files.readStable(path.join(root,item.extractedFile),{maxBytes:Extract.LIMITS.extractedBytes,rootReal:await fs.realpath(root)});}catch{D.fail('ATTACHMENT_UNAVAILABLE','“'+item.name+'”的本机快照不可用，请重新添加文件。');}
 if(bytes.length!==item.size||D.hash(bytes)!==item.sourceHash||D.hash(encoded)!==item.extractionHash)D.fail('ATTACHMENT_INTEGRITY','“'+item.name+'”的附件快照校验失败，请重新添加。');let document;try{document=D.safeJSON(encoded.toString('utf8'));}catch{D.fail('ATTACHMENT_INTEGRITY','附件提取快照无效。');}
 if(document.schemaVersion!==1||document.sourceHash!==item.sourceHash||!Array.isArray(document.paragraphs)||!Array.isArray(document.images)||document.paragraphs.length!==item.paragraphCount||document.images.length!==item.imageCount)D.fail('ATTACHMENT_INTEGRITY','附件提取快照与目录不一致。');return {document,bytes};
}
function tokens(query){return require('./assistant-retrieval.cjs').terms(query).map(t=>t.text);}
const score=(text,terms)=>terms.reduce((n,t)=>n+(String(text).normalize('NFKC').toLowerCase().includes(t)?t.length:0),0);
function piece(text,terms){if(text.length<=LIMITS.paragraph)return {text,excerpted:false};const lower=text.normalize('NFKC').toLowerCase(),hit=terms.map(t=>lower.indexOf(t)).find(n=>n>=0),start=Math.max(0,(hit||0)-220);return {text:text.slice(start,start+LIMITS.paragraph),excerpted:true};}
async function resolve(service,ids,{query=''}={}){
 ids=validateIds(ids);if(typeof query!=='string'||query.length>8000)D.fail('VALIDATION','附件检索问题过长。');const state=service.read(),metadata=[],bindings=[],warnings=[],candidates=[],imageCandidates=[],terms=tokens(query);let truncated=false;
 for(const attachmentId of ids){const item=state.assistantAttachments?.find(a=>a.id===attachmentId);if(!item)D.fail('ATTACHMENT_UNAVAILABLE','附件引用已失效，请重新添加。');const {document}=await load(service,item);metadata.push(publicMetadata(item));bindings.push({attachmentId:item.id,sourceHash:item.sourceHash,extractionHash:item.extractionHash});for(const message of document.warnings)warnings.push({attachmentId:item.id,name:item.name,message});truncated||=document.truncated;
  const ranked=document.paragraphs.map(p=>({p,rank:score(p.text+' '+p.unit,terms)})).sort((a,b)=>b.rank-a.rank||a.p.localIndex-b.p.localIndex),hits=terms.length?ranked.filter(x=>x.rank>0):ranked;const chosen=hits.length?hits:ranked.slice(0,2),used=new Set();for(const {p,rank} of chosen)for(const i of [p.localIndex,p.localIndex-1,p.localIndex+1]){if(used.has(i)||!document.paragraphs[i])continue;used.add(i);candidates.push({item,p:document.paragraphs[i],rank:rank+(i===p.localIndex?1:0)});}
  for(const image of document.images)imageCandidates.push({item,image,rank:score(image.caption+' '+image.unit,terms)+(item.kind==='image'?100:0)});
  if(chosen.length<document.paragraphs.length||document.paragraphs.some(p=>p.text.length>LIMITS.paragraph))truncated=true;
 }
 candidates.sort((a,b)=>b.rank-a.rank||ids.indexOf(a.item.id)-ids.indexOf(b.item.id)||a.p.localIndex-b.p.localIndex);const first=metadata.map(m=>candidates.find(c=>c.item.id===m.id)).filter(Boolean),ordered=[...first,...candidates],seedBudget=Math.floor(LIMITS.characters/Math.max(1,first.length)),paragraphs=[],used=new Set();let size=0;
 for(const c of ordered){const key=c.item.id+':'+c.p.localIndex;if(used.has(key))continue;const part=piece(c.p.text,terms);if(first.includes(c)&&part.text.length>seedBudget){part.text=part.text.slice(0,seedBudget);part.excerpted=true;truncated=true;}if(size+part.text.length>LIMITS.characters){truncated=true;continue;}used.add(key);size+=part.text.length;paragraphs.push({id:'attachment:'+c.item.id+':p:'+c.p.localIndex,index:paragraphs.length,attachmentId:c.item.id,name:c.item.name,unit:c.p.unit,sourceIndex:c.p.sourceIndex,text:part.text,excerpted:part.excerpted});}
 const direct=imageCandidates.filter(c=>c.item.kind==='image');if(direct.length>LIMITS.images||direct.reduce((n,c)=>n+Buffer.byteLength(c.image.base64,'base64'),0)>LIMITS.imageBytes)D.fail('ATTACHMENT_LIMIT','所选图片合计超过24张或24MB，请减少后再发送。');
 const images=[];let imageBytes=0;for(const c of imageCandidates.sort((a,b)=>Number(b.item.kind==='image')-Number(a.item.kind==='image')||b.rank-a.rank)){const count=Buffer.byteLength(c.image.base64,'base64');if(images.length>=LIMITS.images||imageBytes+count>LIMITS.imageBytes){truncated=true;continue;}imageBytes+=count;images.push({id:'attachment:'+c.item.id+':i:'+c.image.localIndex,attachmentId:c.item.id,name:c.item.name,caption:c.image.caption,unit:c.image.unit,mime:c.image.mime,base64:c.image.base64});}
 if(images.length<imageCandidates.length)warnings.push({name:'附件图片',message:'本轮图片超过数量或总大小限制，仅发送已列出的图片，其余图片尚未分析。'});
 if(truncated)warnings.push({name:'附件内容',message:'本轮仅发送与问题相关的有界片段或部分图片，不代表已通读全部附件。'});
 const sentImages=images.map(({id,attachmentId,name,caption,unit,mime})=>({id,attachmentId,name,caption,unit,mime}));
 return {metadata,context:{files:metadata,paragraphs,images:sentImages,truncated,warnings},images,bindings};
}
function fresh(service,state,bindings){if(!Array.isArray(bindings))D.fail('ATTACHMENT_INTEGRITY','附件来源戳无效。');validateIds(bindings.map(b=>b?.attachmentId));for(const b of bindings){const item=state.assistantAttachments?.find(a=>a.id===b.attachmentId);if(!item||item.status!=='ready'||item.needsRebind||item.sourceHash!==b.sourceHash||item.extractionHash!==b.extractionHash)D.fail('ATTACHMENT_UNAVAILABLE','附件快照或来源已变化，请重新添加后发送。');validateStored({assistantAttachments:[item]});}return bindings;}
function inputKeys(input,allowed){if(Object.keys(input).some(k=>!allowed.includes(k)))D.fail('VALIDATION','附件只能通过本机选择器和已登记引用访问。');}
function decodedFiles(input){
 if(!Array.isArray(input)||!input.length||input.length>LIMITS.files)D.fail('VALIDATION','每次请添加1至24个文件。');
 let total=0;return input.map(file=>{
  if(!file||typeof file!=='object'||Array.isArray(file)||Object.keys(file).some(k=>!['name','mime','base64'].includes(k))||typeof file.name!=='string'||!file.name.trim()||file.name.length>200||/[<>:"\\/|?*\u0000-\u001f\u007f]/.test(file.name)||/[.\s]$/.test(file.name)||file.name.startsWith('.')||typeof file.base64!=='string'||file.mime!==undefined&&typeof file.mime!=='string')D.fail('VALIDATION','附件文件名或内容无效；不能传入路径。');
  const extension=path.extname(file.name).slice(1).toLowerCase(),mime=Extract.FORMATS[extension];if(!mime)D.fail('ATTACHMENT_FORMAT','仅支持docx、pptx、xlsx、PNG、JPEG或WebP文件。');
  if(file.mime&&!['application/octet-stream',mime].includes(file.mime.toLowerCase()))D.fail('ATTACHMENT_FORMAT','文件类型与扩展名不一致。');
  const max=mime.startsWith('image/')?Extract.LIMITS.imageBytes:Extract.LIMITS.fileBytes,encodedLimit=Math.ceil(max/3)*4;
  if(file.base64.length>encodedLimit)D.fail('ATTACHMENT_LIMIT',mime.startsWith('image/')?'单张图片最多8MB。':'单份Office附件最多20MB。');
  if(!file.base64.length||file.base64.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(file.base64))D.fail('ATTACHMENT_FORMAT','附件编码无效，请重新粘贴或拖入。');
  const decodedLength=file.base64.length/4*3-(file.base64.endsWith('==')?2:file.base64.endsWith('=')?1:0);total+=decodedLength;if(decodedLength>max||total>LIMITS.totalBytes)D.fail('ATTACHMENT_LIMIT','附件超过单文件或本批64MB大小限制。');
  const bytes=Buffer.from(file.base64,'base64');if(!bytes.length||bytes.length!==decodedLength||bytes.toString('base64')!==file.base64)D.fail('ATTACHMENT_FORMAT','附件编码无效，请重新添加。');
  // These internal entries carry bytes only. No caller-controlled filesystem
  // destination is accepted; persistSelections assigns its own UUID paths.
  return {name:file.name,extension,bytes};
 });
}
async function queued(service,work){
 const run=async()=>{service.activeWrites=(service.activeWrites||0)+1;try{return await work();}finally{service.activeWrites--;}};
 const pending=(service.attachmentQueue||Promise.resolve()).catch(()=>{}).then(run);service.attachmentQueue=pending;return pending;
}
async function preview(service,id){
 validateIds([id]);const item=service.read().assistantAttachments?.find(a=>a.id===id);if(!item)D.fail('NOT_FOUND','图片附件不存在。');if(item.kind!=='image')D.fail('ATTACHMENT_FORMAT','此附件不是图片。');
 const {bytes}=await load(service,item);if(typeof service.io?.createAssistantThumbnail!=='function')D.fail('DESKTOP_ONLY','此环境暂不能生成图片缩略图。');
 const result=await service.io.createAssistantThumbnail(bytes,{maxSize:256,maxBytes:256*1024}),match=typeof result?.dataUrl==='string'&&/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(result.dataUrl);
 if(!match||match[2].length>Math.ceil(256*1024/3)*4||match[2].length%4!==0)D.fail('ATTACHMENT_FORMAT','图片缩略图生成失败。');const thumb=Buffer.from(match[2],'base64');if(thumb.toString('base64')!==match[2]||thumb.length>256*1024)D.fail('ATTACHMENT_LIMIT','图片缩略图过大。');
 const info=Extract.imageInfo(thumb);if(info.mime!==match[1]||info.width>256||info.height>256||result.width!==info.width||result.height!==info.height)D.fail('ATTACHMENT_FORMAT','图片缩略图尺寸无效。');
 // A preview is an ephemeral reply, never a state/job/public metadata field.
 return {dataUrl:result.dataUrl,width:info.width,height:info.height};
}
function commands(){return {
 'assistant.attachments.ingest':async input=>{inputKeys(input,['files','operationKey']);const files=decodedFiles(input.files);if(files.some(f=>Extract.FORMATS[f.extension].startsWith('image/'))&&typeof this.io?.validateAssistantImage!=='function')D.fail('DESKTOP_ONLY','此环境不能安全解码粘贴图片，请使用桌面应用添加。');return queued(this,()=>persistSelections(this,{files,skipped:[],truncated:false}));},
 'assistant.attachments.preview':async input=>{inputKeys(input,['id','operationKey']);return preview(this,input.id);},
 'assistant.attachments.pick':async input=>{inputKeys(input,['kind','operationKey']);if(!['files','folder'].includes(input.kind))D.fail('VALIDATION','请选择文件或文件夹。');const choose=input.kind==='folder'?this.io.pickAssistantDirectory:this.io.pickAssistantFiles;if(!choose)D.fail('DESKTOP_ONLY','请在桌面应用选择附件。');const value=await choose(),selected=input.kind==='folder'?(value?[value]:[]):value;if(!Array.isArray(selected)||selected.some(p=>typeof p!=='string'))D.fail('VALIDATION','附件选择结果无效。');if(!selected.length)return {attachments:[],skipped:[],cancelled:true,truncated:false};return queued(this,()=>ingest(this,selected,input.kind));},
 'assistant.attachments.read':async input=>{inputKeys(input,['id','operationKey','query']);validateIds([input.id]);const result=await resolve(this,[input.id],{query:input.query||''});return {attachment:result.metadata[0],preview:result.context.paragraphs.slice(0,3).map(p=>({unit:p.unit,text:p.text.slice(0,600)})),imageCount:result.metadata[0].imageCount,truncated:result.context.truncated||result.context.paragraphs.length>3,warnings:result.context.warnings};},
 'assistant.attachments.remove':input=>{inputKeys(input,['id','operationKey']);validateIds([input.id]);if(!(this.read().assistantAttachments||[]).some(a=>a.id===input.id))D.fail('NOT_FOUND','附件引用不存在。');return {id:input.id,retained:true};}
};}
module.exports={LIMITS,CITATION_RULE,validateCitations,validateIds,publicMetadata,portableMetadata,validateStored,resolve,fresh,commands,decodedFiles,preview};
