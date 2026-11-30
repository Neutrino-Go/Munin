'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const D = require('./domain.cjs');
const Word = require('../adapters/workflow-word.cjs');
const Templates = require('../adapters/word-template.cjs');
const { extractDocument } = require('../adapters/document-service.cjs');
const { MAX_FILE } = require('../adapters/documents.cjs');
const Managed = require('./knowledge-managed-documents.cjs');
const Closed = require('./closed-round.cjs');
const Tasks = require('./task-switches.cjs');

const previewAction = 'knowledge.workflow.plan.preview';
const commitAction = 'knowledge.workflow.plan.commit';
const labels = { word: '补入 Word', term: '补充术语', link: '添加超链接', sync: '同步 Munin 知识点', quiz: '生成待审练习题' };
const previewLifetime = 30 * 60 * 1000;
const textKey = value => String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ');

function answerFor(service, state, input) {
  const thread = service.find(state, 'conversations', input.threadId, '问答会话');
  if (thread.archivedAt) D.fail('STATUS', '请先恢复已归档的问答会话。');
  const message = thread.messages.find(entry => entry.id === input.messageId);
  const job = state.jobs.find(entry => entry.id === message?.jobId && entry.kind === 'assistant' &&
    entry.conversationId === thread.id && entry.messageId === message.id && entry.status === 'succeeded');
  const proposal = job?.result?.workflowProposal;
  if (!proposal?.operations?.length) D.fail('WORKFLOW', '这条回答没有可执行的知识整理方案。');
  const references = (job.result.citations || []).flatMap(({ paragraph }) => {
    const ref = job.binding?.paragraphs?.find(entry => entry.index === paragraph);
    const material = state.materials.find(entry => entry.id === (ref?.materialId || job.binding?.materialId));
    if (!material || !ref) return [];
    return [{ materialId: material.id, materialName: material.name, chapterId: ref.chapterId || job.binding?.chapterId,
      paragraphIndex: ref.sourceIndex ?? ref.originalIndex, excerpt: String(ref.text || '').slice(0, 220) }];
  });
  return { job, proposal, references };
}

async function readFile(file) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_FILE) D.fail('DOCUMENT', '资料不是普通文件，或超过 Word 可处理的大小。');
    return await fs.readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function assertCurrent(service, root, material, write) {
  try {
    if (material.status !== 'indexed' || !material.filePath || material.needsRebind) D.fail('REBIND', '该资料需要先完成索引或重新绑定。');
    if (write) {
      if (material.extension !== 'docx') D.fail('UNSUPPORTED', '写入章节和 Word 超链接需要 .docx 文件。');
      if (root.documentMode === 'managed' && !material.managedDocument) D.fail('REBIND', '请先为该资料建立 Munin 副本。');
      if (material.managedDocument && root.documentMode !== 'managed') D.fail('REBIND', '资料仍在使用 Munin 副本，请先检查编辑权限。');
      if (root.documentMode === 'original') {
        const [base, actual] = await Promise.all([root.path, material.filePath].map(file => fs.realpath(file).catch(error => {
          if (['ENOENT', 'ENOTDIR'].includes(error.code)) D.fail('REBIND', '找不到文档或资料根目录，请先重新绑定。');
          throw error;
        })));
        if (!Managed.relativeInside(base, actual)) D.fail('PATH', '文档路径已指向资料根目录之外。');
      }
    }
    await Managed.assertSourceReviewed(service, material);
    const bytes = await readFile(material.filePath);
    if (!bytes || D.hash(bytes) !== material.hash) D.fail('FILE_CHANGED', '正式文档已变化，请先核对差异。');
    return bytes;
  } catch (error) {
    if (error instanceof D.AppError) error.details = { ...error.details, materialId: material.id, materialName: material.name };
    throw error;
  }
}

function rootFor(service, state, id) {
  const root = service.find(state, 'roots', id, '资料根目录');
  if (!['original', 'managed'].includes(root.documentMode)) D.fail('WORKFLOW_MODE', '请先为资料根目录选择编辑权限。');
  if (root.documentMode === 'original' && (!root.path || root.needsRebind)) D.fail('REBIND', '请先重新绑定资料根目录。');
  return root;
}

function verifyRoot(root, expected) {
  if (root.version !== expected.version || root.documentMode !== expected.documentMode ||
      root.path !== expected.path || root.managedDirectory !== expected.managedDirectory) {
    D.fail('FILE_CHANGED', '保存位置或编辑权限已变化，请重新预览。');
  }
}

