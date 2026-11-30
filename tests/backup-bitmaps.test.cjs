'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const root=process.env.ZHIFU_STAGE4_ROOT||path.resolve(__dirname,'..');
const D=require(path.join(root,'src/core/domain.cjs')),B=require(path.join(root,'src/adapters/backup.cjs')),M=require(path.join(root,'src/adapters/backup-bitmaps.cjs')),{AppService}=require(path.join(root,'src/core/service.cjs'));
const base=path.resolve(__dirname,'../.local/stage4-backup-tests');
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZkAAAAASUVORK5CYII=','base64');
const image=n=>Buffer.concat([PNG,Buffer.from(String(n))]);
const call=(s,action,input={})=>s.execute(action,input).then(x=>x.result);
async function fixture(t){
 await fs.mkdir(base,{recursive:true});const directory=await fs.mkdtemp(path.join(base,'case-')),assets=path.join(directory,'app-assets');
 for(const file of M.BUILTINS){await fs.mkdir(path.dirname(path.join(assets,file)),{recursive:true});await fs.writeFile(path.join(assets,file),PNG);}
 const app=new AppService({directory,fetchImpl:async()=>{throw Error('No network allowed');}});app.seeding=true;app.backups=new B.BackupService(path.join(directory,'backups'),{assetDirectory:assets});
 app.tx('fixture',s=>{s.knowledge={band:'能带',ald:'沉积'};s.settings.backupMode='manual';});
 t.after(async()=>{await app.close();const relative=path.relative(base,directory);assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));await fs.rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:50});});return app;
}
async function cover(app,{topic='band',bytes=PNG,adopt=false,extension='.png'}={}){
 const id=D.id('cover'),filePath=path.join(app.directory,'covers',id+extension);await B.atomicWrite(filePath,bytes);
 app.tx('fixture.cover',s=>s.covers.push({id,topic,filePath,name:'测试封面'+extension,hash:D.hash(bytes),createdAt:D.now()}));
 if(adopt)await call(app,'cover.adopt',{id});return app.read().covers.find(c=>c.id===id);
}
async function packet(app){const result=await call(app,'backup.create'),meta=app.read().backups.find(b=>b.id===result.id);return {meta,packet:await app.backups.read(meta)};}
function changed(packet,fn){const copy=D.clone(packet);fn(copy.payload);copy.checksum=D.hash(copy.payload);return copy;}

