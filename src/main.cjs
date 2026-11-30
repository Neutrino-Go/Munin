'use strict';
const {app,BrowserWindow,ipcMain,protocol,net,dialog,shell,safeStorage,Notification,Menu,Tray,nativeImage,clipboard}=require('electron');
const path=require('node:path'),fs=require('node:fs/promises'),fsSync=require('node:fs'),{pathToFileURL}=require('node:url');
const {AppService,databaseNames}=require('./core/service.cjs'),{CredentialVault}=require('./adapters/credentials.cjs'),{nextReminder,dateKey}=require('./core/domain.cjs');
const InteractiveDemos=require('./core/interactive-demos.cjs');
const {normalizeKnowledgeIcon}=require('./adapters/knowledge-icon-image.cjs');
const {createPublisher:publishTodayReview}=require('./adapters/lightreminder-feed.cjs');
protocol.registerSchemesAsPrivileged([{scheme:'zhifu',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}},{scheme:'zhifu-asset',privileges:{standard:true,secure:true,supportFetchAPI:true}},{scheme:'zhifu-demo',privileges:{standard:true,secure:true}}]);
const rendererRoot=path.resolve(__dirname,'../renderer');let window,service,dirty=false,forceClose=false,timer,tray;
const windowsIconRoot=path.resolve(__dirname,'../assets');
const windowIcon=process.platform==='win32'?path.join(windowsIconRoot,'windows-app.ico'):path.join(rendererRoot,'assets/app.ico');
const trayIcon=process.platform==='win32'?path.join(windowsIconRoot,'windows-tray.png'):path.join(rendererRoot,'assets/tray.png');
const {productName,displayName,version}=require('../package.json');
const appName=`${productName} ${version}`;
const windowTitle=`${displayName} ${version}`;
const betaQa=process.env.ZHIFU_BETA_QA==='1';
const hidden=betaQa&&process.env.ZHIFU_BETA_HIDDEN==='1';
const demo=process.argv.includes('--demo');
const review=betaQa;
function todayReviewTarget(args){
 if(!args.includes('--today-review'))return null;
 const topics=args.filter(arg=>arg.startsWith('--review-topic='));
 const topic=topics.length===1?topics[0].slice('--review-topic='.length):'';
 return /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(topic)?{name:'home',todayReviewTopic:topic}:{name:'home'};
}
let startupTodayTarget=todayReviewTarget(process.argv);

