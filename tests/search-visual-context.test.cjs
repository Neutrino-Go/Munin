'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const Media = require('../src/core/search-media.cjs');

const glossary = [
 { term: 'ALO', fullName: 'Aluminum Oxide / Alumina', zhName: '氧化铝（Al₂O₃）' },
 { term: 'AIO', fullName: 'All-in-One', zhName: '一体化工艺' },
 { term: 'TMA', fullName: 'Trimethylaluminum', zhName: '三甲基铝（Al(CH3)3）', meaning: '氧化铝前驱体' }
];

test('expands exact glossary names and formula spellings without conflating precursors or acronyms', () => {
 for(const query of ['ALO', '氧化铝', 'Al₂O₃', 'Al2O3']){
  const aliases = Media.conceptAliases(query, glossary);
  const matches = Media.textMatcher([query, ...aliases]);
  assert.ok(matches('工厂使用 Al₂O₃ 薄膜。'));
  assert.ok(matches('ALO 图形化'));
  assert.ok(matches('Aluminum Oxide'));
  assert.equal(matches('AIO 一体化工艺'), false);
  assert.equal(matches('三甲基铝和 ALD'), false);
  assert.equal(matches('HALO、Metalorganic'), false);
 }
 assert.deepEqual(Media.conceptAliases('ABC', [{term:'ABC', zhName:'含义甲'}, {term:'ABC', zhName:'含义乙'}]), []);
 const precursor = Media.conceptAliases('TMA', glossary);
 assert.ok(precursor.includes('Al(CH3)3'));
 assert.ok(!precursor.includes('Al')&&!precursor.includes('CH3'));
});

test('image lookup uses adjacent indexed evidence and ignores remote mentions, instructions, and older source versions', () => {
 const db = new DatabaseSync(':memory:');
 try {
  db.exec('CREATE TABLE entities (collection TEXT,id TEXT,json TEXT); CREATE TABLE document_sections (material_id TEXT,version INTEGER,id TEXT,body TEXT);');
  Media.installIndex(db);
  const material = { id:'material', version:2, name:'介质工艺.docx', topic:'topic', status:'indexed' };
  db.prepare('INSERT INTO entities VALUES (?,?,?)').run('materials', material.id, JSON.stringify(material));
  const sections = new Map();
  const figure = (caption,letter) => ({ caption,assetId:letter.repeat(64),src:'data:image/png;base64,AAAA' });
  const add = (chapter,version=2) => {
   db.prepare('INSERT INTO document_sections VALUES (?,?,?,?)').run(material.id,version,chapter.id,chapter.paragraphs.map(p=>p.text).join('\n'));
   Media.indexSection(db,material.id,version,chapter);
   sections.set(version+'|'+chapter.id,chapter);
  };
  add({id:'reaction',title:'反应循环',paragraphs:[
   {index:0,text:'前言'},{index:1,text:'2 Al(CH3)3 + 3 H2O → Al2O3 + 6 CH4'},
   {index:2,text:'',figures:[figure('图 9-1 三甲基铝与水蒸气的 ALD 循环','a')]},
   {index:3,text:'结束'},{index:4,text:'材料顺序'},{index:5,text:'另一项'},
   {index:6,text:'',figures:[figure('无关插图','b')]},
   {index:7,text:'氧化铝',role:'document-instruction'}
  ]});
  add({id:'unrelated',title:'HALO',paragraphs:[{index:0,text:'HALO',figures:[figure('另一插图','c')]}]});
  add({id:'obsolete',title:'ALO',paragraphs:[{index:0,text:'',figures:[figure('旧图','d')]}]},1);
  const service = {directory:__dirname,store:{db,getSection:(id,version,chapterId)=>sections.get(version+'|'+chapterId)}};
  const state = {materials:[material],galaxy:{interactiveDemos:[]}};
  const find = query => Media.visualRows(service,state,[],{topic:'工艺'},query,Media.conceptAliases(query,glossary));
  assert.deepEqual(find('ALO').map(item=>item.title),['图 9-1 三甲基铝与水蒸气的 ALD 循环']);
  assert.match(find('ALO')[0].matchContext,/→ Al2O3/);
  assert.equal(find('ALO')[0].paragraphIndex,2);
  assert.equal(find('Al₂O₃').length,1);
  assert.equal(find('三甲基铝').length,1);
  assert.equal(find('AIO').length,0);
 } finally {
  db.close();
 }
});
