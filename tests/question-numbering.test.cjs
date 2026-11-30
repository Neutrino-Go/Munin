'use strict';
const {installStaticRendererGlobals}=require('./renderer-static-env.cjs');
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),D=require('../src/core/domain.cjs'),N=require('../src/core/question-numbering.cjs'),B=require('../src/adapters/backup.cjs'),{AppService}=require('../src/core/service.cjs');
async function setup(t){const directory=await fs.mkdtemp(path.join(os.tmpdir(),'zhifu-numbering-'));let s=new AppService({directory,fetchImpl:async()=>{throw Error('NO_NETWORK');}});s.seeding=true;t.after(async()=>{await s.close();await fs.rm(directory,{recursive:true,force:true});});return {get s(){return s;},restart:async()=>{await s.close();s=new AppService({directory});s.seeding=true;return s;}};}
const call=async(s,action,input={})=>(await s.execute(action,input)).result;
async function topic(s,name){return (await call(s,'topic.create',{name})).id;}
async function question(s,topic,title='自足判断题'){const q=D.questionDraft('判断',topic);q.title=title;q.explanation='审核依据';q.correctIds=[q.options[0].id];return (await call(s,'question.save',{question:q,isNew:true,expectedVersion:0})).id;}
const current=(s,id)=>s.read().questions.find(q=>q.id===id),shown=(s,id)=>s.publicState().questions.find(q=>q.id===id).displayCode;

test('旧库启动按内部创建号分配一次；归档号保留、列表重排和再次启动不变号或改题目hash',async t=>{
 const f=await setup(t),s=f.s,a=D.questionDraft('判断','metrology'),b=D.questionDraft('判断','metrology');Object.assign(a,{id:'older',code:'SEM-Q000008',title:'较早的题',version:1,versionId:'older@1',status:'archived'});Object.assign(b,{id:'newer',code:'SEM-Q000020',title:'较新的题',version:1,versionId:'newer@1'});
 s.store.transaction('legacy.fixture',state=>{state.knowledge={metrology:'量测与控制'};state.questions=[b,a];delete state.questionNumbering;state.jobs=[{id:'paid',status:'succeeded',question:D.clone(a),request:{prompt:'旧SEM-Q000008原请求'},rawResult:'旧回执'}];});const before=s.read(),hash=D.hash(before.questions),paid=D.hash(before.jobs);await f.restart();assert.equal(D.hash(f.s.read().questions),hash);assert.equal(D.hash(f.s.read().jobs),paid);assert.equal(shown(f.s,'older'),'量测-1');assert.equal(shown(f.s,'newer'),'量测-2');
 const added=await question(f.s,'metrology');assert.equal(shown(f.s,added),'量测-3');f.s.tx('fixture.reorder',state=>state.questions.reverse());const numbering=D.hash(f.s.read().questionNumbering),revision=f.s.read().revision;await f.restart();assert.equal(f.s.read().revision,revision);assert.equal(D.hash(f.s.read().questionNumbering),numbering);assert.equal(shown(f.s,'newer'),'量测-2');
});

