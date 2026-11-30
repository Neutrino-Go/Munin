'use strict';

const assert=require('node:assert/strict');
const test=require('node:test');
const {sync,questionLinks}=require('../src/core/term-questions.cjs');

function material(id){
 return {id,name:id+'.docx',topic:'band',status:'indexed',version:1,hash:id+'-hash',chapters:[{id:'section'}]};
}

function citation(document,index=5){
 return {materialId:document.id,materialVersion:document.version,sourceHash:document.hash,
  chapterId:'section',paragraphIndex:index,paragraphIndexes:[index,index+1]};
}

function fixture(){
 const first=material('工艺'), second=material('术语');
 const state={materials:[first,second],knowledge:{band:'能带'},questions:[],questionVersions:[],codeSequence:1};
 const entry={id:'original-vf',term:'VF',fullName:'Vertical Furnace',meaning:'用于厂内特定模块。',source:citation(first)};
 sync(state,[entry]);
 return {first,second,state,entry,question:state.questions[0]};
}

test('词表重新解析保留当前原文已审核题，实际原文换版仍要求复核',()=>{
 const {first,state,entry,question}=fixture();
 question.explanation='经核对，旧题保留手工说明。';
 first.updatedAt='2099-01-01T00:00:00.000Z';
 const frozen=structuredClone(question);
 assert.equal(sync(state,[{...entry,meaning:'五列词表将用途另置。'}]).unchanged,1);
 assert.deepEqual(question,frozen);
 first.version=2;first.hash='next';
 assert.equal(sync(state,[{...entry,source:citation(first)}]).needsVerification,1);
 assert.equal(question.status,'needsVerification');
 assert.deepEqual(state.questionVersions[0].snapshot,frozen);
});

test('新版词条别名复用相同原文中的已审核题，另一个原文段落仍可生成新题',()=>{
 const {first,state,entry,question}=fixture();
 const alias={...entry,id:'layout-vf',term:'VF（立式炉）'};
 const other={...entry,id:'other-vf',source:citation(first,11)};
 const terms=[alias,other];
 const frozen=structuredClone(question);
 assert.deepEqual(questionLinks(state,terms).get('["layout-vf",""]'),{termId:'original-vf',senseId:''});
 assert.equal(sync(state,terms).added,1);
 assert.deepEqual(question,frozen);
 assert.equal(state.questions[1].termStudyId,'other-vf');
 assert.equal(state.questionVersions.length,0);
});

test('同一旧题有多个新释义候选时保留旧题并跳过自动重复生成',()=>{
 const {state,entry,question}=fixture();
 const terms=[{...entry,id:'candidate-a'},{...entry,id:'candidate-b'}];
 const frozen=structuredClone(question);
 assert.equal(questionLinks(state,terms).size,0);
 assert.equal(sync(state,terms).skipped,2);
 assert.deepEqual(state.questions,[frozen]);
});

test('保留旧词义键的题号可以匹配新词义中的原补充引文',()=>{
 const {first,second,state,entry,question}=fixture();
 question.termStudySenseId='old-sense';
 const frozen=structuredClone(question);
 const terms=[{...entry,source:citation(second),sources:[citation(first)],studyPromptContext:'厂内模块'}];
 assert.deepEqual(questionLinks(state,terms).get('["original-vf",""]'),{termId:'original-vf',senseId:'old-sense'});
 assert.equal(sync(state,terms).added,0);
 assert.deepEqual(state.questions,[frozen]);
 first.version=2;first.hash='updated';
 assert.equal(questionLinks(state,terms).size,0);
 assert.equal(sync(state,terms).needsVerification,1);
 assert.equal(question.status,'needsVerification');
 assert.equal(state.questions.length,1);
});
