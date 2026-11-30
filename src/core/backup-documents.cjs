'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const D = require('./domain.cjs');
const {EXT_TYPES, MAX_FILE} = require('../adapters/documents.cjs');
const {readStable, inside} = require('../adapters/assistant-attachment-files.cjs');

const MiB = 1024 * 1024;
const LIMITS = {sourceBytes: MAX_FILE, sectionBytes: 64 * MiB, totalBytes: 256 * MiB, sections: 40000,
  materials: 10000, pathDepth: 40, pathLength: 700, figureBytes: 8 * MiB};
const FORMAT = 1;
const HASH = /^[0-9a-f]{64}$/;
const EXTENSION = /^[a-z0-9]{1,8}$/;
const FIGURE_SOURCE = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const MISSING_SOURCE = new Set(['unbound', 'missing', 'unreadable', 'changed', 'limit']);
const WRITEBACK_ORIGINAL = /^document-backups\/source-[a-f0-9-]{36}\.docx$/;
const WRITEBACK_RESTORED = /^restored-documents\/library-[A-Za-z0-9]+\/writeback\/[a-f0-9]{24}\/source\.docx$/;
const own = (object, key) => Object.hasOwn(object, key);
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const id = value => typeof value === 'string' && !!value && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value);
const isoPart = name => typeof name === 'string' && name.length > 0 && name.length <= 255 && name !== '.' && name !== '..' &&
  !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name) && !/[ .]$/.test(name) &&
  !/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³])(?:\.|$)/i.test(name);
const validParts = parts => Array.isArray(parts) && parts.length > 0 && parts.length <= LIMITS.pathDepth &&
  parts.every(isoPart) && parts.join('/').length <= LIMITS.pathLength;

function assert(condition, message) {
  if (!condition) D.fail('BACKUP_DOCUMENT', message);
}

function markPath(paths, rootId, parts) {
  if (rootId === null) return true;
  if (!paths.has(rootId)) paths.set(rootId, {files: new Set(), directories: new Set()});
  const scope = paths.get(rootId);
  const names = parts.map(name => name.normalize('NFC').toLowerCase());
  const file = names.join('/');
  const directories = names.slice(0, -1).map((_, index) => names.slice(0, index + 1).join('/'));
  if (scope.files.has(file) || scope.directories.has(file) || directories.some(directory => scope.files.has(directory))) return false;
  scope.files.add(file);
  for (const directory of directories) scope.directories.add(directory);
  return true;
}

function relativeParts(directory, file) {
  if (!directory || !path.isAbsolute(directory) || !inside(directory, file) || path.relative(directory, file) === '') return null;
  const parts = path.relative(directory, file).split(path.sep);
  return validParts(parts) ? parts : null;
}

function extensionOf(name) {
  return path.extname(name).slice(1).toLowerCase();
}

function sourceLocation(material, roots, paths) {
  const extension = material.extension;
  const basename = path.basename(material.filePath);
  const name = isoPart(basename) && extensionOf(basename) === extension ? basename :
    isoPart(material.name) && extensionOf(material.name) === extension ? material.name : `资料.${extension}`;
  const root = material.rootId == null
    ? roots.find(candidate => candidate.documentMode !== 'managed' && relativeParts(candidate.path, material.filePath))
    : roots.find(candidate => candidate.id === material.rootId);
  if (!root) return {rootId: null, parts: [name]};
  const parts = relativeParts(root.path, material.filePath) ?? [name];
  if (extensionOf(parts.at(-1)) === extension && markPath(paths, root.id, parts)) return {rootId: root.id, parts};
  const uniqueParts = [D.hash(material.id).slice(0, 24), name];
  assert(markPath(paths, root.id, uniqueParts), '资料文件在迁移目录中重名。');
  return {rootId: root.id, parts: uniqueParts};
}

function decodeSource(source) {
  assert(Number.isSafeInteger(source.size) && source.size >= 0 && source.size <= LIMITS.sourceBytes &&
    typeof source.data === 'string' && source.data.length === Math.ceil(source.size / 3) * 4, '备份原文大小无效。');
  const bytes = Buffer.from(source.data, 'base64');
  assert(bytes.length === source.size && bytes.toString('base64') === source.data && D.hash(bytes) === source.hash,
    '备份原文的内容校验失败。');
  return bytes;
}

