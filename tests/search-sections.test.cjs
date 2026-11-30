'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { Store } = require('../src/core/store.cjs');

function chapter(id, title, text) {
 return { id, title, paragraphs: [{ index: 1, text }] };
}

function fixture(t) {
 const store = new Store(':memory:');
 t.after(() => store.close());
 store.transaction('fixture.materials', state => {
  state.materials.push(
   { id: 'document', name: '资料.docx', status: 'indexed', version: 2 },
   { id: 'archived', name: '归档.docx', status: 'archived', version: 1 },
   { id: 'unlinked', name: '待关联.docx', status: 'indexed', version: 1, needsRebind: true }
  );
 });
 return store;
}

test('search excludes historical, archived and unavailable sections before the limit', t => {
 const store = fixture(t);
 store.putSections('document', 1, [chapter('old', '仅正文', '字面串 %_\\')]);
 store.putSections('archived', 1, [chapter('hidden', '字面串 %_\\', '')]);
 store.putSections('unlinked', 1, [chapter('unlinked', '字面串 %_\\', '')]);
 store.putSections('document', 2, [
  chapter('body', '仅正文', '前置内容含字面串 %_\\'),
  chapter('title', '字面串 %_\\', '当前版本')
 ]);
 const result = store.searchSections(' %_\\ ', 1);
 assert.deepEqual(result.map(row => ({...row})), [{ material_id: 'document', version: 2, id: 'title', title: '字面串 %_\\', excerpt: '当前版本' }]);
});

test('verified aliases rank and deduplicate sections, using the actual bounded occurrence for the excerpt', t => {
 const store = fixture(t);
 store.putSections('document', 2, [
  chapter('substring', 'HALO / aloes / XAl2O3Q', '另一个概念 AIO 与 aloe'),
  chapter('mechanism', '反应循环', '长段前言'.repeat(100) + '成膜式的产物为 Al₂O₃。' + '过程说明'.repeat(100) + '参考词条氧化铝。'),
  chapter('alias-title', '氧化铝用途', '氧化铝与 Al2O3 出现在同一章'),
  chapter('direct-title', '厂内 ALO 工序', '成膜产物为氧化铝。'),
  chapter('direct-body', '直接证据', '前言 HALO' + '说明'.repeat(120) + '此处 ALO 用作硬掩模。'),
  chapter('precursor', '前驱体', '本段只提三甲基铝和水蒸气。')
 ]);
 const result = store.searchSections('ALO', 30, ['氧化铝','Al2O3','Al₂O₃','alo','氧化铝']);
 assert.deepEqual(result.map(row => row.id), ['direct-title','alias-title','direct-body','mechanism']);
 assert.match(result[2].excerpt, /ALO 用作硬掩模/);
 assert.match(result[3].excerpt, /产物为 Al₂O₃/);
 const preferred = store.searchSections('ALO', 2, ['氧化铝','Al2O3','Al₂O₃'], [
  {materialId:'document',version:2,chapterId:'mechanism'},
  {materialId:'document',version:2,chapterId:'precursor'}
 ]);
 assert.deepEqual(preferred.map(row => row.id), ['direct-title','mechanism']);
 assert.equal(store.searchSections('三甲基铝')[0].id, 'precursor');
});

test('an expansion containing a hyphen stays a literal search term', t => {
 const store = fixture(t);
 store.putSections('document', 2, [chapter('aio', '整合工序', '工序以 All-in-One 的方式组合。')]);
 assert.deepEqual(store.searchSections('AIO', 30, ['All-in-One']).map(row => row.id), ['aio']);
});