test('备份JSON包含内置封面和领域位图、封面历史和本地图标绑定',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),two=await cover(app,{adopt:true,bytes:image(2)}),candidate=await cover(app,{topic:'ald',bytes:image(3)});
 const iconFile=path.join(app.directory,'本地图标.png'),target={scope:'topic',key:'band'};
 await fs.writeFile(iconFile,PNG);app.io.pickImage=async()=>iconFile;
 const icon=await call(app,'icon.image.import',{target});
 await call(app,'icon.image.adopt',{target,id:icon.id,expectedVersion:0});
 const before=app.read(),{meta,packet:p}=await packet(app),bitmapCount=M.BUILTINS.length+4;
 assert.equal(p.format,'zhifu-backup');assert.equal(p.schemaVersion,D.SCHEMA);assert.equal(p.payload.bitmapAssets.version,2);assert.equal(p.payload.bitmapAssets.files.length,bitmapCount);assert.equal(meta.bitmapCount,bitmapCount);
 assert.deepEqual(p.payload.topicCovers.band,{activeId:two.id,previousId:one.id,version:2});assert.equal(p.payload.covers.length,3);assert(p.payload.covers.some(c=>c.id===candidate.id));
 for(const c of p.payload.covers){assert.match(c.filePath,/^covers\//);assert(!path.isAbsolute(c.filePath));const f=p.payload.bitmapAssets.files.find(f=>f.path===c.filePath);assert.equal(D.hash(Buffer.from(f.data,'base64')),c.hash);}
 const iconRecord=p.payload.iconImages[0];assert.equal(iconRecord.id,icon.id);assert.equal(p.payload.iconImageBindings['topic:band'].activeId,icon.id);
 assert.equal(iconRecord.filePath,`icons/${icon.id}.png`);
 assert.deepEqual(Buffer.from(p.payload.bitmapAssets.files.find(f=>f.path===iconRecord.filePath).data,'base64'),PNG);
 assert(!JSON.stringify(p).includes(app.directory.replace(/\\/g,'\\\\')));assert.deepEqual(app.read().covers,before.covers);
 assert.equal((await call(app,'backup.preview',{id:meta.id})).bitmapCount,bitmapCount);
 const restored=await fixture(t);await restored.applySnapshot(p.payload,{name:'图标保护'});
 const restoredIcon=restored.read().iconImages.find(item=>item.id===icon.id);
 assert.ok(restoredIcon.filePath.startsWith(path.join(restored.directory,'icons')+path.sep));assert.deepEqual(await fs.readFile(restoredIcon.filePath),PNG);
 assert.equal(restored.read().iconImageBindings['topic:band'].activeId,icon.id);
});
test('跨目录还原写回磁盘并重新绑定本库绝对路径；首页协议URL可用且不把base64存进数据库',async t=>{
 const source=await fixture(t),one=await cover(source,{adopt:true}),two=await cover(source,{adopt:true,bytes:image(2)}),{packet:p}=await packet(source),target=await fixture(t);
 const result=await target.applySnapshot(p.payload,{name:'跨目录保护',expectedRevision:target.read().revision});assert(result.restored);
 assert.deepEqual(target.read().topicCovers,p.payload.topicCovers);assert.equal(target.read().covers.length,2);assert.equal(target.read().bitmapAssets,undefined);
 for(const c of target.read().covers){assert(c.filePath.startsWith(path.join(target.directory,'covers')));assert.equal(D.hash(await fs.readFile(c.filePath)),c.hash);assert.equal(target.store.readCover(c.id).filePath,c.filePath);}
 assert.equal(target.publicState().covers.find(c=>c.id===two.id).url,'zhifu-asset://cover/'+two.id);assert(!target.read().covers.some(c=>c.filePath.startsWith(source.directory)));assert.equal(target.read().topicCovers.band.previousId,one.id);
});
test('实际backup.restore可重建已删除封面及默认首页图；缺文件的保护备份有明确warning',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),{meta}=await packet(app),hero=path.join(app.backups.assetDirectory,'topic-heroes/band.png');
 await fs.unlink(one.filePath);await fs.unlink(hero);
 const result=await call(app,'backup.restore',{id:meta.id,expectedRevision:app.read().revision});assert(result.restored);assert.match(result.warning,/2 项.*不可用/);
 assert.equal(app.read().backups[0].missingBitmapCount,2);
 assert.deepEqual(await fs.readFile(hero),PNG);assert.equal(D.hash(await fs.readFile(app.read().covers[0].filePath)),one.hash);assert.equal(app.read().topicCovers.band.activeId,one.id);
});
test('恢复前保护备份包含当时位图和绑定，可再次恢复到恢复前状态',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),{meta}=await packet(app),two=await cover(app,{adopt:true,bytes:image(2)});
 await call(app,'backup.restore',{id:meta.id,expectedRevision:app.read().revision});assert.equal(app.read().topicCovers.band.activeId,one.id);
 const protect=app.read().backups[0];assert.equal(protect.kind,'protection');const protectedPacket=await app.backups.read(protect);assert.equal(protectedPacket.payload.topicCovers.band.activeId,two.id);
 await call(app,'backup.restore',{id:protect.id,expectedRevision:app.read().revision});assert.equal(app.read().topicCovers.band.activeId,two.id);
});
test('内容寻址封面不覆盖当前文件；恢复后再次备份仍用相对路径且能还原',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),{meta}=await packet(app);await call(app,'backup.restore',{id:meta.id,expectedRevision:app.read().revision});
 assert.deepEqual(await fs.readFile(one.filePath),PNG);assert.match(app.read().covers[0].filePath,/restored-/);
 const next=await packet(app);assert.equal(next.packet.payload.covers[0].filePath,'covers/'+one.id+'.png');await call(app,'backup.restore',{id:next.meta.id,expectedRevision:app.read().revision});assert.equal(app.read().topicCovers.band.activeId,one.id);
});
test('PNG/JPEG/WebP沿用封面格式校验并逐字节还原',async t=>{
 const app=await fixture(t),bytes=[PNG,Buffer.from([255,216,255,217]),Buffer.from('RIFF0000WEBP')],extensions=['.png','.jpeg','.webp'];
 for(let i=0;i<bytes.length;i++)await cover(app,{bytes:bytes[i],extension:extensions[i]});const {packet:p}=await packet(app),target=await fixture(t);await target.applySnapshot(p.payload,{name:'格式保护'});
 for(let i=0;i<bytes.length;i++)assert.deepEqual(await fs.readFile(target.read().covers[i].filePath),bytes[i]);
});
test('文件与清单校验均生效，重算外层checksum不能掩盖位图篡改',async t=>{
 const app=await fixture(t),{packet:p}=await packet(app),tampered=D.clone(p);tampered.payload.bitmapAssets.files[0].data=image(9).toString('base64');assert.throws(()=>B.validate(tampered),{code:'BACKUP'});
 const bad=changed(p,s=>{s.bitmapAssets.files[0].hash='0'.repeat(64);});assert.throws(()=>B.validate(bad),{code:'BACKUP_ASSET'});
});
test('版本、重复路径、容量、非规范base64及非位图内容被拒绝',async t=>{
 const app=await fixture(t),{packet:p}=await packet(app);
 const legacy=changed(p,s=>{s.bitmapAssets.version=1;delete s.iconImages;delete s.iconImageBindings;});
 assert.equal(B.validate(legacy).bitmapAssets.version,1);
 const changes=[s=>s.bitmapAssets.version=3,s=>s.bitmapAssets.files.push(s.bitmapAssets.files[0]),s=>s.bitmapAssets.files[0].size=M.LIMITS.fileBytes+1,s=>s.bitmapAssets.files[0].data='!!!',s=>{const f=s.bitmapAssets.files[0],b=Buffer.alloc(PNG.length);f.data=b.toString('base64');f.hash=D.hash(b);}];
 for(const change of changes)assert.throws(()=>B.validate(changed(p,change)),{code:'BACKUP_ASSET'});
});
test('拒绝路径穿越、绝对路径、UNC、文档插图及任意安装文件路径',async t=>{
 const app=await fixture(t),{packet:p}=await packet(app);
 for(const name of ['../secret.png','C:/outside.png','\\\\host\\share\\x.png','assets/../../src/main.cjs','assets/topic-heroes/evil.png','assets/document-images/page.png','material-images/a.png'])assert.throws(()=>B.validate(changed(p,s=>{s.bitmapAssets.files[0].path=name;})),{code:'BACKUP_ASSET'});
});
test('拒绝缺文件引用、跨主题引用以及未登记封面',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),{packet:p}=await packet(app);
 for(const change of [s=>{s.bitmapAssets.files=s.bitmapAssets.files.filter(f=>!f.path.startsWith('covers/'));},s=>{s.topicCovers.ald={activeId:one.id};},s=>{s.covers=[];s.topicCovers={};}])assert.throws(()=>B.validate(changed(p,change)),{code:'BACKUP_ASSET'});
});
test('文档插图及助手附件缓存不在新位图清单内；materials仍只走原有便携元数据',async t=>{
 const app=await fixture(t);await B.atomicWrite(path.join(app.directory,'document-images/private.png'),PNG);await B.atomicWrite(path.join(app.directory,'assistant-attachments/private.png'),PNG);
 const {packet:p}=await packet(app);assert(p.payload.bitmapAssets.files.every(f=>f.path.startsWith('assets/topic-heroes/')||f.path.startsWith('assets/domains/')));
 assert.equal(p.payload.materials.length,0);assert(!JSON.stringify(p.payload.bitmapAssets).includes('private.png'));
 const old=B.pack(app.read());assert.equal(old.payload.bitmapAssets,undefined);assert.deepEqual(old.payload.covers,[]);assert.deepEqual(old.payload.topicCovers,{});
});
test('不完整备份标记缺失或变化，在保留数量内保住最近的完整备份',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true});
 await call(app,'settings.save',{patch:{backupRetention:2},expectedVersion:1});
 const {meta:complete}=await packet(app);
 await fs.writeFile(one.filePath,image(8));
 const changed=await call(app,'backup.create');assert.match(changed.warning,/1 项.*缺失或已变化/);
 assert.equal((await call(app,'backup.preview',{id:changed.id})).missingBitmapCount,1);
 await fs.unlink(one.filePath);
 const missing=await call(app,'backup.create');assert.match(missing.warning,/1 项.*缺失或已变化/);
 assert.equal((await call(app,'backup.preview',{id:missing.id})).missingBitmapCount,1);
 assert.deepEqual(app.read().backups.map(item=>item.id),[missing.id,complete.id]);
 await assert.rejects(fs.access(path.join(app.backups.directory,`${changed.id}.json`)),{code:'ENOENT'});
 const restored=await call(app,'backup.restore',{id:complete.id,expectedRevision:app.read().revision});
 assert.match(restored.warning,/1 项.*不可用/);
 const [protection,retained]=app.read().backups;
 assert.equal(protection.kind,'protection');assert.equal(protection.missingBitmapCount,1);assert.equal(retained.id,complete.id);
 assert.deepEqual(await fs.readFile(app.read().covers[0].filePath),PNG);assert.ok(await app.backups.read(retained));
});
test('不能通过封面元数据读取本库covers以外的文件',async t=>{
 const app=await fixture(t),one=await cover(app);app.tx('fixture.outside',s=>{s.covers[0].filePath=path.join(app.directory,'document-images/private.png');});
 await assert.rejects(call(app,'backup.create'),{code:'BACKUP_ASSET'});assert.equal(app.read().backups.length,0);assert(await fs.readFile(one.filePath));
});
test('符号链接/junction不能把封面读取导向其他目录',async t=>{
 const app=await fixture(t),outside=path.join(app.directory,'outside');await fs.mkdir(outside);await fs.symlink(outside,path.join(app.directory,'covers'),'junction');
 const id=D.id('cover');await fs.writeFile(path.join(outside,id+'.png'),PNG);app.tx('fixture.link',s=>s.covers.push({id,topic:'band',filePath:path.join(app.directory,'covers',id+'.png'),hash:D.hash(PNG)}));
 await assert.rejects(call(app,'backup.create'),{code:'BACKUP_ASSET'});
});
test('数据库提交失败时回滚已写位图，现有元数据、现有封面与默认图保持原样',async t=>{
 const source=await fixture(t);await cover(source,{adopt:true});const {packet:p}=await packet(source),target=await fixture(t),one=await cover(target,{adopt:true,bytes:image(5)}),hero=path.join(target.backups.assetDirectory,'topic-heroes/band.png');await fs.writeFile(hero,image(7));const before=target.read();
 target.store.beforeCommit=()=>{throw Error('injected commit failure');};await assert.rejects(target.applySnapshot(p.payload,{name:'回滚保护'}),{code:'STORAGE'});target.store.beforeCommit=null;
 assert.deepEqual(target.read(),before);assert.deepEqual(await fs.readFile(hero),image(7));assert.deepEqual(await fs.readFile(one.filePath),image(5));assert.deepEqual(await fs.readdir(path.join(target.directory,'covers')),[path.basename(one.filePath)]);assert.deepEqual(await fs.readdir(target.backups.directory),[]);
});
test('位图写回失败时不提交数据库，已完成的其他位图写回撤销',async t=>{
 const source=await fixture(t);await cover(source,{adopt:true});const {packet:p}=await packet(source),target=await fixture(t),hero=path.join(target.backups.assetDirectory,'topic-heroes/band.png'),restore=target.backups.restoreAssets.bind(target.backups);const before=target.read();target.backups.restoreAssets=async payload=>{await fs.unlink(hero);await fs.mkdir(hero);return restore(payload);};
 await assert.rejects(target.applySnapshot(p.payload,{name:'写入失败保护'}));assert.deepEqual(target.read(),before);assert.deepEqual(await fs.readdir(path.join(target.directory,'covers')),[]);
});
test('旧备份无位图清单仍可恢复；保留同库有效封面，不凭空补缺失图片',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),legacy=B.pack(app.read(),'backup');B.validate(legacy);const before=app.read().topicCovers;
 await app.applySnapshot(legacy.payload,{name:'旧包保护'});assert.deepEqual(app.read().topicCovers,before);assert.equal(app.read().covers[0].filePath,one.filePath);
 const target=await fixture(t);await target.applySnapshot(legacy.payload,{name:'空库旧包保护'});assert.deepEqual(target.read().covers,[]);assert.deepEqual(target.read().topicCovers,{});
});
test('旧topicIcons字符串包双读兼容，不改校验和；还原后升级为可用记录',async t=>{
 const app=await fixture(t),legacy=B.pack(app.read(),'backup');legacy.payload.topicIcons={band:'Atom'};legacy.checksum=D.hash(legacy.payload);const before=D.clone(legacy);B.validate(legacy);assert.deepEqual(legacy,before);
 await app.applySnapshot(legacy.payload,{name:'旧图标保护'});assert.equal(app.read().topicIcons.band.active.asset,'Atom');assert.equal(app.read().topicIcons.band.version,1);B.validate((await packet(app)).packet);
 const invalid=changed(legacy,s=>{s.topicIcons.band='https://bad';});assert.throws(()=>B.validate(invalid));
});
test('scene整卡、颜色、名称和图标历史在位图备份往返不退化',async t=>{
 const app=await fixture(t),scene={elements:[{asset:'Atom',label:'原子',x:2,y:2,size:20,rotation:0}],style:{color:'#ff0000',stroke:2,followTheme:false}};
 await call(app,'icon.scene.draft',{topic:'band',scene,expectedVersion:0});await call(app,'icon.scene.adopt',{topic:'band',expectedVersion:0,draftVersion:1});
 app.tx('fixture.label',s=>{s.iconLabels.Atom='原子名称';});const before=app.read(),{packet:p}=await packet(app),target=await fixture(t);await target.applySnapshot(p.payload,{name:'场景保护'});assert.deepEqual(target.read().topicIcons,before.topicIcons);assert.deepEqual(target.read().iconScenes,before.iconScenes);assert.deepEqual(target.read().iconLabels,before.iconLabels);
});
test('预览修订冲突不写任何位图；重复operationKey不重复保护备份',async t=>{
 const app=await fixture(t),{meta}=await packet(app),revision=app.read().revision;app.tx('fixture.change',s=>s.settings.fontSize=19);
 await assert.rejects(call(app,'backup.restore',{id:meta.id,expectedRevision:revision}),{code:'CONFLICT'});assert.equal(app.read().settings.fontSize,19);
 const key=D.id('op'),input={id:meta.id,expectedRevision:app.read().revision,operationKey:key};await call(app,'backup.restore',input);const after=app.read().backups;await call(app,'backup.restore',input);assert.deepEqual(app.read().backups,after);
});

