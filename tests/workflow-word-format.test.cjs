'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const JSZip = require('jszip');
const { hash } = require('../src/core/domain.cjs');
const { appendDocx, parseXml, extract } = require('../src/adapters/documents.cjs');
const { revise } = require('../src/adapters/workflow-word.cjs');
const { editableParagraphFormat } = require('../src/adapters/word-format.cjs');

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const stylePart = '<w:styles xmlns:w="' + word + '">' +
  '<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="LabBody"><w:name w:val="Lab Body"/><w:basedOn w:val="Normal"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="LabHeading"><w:name w:val="Lab Heading"/><w:next w:val="LabBody"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>' +
  '<w:style w:type="character" w:styleId="LinkTint"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="007C7C"/><w:u w:val="single"/></w:rPr></w:style>' +
  '</w:styles>';
const header = '<w:hdr xmlns:w="' + word + '"><w:p><w:r><w:t>原有页眉</w:t></w:r></w:p></w:hdr>';
const heading = value =>
  '<w:p><w:pPr><w:pStyle w:val="LabHeading"/><w:keepNext/><w:pageBreakBefore/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="36"/></w:rPr><w:t>' + value + '</w:t></w:r></w:p>';
const bodyProps = '<w:pPr><w:pStyle w:val="LabBody"/><w:spacing w:after="110"/><w:ind w:firstLine="220"/></w:pPr>';
const font = '<w:rFonts w:ascii="Calibri" w:eastAsia="宋体"/>';
const bodyRun = value => '<w:r><w:rPr>' + font + '<w:sz w:val="22"/></w:rPr><w:t>' + value + '</w:t></w:r>';
const table = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/></w:tblGrid>' +
  '<w:tr><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p>' + bodyRun('原表格内容') + '</w:p></w:tc></w:tr></w:tbl>';
const numbered = '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>' +
  '<w:r><w:rPr><w:b/><w:sz w:val="30"/></w:rPr><w:t>原列表</w:t></w:r></w:p>';
const standardBody = '<w:p>' + bodyProps + bodyRun('同章节正文') +
  '<w:r><w:rPr>' + font + '<w:b/><w:sz w:val="22"/></w:rPr><w:t>局部强调</w:t></w:r></w:p>';
const sectionProperties = '<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';
const section = heading('第一章') + standardBody + numbered + table + heading('第二章') + sectionProperties;