function pathSegment(value, limit) {
  if (typeof value !== 'string' || !value || value.length > limit || !value.isWellFormed() ||
      /[<>:"/\\|?*\x00-\x1f\x7f\ufffe\uffff]|[. ]$/u.test(value) || /^\./u.test(value) ||
      value.trim() !== value || /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³]|CONIN\$|CONOUT\$)(?:\.|$)/iu.test(value)) {
    D.fail('PATH', '建议的文件夹或文稿名称无效，请在对话中要求重新整理。');
  }
  return value;
}

async function vacant(state, file) {
  if (state.materials.some(material => material.filePath && !path.relative(material.filePath, file))) {
    D.fail('CONFLICT', '已有同名资料，请在对话中调整新文稿名称。');
  }
  const exists = await fs.lstat(file).then(() => true, error => error.code === 'ENOENT' ? false : Promise.reject(error));
  if (exists) D.fail('CONFLICT', '保存位置已有同名文件，请在对话中调整新文稿名称。');
}

function topicFor(state, operation) {
  if (operation.topicId) {
    if (!D.hasTopic(D.topicCatalog(state), operation.topicId) || state.knowledge[operation.topicId] !== operation.topicName) {
      D.fail('TOPIC_REQUIRED', '建议的主题已变化，请在对话中重新生成整理方案。');
    }
    return { id: operation.topicId, name: operation.topicName };
  }
  const existing = Object.entries(state.knowledge).find(([, name]) => D.topicNameKey(name) === D.topicNameKey(operation.topicName));
  if (existing) D.fail('TOPIC_DUPLICATE', '建议的主题名称已存在，请在对话中确认归属。');
  const name = require('./topics.cjs').nameFor(state, operation.topicName);
  const catalog = require('./galaxy-appearance.cjs').catalog(state);
  const field = catalog.fields.find(entry => entry.id === operation.areaId || entry.key === operation.areaId || entry.name === operation.areaName);
  const subject = catalog.subjects.find(entry => entry.fieldId === field?.id && (entry.key === operation.subjectId || entry.name === operation.subjectName));
  return { id: D.id('topic'), name, create: true, fieldId: field?.id, domain: subject?.name || operation.subjectName };
}

async function prepareNew(state, service, root, operation, templateId) {
  if (!Templates.validTemplateId(templateId)) D.fail('VALIDATION', '请选择 Word 模板。');
  if (!operation.sections?.length || operation.rootId !== root.id) D.fail('VALIDATION', '新文稿缺少章节或保存位置。');
  const title = operation.title.replace(/\.docx$/iu, '');
  const filename = pathSegment(title, 100) + '.docx';
  const relative = [...(operation.folders || []).map(part => pathSegment(part, 80)), filename].join('/');
  const file = await Managed.formalPathFor(service, root, relative);
  await vacant(state, file);
  const text = operation.sections.map(section => '# ' + section.title + '\n' + section.text).join('\n\n');
  const bytes = await Templates.generate(templateId, title, text);
  return { id: D.id('material'), rootId: root.id, filePath: file, name: filename,
    topic: topicFor(state, operation), templateId, relative, title, bytes, sections: operation.sections };
}

function newTarget(document, target) {
  if (!document) D.fail('VALIDATION', '请同时勾选建议的新建 Word 文稿。');
  const title = target.chapterTitle || document.sections[0].title;
  if (document.sections.filter(section => section.title === title).length !== 1) D.fail('ANCHOR', '新文稿中的建议章节无法唯一定位。');
  return { document, chapter: { title }, anchor: { chapterTitle: title, ...(target.point ? { point: target.point } : {}) } };
}

function existingTarget(service, state, root, target) {
  const material = service.find(state, 'materials', target.materialId, '目标资料');
  if (material.rootId !== root.id) D.fail('WORKFLOW_MODE', '建议的资料不在当前编辑权限范围内。');
  if (material.version !== target.materialVersion || material.hash !== target.sourceHash) {
    D.fail('FILE_CHANGED', '“' + material.name + '”的索引已变化，请在对话中生成新版整理方案。', { materialId: material.id, materialName: material.name });
  }
  const chapter = service.store.getSection(material.id, material.version, target.chapterId);
  if (!chapter?.paragraphs.length) D.fail('ANCHOR', '建议的章节已无法定位。', { materialId: material.id });
  const last = chapter.paragraphs.at(-1);
  return { material, chapter, last, referenceIndex: target.referenceIndex };
}

