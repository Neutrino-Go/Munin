'use strict';

const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML = 'http://www.w3.org/XML/1998/namespace';
const paragraphProperties = new Set([
  'pStyle', 'keepLines', 'widowControl', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs',
  'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct',
  'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind',
  'contextualSpacing', 'mirrorIndents', 'jc', 'textDirection', 'textAlignment'
]);
const runPropertyOrder = [
  'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike',
  'outline', 'shadow', 'emboss', 'imprint', 'color', 'spacing', 'w', 'kern',
  'sz', 'szCs', 'highlight', 'u', 'bdr', 'shd', 'rtl', 'cs', 'lang', 'eastAsianLayout'
];
const commonRunProperties = new Set(runPropertyOrder.filter(name => name !== 'rStyle'));
const cellProperties = new Set(['tcW','tcBorders','shd','noWrap','tcMar','textDirection','tcFitText','vAlign','hideMark']);
const nonBodyStyleName = /^(?:heading\s*[1-9]|标题\s*[1-9]|標題\s*[1-9]|title|subtitle|caption|caption\s*text|题注|題注|图注|圖注|list.*|列表.*|脚注.*|註腳.*|footnote.*|endnote.*|bibliography.*|toc\s*\d*)$/iu;
const formattingElements = new Set([
  'pPr', 'rPr', ...paragraphProperties, ...runPropertyOrder, 'tab',
  'top', 'left', 'bottom', 'right', 'between', 'bar', 'start', 'end'
]);
const wordChildren = parent => Array.from(parent?.childNodes || []).filter(item => item.namespaceURI === WORD && item.nodeType === 1);
const child = (parent, name) => wordChildren(parent).find(item => item.localName === name);
const value = (parent, name = 'val') => parent?.getAttributeNS(WORD, name) || '';
const textRuns = paragraph => wordChildren(paragraph).filter(item => item.localName === 'r' && wordChildren(item).some(runChild => runChild.localName === 't' && runChild.textContent.trim()));
const normalizedName = name => name.replace(/[_-]/gu, ' ').trim().replace(/\s+/gu, ' ');

function wordElement(doc, name, parent, attributes = {}) {
  const element = doc.createElementNS(WORD, 'w:' + name);
  for (const [key, entry] of Object.entries(attributes)) element.setAttributeNS(WORD, 'w:' + key, String(entry));
  if (parent) parent.appendChild(element);
  return element;
}

function properties(parent, permitted) {
  return new Map(wordChildren(parent).filter(item => permitted.has(item.localName)).map(item => [item.localName, item]));
}

function signature(element) {
  const attributes = Array.from(element.attributes).map(attr => [String(attr.namespaceURI), attr.localName, attr.value]).sort();
  return JSON.stringify([element.localName, attributes, wordChildren(element).map(signature)]);
}

function matchingRunProperties(paragraph) {
  const runs = textRuns(paragraph);
  const mark = properties(child(child(paragraph, 'pPr'), 'rPr'), commonRunProperties);
  if (!runs.length) return mark;
  const [shared, ...later] = runs.map(run => properties(child(run, 'rPr'), commonRunProperties));
  const differing = new Set();
  for (const format of later) {
    for (const name of new Set([...shared.keys(), ...format.keys()])) {
      const first = shared.get(name);
      const second = format.get(name);
      if (!first || !second || signature(first) !== signature(second)) differing.add(name);
    }
  }
  for (const name of differing) {
    shared.delete(name);
    mark.delete(name);
  }
  return new Map([...mark, ...shared]);
}