test('当前封面已损坏或哈希变化仍可从有效备份恢复，保护备份显示风险提示',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true}),{meta}=await packet(app);await fs.writeFile(one.filePath,Buffer.from('broken image'));
 const result=await call(app,'backup.restore',{id:meta.id,expectedRevision:app.read().revision});assert.match(result.warning,/1 项.*不可用/);assert.equal(app.read().backups[0].missingBitmapCount,1);assert.deepEqual(await fs.readFile(app.read().covers[0].filePath),PNG);
 const restoredFile=app.read().covers[0].filePath;await fs.writeFile(restoredFile,image(99));const result2=await call(app,'backup.restore',{id:meta.id,expectedRevision:app.read().revision});assert.match(result2.warning,/1 项.*不可用/);assert.equal(app.read().backups[0].missingBitmapCount,1);assert.equal(D.hash(await fs.readFile(app.read().covers[0].filePath)),one.hash);
});
test('自动备份同样包含已采用封面及位图字节',async t=>{
 const app=await fixture(t),one=await cover(app,{adopt:true});app.tx('fixture.auto',s=>{s.settings.backupMode='changed-daily';s.system.lastBackupRevision=0;});await app.autoBackup();const meta=app.read().backups.find(b=>b.kind==='auto');assert(meta);const p=await app.backups.read(meta);assert.equal(p.payload.topicCovers.band.activeId,one.id);assert.equal(p.payload.bitmapAssets.files.length,M.BUILTINS.length+1);
});
test('异步写回期间的并发修订冲突会撤销位图，保留并发编辑结果',async t=>{
 const source=await fixture(t);await cover(source,{adopt:true});const {packet:p}=await packet(source),target=await fixture(t),original=target.backups.restoreAssets.bind(target.backups);
 target.backups.restoreAssets=async payload=>{const staged=await original(payload);target.tx('fixture.concurrent',s=>s.settings.fontSize=19);return staged;};
 await assert.rejects(target.applySnapshot(p.payload,{name:'并发保护',expectedRevision:target.read().revision}),{code:'CONFLICT'});assert.equal(target.read().settings.fontSize,19);assert.deepEqual(target.read().covers,[]);assert.deepEqual(await fs.readdir(path.join(target.directory,'covers')),[]);
});

