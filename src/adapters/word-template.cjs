'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const { DOMParser, XMLSerializer } = require('@xmldom/xmldom');
const { addText, wordElement } = require('./word-format.cjs');

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const METADATA = 'http://purl.org/dc/elements/1.1/';
const DOCUMENT = 'word/document.xml';
const LINKS = 'word/_rels/document.xml.rels';
const PROPERTIES = 'docProps/core.xml';
const directory = path.join(__dirname, '../../assets/word-templates');
const serializer = new XMLSerializer();
const children = node => Array.from(node.childNodes).filter(child => child.nodeType === 1);

function validTemplateId(id) {
  return typeof id === 'string' && /^(?:0[1-9]|10)$/.test(id);
}

function paragraphContent(text) {
  return text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).map(line => {
    const heading = /^(#{1,3})\s+(.+)$/u.exec(line);
    if (heading) return { text: heading[2], style: 'Heading' + heading[1].length };
    const unordered = /^[-*+]\s+(.+)$/u.exec(line);
    if (unordered) return { text: unordered[1], style: 'ListBullet' };
    const ordered = /^\d+[.)]\s+(.+)$/u.exec(line);
    if (ordered) return { text: ordered[1], style: 'ListNumber' };
    return { text: line, style: 'Normal' };
  });
}

function fragment(value) {
  try {
    return decodeURIComponent(value).normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, '-');
  } catch {
    return '';
  }
}

function appendContent(doc, paragraph, text, appendLink) {
  const inline = /\[([^\]\n]+)\]\(([^\s)]+)\)|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/gu;
  let previous = 0;
  for (const match of text.matchAll(inline)) {
    if (match.index > previous) addText(doc, paragraph, text.slice(previous, match.index));
    const [syntax, label, address, bold, italic] = match;
    if (label) {
      if (!appendLink(paragraph, label, address)) addText(doc, paragraph, syntax);
    } else {
      const style = wordElement(doc, 'rStyle', null, { val: bold ? '术语强调' : '例句斜体' });
      addText(doc, paragraph, bold || italic, new Map([['rStyle', style]]));
    }
    previous = match.index + syntax.length;
  }
  if (previous < text.length) addText(doc, paragraph, text.slice(previous));
}

async function generate(id, title, text) {
  if (!validTemplateId(id)) throw new Error('未知的 Word 模板。');
  const zip = await JSZip.loadAsync(await fs.readFile(path.join(directory, id + '.wordtemplate')));
  const parse = async name => new DOMParser().parseFromString(await zip.file(name).async('string'), 'application/xml');
  const [doc, relationships, properties] = await Promise.all([parse(DOCUMENT), parse(LINKS), parse(PROPERTIES)]);
  const body = doc.getElementsByTagNameNS(WORD, 'body')[0];
  const [heading, ...layout] = children(body);
  const documentEnd = layout.at(-1);
  const items = paragraphContent(text);
  const bookmarks = new Map();
  for (const item of items) {
    if (!item.style.startsWith('Heading')) continue;
    item.bookmark = { id: String(bookmarks.size + 1), name: 'MuninSection' + (bookmarks.size + 1) };
    const slug = fragment(item.text);
    if (bookmarks.has(slug)) {
      delete item.bookmark;
      continue;
    }
    bookmarks.set(slug, item.bookmark.name);
  }
  function appendLink(paragraph, label, address) {
    let anchor;
    let relId;
    if (address.startsWith('#')) {
      anchor = bookmarks.get(fragment(address.slice(1)));
      if (!anchor) return false;
    } else {
      let url;
      try { url = new URL(address); } catch { return false; }
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return false;
      relId = 'muninLink' + relationships.documentElement.childNodes.length;
      const relation = relationships.createElementNS(PACKAGE_REL, 'Relationship');
      relation.setAttribute('Id', relId);
      relation.setAttribute('Type', REL + '/hyperlink');
      relation.setAttribute('Target', url.href);
      relation.setAttribute('TargetMode', 'External');
      relationships.documentElement.appendChild(relation);
    }
    const link = wordElement(doc, 'hyperlink', paragraph, anchor ? { anchor } : {});
    if (relId) link.setAttributeNS(REL, 'r:id', relId);
    const format = new Map([['rStyle', wordElement(doc, 'rStyle', null, { val: 'Hyperlink' })]]);
    addText(doc, link, label, format);
    return true;
  }
  addText(doc, heading, title);
  for (const item of items.length ? items : [{ text: '', style: 'Normal' }]) {
    const paragraph = wordElement(doc, 'p');
    wordElement(doc, 'pStyle', wordElement(doc, 'pPr', paragraph), { val: item.style });
    if (item.bookmark) wordElement(doc, 'bookmarkStart', paragraph, item.bookmark);
    appendContent(doc, paragraph, item.text, appendLink);
    if (item.bookmark) wordElement(doc, 'bookmarkEnd', paragraph, { id: item.bookmark.id });
    body.insertBefore(paragraph, documentEnd);
  }
  const titleProperty = properties.createElementNS(METADATA, 'dc:title');
  titleProperty.appendChild(properties.createTextNode(title));
  properties.documentElement.appendChild(titleProperty);
  for (const [name, xml] of [[DOCUMENT, doc], [LINKS, relationships], [PROPERTIES, properties]]) {
    zip.file(name, serializer.serializeToString(xml));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { generate, validTemplateId };