test('自动简称消歧，主题改名不改简称，显式简称修改保留旧搜索且拒绝重复和过期保存',async t=>{
 const {s}=await setup(t),a=await topic(s,'量测与控制'),b=await topic(s,'量测与工程判断'),q=await question(s,a),other=await question(s,b);assert.equal(shown(s,q),'量测-1');assert.equal(shown(s,other),'量测2-1');const initial=D.hash(current(s,q));
 await call(s,'topic.rename',{id:a,expectedName:'量测与控制',name:'器件量测课程'});assert.equal(shown(s,q),'量测-1');assert.equal(D.hash(current(s,q)),initial);
 await assert.rejects(call(s,'topic.rename',{id:a,expectedName:'器件量测课程',name:'器件量测课程',questionPrefix:'量测2',expectedQuestionPrefix:'量测'}),{code:'CONFLICT'});
 await call(s,'topic.rename',{id:a,expectedName:'器件量测课程',name:'器件量测课程',questionPrefix:'计量',expectedQuestionPrefix:'量测'});assert.equal(shown(s,q),'计量-1');assert.equal(D.hash(current(s,q)),initial);
 for(const query of ['量测-1','计量-1',current(s,q).code,'SEM-1','SEM-Q1'])assert.deepEqual((await call(s,'search',{query})).questions.map(q=>q.id),[q]);
 await assert.rejects(call(s,'topic.rename',{id:a,expectedName:'器件量测课程',name:'器件量测课程',questionPrefix:'新简称',expectedQuestionPrefix:'量测'}),{code:'CONFLICT'});
 await assert.rejects(call(s,'topic.rename',{id:b,expectedName:'量测与工程判断',name:'量测与工程判断',questionPrefix:'量测',expectedQuestionPrefix:'量测2'}),{code:'CONFLICT'});
 for(const prefix of ['<img>','含 空格','坏-号','超过八个汉字的题号简称'])await assert.rejects(call(s,'topic.rename',{id:a,expectedName:'器件量测课程',name:'器件量测课程',questionPrefix:prefix,expectedQuestionPrefix:'计量'}),{code:'VALIDATION'});
});

test('迁移分配目标主题新号，历史快照仍显示原号，旧简称号定位迁移后的原题',async t=>{
 const {s}=await setup(t),a=await topic(s,'量测与控制'),b=await topic(s,'介质沉积与填充'),q=await question(s,a),other=await question(s,b);await call(s,'question.approve',{id:q,expectedVersion:1});const ss=await call(s,'session.start',{mode:'practice',types:['判断'],questionIds:[q],count:1,gradingMode:'manual'});await call(s,'session.finish',{sessionId:ss.id,requestAI:false});
 s.tx('fixture.paid',state=>state.jobs.push({id:'paid',kind:'grading',status:'succeeded',question:D.clone(state.questions.find(x=>x.id===q)),request:{prompt:'不可重写的付费输入'},rawResult:'原始模型回执'}));const paid=s.read().jobs.find(j=>j.id==='paid'),oldText={request:D.clone(paid.request),rawResult:paid.rawResult};
 const info=await call(s,'topic.inspect',{id:a});await call(s,'topic.delete',{id:a,expectedName:info.name,expectedRevision:info.revision,targetId:b,confirm:true});assert.equal(shown(s,q),'沉积-2');assert.equal(shown(s,other),'沉积-1');const projected=s.publicState();assert.equal(projected.sessions[0].questions[0].displayCode,'量测-1');assert.equal(projected.jobs.find(j=>j.id==='paid').question.displayCode,'量测-1');assert.deepEqual({request:s.read().jobs.find(j=>j.id==='paid').request,rawResult:s.read().jobs.find(j=>j.id==='paid').rawResult},oldText);
 for(const query of ['量测-1','沉积-2',current(s,q).code])assert.deepEqual((await call(s,'search',{query})).questions.map(x=>x.id),[q]);
 const c=await topic(s,'量测与控制'),next=await question(s,c);assert.equal(shown(s,next),'量测2-1');
});

test('编辑迁移产生新主题号，派生码不落入实体/版本，题库导入不能抢占显示号',async t=>{
 const {s}=await setup(t),a=await topic(s,'量测与控制'),b=await topic(s,'介质沉积与填充'),q=await question(s,a);const visible=s.publicState().questions.find(x=>x.id===q);assert.equal(visible.displayCode,'量测-1');visible.topic=b;visible.displayCode='伪造-99';visible.displayCodeAliases=['伪造-99'];await call(s,'question.save',{question:visible,isNew:false,expectedVersion:1});assert.equal(shown(s,q),'沉积-1');assert.equal(current(s,q).displayCode,undefined);assert.equal(current(s,q).displayCodeAliases,undefined);assert.equal(s.read().questionVersions[0].snapshot.displayCode,undefined);assert.equal(s.publicState().questionVersions[0].snapshot.displayCode,'量测-1');assert.equal(current(s,q).code,visible.code);
 const imported=await call(s,'questions.import.preview',{text:JSON.stringify([{...current(s,q),displayCode:'沉积-1'}])}),batch=s.read().batches.find(x=>x.id===imported.batchId);await call(s,'questions.import.commit',{batchId:batch.id,decisions:{[batch.items[0].id]:'new'}});const newQ=s.read().questions.find(x=>x.id!==q);assert.equal(shown(s,newQ.id),'沉积-2');assert.equal(newQ.displayCode,undefined);
});

