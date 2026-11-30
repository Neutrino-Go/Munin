'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const JSZip = require('jszip');
const { AppService } = require('../src/core/service.cjs');
const { docx } = require('../src/core/demo.cjs');
const { extract } = require('../src/adapters/documents.cjs');

const testRoot = path.resolve(__dirname, '../.local/workflow-plan-tests');
const execute = async (app, action, input) => (await app.execute(action, input)).result;

async function fixture(t, mode) {
  await fs.mkdir(testRoot, { recursive: true });
  const base = await fs.mkdtemp(path.join(testRoot, 'test-'));
  const app = new AppService({ directory: path.join(base, 'data') });
  t.after(async () => {
    await app.close();
    assert.ok(path.resolve(base).startsWith(testRoot + path.sep));
    await fs.rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });
  const originalDir = path.join(base, 'original');
  await fs.mkdir(originalDir);
  const file = path.join(originalDir, '热传导基础.docx');
  await docx(file, [{ title: '接触热阻', lines: ['固体接触面存在热阻。'] }, { title: '热阻', lines: ['热阻与温差和热流量相关。'] }]);
  const { rootId } = await execute(app, 'root.save', { directoryPath: originalDir });
  const { id: topic } = await execute(app, 'topic.create', { name: '热管理' });
  const batch = await app.stageFiles([file], topic, { rootId, rootPath: originalDir });
  await app.commitMaterials({ batchId: batch.batchId });
  await execute(app, 'knowledge.workflow.document.configure', { rootId, mode });
  const [material] = app.read().materials;
  const [chapter, linkChapter] = material.chapters;
  const messageId = 'message-workflow-fixture';
  const threadId = 'thread-workflow-fixture';
  const jobId = 'job-workflow-fixture';
  const text = '接触热阻来自两表面微观凸起之间的接触。';
  function seedProposal() {
    const live = app.read().materials.find(entry => entry.id === material.id);
    const first = live.chapters.find(entry => entry.title === '接触热阻');
    const other = live.chapters.find(entry => entry.title === '热阻');
    const target = ch => ({ materialId: live.id, materialVersion: live.version, sourceHash: live.hash,
      materialName: live.name, chapterId: ch.id, chapterTitle: ch.title });
    const paragraph = app.store.getSection(live.id, live.version, first.id).paragraphs.find(p => !p.headingLevel) ||
      app.store.getSection(live.id, live.version, first.id).paragraphs.at(-1);
    app.tx('fixture.completed-answer', state => {
      state.conversations = state.conversations.filter(entry => entry.id !== threadId);
      state.jobs = state.jobs.filter(entry => entry.id !== jobId);
      state.conversations.push({ id: threadId, title: '热阻问答', messages: [{ id: messageId, jobId, text: '接触热阻的来源是什么？' }] });
      state.jobs.push({ id: jobId, kind: 'assistant', status: 'succeeded', conversationId: threadId, messageId,
        binding: { materialId: live.id, chapterId: first.id, paragraphs: [{ index: 0, originalIndex: paragraph.index, text: paragraph.text }] },
        result: { answer: text, citations: [{ paragraph: 0 }], workflowProposal: { rootId, title:'接触面热阻的来源', text, operations: [
          { id:'word',kind:'append',reason:'补充该章节对接触热阻来源的解释。',target:target(first) },
          { id:'term',reason:'在热阻章节补充中英文术语。',term:{name:'TCR',englishName:'Thermal Contact Resistance',chineseName:'接触热阻',definition:text},targets:[target(other)] },
          { id:'link',reason:'从本轮补充内容指向热阻定义。',links:[{from:{kind:'appendedWord'},to:{...target(other),point:'热阻与温差和热流量相关。'}}] },
          { id:'sync',reason:'同步已确认的章节补充。',target:target(first) },
          { id:'quiz',reason:'练习接触热阻的来源。',target:target(first) }
        ]} } });
    });
  }
  seedProposal();
  const args = { threadId, messageId, rootId };
  return { app, base, rootId, file, material, args, seedProposal };
}