function resolveExistingPath(target){
 let ancestor=target;
 while(!fsSync.existsSync(ancestor)){
  const parent=path.dirname(ancestor);
  if(parent===ancestor)throw new Error('独立资料库所在驱动器不可用。');
  ancestor=parent;
 }
 return path.join(fsSync.realpathSync.native(ancestor),path.relative(ancestor,target));
}
function inside(parent,child){
 const relative=path.relative(parent.toLowerCase(),child.toLowerCase());
 return relative===''||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep));
}
const executableDirectory=resolveExistingPath(path.dirname(app.getPath('exe')));
function resolveBetaProfile(){
 const requested=process.env.ZHIFU_BETA_PROFILE;
 if(betaQa&&(!requested||!path.isAbsolute(requested)))throw new Error('Beta 验收需要明确指定独立的数据目录。');
 if(!betaQa&&!app.isPackaged)throw new Error(`请使用独立打包的 ${appName} 启动程序。`);
 const localProfile=path.join(executableDirectory,'Beta数据');
 const packagedProfile=demo||fsSync.existsSync(path.join(localProfile,'data'))?localProfile:executableDirectory;
 const profile=resolveExistingPath(betaQa?path.resolve(requested):packagedProfile);
 const legacyPath=path.resolve(app.getPath('appData'),'知复');
 let legacyDirectory;
 try{
  legacyDirectory=resolveExistingPath(legacyPath);
 }catch(error){
  // An inaccessible legacy directory should not prevent an ordinary portable launch.
  // Explicit profiles and redirected profile directories still require the full check.
  if(betaQa||path.relative(packagedProfile,profile)!==''||!['EACCES','EPERM'].includes(error.code))throw error;
  legacyDirectory=path.join(resolveExistingPath(path.dirname(legacyPath)),path.basename(legacyPath));
 }
 if([legacyDirectory,legacyPath].some(legacy=>inside(legacy,profile)||inside(profile,legacy))){
  throw new Error('动态版数据目录与旧版资料库重叠，已停止启动。');
 }
 return profile;
}
const profile=resolveBetaProfile();
function ownedPath(...parts){
 const resolved=resolveExistingPath(path.join(profile,...parts));
 if(!inside(profile,resolved))throw new Error('数据子目录必须留在独立资料库内。');
 return resolved;
}
const library=demo?'demo':'data';
const dataDirectory=ownedPath(library),browserData=ownedPath('chromium'),logs=ownedPath('logs');
for(const name of databaseNames)for(const suffix of ['','-wal','-shm','-journal'])ownedPath(library,name+suffix);
for(const directory of [profile,browserData])fsSync.mkdirSync(directory,{recursive:true});
app.setName(appName);
app.setAppUserModelId('local.zhifu.beta.galaxy');
app.setPath('userData',profile);
app.setPath('sessionData',browserData);
app.setAppLogsPath(logs);
function diagnostic(event){if(betaQa&&process.env.ZHIFU_BETA_DIAGNOSTICS==='1'){fsSync.appendFileSync(path.join(profile,'startup.log'),new Date().toISOString()+' '+event+'\n');}}
diagnostic('boot');
const ownsInstance=app.requestSingleInstanceLock({beta:true,demo});diagnostic('instance-lock '+ownsInstance);
if(!ownsInstance){app.quit();}else{
 app.on('second-instance',(_event,args)=>{
  const today=todayReviewTarget(args);
  if(!window||window.isDestroyed()){if(today)startupTodayTarget=today;return;}
  if(!hidden){if(window.isMinimized())window.restore();window.show();window.focus();}
  if(today){
   const showToday=()=>{if(!window.isDestroyed())window.webContents.send('zhifu:navigate',today);};
   if(window.webContents.isLoadingMainFrame())window.webContents.once('did-finish-load',showToday);else showToday();
  }
 });
 app.whenReady().then(async()=>{
  diagnostic('ready');await fs.mkdir(dataDirectory,{recursive:true});
  const io={
   copyText:async text=>clipboard.writeText(text),
   pickFiles:async({single=false}={})=>{const r=await dialog.showOpenDialog(window,{title:'选择学习资料',properties:single?['openFile']:['openFile','multiSelections'],filters:[{name:'学习资料',extensions:['docx','doc','pptx','ppt','xlsx','xls','html','htm','txt','md','pdf']},{name:'所有文件',extensions:['*']}]});return r.canceled?[]:r.filePaths;},
   pickDirectory:async({title='选择资料根目录',defaultPath}={})=>{const r=await dialog.showOpenDialog(window,{title,defaultPath,properties:['openDirectory',...(defaultPath?['createDirectory']:[])]});return r.canceled?null:r.filePaths[0];},
   pickAssistantFiles:async()=>{const r=await dialog.showOpenDialog(window,{title:'添加参考附件',properties:['openFile','multiSelections'],filters:[{name:'图片与Office附件',extensions:['docx','pptx','xlsx','png','jpg','jpeg','webp']},{name:'所有文件',extensions:['*']}]});return r.canceled?[]:r.filePaths;},
   pickAssistantDirectory:async()=>{const r=await dialog.showOpenDialog(window,{title:'给学习助手添加文件夹',properties:['openDirectory']});return r.canceled?null:r.filePaths[0];},
   pickInteractiveDemo:async()=>{const r=await dialog.showOpenDialog(window,{title:'选择交互演示',properties:['openFile'],filters:[{name:'单页 HTML 交互演示',extensions:['html','htm']}]});return r.canceled?null:r.filePaths[0];},
   validateAssistantImage:async bytes=>{const image=nativeImage.createFromBuffer(bytes);return image.isEmpty()?null:image.getSize();},
   normalizeKnowledgeIcon:bytes=>normalizeKnowledgeIcon(nativeImage,bytes),
   createAssistantThumbnail:async(bytes,{maxSize=256,maxBytes=262144}={})=>{const original=nativeImage.createFromBuffer(bytes);if(original.isEmpty())return null;const {width,height}=original.getSize(),scale=Math.min(1,maxSize/Math.max(width,height));let image=original.resize({width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale)),quality:'good'}),encoded=image.toPNG(),mime='image/png';if(encoded.length>maxBytes){encoded=image.toJPEG(78);mime='image/jpeg';}if(encoded.length>maxBytes)return null;return {dataUrl:'data:'+mime+';base64,'+encoded.toString('base64'),...image.getSize()};},
   pickJSON:async()=>{const r=await dialog.showOpenDialog(window,{title:'选择学习数据文件',properties:['openFile'],filters:[{name:'JSON学习数据',extensions:['json']}]});return r.canceled?null:r.filePaths[0];},
   pickPackage:async()=>{const r=await dialog.showOpenDialog(window,{title:'选择 Munin 学习包',properties:['openFile'],filters:[{name:'Munin 学习包与旧版数据',extensions:['muninpack','json']}]});return r.canceled?null:r.filePaths[0];},
   pickImage:async({kind='cover'}={})=>{
    const icon=kind==='icon';
    const r=await dialog.showOpenDialog(window,{
     title:icon?'选择知识图标':'选择候选封面',properties:['openFile'],
     filters:[icon?{name:'位图图标',extensions:['png','jpg','jpeg']}:{name:'位图封面',extensions:['png','jpg','jpeg','webp']}]
    });
    return r.canceled?null:r.filePaths[0];
   },
   saveFile:async({name,extensions})=>{const r=await dialog.showSaveDialog(window,{defaultPath:name,filters:[{name:displayName+' 文件',extensions}]});return r.canceled?null:r.filePath;},
   openPath:async file=>shell.openPath(file),
   notify:async({title,body,route})=>{if(!Notification.isSupported())throw Error('当前平台不支持系统通知');const notification=new Notification({title,body,silent:false});notification.on('click',()=>{window?.show();window?.focus();window?.webContents.send('zhifu:navigate',route);});notification.show();}
  };
  const compactDocumentPaths=!betaQa&&!demo&&!path.relative(executableDirectory,profile);
  service=new AppService({directory:dataDirectory,compactDocumentPaths,io,
   vault:new CredentialVault(ownedPath(library,'credentials'),safeStorage),demo,review});
  const lightReminderDirectory=demo?null:review?(process.env.ZHIFU_BETA_LIGHTREMINDER_QA==='1'?ownedPath('qa-lightreminder'):null):path.join(app.getPath('appData'),'LightReminder');
  const refreshToday=lightReminderDirectory?publishTodayReview(service,{directory:lightReminderDirectory}):null;
  const refreshReviewFeed=()=>refreshToday?.().catch(error=>diagnostic('lightreminder-feed '+error.message));
  if(!demo&&!review){const pricing=require('./adapters/pricing.cjs');if(service.read().connections.some(pricing.official))void pricing.warmOfficialCache();}
  diagnostic('store-ready');if(demo)await require('./core/demo.cjs').seedDemo(service);diagnostic('seed-ready');
  protocol.handle('zhifu',request=>{const u=new URL(request.url);if(u.hostname!=='app')return new Response('Not found',{status:404});let decoded;try{decoded=decodeURIComponent(u.pathname);}catch{return new Response('Bad URL',{status:400});}const file=path.resolve(rendererRoot,'.'+(decoded==='/'?'/index.html':decoded));if(!file.startsWith(rendererRoot+path.sep))return new Response('Forbidden',{status:403});return net.fetch(pathToFileURL(file).toString());});
  protocol.handle('zhifu-asset',request=>{
   const url=new URL(request.url),id=url.pathname.slice(1);
   const image=url.hostname==='cover'?service.store.readCover(id):url.hostname==='icon'?service.store.readIconImage(id):null;
   if(!image)return new Response('Not found',{status:404});
   return net.fetch(pathToFileURL(image.filePath).toString());
  });
  protocol.handle('zhifu-demo',request=>InteractiveDemos.response(service,request.url));
  diagnostic('create-window');window=new BrowserWindow({width:betaQa?Math.max(900,Math.min(1920,Number(process.env.ZHIFU_QA_WINDOW_WIDTH)||1480)):1480,height:1020,minWidth:900,minHeight:660,show:false,frame:false,title:windowTitle,icon:windowIcon,backgroundColor:'#f8faff',webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,spellcheck:false,devTools:!app.isPackaged,offscreen:hidden,backgroundThrottling:!hidden}});
  window.on('page-title-updated',event=>event.preventDefault());
  window.webContents.on('will-frame-navigate',event=>{if(!event.isMainFrame&&!InteractiveDemos.demoId(event.url))event.preventDefault();});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));window.webContents.on('will-navigate',(event,url)=>{if(!url.startsWith('zhifu://app/'))event.preventDefault();});window.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  let updateTimer;service.on('change',event=>{clearTimeout(updateTimer);updateTimer=setTimeout(()=>{if(window&&!window.isDestroyed())window.webContents.send('zhifu:change',event);void refreshReviewFeed();},70);});
  function trusted(event){return event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame&&event.senderFrame.url.startsWith('zhifu://app/');}
  const capturingDemoPosters=new Set();
  ipcMain.handle('zhifu:demo-poster',async(event,input)=>{
   if(!trusted(event))return false;
   const {id,rect}=input||{};
   if(typeof id!=='string'||!(/^[0-9a-f]{64}$/).test(id)||!rect||
    !['x','y','width','height'].every(key=>Number.isSafeInteger(rect[key]))||rect.x<0||rect.y<0||
    rect.width<240||rect.height<140||rect.width>1600||rect.height>1200||capturingDemoPosters.has(id))return false;
   const contents=event.sender,demoUrl='zhifu-demo://content/'+id;
   const currentFrame=()=>contents.mainFrame.frames.some(frame=>frame.url===demoUrl);
   let file;
   try{
    const media=require('./core/search-media.cjs');
    file=media.posterPath(service,id);
    if(!file||fsSync.existsSync(file)||!currentFrame()||!InteractiveDemos.response(service,demoUrl).ok)return false;
    const viewport=window.getContentBounds();
    if(rect.x+rect.width>viewport.width||rect.y+rect.height>viewport.height)return false;
    const directory=ownedPath(library,'search-media-posters');
    if(path.relative(path.dirname(file),directory))return false;
    capturingDemoPosters.add(id);
    const image=await contents.capturePage({x:rect.x,y:rect.y,width:rect.width,height:rect.height});
    if(image.isEmpty()||!currentFrame()||!InteractiveDemos.response(service,demoUrl).ok)return false;
    const size=image.getSize();
    let bytes=image.resize({width:Math.min(920,size.width),quality:'good'}).toPNG();
    if(!media.validPoster(bytes))bytes=image.resize({width:Math.min(560,size.width),quality:'good'}).toPNG();
    if(!media.validPoster(bytes))return false;
    await fs.mkdir(directory,{recursive:true});
    if(path.relative(path.dirname(file),await fs.realpath(directory)))return false;
    await fs.writeFile(file,bytes,{flag:'wx'});
    return true;
   }catch{return false;}
   finally{capturingDemoPosters.delete(id);}
  });
  ipcMain.handle('zhifu:command',async(event,{action,input,knownRevision})=>{if(!trusted(event))return {ok:false,error:{code:'ORIGIN',message:'调用来源无效'}};try{return {ok:true,...await service.execute(action,input,knownRevision)};}catch(error){return {ok:false,error:{code:error.code||'INTERNAL',message:error.code?error.message:'操作未完成，请检查文件与数据目录权限。',details:error.details}};}});
  ipcMain.on('zhifu:dirty',(event,value)=>{if(trusted(event))dirty=!!value;});
  ipcMain.handle('zhifu:window',(event,action)=>{if(!trusted(event))return false;if(action==='minimize')window.minimize();else if(action==='maximize')window.isMaximized()?window.unmaximize():window.maximize();else if(action==='close')window.close();else if(action==='force-close'){forceClose=true;window.close();}else if(action==='show-data')shell.openPath(dataDirectory);else if(action==='paste')window.webContents.paste();else if(action==='open-demo'||action==='exit-demo'){if(dirty||service.activeWrites)return false;app.relaunch({args:process.argv.slice(1).filter(x=>x!=='--demo').concat(action==='open-demo'?['--demo']:[])});forceClose=true;app.quit();}return true;});
  window.on('close',event=>{if(service.activeWrites){event.preventDefault();dialog.showMessageBox(window,{type:'info',message:'正在保存文件或恢复数据，请等待操作完成后再关闭。',buttons:['继续等待']});return;}if(dirty&&!forceClose){event.preventDefault();window.webContents.send('zhifu:close-request');}else if(!forceClose&&service.store.readRuntimeSettings().settings.minimizeToTray){event.preventDefault();window.hide();ensureTray();}});
  function ensureTray(){if(tray)return;const icon=nativeImage.createFromPath(trayIcon).resize({width:20,height:20});tray=new Tray(icon);tray.setToolTip(appName);tray.setContextMenu(Menu.buildFromTemplate([{label:`打开${appName}`,click:()=>window.show()},{label:'退出',click:()=>{forceClose=true;window.close();}}]));tray.on('double-click',()=>window.show());}
  Menu.setApplicationMenu(null);if(!hidden)window.once('ready-to-show',()=>window.show());
  const launchQuery=new URLSearchParams();
  if(startupTodayTarget){launchQuery.set('today-review','1');if(startupTodayTarget.todayReviewTopic)launchQuery.set('review-topic',startupTodayTarget.todayReviewTopic);}
  await window.loadURL('zhifu://app/index.html'+(launchQuery.size?'?'+launchQuery:''));diagnostic('page-loaded');
  await refreshReviewFeed();
  let reviewDay=dateKey();
  timer=setInterval(async()=>{if(!service||service.closed)return;const today=dateKey();if(today!==reviewDay){reviewDay=today;if(!window.isDestroyed())window.webContents.send('zhifu:change',{action:'review.dayChanged'});}void refreshReviewFeed();try{await service.autoBackup();const state=service.store.readRuntimeSettings(),time=new Date(),last=state.system.lastReminderCheck?new Date(state.system.lastReminderCheck):new Date(+time-60000);const due=nextReminder(state.settings,last);if(due&&due<=time){const key=dateKey(due)+' '+state.settings.reminderTime;if(state.system.lastReminderKey!==key){if(state.settings.missedReminder==='once'||+time-+due<90000)await io.notify({title:productName+' · 今日复习',body:'按计划开始复习，或调整学习安排。',route:{name:'home'}});service.store.runtime({lastReminderKey:key});}}service.store.runtime({lastReminderCheck:time.toISOString()});}catch(error){if(!service.closed)service.emit('notification-error',{message:error.message});}},30000);
  if(hidden&&process.env.ZHIFU_BETA_SMOKE==='1')app.quit();
 }).catch(async error=>{diagnostic('startup-error '+error.message);dialog.showErrorBox(displayName+' 启动失败',error.message);app.quit();});
 let shutdown=false;app.on('window-all-closed',()=>{diagnostic('all-windows-closed');app.quit();});app.on('before-quit',event=>{if(shutdown)return;event.preventDefault();shutdown=true;clearInterval(timer);forceClose=true;Promise.resolve(service?.close()).catch(error=>diagnostic('close-error '+error.message)).finally(()=>app.quit());});
}
