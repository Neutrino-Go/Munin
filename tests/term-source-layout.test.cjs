'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {extract} = require('../src/core/term-source.cjs');

const splitHeadings = ['英文缩写', '英文全称', '术语', '含义', '出处'];
const material = (id, name) => ({id, name, version: 2, hash: id, topic: id});

function table(rows, title = '一、术语') {
  let index = 0;
  return {id: 'chapter-1', title, paragraphs: rows.flatMap((columns, row) => columns.map((text, col) => ({
    index: ++index, text, table: {table: 'terms', row, col}
  })))};
}

test('新版词典识别五列、可选符号和原表全部段落，同时保留旧词条编号', () => {
  const dictionary = material('dictionary', '术语词典.docx');
  const oldChapter = table([['术语', '英文全称', '含义', '出处'],
    ['DNS', 'Domain Name System', '解析域名', '第 3 节']]);
  const updated = table([[...splitHeadings, '符号'],
    ['DNS', 'Domain Name System', '域名系统', '解析域名', '第 3 节', ''],
    ['', 'Fermi Level', '费米能级', '热平衡时的能量参考', '', 'EF'],
    ['HM', 'Hard Mask', '硬掩膜', '', '第 5 节', '']]);
  const [previous] = extract([dictionary], () => [oldChapter]).terms;
  const {terms, skipped} = extract([dictionary], () => [updated]);
  assert.deepEqual(skipped, []);
  assert.deepEqual(terms.map(term => term.term), ['DNS', '费米能级', 'HM']);
  const [dns, fermi, mask] = terms;
  assert.equal(dns.id, previous.id);
  assert.deepEqual([dns.fullName, dns.zhName, dns.meaning, dns.source.label], ['Domain Name System', '域名系统', '解析域名', '第 3 节']);
  assert.deepEqual(dns.source.paragraphIndexes, [7, 8, 9, 10, 11, 12]);
  assert.equal(dns.source.materialVersion, 2);
  assert.ok(fermi.aliases.includes('EF'));
  assert.equal(mask.meaning, '硬掩膜');
});

test('词条缺失时不添加孤立的补充引用，厂内外同名词条仍独立', () => {
  const furnace = material('furnace', '炉管工艺.docx');
  const dictionary = material('dictionary', '术语词典.docx');
  const furnaceChapter = {id: 'chapter-2', title: '炉管的结构与运行', paragraphs: [
    {index: 1, text: '卧式炉（Horizontal Furnace）'},
    {index: 2, text: '石英管沿水平方向布置。'}
  ]};
  assert.deepEqual(extract([furnace], () => [furnaceChapter]).terms, []);
  const equipment = table([splitHeadings,
    ['VF', 'Vertical Furnace', '立式炉管', '晶舟竖直布置', '炉管工艺'],
    ['VF', 'Vertical Furnace', '扩散和外延模块（厂内定义）', '厂内归属仅作参考', '扩散工艺']]);
  const {terms} = extract([furnace, dictionary], item => item === furnace ? [furnaceChapter] : [equipment]);
  assert.equal(terms.length, 1);
  const [vf] = terms;
  assert.equal(vf.context, '通用设备定义');
  assert.equal(vf.senses.length, 1);
  assert.equal(vf.senses[0].context, '厂内定义');
  assert.ok(vf.sources.some(source => source.materialId === furnace.id));
});
