'use strict';

const JSZip = require('jszip');
const { XMLSerializer } = require('@xmldom/xmldom');
const { zipText, parseXml } = require('./documents.cjs');
const { wordElement, styleContext, bodyFormat, formattedParagraph, linkFormat, addText, tableCell } = require('./word-format.cjs');
const { fail } = require('../core/domain.cjs');

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const RELS = 'word/_rels/document.xml.rels';
const elements = (node, name) => Array.from(node.getElementsByTagNameNS(WORD, name));
const children = (node, name) => Array.from(node?.childNodes || []).filter(child => child.namespaceURI === WORD && child.localName === name);
const plainText = node => elements(node, 't').map(child => child.textContent).join('');
const textKey = value => value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
const serializer = new XMLSerializer();

function outerBlock(paragraph, body) {
  let block = paragraph;
  while (block && block.parentNode !== body) block = block.parentNode;
  if (!block || block.namespaceURI !== WORD || !['p', 'tbl'].includes(block.localName)) {
    fail('ANCHOR', '章节位置位于 Word 的复杂结构内，无法安全写入。');
  }
  return block;
}

function appendParagraph(document, paragraph, content) {
  const { doc, body, formatting } = document;
  const block = outerBlock(paragraph, body);
  const format = bodyFormat(paragraph, formatting);
  const inserted = formattedParagraph(doc, format);
  addText(doc, inserted, content, format.run);
  body.insertBefore(inserted, block.nextSibling);
  return inserted;
}

const termHeaders = new Map([
  ['术语', 'name'], ['缩写', 'name'], ['英文缩写', 'name'], ['缩略语', 'name'], ['名词', 'name'], ['abbreviation', 'name'], ['term', 'name'],
  ['英文', 'englishName'], ['英文全称', 'englishName'], ['英文名称', 'englishName'], ['全称', 'englishName'], ['fullname', 'englishName'],
  ['中文', 'chineseName'], ['中文全称', 'chineseName'], ['中文名称', 'chineseName'], ['中文译名', 'chineseName'],
  ['解释', 'definition'], ['释义', 'definition'], ['中文释义', 'definition'], ['含义', 'definition'], ['定义', 'definition'], ['说明', 'definition'], ['definition', 'definition'],
  ['来源', 'origin'], ['出处', 'origin'], ['原文出处', 'origin']
]);

function cellsFor(row) {
  const cells = children(row, 'tc');
  if (cells.some(cell => ['vMerge', 'hMerge', 'gridSpan'].some(name => children(children(cell, 'tcPr')[0], name).length))) return [];
  return cells;
}

function termTable(document, indexes) {
  const blocks = new Set(indexes.map(index => outerBlock(document.paragraphs[index], document.body)));
  const matched = [];
  for (const block of blocks) {
    if (block.localName !== 'tbl') continue;
    const rows = children(block, 'tr');
    const fields = cellsFor(rows[0]).map(cell => termHeaders.get(plainText(cell).replace(/\s+/gu, '').toLowerCase()));
    if (!fields.includes('name') || !fields.includes('definition') || fields.some(field => !field) || fields.length !== new Set(fields).size) continue;
    matched.push({ block, fields, reference: rows.slice(1).map(cellsFor).findLast(cells => cells.length === fields.length) });
  }
  return matched.length === 1 ? matched[0] : null;
}

function appendTerm(document, { index, chapterIndexes, term, origin, key }) {
  const { doc, paragraphs } = document;
  const format = termTable(document, chapterIndexes);
  if (!format) {
    const heading = [term.name, term.englishName, term.chineseName].filter(Boolean).join(' · ');
    document.inserted.set(key, appendParagraph(document, paragraphs[index], heading + '：' + term.definition + '（出处：' + origin + '）'));
    return;
  }
  const { fields, reference, block } = format;
  const row = wordElement(doc, 'tr', block);
  const values = { ...term, origin };
  const supplemental = [
    !fields.includes('englishName') && term.englishName,
    !fields.includes('chineseName') && term.chineseName
  ].filter(Boolean);
  if (supplemental.length) values.definition = supplemental.join(' · ') + '。' + term.definition;
  fields.forEach((field, column) => tableCell(doc, row, values[field] || '—', reference?.[column]));
  document.inserted.set(key, elements(row, 'p')[0]);
}

function paragraphFor(document, anchor) {
  if (typeof anchor === 'number') return document.paragraphs[anchor];
  if (anchor.inserted) return document.inserted.get(anchor.inserted);
  let inSection = false;
  const section = [];
  for (const paragraph of document.paragraphs) {
    const content = plainText(paragraph).trim();
    if (document.formatting.sectionHeading(paragraph)) inSection = content === anchor.chapterTitle;
    if (inSection) section.push(paragraph);
  }
  if (!anchor.point) return section[0] || null;
  const point = textKey(anchor.point);
  const exact = section.filter(paragraph => textKey(plainText(paragraph)) === point);
  if (exact.length === 1) return exact[0];
  const matches = section.filter(paragraph => textKey(plainText(paragraph)).includes(point));
  return matches.length === 1 ? matches[0] : null;
}

