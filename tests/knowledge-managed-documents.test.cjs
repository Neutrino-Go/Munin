'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const { AppService } = require('../src/core/service.cjs');
const { docx } = require('../src/core/demo.cjs');
const { extractDocument } = require('../src/adapters/document-service.cjs');
const { revise } = require('../src/adapters/workflow-word.cjs');

const base = path.resolve(__dirname, '../.local/managed-document-tests');
const call = async (app, action, input) => (await app.execute(action, input)).result;
const documentAction = (app, action, input) => call(app, 'knowledge.workflow.document.' + action, input);
const styleBody = (xml, text) => xml.replace('<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>',
 '<w:p><w:pPr><w:spacing w:after="180"/></w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="宋体"/><w:sz w:val="24"/></w:rPr><w:t>' + text + '</w:t></w:r></w:p>');

async function updatePackage(filePath, update) {
 const archive = await JSZip.loadAsync(await fs.readFile(filePath));
 await update(archive);
 await fs.writeFile(filePath, await archive.generateAsync({ type: 'nodebuffer' }));
}

async function fixture(t, unassigned = false, compactDocumentPaths = false) {
 await fs.mkdir(base, { recursive: true });
 const dir = await fs.mkdtemp(path.join(base, 'case-'));
 const root = path.join(dir, 'originals');
 await fs.mkdir(root);
 let pick;
 let pickedDirectory;
 let pickerOptions;
 const appDirectory = compactDocumentPaths ? path.join(dir, 'Munin') : undefined;
 const app = new AppService({ directory: path.join(appDirectory || dir, 'data'), compactDocumentPaths, io: {
  pickFiles: async () => pick ? [pick] : [],
  pickDirectory: async options => { pickerOptions = options; return pickedDirectory; }
 } });
 t.after(async () => {
  await app.close();
  assert.ok(path.resolve(dir).startsWith(base + path.sep));
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
 });
 const { rootId } = await call(app, 'root.save', { directoryPath: root });
 const { id: topic } = await call(app, 'topic.create', { name: '学习资料' });
 const source = path.join(root, 'Word.docx');
 const write = (filePath, lines) => docx(filePath, [{ title: '正文', lines }]);
 const original = ['首段原文', '第二个独立段落不变', '末段原文'];
 await write(source, original);
 const batch = await app.stageFiles([source], topic, unassigned ? undefined : { rootId, rootPath: root });
 await app.commitMaterials({ batchId: batch.batchId });
 const materialId = app.read().materials[0].id;
 const material = () => app.read().materials.find(row => row.id === materialId);
 const configure = (mode, options) => documentAction(app, 'configure', { rootId, mode, ...options });
 const scan = () => documentAction(app, 'scan', { materialId });
 const resolve = (scan, decision, text) => documentAction(app, 'resolve', { materialId, token: scan.token, decision, text });
 return { app, dir, root, rootId, source, topic, original, materialId, material, configure, scan, resolve, write,
  select: file => { pick = file; }, chooseDirectory: directory => { pickedDirectory = directory; },
  pickerOptions: () => pickerOptions };
}

test('a new portable install writes the first copy directly in its short default folder and separates other roots', async t => {
 const f = await fixture(t, false, true);
 const defaultPath = path.join(f.dir, 'Munin', 'data', 'managed-documents');
 const location = await documentAction(f.app, 'location', { rootId: f.rootId });
 assert.equal(location.defaultPath, defaultPath);
 assert.equal(location.path, defaultPath);
 await f.configure('managed');
 assert.equal(f.material().filePath, path.join(defaultPath, 'Word.docx'));

 const sourceDirectory = path.join(f.dir, 'second-originals');
 await fs.mkdir(sourceDirectory);
 const source = path.join(sourceDirectory, 'Word.docx');
 await f.write(source, ['同名文档，其他目录的正文']);
 const { rootId } = await call(f.app, 'root.save', { directoryPath: sourceDirectory });
 await documentAction(f.app, 'configure', { rootId, mode: 'managed' });
 const staged = await f.app.stageFiles([source], f.topic, {rootId, rootPath: sourceDirectory});
 await f.app.commitMaterials({batchId: staged.batchId});
 const state = f.app.read();
 const second = state.materials.find(material => material.rootId === rootId);
 assert.match(path.relative(f.app.directory, second.filePath), /^managed-document-roots[/\\]/);
 assert.deepEqual(await fs.readFile(second.filePath), await fs.readFile(source));
 assert.deepEqual(await fs.readFile(f.material().filePath), await fs.readFile(f.source));
 const manifest = await require('../src/core/backup-documents.cjs').collect(f.app, state, {requireManaged:true});
 assert.equal(manifest.sources.length, 2);
 assert.deepEqual(manifest.sources.map(row => row.parts), [['Word.docx'], ['Word.docx']]);
});

