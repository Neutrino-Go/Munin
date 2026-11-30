'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const D = require('../src/core/domain.cjs');
const { AppService } = require('../src/core/service.cjs');
const { validateStored } = require('../src/core/word-organizer.cjs');
const Backup = require('../src/adapters/backup.cjs');

const sections = [
  { id:'chapter-0', title:'薄膜技术', richVersion:3, paragraphs:[
    {index:0,text:'薄膜技术'},
    {index:1,text:'外延是在晶体衬底上生长新晶层的过程。'},
    {index:2,text:'晶层与衬底具有明确的取向关系。'},
    {index:3,text:'文档内部提示',role:'document-instruction'},
  ] },
  { id:'chapter-4', title:'更多材料', richVersion:3, paragraphs:[
    {index:4,text:'表面处理材料的记录。'},
    {index:5,text:'表面处理材料的另一条记录。'},
  ] },
];

const range = (start,end) => ({start,end});

async function fixture(t) {
  const root = await fs.realpath(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(root,'munin-word-core-'));
  const id = D.id('material');
  let service = new AppService({directory});
  t.after(async () => {
    await service.close();
    assert.equal(path.dirname(await fs.realpath(directory)),root);
    await fs.rm(directory,{recursive:true,force:true});
  });
  service.tx('test.fixture',state => {
    state.knowledge.band = '旧资料主题';
    state.materials.push({id,topic:'band',name:'旧资料.docx',extension:'docx',type:'Word',status:'indexed',
      version:1,hash:D.hash('version-one'),chapters:sections.map(section => ({
        id:section.id,title:section.title,paragraphCount:section.paragraphs.length,
      })),
    });
    service.store.putSections(id,1,sections);
  });
  return {
    id,
    get service() { return service; },
    async restart() { await service.close(); service = new AppService({directory}); },
    async read(fields={}) { return (await service.execute('material.organizer.get',{id,...fields})).result; },
    async change(current,operation,fields={}) {
      const {materialVersion,sourceHash,layoutHash,revision} = current;
      return (await service.execute('material.organizer.change',{
        id,materialVersion,sourceHash,layoutHash,expectedRevision:revision,operation,...fields,
      })).result;
    },
  };
}

