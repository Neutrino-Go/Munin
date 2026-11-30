'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: wait } = require('node:timers/promises');
const core = '../src/core/';
const { AppService } = require(core + 'service.cjs');
const { docx } = require(core + 'demo.cjs');
const D = require(core + 'domain.cjs');

const exec = (app, action, input) => app.execute(action, input).then(outcome => outcome.result);

async function fixture(t, choose) {
  const tmp = path.resolve(os.tmpdir());
  const directory = await fs.mkdtemp(path.join(tmp, 'munin-workflow-proposal-'));
  const docs = path.join(directory, 'documents');
  await fs.mkdir(docs);
  const app = new AppService({ directory: path.join(directory, 'data'), fetchImpl: async (url, options) => {
    assert.match(url, /^http:\/\/127\.0\.0\.1:16322\/v1\/(?:chat\/completions|responses)$/u);
    const request = JSON.parse(options.body);
    const responses = url.endsWith('/responses');
    const input = responses ? request.input : request.messages[1].content;
    const system = responses ? request.instructions : request.messages[0].content;
    const content = JSON.stringify(choose(JSON.parse(input), { request, system, responses }));
    return Response.json({ model: 'fixture-local',
      ...(responses ? { output_text: content } : { choices: [{ message: { content } }] }),
      usage: { prompt_tokens: 27, completion_tokens: 12, total_tokens: 39 } });
  }});
  app.seeding = true;
  t.after(async () => {
    await app.close();
    if (path.dirname(directory) === tmp && path.basename(directory).startsWith('munin-workflow-proposal-')) {
      await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 });
    }
  });

  const root = await exec(app, 'root.save', { directoryPath: docs, activate: true });
  const topic = await exec(app, 'topic.create', { name: '热管理' });
  const first = path.join(docs, '热传导基础.docx');
  const second = path.join(docs, '热管理术语词典.docx');
  await docx(first, [{ title: '接触热阻', lines: ['固体接触面存在接触热阻。', '温差与热流量可用来判断热阻。'] }, { title: '热阻', lines: ['系统热阻受材料和界面影响。'] }]);
  await docx(second, [{ title: '热学基础', lines: ['热阻表示热量传递受到的阻碍。'] }]);
  const staged = await app.stageFiles([first, second], topic.id, { rootId: root.rootId, rootPath: docs });
  await app.commitMaterials({ batchId: staged.batchId });
  await exec(app, 'knowledge.workflow.document.configure', { rootId: root.rootId, mode: 'original' });
  const connection = { id: 'connection-fixture', name: '本地模拟连接', provider: '本地模型', protocol: 'chat-completions', baseUrl: 'http://127.0.0.1:16322/v1', model: 'fixture-local', jsonMode: 'native', capabilities: ['text','json'], timeout: 15, version: 1 };
  connection.testedFingerprint = D.connectionFingerprint(connection);
  app.tx('fixture.connection', state => {
    state.connections.push(connection);
    state.tasks.find(task => task.id === 'assistant').connectionId = connection.id;
  });
  return app;
}

async function ask(app, text, conversationId) {
  const receipt = await exec(app, 'assistant.send', { text, conversationId });
  for (let count = 0; count < 100; count++) {
    const job = app.read().jobs.find(row => row.id === receipt.id);
    if (job?.error) assert.fail(JSON.stringify(job.error));
    if (job?.status === 'succeeded') return job;
    await wait(10);
  }
  assert.fail('Assistant job never finished');
}

function target(catalog, filename, chapterTitle) {
  const material = catalog.materials.find(doc => doc.materialName === filename);
  const chapter = material.chapters.find(row => row.chapterTitle === chapterTitle);
  return { materialId: material.materialId, chapterId: chapter.chapterId };
}

test('same study conversation stores exact Word, multi-destination term and directional link per response', async t => {
  let second = false;
  const app = await fixture(t, prompt => {
    const catalog = prompt.knowledgeOrganization;
    assert(catalog.rootId);
    assert(!JSON.stringify(catalog).includes('munin-workflow-proposal-'));
    if (second) assert.equal(catalog.previousProposal.title, '接触热阻概念');
    else assert.equal(catalog.previousProposal, undefined);
    const text = second ? '拟补充热阻可由接触引起。' : '接触热阻发生在固体接触面。';
    const title = second ? '热阻影响因素' : '接触热阻概念';
    const existing = target(catalog, '热传导基础.docx', second ? '热阻' : '接触热阻');
    const glossary = target(catalog, '热管理术语词典.docx', '热学基础');
    const reason = '接触热阻是界面热阻的主要来源，适合说明实际的界面传热。';
    const point = catalog.points.find(row => row.text.includes('热阻受材料'));
    const operations = [
      { id: 'word', kind: 'append', reason, target: existing },
      { id: 'term', reason, term: { name: 'TCR', definition: text }, targets: [existing, glossary] },
      ...(point ? [{ id: 'link', reason, links: [{ from: { kind: 'appendedWord', ...existing, point: title },
        to: { materialId: point.materialId, chapterId: point.chapterId, paragraphIndex: point.paragraphIndex, point: '系统热阻' } }] }] : [])
    ];
    second = true;
    return { answer: text, citations: [], workflowProposal: { title, text, operations } };
  });
  const first = await ask(app, '什么是接触热阻？系统热阻受什么影响？');
  assert.equal(first.result.workflowProposal.operations.find(row => row.id === 'word').target.chapterTitle, '接触热阻');
  assert.equal(first.result.workflowProposal.operations.find(row => row.id === 'term').targets.length, 2);
  assert.equal(first.result.workflowProposal.operations.find(row => row.id === 'link').links[0].from.kind, 'appendedWord');
  const next = await ask(app, '把刚才的整理放进热阻一节。', first.conversationId);
  assert.equal(next.result.workflowProposal.operations.find(row => row.id === 'word').target.chapterTitle, '热阻');
  assert.equal(app.read().conversations.length, 1);
  assert.equal(app.read().conversations[0].messages.length, 2);
  assert(!('workflowContext' in app.publicState().jobs.find(row => row.id === next.id)));
});