test('managed location can be chosen, used, relocated and restored to its app default', async t => {
 const f = await fixture(t);
 const location = () => documentAction(f.app, 'location', { rootId: f.rootId });
 const pick = () => documentAction(f.app, 'location.pick', { rootId: f.rootId });
 const savedRoot = () => f.app.read().roots.find(root => root.id === f.rootId);
 const { defaultPath } = await location();
 assert.equal((await location()).path, defaultPath);
 assert.deepEqual(await pick(), { cancelled: true });
 assert.equal(f.pickerOptions().defaultPath, defaultPath);
 const firstDirectory = await fs.realpath(await fs.mkdir(path.join(f.dir, 'copies'), { recursive: true }));
 const secondDirectory = await fs.realpath(await fs.mkdir(path.join(f.dir, 'new-copies'), { recursive: true }));
 f.chooseDirectory(firstDirectory);
 assert.deepEqual(await pick(), { path: firstDirectory });
 assert.equal((await location()).path, defaultPath);
 const expectedRootVersion = savedRoot().version;
 const change = { managedDirectory: firstDirectory, expectedRootVersion, operationKey: 'managed-location-test' };
 const receipt = await f.configure('managed', change);
 assert.deepEqual(await f.configure('managed', change), receipt);
 await assert.rejects(f.configure('managed', { ...change, managedDirectory: secondDirectory }), { code: 'OPERATION' });
 assert.equal((await location()).path, firstDirectory);
 assert.equal(f.material().filePath, path.join(firstDirectory, 'Word.docx'));
 await assert.rejects(f.configure('managed', { managedDirectory: secondDirectory, expectedRootVersion }), { code: 'CONFLICT' });
 await assert.rejects(call(f.app, 'root.save', { directoryPath: firstDirectory }), { code: 'PATH' });
 await assert.rejects(f.configure('managed', { managedDirectory: f.root }), { code: 'PATH' });
 const originalBytes = await fs.readFile(f.source);
 const conflict = path.join(secondDirectory, 'Word.docx');
 await fs.writeFile(conflict, 'other file');
 await assert.rejects(f.configure('managed', { managedDirectory: secondDirectory }), { code: 'CONFLICT' });
 assert.equal((await location()).path, firstDirectory);
 assert.equal(await fs.readFile(conflict, 'utf8'), 'other file');
 await fs.unlink(conflict);
 await f.configure('managed', { managedDirectory: secondDirectory });
 assert.equal(f.material().filePath, conflict);
 assert.equal((await f.scan()).kind, 'unchanged');
 assert.deepEqual(await fs.readFile(conflict), originalBytes);
 assert.deepEqual(await fs.readFile(path.join(firstDirectory, 'Word.docx')), originalBytes);
 await f.configure('managed', { managedDirectory: null });
 assert.equal(f.material().filePath, path.join(defaultPath, 'Word.docx'));
 assert.equal((await location()).path, defaultPath);
 assert.equal(savedRoot().managedDirectory, undefined);
 assert.deepEqual(await fs.readFile(f.source), originalBytes);
});

