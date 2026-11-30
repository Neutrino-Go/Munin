'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { validate, projection } = require('../src/core/question-source-diagrams.cjs');

const annealLines = [
 '                加热（能量）+ 保温（时间）',
 '                        │',
 '        ┌───────────────┼────────────────┐',
 '   原子互扩散        键重组 / 缩合      缺陷运动',
 '  （化学势梯度）     （降低键能）      （降低应变能）',
 '        │               │                 │',
 '     合金化          致密化           应力释放',
 '   （界面消失）   （孔洞闭合、n↑）   （bow 减小）',
 '图 2-3  退火三种效果同源于“热激活的原子迁移”'
];

function fixture(version, chapterId, start) {
 const material = { id: 'material', version, hash: String(version) };
 const section = {
  title: '一张图看懂三种退火效果',
  paragraphs: annealLines.map((text, index) => ({ text, index: start + index }))
 };
 const service = {
  store: {
   getSection(id, v, chapter) {
    return id === material.id && v === version && chapter === chapterId ? section : null;
   }
  }
 };
 const view = { diagramId: 'anneal-effects', chapterId, paragraphIndexes: section.paragraphs.map(p => p.index) };
 const question = { code: 'SEM-Q000054', type: '简答', title: '说明三种退火作用的微观过程。' };
 return { material, section, service, view, question };
}

test('a reviewed diagram accepts the same source after paragraph numbering shifts', () => {
 const prior = fixture(10, 'chapter-373', 374);
 const oldView = validate(prior.service, prior.material, { diagramId: 'anneal-effects', chapterId: 'chapter-373' }, prior.question);
 assert.deepEqual(oldView.paragraphIndexes, prior.view.paragraphIndexes);

 const next = fixture(11, 'chapter-374', 375);
 const materialView = validate(next.service, next.material, { ...next.view, questionDigest: oldView.questionDigest }, next.question);
 assert.equal(materialView.materialVersion, 11);
 assert.deepEqual(materialView.paragraphIndexes, next.view.paragraphIndexes);
 const reviewed = { ...next.question, materialView };
 assert.deepEqual(projection(next.service, next.material, reviewed, false).paragraphs, []);
 assert.deepEqual(projection(next.service, next.material, reviewed, true).paragraphs, next.section.paragraphs);
});

test('a diagram with revised source wording, wrong question or irregular bounds needs review', () => {
 const next = fixture(11, 'chapter-374', 375);
 const { service, material, view, question, section } = next;
 assert.throws(() => validate(service, material, view, { ...question, code: 'SEM-Q000055' }), { code: 'MATERIAL_SCHEMA' });
 assert.throws(() => validate(service, material, { ...view, paragraphIndexes: [375, 377] }, question), { code: 'MATERIAL_SCHEMA' });
 section.paragraphs[7].text = section.paragraphs[7].text.replace('bow 减小', 'bow 增大');
 assert.throws(() => validate(service, material, view, question), { code: 'FILE_CHANGED' });
});