test('Word organizer persists the versioned five-level range tree, resumes history and rejects stale writes', async t => {
  const app = await fixture(t);
  let current = await app.read();
  assert.deepEqual(current.blocks.map(block => block.id),[
    'chapter-0:0','chapter-0:1','chapter-0:2','chapter-4:4','chapter-4:5',
  ]);
  const [title,first,second,third,fourth] = current.blocks;
  assert.equal(current.complete,false);
  const save = async (operation,fields) => { current = await app.change(current,operation,fields); };
  const add = async (name,ranges,parentId,entityId) => {
    await save('add',{name,ranges,parentId,entityId});
    return current.annotations.find(node => node.name === name && node.parentId === (parentId ?? null));
  };

  const domain = await add('工程与制造',[range(title.start,second.end),range(fourth.start,fourth.end)],null,'engineering');
  await assert.rejects(() => app.change(current,'add',{
    name:'半导体',ranges:[range(first.start,fourth.end)],parentId:domain.id,
  }),{code:'OUTSIDE_PARENT'});
  const operationKey = D.id('operation');
  const extend = {name:'工程与制造',entityId:'engineering',ranges:[range(third.start,third.end)],operationKey};
  const beforeExtend = current;
  await save('add',extend);
  assert.deepEqual(current.annotations.find(node => node.id === domain.id).ranges,
    [...domain.ranges.slice(0,1),range(third.start,third.end),...domain.ranges.slice(1)]);
  assert.deepEqual(await app.change(beforeExtend,'add',extend),current);
  const receipt = app.service.store.operation(operationKey,'material.organizer.change');
  assert.deepEqual(Object.keys(receipt),['requestHash']);
  await assert.rejects(() => app.change(beforeExtend,'add',{...extend,name:'另一个领域'}),{code:'OPERATION'});
  await add('数学与自然科学',[range(first.start,third.end)],null,'science');
  const subject = await add('薄膜工程',[range(first.start,second.end)],domain.id);
  const topic = await add('外延与衬底',[range(first.start,second.end)],subject.id);
  const group = await add('外延工艺',[range(first.start,second.end)],topic.id);
  const point = await add('外延定义',[range(first.start,first.start+5),range(second.start,second.start+4)],group.id);
  assert.equal(current.taxonomy.subjects.find(item => item.id === subject.entityId).fieldId,'engineering');
  assert.equal(current.taxonomy.topics.find(item => item.id === topic.entityId).subjectId,subject.entityId);
  assert.equal(current.taxonomy.groups.find(item => item.id === group.entityId).topicId,topic.entityId);
  assert.equal(current.taxonomy.points.find(item => item.id === point.entityId).groupId,group.entityId);
  assert.equal(app.service.read().system.manualKnowledge.points[0].content.sources.length,2);

  const cut = {annotationId:domain.id,ranges:[range(title.start,title.end)]};
  await assert.rejects(() => app.change(current,'resize',cut),{code:'IMPACT'});
  assert.deepEqual(await app.read(),current);
  await save('resize',{...cut,detach:true});
  assert.equal(current.annotations.find(node => node.id === subject.id).pending,true);
  assert.equal(current.annotations.find(node => node.id === topic.id).parentId,subject.id);
  await save('undo');
  assert.equal(current.annotations.find(node => node.id === subject.id).pending,false);
  await save('redo');
  assert.equal(current.annotations.find(node => node.id === subject.id).pending,true);
  await save('undo');
  await save('remove',{annotationId:point.id});
  assert.equal(app.service.read().system.manualKnowledge.points[0].content.sources.length,0);
  await save('undo');
  assert.equal(app.service.read().system.manualKnowledge.points[0].content.sources.length,2);
  await save('finish');
  assert.equal(current.complete,true);

  const saved = current.annotations;
  const state = app.service.read();
  assert.doesNotThrow(() => validateStored(state));
  const backup = Backup.pack(state,'backup');
  assert.deepEqual(Backup.validate(backup).system.wordOrganizers,state.system.wordOrganizers);
  state.system.wordOrganizers[0].annotations[0].ranges[0].start = -1;
  assert.throws(() => validateStored(state),{code:'INTEGRITY'});
  assert.throws(() => Backup.validate(Backup.pack(state,'backup')),{code:'INTEGRITY'});
  assert.equal(app.service.publicState().system.wordOrganizers,undefined);

  await app.restart();
  current = await app.read();
  assert.deepEqual(current.annotations,saved);
  assert.equal(current.complete,true);
  assert.equal(current.canUndo,true);
  await assert.rejects(() => app.change(current,'undo',{expectedRevision:0}),{code:'CONFLICT'});
  app.service.tx('test.version',state => {
    const material = state.materials.find(item => item.id === app.id);
    material.version++;
    material.hash = D.hash('version-two');
    app.service.store.putSections(material.id,material.version,sections);
  });
  await assert.rejects(() => app.change(current,'undo'),{code:'FILE_CHANGED'});
  current = await app.read();
  assert.equal(current.stale,true);
  assert.equal(current.complete,false);
  assert.equal(current.annotations.length,0);
  assert.equal(current.historicalVersions[0].annotationCount,6);
  assert.equal(app.service.read().system.wordOrganizers[0].annotations.length,6);
  const old = await app.read({version:1,layoutHash:current.historicalVersions[0].layoutHash});
  assert.equal(old.historical,true);
  assert.equal(old.writable,false);
  assert.equal(old.canUndo,false);
  assert.equal(old.currentMaterialVersion,2);
  assert.equal(old.materialVersion,1);
  assert.deepEqual(old.annotations,saved);
  assert.deepEqual(old.chapters.map(chapter => chapter.id),['chapter-0','chapter-4']);
});

test('Word organizer recognizes previous AI adoption of a single knowledge point', async t => {
  const app = await fixture(t);
  app.service.tx('test.ai-adoption',state => {
    const material = state.materials.find(item => item.id === app.id);
    state.jobs.push({id:D.id('job'),kind:'materialOrganization',status:'succeeded',materialId:app.id,
      materialVersion:material.version,sourceHash:material.hash,adoptedSuggestionIds:['point-suggestion']});
  });
  const current = await app.read();
  assert.equal(current.complete,true);
  assert.equal(current.annotations.length,0);
});