function sourceReadFailure(error) {
  if (error.code === 'ENOENT') return 'missing';
  if (error.code === 'FILE_CHANGED') return 'changed';
  if (error.code === 'ATTACHMENT_LIMIT') return 'limit';
  return 'unreadable';
}

async function writebackBytes(directory, proposal) {
  if (typeof proposal.backupPath !== 'string' || !path.isAbsolute(proposal.backupPath)) return {reason: 'unbound'};
  try {
    const rootReal = await fs.realpath(directory);
    const parentReal = await fs.realpath(path.dirname(proposal.backupPath));
    const relative = path.relative(rootReal, path.join(parentReal, path.basename(proposal.backupPath))).split(path.sep).join('/');
    if (!WRITEBACK_ORIGINAL.test(relative) && !WRITEBACK_RESTORED.test(relative)) return {reason: 'unbound'};
    const bytes = await readStable(proposal.backupPath, {maxBytes: LIMITS.sourceBytes, rootReal});
    return D.hash(bytes) === proposal.sourceHash ? {bytes} : {reason: 'changed'};
  } catch (error) {
    return {reason: sourceReadFailure(error)};
  }
}

function figureValid(figure, verified) {
  if (!record(figure) || typeof figure.src !== 'string' || !HASH.test(figure.assetId) || figure.src.length > Math.ceil(LIMITS.figureBytes / 3) * 4 + 32) return false;
  if (verified.get(figure.assetId) === figure.src) return true;
  const match = FIGURE_SOURCE.exec(figure.src);
  if (!match) return false;
  const [, format, encoded] = match, bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > LIMITS.figureBytes || bytes.toString('base64') !== encoded || D.hash(bytes) !== figure.assetId) return false;
  const signature = format === 'png' ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) :
    format === 'jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
    format === 'gif' ? bytes.length >= 13 && ['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6)) :
      bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
  if (signature) verified.set(figure.assetId, figure.src);
  return signature;
}

function sectionShape(chapter, verified) {
  if (!record(chapter) || !id(chapter.id) || typeof chapter.title !== 'string' || !Array.isArray(chapter.paragraphs)) return false;
  const seen = new Set();
  for (const paragraph of chapter.paragraphs) {
    if (!record(paragraph) || !Number.isSafeInteger(paragraph.index) || paragraph.index < 0 || seen.has(paragraph.index) ||
      typeof paragraph.text !== 'string' || paragraph.figures !== undefined &&
      (!Array.isArray(paragraph.figures) || paragraph.figures.some(figure => !figureValid(figure, verified)))) return false;
    seen.add(paragraph.index);
  }
  return true;
}

function materialsById(state) {
  assert(Array.isArray(state.materials) && state.materials.length <= LIMITS.materials, '备份资料条目数量无效。');
  const materials = new Map();
  for (const material of state.materials) {
    assert(record(material) && id(material.id) && !materials.has(material.id) &&
      Number.isSafeInteger(material.version) && material.version > 0 && Array.isArray(material.chapters) &&
      material.chapters.every(chapter => record(chapter) && id(chapter.id)) &&
      new Set(material.chapters.map(chapter => chapter.id)).size === material.chapters.length, '备份资料索引无效。');
    materials.set(material.id, material);
  }
  return materials;
}

function managedDocument(material, root) {
  return material.managedDocument !== undefined || root?.documentMode === 'managed' && material.extension === 'docx';
}

function managedParts(material, root) {
  if (!managedDocument(material, root)) return null;
  const metadata = material.managedDocument;
  const parts = metadata?.formalRelative?.split?.('/');
  const sourceParts = metadata?.sourceRelative?.split?.('/');
  assert(root?.documentMode === 'managed' && record(metadata) && validParts(parts) &&
    extensionOf(parts.at(-1)) === material.extension &&
    (metadata.sourceRelative === null || validParts(sourceParts) && extensionOf(sourceParts.at(-1)) === material.extension) &&
    (metadata.baselineHash === null || typeof metadata.baselineHash === 'string' && HASH.test(metadata.baselineHash)) &&
    (metadata.baselineProfile === null || record(metadata.baselineProfile)), '托管文档目录或来源记录无效。');
  return parts;
}