test('managed mode combines independent changes and preserves external Word, history and formal paths', async t => {
 const f = await fixture(t);
 const first = f.material();
 await f.configure('managed');
 const formal = f.material().filePath;
 assert.notEqual(formal, f.source);
 assert.deepEqual(await fs.readFile(formal), await fs.readFile(f.source));
 const localLines = ['正式版首段', f.original[1], f.original[2]];
 await f.write(formal, localLines);
 const local = await extractDocument(formal);
 f.app.tx('fixture.formal-edit', state => {
  const material = state.materials[0];
  Object.assign(material, { hash: local.hash, version: 2 });
  f.app.store.putSections(material.id, 2, local.chapters);
 });
 await f.write(f.source, [f.original[0], f.original[1], '原文件末段']);
 const sourceArchive = await JSZip.loadAsync(await fs.readFile(f.source));
 sourceArchive.file('word/settings.xml', '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:zoom w:percent="95"/></w:settings>');
 await fs.writeFile(f.source, await sourceArchive.generateAsync({ type: 'nodebuffer' }));
 const externalBytes = await fs.readFile(f.source);
 const scan = await f.scan();
 assert.equal(scan.kind, 'external');
 assert.equal(scan.changes[0].kind, 'clean');
 await f.resolve(scan, 'adopt');
 assert.equal(f.material().id, first.id);
 assert.equal(f.material().version, 3);
 assert.equal(f.material().filePath, formal);
 assert.equal((await f.scan()).kind, 'unchanged');
 assert.deepEqual(await fs.readFile(f.source), externalBytes);
 assert.match(await (await JSZip.loadAsync(await fs.readFile(formal))).file('word/settings.xml').async('string'), /95/);
 assert.ok(f.app.store.getSections(first.id, 1).length);
 assert.match((await extractDocument(formal)).text, /正式版首段[\s\S]*原文件末段/);
});

test('managed Word review carries source-styled supplements through unrelated original package updates', async t => {
 const f = await fixture(t);
 const documentXml = 'word/document.xml';
 const sourceWithStyle = async () => updatePackage(f.source, async archive => {
  archive.file(documentXml, styleBody(await archive.file(documentXml).async('string'), f.original[0]));
 });
 await sourceWithStyle();
 await f.configure('original');
 await f.resolve(await f.scan(), 'adopt');
 await f.configure('managed');
 const formal = f.material().filePath;
 const planned = await revise(await fs.readFile(formal), {
  insertions: [{ index: 1, lines: ['正式版补充'], key: 'supplement' }],
  terms: [], bookmarks: [], links: []
 });
 await fs.writeFile(formal, planned.bytes);
 await f.resolve(await f.scan(), 'adopt');
 await f.write(f.source, [f.original[0], f.original[1], '更新的外部末段']);
 await sourceWithStyle();
 await updatePackage(f.source, async archive => {
  archive.file('word/settings.xml', '<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>');
 });
 const scan = await f.scan();
 assert.equal(scan.kind, 'external');
 await f.resolve(scan, 'adopt');
 const archive = await JSZip.loadAsync(await fs.readFile(formal));
 assert.match(await archive.file(documentXml).async('string'), /<w:spacing w:after="180"\/><\/w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="宋体"\/><w:sz w:val="24"\/><\/w:rPr><w:t[^>]*>正式版补充<\/w:t>/u);
 assert.match((await extractDocument(formal)).text, /正式版补充[\s\S]*更新的外部末段/u);
 assert.ok(archive.file('word/settings.xml'));
});

test('single styled paragraph can be reconciled manually using the original formatting', async t => {
 const f = await fixture(t);
 const documentXml = 'word/document.xml';
 await f.configure('managed');
 const formal = f.material().filePath;
 await f.write(formal, ['正式版首段', f.original[1], f.original[2]]);
 await f.resolve(await f.scan(), 'adopt');
 await f.write(f.source, ['原件修改首段', f.original[1], f.original[2]]);
 await updatePackage(f.source, async archive => {
  archive.file(documentXml, styleBody(await archive.file(documentXml).async('string'), '原件修改首段'));
 });
 const scan = await f.scan();
 assert.equal(scan.kind, 'conflict');
 assert.equal(scan.canManual, true);
 await f.resolve(scan, 'manual', '经核对后的正式版首段');
 const archive = await JSZip.loadAsync(await fs.readFile(formal));
 const result = await archive.file(documentXml).async('string');
 assert.match(result, /<w:spacing w:after="180"\/><\/w:pPr><w:r><w:rPr><w:rFonts w:eastAsia="宋体"\/><w:sz w:val="24"\/><\/w:rPr><w:t[^>]*>经核对后的正式版首段<\/w:t>/u);
});