function addBookmark(document, paragraph, name) {
  const { doc } = document;
  const markerId = ++document.lastBookmarkId;
  const start = wordElement(doc, 'bookmarkStart', null, { id: markerId, name });
  const firstContent = Array.from(paragraph.childNodes).find(child => child.nodeType === 1 && child.localName !== 'pPr');
  paragraph.insertBefore(start, firstContent || null);
  wordElement(doc, 'bookmarkEnd', paragraph, { id: markerId });
}

async function hyperlinkRelationship(document, target) {
  if (!document.relationships) {
    const xml = await zipText(document.zip, RELS);
    document.relationships = parseXml(xml || '<Relationships xmlns="' + PACKAGE_REL + '"/>');
  }
  const { relationships } = document;
  const root = relationships.documentElement;
  if (root.namespaceURI !== PACKAGE_REL || root.localName !== 'Relationships') fail('DOCUMENT', 'Word 链接结构不可用。');
  const ids = new Set(Array.from(root.childNodes).filter(child => child.nodeType === 1).map(child => child.getAttribute('Id')));
  let number = ids.size + 1;
  while (ids.has('rIdMunin' + number)) number++;
  const id = 'rIdMunin' + number;
  const relationship = relationships.createElementNS(PACKAGE_REL, 'Relationship');
  relationship.setAttribute('Id', id);
  relationship.setAttribute('Type', REL + '/hyperlink');
  relationship.setAttribute('Target', target);
  relationship.setAttribute('TargetMode', 'External');
  root.appendChild(relationship);
  return id;
}

async function revise(bytes, changes) {
  const zip = await JSZip.loadAsync(bytes);
  if (Object.keys(zip.files).length > 10000 || Object.keys(zip.files).some(name => /^_xmlsignatures\//i.test(name))) {
    fail('UNSUPPORTED', '带数字签名或结构过大的 Word 文件无法直接写入。');
  }
  const xml = await zipText(zip, 'word/document.xml');
  if (!xml) fail('DOCUMENT', '此 Word 文件缺少可写正文。');
  const doc = parseXml(xml);
  const body = elements(doc, 'body')[0];
  if (!body) fail('DOCUMENT', '此 Word 文件缺少可写正文。');
  const styles = await zipText(zip, 'word/styles.xml');
  const formatting = styleContext(styles ? parseXml(styles) : null);
  const paragraphs = elements(doc, 'p');
  const lastBookmarkId = elements(doc, 'bookmarkStart').reduce((max, element) => Math.max(max, Number(element.getAttributeNS(WORD, 'id')) || 0), 0);
  const document = { zip, doc, body, formatting, paragraphs, lastBookmarkId, inserted: new Map() };

  for (const { index, lines, key } of changes.insertions) {
    let paragraph = paragraphs[index];
    for (const [lineIndex, line] of lines.entries()) {
      paragraph = appendParagraph(document, paragraph, line);
      if (lineIndex === 0) document.inserted.set(key, paragraph);
      if (lineIndex === 1) document.inserted.set(key + ':body', paragraph);
    }
  }
  for (const term of changes.terms) appendTerm(document, term);
  for (const { anchor, name } of changes.bookmarks) {
    const paragraph = paragraphFor(document, anchor);
    if (!paragraph) fail('ANCHOR', '找不到超链接所指的确切知识点。');
    addBookmark(document, paragraph, name);
  }
  for (const { anchor, name, label, external } of changes.links) {
    const paragraph = paragraphFor(document, anchor);
    if (!paragraph) fail('ANCHOR', '找不到放入超链接的确切知识点。');
    const format = bodyFormat(paragraph, formatting);
    const run = linkFormat(doc, format, formatting);
    const relId = external && await hyperlinkRelationship(document, external + '#' + name);
    if (formatting.sectionHeading(paragraph)) {
      const linkParagraph = formattedParagraph(doc, format);
      const block = outerBlock(paragraph, body);
      body.insertBefore(linkParagraph, block.nextSibling);
      const link = wordElement(doc, 'hyperlink', linkParagraph, relId ? { history: 1 } : { anchor: name, history: 1 });
      if (relId) link.setAttributeNS(REL, 'r:id', relId);
      addText(doc, link, label, run);
    } else {
      addText(doc, paragraph, '　', format.run);
      const link = wordElement(doc, 'hyperlink', paragraph, relId ? { history: 1 } : { anchor: name, history: 1 });
      if (relId) link.setAttributeNS(REL, 'r:id', relId);
      addText(doc, link, label, run);
    }
  }
  zip.file('word/document.xml', serializer.serializeToString(doc));
  if (document.relationships) zip.file(RELS, serializer.serializeToString(document.relationships));
  const indexes = new Map(elements(doc, 'p').map((paragraph, index) => [paragraph, index]));
  return {
    bytes: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
    remapped: paragraphs.map(paragraph => indexes.get(paragraph)),
    inserted: Object.fromEntries([...document.inserted].map(([key, paragraph]) => [key, indexes.get(paragraph)]))
  };
}

module.exports = { revise };