async function managedRoot(service, root, material, state) {
  const Managed = require('./knowledge-managed-documents.cjs');
  await Managed.managedFormal(service, root, material, state);
  const base = Managed.managedBase(service, root, state);
  const realBase = await fs.realpath(base);
  if (!root.managedDirectory) {
    const rootReal = await fs.realpath(service.directory);
    const expectedBase = path.resolve(rootReal, path.relative(service.directory, base));
    assert(inside(rootReal, realBase) && path.relative(expectedBase, realBase) === '', '托管文档路径含有外部链接。');
  }
  return realBase;
}

function validate(payload, manifest) {
  assert(record(manifest) && manifest.version === FORMAT && Array.isArray(manifest.sources) &&
    Array.isArray(manifest.sections) && Array.isArray(manifest.missing) && manifest.sections.length <= LIMITS.sections &&
    manifest.missing.length <= LIMITS.sections + LIMITS.materials, '备份资料清单版本或数量不正确。');
  const materials = materialsById(payload);
  const currentChapters = chapterIds(materials);
  const roots = new Map((payload.roots || []).map(root => [root.id, root]));
  const proposals = new Map((payload.proposals || []).filter(item => item.status === 'written').map(item => [item.id, item]));
  const writebacks = manifest.writebacks ?? [];
  assert(Array.isArray(writebacks) && writebacks.length <= LIMITS.materials, '文档写回备份数量无效。');
  const sources = new Set(), sections = new Map(), missingSources = new Set(), missingSections = new Map();
  const verifiedFigures = new Map(), paths = new Map(), writebackIds = new Set();
  let total = 0;
  const addBytes = bytes => {
    total += bytes;
    assert(total <= LIMITS.totalBytes, '备份原文和文档索引超过 256 MB。');
  };
  for (const source of manifest.sources) {
    const material = record(source) && materials.get(source.materialId);
    const formalParts = material && managedParts(material, roots.get(material.rootId));
    assert(material && !sources.has(source.materialId) && HASH.test(source.hash) && HASH.test(material.hash) &&
      (source.changed === undefined || typeof source.changed === 'boolean') && Boolean(source.changed) === (source.hash !== material.hash) &&
      validParts(source.parts) && typeof material.extension === 'string' && EXTENSION.test(material.extension) &&
      own(EXT_TYPES, material.extension) && extensionOf(source.parts.at(-1)) === material.extension &&
      (source.rootId === null ? source.parts.length === 1 && (!material.rootId || !roots.has(material.rootId)) :
        roots.has(source.rootId) && (!material.rootId || material.rootId === source.rootId)) &&
      (!formalParts || formalParts.join('/') === source.parts.join('/')) &&
      markPath(paths, source.rootId, source.parts), '备份原文或目录引用不正确。');
    assert(Number.isSafeInteger(source.size) && source.size >= 0, '备份原文大小无效。');
    addBytes(source.size);
    decodeSource(source);
    sources.add(source.materialId);
  }
  for (const copy of writebacks) {
    const proposal = record(copy) && proposals.get(copy.proposalId);
    assert(proposal && !writebackIds.has(copy.proposalId) && HASH.test(copy.hash) && copy.hash === proposal.sourceHash &&
      Number.isSafeInteger(copy.size) && copy.size >= 0, '文档写回备份与原提案不匹配。');
    addBytes(copy.size);
    decodeSource(copy);
    writebackIds.add(copy.proposalId);
  }
  for (const section of manifest.sections) {
    const material = record(section) && materials.get(section.materialId);
    assert(material && Number.isSafeInteger(section.version) && section.version > 0 && section.version <= material.version &&
      record(section.chapter) && (section.version !== material.version || currentChapters.get(material.id).has(section.chapter.id)),
      '备份章节与资料版本不匹配。');
    const bytes = Buffer.byteLength(JSON.stringify(section.chapter));
    assert(bytes <= LIMITS.sectionBytes && sectionShape(section.chapter, verifiedFigures), '备份章节内容或插图无效。');
    addBytes(bytes);
    const key = JSON.stringify([material.id, section.version]);
    if (!sections.has(key)) sections.set(key, new Set());
    const indexed = sections.get(key);
    assert(!indexed.has(section.chapter.id), '备份中有重复的章节。');
    indexed.add(section.chapter.id);
  }
  for (const missing of manifest.missing) {
    if (record(missing) && missing.kind === 'writeback') {
      const proposal = proposals.get(missing.proposalId);
      assert(proposal && proposal.materialId === missing.materialId && !writebackIds.has(missing.proposalId) &&
        MISSING_SOURCE.has(missing.reason), '文档写回备份的缺失记录无效。');
      writebackIds.add(missing.proposalId);
      continue;
    }
    const material = record(missing) && materials.get(missing.materialId);
    assert(material, '备份缺失清单中含未知资料。');
    if (missing.kind === 'source') {
      const formalParts = managedParts(material, roots.get(material.rootId));
      const permitted = MISSING_SOURCE.has(missing.reason) || missing.reason === 'excluded' && !formalParts;
      assert(!sources.has(material.id) && !missingSources.has(material.id) && permitted, '原文缺失记录无效。');
      missingSources.add(material.id);
    } else {
      assert(missing.kind === 'section' && missing.reason === 'missing' && material.chapters.some(chapter => chapter.id === missing.chapterId),
        '章节缺失记录无效。');
      const indexed = sections.get(JSON.stringify([material.id, material.version]));
      if (!missingSections.has(material.id)) missingSections.set(material.id, new Set());
      const absent = missingSections.get(material.id);
      assert(!indexed?.has(missing.chapterId) && !absent.has(missing.chapterId), '备份中有重复的缺失章节记录。');
      absent.add(missing.chapterId);
    }
  }
  for (const [materialId, material] of materials) {
    assert(sources.has(materialId) || missingSources.has(materialId), '备份缺少资料的原文或缺失记录。');
    const indexed = sections.get(JSON.stringify([materialId, material.version]));
    for (const chapter of material.chapters) assert(indexed?.has(chapter.id) || missingSections.get(materialId)?.has(chapter.id),
      '备份缺少当前章节索引。');
  }
  return manifest;
}

