'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const { MAX_FILE, zipText } = require('../adapters/documents.cjs');
const { formattingElements, editableParagraphFormat, formattedParagraph, addText } = require('../adapters/word-format.cjs');
const { extractDocument } = require('../adapters/document-service.cjs');
const { atomicWrite } = require('../adapters/backup.cjs');
const { fail, hash, id, now } = require('./domain.cjs');
const Closed = require('./closed-round.cjs');

const documentPart = 'word/document.xml';
const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const serializer = new XMLSerializer();
const portableWordElements = new Set(['p', 'r', 'rPr', 't', 'color', 'u', 'bookmarkStart', 'bookmarkEnd', 'hyperlink']);
const locationLock = Symbol('managed document locations');

function relativeInside(base, target) {
 const relative = path.relative(base, target);
 if (relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
  return relative.split(path.sep).join('/');
 }
 return null;
}

function pathWithin(base, relative) {
 if (!base || typeof relative !== 'string' || !relative || relative.split('/').some(part =>
  part === '..' || part === '.' || !part || /[\\:\u0000-\u001f]/.test(part)
 )) fail('PATH', '文档的相对路径无效。');
 const target = path.resolve(base, ...relative.split('/'));
 if (!relativeInside(base, target)) fail('PATH', '文档路径超出资料目录。');
 return target;
}

async function accessiblePath(base, relative, existing, exact = false) {
 const target = pathWithin(base, relative);
 if (existing) {
  const [actualBase, actualFile] = await Promise.all([fs.realpath(base), fs.realpath(target)]);
  if (!relativeInside(actualBase, actualFile)) fail('PATH', '文档链接指向了资料目录之外。');
  return actualFile;
 }
 let ancestor = path.dirname(target);
 while (ancestor !== path.resolve(base)) {
  try {
   const actual = await fs.realpath(ancestor);
   const actualBase = await fs.realpath(base);
   if (!relativeInside(actualBase, actual)) fail('PATH', '文档目录指向了资料目录之外。');
   if (exact && path.relative(path.resolve(actualBase, path.relative(base, ancestor)), actual)) {
    fail('PATH', '正式文档目录含有其他位置的链接。');
   }
   break;
  } catch (error) {
   if (error.code !== 'ENOENT') throw error;
   ancestor = path.dirname(ancestor);
  }
 }
 return target;
}

async function readFile(filePath) {
 const before = await fs.stat(filePath);
 if (!before.isFile() || before.size > MAX_FILE) fail('DOCUMENT', '请选择不超过 40 MB 的文档。');
 const bytes = await fs.readFile(filePath);
 const after = await fs.stat(filePath);
 if (bytes.length > MAX_FILE || before.size !== after.size || before.mtimeMs !== after.mtimeMs) {
  fail('FILE_CHANGED', '文件在读取过程中发生变化，请重新检查。');
 }
 return { bytes, hash: hash(bytes) };
}

async function readSource(root, relative) {
 if (!root?.path || !relative) return null;
 try {
  return await readFile(await accessiblePath(root.path, relative, true));
 } catch (error) {
  if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
  throw error;
 }
}

function vaultKey(rootId) {
 return hash(rootId).slice(0, 24);
}

function defaultManagedBase(service, root, state) {
 const base = path.join(service.directory, 'managed-documents');
 if (!service.compactDocumentPaths) return path.join(base, vaultKey(root.id));
 // Keep the first root simple and put additional roots in a separate tree.
 const first = (state || service.read()).roots[0];
 return first?.id === root.id ? base : path.join(service.directory, 'managed-document-roots', vaultKey(root.id));
}

function managedBase(service, root, state) {
 if (root.managedDirectory) return root.managedDirectory;
 state ||= service.read();
 const defaultPath = defaultManagedBase(service, root, state);
 const backups = path.join(service.directory, 'restored-documents');
 const existing = state.materials.find(material => material.rootId === root.id &&
  material.managedDocument?.formalRelative && material.filePath &&
  relativeInside(backups, material.filePath));
 if (!existing) return defaultPath;
 const segments = existing.managedDocument.formalRelative.split('/');
 const base = segments.reduce(directory => path.dirname(directory), existing.filePath);
 return relativeInside(backups, base) && pathWithin(base, existing.managedDocument.formalRelative) === path.resolve(existing.filePath)
  ? base : defaultPath;
}

function directoriesOverlap(left, right) {
 return !path.relative(left, right) || relativeInside(left, right) || relativeInside(right, left);
}

function assertRootOutsideManaged(state, directory) {
 if (state.roots.some(root => root.managedDirectory && directoriesOverlap(root.managedDirectory, directory))) {
  fail('PATH', '资料根目录与副本保存路径重叠。请选择独立的文件夹。');
 }
}

function assertManagedOutsideRoots(state, directory, rootId) {
 if (state.roots.some(root => root.path && directoriesOverlap(root.path, directory))) {
  fail('PATH', '副本保存路径与资料根目录重叠。请选择独立的文件夹。');
 }
 if (state.roots.some(root => root.id !== rootId && root.managedDirectory && directoriesOverlap(root.managedDirectory, directory))) {
  fail('PATH', '此文件夹与其他资料根目录的副本保存路径重叠。');
 }
}