test('备份保留映射，恢复旧备份或无映射旧包仍保留高水位，不复用已占号',async t=>{
 const {s}=await setup(t),a=await topic(s,'量测与控制'),q1=await question(s,a),packet=B.pack(s.read());assert.equal(B.validate(packet).questionNumbering.topics[a].next,2);const q2=await question(s,a);await call(s,'question.archive',{id:q2,expectedVersion:1});await s.applySnapshot(packet.payload,{name:'测试恢复',expectedRevision:s.read().revision});assert.equal(shown(s,q1),'量测-1');const q3=await question(s,a);assert.equal(shown(s,q3),'量测-3');
 const legacy=D.clone(packet.payload);delete legacy.questionNumbering;await s.applySnapshot(legacy,{name:'旧包恢复',expectedRevision:s.read().revision});assert.equal(shown(s,q1),'量测-1');const q4=await question(s,a);assert.equal(shown(s,q4),'量测-4');assert.equal(B.validate(B.pack(s.read())).questionNumbering.questions[q4].numbers[a],4);
 for(const alter of [r=>{r.topics[a].next=1;},r=>{r.questions[q4].numbers[a]=1;},r=>{r.topics.other={prefix:'量测',aliases:[],next:1};},r=>{r.snapshots[JSON.stringify(['session','fake',q1])]={questionId:q1,topicId:a,number:99};}]){const bad=B.pack(s.read());alter(bad.payload.questionNumbering);bad.checksum=D.hash(bad.payload);assert.throws(()=>B.validate(bad),{code:'INTEGRITY'});}
});

test('恢复前后简称与已删除主题的保留号不会回收，跨库抢占同简称明确拒绝',async t=>{
 const {s}=await setup(t),a=await topic(s,'介质沉积与填充'),q=await question(s,a),old=B.pack(s.read());await call(s,'topic.rename',{id:a,name:'介质沉积与填充',expectedName:'介质沉积与填充',questionPrefix:'薄膜',expectedQuestionPrefix:'沉积'});await s.applySnapshot(old.payload,{name:'简称恢复',expectedRevision:s.read().revision});assert.equal(shown(s,q),'沉积-1');assert.deepEqual((await call(s,'search',{query:'薄膜-1'})).questions.map(x=>x.id),[q]);const b=await topic(s,'薄膜');assert.equal((await call(s,'topic.inspect',{id:b})).questionPrefix,'薄膜2');
 const before=D.hash(s.read().questionNumbering),foreign=D.clone(old.payload);foreign.questionNumbering.topics.foreign={prefix:'薄膜',aliases:[],next:1};assert.throws(()=>N.restore(s.read().questionNumbering,foreign),{code:'INTEGRITY'});assert.equal(D.hash(s.read().questionNumbering),before);
});

test('简称仅大小写变化不积累重复别名，连续修改后备份及重启仍可读取',async t=>{
 const f=await setup(t),a=await topic(f.s,'量测与控制'),q=await question(f.s,a);let expected='量测';for(const prefix of ['MC','mc','Mc']){await call(f.s,'topic.rename',{id:a,name:'量测与控制',expectedName:'量测与控制',questionPrefix:prefix,expectedQuestionPrefix:expected});expected=prefix;B.validate(B.pack(f.s.read()));}assert.deepEqual(f.s.read().questionNumbering.topics[a].aliases,['量测']);await f.restart();assert.equal(shown(f.s,q),'Mc-1');for(const query of ['MC-1','mc-1','量测-1'])assert.deepEqual((await call(f.s,'search',{query})).questions.map(q=>q.id),[q]);
});

