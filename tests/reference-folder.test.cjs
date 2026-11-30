'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
require('./renderer-static-env.cjs').installStaticRendererGlobals();
const assets=JSON.parse(fs.readFileSync(path.join(__dirname,'../renderer/assets/icons.json'),'utf8'));
async function fixture(){
 const {setIcons}=await import('../renderer/ui.js');setIcons(assets);
 const base={topic:'t',materialId:'m',materialName:'来源.docx',sourceHash:'sha',materialVersion:1,jobId:'j',fieldId:'engineering',domain:'半导体',conclusion:'来源条件',details:[],references:[],adopted:true};
 const nodes=[{...base,id:'ref',group:'查阅资料',title:'术语速查',referenceOnly:true},{...base,id:'main',group:'普通模块',title:'主要概念',referenceOnly:false}];
 const s={knowledge:{t:'主题'},materials:[{id:'m',name:'来源.docx',topic:'t',hash:'sha',version:1,chapters:[]}],jobs:[],questions:[],galaxy:{nodes,relations:[],fields:[{id:'engineering',name:'工程与制造'}],assignments:{t:{fieldId:'engineering',domain:'半导体',status:'adopted'}}}};
 return {s,nodes};
}

test('书签整合在文件夹上缘，使用统一currentColor，无独立徽章或外链',()=>{
 const svg=assets.ReferenceFolder;assert(svg);assert(svg.includes('stroke="currentColor"'));assert(svg.includes('stroke-width="2"'));assert(svg.includes('stroke-linejoin="round"'));assert(svg.includes('M15.5 6v6l2.25-1.75L20 12V6'));assert(!/\b(?:image|script|foreignObject|linearGradient)\b|href=|https?:\/\/(?!www\.w3\.org)/.test(svg));assert.equal((svg.match(/<svg\b/g)||[]).length,1);
});

test('只依据全部成员真实查阅角色，不按标题猜测；空组和混合角色仍为普通文件夹',async()=>{
 const {knowledgeGroupIcon}=await import('../renderer/knowledge-group-icon.js');
 assert.equal(knowledgeGroupIcon([{group:'任意自定义名',referenceOnly:true}], '任意自定义名'),'ReferenceFolder');
 for(const nodes of [[],[{group:'查阅资料'}],[{group:'查阅资料',referenceOnly:false}],[{group:'查阅资料',referenceOnly:'true'}],[{group:'查阅资料',referenceOnly:true},{group:'查阅资料',referenceOnly:false}]])assert.equal(knowledgeGroupIcon(nodes,'查阅资料'),'Folder');
 assert.equal(knowledgeGroupIcon([{group:'A',referenceOnly:true},{group:'B',referenceOnly:false}],'A'),'ReferenceFolder');
});

test('所有主题的路径目录使用书签文件夹，普通模块保留Folder，查阅词条仍是BookOpen',async()=>{
 const {s,nodes}=await fixture(),{galaxyWrapped}=await import('../renderer/galaxy-workspace.js');
 s.knowledge.t2='第二主题';s.galaxy.assignments.t2=s.galaxy.assignments.t;s.galaxy.nodes.push({...nodes[0],id:'ref2',topic:'t2',group:'附录索引'});
 const html=galaxyWrapped({state:s,route:{name:'map',topic:'t',group:'查阅资料'}},'正文'),tree=html.split('</aside>')[0];
 assert.equal(tree.split(assets.ReferenceFolder).length-1,2);assert.equal(tree.split(assets.Folder).length-1,1);assert.equal(tree.split(assets.BookOpen).length-1,2);
 assert(tree.includes('data-tree-current-key="group:t:查阅资料"'));assert(tree.includes('&quot;group&quot;:&quot;查阅资料&quot;'));assert(tree.includes('&quot;view&quot;:&quot;chapter&quot;'));
});

test('概览本范围内容复用同一个语义图标，切换字段不改变导航目的地',async()=>{
 const {s,nodes}=await fixture(),{galaxyWorkspace}=await import('../renderer/galaxy-workspace.js');
 const render=()=>galaxyWorkspace({state:s,route:{name:'map',topic:'t'},capabilities:{desktop:false}}).split('<div class="galaxy-group-links">')[1].split('</div>')[0];
 const drillTargets=html=>[...html.matchAll(/data-action="galaxy\.drill" data-value="([^"]+)"/g)].map(match=>JSON.parse(match[1].replaceAll('&quot;','"')));
 let links=render();
 assert.equal(links.split(assets.ReferenceFolder).length-1,1);
 assert.equal(links.split(assets.Folder).length-1,1);
 const targets=drillTargets(links);
 assert.deepEqual(targets,[{name:'map',topic:'t',view:'chapter',group:'查阅资料'},{name:'map',topic:'t',view:'chapter',group:'普通模块'}]);
 nodes[0].referenceOnly=false;
 links=render();
 assert(!links.includes(assets.ReferenceFolder));
 assert.equal(links.split(assets.Folder).length-1,2);
 assert.deepEqual(drillTargets(links),targets);
});

test('兼容知识页面从同版本同任务canonical快照取得角色，不借用旧源或别的任务角色',async()=>{
 const {s,nodes}=await fixture(),{materialAnalysis}=await import('../renderer/knowledge-map.js');
 s.jobs=[{id:'j',kind:'knowledge',materialId:'m',sourceHash:'sha',materialVersion:1,topic:'t',analysisKey:'k',part:0,parts:1,status:'succeeded',result:{summary:'摘要',cards:nodes.map(({id,title,conclusion,details,references})=>({id,title,conclusion,details,references,group:'原提取组'}))}}];
 let analysis=materialAnalysis(s,s.materials[0]);assert.equal(analysis.cards[0].group,'查阅资料');assert.equal(analysis.cards[0].referenceOnly,true);assert.equal(analysis.cards[0].title,'术语速查');
 for(const [key,value]of [['sourceHash','old'],['materialVersion',0],['jobId','different-job']]){const original=nodes[0][key];nodes[0][key]=value;analysis=materialAnalysis(s,s.materials[0]);assert.equal(analysis.cards[0].group,'原提取组');assert.equal(analysis.cards[0].referenceOnly,undefined);nodes[0][key]=original;}
 assert(!Object.hasOwn(s.jobs[0].result.cards[0],'referenceOnly'));
});

test('兼容知识页面分组和词条仍有不同图标，来源文件仍是文件图标',async()=>{
 const {s,nodes}=await fixture(),{knowledgeWorkspace}=await import('../renderer/knowledge-map.js');
 s.jobs=[{id:'j',kind:'knowledge',materialId:'m',sourceHash:'sha',materialVersion:1,topic:'t',analysisKey:'k',part:0,parts:1,status:'succeeded',result:{summary:'摘要',cards:nodes}}];
 const html=knowledgeWorkspace({state:s,route:{name:'map',topic:'t',materialId:'m'},knowledgeSourceError:'测试未读取原文件'}),tree=html.split('</aside>')[0];
 assert.equal(tree.split(assets.ReferenceFolder).length-1,1);assert.equal(tree.split(assets.Folder).length-1,1);assert(tree.includes(assets.BookOpen));assert(tree.includes(assets.FileText));
});