function pointIndex(target, resolved) {
  const chapter = resolved.chapter;
  if (Number.isInteger(target.paragraphIndex)) {
    const paragraph = chapter.paragraphs.find(entry => entry.index === target.paragraphIndex);
    if (paragraph) return paragraph.index;
    D.fail('ANCHOR', '超链接所指的段落已变化。');
  }
  const point = textKey(target.point);
  if (!point) D.fail('ANCHOR', '超链接没有确切的知识点。');
  const exact = chapter.paragraphs.filter(entry => textKey(entry.text) === point);
  if (exact.length === 1) return exact[0].index;
  const matching = chapter.paragraphs.filter(entry => textKey(entry.text).includes(point));
  if (matching.length === 1) return matching[0].index;
  D.fail('ANCHOR', '超链接所指的知识点无法唯一定位。', { materialId: resolved.material.id });
}

function linkPath(from, to) {
  const relative = path.relative(path.dirname(from), to);
  return path.isAbsolute(relative) ? pathToFileURL(to).href : relative.split(path.sep).map(encodeURIComponent).join('/');
}

function quizDrafts(title, content, operation) {
  if (operation.questions?.length) return operation.questions;
  return [{ title: '请用自己的话说明「' + title + '」的要点。', type: '简答', rubric: content.slice(0, 5000) }];
}

function prune(plans) {
  const oldest = Date.now() - previewLifetime;
  for (const [token, plan] of plans) if (plan.createdAt < oldest && !plan.running) plans.delete(token);
  if (plans.size < 32) return;
  const first = [...plans].find(([, plan]) => !plan.running);
  if (!first) D.fail('BUSY', '还有整理操作正在执行，请稍后重试。');
  plans.delete(first[0]);
}

const changesFor = () => ({ insertions: [], terms: [], bookmarks: [], links: [] });
const place = target => [target.material?.name || target.document.name, target.chapter.title].filter(Boolean).join(' · ');

