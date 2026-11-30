'use strict';
// Pure design/preview comparison. No filesystem, Store, service or model access.
const crypto=require('node:crypto'),path=require('node:path');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const text=value=>String(value??'').normalize('NFC').replace(/\r\n?/g,'\n');
const plain=value=>text(value).replace(/[\s\u00a0]+/g,' ').trim();
const canonical=value=>{if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,canonical(value[k])]));return value;};
const signature=value=>hash(JSON.stringify(canonical(value)));
const pathKey=value=>value?path.win32.normalize(String(value)).replace(/\\/g,'/').replace(/\/+$/,'').toLocaleLowerCase('en-US'):'';
const basename=value=>pathKey(value).split('/').at(-1)||'';

function runsFor(p,literal){
 const source=Array.isArray(p.runs)&&p.runs.length?p.runs:[{text:p.text||''}],out=[];
 for(const run of source){const attributes=Object.fromEntries(Object.entries(run).filter(([k])=>k!=='text')),key=JSON.stringify(canonical(attributes)),value=text(run.text);const previous=out.at(-1);if(previous?.key===key&&!attributes.math)previous.text+=value;else out.push({key,text:value,attributes});}
 // Run boundaries are a Word editing artefact; scripts/math/other attributes
 // remain in the signature, even when visible paragraph text did not change.
 return out.map(({text:value,attributes})=>({...attributes,text:literal?value:plain(value)}));
}
function figureFor(f){
 const src=String(f.src||''),match=/^data:([^;,]+)(;base64)?,([\s\S]*)$/i.exec(src);let payloadHash='';
 if(match){const body=match[3].replace(/\s/g,'');payloadHash=hash(match[2]?/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(body)?Buffer.from(body,'base64'):Buffer.from(src):Buffer.from(match[3]));}
 return {assetId:f.assetId||'',payloadHash:payloadHash||(!f.assetId&&src?hash(src):''),caption:text(f.caption),alt:text(f.alt||f.altText||f.description),mime:f.mime||match?.[1]||'',width:f.width??null,height:f.height??null};
}
function tableFor(p,paragraphsByIndex){
 if(!p.table)return null;
 const {table,paragraphs,origin,...shape}=p.table;
 if(origin!==undefined){const source=paragraphsByIndex.get(origin)?.table;shape.origin=source?{row:source.row,col:source.col}:null;}
 return shape;
}
function documentProfile(chapters){
 if(!Array.isArray(chapters))throw new TypeError('Document chapters must be an array');
 const byIndex=new Map(chapters.flatMap(c=>(c?.paragraphs||[]).map(p=>[p.index,p]))),atoms=[],structure=[],tableGroups=new Map(),tableStructure=[];let legacy=false;
 for(let ci=0;ci<chapters.length;ci++){
  const c=chapters[ci]||{},level=Number.isInteger(c.headingLevel)&&c.headingLevel>=1&&c.headingLevel<=9?c.headingLevel:null,outline=Array.isArray(c.outlinePath)?c.outlinePath.map(text):[];
  if(level===null||!outline.length||c.hierarchyKnown===false)legacy=true;
  structure.push({id:c.id||'',title:text(c.title),level,path:outline});
  for(const p of c.paragraphs||[]){
   const literal=!!p.preformatted||(p.runs||[]).some(r=>r.math||r.script)||/[_^=<>×÷∑∫εχψϕφΔπ√]/u.test(p.text||''),figures=(p.figures||[]).map(figureFor),table=tableFor(p,byIndex),meaning={text:literal?text(p.text):plain(p.text),runs:runsFor(p,literal),table,figures,role:p.role||'',preformatted:!!p.preformatted,mathWarnings:p.mathWarnings||[]};
   if(p.table){const groupKey=p.table.table??'legacy';if(!tableGroups.has(groupKey))tableGroups.set(groupKey,tableGroups.size);tableStructure.push({group:tableGroups.get(groupKey),shape:table});}
   const display=text(p.text)||figures.map(f=>'[图片'+(f.caption?'：'+f.caption:'')+']').join(' '),semantic=signature(meaning),format=signature({...meaning,text:text(p.text),runs:runsFor(p,true),displayText:text(p.displayText??p.text)});
   atoms.push({semantic,format,meaning,display,chapterIndex:ci,chapter:text(c.title),anchor:{chapterId:c.id||'',paragraphId:p.id||'',index:Number.isInteger(p.index)?p.index:null,signature:semantic}});
  }
 }
 return {atoms,structure,legacy,assetSignature:signature(atoms.flatMap(a=>a.meaning.figures.map(({caption,alt,...asset})=>signature(asset))).sort()),tableStructureSignature:signature(tableStructure),structureSignature:signature(structure.map(({id,...entry})=>entry))};
}
function bagSimilarity(a,b){
 const counts=new Map();for(const x of a)counts.set(x,(counts.get(x)||0)+1);let common=0;for(const x of b){const n=counts.get(x)||0;if(n){common++;counts.set(x,n-1);}}
 return {common,value:a.length+b.length?2*common/(a.length+b.length):1};
}
function pairsInOrder(before,after){
 const n=before.length,m=after.length,pairs=[];
 if(!n||!m)return {pairs,approximate:false};
 if((n+1)*(m+1)>8000000){
  const positions=new Map();after.forEach((a,i)=>{if(!positions.has(a.semantic))positions.set(a.semantic,{list:[],cursor:0});positions.get(a.semantic).list.push(i);});let last=-1;
  before.forEach((a,i)=>{const candidates=positions.get(a.semantic);if(!candidates)return;while(candidates.cursor<candidates.list.length&&candidates.list[candidates.cursor]<=last)candidates.cursor++;const j=candidates.list[candidates.cursor++];if(j!==undefined){pairs.push([i,j]);last=j;}});return {pairs,approximate:true};
 }
 const stride=m+1,dp=new Uint32Array((n+1)*stride);
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i*stride+j]=before[i].semantic===after[j].semantic?1+dp[(i+1)*stride+j+1]:Math.max(dp[(i+1)*stride+j],dp[i*stride+j+1]);
 let i=0,j=0;while(i<n&&j<m){if(before[i].semantic===after[j].semantic){pairs.push([i++,j++]);}else if(dp[(i+1)*stride+j]>=dp[i*stride+j+1])i++;else j++;}return {pairs,approximate:false};
}
function wordSimilarity(a,b){
 if(a===b)return 1;if(!a||!b)return 0;const grams=s=>Array.from({length:Math.max(1,s.length-1)},(_,i)=>s.slice(i,i+2));return bagSimilarity(grams(a),grams(b)).value;
}
function instruction(atom){return !!atom&&!atom.meaning.table&&!atom.meaning.figures.length&&!atom.meaning.runs.some(r=>r.math||r.script)&&!/[∑∫εχψϕφΔπ√]|[A-Za-z]\w*\s*=/.test(atom.display)&&/^\s*【使用说明】/.test(atom.display)&&/(Ctrl|Alt|单击|点击链接|目录条目)/i.test(atom.display);}
function referenceSkeleton(value){return /(?:参见|详见|见|参考|阅读|关联|另见|出处|来源)/.test(value)&&/《[^》\n]{1,160}》/.test(value)?value.replace(/《[^》\n]{1,160}》/g,'《参考文献》'):null;}
function clearReferenceTargets(before,after){
 const pattern=/《([^》\n]{1,160})》/g,a=[...before.matchAll(pattern)],b=[...after.matchAll(pattern)];if(a.length!==b.length)return false;
 for(let i=0;i<a.length;i++)if(a[i][1]!==b[i][1])for(const [value,matches]of [[before,a],[after,b]]){
  const item=matches[i],prefix=value.slice(0,item.index),tail=value.slice(item.index+item[0].length,matches[i+1]?.index??value.length);
  if(!/(?:参见|详见|见|阅读|参考(?:文献|资料)?|来源(?:于)?|出处|另见)\s*[:：]?\s*$/.test(prefix))return false;
  // A quote can name a concept/experimental condition rather than a book.
  // Never call an altered teaching context a mere bibliography edit.
  if(/(?:时(?:[，,。；;\s]|$)|会|应(?:当|该|用)?|用于|条件|导致|因此|表明|说明|证明|可知|可以|不可|必须|若|则|低于|高于|等于|称为|认为|得到|变成|变为|降低|提高|增加|减小)/.test(tail))return false;
  const remaining=tail.replace(/[（(][^）)\n]{0,80}[）)]/g,'').replace(/第\s*[一二三四五六七八九十百千万零〇\d.、\-]+\s*[章节卷部页]/g,'').replace(/§\s*[A-Za-z\d.\-]+/g,'').replace(/附录\s*[A-Za-z一二三四五六七八九十\d]+/g,'').replace(/\b[Pp](?:p)?\.?\s*\d+(?:\s*[-–]\s*\d+)?/g,'').replace(/[\s。；;，,、:/／.]/g,'');
  if(remaining&&!(matches[i+1]&&/^[\p{L}\p{N}·—\-]{1,40}(?:参见|详见|见|阅读|另见)$/u.test(remaining)))return false;
 }
 return true;
}
function referenceChange(before,after){
 if((!before||instruction(before))&&(!after||instruction(after)))return true;
 if(!before||!after)return false;
 const a=referenceSkeleton(before.meaning.text),b=referenceSkeleton(after.meaning.text);if(a===null||a!==b||!clearReferenceTargets(before.meaning.text,after.meaning.text))return false;
 // Only the reference names may change, not a figure, cell structure, script,
 // formula, role or surrounding teaching statement.
 const neutral=atom=>({...atom.meaning,text:'',runs:atom.meaning.runs.map(r=>({...r,text:referenceSkeleton(r.text)||r.text.replace(/《[^》\n]{1,160}》/g,'《参考文献》')}))});
 return signature(neutral(before))===signature(neutral(after));
}
function describe(kind,before,after){return {kind,before:before?.display??null,after:after?.display??null,beforeChapter:before?.chapter??null,afterChapter:after?.chapter??null,...(before?{beforeAnchor:{...before.anchor}}:{}),...(after?{afterAnchor:{...after.anchor}}:{})};}

