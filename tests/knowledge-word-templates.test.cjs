'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const JSZip = require('jszip');
const { AppService } = require('../src/core/service.cjs');
const Templates = require('../src/adapters/word-template.cjs');
const { extractDocument } = require('../src/adapters/document-service.cjs');
const { captureExport } = require('../src/core/learning-package.cjs');

const action = 'knowledge.workflow.document.';
const call = async (service, name, input) => (await service.execute(name, input)).result;

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'munin-word-templates-'));
  const appDirectory = path.join(directory, 'Munin');
  const originals = path.join(directory, '用户资料');
  await fs.mkdir(originals);
  const service = new AppService({
    directory: path.join(appDirectory, 'data'),
    compactDocumentPaths: true,
    io: { pickFiles: async () => [] },
    fetchImpl: () => { throw Error('Word templates should run offline'); }
  });
  service.seeding = true;
  t.after(async () => {
    await service.close();
    assert.match(path.relative(os.tmpdir(), directory), /^munin-word-templates-[^/\\]+$/);
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3 });
  });
  const { rootId } = await call(service, 'root.save', { directoryPath: originals });
  const run = (name, input) => call(service, action + name, input);
  function proposal({title='新知识',topicName='演示主题',topicId,folders=[],sections=[{title:'一级标题',text:'正文内容。'}]}={}) {
    const threadId='template-thread',messageId='template-question',jobId='template-answer';
    service.tx('fixture.api-proposal',state=>{
      state.conversations=state.conversations.filter(record=>record.id!==threadId);
      state.jobs=state.jobs.filter(record=>record.id!==jobId);
      state.conversations.push({id:threadId,title:'新文稿建议',messages:[{id:messageId,jobId,text:'整理这轮知识。'}]});
      state.jobs.push({id:jobId,kind:'assistant',status:'succeeded',conversationId:threadId,messageId,result:{
        answer:'可以整理为一份新文稿。',citations:[],workflowProposal:{
          rootId,title,text:'已确认的知识正文。',operations:[{
            id:'word',kind:'create',title,topicName,topicId,rootId,folders,sections,reason:'当前缺少对应文稿，按该主题新建。'
          }]
        }
      }});
    });
    return {rootId,threadId,messageId,actions:['word']};
  }
  const preview=(input)=>call(service,'knowledge.workflow.plan.preview',input);
  const commit=(input)=>call(service,'knowledge.workflow.plan.commit',input);
  return { directory, service, originals, appDirectory, rootId, run, proposal, preview, commit };
}

test('all ten templates retain editable distinct styles and emit only supplied content', async () => {
  const styles = new Set();
  const text = '# 一级\n## 二级\n### 三级\n正文 **重点** *术语*\n- 清单\n1. 步骤\n[跳转](#二级) [来源](https://example.com/source) [无效链接](javascript:alert)';
  for (const n of Array.from({ length: 10 }, (_, index) => index + 1)) {
    const id = String(n).padStart(2, '0');
    const zip = await JSZip.loadAsync(await Templates.generate(id, '用户文档', text));
    const word = await zip.file('word/document.xml').async('string');
    const relations = await zip.file('word/_rels/document.xml.rels').async('string');
    const footer = await zip.file('word/footer1.xml').async('string');
    styles.add(await zip.file('word/styles.xml').async('string'));
    assert.match(word, /用户文档/);
    assert.doesNotMatch(word, /学习资料整理|来源与范围|返回本页开头/);
    assert.equal(Object.keys(zip.files).some(filename => filename.startsWith('word/media/')), false);
    for (const style of ['Title', 'Heading1', 'Heading2', 'Heading3', 'ListBullet', 'ListNumber', '术语强调', '例句斜体', 'Hyperlink']) {
      assert.match(word, new RegExp('w:val="' + style + '"'));
    }
    assert.match(word, /w:bookmarkStart w:id="2" w:name="MuninSection2"/);
    assert.match(word, /w:hyperlink w:anchor="MuninSection2"/);
    assert.match(relations, /https:\/\/example\.com\/source/);
    assert.doesNotMatch(relations, /javascript:|media\/image/);
    assert.match(footer, /w:instr=" PAGE "/);
    assert.equal(/<w:cols[^>]*w:num="2"/u.test(word), n === 7);
  }
  assert.equal(styles.size, 10);
});

