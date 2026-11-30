'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {randomBytes} = require('node:crypto');
const {AppService} = require('../src/core/service.cjs');
const D = require('../src/core/domain.cjs');
const WorkflowBackup = require('../src/core/knowledge-workflow-backup.cjs');
const LearningPackage = require('../src/core/learning-package.cjs');

const password = 'isolated-backup-fixture';
const managedId = 'managed-material';
const externalId = 'external-material';

async function fixture(t, name) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'munin-c-backup-'));
  const data = path.join(directory, name);
  const app = new AppService({directory: data});
  app.seeding = true;
  app.tx('fixture', state => {
    state.knowledge = {band: '测试主题'};
    state.settings.backupMode = 'manual';
  });
  t.after(async () => {
    await app.close();
    const relative = path.relative(os.tmpdir(), directory);
    assert.match(relative, /^munin-c-backup-[^/\\]+$/);
    await fs.rm(directory, {recursive: true, force: true, maxRetries: 3});
  });
  return {directory, data, app};
}

test('统一备份实际还原加密增量、托管文件目录与索引，并按选择保留外部原件', async t => {
  const source = await fixture(t, 'source');
  const target = await fixture(t, 'target');
  const external = path.join(source.directory, 'external');
  const customDirectory = path.join(source.directory, 'Word 副本');
  const managedDir = path.join(customDirectory, 'topic');
  const managedFile = path.join(managedDir, 'One.txt');
  const externalFile = path.join(external, 'Two.txt');
  await Promise.all([fs.mkdir(managedDir, {recursive: true}), fs.mkdir(external)]);
  const largeContents = randomBytes(150_000).toString('base64');
  const outsideContents = '保存在用户目录中的原件';
  await Promise.all([fs.writeFile(managedFile, largeContents), fs.writeFile(externalFile, outsideContents)]);
  const chapter = {id: 'chapter', title: '测试章节', paragraphs: [{index: 0, text: '测试章节内容'}]};
  source.app.tx('fixture.documents', state => {
    state.roots.push({id: 'managed-root', documentMode: 'managed', path: external, managedDirectory: customDirectory});
    state.materials.push(
      {id: managedId, rootId: 'managed-root', name: 'One.txt', extension: 'txt', version: 1, topic: 'band',
        status: 'indexed', hash: D.hash(largeContents), filePath: managedFile, chapters: [{id: chapter.id, title: chapter.title}],
        managedDocument: {formalRelative: 'topic/One.txt', sourceRelative: null, baselineHash: null, baselineProfile: null}},
      {id: externalId, rootId: 'managed-root', name: 'Two.txt', extension: 'txt', version: 1, topic: 'band',
        status: 'indexed', hash: D.hash(outsideContents), filePath: externalFile, chapters: []},
    );
    source.app.store.putSections(managedId, 1, [chapter]);
  });
  const fullFile = path.join(source.directory, '完整.muninpack');
  const deltaFile = path.join(target.directory, '增量.muninpack');
  source.app.io.saveFile = async () => fullFile;
  const full = await WorkflowBackup.create(source.app, {kind: 'full', includeOriginals: true, password});
  assert.equal(full.sourceCount, 2);
  assert.equal(full.sectionCount, 1);
  assert.equal((await WorkflowBackup.status(source.app)).baseName, full.name);
  assert.equal((await WorkflowBackup.preview(source.app, {id: full.id})).checksum, full.checksum);
  source.app.tx('fixture.updated-settings', state => { state.settings.fontSize = 19; });
  source.app.io.saveFile = async () => deltaFile;
  const incremental = await WorkflowBackup.create(source.app, {kind: 'incremental', includeOriginals: false, password});
  assert.equal(incremental.baseName, full.name);
  assert.equal(incremental.sourceCount, 1);
  assert.equal(incremental.missingDocumentCount, 0);
  assert.equal(incremental.excludedSourceCount, 1);
  assert(incremental.size < full.size / 8);
  const outcomes = [deltaFile, fullFile];
  target.app.io.pickPackage = async () => outcomes.shift();
  const {unlockId} = await LearningPackage.pick(target.app);
  const {preview} = await LearningPackage.unlock(target.app, {unlockId, password});
  assert.deepEqual(outcomes, []);
  assert.equal(preview.excludedSourceCount, 1);
  const restored = await LearningPackage.commit(target.app, {batchId: preview.id, expectedRevision: preview.expectedRevision});
  assert.equal(restored.restored, true);
  const state = target.app.read();
  assert.equal(state.settings.fontSize, 19);
  const restoredDoc = state.materials.find(item => item.id === managedId);
  assert.deepEqual(restoredDoc.managedDocument.formalRelative, 'topic/One.txt');
  assert.equal(await fs.readFile(restoredDoc.filePath, 'utf8'), largeContents);
  assert.equal(path.basename(path.dirname(restoredDoc.filePath)), 'topic');
  assert.equal(restoredDoc.needsRebind, false);
  assert.equal(state.roots.find(item => item.id === 'managed-root').path, undefined);
  assert.equal(state.roots.find(item => item.id === 'managed-root').managedDirectory, undefined);
  const {result: location} = await target.app.execute('knowledge.workflow.document.location', {rootId: 'managed-root'});
  assert.equal(path.dirname(path.dirname(restoredDoc.filePath)), location.path);
  assert.ok(path.relative(target.data, location.path).startsWith('restored-documents' + path.sep));
  assert.equal(state.materials.find(item => item.id === externalId).needsRebind, true);
  assert.equal(await fs.readFile(externalFile, 'utf8'), outsideContents);
  await fs.unlink(managedFile);
  source.app.io.saveFile = async () => path.join(source.directory, 'missing-test.muninpack');
  await assert.rejects(WorkflowBackup.create(source.app, {kind: 'full', includeOriginals: false, password}), {code: 'BACKUP_DOCUMENT'});
});