function compareDocuments(oldChapters,newChapters){
 const before=documentProfile(oldChapters),after=documentProfile(newChapters),aligned=pairsInOrder(before.atoms,after.atoms),oldUsed=new Set(),newUsed=new Set(),changes=[];
 const chapterStructureChanged=before.structureSignature!==after.structureSignature,tableStructureChanged=before.tableStructureSignature!==after.tableStructureSignature;
 const summary={added:0,removed:0,modified:0,moved:0,structureChanged:chapterStructureChanged||tableStructureChanged,assetsChanged:before.assetSignature!==after.assetSignature};
 for(const [i,j]of aligned.pairs){oldUsed.add(i);newUsed.add(j);if(before.atoms[i].format!==after.atoms[j].format)changes.push(describe('format',before.atoms[i],after.atoms[j]));}
 const groups=(atoms,used)=>{const out=new Map();atoms.forEach((a,i)=>{if(!used.has(i)){if(!out.has(a.semantic))out.set(a.semantic,[]);out.get(a.semantic).push(i);}});return out;},oldGroups=groups(before.atoms,oldUsed),newGroups=groups(after.atoms,newUsed),allOldGroups=groups(before.atoms,new Set()),allNewGroups=groups(after.atoms,new Set());
 for(const [key,oldList]of oldGroups){const newList=newGroups.get(key)||[];if(oldList.length===1&&newList.length===1&&allOldGroups.get(key).length===1&&allNewGroups.get(key).length===1){const i=oldList[0],j=newList[0];oldUsed.add(i);newUsed.add(j);summary.moved++;changes.push(describe('moved',before.atoms[i],after.atoms[j]));}}
 // Match an edited paragraph conservatively; unrelated replacements remain an
 // explicit removal+addition rather than a confident invented correspondence.
 const remainingNew=after.atoms.map((a,j)=>({a,j})).filter(({j})=>!newUsed.has(j));let anchorCursor=0;
 for(let i=0;i<before.atoms.length;i++)if(!oldUsed.has(i)){
  const a=before.atoms[i];let best=null;while(anchorCursor+1<aligned.pairs.length&&aligned.pairs[anchorCursor+1][0]<i)anchorCursor++;const anchor=aligned.pairs[anchorCursor],expected=anchor?i+anchor[1]-anchor[0]:i;
  let start=0,end=remainingNew.length;while(start<end){const mid=(start+end)>>1;if(remainingNew[mid].j<expected)start=mid+1;else end=mid;}
  for(let candidateIndex=Math.max(0,start-32);candidateIndex<Math.min(remainingNew.length,start+32);candidateIndex++){const candidate=remainingNew[candidateIndex];if(newUsed.has(candidate.j)||candidate.a.semantic===a.semantic)continue;const b=candidate.a,score=wordSimilarity(plain(a.display),plain(b.display));if(score<.35)continue;const rank=score+(a.chapter===b.chapter ? .1 : 0)-Math.min(.05,Math.abs(expected-candidate.j)/Math.max(1,before.atoms.length,after.atoms.length)*.05);if(!best||rank>best.rank)best={...candidate,rank};}
  if(best){oldUsed.add(i);newUsed.add(best.j);summary.modified++;changes.push(describe(referenceChange(a,best.a)?'reference':'modified',a,best.a));}
 }
 before.atoms.forEach((a,i)=>{if(!oldUsed.has(i)){summary.removed++;changes.push(describe(instruction(a)?'reference':'removed',a,null));}});
 after.atoms.forEach((a,j)=>{if(!newUsed.has(j)){summary.added++;changes.push(describe(instruction(a)?'reference':'added',null,a));}});
 const substantive=changes.filter(c=>!['format','reference'].includes(c.kind));
 // New outline metadata cannot retroactively prove the missing old hierarchy.
 const metadataOnlyStructure=chapterStructureChanged&&(before.legacy||after.legacy)&&before.structure.length===after.structure.length&&before.structure.every((c,i)=>c.title===after.structure[i].title);
 const structureNeedsReview=tableStructureChanged||chapterStructureChanged&&!metadataOnlyStructure;
 if(summary.structureChanged)changes.push({kind:'structure',before:'原章节结构',after:'新章节结构',beforeChapter:null,afterChapter:null});
 let kind=substantive.length||structureNeedsReview||summary.assetsChanged?'content':changes.some(c=>c.kind==='reference')?'referenceOnly':changes.length?'formatOnly':'unchanged';
 const notes=[];if(before.legacy||after.legacy)notes.push('部分章节缺少明确headingLevel/outlinePath，旧扁平数据不能据此声称完整父子层级。');if(tableStructureChanged)notes.push('表格单元格或分组结构发生变化。');if(aligned.approximate)notes.push('文档过大，使用有界顺序锚点对齐；移动及修改对应仅作审核提示。');if(kind==='unchanged')notes.push('提取内容未变；此结果不证明Word文件字节或全部未提取排版未变。');
 return {kind,summary,changes,structure:{before:before.structure,after:after.structure},similarity:bagSimilarity(before.atoms.map(a=>a.semantic),after.atoms.map(a=>a.semantic)).value,notes};
}

