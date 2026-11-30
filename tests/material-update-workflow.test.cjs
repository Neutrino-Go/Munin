'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {AppService}=require('../src/core/service.cjs'),D=require('../src/core/domain.cjs');
const {docx}=require('../src/core/demo.cjs');
const {extractDocument}=require('../src/adapters/document-service.cjs');
const base=path.resolve(__dirname,'../.local/material-update-tests');
const call=async(s,name,input={})=>(await s.execute(name,input)).result;
async function fixture(t){await fs.mkdir(base,{recursive:true});const dir=await fs.mkdtemp(path.join(base,'case-')),root=path.join(dir,'root');await fs.mkdir(root);const s=new AppService({directory:path.join(dir,'data'),io:{pickDirectory:async()=>root}});s.seeding=true;t.after(async()=>{await s.close();const relative=path.relative(base,dir);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));await fs.rm(dir,{recursive:true,force:true,maxRetries:3,retryDelay:50});});const {id:topic}=await call(s,'topic.create',{name:'工艺基础'});return {s,dir,root,topic};}
async function file(f,name,body){const target=path.join(f.root,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,body);return target;}
async function seed(f,name,body){const target=await file(f,name,body),batch=await f.s.stageFiles([target],f.topic);await f.s.commitMaterials({batchId:batch.batchId});return f.s.read().materials.at(-1);}
async function scan(f){const {batchId}=await call(f.s,'material.update.scan',{includeOtherFormats:true});await f.s.materialUpdateTasks.get(batchId);return f.s.read().batches.find(b=>b.id===batchId);}
const apply=(f,b,item,extra={})=>call(f.s,'material.update.apply',{batchId:b.id,selectedIds:[item.id],...extra});
const text='# 量测原理\n量测包含验收、反馈与诊断。\n验收判断是否合格。\n反馈用于调整工艺参数。\n诊断定位设备原因。\n# 量测工具\nOCD使用光学散射与模型反演。\nCD-SEM使用电子束观察。';
test('根目录检查仅形成持久待办，递归识别新增，默认不调用API、不修改索引',async t=>{const f=await fixture(t);await seed(f,'旧主题.md',text);const before=f.s.read().materials;await file(f,'子目录/新主题.md','# 新章\n完全新的章节内容。');let requests=0;f.s.commands['galaxy.analyze']=async()=>{requests++;};const b=await scan(f);assert.equal(b.status,'preview');assert.equal(b.items.filter(i=>i.change==='unchanged').length,1);assert.equal(b.items.filter(i=>i.change==='new').length,1);assert.deepEqual(f.s.read().materials,before);assert.equal(requests,0);const p=f.s.publicState().batches.find(x=>x.id===b.id);assert.ok(p.displayPath);assert.ok(p.items.every(i=>!i.filePath&&!i.stageDigest&&!i.basePath));const detail=await call(f.s,'material.update.detail',{batchId:b.id,itemId:b.items[1].id});assert.equal(detail.item.stageDigest,undefined);assert.ok(detail.diff.structure.after.length);});
test('原路径优先，副本不能抢占已有资料；跨路径唯一同hash保留ID与版本',async t=>{const f=await fixture(t),m=await seed(f,'z原件.md',text);await file(f,'a副本.md',text);let b=await scan(f);assert.equal(b.items.find(i=>i.name==='z原件.md').existingId,m.id);assert.equal(b.items.find(i=>i.name==='a副本.md').change,'duplicate');await assert.rejects(apply(f,b,b.items.find(i=>i.change==='duplicate')),{code:'REVIEW'});await fs.unlink(path.join(f.root,'a副本.md'));await fs.rename(m.filePath,path.join(f.root,'改名.md'));b=await scan(f);const i=b.items.find(i=>i.change==='moved');assert.equal(i.existingId,m.id);await apply(f,b,i);const moved=f.s.read().materials.find(x=>x.id===m.id);assert.equal(moved.version,m.version);assert.equal(moved.name,'改名.md');});
test('改名且编辑只给候选；人工确认后保留旧ID、旧知识、旧题版本与作答',async t=>{const f=await fixture(t),m=await seed(f,'原工艺.md',text);f.s.tx('fixture.history',s=>{s.materials[0].knowledge={cards:[{id:'old-card'}],sourceHash:m.hash};s.questions.push({id:'q',code:'SEM-Q000001',topic:f.topic,title:'旧题',type:'简答',status:'approved',sourceId:m.id,sourceHash:m.hash,sourceVersion:1,version:1});s.questionVersions.push({id:'q@1',question:{id:'q',title:'旧题',sourceHash:m.hash}});s.attempts.push({id:'a',questionId:'q',questionVersionId:'q@1',draft:{text:'原答案'}});});const old=f.s.read();await fs.unlink(m.filePath);await file(f,'新目录/新工艺.md',text+'\n补充一种新工具。');const b=await scan(f),candidate=b.items.find(i=>i.change==='candidate');assert.equal(candidate.existingId,null);assert.ok(candidate.candidates.some(c=>c.id===m.id));await assert.rejects(apply(f,b,candidate),{code:'REVIEW'});await call(f.s,'material.update.resolve',{batchId:b.id,itemId:candidate.id,decision:'match',existingId:m.id});await apply(f,b,candidate);const after=f.s.read();assert.equal(after.materials.length,1);assert.equal(after.materials[0].id,m.id);assert.equal(after.materials[0].version,2);assert.deepEqual(after.materials[0].knowledge,old.materials[0].knowledge);assert.equal(after.questions[0].status,'needsVerification');assert.equal(after.questions[0].sourceHash,m.hash);assert.deepEqual(after.questionVersions,old.questionVersions);assert.deepEqual(after.attempts,old.attempts);assert.ok(f.s.store.getSection(m.id,1,m.chapters[0].id));assert.ok(f.s.store.getSection(m.id,2,after.materials[0].chapters[0].id));});
test('逐项更新保留其余待办与暂存，新增主题显式命名，重复操作不再次创建',async t=>{const f=await fixture(t);await file(f,'甲.md','# 甲\n甲内容');await file(f,'乙.md','# 乙\n乙内容');const b=await scan(f),[a,c]=b.items;const input={batchId:b.id,selectedIds:[a.id],newTopics:{[a.id]:'主题甲'},operationKey:'update-one'};await call(f.s,'material.update.apply',input);let next=f.s.read().batches.find(x=>x.id===b.id);assert.equal(next.status,'preview');assert.equal(next.items.find(i=>i.id===c.id).status,'ready');assert.ok((await fs.stat(path.join(f.s.directory,'staging',b.id,c.id+'.json'))).isFile());const count=f.s.read().materials.length;await fs.unlink(a.filePath);await call(f.s,'material.update.apply',input);assert.equal(f.s.read().materials.length,count);await assert.rejects(call(f.s,'material.update.apply',{...input,selectedIds:[c.id]}),{code:'OPERATION'});await apply(f,b,c,{newTopics:{[c.id]:'主题乙'}});assert.equal(f.s.read().materials.length,2);assert.equal(f.s.read().batches.find(x=>x.id===b.id).status,'completed');});
test('文件/选项/索引在核对后变化均阻止更新；多项校验失败不部分写入',async t=>{const f=await fixture(t),m=await seed(f,'原件.md',text);await file(f,'原件.md',text+'\n新信息');await file(f,'新主题.md','# 新主题\n新信息');let b=await scan(f),i=b.items.find(i=>i.existingId===m.id);await file(f,'原件.md',text+'\n再次变化');await assert.rejects(apply(f,b,i),{code:'FILE_CHANGED'});assert.equal(f.s.read().materials[0].version,1);b=await scan(f);i=b.items.find(i=>i.existingId===m.id);f.s.tx('fixture.concurrent',s=>s.materials[0].version++);await assert.rejects(apply(f,b,i),{code:'CONFLICT'});assert.equal(f.s.read().materials.length,1);const n=b.items.find(i=>i.change==='new');await assert.rejects(call(f.s,'material.update.apply',{batchId:b.id,selectedIds:[n.id,i.id],newTopics:{[n.id]:'新主题'}}),{code:'CONFLICT'});assert.equal(f.s.read().materials.length,1);});
test('同名不同内容需确认，不能仅凭文件名覆盖',async t=>{const f=await fixture(t);const m=await seed(f,'原工艺.md',text);await file(f,'原工艺.md','# 地理\n火山与河流。气候与海洋。不同资料。');const b=await scan(f),i=b.items.find(i=>i.change==='replacement');assert.ok(i);await assert.rejects(apply(f,b,i),{code:'REVIEW'});await call(f.s,'material.update.resolve',{batchId:b.id,itemId:i.id,decision:'match',existingId:m.id});await apply(f,b,i);assert.equal(f.s.read().materials.length,1);assert.equal(f.s.read().materials[0].id,m.id);});
test('闭卷及暂存锁在资料更新中生效，取消不修改资料',async t=>{const f=await fixture(t);await seed(f,'原件.md',text);const before=f.s.read().materials,b=await scan(f);f.s.tx('fixture.lock',s=>{s.sessions.push({id:'round',status:'paused',questions:[]});s.system.closedRoundId='round';});await assert.rejects(call(f.s,'material.update.detail',{batchId:b.id,itemId:b.items[0].id}),{code:'ROUND_LOCKED'});await assert.rejects(apply(f,b,b.items[0]),{code:'ROUND_LOCKED'});f.s.tx('fixture.unlock',s=>{s.system.closedRoundId=null;});await call(f.s,'material.update.cancel',{batchId:b.id});assert.deepEqual(f.s.read().materials,before);await assert.rejects(apply(f,b,b.items[0]),{code:'STATUS'});});
test('主动AI分析有持久意图与固定子操作键，索引提交成功不被分析连接故障回滚',async t=>{const f=await fixture(t);await file(f,'新主题.md',text);let calls=0,keys=[];f.s.commands['galaxy.analyze']=async input=>{calls++;keys.push(input.operationKey);throw Error('连接尚未配置');};const b=await scan(f),i=b.items[0],input={batchId:b.id,selectedIds:[i.id],newTopics:{[i.id]:'新增主题'},analyze:true,operationKey:'ai-update-one'},out=await call(f.s,'material.update.apply',input);assert.equal(out.count,1);assert.equal(out.items[0].analysis.status,'failed');assert.equal(f.s.read().materials.length,1);assert.equal(calls,1);await call(f.s,'material.update.apply',input);assert.equal(calls,1);f.s.commands['galaxy.analyze']=async input=>{keys.push(input.operationKey);return {jobIds:['job-existing']};};const retry=await call(f.s,'material.update.analysis',{batchId:b.id,itemId:i.id});assert.equal(retry.analysis.status,'queued');assert.equal(keys[0],keys[1]);});
test('读取失败保留原路径占位，不把副本自动匹配为移动文件',async t=>{const f=await fixture(t),m=await seed(f,'原件.md',text);await file(f,'副本.md',text); // Retain an extant but unextractable original (>40 MB).
 await fs.writeFile(m.filePath,Buffer.alloc(40*1024*1024+1));const b=await scan(f),e=b.items.find(i=>i.name==='原件.md'),copy=b.items.find(i=>i.name==='副本.md');assert.equal(e.change,'error');assert.equal(e.existingId,m.id);assert.equal(copy.change,'duplicate');assert.equal(copy.existingId,null);});