function styleContext(styles) {
  const definitions = wordChildren(styles?.documentElement).filter(item => item.localName === 'style');
  const byId = new Map(definitions.map(style => [value(style, 'styleId'), style]));

  function specialized(id, previous = new Set()) {
    if (!id || previous.has(id) || previous.size >= 30) return false;
    const definition = byId.get(id);
    if (nonBodyStyleName.test(normalizedName(id)) || nonBodyStyleName.test(normalizedName(value(child(definition, 'name'))))) return true;
    const pPr = child(definition, 'pPr');
    if (child(pPr, 'numPr') || child(pPr, 'framePr') || /^[0-8]$/u.test(value(child(pPr, 'outlineLvl')))) return true;
    previous.add(id);
    return specialized(value(child(definition, 'basedOn')), previous);
  }

  function sectionHeading(paragraph) {
    const pPr = child(paragraph, 'pPr');
    const level = value(child(pPr, 'outlineLvl'));
    if (level !== '') return /^[0-8]$/u.test(level);
    let id = value(child(pPr, 'pStyle'));
    const visited = new Set();
    while (id && !visited.has(id) && visited.size < 30) {
      const definition = byId.get(id);
      const outline = value(child(child(definition, 'pPr'), 'outlineLvl'));
      if (outline !== '') return /^[0-8]$/u.test(outline);
      if ([id, value(child(definition, 'name'))].some(name => /^(?:heading\s*[1-9]|标题\s*[1-9]|標題\s*[1-9]|title)$/iu.test(normalizedName(name)))) return true;
      visited.add(id);
      id = value(child(definition, 'basedOn'));
    }
    return false;
  }

  function bodyParagraph(paragraph) {
    if (paragraph?.namespaceURI !== WORD || paragraph.localName !== 'p') return false;
    const pPr = child(paragraph, 'pPr');
    if (sectionHeading(paragraph) || specialized(value(child(pPr, 'pStyle')))) return false;
    if (child(pPr, 'numPr') || child(pPr, 'sectPr') || child(pPr, 'framePr')) return false;
    return textRuns(paragraph).length > 0 && !paragraph.getElementsByTagNameNS(WORD, 'drawing').length;
  }

  function nextBodyStyle(paragraph) {
    const id = value(child(child(paragraph, 'pPr'), 'pStyle'));
    const next = value(child(byId.get(id), 'next'));
    return byId.has(next) && !specialized(next) ? next : '';
  }

  const standardLink = definitions.find(style => value(style, 'type') === 'character' &&
    [value(style, 'styleId'), value(child(style, 'name'))].some(name => /^(?:hyperlink|超链接|超連結)$/iu.test(name)));
  return { sectionHeading, bodyParagraph, nextBodyStyle, hyperlinkStyle: value(standardLink, 'styleId') };
}

function copyProperties(doc, parent, tag, source) {
  if (source.size === 0) return null;
  const container = wordElement(doc, tag);
  for (const item of source.values()) container.appendChild(doc.importNode(item, true));
  parent.insertBefore(container, parent.firstChild);
  return container;
}

function bodyFormat(anchor, styles) {
  if (styles.bodyParagraph(anchor)) return paragraphFormat(anchor);
  const isHeading = styles.sectionHeading(anchor);
  const walk = direction => {
    for (let sibling = anchor[direction]; sibling; sibling = sibling[direction]) {
      if (sibling.nodeType !== 1) continue;
      if (sibling.localName === 'sectPr' || styles.sectionHeading(sibling) || child(child(sibling, 'pPr'), 'sectPr')) break;
      if (styles.bodyParagraph(sibling)) return sibling;
    }
    return null;
  };
  const nearby = (!isHeading && walk('previousSibling')) || walk('nextSibling');
  return nearby ? paragraphFormat(nearby) : { paragraph: new Map(), run: new Map(), nextStyle: styles.nextBodyStyle(anchor) };
}

function paragraphFormat(paragraph) {
  return {
    paragraph: properties(child(paragraph, 'pPr'), paragraphProperties),
    run: matchingRunProperties(paragraph)
  };
}