async function preview(service, plans, input) {
  const state = service.read();
  Closed.enforce(state, previewAction, input);
  const { job, proposal, references } = answerFor(service, state, input);
  const root = rootFor(service, state, proposal.rootId);
  if (input.rootId && input.rootId !== root.id) D.fail('WORKFLOW_MODE', '此整理方案属于另一个资料根目录。');
  const selections = Array.isArray(input.actions) ? [...new Set(input.actions)] : [];
  const available = job.result.workflowResolved || proposal.operations;
  const byId = new Map(available.map(operation => [operation.id, operation]));
  const completed = new Set((job.result.workflowCompleted || []).map(item => typeof item === 'string' ? item : item.id));
  if (!selections.length || selections.some(action => !Object.hasOwn(labels, action) || !byId.has(action) || completed.has(action))) {
    D.fail('VALIDATION', '请勾选这条回答中尚未完成的整理操作。');
  }
  if (selections.includes('quiz')) Tasks.assertEnabled(state, 'questions');
  const word = selections.includes('word') ? byId.get('word') : null;
  const newDocument = word?.kind === 'create' ? await prepareNew(state, service, root, word, input.templateId) : null;
  const sources = new Map();
  const documents = new Map();
  const token = D.id('plan');
  const sourceBase = root.documentMode === 'original' ? await fs.realpath(root.path) : null;
  const operations = [];
  let newFile;
  let appended;
  let sync;
  let quiz;
  const questions = [];

  function draft(target) {
    const id = target.material?.id || target.document.id;
    if (!documents.has(id)) documents.set(id, { id, target, changes: changesFor() });
    return documents.get(id);
  }

  function resolve(target, write = false) {
    if (target?.kind === 'newWord') return newTarget(newDocument, target);
    if (!target) D.fail('ANCHOR', '整理操作缺少具体文档与章节。');
    const existing = existingTarget(service, state, root, target);
    const old = sources.get(existing.material.id);
    sources.set(existing.material.id, { material: existing.material, write: write || old?.write === true });
    return existing;
  }

  function endpoint(target) {
    if (target.kind === 'appendedWord') {
      if (!appended) D.fail('VALIDATION', '请同时勾选补入 Word。');
      return { ...appended, anchor: { inserted: 'word' } };
    }
    const result = resolve(target, true);
    if (!result.document) result.anchor = pointIndex(target, result);
    return result;
  }

  const body = proposal.text;
  const title = proposal.title;
  if (word?.kind === 'append') {
    appended = resolve(word.target, true);
    const lines = [title, ...body.split(/\r?\n/u).map(line => line.trim()).filter(Boolean)];
    draft(appended).changes.insertions.push({ index: appended.last.index, lines, key: 'word' });
  }
  if (newDocument) {
    newFile = draft(newTarget(newDocument, {}));
  }

  for (const id of selections) {
    const operation = byId.get(id);
    const view = { id, title: labels[id], reason: operation.reason, content: title + '\n\n' + body };
    switch (id) {
      case 'word':
        view.path = newDocument ? newDocument.filePath : place(appended);
        if (newDocument) {
          view.title = '新建《' + newDocument.title + '》';
          view.content = newDocument.topic.name + '\n\n' + newDocument.sections.map(section => section.title + '\n' + section.text).join('\n\n');
        }
        break;
      case 'term': {
        const { term } = operation;
        const targets = operation.targets.map(target => resolve(target, true));
        if (targets.some(target => !target.material)) D.fail('ANCHOR', '请选择可定位的现有术语章节。');
        const origin = appended ? place(appended) : newDocument ? newDocument.name : 'Munin 问答 · ' + title;
        for (const [index, target] of targets.entries()) {
          draft(target).changes.terms.push({ index: target.last.index, chapterIndexes: target.chapter.paragraphs.map(p => p.index), term, origin, key: 'term:' + index });
        }
        view.path = targets.map(place).join('\n');
        view.content = [term.name, term.englishName, term.chineseName, term.definition].filter(Boolean).join('\n');
        break;
      }
      case 'link': {
        const paths = [];
        const names = [];
        for (const [index, item] of operation.links.entries()) {
          const from = endpoint(item.from);
          const to = endpoint(item.to);
          const source = draft(from);
          const destination = draft(to);
          const name = 'Munin_' + D.hash(token + ':' + index).slice(0, 27);
          const label = item.label || item.to.point || to.chapter.title;
          const external = source.id !== destination.id ? linkPath((from.material || from.document).filePath, (to.material || to.document).filePath) : '';
          if (!external && D.equal(from.anchor, to.anchor)) D.fail('ANCHOR', '超链接的起点与终点相同。');
          destination.changes.bookmarks.push({ anchor: to.anchor, name });
          source.changes.links.push({ anchor: from.anchor, name, label, external });
          names.push(label);
          paths.push(place(from) + ' → ' + place(to));
        }
        view.path = paths.join('\n');
        view.content = names.join('\n');
        break;
      }
      case 'sync':
        sync = resolve(operation.target);
        view.path = [sync.material ? state.knowledge[sync.material.topic] : sync.document.topic.name, sync.chapter.title].join(' / ');
        break;
      case 'quiz':
        quiz = resolve(operation.target);
        questions.push(...quizDrafts(title, body, operation));
        view.path = ['题库', quiz.material ? state.knowledge[quiz.material.topic] : quiz.document.topic.name, quiz.chapter.title].join(' / ');
        view.content = questions.map(question => question.title + '\n评分依据 · ' + question.rubric).join('\n\n');
        break;
    }
    operations.push(view);
  }

  for (const source of sources.values()) source.bytes = await assertCurrent(service, root, source.material, source.write);
  const edits = [];
  for (const change of documents.values()) {
    const target = change.target;
    const material = target.material;
    const doc = target.document;
    const draftBytes = material ? sources.get(material.id).bytes : doc.bytes;
    const result = change === newFile && !change.changes.links.length && !change.changes.bookmarks.length
      ? { bytes: draftBytes } : await Word.revise(draftBytes, change.changes);
    edits.push({ id: change.id, file: (material || doc).filePath, expected: material?.hash ?? null,
      anchorIndex: target.last?.index, chapterId: target.chapter.id, ...result });
  }
  for (const source of sources.values()) delete source.bytes;
  if (newDocument) delete newDocument.bytes;
  const anchor = appended || sync || quiz;
  const plan = { token, createdAt: Date.now(), edits, root, sourceBase, sources, newDocument, appended, sync, quiz,
    title, body, operations, references, questions, threadId: input.threadId, messageId: input.messageId, jobId: job.id,
    proposalHash: D.hash([proposal, available]) };
  prune(plans);
  plans.set(token, plan);
  return { token, summary: anchor ? place(anchor) : newDocument?.filePath || title, operations, references,
    before: appended?.last.text, after: appended ? '章节内补充' : undefined, reviewRequired: references.length === 0 };
}