function chapterIds(materials) {
  return new Map([...materials].map(([id, material]) => [id, new Set(material.chapters.map(chapter => chapter.id))]));
}

async function collect(service, state, {allowMissing = false, includeOriginals = true, requireManaged = false} = {}) {
  const materials = materialsById(state), roots = [...(state.roots || [])].sort((a, b) => (b.path?.length || 0) - (a.path?.length || 0));
  const rootsById = new Map(roots.map(root => [root.id, root]));
  const currentChapters = chapterIds(materials);
  const manifest = {version: FORMAT, sources: [], sections: [], writebacks: [], missing: []};
  const paths = new Map(), sections = new Set();
  let total = 0;
  function addBytes(bytes) {
    total += bytes;
    assert(total <= LIMITS.totalBytes, '备份原文和文档索引超过 256 MB。');
  }
  const rows = service.store.db.prepare('SELECT material_id, version, id, json FROM document_sections ORDER BY material_id, version, id');
  for (const row of rows.iterate()) {
    const material = materials.get(row.material_id);
    if (!material || row.version > material.version || row.version === material.version && !currentChapters.get(material.id).has(row.id)) continue;
    const bytes = Buffer.byteLength(row.json);
    assert(manifest.sections.length < LIMITS.sections && bytes <= LIMITS.sectionBytes, '备份章节超出大小或数量限制。');
    addBytes(bytes);
    const chapter = D.safeJSON(row.json);
    assert(chapter.id === row.id, '资料章节标识与数据库索引不一致。');
    manifest.sections.push({materialId: row.material_id, version: row.version, chapter});
    if (row.version === material.version) sections.add(JSON.stringify([row.material_id, row.id]));
  }
  function missing(material, kind, reason, chapterId) {
    if (requireManaged && managedDocument(material, rootsById.get(material.rootId))) {
      D.fail('BACKUP_DOCUMENT', `无法完整备份托管文档「${material.name}」。请检查文件和章节索引。`);
    }
    manifest.missing.push({materialId: material.id, kind, reason, ...(chapterId && {chapterId})});
  }
  for (const material of materials.values()) {
    for (const chapter of material.chapters) if (!sections.has(JSON.stringify([material.id, chapter.id]))) missing(material, 'section', 'missing', chapter.id);
    const root = rootsById.get(material.rootId);
    const formalParts = managedParts(material, root);
    if (!formalParts && !includeOriginals) {
      missing(material, 'source', 'excluded');
      continue;
    }
    if (typeof material.filePath !== 'string' || !path.isAbsolute(material.filePath) || !own(EXT_TYPES, material.extension)) {
      missing(material, 'source', 'unbound');
      continue;
    }
    let bytes;
    try {
      const rootReal = formalParts ? await managedRoot(service, root, material, state) : undefined;
      bytes = await readStable(material.filePath, {maxBytes: LIMITS.sourceBytes, rootReal});
    } catch (error) {
      missing(material, 'source', sourceReadFailure(error));
      continue;
    }
    const hash = D.hash(bytes);
    addBytes(bytes.length);
    if (formalParts) assert(markPath(paths, material.rootId, formalParts), '托管文档在迁移目录中重名。');
    const location = formalParts ? {rootId: material.rootId, parts: formalParts} : sourceLocation(material, roots, paths);
    manifest.sources.push({materialId: material.id, ...location, hash,
      ...(hash !== material.hash && {changed: true}), size: bytes.length, data: bytes.toString('base64')});
  }
  for (const proposal of state.proposals || []) {
    if (proposal.status !== 'written' || !proposal.backupPath) continue;
    const {bytes, reason} = await writebackBytes(service.directory, proposal);
    if (!bytes) {
      manifest.missing.push({materialId: proposal.materialId, proposalId: proposal.id, kind: 'writeback', reason});
      continue;
    }
    addBytes(bytes.length);
    manifest.writebacks.push({proposalId: proposal.id, hash: proposal.sourceHash, size: bytes.length, data: bytes.toString('base64')});
  }
  if (!allowMissing && manifest.missing.length) {
    const names = [...new Set(manifest.missing.map(item => materials.get(item.materialId)?.name || item.materialId || '文档写回备份'))];
    D.fail('BACKUP_DOCUMENT', `有 ${names.length} 份资料的原文或索引缺失、已变更或不可读取。请更新索引或重新绑定后再导出：${names.slice(0, 8).join('、')}${names.length > 8 ? '等' : ''}`,
      {missing: manifest.missing});
  }
  return validate(state, manifest);
}