test('首绑可直接输入绝对根目录，绕开不可用系统选择框，拒绝相对或非法路径',async t=>{const f=await fixture(t);await file(f,'明确资料.md',text);let picks=0;f.s.io.pickDirectory=async()=>{picks++;throw Error('系统选择框不可用');};for(const directoryPath of ['relative/path','',f.root+'\u0000'])await assert.rejects(call(f.s,'material.update.scan',{directoryPath}),{code:'PATH'});const result=await call(f.s,'material.update.scan',{directoryPath:f.root,includeOtherFormats:true});await f.s.materialUpdateTasks.get(result.batchId);assert.equal(picks,0);assert.equal(f.s.read().batches.find(b=>b.id===result.batchId).status,'preview');assert.equal(f.s.read().materials.length,0);});
test('默认新增发现只识别Word主题，配套图片、README与演示不独立建主题；已导入其他格式仍可检查',async t=>{const f=await fixture(t);await seed(f,'已导入.md',text);await file(f,'README.md','说明');await file(f,'demo.html','<p>演示</p>');await file(f,'image.png','not-image');await require('../src/core/demo.cjs').docx(path.join(f.root,'新主题.docx'),[{title:'工艺知识',lines:['一个完整知识段落。']}]);const result=await call(f.s,'material.update.scan',{directoryPath:f.root});await f.s.materialUpdateTasks.get(result.batchId);const b=f.s.read().batches.find(b=>b.id===result.batchId);assert.equal(b.status,'preview');assert.deepEqual(b.items.map(i=>i.name).sort(),['已导入.md','新主题.docx'].sort());assert.equal(b.items.find(i=>i.name==='新主题.docx').change,'new');});