function verifySources(state, plan) {
  for (const { material } of plan.sources.values()) {
    const live = state.materials.find(entry => entry.id === material.id);
    if (!live || live.rootId !== plan.root.id || live.filePath !== material.filePath ||
        live.version !== material.version || live.hash !== material.hash || live.topic !== material.topic) {
      D.fail('FILE_CHANGED', '文档索引已变化，请重新预览。', { materialId: material.id });
    }
  }
}

function verifyProposal(service, state, plan) {
  const { job, proposal } = answerFor(service, state, plan);
  if (job.id !== plan.jobId || D.hash([proposal, job.result.workflowResolved || proposal.operations]) !== plan.proposalHash ||
      (job.result.workflowCompleted || []).some(item => plan.operations.some(view => view.id === item.id || view.id === item))) {
    D.fail('CONFLICT', '整理方案已执行或发生变化，请重新检查。');
  }
  return job;
}

async function prepareFiles(service, plan, staged) {
  const backups = path.join(service.directory, 'document-backups');
  if (plan.edits.some(entry => entry.expected)) await fs.mkdir(backups, { recursive: true });
  for (const document of plan.edits) {
    await fs.mkdir(path.dirname(document.file), { recursive: true });
    const temporary = path.join(path.dirname(document.file), '.munin-' + D.id('stage') + '.docx');
    const entry = { ...document, temporary };
    staged.push(entry);
    await fs.writeFile(temporary, document.bytes, { flag: 'wx' });
    entry.extracted = await extractDocument(temporary);
    // An unheaded document's initial chapter name comes from the real filename.
    for (const chapter of entry.extracted.chapters) {
      const fallback = path.parse(entry.temporary).name;
      if (chapter.title === fallback) chapter.title = path.parse(entry.file).name;
      if (chapter.outlinePath?.[0] === fallback) chapter.outlinePath[0] = path.parse(entry.file).name;
    }
    const original = await readFile(document.file);
    if ((original ? D.hash(original) : null) !== document.expected) D.fail('FILE_CHANGED', '有文档在预览后发生变更，请重新核对。', { materialId: entry.id });
    if (original) {
      entry.backupPath = path.join(backups, D.id('source') + '.docx');
      await fs.writeFile(entry.backupPath, original, { flag: 'wx' });
    }
  }
}

async function applyFiles(staged) {
  for (const entry of staged) {
    const current = await readFile(entry.file);
    if ((current ? D.hash(current) : null) !== entry.expected) D.fail('FILE_CHANGED', '有文档在写入前发生变更，请重新核对。', { materialId: entry.id });
    if (entry.expected) await fs.rename(entry.temporary, entry.file);
    else {
      try {
        await fs.link(entry.temporary, entry.file);
      } catch (error) {
        if (!['EXDEV', 'ENOSYS', 'ENOTSUP', 'EPERM'].includes(error.code)) throw error;
        await fs.copyFile(entry.temporary, entry.file, constants.COPYFILE_EXCL);
      }
    }
    entry.applied = true;
  }
}

async function rollback(staged) {
  const missing = [];
  for (const entry of [...staged].reverse().filter(item => item.applied)) {
    try {
      const current = await readFile(entry.file);
      if (!current || D.hash(current) !== entry.extracted.hash) throw new Error('Changed again');
      if (!entry.backupPath) await fs.unlink(entry.file);
      else {
        const temporary = entry.file + '.' + D.id('recovery') + '.tmp';
        try {
          await fs.copyFile(entry.backupPath, temporary, constants.COPYFILE_EXCL);
          await fs.rename(temporary, entry.file);
        } finally {
          await fs.unlink(temporary).catch(() => {});
        }
      }
    } catch {
      missing.push(entry.backupPath || entry.file);
    }
  }
  if (missing.length) D.fail('RECOVERY', '自动恢复需要人工核对，保护副本或受影响文件：' + missing.join('、'));
}

function publishTopic(state, doc) {
  const topic = doc.topic;
  if (topic.create) {
    require('./topics.cjs').nameFor(state, topic.name);
    if (Object.keys(state.knowledge).length >= 1000) D.fail('LIMIT', '主题数量已达上限。');
    state.knowledge[topic.id] = topic.name;
    state.system.mapTopicIds = [...new Set([...(state.system.mapTopicIds || []), topic.id])];
    if (topic.fieldId && topic.domain) {
      const Subjects = require('./subjects.cjs');
      const subject = Subjects.resolve(state, topic);
      state.galaxy.assignments[topic.id] = Subjects.assigned(subject,
        { materialId: doc.id, reason: '确认问答整理的新文稿归属' }, 'model');
    }
  } else if (state.knowledge[topic.id] !== topic.name) D.fail('CONFLICT', '知识主题已变化，请重新预览。');
}