test('managed conflict requires a fresh review and can retain the local and accept independent external edits', async t => {
 const f = await fixture(t);
 await f.configure('managed');
 const formal = f.material().filePath;
 await f.write(formal, ['运用本地改法', f.original[1], f.original[2]]);
 const edited = await f.scan();
 assert.equal(edited.kind, 'external');
 await f.resolve(edited, 'adopt');
 assert.equal(f.material().version, 2);
 assert.equal((await f.scan()).kind, 'unchanged');
 await f.write(f.source, ['外部冲突', f.original[1], '外部独立更新']);
 const review = await f.scan();
 assert.equal(review.kind, 'conflict');
 assert.equal(review.canManual, true);
 await f.write(f.source, ['更新后的外部冲突', f.original[1], '外部独立更新']);
 await assert.rejects(f.resolve(review, 'adopt'), { code: 'FILE_CHANGED' });
 await f.resolve(await f.scan(), 'keep');
 assert.match((await extractDocument(formal)).text, /运用本地改法[\s\S]*外部独立更新/);
 assert.equal((await f.scan()).kind, 'unchanged');
 await assert.rejects(f.configure('original'), { code: 'CONFLICT' });
});

test('root update discovers new Word documents and separately reviews managed changes', async t => {
 const f = await fixture(t);
 await f.configure('managed');
 const formal = f.material().filePath;
 await f.write(f.source, ['原件新增内容']);
 const another = path.join(f.root, '新文档.docx');
 await f.write(another, ['新的 Word 文件']);
 const { batchId } = await call(f.app, 'material.update.scan', { rootId: f.rootId });
 await f.app.materialUpdateTasks.get(batchId);
 const batch = f.app.read().batches.find(row => row.id === batchId);
 assert.deepEqual(Object.fromEntries(batch.items.map(row => [row.name, row.change])), { 'Word.docx': 'modified', '新文档.docx': 'new' });
 const discovered = batch.items.find(row => row.change === 'new');
 await call(f.app, 'material.update.apply', { batchId, selectedIds: [discovered.id], topics: { [discovered.id]: f.topic } });
 const added = f.app.read().materials.find(row => row.name === '新文档.docx');
 assert.notEqual(added.filePath, another);
 assert.equal(added.managedDocument.sourceRelative, '新文档.docx');
 assert.equal(f.material().filePath, formal);
 assert.equal((await f.scan()).kind, 'external');
});

test('original mode attaches previously imported Word to the root and reindexes it; managed mode can reconnect it', async t => {
 const f = await fixture(t, true);
 assert.equal(f.material().rootId, null);
 await f.configure('original');
 assert.equal(f.material().rootId, f.rootId);
 await f.write(f.source, ['直接编辑原文件']);
 const bytes = await fs.readFile(f.source);
 const original = await f.scan();
 assert.equal(original.kind, 'external');
 await f.resolve(original, 'adopt');
 assert.deepEqual(await fs.readFile(f.source), bytes);
 const version = f.material().version;
 await f.configure('managed');
 const actual = path.join(f.root, '原文件迁移.docx');
 await fs.rename(f.source, actual);
 assert.equal((await f.scan()).kind, 'missing');
 assert.match((await extractDocument(f.material().filePath)).text, /直接编辑原文件/);
 f.select(actual);
 assert.equal((await documentAction(f.app, 'relink', { materialId: f.materialId })).kind, 'unchanged');
 assert.equal(f.material().version, version);
});