const updateDetail=(f,b,item)=>call(f.s,'material.update.detail',{batchId:b.id,itemId:item.id});
const applyManaged=(f,b,item,token)=>call(f.s,'material.update.managed.apply',{
 batchId:b.id,itemId:item.id,token,decision:'adopt'
});

async function managedFixture(t,names){
 const f=await fixture(t);
 const {rootId}=await call(f.s,'root.save',{directoryPath:f.root});
 const makeWord=(target,lines)=>docx(target,[{title:'工艺原理',lines}]);
 const docs={};
 for(const name of names){
  const source=path.join(f.root,name+'.docx'),lines=[name+'原文','互相独立的中间段','末尾原文'];
  await makeWord(source,lines);
  docs[name]={source,lines};
 }
 const {batchId}=await f.s.stageFiles(Object.values(docs).map(doc=>doc.source),f.topic,{rootId,rootPath:f.root});
 await f.s.commitMaterials({batchId});
 await call(f.s,'knowledge.workflow.document.configure',{rootId,mode:'managed'});
 const materials=f.s.read().materials;
 for(const [name,doc] of Object.entries(docs)){
  doc.material=materials.find(m=>m.name===name+'.docx');
 }
 return {...f,makeWord,docs};
}

test('目录更新列出托管原件，确认后沿用原资料和历史记录',async t=>{
 const f=await managedFixture(t,['待更新','保持原样','原件已移走']);
 const {source,lines,material}=f.docs.待更新;
 f.s.tx('fixture.managed.history',s=>{
  s.questions.push({id:'reviewed-word-question',code:'SEM-Q000002',topic:f.topic,title:'旧题',type:'简答',status:'approved',sourceId:material.id,sourceHash:material.hash,sourceVersion:material.version,version:1});
  s.questionVersions.push({id:'reviewed-word-question@1',question:{id:'reviewed-word-question',title:'旧题',sourceHash:material.hash}});
  s.attempts.push({id:'word-attempt',questionId:'reviewed-word-question',questionVersionId:'reviewed-word-question@1',draft:{text:'已提交的作答'}});
 });
 await f.makeWord(source,[...lines,'新版补充段落']);
 await fs.unlink(f.docs.原件已移走.source);
 const original=await fs.readFile(source),formalBefore=await fs.readFile(material.filePath),before=f.s.read();
 const batch=await scan(f);
 assert.equal(batch.status,'preview');
 assert.deepEqual(Object.fromEntries(batch.items.map(item=>[item.name,item.change])),{
  '待更新.docx':'modified','保持原样.docx':'unchanged','原件已移走.docx':'missing'
 });
 const row=batch.items.find(item=>item.existingId===material.id);
 assert.ok(row);
 const {managedReview}=await updateDetail(f,batch,row);
 assert.equal(managedReview.kind,'external');
 assert.ok(managedReview.token);
 assert.deepEqual(f.s.read().materials,before.materials);
 await assert.rejects(apply(f,batch,row),{code:'MANAGED'});
 assert.deepEqual(await fs.readFile(material.filePath),formalBefore);

 await call(f.s,'material.update.resolve',{batchId:batch.id,itemId:row.id,decision:'defer'});
 assert.equal(f.s.read().batches.find(b=>b.id===batch.id).items.find(i=>i.id===row.id).status,'deferred');
 await call(f.s,'material.update.resolve',{batchId:batch.id,itemId:row.id,decision:'resume'});
 const refreshed=await updateDetail(f,batch,row);
 await applyManaged(f,batch,row,refreshed.managedReview.token);
 const state=f.s.read();
 const updated=state.materials.find(m=>m.id===material.id);
 assert.equal(updated.version,material.version+1);
 assert.equal(updated.filePath,material.filePath);
 assert.equal(state.materials.length,before.materials.length);
 assert.equal(state.batches.find(b=>b.id===batch.id).items.find(i=>i.id===row.id).status,'applied');
 assert.match((await extractDocument(updated.filePath)).text,/新版补充段落/);
 assert.deepEqual(await fs.readFile(source),original);
 assert.ok(f.s.store.getSections(material.id,material.version).length);
 assert.ok(f.s.store.getSections(material.id,updated.version).length);
 assert.deepEqual(state.questionVersions,before.questionVersions);
 assert.deepEqual(state.attempts,before.attempts);
});