function indexDocument(service, state, root, entry, plan) {
  const { extracted } = entry;
  let material = state.materials.find(item => item.id === entry.id);
  if (!material) {
    const doc = plan.newDocument;
    if (doc?.id !== entry.id || state.materials.some(item => item.filePath && !path.relative(item.filePath, entry.file))) {
      D.fail('CONFLICT', '文件已加入资料库，请重新预览。');
    }
    publishTopic(state, doc);
    material = { id: entry.id, rootId: root.id, topic: doc.topic.id, name: doc.name, filePath: entry.file,
      version: 0, createdAt: D.now(), wordTemplateId: doc.templateId };
    if (root.documentMode === 'managed') material.managedDocument = Managed.newManagedDocument(doc.relative);
    state.materials.push(material);
  }
  const oldVersion = material.version++;
  Object.assign(material, { type: extracted.type, extension: extracted.extension, hash: extracted.hash, size: extracted.size,
    modifiedAt: extracted.modifiedAt, updatedAt: D.now(), status: 'indexed', supported: extracted.supported,
    chapters: extracted.chapters.map(({ id, title, paragraphs, headingLevel, outlinePath, hierarchyKnown }) => ({
      id, title, paragraphCount: paragraphs.length, headingLevel, outlinePath, hierarchyKnown
    })) });
  service.store.putSections(material.id, material.version, extracted.chapters);
  if (entry.backupPath) state.proposals.push({
    id: D.id('proposal'), status: 'written', materialId: material.id, chapterId: entry.chapterId,
    paragraphIndex: entry.anchorIndex, sourceHash: entry.expected, materialVersion: oldVersion, text: plan.body,
    reason: '问答整理', version: 1, backupPath: entry.backupPath, writtenAt: D.now(), updatedAt: D.now()
  });
  for (const question of state.questions.filter(item => item.sourceId === material.id && item.status !== 'archived')) {
    if (question.status !== 'approved') continue;
    question.status = 'needsVerification';
    question.reviewReason = '问答整理更新原文后，请核对关联章节。';
  }
}

function indexTarget(service, state, staged, target, appended) {
  const id = target.material?.id || target.document.id;
  const material = service.find(state, 'materials', id, '目标资料');
  const entry = staged.find(item => item.id === id);
  let chapter;
  let paragraph;
  if (target.document) {
    chapter = entry?.extracted.chapters.find(item => item.title === target.chapter.title);
    paragraph = chapter?.paragraphs[1] || chapter?.paragraphs[0];
  } else {
    const fromAppend = appended?.material.id === id && appended.chapter.id === target.chapter.id;
    const first = entry?.remapped?.[target.chapter.paragraphs[0].index];
    const index = fromAppend ? entry?.inserted?.['word:body'] : target.referenceIndex;
    chapter = entry?.extracted.chapters.find(item => item.paragraphs.some(p => p.index === first)) ||
      service.store.getSection(id, material.version, target.chapter.id);
    if (Number.isInteger(index)) paragraph = chapter?.paragraphs.find(p => p.index ===
      (!fromAppend && entry?.remapped ? entry.remapped[index] : index));
  }
  if (!chapter?.paragraphs.length || chapter.title !== target.chapter.title) D.fail('ANCHOR', '文档写入后无法定位建议的章节。');
  return { material, chapter, paragraph };
}

