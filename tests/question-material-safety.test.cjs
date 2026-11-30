'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),Q=require('../src/core/question-material.cjs'),D=require('../src/core/domain.cjs'),Dependency=require('../src/core/material-dependency.cjs');
function fixture(rows,{chapter='source',label=''}={}){
 const m={id:'m',name:'原文.docx',hash:'source-hash',version:1,topic:'t',chapters:[{id:chapter}],status:'indexed'},paragraphs=rows.flatMap((row,r)=>row.map((text,c)=>({index:r*row.length+c,text,table:{table:'table-0',row:r,col:c,header:r===0}}))),section={id:chapter,title:label||'本章',paragraphs},state={materials:[m],jobs:[]},service={read:()=>state,find:()=>m,store:{getSection:()=>section}},table=Q.catalog(service,m)[0];
 const view={kind:'table',tableKey:table.key,mode:'recall',visibleColumns:[0],answerColumns:rows[0].map((_,i)=>i).slice(1),reason:'核对完整题目与可见材料后隐藏答案。'};return {m,table,service,state,view,section};
}
test('题干、全部选项和参数的图表指代均检测，普通表述/表面/本资料不误报',()=>{
 for(const title of ['结合所学，哪些说法符合表格且保留限定条件？','说明表中温度区间的适用边界。','根据所提供的MOS能带示意图及相关说明，判断反型条件。','结合图C-1说明电势。','根据表一回答。','表格内容能说明什么？'])assert(Dependency.depends(title),title);
 assert(Dependency.questionDepends({title:'选择正确说法。',options:[{text:'表中温度可用于所有工艺。'}]}));assert(Dependency.questionDepends({title:'求厚度。',parameters:'参数取自表2-1。'}));
 for(const title of ['根据本资料，说明表面反应与图形精度。','下列表述正确的是？','请解释图论的概念。','讨论图像处理算法的作用。','结合所学，解释表征与表面粗糙度。'])assert(!Dependency.depends(title),title);
 const q={type:'判断',title:'以下哪一说法正确？',topic:'t',options:[{id:'yes',text:'表中条件适用于所有设备。'},{id:'no',text:'不能直接推广。'}],correctIds:['no']};assert(D.validateQuestion(q,[],{t:'主题'})[0].includes('材料'));
});
test('MOS所提供示意图缺失必须拒绝，附无关表也不能满足图像依赖',()=>{
 const f=fixture([['对象','条件'],['MOS','电势取原文口径']]),q={title:'根据所提供的MOS能带示意图及相关说明，判断强反型。',anchorId:'source',options:[{id:'yes',text:'正确'},{id:'no',text:'错误'}],correctIds:['yes']};
 assert.throws(()=>Q.validate(f.service,f.m,{},q,[f.table]),{code:'MATERIAL_REQUIRED'});assert.throws(()=>Q.validate(f.service,f.m,{materialView:f.view},q,[f.table]),{code:'MATERIAL_REQUIRED'});
});
test('能带图中/上作为表示法术语不强索图片，实际本图/图号/所示图仍依赖，逐字段判断而非整题豁免',()=>{
 const terminology=['请解释能带图中的“能带弯曲”（band bending），并说明热平衡下“能带弯、费米平”的前提。','关于能带图中的电子亲和能 χ，下列表述正确的是','能带图上 χ = Evac − Ec，说明该量的含义。','能带图中的 χ 通常为正，但存在负电子亲和能情形。'];
 for(const text of terminology){assert.equal(Dependency.depends(text),false,text);assert.equal(Dependency.figureDepends({title:text}),false,text);for(const q of [{title:text},{title:'选择概念定义。',options:[text]},{title:'选择概念定义。',options:[{id:'x',text}]},{title:'说明给定符号。',parameters:text}])assert.equal(Dependency.questionDepends(q),false,text);}
 const actual=['本图中的能带如何弯曲？','本能带图上标出的能量差是多少？','该能带图中标出的左右两侧是什么？','原文能带图中如何定位？','这张能带图中给出了什么？','如图，判断表面状态。','图示中的能带关系是什么？','图A中的电子能量是多少？','参照图A回答。','能带图C-1中的两条曲线是什么？','根据能带图中的曲线读出差值。','观察所示能带图，说明反型条件。','GAA图中的能带示意与材料分布是什么？','能带图中的χ是术语；另请读取GAA图中标出的尺寸。'];
 for(const text of actual)for(const q of [{title:text},{title:'选择概念定义。',options:[text]},{title:'选择概念定义。',options:[{id:'x',text}]},{title:'说明给定符号。',parameters:text}]){assert.equal(Dependency.questionDepends(q),true,text);assert.equal(Dependency.figureDepends(q),true,text);}
 assert.equal(Dependency.depends('请解释能带图中的χ，并读取表2-1的数值。'),true);assert.equal(Dependency.depends('请解释图示法与图论的关系。'),false);
});
test('正常知识出题normalize接收doc10三条术语语境，真实图依赖即使同题提能带仍被拒绝且不改原回执',()=>{
 const K=require('../src/core/knowledge.cjs'),f=fixture([['对象','概念'],['当前原文','能带表示法']]);f.state.knowledge={t:'概念主题'};
 const raw=[{type:'名词解释',title:'请解释能带图中的“能带弯曲”（band bending），并说明热平衡下“能带弯、费米平”的前提。',term:'能带弯曲',fullName:'band bending',rubric:'说明局部势变化与能带位置。\n说明热平衡前提。',explanation:'按当前原文定义。'},{type:'单选',title:'关于能带图中的电子亲和能 χ 与化学中的原子电子亲和能，下列说法正确的是',options:['能带图中的χ有自身对象与参考。','两种定义可以直接替换。'],correct:[0],explanation:'对象和参考不同。'},{type:'多选',title:'关于能带图中的电子亲和能 χ，下列表述正确的是',options:['能带图中χ相对于局部真空参考定义。','能带图中的χ需要保留表面条件。','任意样品χ必定恒正。'],correct:[0,1],explanation:'条件需要保留。'}].map(q=>({...q,knowledgeIds:['card'],sourceParagraph:0}));
 const job={id:'paid-band-job',kind:'knowledgeQuestions',generateQuestions:true,materialId:'m',materialVersion:1,sourceHash:f.m.hash,topic:'t',allowedKnowledgeIds:['card'],sourceParagraphs:[{index:0,chapterId:'source',originalIndex:1,text:'术语与适用边界的已发送原文。'}],stimulusCatalog:[],materialPresentationPolicy:Q.PRESENTATION_POLICY,key:'same-paid-key',request:{system:'已有请求不变',prompt:'已有正文不变'},rawResult:JSON.stringify({questions:raw}),usage:{totalTokens:10},runs:[{status:'succeeded'}]},before=D.hash(job),validated=K.validate(f.service,job,{questions:raw});
 assert.equal(validated.questions.length,3);assert.equal(validated.rejectedQuestions,undefined);assert(validated.questions.every(q=>!q.materialView&&q.sourceParagraphIndex===1&&q.knowledgeNodeIds[0]==='card'));assert.deepEqual(validated.questions.map(q=>q.title),raw.map(q=>q.title));assert.equal(D.hash(job),before);
 for(const change of [{title:'根据本能带图中标出的坐标说明能带弯曲。'},{title:'请解释能带图中的χ，并读取GAA图中标出的值。'},{options:['能带图中的χ与局部参考有关。','根据图C-1读出χ。']},{parameters:'能带图上χ是概念；本图给出的数值为输入。'}]){const question={...raw[1],...change};assert.throws(()=>K.validate(f.service,job,{questions:[question]}),{code:'MODEL_SCHEMA'});}
 assert.equal(D.hash(job),before);
});
test('错误选项可被旁列事实直接否定也属于泄题，不能只审核正确选项',()=>{
 const f=fixture([['用途','工艺','原料','器件角色'],['ILD','PECVD','SiCOH','用于BEOL层间隔离并降低RC延迟']]),q={type:'多选',title:'结合所学，关于四种沉积用途，下列说法正确的有哪些？',anchorId:'source',options:[{id:'a',text:'Liner通常优先考虑保形性'},{id:'d',text:'ILD仅用于前道隔离，不涉及BEOL的RC延迟'}],correctIds:['a']};
 assert.throws(()=>Q.validate(f.service,f.m,{materialView:{...f.view,visibleColumns:[0,3],answerColumns:[1,2]}},q,[f.table]),{code:'MATERIAL_LEAK'});
});
test('简答rubric中的机制名称出现在首列同样泄题，即使解释列已隐藏',()=>{
 const f=fixture([['机制','为什么变弱'],['孔洞削弱骨架','孔洞产生应力集中'],['网络被打断','交联密度降低'],['密度低','承重原子较少']]),q={type:'简答',title:'结合所学，说明低k介质机械强度较差的原因。',anchorId:'source',rubric:'1. 孔洞削弱骨架：应力集中使模量下降。\n2. 网络被打断：交联密度降低。\n3. 密度低：承重原子较少。'};
 assert.throws(()=>Q.validate(f.service,f.m,{materialView:f.view},q,[f.table]),{code:'MATERIAL_LEAK'});
});
test('与题目来源和关联知识无关的PECVD表不能硬附给热CVD、HDP、SACVD题',()=>{
 const f=fixture([['源类型','密度','轰击'],['CCP','低','高'],['ICP','高','低']],{chapter:'pecvd'});
 for(const title of ['热CVD压力与设备形态有哪些区别？','HDPCVD如何改善填充？','SACVD与HARP的填充机制是什么？'])assert.throws(()=>Q.validate(f.service,f.m,{materialView:{...f.view,mode:'inference'}},{type:'简答',title,anchorId:'unrelated',rubric:'依据已审核知识说明。'},[f.table]),{code:'MATERIAL_IRRELEVANT'});
 assert.throws(()=>Q.validate(f.service,f.m,{materialView:{...f.view,mode:'inference'}},{type:'简答',title:'比较这些源类型。',anchorId:'pecvd',rubric:'描述差异。'},[f.table]),{code:'MATERIAL_IRRELEVANT'});
});
test('合法跨章明确表号或当前关联知识的同表证据可用；相似表号不当成同表',()=>{
 const f=fixture([['对象','给定值','待求结论'],['样品甲','2','不能预示答案']],{chapter:'appendix',label:'表2-1 测量输入'}),q={type:'计算',title:'根据表2-1给定值，计算变换后的量。',anchorId:'body',correctNumber:8,parameters:'公式为x的三次方',unit:'单位'},raw={materialView:{...f.view,mode:'inference',visibleColumns:[0,1],answerColumns:[2]}};
 assert(Q.validate(f.service,f.m,raw,q,[f.table]));assert.throws(()=>Q.validate(f.service,f.m,raw,{...q,title:'根据表2-10给定值计算。'},[f.table]),{code:'MATERIAL_IRRELEVANT'});
 const withoutNumber={...q,title:'由给定测量值计算变换后的量。',knowledgeNodeIds:['current-card']};f.state.jobs.push({id:'current',kind:'knowledge',materialId:'m',sourceHash:f.m.hash,materialVersion:1,topic:'t',analysisKey:'a',part:0,parts:1,status:'succeeded',result:{cards:[{id:'current-card',references:[{chapterId:'appendix',paragraphIndex:3}]}]}});assert(Q.validate(f.service,f.m,raw,withoutNumber,[f.table]));
 f.state.jobs.push({...D.clone(f.state.jobs[0]),id:'new-current',analysisKey:'b',result:{cards:[{id:'new-card',references:[]}]}});assert.throws(()=>Q.validate(f.service,f.m,raw,withoutNumber,[f.table]),{code:'MATERIAL_IRRELEVANT'});
});
test('显式错表号不能被同章或综合知识引用放行，题干/选项/参数均核对且不擦掉错号',()=>{
 const f=fixture([['对象','给定值','待求结论'],['样品甲','2','隐藏']],{chapter:'source',label:'表4-2 输入'}),raw={materialView:{...f.view,mode:'inference',visibleColumns:[0,1],answerColumns:[2]}},base={type:'计算',title:'根据表4-2给定值计算其三次方。',anchorId:'source',correctNumber:8,parameters:'x取表4-2',knowledgeNodeIds:['combined']};
 f.state.jobs.push({id:'current',kind:'knowledge',materialId:'m',sourceHash:f.m.hash,materialVersion:1,topic:'t',analysisKey:'a',part:0,parts:1,status:'succeeded',result:{cards:[{id:'combined',references:[{chapterId:'source',paragraphIndex:3}]}]}});
 for(const change of [{title:'根据表4-1给定值计算其三次方。'},{parameters:'x取表4-1'},{options:[{id:'o',text:'表4-1数值应参与计算'}]},{title:'比较表4-1与表4-2给定值。'}]){const q={...D.clone(base),...change},before=q.title;assert.throws(()=>Q.validate(f.service,f.m,raw,q,[f.table]),{code:'MATERIAL_IRRELEVANT'});assert.equal(q.title,before);}
 assert(Q.validate(f.service,f.m,raw,D.clone(base),[f.table]));
});
test('新生成的442形状自足回忆题省略STI旁表并留审计，不改变旧投影契约',()=>{
 const f=fixture([['路线','怎么控','精度','适用'],['EPD界面型','OES/质谱看界面变化','高','适合刻穿式'],['EPD层内型','干涉/反射测连续深度','高','可用于回刻']],{chapter:'etch-back',label:'表4-2 STI回刻控制'}),q={type:'单选',title:'关于OES、激光干涉、质谱和时间控制，下列说法正确的是？',anchorId:'epd',knowledgeNodeIds:['epd-card'],options:[{id:'a',text:'按目标是界面暴露还是层内去除选择可测信号'},{id:'b',text:'任何膜栈都能检测终点'}],correctIds:['a']};
 f.state.jobs.push({id:'extract',kind:'knowledge',materialId:'m',sourceHash:f.m.hash,materialVersion:1,topic:'t',analysisKey:'a',part:0,parts:1,status:'succeeded',result:{cards:[{id:'epd-card',references:[{chapterId:'etch-back',paragraphIndex:4}]}]}});
 const raw={materialView:{...f.view,visibleColumns:[0,3],answerColumns:[1,2]}},before=D.clone(q),result=Q.validateGenerated(f.service,f.m,raw,q,[f.table]);assert.equal(result.materialView,null);assert.equal(result.omission.code,'SELF_CONTAINED_RECALL');assert.equal(result.omission.tableKey,f.table.key);assert.deepEqual(q,before);
 // The existing stored-view path still returns a projection object.
 const old=Q.validate(f.service,f.m,raw,D.clone(q),[f.table]);assert.equal(old.tableKey,f.table.key);
});
test('新入口保留真inference/精确跨章表号/安全对象上下文，选项及参数依赖不得被省略',()=>{
 const f=fixture([['对象','输入值','结论'],['样品甲','2','8']],{chapter:'appendix',label:'表2-1 计算输入'}),raw={materialView:{...f.view,mode:'inference',visibleColumns:[0,1],answerColumns:[2]}},compute={type:'计算',title:'根据表2-1给定值计算其三次方。',anchorId:'body',correctNumber:8,parameters:'x来自所示表格',unit:'单位'};
 assert(Q.validateGenerated(f.service,f.m,raw,D.clone(compute),[f.table]).materialView);
 const noTemplate={...compute,title:'计算给定输入的三次方。',anchorId:'appendix',parameters:'使用所提供数据'};assert(Q.validateGenerated(f.service,f.m,raw,noTemplate,[f.table]).materialView);
 const context=fixture([['对象','答案'],['对象甲','特定性质']],{label:'表2-1 对象'}),view={materialView:context.view},recall={type:'简答',title:'下表列出待辨认对象，结合所学说明它的适用条件。',anchorId:'source',rubric:'说明限制及条件。'};assert(Q.validateGenerated(context.service,context.m,view,recall,[context.table]).materialView);
 for(const change of [{title:'根据表2-1所列对象说明条件。'},{options:[{text:'表2-1的对象适用此条件'}]},{parameters:'对象来自表2-1'}]){const result=Q.validateGenerated(context.service,context.m,view,{...recall,title:'说明适用条件。',...change},[context.table]);assert(result.materialView);assert.equal(result.omission,null);}
 assert.throws(()=>Q.validateGenerated(context.service,context.m,view,{...recall,title:'根据所示能带图解释弯曲。'},[context.table]),{code:'MATERIAL_REQUIRED'});
});
test('只有新policy任务省略回忆题旁表并把审计保留在result，旧付费job不被补标或重写',()=>{
 const K=require('../src/core/knowledge.cjs'),f=fixture([['对象','答案'],['对象甲','核心事实']]),raw={type:'单选',title:'结合所学，选择正确的机理。',displayTitle:'机理辨析',options:['核心机理','其他机理'],correct:[0],sourceParagraph:0,knowledgeIds:['card'],explanation:'解析。',materialView:f.view};f.state.knowledge={t:'主题'};
 const old={id:'paid',kind:'knowledgeQuestions',generateQuestions:true,materialId:'m',materialVersion:1,sourceHash:f.m.hash,topic:'t',allowedKnowledgeIds:['card'],sourceParagraphs:[{index:0,chapterId:'source',originalIndex:1,text:'概念正文'}],stimulusCatalog:[f.table],key:'unchanged-paid-key',usage:{totalTokens:20},runs:[{status:'succeeded'}]},before=D.clone(old),output={questions:[raw]};
 const legacy=K.validate(f.service,old,output);assert(legacy.questions[0].materialView);assert.equal(legacy.materialOmissions,undefined);assert.deepEqual(old,before);
 const generated=K.validate(f.service,{...old,id:'new',materialPresentationPolicy:Q.PRESENTATION_POLICY},output);assert.equal(generated.questions[0].materialView,undefined);assert.equal(generated.questions[0].listTitle,'机理辨析');assert.equal(generated.materialOmissions.length,1);assert.deepEqual(generated.materialOmissions[0],{index:0,questionId:generated.questions[0].id,code:'SELF_CONTAINED_RECALL',tableKey:f.table.key,reason:'题干、选项和给定参数均不依赖材料，未附加不必要的回忆题表格。'});assert.deepEqual(old,before);
 assert.throws(()=>K.validate(f.service,{...old,materialPresentationPolicy:Q.PRESENTATION_POLICY,materialOnly:true},output),{code:'MODEL_SCHEMA'});
});
test('新建出题任务登记策略但复用既有成功key时不回填策略/改回执或联网',async t=>{
 const fs=require('node:fs/promises'),path=require('node:path'),{AppService}=require('../src/core/service.cjs'),base=path.resolve(__dirname,'../.local');await fs.mkdir(base,{recursive:true});const directory=await fs.mkdtemp(path.join(base,'material-job-policy-'));let network=0;
 const service=new AppService({directory,fetchImpl:async()=>{network++;throw Error('No network');}});service.seeding=true;service.runJob=async()=>{};t.after(async()=>{await service.close();const relative=path.relative(base,directory);assert(relative&&!relative.startsWith('..'));await fs.rm(directory,{recursive:true,force:true});});
 const topic=(await service.execute('topic.create',{name:'出题材料策略'})).result,file=path.join(directory,'source.md');await fs.writeFile(file,'概念和条件。');const staged=await service.stageFiles([file],topic.id);await service.commitMaterials({batchId:staged.batchId});const material=service.read().materials[0],chapter=material.chapters[0],section=service.store.getSection(material.id,material.version,chapter.id),p=section.paragraphs[0];
 service.tx('fixture.part',s=>s.jobs.push({id:'part',kind:'knowledge',status:'succeeded',analysisKey:'a',materialId:material.id,materialVersion:material.version,sourceHash:material.hash,topic:material.topic,part:0,parts:1,sourceParagraphs:[{index:0,chapterId:chapter.id,originalIndex:p.index,text:p.text}],result:{summary:'概念摘要',cards:[{id:'card',title:'核心概念',group:'定义',conclusion:'概念与条件。',details:[],caution:'',materialId:material.id,references:[{chapterId:chapter.id,paragraphIndex:p.index}]}]}}));
 const first=(await service.execute('knowledge.questions',{materialId:material.id,analysisKey:'a'})).result;await service.questionQueue;const created=service.read().jobs.find(j=>j.id===first.jobIds[0]);assert.equal(created.materialPresentationPolicy,Q.PRESENTATION_POLICY);
 service.tx('fixture.old-paid',s=>{const j=s.jobs.find(j=>j.id===created.id);delete j.materialPresentationPolicy;j.status='succeeded';j.result={summary:'历史成功回执',questionCount:1};j.usage={totalTokens:25};});const paid=D.clone(service.read().jobs.find(j=>j.id===created.id));const second=(await service.execute('knowledge.questions',{materialId:material.id,analysisKey:'a'})).result;await service.questionQueue;assert.deepEqual(second.jobIds,first.jobIds);assert.deepEqual(service.read().jobs.find(j=>j.id===paid.id),paid);assert.equal(network,0);
});
test('合法跨章回忆题保留精确表号以便投影复核，不丢失绑定来源',()=>{
 const f=fixture([['对象','需回忆内容'],['对象甲','核心事实']],{chapter:'appendix',label:'表2-1 相关对象'}),q={sourceId:'m',type:'简答',title:'根据表2-1所列对象，结合所学说明适用条件。',anchorId:'body',rubric:'说明材料适用范围及限制。'};q.materialView=Q.validate(f.service,f.m,{materialView:f.view},q,[f.table]);assert(q.title.includes('表2-1'));assert.equal(Q.projection(f.service,q).kind,'table');
});
test('安全对象上下文与真正可计算前提仍可展示，不把对象名称误当评分答案',()=>{
 const recall=fixture([['对象','核心诉求'],['GAA内墙','极高保形、无空洞、低k']]),q={type:'简答',title:'结合所学，GAA内墙的核心诉求是什么？',anchorId:'source',rubric:'极高保形、无空洞、低k。'};assert(Q.validate(recall.service,recall.m,{materialView:recall.view},q,[recall.table]));
 const calculation=fixture([['对象','输入值','输出'],['样品甲','2','8']]),compute={type:'计算',title:'根据表格给定值计算其三次方。',anchorId:'source',correctNumber:8,parameters:'x来自所示表格',unit:'单位'};assert(Q.validate(calculation.service,calculation.m,{materialView:{...calculation.view,mode:'inference',visibleColumns:[0,1],answerColumns:[2]}},compute,[calculation.table]));
});
test('缺图旧题和手动题不能经单题审核、批量审核或材料入口绕过防护',async t=>{
 const fs=require('node:fs/promises'),path=require('node:path'),{AppService}=require('../src/core/service.cjs'),base=path.resolve(__dirname,'../.local');await fs.mkdir(base,{recursive:true});const directory=await fs.mkdtemp(path.join(base,'material-approval-')),s=new AppService({directory,fetchImpl:async()=>{throw Error('No network in approval fixture');}});s.seeding=true;t.after(async()=>{await s.close();const relative=path.relative(base,directory);assert(relative&&!relative.startsWith('..'));await fs.rm(directory,{recursive:true,force:true});});
 const topic=(await s.execute('topic.create',{name:'材料入口测试'})).result,file=path.join(directory,'source.md');await fs.writeFile(file,'MOS原文测试。');const m={id:'m',topic:topic.id,hash:D.hash('MOS原文测试。'),filePath:file,version:1,status:'indexed',name:'本地源.md',chapters:[{id:'chapter',title:'MOS'}]};let q;s.tx('fixture.manual-question',state=>{state.materials.push(m);q=D.normalizeImportedQuestion({type:'单选',title:'根据所提供的MOS能带示意图，哪项判断正确？',options:['表面能带上弯','表面能带下弯'],correct:[0],explanation:'需要看到原图。',topic:topic.id,sourceId:m.id,anchorId:'chapter'},state.materials,state.knowledge);Object.assign(q,{code:D.allocateCode(state),version:1,versionId:q.id+'@1',status:'draft'});state.questions.push(q);});
 await assert.rejects(s.execute('question.approve',{id:q.id,expectedVersion:1}),{code:'VALIDATION'});await assert.rejects(s.execute('galaxy.questions.review',{items:[{id:q.id,version:1}],reviewed:true}),{code:'VALIDATION'});await assert.rejects(s.execute('question.material',{questionId:q.id,review:true}),{code:'MATERIAL_REQUIRED'});assert.equal(s.read().questions[0].status,'draft');assert.equal(s.read().questions[0].version,1);assert.throws(()=>Q.assertSafe({},{title:'已给出2与3两个数值；根据图C-1求和。',parameters:'x=2,y=3'}),{code:'MATERIAL_REQUIRED'});
});