test('托管原件在对照后再次修改，旧审核令牌不能覆盖正式文档',async t=>{
 const f=await managedFixture(t,['两次修改']);
 const {source,lines,material}=f.docs.两次修改;
 const initialFormal=await fs.readFile(material.filePath);
 await f.makeWord(source,[...lines,'首次修改']);
 const batch=await scan(f),[row]=batch.items;
 const first=await updateDetail(f,batch,row);
 await f.makeWord(source,[...lines,'第二次外部修改']);
 const original=await fs.readFile(source);
 await assert.rejects(applyManaged(f,batch,row,first.managedReview.token),{code:'FILE_CHANGED'});
 assert.deepEqual(f.s.read().materials[0],material);
 assert.deepEqual(await fs.readFile(material.filePath),initialFormal);
 assert.deepEqual(await fs.readFile(source),original);
});

test('仅修改托管 Word 也能更新索引，保留 Word 和其原件的文件内容',async t=>{
 const f=await managedFixture(t,['托管稿']);
 const {source,lines,material}=f.docs.托管稿;
 const original=await fs.readFile(source);
 await f.makeWord(material.filePath,[...lines,'直接在托管 Word 新增的信息']);
 const locallyEdited=await fs.readFile(material.filePath);
 const batch=await scan(f),[row]=batch.items;
 assert.equal(row.change,'modified');
 const {managedReview}=await updateDetail(f,batch,row);
 assert.equal(managedReview.kind,'external');
 assert.equal(managedReview.formalOnly,true);
 await applyManaged(f,batch,row,managedReview.token);
 const updated=f.s.read().materials.find(m=>m.id===material.id);
 assert.equal(updated.version,material.version+1);
 assert.equal(updated.managedDocument.baselineHash,material.managedDocument.baselineHash);
 const content=f.s.store.getSections(updated.id,updated.version).flatMap(section=>section.paragraphs.map(p=>p.text)).join('\n');
 assert.match(content,/直接在托管 Word 新增的信息/);
 assert.deepEqual(await fs.readFile(source),original);
 assert.deepEqual(await fs.readFile(updated.filePath),locallyEdited);
});