test('approved managed proposal writes exact Word links, terms, knowledge and pending questions without touching the original', async t => {
  const { app, file, material, args } = await fixture(t, 'managed');
  const original = await fs.readFile(file);
  const result = await execute(app, 'knowledge.workflow.plan.preview', {
    ...args, actions: ['word','link','term','sync','quiz']
  });
  assert.equal(result.operations.length, 5);
  assert.deepEqual(await fs.readFile(material.filePath), original);
  assert.equal(app.read().questions.length, 0);
  await assert.rejects(execute(app, 'knowledge.workflow.plan.commit', { token: result.token }), { code: 'PREVIEW' });
  const finished = await execute(app, 'knowledge.workflow.plan.commit', { token: result.token, confirmed: true });
  assert.equal(finished.completed.length, 5);
  assert.deepEqual(await fs.readFile(file), original);
  const bytes = await fs.readFile(material.filePath);
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file('word/document.xml').async('string');
  const bookmark = /w:bookmarkStart[^>]*w:name="([^"]+)"/u.exec(xml)?.[1];
  assert.ok(bookmark && xml.includes('w:anchor="' + bookmark + '"'));
  const state = app.read();
  assert.equal(state.questions[0].status, 'pendingReview');
  assert.equal(state.questions[0].sourceId, material.id);
  assert.ok(app.publicState().galaxy.nodes.some(card => card.id === finished.nodeId));
  assert.equal(state.materials.length, 1);
  assert.match((await extract(material.filePath)).text, /Thermal Contact Resistance/);
  assert.match((await extract(material.filePath)).text, /接触热阻/);
  assert.deepEqual(await execute(app, 'knowledge.workflow.plan.commit', { token: result.token, confirmed: true }), finished);
  assert.equal(app.read().questions.length, 1);
});

test('original mode discards stale previews and only changes the source after explicit confirmation', async t => {
  const { app, file, material, args, seedProposal } = await fixture(t, 'original');
  const plan = await execute(app, 'knowledge.workflow.plan.preview', { ...args, actions: ['word'] });
  const thirdPartyEdit = [{ title: '接触热阻', lines: ['已在 Word 中更新。'] }, { title: '热阻', lines: ['热阻与温差和热流量相关。'] }];
  await docx(file, thirdPartyEdit);
  const edited = await fs.readFile(file);
  await assert.rejects(execute(app, 'knowledge.workflow.plan.commit', { token: plan.token, confirmed: true }), { code: 'FILE_CHANGED' });
  assert.deepEqual(await fs.readFile(file), edited);
  const review = await execute(app, 'knowledge.workflow.document.scan', { materialId: material.id });
  await execute(app, 'knowledge.workflow.document.resolve', { materialId: material.id, token: review.token, decision: 'adopt' });
  seedProposal();
  const fresh = await execute(app, 'knowledge.workflow.plan.preview', { ...args, actions: ['word'] });
  await execute(app, 'knowledge.workflow.plan.commit', { token: fresh.token, confirmed: true });
  assert.match((await extract(file)).text, /已在 Word 中更新。[\s\S]*接触面热阻的来源/u);
  assert.deepEqual(await fs.readFile(app.read().proposals[0].backupPath), edited);
});

test('pending Word edits are re-previewed after changing the managed location', async t => {
  const { app, base, rootId, file, material, args, seedProposal } = await fixture(t, 'managed');
  const previous = await fs.readFile(material.filePath);
  const plan = await execute(app, 'knowledge.workflow.plan.preview', { ...args, actions: ['word', 'term'] });
  const directory = path.join(base, '托管副本');
  await fs.mkdir(directory);
  const managedDirectory = await fs.realpath(directory);
  await execute(app, 'knowledge.workflow.document.configure', { rootId, mode: 'managed', managedDirectory });
  await assert.rejects(execute(app, 'knowledge.workflow.plan.commit', { token: plan.token, confirmed: true }), { code: 'FILE_CHANGED' });
  seedProposal();
  const next = await execute(app, 'knowledge.workflow.plan.preview', { ...args, actions: ['word', 'term'] });
  await execute(app, 'knowledge.workflow.plan.commit', { token: next.token, confirmed: true });
  const word = app.read().materials.find(row => row.id === material.id);
  assert.equal(path.dirname(word.filePath), managedDirectory);
  assert.match((await extract(word.filePath)).text, /接触面热阻的来源/u);
  assert.deepEqual(await fs.readFile(material.filePath), previous);
  assert.deepEqual(await fs.readFile(file), previous);
});