async function stage(service, payload, manifest) {
  validate(payload, manifest);
  const materials = D.clone(payload.materials), roots = D.clone(payload.roots), proposals = D.clone(payload.proposals || []);
  const sources = new Map(manifest.sources.map(source => [source.materialId, source]));
  const writebacks = new Map((manifest.writebacks || []).map(copy => [copy.proposalId, copy]));
  const incompleteSections = new Set(manifest.missing.filter(item => item.kind === 'section').map(item => item.materialId));
  const createdFiles = [], createdDirectories = [], existingDirectories = new Set(), rootPaths = new Map();
  const dataRoot = await fs.realpath(service.directory);
  const base = path.join(dataRoot, 'restored-documents');
  const directoryKey = directory => process.platform === 'win32' ? directory.toLowerCase() : directory;
  let restoreDirectory;

  async function rollback() {
    const failures = [];
    for (const file of [...createdFiles].reverse()) {
      try { await fs.unlink(file); } catch (error) { if (error.code !== 'ENOENT') failures.push(error.code); }
    }
    for (const directory of [...createdDirectories].reverse()) {
      try { await fs.rmdir(directory); } catch (error) { if (error.code !== 'ENOENT') failures.push(error.code); }
    }
    if (failures.length) D.fail('RECOVERY', '备份恢复后的暂存原文清理未完成。');
  }

  async function makeDirectory(directory) {
    const key = directoryKey(directory);
    if (existingDirectories.has(key)) return;
    if (directory !== base) await makeDirectory(path.dirname(directory));
    try {
      await fs.mkdir(directory, {mode: 0o700});
      if (directory !== base) createdDirectories.push(directory);
    } catch (error) {
      if (error.code !== 'EEXIST' || directory !== base) throw error;
    }
    const stat = await fs.lstat(directory);
    assert(stat.isDirectory() && !stat.isSymbolicLink() && inside(dataRoot, await fs.realpath(directory)), '原文恢复目录无效。');
    existingDirectories.add(key);
  }

  async function writeFile(file, source) {
    assert(inside(restoreDirectory, file), '原文路径超出恢复目录。');
    await makeDirectory(path.dirname(file));
    const bytes = decodeSource(source), handle = await fs.open(file, 'wx', 0o600);
    createdFiles.push(file);
    try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
    assert(D.hash(await readStable(file, {maxBytes: LIMITS.sourceBytes, rootReal: restoreDirectory})) === source.hash, '已恢复的原文文件校验失败。');
  }

  try {
    if (sources.size || writebacks.size) {
      await makeDirectory(base);
      restoreDirectory = await fs.mkdtemp(path.join(base, 'library-'));
      assert(inside(base, await fs.realpath(restoreDirectory)), '原文恢复目录无效。');
      createdDirectories.push(restoreDirectory);
      existingDirectories.add(directoryKey(restoreDirectory));
    }
    for (const material of materials) {
      delete material.filePath;
      delete material.restoredSourceChange;
      material.needsRebind = true;
      const source = sources.get(material.id);
      if (!source) continue;
      const directory = source.rootId === null ? path.join(restoreDirectory, 'materials', D.hash(material.id).slice(0, 24)) :
        path.join(restoreDirectory, 'roots', D.hash(source.rootId).slice(0, 24));
      const file = path.resolve(directory, ...source.parts);
      assert(inside(directory, file), '原文路径超出恢复目录。');
      await writeFile(file, source);
      material.filePath = file;
      material.needsRebind = false;
      if (source.changed) {
        material.restoredSourceChange = {indexedHash: material.hash, sourceHash: source.hash};
      } else {
        if (material.status === 'missing' && !incompleteSections.has(material.id)) material.status = 'indexed';
        material.size = source.size;
      }
      if (source.rootId !== null) rootPaths.set(source.rootId, directory);
    }
    for (const proposal of proposals) {
      delete proposal.backupPath;
      const archived = writebacks.get(proposal.id);
      if (!archived) continue;
      const file = path.join(restoreDirectory, 'writeback', D.hash(proposal.id).slice(0, 24), 'source.docx');
      await writeFile(file, archived);
      proposal.backupPath = file;
    }
    for (const root of roots) {
      delete root.path;
      delete root.previousPaths;
      delete root.managedDirectory;
      const directory = root.documentMode !== 'managed' && rootPaths.get(root.id);
      root.needsRebind = !directory;
      if (directory) root.path = directory;
    }
  } catch (error) {
    await rollback();
    if (error instanceof D.AppError) throw error;
    D.fail('BACKUP_DOCUMENT', '无法写入原文恢复目录，请检查磁盘空间和目录权限。');
  }

  function writeSections() {
    service.store.db.exec('DELETE FROM document_sections');
    const byVersion = new Map();
    for (const {materialId, version, chapter} of manifest.sections) {
      const key = JSON.stringify([materialId, version]);
      if (!byVersion.has(key)) byVersion.set(key, {materialId, version, chapters: []});
      byVersion.get(key).chapters.push(chapter);
    }
    for (const {materialId, version, chapters} of byVersion.values()) service.store.putSections(materialId, version, chapters);
  }

  return {materials, roots, proposals, writeSections, rollback};
}

module.exports = {collect, validate, stage, LIMITS};