test('fabricated targets, generic reasons and unsafe folder names do not prevent the regular answer', async t => {
  const app = await fixture(t, ({ knowledgeOrganization: catalog }) => ({ answer: '一般知识回答。', citations: [], workflowProposal: {
    title: '摄影测试', text: '了解快门和光圈。', operations: [
      { id: 'word', kind: 'create', reason: '该主题需要独立整理快门与光圈这两类参数。', title: '曝光基础', topicName: '曝光', areaName: '摄影', subjectName: '相机技术', folders: ['..'], sections: [{ title: '曝光', text: '快门影响进光时间。' }] },
      { id: 'term', reason: '适合补充', term: { name: '曝光', definition: '光线进入相机' }, targets: [target(catalog, '热传导基础.docx', '接触热阻')] },
      { id: 'sync', reason: '该章节集中整理快门原理，适合归为摄影。', target: { materialId: 'not-sent', chapterId: 'n/a' } }
    ]
  }}));
  assert.deepEqual((await ask(app, '什么是曝光？')).result, { answer: '一般知识回答。', citations: [], grounded: false });
});

test('new Word proposal names a concrete topic, folder and sections, then sync and quiz inherit its selected section', async t => {
  const app = await fixture(t, () => ({ answer: '曝光取决于快门与光圈。', citations: [], workflowProposal: {
    title: '曝光基础', text: '快门影响进光时间。', operations: [
      { id: 'word', kind: 'create', reason: '需要单独整理相机的快门与光圈，现有热学文档没有合适的所属主题。', title: '曝光基础', topicName: '曝光', areaId: 'humanities', subjectName: '摄影', folders: ['摄影', '曝光'], sections: [{ title: '快门', text: '快门影响进光时间。' }] },
      { id: 'sync', reason: '将快门对进光时间的影响作为曝光主题下的知识点。', target: { kind: 'newWord', chapterTitle: '快门' } },
      { id: 'quiz', reason: '考查快门与进光时间的直接关系。', target: { kind: 'newWord', chapterTitle: '快门' } }
    ]
  }}));
  const job = await ask(app, '整理一下曝光与快门的概念。');
  const [word, sync, quiz] = job.result.workflowProposal.operations;
  assert.equal(word.topicName, '曝光');
  assert.deepEqual(word.folders, ['摄影', '曝光']);
  assert.deepEqual(sync.target, { kind: 'newWord', title: '曝光基础', topicName: '曝光', chapterTitle: '快门' });
  assert.deepEqual(sync.target, quiz.target);
});

test('study answer safeguards are the same in both adapters and references use sent evidence IDs', async t => {
  const captured = [];
  let invalid = false;
  const app = await fixture(t, (prompt, wire) => {
    const index = prompt.source.paragraphs[0].index;
    captured.push({ prompt, system: wire.system, responses: wire.responses });
    return {
      answer: '**证据不足**。当前片段说明热阻，未定义 ZZK。可补充原文所在行。',
      citations: [{ paragraph: invalid ? 500 : index }],
    };
  });
  const question = '请根据接触热阻的工序语境推测 ZZK 的含义。';
  const first = await ask(app, question);
  app.tx('fixture.responses', state => {
    const connection = { ...state.connections[0], id: 'fixture-responses', protocol: 'responses' };
    connection.testedFingerprint = D.connectionFingerprint(connection);
    state.connections.push(connection);
    state.tasks.find(task => task.id === 'assistant').connectionId = connection.id;
  });
  const second = await ask(app, question);
  assert.deepEqual(captured.map(entry => entry.responses), [false, true]);
  assert.deepEqual(captured[1].prompt, captured[0].prompt);
  assert.equal(captured[1].system, captured[0].system);
  assert.match(captured[0].system, /尚未确认的使用场景都不能直接证明某个展开/u);
  assert.match(captured[0].system, /原文所在行、相邻步骤/u);
  assert.match(captured[0].system, /标准 Markdown/u);
  assert.match(captured[0].system, /平台专用引用标记/u);
  assert.ok(captured[0].prompt.source.paragraphs.every(row => !row.text.includes('ZZK')));
  assert.deepEqual(captured[0].prompt.outputExample.citations, []);
  assert.deepEqual(second.result, first.result);
  assert.equal(second.result.citations[0].paragraph, captured[1].prompt.source.paragraphs[0].index);

  invalid = true;
  const receipt = await exec(app, 'assistant.send', { text: question });
  let job;
  for (let count = 0; count < 100; count++) {
    job = app.read().jobs.find(row => row.id === receipt.id);
    if (job?.error) break;
    await wait(10);
  }
  assert.equal(job?.error?.code, 'MODEL_SCHEMA');
  assert.equal(job?.result, null);
});