async function checkedManagedDirectory(service, root, state, input) {
 if (input === null) return null;
 if (typeof input !== 'string' || !input.trim() || input.length > 1000 ||
  /[\u0000-\u001f\u007f]/.test(input) || !path.isAbsolute(input.trim())) {
  fail('PATH', '请选择有效的副本保存文件夹。');
 }
 const requested = path.resolve(input.trim());
 if (!path.relative(defaultManagedBase(service, root, state), requested)) return null;
 let directory;
 try {
  directory = await fs.realpath(requested);
  if (!(await fs.stat(directory)).isDirectory()) fail('PATH', '请选择副本保存文件夹。');
  await fs.access(directory, fs.constants.W_OK);
 } catch {
  fail('PATH', '副本保存文件夹不存在或无法写入。请选择可写入的文件夹。');
 }
 const dataDirectory = await fs.realpath(service.directory);
 if (directoriesOverlap(dataDirectory, directory)) fail('PATH', '请选择独立于 Munin 数据目录的文件夹，或使用默认位置。');
 assertManagedOutsideRoots(state, directory, root.id);
 for (const original of state.roots) {
  if (!original.path) continue;
  const real = await fs.realpath(original.path).catch(error => {
   if (['ENOENT', 'ENOTDIR'].includes(error.code)) return original.path;
   throw error;
  });
  if (directoriesOverlap(real, directory)) fail('PATH', '副本保存路径与资料根目录重叠。请选择独立的文件夹。');
 }
 return directory;
}

async function validateManagedDirectory(directory) {
 const real = await fs.realpath(directory);
 if (path.relative(directory, real)) fail('PATH', '副本保存路径已变化，请重新选择文件夹。');
 return real;
}

async function formalPathFor(service, root, relative, selectedBase) {
 if (root.documentMode !== 'managed') {
  if (!root.path) fail('REBIND', '请先绑定资料根目录。');
  return accessiblePath(root.path, relative, false);
 }
 const base = selectedBase || managedBase(service, root);
 if (root.managedDirectory) await validateManagedDirectory(base);
 const target = await accessiblePath(base, relative, false, true);
 const existing = await fs.realpath(target).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
 });
 if (existing) {
  const realBase = await fs.realpath(base);
  if (path.relative(pathWithin(realBase, relative), existing)) fail('PATH', '正式文档路径含有其他文件的链接。');
 }
 if (root.managedDirectory) return target;
 const appRoot = await fs.realpath(service.directory);
 let ancestor = base;
 while (ancestor !== path.dirname(appRoot)) {
  try {
   const actual = await fs.realpath(ancestor);
   if (actual !== appRoot && !relativeInside(appRoot, actual)) fail('PATH', '托管目录路径无效。');
   return target;
  } catch (error) {
   if (error.code !== 'ENOENT') throw error;
   const parent = path.dirname(ancestor);
   if (parent === ancestor) break;
   ancestor = parent;
  }
 }
 fail('PATH', '找不到托管文档的数据目录。');
}

function newManagedDocument(relative) {
 return { sourceRelative: null, formalRelative: relative, baselineHash: null, baselineProfile: null };
}

const wordChildren = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);
const wordText = node => Array.from(node.getElementsByTagNameNS(wordNamespace, 't')).map(text => text.textContent).join('');
const ignoredAttribute = attribute => /^rsid/i.test(attribute.localName) && attribute.namespaceURI === wordNamespace ||
 /^(?:paraId|textId)$/.test(attribute.localName) && attribute.namespaceURI === 'http://schemas.microsoft.com/office/word/2010/wordml';

function blockSignature(node) {
 if (node.nodeType === 3 || node.nodeType === 4) return node.data;
 if (node.nodeType !== 1) return null;
 const attributes = Array.from(node.attributes).filter(attribute =>
  !ignoredAttribute(attribute) && attribute.namespaceURI !== 'http://www.w3.org/2000/xmlns/'
 ).map(attribute => [attribute.namespaceURI, attribute.localName, attribute.value]);
 attributes.sort((a, b) => String(a[0]).localeCompare(String(b[0])) || a[1].localeCompare(b[1]));
 const children = Array.from(node.childNodes).filter(child => child.nodeType === 1 ||
  ((child.nodeType === 3 || child.nodeType === 4) && (child.data.trim() || node.localName === 't')));
 return [node.namespaceURI, node.localName, attributes, children.map(blockSignature)];
}