function advanceTargets(service, state, plan, staged, job) {
  const available = job.result.workflowResolved || job.result.workflowProposal.operations;
  const completeIds = new Set(plan.operations.map(operation => operation.id));
  const remaining = available.filter(operation => !completeIds.has(operation.id));
  if (!remaining.length || !staged.length) return;

  function move(target, kind) {
    const created = target.kind === 'newWord';
    const appended = target.kind === 'appendedWord';
    const id = created ? plan.newDocument?.id : target.materialId;
    const entry = staged.find(item => item.id === id);
    if (!entry) return target;
    const live = service.find(state, 'materials', id, '目标资料');
    let chapter;
    let paragraphIndex;
    let referenceIndex;
    if (created) {
      chapter = entry.extracted.chapters.find(item => item.title === target.chapterTitle);
      if (!chapter) return target;
      referenceIndex = chapter.paragraphs[1]?.index;
      if (target.point) {
        const point = textKey(target.point).toLowerCase();
        const exact = chapter.paragraphs.filter(p => textKey(p.text).toLowerCase() === point);
        const matching = exact.length === 1 ? exact : chapter.paragraphs.filter(p => textKey(p.text).toLowerCase().includes(point));
        if (matching.length !== 1) return target;
        paragraphIndex = matching[0].index;
      }
    } else {
      const original = service.store.getSection(id, target.materialVersion, target.chapterId);
      if (!original?.paragraphs.length || target.sourceHash !== entry.expected) return target;
      const first = entry.remapped?.[original.paragraphs[0].index];
      chapter = entry.extracted.chapters.find(item => item.paragraphs.some(p => p.index === first));
      if (!chapter) return target;
      if (appended) {
        if (plan.appended?.material.id !== id || plan.appended.chapter.id !== target.chapterId) return target;
        paragraphIndex = entry.inserted?.word;
      } else if (Number.isInteger(target.paragraphIndex)) {
        paragraphIndex = entry.remapped?.[target.paragraphIndex];
      }
      if (['sync', 'quiz'].includes(kind)) {
        referenceIndex = plan.appended?.material.id === id && plan.appended.chapter.id === target.chapterId
          ? entry.inserted?.['word:body'] : entry.remapped?.[target.referenceIndex];
      }
    }
    return { materialId: live.id, materialName: live.name, materialVersion: live.version, sourceHash: live.hash,
      topicId: live.topic, topicName: state.knowledge[live.topic], chapterId: chapter.id, chapterTitle: chapter.title,
      ...(target.point ? { point: target.point } : {}),
      ...(Number.isInteger(paragraphIndex) ? { paragraphIndex } : {}),
      ...(Number.isInteger(referenceIndex) ? { referenceIndex } : {}) };
  }

  job.result.workflowResolved = remaining.map(operation => {
    if (operation.target) return { ...operation, target: move(operation.target, operation.id) };
    if (operation.targets) return { ...operation, targets: operation.targets.map(target => move(target, operation.id)) };
    if (operation.links) return { ...operation, links: operation.links.map(link => ({ ...link,
      from: move(link.from, operation.id), to: move(link.to, operation.id) })) };
    return operation;
  });
}

function applySync(service, state, staged, plan) {
  const { material, chapter, paragraph } = indexTarget(service, state, staged, plan.sync, plan.appended);
  const bullets = plan.body.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const nodeId = D.id('conversation-card');
  const refs = paragraph ? [{ chapterId: chapter.id, paragraphIndex: paragraph.index }] :
    plan.references.filter(ref => ref.materialId === material.id && ref.chapterId === chapter.id &&
      ref.excerpt && chapter.paragraphs.find(p => p.index === ref.paragraphIndex)?.text.startsWith(ref.excerpt))
      .map(({ chapterId, paragraphIndex }) => ({ chapterId, paragraphIndex }));
  (material.workflowCards ||= []).push({
    id: nodeId, title: plan.title, group: chapter.title, conclusion: bullets[0].slice(0, 700),
    details: bullets.slice(1, 6).map(line => line.slice(0, 700)), caution: '',
    materialId: material.id, version: material.version, sourceHash: material.hash, references: refs,
    confirmedAnswer: { threadId: plan.threadId, messageId: plan.messageId, jobId: plan.jobId, references: plan.references, text: plan.body }
  });
  return { material, nodeId };
}

function applyQuiz(service, state, staged, plan, linked) {
  const { material, chapter, paragraph } = indexTarget(service, state, staged, plan.quiz, plan.appended);
  const questionIds = [];
  for (const draft of plan.questions) {
    const question = { ...draft, id: D.id('question'), topic: material.topic, options: [], status: 'pendingReview', version: 1,
      updatedAt: D.now(), workflowEvidence: { materialId: material.id, chapterId: chapter.id, text: plan.body, references: plan.references } };
    if (paragraph) Object.assign(question, { sourceId: material.id, anchorId: chapter.id, sourceParagraphIndex: paragraph.index,
      sourceHash: material.hash, sourceVersion: material.version });
    if (linked?.material.id === material.id) question.knowledgeNodeIds = [linked.nodeId];
    const errors = D.validateQuestion(question, state.materials, state.knowledge);
    if (errors.length) D.fail('VALIDATION', errors.join('，'));
    question.code = D.allocateCode(state);
    question.versionId = question.id + '@1';
    require('./question-labels.cjs').assign(question);
    state.questions.push(question);
    questionIds.push(question.id);
  }
  return { material, questionIds };
}