test('an API-proposed document requires saved permissions, a template and explicit confirmation', async t => {
  const f=await fixture(t);
  const args=f.proposal({title:'新的技术笔记'});
  await assert.rejects(f.preview({...args,templateId:'02'}),{code:'WORKFLOW_MODE'});
  await f.run('configure',{rootId:f.rootId,mode:'original'});
  await assert.rejects(f.preview(args),{code:'VALIDATION'});
  const before=f.service.read();
  const plan=await f.preview({...args,templateId:'02'});
  const output=plan.operations[0].path;
  assert.equal(output,path.join(f.originals,'新的技术笔记.docx'));
  assert.deepEqual(await fs.readdir(f.originals),[]);
  assert.equal(f.service.read().revision,before.revision);
  await assert.rejects(f.commit({token:plan.token}),{code:'PREVIEW'});
  const confirm={token:plan.token,confirmed:true,operationKey:'word-proposal-create'};
  const saved=await f.commit(confirm);
  assert.deepEqual(JSON.parse(JSON.stringify(saved)),await f.commit(confirm));
  assert.deepEqual(saved,await f.commit({...confirm,operationKey:'word-proposal-retry'}));
  const state=f.service.read(),record=state.materials.find(entry=>entry.id===saved.materialId);
  assert.equal(record.wordTemplateId,'02');
  assert.equal(record.filePath,output);
  assert.equal(state.knowledge[record.topic],'演示主题');
  assert.deepEqual(state.questions,before.questions);
  assert.deepEqual(state.attempts,before.attempts);
  const actual=await extractDocument(record.filePath);
  assert.match(actual.text,/新的技术笔记/);
  assert.equal(actual.hash,record.hash);
  assert.match(actual.text,/正文内容/);
});

test('managed API creation uses the configured copy folder and participates in unified backup', async t => {
  const f=await fixture(t);
  const folder=path.join(f.directory,'用户副本文件夹');
  await fs.mkdir(folder);
  await f.run('configure',{rootId:f.rootId,mode:'managed',managedDirectory:folder});
  const {id:topicId}=await call(f.service,'topic.create',{name:'测试所属主题'});
  const args=f.proposal({title:'双栏文档',topicId,topicName:'测试所属主题',sections:[
    {title:'一级标题',text:'正文内容。\n## 下一级\n这里是细节。'}
  ]});
  const plan=await f.preview({...args,templateId:'07'});
  assert.equal(plan.operations[0].path,path.join(folder,'双栏文档.docx'));
  const saved=await f.commit({token:plan.token,confirmed:true});
  const record=f.service.read().materials.find(entry=>entry.id===saved.materialId);
  assert.equal(record.topic,topicId);
  assert.equal(record.managedDocument.sourceRelative,null);
  assert.equal(record.managedDocument.formalRelative,'双栏文档.docx');
  assert.deepEqual(record.chapters.filter(row=>row.headingLevel).map(row=>row.headingLevel),[1,2]);
  assert.deepEqual(await fs.readdir(f.originals),[]);
  const archive=await captureExport(f.service,{includeOriginals:false});
  assert.match(JSON.stringify(archive),/双栏文档/);
});

test('the managed default writes proposed documents directly below the app managed-documents folder', async t => {
  const f=await fixture(t);
  await f.run('configure',{rootId:f.rootId,mode:'managed'});
  const args=f.proposal({title:'笔记'});
  const plan=await f.preview({...args,templateId:'01'});
  assert.equal(plan.operations[0].path,path.join(f.appDirectory,'data','managed-documents','笔记.docx'));
  const saved=await f.commit({token:plan.token,confirmed:true});
  assert.equal(saved.path,plan.operations[0].path);
  assert.equal(await fs.stat(saved.path).then(info=>info.isFile()),true);
});

test('proposed creation rejects occupied paths and changed save roots without overwriting files', async t => {
  const f=await fixture(t);
  await f.run('configure',{rootId:f.rootId,mode:'original'});
  const args=f.proposal({title:'同名文件'});
  const plan=await f.preview({...args,templateId:'10'});
  const output=plan.operations[0].path;
  await fs.writeFile(output,'由用户创建',{flag:'wx'});
  await assert.rejects(f.commit({token:plan.token,confirmed:true}),{code:'CONFLICT'});
  await assert.rejects(f.preview({...args,templateId:'10'}),{code:'CONFLICT'});
  assert.equal(await fs.readFile(output,'utf8'),'由用户创建');
  assert.equal(f.service.read().materials.length,0);
  const nextArgs=f.proposal({title:'另一个文档'});
  const next=await f.preview({...nextArgs,templateId:'10'});
  const other=path.join(f.directory,'新目录');
  await fs.mkdir(other);
  await call(f.service,'root.save',{rootId:f.rootId,directoryPath:other,expectedPath:f.originals});
  await assert.rejects(f.commit({token:next.token,confirmed:true}),{code:'FILE_CHANGED'});
  assert.deepEqual(await fs.readdir(other),[]);
  await assert.rejects(fs.stat(next.operations[0].path),{code:'ENOENT'});
});