function formattedParagraph(doc, format) {
  const paragraph = wordElement(doc, 'p');
  if (format?.nextStyle) wordElement(doc, 'pStyle', wordElement(doc, 'pPr', paragraph), { val: format.nextStyle });
  else if (format) copyProperties(doc, paragraph, 'pPr', format.paragraph);
  return paragraph;
}

function orderedRunProperties(source) {
  return new Map(runPropertyOrder.filter(name => source.has(name)).map(name => [name, source.get(name)]));
}

function linkFormat(doc, format, styles) {
  const source = doc.getElementsByTagNameNS(WORD, 'hyperlink');
  const sample = Array.from(source).map(item => child(child(item, 'r'), 'rPr')).find(Boolean);
  const linkRun = new Map(format.run);
  // Existing hyperlinks are the formatting reference. Copy only properties, not links or runs.
  const inherited = properties(sample, new Set([...commonRunProperties, 'rStyle']));
  for (const [name, element] of inherited) linkRun.set(name, element);
  if (!inherited.has('rStyle') && styles.hyperlinkStyle) linkRun.set('rStyle', wordElement(doc, 'rStyle', null, { val: styles.hyperlinkStyle }));
  if (inherited.size || styles.hyperlinkStyle) {
    if (!inherited.has('color')) linkRun.delete('color');
    if (!inherited.has('u')) linkRun.delete('u');
  } else {
    linkRun.set('color', wordElement(doc, 'color', null, { val: '0563C1', themeColor: 'hyperlink' }));
    linkRun.set('u', wordElement(doc, 'u', null, { val: 'single' }));
  }
  return orderedRunProperties(linkRun);
}

function addText(doc, parent, text, format = new Map()) {
  const run = wordElement(doc, 'r', parent);
  copyProperties(doc, run, 'rPr', orderedRunProperties(format));
  const item = wordElement(doc, 't', run);
  item.setAttributeNS(XML, 'xml:space', 'preserve');
  item.appendChild(doc.createTextNode(text));
  return run;
}

function tableCell(doc, row, text, reference) {
  const cell = wordElement(doc, 'tc', row);
  if (reference) copyProperties(doc, cell, 'tcPr', properties(child(reference, 'tcPr'), cellProperties));
  const referenceParagraph = child(reference, 'p');
  const format = referenceParagraph ? paragraphFormat(referenceParagraph) : null;
  const paragraph = formattedParagraph(doc, format);
  cell.appendChild(paragraph);
  addText(doc, paragraph, text, format?.run);
}

function editableParagraphFormat(paragraph) {
  const direct = wordChildren(paragraph);
  const runs = direct.filter(item => item.localName === 'r');
  if (paragraph?.namespaceURI !== WORD || paragraph.localName !== 'p' || !runs.length ||
    Array.from(paragraph.children || paragraph.childNodes).some(item => item.nodeType === 1 && item.namespaceURI !== WORD) ||
    direct.some(item => !['pPr','r'].includes(item.localName)) ||
    runs.some(run => Array.from(run.childNodes).some(item => item.nodeType === 1 &&
      (item.namespaceURI !== WORD || !['rPr','t'].includes(item.localName))))) return null;
  const first = child(runs[0], 'rPr');
  const firstSignature = first && signature(first);
  if (runs.some(run => {
    const runProperties = child(run, 'rPr');
    return (runProperties && signature(runProperties)) !== firstSignature;
  })) return null;
  const pPr = child(paragraph, 'pPr');
  if ([pPr, first].filter(Boolean).some(container => [container, ...container.getElementsByTagName('*')].some(item =>
    item.namespaceURI !== WORD || !formattingElements.has(item.localName)))) return null;
  const format = paragraphFormat(paragraph);
  const characterStyle = child(first, 'rStyle');
  if (characterStyle) format.run.set('rStyle', characterStyle);
  return format;
}

module.exports = {
  wordElement, styleContext, bodyFormat, formattedParagraph, linkFormat, addText, tableCell,
  formattingElements, editableParagraphFormat
};
