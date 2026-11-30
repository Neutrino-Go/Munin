'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),JSZip=require('jszip');const D=require('./domain.cjs');
const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
async function docx(file,sections){const zip=new JSZip();zip.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');zip.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+sections.flatMap(s=>['<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>'+esc(s.title)+'</w:t></w:r></w:p>',...s.lines.map(t=>'<w:p><w:r><w:t>'+esc(t)+'</w:t></w:r></w:p>')]).join('')+'<w:sectPr/></w:body></w:document>');await fs.writeFile(file,await zip.generateAsync({type:'nodebuffer'}));}
async function seedDemo(service){if(service.read().questions.length)return;service.seeding=true;try{
 service.tx('demo.topics',state=>{for(const [key,name] of Object.entries(D.TOPICS))if(!Object.hasOwn(state.knowledge,key))state.knowledge[key]=name;});
 const dir=path.join(service.directory,'示例资料');await fs.mkdir(dir,{recursive:true});
 const files=[
  ['能带图核心概念整理.docx','band',[{title:'功函数与电子亲和能',lines:['功函数 Φ 是真空能级与费米能级之差。电子亲和能 χ 是真空能级与导带底之差。','能带图中的能量参照包括真空能级、费米能级、导带底与价带顶。']},{title:'能带与界面',lines:['界面处能带弯曲与局部电势分布有关，分析时应明确能量参考。']}]],
  ['MOS器件知识整理.docx','mos',[{title:'MOS四种状态',lines:['MOS结构可讨论积累、平带、耗尽和反型。零栅压不必然对应平带。']},{title:'阈值电压',lines:['阈值电压由平带电压、衬底掺杂和栅氧电容共同决定。']}]],
  ['先进节点介质沉积工艺.docx','ald',[{title:'CVD家族',lines:['化学气相沉积涉及气态前驱体输运及表面反应。']},{title:'ALD与PEALD',lines:['ALD依靠自限制表面化学反应，以循环方式生长薄膜。','① TMA脉冲 → 前驱体与表面活性位点反应。','② 吹扫（purge）→ 带走多余前驱体。','③ H₂O脉冲 → 第二前驱体与表面反应。','④ 吹扫（purge）→ 带走副产物，回到初始表面状态。','每循环厚度取决于材料与工艺；重复循环达到目标厚度。']},{title:'EOT与栅介质',lines:['等效氧化层厚度EOT可用各层厚度乘以SiO₂介电常数与该层介电常数之比后求和。']},{title:'EOT与串联介质',lines:['多层介质的串联电容需要分别考虑各层的厚度和介电常数。']}]],
  ['00-半导体术语词典.docx','mos',[
   {title:'MOSFET',lines:['MOSFET（Metal-Oxide-Semiconductor Field-Effect Transistor）：金属氧化物半导体场效应晶体管，通过栅极电场调控沟道导电。']},
   {title:'ALD',lines:['ALD（Atomic Layer Deposition）：原子层沉积，利用交替的自限制表面反应生长薄膜。']}
  ]],
  ['等离子体与工艺量测.docx','plasma',[{title:'等离子体物理',lines:['演示参数属于模型设定，不能直接等同于特定机台的实测值。','实测需结合经校准的量测方法与工况。']}]],
  ['光刻与工程判断.docx','litho',[{title:'光刻与图形化',lines:['光刻涉及曝光、光刻胶响应和图形转移。']},{title:'量测与工程判断',lines:['工程判断需要结合量测校准、不确定度及多项证据。']}]]
 ];
 for(const [name,topic,sections] of files){const file=path.join(dir,name);await docx(file,sections);const result=await service.stageFiles([file],topic);await service.commitMaterials({batchId:result.batchId});}
 const state=service.read(),material=fragment=>state.materials.find(m=>m.name.includes(fragment)),source=(fragment,chapter)=>{const m=material(fragment);return {sourceId:m.id,anchorId:m.chapters.find(c=>c.title===chapter).id};};
 const make=(type,title,topic,options,correct,other={})=>{const q=D.questionDraft(type);Object.assign(q,{title,topic,...other});if(options){q.options=options.map(text=>({id:D.id('option'),text}));q.correctIds=(correct||[]).map(i=>q.options[i].id);if(type==='排序')q.correctOrder=q.options.map(o=>o.id);}return q;};
 const qs=[
  make('单选','电子亲和能对应哪个能量差？','band',['Eᵥₐ꜀ − Eꜰ','Eᵥₐ꜀ − E꜀','E꜀ − Eᵥ','Eꜰ − Eᵥ'],[1],{...source('能带图','功函数与电子亲和能'),explanation:'电子亲和能χ以导带底为参考，功函数Φ以费米能级为参考。'}),
  make('多选','选择能带图中的能量参考。','band',['真空能级','费米能级','线宽','导带底'],[0,1,3],source('能带图','功函数与电子亲和能')),
  make('判断','任何MOS结构都必然在栅压为0时达到平带。','mos',['正确','错误'],[1],source('MOS器件','MOS四种状态')),
  make('排序','从TMA脉冲开始，排列一个热ALD循环。','ald',['TMA脉冲','TMA脉冲后吹扫','H₂O脉冲','H₂O脉冲后吹扫'],[],source('先进节点','ALD与PEALD')),
  make('计算','根据给定串联介质参数计算EOT。','ald',null,null,{...source('先进节点','EOT与栅介质'),parameters:'SiO₂厚度0.50 nm、κ=3.9；高κ介质厚度2.00 nm、κ=20。EOT=Σ(tᵢ×3.9/κᵢ)。',correctNumber:.89,tolerance:.01,unit:'nm',toleranceMode:'absolute'}),
  make('简答','为什么不能把演示中的密度指数当作机台实测值？','plasma',null,null,{...source('等离子体','等离子体物理'),rubric:'区分模型设定与实际机台工况。\n指出实测需要校准和适当量测方法。'}),
  make('名词解释','请写出MOSFET的英文全称，并用中文解释其含义。','mos',null,null,{...source('术语词典','MOSFET'),term:'MOSFET',fullName:'Metal-Oxide-Semiconductor Field-Effect Transistor',rubric:'中文名称为金属-氧化物-半导体场效应晶体管。\n说明栅极电场调控沟道导电。'}),
  make('单选','光刻图形形成与下列哪项直接相关？','litho',['曝光及光刻胶响应','仅背面研磨','仅封装测试'],[0],source('光刻','光刻与图形化')),
  make('单选','进行工程判断时，哪种依据更可靠？','metrology',['只看一张示意图','结合校准、量测不确定度及多项证据','忽略测量条件'],[1],source('光刻','量测与工程判断'))
 ];
 service.tx('demo.seed',s=>{
  for(const q of qs){q.code=D.allocateCode(s);q.version=1;q.versionId=q.id+'@1';q.status='approved';q.reviewedAt=D.now();q.sourceHash=s.materials.find(m=>m.id===q.sourceId).hash;q.sourceVersion=s.materials.find(m=>m.id===q.sourceId).version;s.questions.push(q);}
  const objective=qs.filter(q=>!['简答','名词解释'].includes(q.type));for(let day=10;day>=0;day--){const at=new Date();at.setDate(at.getDate()-day);const session={id:D.id('session'),mode:'practice',status:'submitted',questions:objective.map(D.clone),attemptIds:{},position:objective.length-1,startedAt:at.toISOString(),submittedAt:at.toISOString()};objective.forEach((q,index)=>{const correct=(index+day)%Math.max(2,Math.round(day/3)+2)!==0;let answer=q.type==='排序'?{order:[...q.correctOrder]}:q.type==='计算'?{text:correct?'.89':'1.20',unit:'nm'}:{selected:correct?[...q.correctIds]:[q.options.find(o=>!q.correctIds.includes(o.id)).id]};if(q.type==='排序'&&!correct)[answer.order[0],answer.order[1]]=[answer.order[1],answer.order[0]];const a={id:D.id('attempt'),sessionId:session.id,questionId:q.id,questionVersionId:q.versionId,draft:answer,draftVersion:1,revisions:[{number:1,answer:D.clone(answer),submittedAt:at.toISOString()}],result:D.grade(q,answer),gradingJobId:null};s.attempts.push(a);session.attemptIds[q.id]=a.id;});s.sessions.push(session);}
  const activeQuestions=qs.slice(0,6).map(D.clone),active={id:D.id('session'),mode:'practice',status:'paused',questions:activeQuestions,attemptIds:{},position:3,startedAt:D.now(),submittedAt:null};activeQuestions.forEach((q,i)=>{const answer={selected:i<3?[...q.correctIds]:[],order:q.type==='排序'?[...q.options.map(o=>o.id)]:[],text:'',unit:q.unit||'',fullName:'',explanation:''};const a={id:D.id('attempt'),sessionId:active.id,questionId:q.id,questionVersionId:q.versionId,draft:answer,draftVersion:1,revisions:[],result:null,gradingJobId:null};s.attempts.push(a);active.attemptIds[q.id]=a.id;});s.sessions.push(active);
 });
 }finally{service.seeding=false;}}
module.exports={seedDemo,docx};