async function openWord(bytes) {
 const zip = await JSZip.loadAsync(bytes);
 const names = Object.keys(zip.files);
 if (names.length > 10000) fail('DOCUMENT', '文档内部条目过多。');
 const data = await zipText(zip, documentPart);
 if (!data || /<!DOCTYPE|<!ENTITY/i.test(data)) fail('DOCUMENT', 'Word 正文格式无效。');
 const dom = new DOMParser({ onError: (level, message) => {
  if (level !== 'warning') fail('DOCUMENT', 'Word 正文无法解析。' + message);
 } }).parseFromString(data, 'application/xml');
 const body = dom.getElementsByTagNameNS(wordNamespace, 'body').item(0);
 if (!body) fail('DOCUMENT', 'Word 文档缺少正文。');
 const nodes = wordChildren(body);
 const parts = Object.create(null);
 let totalSize = 0;
 for (const name of names) {
  const entry = zip.files[name];
  if (entry.dir || name === documentPart || /^docProps\//.test(name)) continue;
  totalSize += entry._data?.uncompressedSize || 0;
  if (totalSize > 120 * 1024 * 1024) fail('DOCUMENT', '文档解压后过大，无法审核差异。');
  parts[name] = hash(await entry.async('nodebuffer'));
 }
 const shell = dom.cloneNode(true);
 const shellBody = shell.getElementsByTagNameNS(wordNamespace, 'body').item(0);
 while (shellBody.firstChild) shellBody.removeChild(shellBody.firstChild);
 parts[documentPart] = hash(serializer.serializeToString(shell));
 const blocks = nodes.map(node => ({
  hash: hash(blockSignature(node)),
  text: wordText(node).trim().slice(0, 1000) || (node.localName === 'p' ? '（空段或插图）' : '（' + node.localName + '）')
 }));
 return { zip, dom, body, nodes, profile: { blocks, parts }, signed: names.some(name => /^_xmlsignatures\//i.test(name)) };
}

function sameParts(left, right) {
 const names = Object.keys(left);
 return names.length === Object.keys(right).length && names.every(name => left[name] === right[name]);
}

function patches(base, next) {
 const n = base.length;
 const m = next.length;
 if (n * m > 7_000_000) return null;
 const width = m + 1;
 const lengths = new Uint32Array((n + 1) * width);
 for (let i = n - 1; i >= 0; i--) {
  for (let j = m - 1; j >= 0; j--) {
   const k = i * width + j;
   lengths[k] = base[i].hash === next[j].hash ? 1 + lengths[k + width + 1] :
    Math.max(lengths[k + width], lengths[k + 1]);
  }
 }
 const edits = [];
 let i = 0;
 let j = 0;
 while (i < n || j < m) {
  if (i < n && j < m && base[i].hash === next[j].hash) {
   i++;
   j++;
   continue;
  }
  const edit = { start: i, until: i, from: j, to: j };
  while (i < n || j < m) {
   if (i < n && j < m && base[i].hash === next[j].hash) break;
   if (j < m && (i === n || lengths[i * width + j + 1] >= lengths[(i + 1) * width + j])) j++;
   else i++;
  }
  edit.until = i;
  edit.to = j;
  edits.push(edit);
 }
 return edits;
}

function overlaps(left, right) {
 if (left.start === right.start) return true;
 return left.start < right.until && right.start < left.until;
}

function snippets(blocks) {
 return blocks.map(block => block.text).join('\n').slice(0, 3000) || '（无）';
}

function changeList(base, local, external, localEdits, sourceEdits) {
 return sourceEdits.slice(0, 80).map((edit, index) => {
  const touches = localEdits.filter(other => overlaps(edit, other));
  return {
   id: String(index + 1), title: '正文第 ' + (edit.start + 1) + ' 段附近',
   kind: touches.length ? 'conflict' : 'clean',
   baseline: snippets(base.blocks.slice(edit.start, edit.until)),
   managed: touches.length ? snippets(touches.flatMap(other => local.blocks.slice(other.from, other.to))) :
    snippets(base.blocks.slice(edit.start, edit.until)),
   external: snippets(external.blocks.slice(edit.from, edit.to))
  };
 });
}

function equivalentPatch(left, right, local, source) {
 return left.start === right.start && left.until === right.until &&
  left.to - left.from === right.to - right.from &&
  local.blocks.slice(left.from, left.to).every((block, index) => block.hash === source.blocks[right.from + index].hash);
}

function portableParagraph(node, matchingStyles) {
 if (node.namespaceURI !== wordNamespace || node.localName !== 'p') return false;
 return [node, ...node.getElementsByTagName('*')].every(element =>
  element.namespaceURI === wordNamespace &&
  (portableWordElements.has(element.localName) || matchingStyles && formattingElements.has(element.localName)) &&
  Array.from(element.attributes).every(attribute => !attribute.namespaceURI ||
   attribute.namespaceURI === wordNamespace || attribute.namespaceURI === 'http://www.w3.org/XML/1998/namespace')
 );
}

function matchingWordStyles(left, right) {
 const isFormattingPart = name => /^word\/(?:styles(?:WithEffects)?\.xml|fontTable\.xml|theme\/)/iu.test(name);
 const relevant = new Set([...Object.keys(left), ...Object.keys(right)].filter(isFormattingPart));
 return Array.from(relevant).every(name => left[name] === right[name]);
}

function manualPair(conflicts, local, external) {
 if (conflicts.length !== 1 || conflicts[0].touches.length !== 1) return null;
 const { edit, touches: [other] } = conflicts[0];
 if (edit.start !== other.start || edit.until !== other.until || edit.until - edit.start !== 1) return null;
 if (edit.to - edit.from !== 1 || other.to - other.from !== 1) return null;
 const localFormat = editableParagraphFormat(local.nodes[other.from]);
 const format = editableParagraphFormat(external.nodes[edit.from]);
 return localFormat && format ? { edit, format } : null;
}

function makeParagraph(dom, value, format) {
 const paragraph = formattedParagraph(dom, format);
 addText(dom, paragraph, value, format.run);
 return paragraph;
}

async function mergeWord(plan, decision, text) {
 const { local, external, localEdits, sourceEdits, conflicts, manual } = plan;
 const rejectedLocal = new Set();
 const rejectedSource = new Set();
 for (const { edit, touches } of conflicts) {
  if (decision === 'keep') rejectedSource.add(edit);
  else for (const other of touches) rejectedLocal.add(other);
 }
 const edits = [
  ...localEdits.filter(edit => !rejectedLocal.has(edit)).map(edit => ({ ...edit, nodes: local.nodes.slice(edit.from, edit.to) })),
  ...sourceEdits.filter(edit => !rejectedSource.has(edit)).map(edit => ({
   ...edit,
   nodes: decision === 'manual' && edit === manual.edit ? text.split(/\r?\n/).map(value => makeParagraph(external.dom, value, manual.format)) :
    external.nodes.slice(edit.from, edit.to)
  }))
 ].sort((a, b) => a.start - b.start);
 const baselineNodes = new Map();
 let baseIndex = 0;
 let sourceIndex = 0;
 for (const edit of plan.allSourceEdits) {
  while (baseIndex < edit.start) baselineNodes.set(baseIndex++, external.nodes[sourceIndex++]);
  baseIndex = edit.until;
  sourceIndex = edit.to;
 }
 while (sourceIndex < external.nodes.length) baselineNodes.set(baseIndex++, external.nodes[sourceIndex++]);
 // A kept local conflict may span only part of an external hunk. Rebuild those
 // preserved baseline blocks from the unchanged portion of the local document.
 baseIndex = 0;
 let localIndex = 0;
 for (const edit of plan.allLocalEdits) {
  while (baseIndex < edit.start) {
   if (!baselineNodes.has(baseIndex)) baselineNodes.set(baseIndex, local.nodes[localIndex]);
   baseIndex++;
   localIndex++;
  }
  baseIndex = edit.until;
  localIndex = edit.to;
 }
 while (localIndex < local.nodes.length) {
  if (!baselineNodes.has(baseIndex)) baselineNodes.set(baseIndex, local.nodes[localIndex]);
  baseIndex++;
  localIndex++;
 }
 const result = [];
 let index = 0;
 function appendThrough(end) {
  while (index < end) {
   const node = baselineNodes.get(index++);
   if (!node) fail('CONFLICT', '无法保留正文边界，请分别查看两份文档后选择。');
   result.push(node);
  }
 }
 for (const edit of edits) {
  if (index > edit.start) fail('CONFLICT', '正文改动范围重叠，请重新审核。');
  appendThrough(edit.start);
  result.push(...edit.nodes);
  index = edit.until;
 }
 appendThrough(plan.base.blocks.length);
 const imported = result.map(node => external.dom.importNode(node, true));
 const bookmarkNames = new Set();
 const bookmarkIds = new Set();
 const anchors = new Set();
 const validOriginalTargets = new Set([local, external].flatMap(word =>
  Array.from(word.body.getElementsByTagNameNS(wordNamespace, 'bookmarkStart'), node => node.getAttributeNS(wordNamespace, 'name'))));
 for (const block of imported) {
  for (const marker of block.getElementsByTagNameNS(wordNamespace, 'bookmarkStart')) {
   const name = marker.getAttributeNS(wordNamespace, 'name');
   const markerId = marker.getAttributeNS(wordNamespace, 'id');
   if (bookmarkNames.has(name) || bookmarkIds.has(markerId)) fail('CONFLICT', '合并会重复使用 Word 书签，请先在 Word 核对相关链接。');
   bookmarkNames.add(name);
   bookmarkIds.add(markerId);
  }
  for (const link of block.getElementsByTagNameNS(wordNamespace, 'hyperlink')) anchors.add(link.getAttributeNS(wordNamespace, 'anchor'));
 }
 if (Array.from(anchors).some(name => validOriginalTargets.has(name) && !bookmarkNames.has(name))) {
  fail('CONFLICT', '合并会使文内链接失去目标，请先在 Word 核对相关章节。');
 }
 while (external.body.firstChild) external.body.removeChild(external.body.firstChild);
 for (const node of imported) external.body.appendChild(node);
 external.zip.file(documentPart, serializer.serializeToString(external.dom));
 return external.zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function inspect(service, materialId) {
 const state = service.read();
 const material = service.find(state, 'materials', materialId, '资料');
 const root = state.roots.find(row => row.id === material.rootId);
 return { state, material, root };
}

function checkUnchanged(current, previous) {
 if (current?.version !== previous.version || current?.hash !== previous.hash ||
  current?.filePath !== previous.filePath || current?.rootId !== previous.rootId ||
  hash(current?.managedDocument || null) !== hash(previous.managedDocument || null)) {
  fail('CONFLICT', '资料在审核后发生变化，请重新检查。');
 }
}

function sameRoot(current, previous) {
 if (current?.path !== previous?.path || current?.documentMode !== previous?.documentMode ||
  current?.managedDirectory !== previous?.managedDirectory || current?.version !== previous?.version) {
  fail('CONFLICT', '资料管理方式或根目录已变化，请重新检查。');
 }
}

async function managedFormal(service, root, material, state) {
 if (!material.filePath || material.needsRebind) fail('REBIND', '请先恢复正式文档。');
 const base = managedBase(service, root, state);
 if (root.managedDirectory) await validateManagedDirectory(base);
 const relative = relativeInside(base, material.filePath);
 if (!relative || relative !== material.managedDocument.formalRelative) fail('PATH', '正式文档路径不在托管目录内。');
 const actual = await accessiblePath(base, relative, true);
 if (path.relative(pathWithin(await fs.realpath(base), relative), actual)) fail('PATH', '正式文档路径含有其他文件的链接。');
 return actual;
}

async function scanManagedStatus(service, state, material, root) {
 const formal = await readFile(await managedFormal(service, root, material, state));
 const { sourceRelative, baselineHash } = material.managedDocument;
 const source = await readSource(root, sourceRelative);
 if (formal.hash !== material.hash || source && source.hash !== baselineHash) return 'modified';
 return sourceRelative && !source ? 'missing' : 'unchanged';
}

async function readOriginal(material) {
 if (!material.filePath || material.needsRebind) return null;
 try {
  return await readFile(material.filePath);
 } catch (error) {
  if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
  throw error;
 }
}

async function assertSourceReviewed(service, material) {
 const root = service.read().roots.find(row => row.id === material.rootId);
 if (!material.managedDocument) {
  const source = await readOriginal(material);
  if (!source) fail('REBIND', '请先绑定原文件。');
  if (source.hash !== material.hash) fail('FILE_CHANGED', '原文件已有变化，请先审核差异。');
  return;
 }
 const formal = await readFile(await managedFormal(service, root, material));
 if (formal.hash !== material.hash) fail('FILE_CHANGED', '正式文档已变化，请先修复索引。');
 const meta = material.managedDocument;
 if (!meta.sourceRelative) return;
 const source = await readSource(root, meta.sourceRelative);
 if (source && source.hash !== meta.baselineHash) fail('FILE_CHANGED', '原文件已有变化，请先审核差异。');
 // Once a source becomes unavailable (moved or restored on another computer),
 // the managed formal document remains usable.
}

function status(material, root) {
 return {
  materialId: material.id, mode: material.managedDocument || root?.documentMode === 'managed' ? 'managed' : 'original',
  changes: [], canAdopt: false, canManual: false
 };
}

function fullChange(base, local, external) {
 const summary = profile => snippets(profile?.blocks || []);
 return [{
  id: 'document', title: '整份文档及其附件', kind: 'conflict',
  baseline: summary(base), managed: summary(local), external: summary(external)
 }];
}

async function planManaged(service, material, root) {
 const result = status(material, root);
 const { sourceRelative, baselineHash, baselineProfile: base } = material.managedDocument;
 const formalPath = await managedFormal(service, root, material);
 const official = await readFile(formalPath);
 const source = await readSource(root, sourceRelative);
 if (!source || source.hash === baselineHash) {
  if (official.hash !== material.hash) {
   const review = await indexedChanges(service, material, result, official, formalPath);
   review.result.message = '托管 Word 已在 Word 中编辑。核对后更新 Munin 索引。';
   review.result.formalOnly = true;
   return { ...review, formalOnly: true, formalPath, official };
  }
  return { result: { ...result, kind: sourceRelative && !source ? 'missing' : 'unchanged', hasSource: Boolean(sourceRelative) } };
 }
 const [local, external] = await Promise.all([openWord(official.bytes), openWord(source.bytes)]);
 const token = hash({ materialId: material.id, indexed: material.hash, version: material.version, source: source.hash,
  official: official.hash, baselineHash, directory: root.path, sourceRelative });
 const common = { result: { ...result, token, canAdopt: true, hasSource: true }, source, official, formalPath, external, local, base };
 if (official.hash === source.hash || (base && (official.hash === baselineHash ||
  sameParts(base.parts, local.profile.parts) && base.blocks.length === local.nodes.length &&
  base.blocks.every((block, index) => block.hash === local.profile.blocks[index].hash)))) {
  const changes = base && patches(base.blocks, external.profile.blocks);
  common.result = { ...common.result, kind: 'external', changes: changes?.length ?
   changeList(base, local.profile, external.profile, [], changes) : [{ ...fullChange(base, local.profile, external.profile)[0], kind: 'clean' }] };
  return common;
 }
 const allLocalEdits = base && patches(base.blocks, local.profile.blocks);
 const allSourceEdits = base && patches(base.blocks, external.profile.blocks);
 if (!allLocalEdits || !allSourceEdits || local.signed || external.signed ||
  !sameParts(base.parts, local.profile.parts)) {
  common.result = { ...common.result, kind: 'conflict', replacement: true, changes: fullChange(base, local.profile, external.profile) };
  return common;
 }
 const localEdits = allLocalEdits.filter(edit => !allSourceEdits.some(peer => equivalentPatch(edit, peer, local.profile, external.profile)));
 const conflicts = allSourceEdits.map(edit => ({
  edit, touches: localEdits.filter(other => overlaps(edit, other))
 })).filter(conflict => conflict.touches.length);
 const matchingStyles = matchingWordStyles(base.parts, external.profile.parts);
 if (!sameParts(base.parts, external.profile.parts) && (conflicts.length ||
  localEdits.some(edit => local.nodes.slice(edit.from, edit.to).some(node => !portableParagraph(node, matchingStyles))))) {
  common.result = { ...common.result, kind: 'conflict', replacement: true, changes: fullChange(base, local.profile, external.profile) };
  return common;
 }
 const manual = manualPair(conflicts, local, external);
 const changes = changeList(base, local.profile, external.profile, localEdits, allSourceEdits);
 common.result = { ...common.result, kind: conflicts.length ? 'conflict' : 'external', changes, canManual: Boolean(manual) };
 return { ...common, localEdits, sourceEdits: allSourceEdits, allLocalEdits, allSourceEdits, conflicts, merge: true, manual };
}

async function planOriginal(service, material, root) {
 const result = status(material, root);
 const source = await readOriginal(material);
 if (!source) return { result: { ...result, kind: 'missing', hasSource: true } };
 if (source.hash === material.hash) return { result: { ...result, kind: 'unchanged', hasSource: true } };
 return indexedChanges(service, material, result, source, material.filePath);
}

async function indexedChanges(service, material, result, source, filePath) {
 const actual = await extractDocument(filePath);
 if (actual.hash !== source.hash) fail('FILE_CHANGED', '原文件在检查过程中发生变化，请重试。');
 const baseline = service.store.getSections(material.id, material.version);
 const diff = require('./material-update-diff.cjs').compareDocuments(baseline, actual.chapters);
 const asText = chapter => chapter?.paragraphs?.map(p => p.text).join('\n').slice(0, 1200) || '（无）';
 const changes = (diff.changes || []).slice(0, 80).map((change, index) => ({
  id: String(index + 1), title: change.afterChapter || change.beforeChapter || '原文件变更',
  kind: 'clean', baseline: change.before || '（无）', managed: change.before || '（无）', external: change.after || '（无）'
 }));
 const complete = changes.some(change => change.external !== '（无）' || change.baseline !== '（无）');
 const token = hash({ materialId: material.id, version: material.version, indexed: material.hash, source: source.hash, file: material.filePath,
  baselineHash: material.managedDocument?.baselineHash || null });
 return { source, actual, result: { ...result, kind: 'external', token, canAdopt: true, hasSource: true, changes: complete ? changes : [{
  id: 'document', title: '原文件已变更', kind: 'clean', baseline: asText(baseline[0]), managed: asText(baseline[0]), external: asText(actual.chapters[0])
 }] } };
}

async function plan(service, material, root) {
 return material.managedDocument ? planManaged(service, material, root) : planOriginal(service, material, root);
}

const rootLocks = new WeakMap();
async function withDocumentLock(service, rootId, work) {
 if (!rootLocks.has(service)) rootLocks.set(service, new Set());
 const locks = rootLocks.get(service);
 if (locks.has(rootId)) fail('BUSY', '此资料正在保存，请稍后再试。');
 locks.add(rootId);
 try {
  return await work();
 } finally {
  locks.delete(rootId);
 }
}

function putDocumentIndex(service, state, material, extracted) {
 if (material.hash === extracted.hash) return;
 Object.assign(material, { hash: extracted.hash, size: extracted.size, modifiedAt: extracted.modifiedAt,
  version: material.version + 1, status: 'indexed', needsRebind: false, updatedAt: now(),
  chapters: extracted.chapters.map(chapter => ({ id: chapter.id, title: chapter.title, paragraphCount: chapter.paragraphs.length,
   ...(chapter.headingLevel ? { headingLevel: chapter.headingLevel } : {}),
   ...(chapter.outlinePath ? { outlinePath: chapter.outlinePath } : {}), hierarchyKnown: chapter.hierarchyKnown === true
  }))
 });
 service.store.putSections(material.id, material.version, extracted.chapters);
 for (const question of state.questions) {
  if (question.sourceId === material.id && question.status === 'approved') {
   question.status = 'needsVerification';
   question.reviewReason = '正式文档已变更，请核对原文依据。';
  }
 }
}

function rootDocuments(state, root) {
 return state.materials.filter(material => material.extension === 'docx' && (material.rootId === root.id ||
  (!material.rootId && root.path && material.filePath && relativeInside(root.path, material.filePath))));
}

async function configure(service, input) {
 const { rootId, mode } = input;
 if (!['original', 'managed'].includes(mode)) fail('VALIDATION', '请选择文档管理方式。');
 return withDocumentLocationLock(service, () => withDocumentLock(service, rootId, async () => {
  const state = service.read();
  const root = service.find(state, 'roots', rootId, '资料根目录');
  Closed.enforce(state, 'knowledge.workflow.document.configure', input);
  const chooseDirectory = mode === 'managed' && Object.hasOwn(input, 'managedDirectory');
  const shape = hash({ rootId, mode, expectedRootVersion: input.expectedRootVersion ?? null,
   ...(chooseDirectory && { managedDirectory: input.managedDirectory })
  });
  const replay = service.store.operation(input.operationKey, 'knowledge.workflow.document.configure');
  if (replay) {
   if (replay.shape && replay.shape !== shape) fail('OPERATION', '此操作键属于另一组文档设置。');
   const { shape: ignored, ...receipt } = replay;
   return receipt;
  }
  if (input.expectedRootVersion != null && input.expectedRootVersion !== (root.version || 0)) {
   fail('CONFLICT', '资料设置已变化，请重新打开后保存。');
  }
  const previousBase = managedBase(service, root, state);
  const managedDirectory = chooseDirectory ? await checkedManagedDirectory(service, root, state, input.managedDirectory) : root.managedDirectory;
  const selectedBase = chooseDirectory ? managedDirectory || defaultManagedBase(service, root, state) : previousBase;
  const relocating = mode === 'managed' && !!path.relative(previousBase, selectedBase);
  const destinationRoot = { ...root, documentMode: mode, managedDirectory };
  const materials = rootDocuments(state, root);
  if (root.documentMode === mode && !relocating && (root.managedDirectory || null) === (managedDirectory || null) &&
   materials.every(material =>
   material.rootId === rootId && (mode === 'managed' ? material.managedDocument : !material.managedDocument))) {
   return { rootId, mode, path: selectedBase };
  }
  const copies = [];
  if (mode === 'managed' && !root.path && root.documentMode !== 'managed') fail('REBIND', '请先选择资料根目录。');
  try {
   for (const material of materials) {
    if (mode === 'managed') {
     if (material.managedDocument) {
      if (!relocating) continue;
      const sourcePath = await managedFormal(service, root, material, state);
      const source = await readFile(sourcePath);
      if (source.hash !== material.hash) fail('FILE_CHANGED', material.name + '的正式文档已变化，请先核对差异。');
      const copy = await createCopy(service, destinationRoot, material.managedDocument.formalRelative, source, selectedBase);
      copies.push({ material, ...copy, managedDocument: material.managedDocument, sourcePath, sourceHash: source.hash });
      continue;
     }
     if (!material.filePath || material.needsRebind) fail('REBIND', material.name + '需要先重新绑定。');
     const relative = relativeInside(root.path, material.filePath);
     if (!relative) fail('PATH', material.name + '位于此资料根目录之外。');
     const copy = await importManaged(service, destinationRoot, material.filePath, material.hash, selectedBase);
     copies.push({ material, ...copy });
    } else if (material.managedDocument) {
     const meta = material.managedDocument;
     if (!meta.sourceRelative) {
      fail('REBIND', material.name + '只有托管版本。请先将它另存到资料根目录，并在差异审核中绑定原文件。');
     }
     const source = await readSource(root, meta.sourceRelative);
     const formal = await readFile(await managedFormal(service, root, material, state));
     if (!source || source.hash !== formal.hash || source.hash !== material.hash) {
      fail('CONFLICT', material.name + '的正式版与原件不同，请先通过 Word 核对并保存同一版本。');
     }
     copies.push({ material, filePath: pathWithin(root.path, meta.sourceRelative), managedDocument: null });
    } else if (!material.rootId) copies.push({ material, filePath: material.filePath, managedDocument: null });
   }
   for (const copy of copies) {
    if (copy.sourcePath && (await readFile(copy.sourcePath)).hash !== copy.sourceHash) {
     fail('FILE_CHANGED', copy.material.name + '在复制期间发生变化，请重新选择。');
    }
   }
   const { shape: committedShape, ...receipt } = service.tx('knowledge.workflow.document.configure', live => {
    Closed.enforce(live, 'knowledge.workflow.document.configure', input);
    const current = service.find(live, 'roots', rootId, '资料根目录');
    sameRoot(current, root);
    if (managedDirectory) assertManagedOutsideRoots(live, managedDirectory, rootId);
    const currentMaterials = rootDocuments(live, current);
    if (currentMaterials.length !== materials.length) fail('CONFLICT', '资料清单已发生变化，请重新选择。');
    for (const material of materials) checkUnchanged(currentMaterials.find(row => row.id === material.id), material);
    for (const copy of copies) {
     const target = live.materials.find(row => row.id === copy.material.id);
     target.filePath = copy.filePath;
     target.rootId = root.id;
     if (copy.managedDocument) {
      target.managedDocument = copy.managedDocument;
     }
     else delete target.managedDocument;
    }
    current.documentMode = mode;
    if (managedDirectory) current.managedDirectory = managedDirectory;
    else delete current.managedDirectory;
    current.updatedAt = now();
    current.version = (current.version || 0) + 1;
    return { rootId, mode, count: copies.length, path: selectedBase, shape };
   }, input);
   if (committedShape !== shape) fail('OPERATION', '此操作键属于另一组文档设置。');
   return receipt;
  } catch (error) {
   await cleanCopies(copies);
   throw error;
  }
 }));
}

function withDocumentLocationLock(service, work) {
 return withDocumentLock(service, locationLock, work);
}

async function importManaged(service, root, filePath, expectedHash, selectedBase) {
 if (!root?.path || !relativeInside(root.path, filePath)) fail('PATH', '原文件位于资料根目录之外。');
 const relative = relativeInside(root.path, filePath);
 const source = await readSource(root, relative);
 if (!source) fail('FILE_MISSING', '找不到原文件，请重新绑定。');
 if (source.hash !== expectedHash) fail('FILE_CHANGED', '原文件已变更，请先更新索引。');
 const word = await openWord(source.bytes);
 const copy = await createCopy(service, root, relative, source, selectedBase);
 return { ...copy,
  managedDocument: { sourceRelative: relative, formalRelative: relative, baselineHash: source.hash, baselineProfile: word.profile } };
}

async function createCopy(service, root, relative, source, selectedBase) {
 const destination = await formalPathFor(service, root, relative, selectedBase);
 await fs.mkdir(path.dirname(destination), { recursive: true });
 await formalPathFor(service, root, relative, selectedBase);
 let created = false;
 // Exclusive creation never replaces an existing formal document. An
 // identical file may be the leftover of an interrupted import or migration.
 let handle;
 try {
  handle = await fs.open(destination, 'wx');
  created = true;
  await handle.writeFile(source.bytes);
  await handle.sync();
  await handle.close();
  handle = null;
 } catch (error) {
  if (handle) await handle.close().catch(() => {});
  if (created) await fs.unlink(destination).catch(() => {});
  if (error.code !== 'EEXIST') throw error;
  if ((await readFile(destination)).hash !== source.hash) fail('CONFLICT', path.basename(destination) + '在副本目录内已有另一份文件。');
 }
 return { filePath: destination, createdHash: created ? source.hash : null };
}

async function cleanCopies(copies) {
 for (const copy of copies) {
  if (!copy.createdHash) continue;
  try {
   if ((await readFile(copy.filePath)).hash === copy.createdHash) await fs.unlink(copy.filePath);
  } catch {}
 }
}

async function resolve(service, input, finishReview) {
 const { materialId, decision, text } = input;
 if (!['keep', 'adopt', 'manual'].includes(decision)) fail('VALIDATION', '请选择差异审核结果。');
 const before = inspect(service, materialId);
 return withDocumentLock(service, before.material.rootId || materialId, async () => {
  const { state, material, root } = inspect(service, materialId);
  Closed.enforce(state, 'knowledge.workflow.document.resolve', input);
  if ((state.jobs || []).some(job => ['queued', 'running', 'paused'].includes(job.status) &&
   (job.materialId === materialId || job.input?.materialId === materialId))) {
   fail('BUSY', '此资料还有未完成的分析任务。');
  }
  const review = await plan(service, material, root);
  if (!input.token || review.result.token !== input.token) fail('FILE_CHANGED', '差异预览已经失效，请重新检查。');
  if (decision === 'manual' && (!review.result.canManual || typeof text !== 'string' || !text.trim() ||
   text.length > 20000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))) {
   fail('VALIDATION', '手动合并仅适用于可安全替换的纯文本段落，请填写有效文本。');
  }
  if (!material.managedDocument && decision !== 'adopt') {
   fail('VALIDATION', '请采用当前原文件来更新索引。');
  }
  let expectedOutputHash;
  let backupPath;
  let extracted = review.actual;
  try {
   if (review.formalOnly) {
    if (decision !== 'adopt' || (await readFile(review.formalPath)).hash !== review.official.hash) {
     fail('FILE_CHANGED', '托管 Word 在保存前发生变化，请重新检查。');
    }
   } else if (material.managedDocument) {
    let bytes;
    if (review.merge) bytes = await mergeWord(review, decision, text);
    else if (decision === 'adopt') bytes = review.source.bytes;
    if (bytes && hash(bytes) !== review.official.hash) {
     if (bytes.length > MAX_FILE) fail('DOCUMENT', '合并后的 Word 超过 40 MB。');
     expectedOutputHash = hash(bytes);
     backupPath = path.join(service.directory, 'document-backups', id('source') + '.docx');
     await atomicWrite(backupPath, review.official.bytes);
     if ((await readFile(review.formalPath)).hash !== review.official.hash ||
      (await readSource(root, material.managedDocument.sourceRelative))?.hash !== review.source.hash) {
      fail('FILE_CHANGED', '文件在保存前又发生变化，请重新检查。');
     }
     await atomicWrite(review.formalPath, bytes);
     extracted = await extractDocument(review.formalPath);
     if (extracted.hash !== expectedOutputHash) fail('FILE_CHANGED', '正式文档在审核过程中发生变化。');
    } else if (review.official.hash !== material.hash) {
     extracted = await extractDocument(review.formalPath);
     if (extracted.hash !== review.official.hash) fail('FILE_CHANGED', '正式文档在审核过程中发生变化。');
    }
   } else if ((await readOriginal(material))?.hash !== review.source.hash) {
    fail('FILE_CHANGED', '原文件在保存前发生变化，请重新检查。');
   }
   if (material.managedDocument && !review.formalOnly &&
    (await readSource(root, material.managedDocument.sourceRelative))?.hash !== review.source.hash) {
    fail('FILE_CHANGED', '原文件在保存过程中发生变化，请重新检查。');
   }
   return service.tx('knowledge.workflow.document.resolve', live => {
    Closed.enforce(live, 'knowledge.workflow.document.resolve', input);
    const target = service.find(live, 'materials', materialId, '资料');
    checkUnchanged(target, material);
    sameRoot(live.roots.find(row => row.id === root?.id), root);
    if (extracted) putDocumentIndex(service, live, target, extracted);
    if (target.managedDocument && !review.formalOnly) {
     target.managedDocument.baselineProfile = review.external.profile;
     target.managedDocument.baselineHash = review.source.hash;
    }
    if (finishReview) return finishReview(live, target);
    return { materialId, kind: 'unchanged', mode: review.result.mode, changes: [], decision, applied: true };
   }, input);
  } catch (error) {
   if (expectedOutputHash && backupPath && (await readFile(review.formalPath).catch(() => null))?.hash === expectedOutputHash) {
    await atomicWrite(review.formalPath, await fs.readFile(backupPath)).catch(() => {
     fail('RECOVERY', '保存结果需要恢复，受保护的 Word 备份位于 ' + backupPath);
    });
   }
   throw error;
  }
 });
}

async function relink(service, input) {
 const { materialId } = input;
 const { state, material, root } = inspect(service, materialId);
 Closed.enforce(state, 'knowledge.workflow.document.relink', input);
 if (!material.managedDocument) return service.commands['material.bind']({ id: materialId });
 if (!service.io.pickFiles) fail('DESKTOP_ONLY', '请在桌面应用中选择原文件。');
 const files = await service.io.pickFiles({ single: true });
 if (!files?.length) return { cancelled: true };
 const filePath = path.resolve(files[0]);
 const priorParts = material.managedDocument.sourceRelative?.split('/') || [];
 const suggestedBase = priorParts.reduce(directory => path.dirname(directory), filePath);
 const pathMatches = priorParts.length && relativeInside(suggestedBase, filePath)?.toLowerCase() === priorParts.join('/').toLowerCase();
 const rootPath = root.path || (pathMatches ? suggestedBase : path.dirname(filePath));
 const relative = relativeInside(rootPath, filePath);
 if (!relative || path.extname(relative).toLowerCase() !== '.docx') fail('VALIDATION', '请选择资料根目录中的 Word 原文件。');
 const actual = await accessiblePath(rootPath, relative, true);
 if (relativeInside(service.directory, actual)) fail('VALIDATION', '请选择独立的原文件。');
 // Confirm the selected file is a readable Word document before changing its link.
 const source = await readFile(actual);
 await openWord(source.bytes);
 service.tx('knowledge.workflow.document.relink', live => {
  Closed.enforce(live, 'knowledge.workflow.document.relink', input);
  const target = service.find(live, 'materials', materialId, '资料');
  const current = service.find(live, 'roots', root.id, '资料根目录');
  checkUnchanged(target, material);
  sameRoot(current, root);
  if (live.materials.some(m => m.id !== target.id && m.rootId === root.id &&
   m.managedDocument?.sourceRelative?.toLowerCase() === relative.toLowerCase())) fail('CONFLICT', '此原文件已绑定到另一份资料。');
  if (!current.path) {
   current.path = rootPath;
   current.needsRebind = false;
   current.version = (current.version || 0) + 1;
   current.updatedAt = now();
  }
  target.managedDocument.sourceRelative = relative;
 }, input);
 const updated = inspect(service, materialId);
 return (await plan(service, updated.material, updated.root)).result;
}

function commands(service) {
 return {
  'knowledge.workflow.document.location': input => {
   const state = service.read();
   Closed.enforce(state, 'knowledge.workflow.document.location', input);
   const root = service.find(state, 'roots', input.rootId, '资料根目录');
   return { defaultPath: defaultManagedBase(service, root, state), path: managedBase(service, root, state) };
  },
  'knowledge.workflow.document.location.pick': async input => {
   const state = service.read();
   const root = service.find(state, 'roots', input.rootId, '资料根目录');
   Closed.enforce(state, 'knowledge.workflow.document.location.pick', input);
   if (!service.io.pickDirectory) fail('DESKTOP_ONLY', '请在桌面应用中选择副本保存文件夹。');
   const selected = await service.io.pickDirectory({ title: '选择副本保存文件夹', defaultPath: managedBase(service, root, state) });
   if (!selected) return { cancelled: true };
   const directory = await checkedManagedDirectory(service, root, state, selected);
   return { path: directory || defaultManagedBase(service, root, state) };
  },
  'knowledge.workflow.document.configure': input => configure(service, input),
  'knowledge.workflow.document.scan': async input => {
   const { state, material, root } = inspect(service, input.materialId);
   Closed.enforce(state, 'knowledge.workflow.document.scan', input);
   return (await plan(service, material, root)).result;
  },
  'knowledge.workflow.document.resolve': input => resolve(service, input),
  'knowledge.workflow.document.relink': input => relink(service, input)
 };
}

function linkedSource(root, filePath, materials) {
 if (!root?.path || !filePath) return null;
 const relative = relativeInside(root.path, filePath)?.toLowerCase();
 if (!relative) return null;
 return materials.find(material => material.rootId === root.id &&
  material.managedDocument?.sourceRelative?.toLowerCase() === relative) || null;
}

function findLinkedSource(state, filePath) {
 return filePath && state.roots.some(root => linkedSource(root, filePath, state.materials));
}

function importRoot(state, rootId, filePath) {
 if (rootId) return state.roots.find(root => root.id === rootId);
 return state.roots.filter(root => root.documentMode && root.path && relativeInside(root.path, filePath))
  .sort((a, b) => b.path.length - a.path.length)[0];
}

module.exports = { commands, formalPathFor, newManagedDocument, assertSourceReviewed, importManaged, cleanCopies, relativeInside, findLinkedSource, importRoot, withDocumentLock, withDocumentLocationLock, assertRootOutsideManaged, managedFormal, managedBase, scanManagedStatus, resolve };
