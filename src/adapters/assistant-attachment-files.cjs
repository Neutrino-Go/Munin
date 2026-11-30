'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{constants}=require('node:fs'),{execFile}=require('node:child_process'),{promisify}=require('node:util'),{fail}=require('../core/domain.cjs');
const run=promisify(execFile),SKIP=new Set(['node_modules','$recycle.bin','system volume information','__pycache__']);
const hiddenName=name=>name.startsWith('.')||name.startsWith('~$')||/^~|\.(?:tmp|temp|bak|part|crdownload)$/i.test(name)||SKIP.has(name.toLowerCase());
const inside=(root,file)=>{const rel=path.relative(root,file);return rel===''||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);};
async function windowsInfo(file,{directory=false,limit=2000}={}){
 const script="$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"+(directory?"$items=@(Get-ChildItem -LiteralPath $env:ZHIFU_ATTACHMENT_PATH -Force | Select-Object -First "+(limit+1)+");":"$items=@(Get-Item -LiteralPath $env:ZHIFU_ATTACHMENT_PATH -Force);")+"$out=@($items|ForEach-Object{@{name=$_.Name;directory=[bool]$_.PSIsContainer;link=[bool]($_.Attributes -band [IO.FileAttributes]::ReparsePoint);hidden=[bool]($_.Attributes -band ([IO.FileAttributes]::Hidden -bor [IO.FileAttributes]::System))}});ConvertTo-Json -InputObject $out -Compress";
 try{const {stdout}=await run('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(script,'utf16le').toString('base64')],{windowsHide:true,timeout:4000,maxBuffer:1024*1024,env:{...process.env,ZHIFU_ATTACHMENT_PATH:file}});const result=JSON.parse(stdout.replace(/^\uFEFF/,'').trim());if(!Array.isArray(result))throw Error('shape');return result;}
 catch{fail('ATTACHMENT_DIRECTORY','无法安全读取隐藏或系统文件属性，本次已跳过该位置。');}
}
async function entries(directory,remaining){
 if(process.platform==='win32')return windowsInfo(directory,{directory:true,limit:remaining});
 const out=[],handle=await fs.opendir(directory);try{for await(const item of handle){out.push({name:item.name,directory:item.isDirectory(),link:item.isSymbolicLink(),hidden:false});if(out.length>remaining)break;}}finally{await handle.close().catch(()=>{});}return out;
}
async function selection(paths,kind,{maxFiles=24,maxEntries=2000,maxDepth=8,maxMilliseconds=20000,formats}={}){
 const files=[],skipped=[],deadline=Date.now()+maxMilliseconds;let visited=0,truncated=false;const addSkip=(name,reason)=>{if(skipped.length<80)skipped.push({name:path.basename(name).slice(0,200),reason});else truncated=true;};
 async function walk(directory,rootReal,depth){
  if(Date.now()>deadline){truncated=true;addSkip(directory,'文件夹扫描达到时间上限，请缩小选择范围');return;}
  if(depth>maxDepth){truncated=true;addSkip(directory,'超过文件夹递归深度限制');return;}
  let items;try{const stat=await fs.lstat(directory);if(stat.isSymbolicLink()||!stat.isDirectory()||!inside(rootReal,await fs.realpath(directory))){addSkip(directory,'已跳过链接或超出所选文件夹的位置');return;}items=await entries(directory,Math.max(0,maxEntries-visited));}catch{addSkip(directory,'文件夹无法读取或属性检查未完成');return;}
  for(const item of items){if(Date.now()>deadline||++visited>maxEntries||files.length>=maxFiles){truncated=true;return;}if(item.link||item.hidden||hiddenName(item.name)){addSkip(item.name,'隐藏、系统、临时文件或链接已跳过');continue;}const filePath=path.join(directory,item.name);if(!inside(rootReal,filePath)){addSkip(item.name,'路径超出所选文件夹');continue;}if(item.directory)await walk(filePath,rootReal,depth+1);else if(formats&&!formats.includes(path.extname(item.name).slice(1).toLowerCase()))addSkip(item.name,/\.(?:doc|ppt|xls)$/i.test(item.name)?'旧版Office格式暂不支持，请先另存为docx、pptx或xlsx':'此文件格式暂不支持');else files.push({filePath,rootReal});}
 }
 if(kind==='folder'){
  if(paths.length!==1)fail('VALIDATION','请选择一个文件夹。');const root=paths[0];let real;try{const st=await fs.lstat(root);if(st.isSymbolicLink()||!st.isDirectory())fail('ATTACHMENT_DIRECTORY','文件夹链接不作为附件来源。');real=await fs.realpath(root);}catch(error){if(error.code==='ATTACHMENT_DIRECTORY')throw error;fail('ATTACHMENT_DIRECTORY','所选文件夹无法读取。');}await walk(root,real,0);
 }else for(const filePath of paths){if(Date.now()>deadline||files.length>=maxFiles){truncated=true;break;}try{const st=await fs.lstat(filePath);if(st.isSymbolicLink()||!st.isFile()||hiddenName(path.basename(filePath))){addSkip(filePath,'隐藏、临时文件、目录或链接已跳过');continue;}if(process.platform==='win32'&&(await windowsInfo(filePath)).some(x=>x.hidden||x.link)){addSkip(filePath,'隐藏、系统文件或链接已跳过');continue;}files.push({filePath});}catch{addSkip(filePath,'文件无法读取或属性检查未完成');}}
 return {files,skipped,truncated};
}
async function readStable(file,{maxBytes,rootReal}={}){
 const before=await fs.lstat(file);if(before.isSymbolicLink()||!before.isFile())fail('ATTACHMENT_FORMAT','不读取链接或非普通文件。');if(before.size>maxBytes)fail('ATTACHMENT_LIMIT','附件超过单文件大小限制。');
 if(rootReal&&!inside(rootReal,await fs.realpath(file)))fail('ATTACHMENT_FORMAT','文件已移出所选目录。');
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{const opened=await handle.stat();if(opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)fail('FILE_CHANGED','读取期间文件发生变化。');const bytes=await handle.readFile(),after=await handle.stat(),pathAfter=await fs.lstat(file);if(bytes.length>maxBytes||before.size!==after.size||before.mtimeMs!==after.mtimeMs||after.dev!==pathAfter.dev||after.ino!==pathAfter.ino||pathAfter.isSymbolicLink())fail('FILE_CHANGED','读取期间文件发生变化。');return bytes;}finally{await handle.close();}
}
module.exports={selection,readStable,inside,hiddenName};