function matchInventory(oldMaterials,newEntries){
 if(!Array.isArray(oldMaterials)||!Array.isArray(newEntries))throw new TypeError('Material inventory must be arrays');
 const olds=oldMaterials.map(m=>({...m,path:pathKey(m.filePath),profile:documentProfile(m.chapters||[])})),news=newEntries.map(e=>({...e,path:pathKey(e.filePath),document:e.document||{},profile:documentProfile(e.document?.chapters||[])})),reserved=new Set(),claimed=new Set(),entries=new Array(news.length);
 const score=(m,n)=>bagSimilarity(m.profile.atoms.map(a=>a.semantic),n.profile.atoms.map(a=>a.semantic));
 const candidate=(m,n,evidence=[])=>({id:m.id,name:m.name||basename(m.filePath),similarity:score(m,n).value,evidence});
 const entry=(n,match,existingId=null,candidates=[],evidence=[])=>({filePath:n.filePath,existingId,match,candidates,evidence});
 // Reserve every extant original path before considering any moved copy.
 for(let i=0;i<news.length;i++){
  const n=news[i],atPath=olds.filter(m=>m.path&&m.path===n.path);atPath.forEach(m=>reserved.add(m.id));
  if(n.path&&news.filter(other=>other.path===n.path).length>1){entries[i]=entry(n,'duplicate',null,atPath.map(m=>candidate(m,n,['本次同一路径出现多个扫描项'])),['重复路径输入，不能自动关联']);continue;}
  if(!atPath.length)continue;
  if(atPath.length>1){entries[i]=entry(n,'duplicate',null,atPath.map(m=>candidate(m,n,['多个旧对象绑定同一路径'])),['原路径绑定有歧义，需人工确认']);continue;}
  const m=atPath[0],similarity=score(m,n).value,hasContent=m.profile.atoms.length&&n.profile.atoms.length,sameHash=!!m.hash&&m.hash===n.document.hash,sample=profile=>profile.atoms.map(a=>a.display).join('\n').slice(0,8000),lexical=hasContent?wordSimilarity(sample(m.profile),sample(n.profile)):0;
  if(!sameHash&&hasContent&&similarity<.2&&lexical<.25){entries[i]=entry(n,'replacement',null,[candidate(m,n,['原路径仍在，但内容与旧对象显著不同'])],['疑似替换文件，不能自动覆盖原资料']);}
  else{entries[i]=entry(n,'path',m.id,[],[sameHash?'原路径与整文件哈希均一致':'原路径匹配；内容变化需单独审核']);claimed.add(m.id);}
 }
 for(let i=0;i<news.length;i++)if(!entries[i]){
  const n=news[i],sameHash=typeof n.document.hash==='string'&&n.document.hash?olds.filter(m=>m.hash===n.document.hash):[],localCopies=news.filter(other=>other.document.hash&&other.document.hash===n.document.hash);
  if(sameHash.length){
   const only=sameHash[0];if(sameHash.length===1&&!reserved.has(only.id)&&!claimed.has(only.id)&&localCopies.length===1){entries[i]=entry(n,'hash',only.id,[],['跨路径整文件哈希唯一一致，可确定同一字节内容']);claimed.add(only.id);}
   else entries[i]=entry(n,'duplicate',null,sameHash.map(m=>candidate(m,n,[reserved.has(m.id)?'原路径仍存在，不能由副本抢占ID':'同哈希存在多个旧对象或本次副本'])),['同内容副本/多重匹配，不能自动关联']);
   continue;
  }
  if(localCopies.length>1){entries[i]=entry(n,'duplicate',null,[],['本次目录内存在多个同哈希文件，需选择保留对象']);continue;}
  const scored=olds.map(m=>({m,...score(m,n)})).sort((a,b)=>b.value-a.value),suggestions=scored.filter(c=>c.value>=.5&&c.common>=Math.min(3,c.m.profile.atoms.length,n.profile.atoms.length)&&c.common>0);
  if(suggestions.length){entries[i]=entry(n,'candidate',null,suggestions.map(c=>candidate(c.m,n,[`段落/表格/图片/公式签名相似度${(c.value*100).toFixed(1)}%`,...(reserved.has(c.m.id)?['原路径仍存在，可能为编辑副本']:['旧路径缺失，可能改名/移动后编辑'])])),['内容相似仅作候选，须人工确认后关联']);continue;}
  const sameName=olds.filter(m=>basename(m.name||m.filePath)===basename(n.document.name||n.filePath));
  entries[i]=sameName.length?entry(n,'replacement',null,sameName.map(m=>candidate(m,n,['同名但内容关联证据不足'])),['同名不能证明同一资料，需人工确认']):entry(n,'new',null,[],['未找到可靠旧资料对应']);
 }
 return {entries,missingIds:olds.filter(m=>!reserved.has(m.id)&&!claimed.has(m.id)).map(m=>m.id)};
}

module.exports={compareDocuments,matchInventory};