test('内置位图白名单与HOME_TOPIC_ART全部映射一致，无文档/附件类别扩张',async()=>{
 const {pathToFileURL}=require('node:url'),{HOME_TOPIC_ART}=await import(pathToFileURL(path.join(root,'renderer/home-topic-art.js')));
 assert.deepEqual(M.BUILTINS.filter(f=>f.startsWith('topic-heroes/')).sort(),Object.values(HOME_TOPIC_ART).map(f=>'topic-heroes/'+f).sort());assert.equal(M.BUILTINS.filter(f=>f.startsWith('domains/')).length,3);assert.equal(M.BUILTINS.length,15);
});
test('真实首页PNG经cover.import→备份JSON→迁移目录→backup.restore端到端复原',async t=>{
 const source=await fixture(t);source.tx('fixture.visible-topics',s=>s.system.mapTopicIds=['band','ald']);source.backups.assetDirectory=path.join(root,'renderer/assets');
 const bytes=await fs.readFile(path.join(source.backups.assetDirectory,'topic-heroes/band.png')),input=path.join(source.directory,'chosen.png');await fs.writeFile(input,bytes);source.io.pickImage=async()=>input;
 const imported=await call(source,'cover.import',{topic:'band'});await call(source,'cover.adopt',{id:imported.id});const {meta,packet:p}=await packet(source),bitmapCount=M.BUILTINS.length+1;assert.equal(p.payload.bitmapAssets.files.length,bitmapCount);assert(meta.size>20*1024*1024);
 const target=await fixture(t);await fs.mkdir(target.backups.directory,{recursive:true});await fs.copyFile(path.join(source.backups.directory,meta.fileName),path.join(target.backups.directory,meta.fileName));target.tx('fixture.move-backup',s=>s.backups.push(meta));
 const preview=await call(target,'backup.preview',{id:meta.id});assert.equal(preview.bitmapCount,bitmapCount);await call(target,'backup.restore',{id:meta.id,expectedRevision:target.read().revision});
 const restored=target.read().covers.find(c=>c.id===imported.id);assert.deepEqual(await fs.readFile(restored.filePath),bytes);
 for(const file of M.BUILTINS){const original=await fs.readFile(path.join(source.backups.assetDirectory,file)),actual=await fs.readFile(path.join(target.backups.assetDirectory,file));assert.deepEqual(actual,original);}
 const {pathToFileURL}=require('node:url'),{homeTopicArtwork}=await import(pathToFileURL(path.join(root,'renderer/home-topic-art.js')));assert.deepEqual(homeTopicArtwork(target.publicState(),'band'),{kind:'custom',topicId:'band',src:'zhifu-asset://cover/'+imported.id});
});