test('闭卷仅投影本轮题号，查阅页及新旧编号搜索一致，数字前缀不会匹配相邻长号',async t=>{
 const {s}=await setup(t),a=await topic(s,'量测与控制'),q=await question(s,a),other=await question(s,a);await call(s,'question.approve',{id:q,expectedVersion:1});const ss=await call(s,'session.start',{mode:'practice',types:['判断'],questionIds:[q],count:1,gradingMode:'manual'}),closed=s.publicState();assert.equal(closed.sessions[0].questions[0].displayCode,'量测-1');assert.equal(closed.questionNumbering,undefined);assert.equal(closed.questions.length,0);assert(!JSON.stringify(closed).includes('量测-2'));assert.equal(closed.sessions[0].questions[0].correctIds,undefined);await assert.rejects(call(s,'search',{query:'量测-1'}),{code:'ROUND_LOCKED'});await call(s,'session.abandon',{sessionId:ss.id});
 installStaticRendererGlobals();const {questionCode,questionMatches}=await import('../renderer/question-code.js'),{renderView}=await import('../renderer/views.js');const state=s.publicState(),v=state.questions.find(x=>x.id===q);assert.equal(questionCode(v),'量测-1');assert.equal(questionCode(v.code),'SEM-1');assert(questionMatches(v,'量测-1'));assert(questionMatches(v,'SEM-Q000001'));assert.equal(questionMatches({...v,displayCode:'量测-10',displayCodeAliases:['量测-10'],code:'SEM-Q000010'},'量测-1'),false);assert(renderView({state,route:{name:'questions'},capabilities:{}}).includes('量测-1'));assert.match(renderView({state,route:{name:'question',id:q},capabilities:{}}), /<h1>题目详情\s*<small>量测-1<\/small><\/h1>/);assert.equal(shown(s,other),'量测-2');
});

test('默认十一主题简称及通用新主题均无需API，简称配置不混入内容hash',()=>{
 for(const [name,label]of [['能带图核心概念整理','能带'],['介质沉积与填充','沉积'],['量测与控制','量测'],['MOS器件架构','器件'],['光刻机类型与DUV','光刻'],['刻蚀工艺','刻蚀'],['半导体等离子体原理','等离子体'],['外延工艺','外延'],['半导体术语词典','术语'],['湿法工艺','湿法'],['炉管工艺','炉管'],['机器人运动控制与规划','机器人运']])assert.equal(N.automatic(name),label);
});

test('伪造对象原型标识不能进入占号字典',()=>{for(const id of ['__proto__','constructor','prototype']){const s=D.emptyState();s.knowledge={metrology:'量测'};s.questions=[{id,topic:'metrology',code:'SEM-Q000001'}];assert.throws(()=>N.synchronize(s),{code:'INTEGRITY'});assert.equal(s.questionNumbering,undefined);}});

test('空旧placeholder不先占canonical真实主题简称，历史保留项也排在当前主题之后',()=>{
 const s=D.emptyState(),names=['量测与控制','光刻与多重图形化','半导体等离子体原理与应用','MOS器件架构'],ids=names.map((_,i)=>'topic-00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'));s.knowledge={...D.TOPICS,...Object.fromEntries(ids.map((id,i)=>[id,names[i]]))};s.system.mapTopicIds=ids;s.questions=ids.map((topic,i)=>({id:'real-'+i,code:'SEM-Q'+String(i+1).padStart(6,'0'),topic}));s.sessions=[{id:'old',questions:[{id:'old-metrology',code:'SEM-Q000000',topic:'metrology'}]}];N.synchronize(s);assert.deepEqual(ids.map(id=>s.questionNumbering.topics[id].prefix),['量测','光刻','等离子体','器件']);assert.equal(s.questionNumbering.topics.metrology.prefix,'量测2');for(const key of ['mos','plasma','litho'])assert.equal(Object.hasOwn(s.questionNumbering.topics,key),false);
});