function commitState(service, plan, staged, input) {
  return service.tx(commitAction, state => {
    Closed.enforce(state, commitAction, input);
    const root = rootFor(service, state, plan.root.id);
    verifyRoot(root, plan.root);
    verifySources(state, plan);
    const job = verifyProposal(service, state, plan);
    if (plan.quiz) Tasks.assertEnabled(state, 'questions');
    for (const entry of staged) indexDocument(service, state, root, entry, plan);
    const linked = plan.sync ? applySync(service, state, staged, plan) : null;
    const drafted = plan.quiz ? applyQuiz(service, state, staged, plan, linked) : null;
    if (linked || staged.length) require('./galaxy.cjs').layout(state);
    const materialId = plan.newDocument?.id || plan.appended?.material.id || linked?.material.id || drafted?.material.id || staged[0]?.id;
    const completed = plan.operations.map(operation => ({ id: operation.id, title: operation.title }));
    (job.result.workflowCompleted ||= []).push(...completed);
    advanceTargets(service, state, plan, staged, job);
    return { token: plan.token, completed, materialId, nodeId: linked?.nodeId, questionIds: drafted?.questionIds || [],
      ...(plan.newDocument ? { path: plan.newDocument.filePath, filename: plan.newDocument.name } : {}) };
  }, input);
}

async function verifyCreationPath(service, state, root, plan) {
  if (!plan.newDocument) return;
  const file = await Managed.formalPathFor(service, root, plan.newDocument.relative);
  if (path.relative(file, plan.newDocument.filePath)) D.fail('FILE_CHANGED', '新文稿保存位置已变化，请重新预览。');
  await vacant(state, file);
}

async function commit(service, plans, input) {
  if (input.confirmed !== true) D.fail('PREVIEW', '请核对内容后确认预览。');
  const replay = service.store.operation(input.operationKey, commitAction);
  if (replay) {
    if (replay.token !== input.token) D.fail('OPERATION', '此操作键已用于另一份整理方案。');
    return replay;
  }
  const plan = plans.get(input.token);
  if (!plan || Date.now() - plan.createdAt >= previewLifetime) D.fail('PREVIEW', '整理预览已过期，请重新预览。');
  if (plan.result) return plan.result;
  if (plan.running || service.knowledgeWorkflowWriting) D.fail('BUSY', '另一个整理操作正在执行。');
  plan.running = true;
  service.knowledgeWorkflowWriting = true;
  const staged = [];
  let written = false;
  try {
    return await Managed.withDocumentLocationLock(service, () => Managed.withDocumentLock(service, plan.root.id, async () => {
      try {
        const state = service.read();
        Closed.enforce(state, commitAction, input);
        const root = rootFor(service, state, plan.root.id);
        verifyRoot(root, plan.root);
        verifyProposal(service, state, plan);
        verifySources(state, plan);
        if (plan.quiz) Tasks.assertEnabled(state, 'questions');
        if (plan.sourceBase && path.relative(plan.sourceBase, await fs.realpath(root.path))) {
          D.fail('FILE_CHANGED', '资料根目录已指向其他位置，请重新预览。');
        }
        await verifyCreationPath(service, state, root, plan);
        for (const { material, write } of plan.sources.values()) await assertCurrent(service, root, material, write);
        await prepareFiles(service, plan, staged);
        await verifyCreationPath(service, state, root, plan);
        for (const { material, write } of plan.sources.values()) await assertCurrent(service, root, material, write);
        await applyFiles(staged);
        plan.result = commitState(service, plan, staged, input);
        written = true;
        plan.edits = [];
        return plan.result;
      } catch (error) {
        if (!written) await rollback(staged);
        throw error;
      }
    }));
  } finally {
    await Promise.allSettled(staged.map(entry => fs.unlink(entry.temporary)));
    plan.running = false;
    service.knowledgeWorkflowWriting = false;
  }
}

function commands(service) {
  const plans = new Map();
  return { [previewAction]: input => preview(service, plans, input), [commitAction]: input => commit(service, plans, input) };
}

module.exports = { commands };