async function wordFixture(content) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="' + relationships + '/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdStyles" Type="' + relationships + '/styles" Target="styles.xml"/>' +
    '<Relationship Id="rIdHeader" Type="' + relationships + '/header" Target="header1.xml"/></Relationships>');
  zip.file('word/styles.xml', stylePart);
  zip.file('word/header1.xml', header);
  zip.file('word/document.xml', '<w:document xmlns:w="' + word + '" xmlns:r="' + relationships + '"><w:body>' + content + '</w:body></w:document>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

const elements = (node, name) => Array.from(node.getElementsByTagNameNS(word, name));
const attr = (element, key) => element?.getAttributeNS(word, key);
const findParagraph = (dom, value) => elements(dom, 'p').find(paragraph =>
  elements(paragraph, 't').map(part => part.textContent).join('') === value);

async function decode(bytes) {
  const zip = await JSZip.loadAsync(bytes);
  return { zip, dom: parseXml(await zip.file('word/document.xml').async('string')) };
}

function checkBodyFormat(paragraph) {
  assert.equal(attr(elements(paragraph, 'pStyle')[0], 'val'), 'LabBody');
  assert.equal(attr(elements(paragraph, 'spacing')[0], 'after'), '110');
  assert.equal(attr(elements(paragraph, 'ind')[0], 'firstLine'), '220');
  assert.equal(attr(elements(paragraph, 'rFonts')[0], 'eastAsia'), '宋体');
  assert.equal(attr(elements(paragraph, 'sz')[0], 'val'), '22');
  assert.equal(elements(paragraph, 'b').length, 0);
  assert.equal(elements(paragraph, 'numPr').length, 0);
  assert.equal(elements(paragraph, 'outlineLvl').length, 0);
  assert.equal(elements(paragraph, 'pageBreakBefore').length, 0);
}

test('revision keeps local typography after a list and uses the source Word hyperlink style', async () => {
  const original = await wordFixture(section);
  const result = await revise(original, {
    insertions: [{ index: 2, lines: ['补充说明', '新增正文'], key: 'supplement' }],
    terms: [],
    bookmarks: [{ anchor: 4, name: 'MuninFixtureChapter' }],
    links: [{ anchor: { inserted: 'supplement:body' }, name: 'MuninFixtureChapter', label: '查看第二章' }]
  });
  assert.equal(Object.keys(result.inserted).length, 2);
  const { zip, dom } = await decode(result.bytes);
  checkBodyFormat(findParagraph(dom, '补充说明'));
  checkBodyFormat(findParagraph(dom, '新增正文　查看第二章'));
  const target = findParagraph(dom, '第二章');
  assert.equal(attr(elements(target, 'bookmarkStart')[0], 'name'), attr(elements(dom, 'hyperlink')[0], 'anchor'));
  assert.equal(attr(elements(dom, 'rStyle')[0], 'val'), 'LinkTint');
  assert.equal(elements(dom, 'tbl').length, 1);
  assert.equal(elements(dom, 'tbl')[0].textContent, '原表格内容');
  assert.equal(elements(dom, 'sectPr').length, 1);
  assert.equal(await zip.file('word/styles.xml').async('string'), stylePart);
  assert.equal(await zip.file('word/header1.xml').async('string'), header);
  assert.equal(attr(elements(findParagraph(dom, '第一章'), 'sz')[0], 'val'), '36');
});

test('writeback after an empty heading follows its body style and keeps the original outline', async t => {
  const root = path.resolve(__dirname, '../.local/workflow-word-format-tests');
  await fs.mkdir(root, { recursive: true });
  const directory = await fs.mkdtemp(path.join(root, 'case-'));
  t.after(async () => {
    assert.ok(path.resolve(directory).startsWith(root + path.sep));
    await fs.rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });
  const original = await wordFixture(section);
  const filePath = path.join(directory, 'writeback.docx');
  const backupPath = path.join(directory, 'before.docx');
  await fs.writeFile(filePath, original);
  await appendDocx(filePath, { expectedHash:hash(original), paragraphIndex:4, text:'第二章补充', backupPath });
  const { dom } = await decode(await fs.readFile(filePath));
  const newParagraph = findParagraph(dom, '第二章补充');
  assert.equal(attr(elements(newParagraph, 'pStyle')[0], 'val'), 'LabBody');
  assert.equal(elements(newParagraph, 'keepNext').length, 0);
  assert.equal(elements(newParagraph, 'pageBreakBefore').length, 0);
  assert.equal(elements(newParagraph, 'b').length, 0);
  const output = await extract(filePath);
  assert.deepEqual(output.chapters.map(chapter => chapter.title), ['第一章','第二章']);
  assert.ok(output.chapters[1].paragraphs.some(paragraph => paragraph.text === '第二章补充'));
  assert.deepEqual(await fs.readFile(backupPath), original);
});

test('appended glossary row inherits body cell widths and text style column by column', async () => {
  const widths = [900, 1700, 2400, 3100];
  const row = (labels, styled) => '<w:tr>' + labels.map((label, index) =>
    '<w:tc>' + (styled ? '<w:tcPr><w:tcW w:type="dxa" w:w="' + widths[index] + '"/></w:tcPr>' : '') +
    '<w:p>' + (styled ? bodyProps : '') + bodyRun(label) + '</w:p></w:tc>').join('') + '</w:tr>';
  const original = await wordFixture('<w:tbl><w:tblPr/><w:tblGrid/>' +
    row(['术语','英文全称','含义','出处'], false) + row(['REC','Recalled','原含义','原出处'], true) + '</w:tbl>' + sectionProperties);
  const revised = await revise(original, {
    insertions: [], bookmarks: [], links: [],
    terms: [{ index: 7, chapterIndexes: [0,1,2,3,4,5,6,7],
      term: { name:'SRC', englishName:'Source', definition:'资料来源' }, origin: '示例正文', key: 'term' }]
  });
  const { dom } = await decode(revised.bytes);
  const bodyRow = elements(dom, 'tr').at(-1);
  assert.equal(bodyRow.textContent, 'SRCSource资料来源示例正文');
  const cells = elements(bodyRow,'tc');
  assert.deepEqual(cells.map(cell => Number(attr(elements(cell, 'tcW')[0], 'w'))), widths);
  cells.forEach(cell => checkBodyFormat(elements(cell, 'p')[0]));
});

test('text-only manual reconciliation admits consistently formatted paragraphs and rejects mixed markup', async () => {
  const { dom } = await decode(await wordFixture(section +
    '<w:p>' + bodyProps + bodyRun('单一样式') + bodyRun('另一段文本') + '</w:p>'));
  assert.ok(editableParagraphFormat(findParagraph(dom, '单一样式另一段文本')));
  assert.equal(editableParagraphFormat(findParagraph(dom, '同章节正文局部强调')), null);
  assert.equal(editableParagraphFormat(findParagraph(dom, '原列表')), null);
});
