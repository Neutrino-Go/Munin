import {combo,dialogValue,field,h,icon} from './ui.js';
import {scienceHtml} from './science-text.js';
import {knowledgeTextSections} from './knowledge-point-content.js';
import {manualSourceHref} from './manual-point-detail.js';
import {makePointTable,parsePointBody,serializePointBody} from './manual-point-table-codec.js';
import {mountPointTableTools,pointTableLimits,pointTableMarkup,pointTablePickerMarkup} from './manual-point-table-ui.js';
import {createPointHistory} from './manual-point-history.js';
import {mountPointGrid} from './manual-point-grid.js';

const key = name => 'manual-point-'+name;
const sourceKey = item => manualSourceHref(item);
const figureKey = item => JSON.stringify([sourceKey(item),item.assetId]);
const sourcePosition = item => [item.materialName,item.chapterTitle,'第 '+(item.paragraphIndex+1)+' 段'].filter(Boolean).join(' · ');
const sourceName = item => item.label || item.chapterTitle || '原文';
const fields = {body:12000,caution:2000,conclusion:1200};
const limits = {sources:24,figures:12,demoIds:12,relatedIds:24};
const itemHost = name => name==='demoIds'?'demos':name==='relatedIds'?'related':name;
const lines = text => String(text||'').split(/\r?\n/u).map(line=>line.trim()).filter(Boolean);
const brief = (text,n=100) => {const value=String(text||'').trim().replace(/\s+/gu,' ');return value.length>n?value.slice(0,n-1)+'…':value;};
const picture = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const tool = (label, glyph, action, index='', {disabled=false, title=''}={}) =>
 `<button type="button" class="action-button manual-point-tool" data-manual-edit="${action}" data-edit-index="${h(index)}"${disabled?' disabled':''}${title?` title="${h(title)}"`:''}>${icon(glyph)}${h(label)}</button>`;

function textField(label,name,value,{area=false,placeholder='',hint='',limit,aria=label}={}) {
 const attrs=`aria-label="${h(aria)}"${name==='source-label'?' data-history-native':''}${limit?` maxlength="${limit}"`:''}${placeholder?` placeholder="${h(placeholder)}"`:''}`;
 return field(label,key(name),value,{area,hint,attrs});
}

function editPanel(label, glyph, name, body, open=false) {
 return `<details class="manual-point-panel" data-manual-panel="${name}"${open?' open':''}><summary>${icon(glyph)}<span>${label}</span><span class="manual-point-count" data-manual-count="${name}" hidden></span>${icon('ChevronDown','manual-point-disclosure')}</summary><div class="manual-point-panel-content">${body}</div></details>`;
}

function editorMarkup(old, location, source, locationPreview) {
 const initial=old?.content||{};
 const outlineTools=tool('小标题','FileText','format-heading')+tool('加粗','Pencil','format-bold')+tool('列表','CopyCheck','format-list')+pointTablePickerMarkup();
 const extra=editPanel('理解要点与易混淆点','Lightbulb','notes',
  textField('理解要点','details',initial.details?.join('\n'),{area:true,placeholder:'每行一条，按学习顺序填写'})+
  textField('易混淆点','caution',initial.caution,{area:true,limit:fields.caution,placeholder:'写下容易混淆的概念或常见错误'}),true);
 const conditions=editPanel('补充条件与细节','NotebookPen','conditions',
  textField('补充条件与细节','source-details',initial.sourceDetails?.join('\n'),{area:true,placeholder:'每行一条，例如适用条件、参数或例外'})+
  textField('补充提醒','source-cautions',initial.sourceCautions?.join('\n'),{area:true,placeholder:'每行一条'}),!!(initial.sourceDetails?.length||initial.sourceCautions?.length));
 const reference=editPanel('原文超链接与插图','Link','source',
  '<div class="manual-point-items" data-manual-items="sources"></div><div class="manual-point-items" data-manual-items="figures"></div>'+
  '<div class="manual-point-picker" data-manual-source-picker><div class="manual-point-picker-grid"><div data-source-material></div><div data-source-chapter></div></div>'+
  '<div data-source-status role="status" class="muted" hidden></div><div data-source-paragraphs hidden>'+
  '<label class="field"><span>搜索原文段落</span><input type="search" data-source-query aria-label="搜索原文段落" placeholder="输入原文文字或段号"></label>'+
  '<div data-source-results></div><div data-source-preview></div></div></div>',!!(source||initial.sources?.length||initial.figures?.length));
 const demos=editPanel('交互演示','Play','demo',
  '<div class="manual-point-items" data-manual-items="demos"></div><div class="manual-point-picker" data-manual-demo-picker><div data-demo-select></div>'+
  '<div class="manual-point-inline-actions">'+tool('添加演示','Plus','add-demo','',{disabled:true})+
  tool('导入本地 HTML','Upload','import-demo','',{title:'导入到本地演示库并加入当前草稿'})+'</div><p class="muted" data-demo-status hidden></p></div>',!!initial.demoIds?.length);
 const related=editPanel('相关知识点','Network','related',
  '<div class="manual-point-items" data-manual-items="related"></div><div class="manual-point-picker" data-manual-related-picker>'+
  '<label class="field"><span>搜索知识点</span><input type="search" data-related-query aria-label="搜索相关知识点" placeholder="按标题或主题搜索"></label><div data-related-select></div>'+
  '<div class="manual-point-inline-actions">'+tool('添加关联','Plus','add-related','',{disabled:true})+'</div></div>',!!initial.relatedIds?.length);
 return `<div class="manual-point-editor" data-manual-point-editor>
  <div class="manual-point-writing">
   <div class="manual-point-picker-grid manual-point-identity${locationPreview?' with-topic-location':''}">${textField('标题','title',old?.title,{limit:120,placeholder:'例如：DNS 如何找到地址'})}${location}</div>
   ${textField('导航简称（选填）','display-title',old?.displayTitle,{limit:24,placeholder:'用于目录和星系标签，详情显示完整标题'})}
   ${textField('一句话结论','conclusion',old?.conclusion,{area:true,limit:fields.conclusion,placeholder:'用一句话概括核心结论'})}
   <section class="manual-point-body-edit" aria-label="编辑正文"><label for="manual-point-body-input">正文</label>
    <div class="manual-point-toolbar" role="group" aria-label="正文格式">${outlineTools}</div>
    <div class="manual-point-document" data-point-document></div>
    <div class="field"><small id="manual-point-body-hint">表格可拖动框选、右键操作，支持直接粘贴外部表格。</small></div></section>
   ${extra}${conditions}${reference}${demos}${related}
  </div>
  <aside class="manual-point-editor-preview" aria-label="实时预览"><header><h3>实时预览</h3></header>
   <div class="manual-point-preview-scroll"><article class="galaxy-detail" data-manual-point-preview></article></div>${locationPreview?'<p class="manual-point-location-preview"><strong>归属</strong><span data-point-location-preview></span></p>':''}</aside>
 </div>`;
}

export function manualPointEditor({state,rpc,toast,old,source,location,locationPreview=false}) {
 const initial=old?.content||{};
 const selected={sources:[...(initial.sources||[source].filter(Boolean))],figures:[...(initial.figures||[])],
  demoIds:[...(initial.demoIds||[])],relatedIds:[...(initial.relatedIds||[])]};
 const demosById=new Map((state.galaxy?.interactiveDemos||[]).map(item=>[item.id,item]));
 const nodes=(state.galaxy?.nodes||[]).filter(item=>item.id!==old?.id&&item.adopted&&!item.referenceOnly);
 const nodesById=new Map((state.galaxy?.nodes||[]).map(item=>[item.id,item]));
 const materials=state.materials.filter(item=>item.status==='indexed'&&!item.needsRebind&&item.chapters?.length);
 let layer,root,bodyHost,history,grid,previewFrame=0,demoPending=false,renderDemoOptions,refreshAttachments;
 let blocks=parsePointBody(initial.body||''),lastText={index:blocks.length-1,start:blocks.at(-1).value.length,end:blocks.at(-1).value.length};
 const content=()=>({body:serializePointBody(blocks),details:lines(dialogValue(layer,key('details'))),caution:dialogValue(layer,key('caution')),
  sourceDetails:lines(dialogValue(layer,key('source-details'))),sourceCautions:lines(dialogValue(layer,key('source-cautions'))),...selected});
 const labels=(kind,value)=>{
  if(kind==='sources')return [sourceName(value),sourcePosition(value)];
  if(kind==='figures')return [value.label||value.caption||'原文插图',sourcePosition(value)];
  if(kind==='demoIds'){const item=demosById.get(value);return [item?.title||'交互演示',item?.current===false?'演示暂不可用':item?.sourceName||''];}
  const item=nodesById.get(value);
  return [item?.title||'关联知识点',state.knowledge[item?.topic]||''];
 };
 const counts={source:['sources','figures'],demo:['demoIds'],related:['relatedIds']};
 function refreshLinks() {
  for(const [kind,items] of Object.entries(selected)){
   root.querySelector(`[data-manual-items="${itemHost(kind)}"]`).innerHTML=items.map((value,index)=>{
    const [name,context]=labels(kind,value);
    return `<div class="manual-point-added"><div><strong>${h(name)}</strong>${context?`<small>${h(context)}</small>`:''}</div><div class="manual-point-inline-actions">
     ${kind==='sources'?tool('插入正文','Link','insert-source',index):''}${tool('移除','Trash2','remove-'+kind,index,{title:'移除 '+name})}</div></div>`;
   }).join('');
  }
  for(const [group,keys] of Object.entries(counts)){
   const badge=root.querySelector(`[data-manual-count="${group}"]`);
   const n=keys.reduce((sum,name)=>sum+selected[name].length,0);badge.textContent=String(n);badge.hidden=!n;
  }
  queuePreview();
 }
 function queuePreview() {
  cancelAnimationFrame(previewFrame);
  previewFrame=requestAnimationFrame(()=>{
   if(!root.isConnected)return;
   const model=content(),title=dialogValue(layer,key('title')).trim();
   const urls=new Set(model.sources.map(sourceKey));
   const sections=knowledgeTextSections({...model,conclusion:dialogValue(layer,key('conclusion')).trim()},
    {sourceLink:(href,label)=>urls.has(href)?`<span class="manual-point-preview-link">${label}</span>`:null});
   const relatedSection=(kind,heading)=>model[kind].length?'<h2>'+heading+'</h2><ul>'+model[kind].map(item=>'<li>'+h(labels(kind,item)[0])+'</li>').join('')+'</ul>':'';
   root.querySelector('[data-manual-point-preview]').innerHTML=`<h1>${scienceHtml(title||'知识点标题')}</h1>`+sections+
    relatedSection('demoIds','交互演示')+relatedSection('figures','原文图示')+relatedSection('sources','原文依据')+relatedSection('relatedIds','已确认关联');
  });
 }
 function add(kind,item,identify=identity) {
  if(selected[kind].some(value=>identify(value)===identify(item)))return false;
  if(selected[kind].length>=limits[kind]){toast('此类关联已达数量上限。',true);return false;}
  history?.begin();
  selected[kind].push(item);refreshLinks();history?.commit();return true;
 }
 function renderBody(){
  bodyHost.innerHTML=blocks.map((block,index)=>{
   if(block.type==='table')return pointTableMarkup(block,index);
   const first=index===0;
   const label=first?'正文':'表格后的正文';
   return `<div class="field"><textarea${first?' id="manual-point-body-input" data-field="'+key('body')+'"':''}
    class="${block.value.trim()?'':'point-text-empty'}" data-point-text="${index}" data-history-key="text-${index}"
    aria-label="${label}" aria-describedby="manual-point-body-hint" maxlength="${fields.body}"
    placeholder="${first?'写下原理、过程或示例':'在此继续写正文'}">${h(block.value.startsWith('\n')?'\n'+block.value:block.value)}</textarea></div>`;
  }).join('');
  grid?.clear();
 }
 function rememberText(control){
  lastText={index:+control.dataset.pointText,start:control.selectionStart,end:control.selectionEnd};
 }
 function currentText(){
  const control=bodyHost.querySelector(`[data-point-text="${lastText.index}"]`)||bodyHost.querySelector('[data-point-text]:last-child');
  return control&&{control,index:+control.dataset.pointText,start:control===document.activeElement?control.selectionStart:Math.min(control.value.length,lastText.start),
   end:control===document.activeElement?control.selectionEnd:Math.min(control.value.length,lastText.end)};
 }
 function bodyAllowed(next){
  if(serializePointBody(next).length<=fields.body)return true;
  toast('正文达到长度上限。',true);return false;
 }
 function insert(text,{block=false,range}={}) {
  const target=currentText();
  if(!target)return;
  const {control,index}=target,{value}=control;
  let {start,end}=target;
  if(range)[start,end]=range;
  const prefix=block&&start>0&&value[start-1]!=='\n'?'\n':'';
  const suffix=block&&end<value.length&&value[end]!=='\n'?'\n':'';
  const replacement=prefix+text+suffix;
  const next=blocks.slice();
  next[index]={type:'text',value:value.slice(0,start)+replacement+value.slice(end)};
  if(!bodyAllowed(next))return;
  history.begin();
  blocks=next;
  control.setRangeText(replacement,start,end,'end');control.focus({preventScroll:true});rememberText(control);
  history.commit();queuePreview();
 }
 function format(action) {
  const target=currentText();
  if(!target)return;
  const text=target.control.value.slice(target.start,target.end);
  if(action==='format-bold')insert('**'+(text||'加粗文字')+'**');
  else if(action==='format-heading')insert('## '+(text.trim()||'小标题'),{block:true});
  else if(action==='format-list')insert((text.trim()?lines(text):['列表内容']).map(line=>'- '+line).join('\n'),{block:true});
 }
 function changeBody(next,focus){
  if(!bodyAllowed(next))return false;
  history.begin();
  blocks=next;renderBody();focus();
  history.commit();queuePreview();return true;
 }
 function focusCell(index,row=0,column=0){
  bodyHost.querySelector(`[data-table-block="${index}"][data-row="${row}"][data-column="${column}"]`)?.focus();
 }
 function insertTable(rows,columns,cells){
  const target=currentText();
  if(!target)return false;
  const {index,end,control}=target,next=blocks.slice();
  const table=makePointTable(rows,columns);
  if(cells)table.cells=cells;
  next.splice(index,1,{type:'text',value:control.value.slice(0,end)},table,{type:'text',value:control.value.slice(end)});
  const tableCount=items=>items.filter(item=>item.type==='table').length;
  if(tableCount(parsePointBody(serializePointBody(next)))<=tableCount(parsePointBody(serializePointBody(blocks)))){
   toast('请将光标移到代码块或引用之外，再插入表格。',true);
   return false;
  }
  return changeBody(next,()=>{
   focusCell(index+1);
   if(cells)grid.showRange({index:index+1,top:0,left:0,bottom:rows-1,right:columns-1});
  });
 }
 const flattenClipboard=matrix=>matrix.map(row=>row.map(value=>value.replace(/\r\n?|\n/g,' ')));
 function pasteIntoBody(matrix){
  const rows=matrix.length,columns=matrix[0].length;
  if(rows>pointTableLimits.rows||columns>pointTableLimits.columns){toast('粘贴区域最多支持 30 行 × 16 列。',true);return;}
  insertTable(rows,columns,flattenClipboard(matrix));
 }
 function readRange({index,top,bottom,left,right}){
  return blocks[index].cells.slice(top,bottom+1).map(row=>row.slice(left,right+1));
 }
 function pasteIntoTable({index,top,bottom,left,right},matrix){
  const next=structuredClone(blocks),table=next[index];
  if(table?.type!=='table')return;
  const source=flattenClipboard(matrix),single=source.length===1&&source[0].length===1;
  const rows=single?bottom-top+1:source.length,columns=single?right-left+1:source[0].length;
  const rowCount=Math.max(table.cells.length,top+rows),columnCount=Math.max(table.cells[0].length,left+columns);
  if(rowCount>Math.max(table.cells.length,pointTableLimits.rows)||columnCount>Math.max(table.cells[0].length,pointTableLimits.columns)){
   toast('粘贴超出表格行列上限。',true);return;
  }
  while(table.align.length<columnCount)table.align.push(null);
  for(const row of table.cells)while(row.length<columnCount)row.push('');
  while(table.cells.length<rowCount)table.cells.push(Array(columnCount).fill(''));
  for(let row=0;row<rows;row++)for(let column=0;column<columns;column++){
   table.cells[top+row][left+column]=single?source[0][0]:source[row][column];
  }
  changeBody(next,()=>{
   focusCell(index,top,left);
   grid.showRange({index,top,left,bottom:top+rows-1,right:left+columns-1});
  });
 }
 function editTable(command,{index,top,bottom,left,right}){
  const next=structuredClone(blocks),table=next[index];
  if(table?.type!=='table')return;
  if(command==='clear'){
   for(let row=top;row<=bottom;row++)table.cells[row].fill('',left,right+1);
   changeBody(next,()=>{focusCell(index,top,left);grid.showRange({index,top,bottom,left,right});});
   return;
  }
  if(command==='remove'){
   const prefix=next[index-1].value,suffix=next[index+1].value;
   next.splice(index-1,3,{type:'text',value:prefix+suffix});
   changeBody(next,()=>{
    const control=bodyHost.querySelector(`[data-point-text="${index-1}"]`);
    control.focus();control.setSelectionRange(prefix.length,prefix.length);rememberText(control);
   });return;
  }
  const rows=bottom-top+1,columns=right-left+1;
  let row=top,column=left;
  if(command==='row-remove')table.cells.splice(top,rows);
  else if(command==='column-remove'){
   for(const values of table.cells)values.splice(left,columns);
   table.align.splice(left,columns);
  }else if(command.startsWith('row-')){
   if(table.cells.length+rows>pointTableLimits.rows)return;
   row=command==='row-below'?bottom+1:top;
   table.cells.splice(row,0,...Array.from({length:rows},()=>Array(table.cells[0].length).fill('')));
  }else{
   if(table.cells[0].length+columns>pointTableLimits.columns)return;
   column=command==='column-after'?right+1:left;
   for(const values of table.cells)values.splice(column,0,...Array(columns).fill(''));
   table.align.splice(column,0,...Array(columns).fill(null));
  }
  changeBody(next,()=>focusCell(index,Math.min(row,table.cells.length-1),Math.min(column,table.cells[0].length-1)));
 }
 function includeSource(item) { return add('sources',item,sourceKey); }
 function includeFigure(item) { return add('figures',item,figureKey); }
 function includeDemo(item) { demosById.set(item.id,item);return add('demoIds',item.id); }

 function mount(openLayer) {
  layer=openLayer;root=layer.querySelector('[data-manual-point-editor]');bodyHost=root.querySelector('[data-point-document]');
  renderBody();
  const paragraphPicker=mountParagraphPicker(root,{materials,rpc,toast,includeSource,includeFigure,initialSource:source});
  renderDemoOptions=mountDemoPicker(root,{rpc,toast,demosById,selected:selected.demoIds,includeDemo,markPending:value=>{demoPending=value;},isPending:()=>demoPending});
  const renderRelated=mountRelatedPicker(root,{nodes,state,selected:selected.relatedIds,includeRelated:item=>add('relatedIds',item)});
  const fieldsToRemember=()=>[...root.querySelectorAll('[data-field^="manual-point-"]:not([data-point-text],[data-history-native])')];
  refreshAttachments=()=>{refreshLinks();renderDemoOptions();renderRelated();paragraphPicker.refresh();};
  history=createPointHistory(root,{
   capture:()=>structuredClone({blocks,selected,values:Object.fromEntries(fieldsToRemember().map(control=>[control.dataset.field,control.value]))}),
   restore:snapshot=>{
    blocks=structuredClone(snapshot.blocks);renderBody();
    lastText={index:blocks.length-1,start:blocks.at(-1).value.length,end:blocks.at(-1).value.length};
    for(const control of fieldsToRemember())if(Object.hasOwn(snapshot.values,control.dataset.field))control.value=snapshot.values[control.dataset.field];
    if(JSON.stringify(selected)!==JSON.stringify(snapshot.selected)){
     for(const kind of Object.keys(selected))selected[kind].splice(0,selected[kind].length,...structuredClone(snapshot.selected[kind]));
     refreshAttachments();
    }
    queuePreview();
   }
  });
  mountPointTableTools(root,{insert:insertTable});
  grid=mountPointGrid(root,{edit:editTable,paste:pasteIntoTable,pasteTable:pasteIntoBody,read:readRange,toast,
   writeClipboard:text=>text.trim()?rpc('assistant.copyText',{text},{reuseState:true}):document.execCommand('copy')});
  bodyHost.addEventListener('focusin',event=>{
   const control=event.target;
   if(control.matches('[data-point-text]'))rememberText(control);
   if(control.matches('[data-point-cell]'))lastText={index:+control.dataset.tableBlock+1,start:0,end:0};
  });
  for(const name of ['select','focusout'])bodyHost.addEventListener(name,event=>{
   if(event.target.matches('[data-point-text]'))rememberText(event.target);
  });
  root.addEventListener('input',event=>{
   const control=event.target;
   if(control.matches('[data-point-text],[data-point-cell]')){
    const text=control.matches('[data-point-text]');
    const index=+(text?control.dataset.pointText:control.dataset.tableBlock);
    const data=text?blocks[index]:blocks[index].cells[+control.dataset.row];
    const property=text?'value':+control.dataset.column,old=data[property];
    data[property]=control.value;
    if(!event.isComposing&&!bodyAllowed(blocks)){data[property]=old;control.value=old;return;}
    if(text)rememberText(control);
   }else if(!control.matches('[data-field^="manual-point-"]:not([data-history-native])'))return;
   history.commit({group:(control.dataset.historyKey||control.dataset.field)+':'+event.inputType});
   queuePreview();
  });
  root.addEventListener('click',event=>{
   const control=event.target.closest('[data-manual-edit]');if(!control||control.disabled)return;
   const action=control.dataset.manualEdit,index=Number(control.dataset.editIndex);
   if(action.startsWith('format-'))format(action);
   if(action==='insert-source'&&selected.sources[index]){
    const item=selected.sources[index];
    const label=String(item.label||'原文').replace(/[\\[\]]/g,'\\$&');
    const cursor=currentText()?.end;
    if(cursor!==undefined)insert(`[${label}](${sourceKey(item)})`,{range:[cursor,cursor]});
   }
   if(action.startsWith('remove-')){
    const kind=action.slice(7);if(!Object.hasOwn(selected,kind))return;
    history.begin();
    selected[kind].splice(index,1);refreshAttachments();history.commit();
   }
  });
  refreshLinks();
 }
 return {body:editorMarkup(old,location,source,locationPreview),mount,value(){
  if(demoPending)throw Error('正在导入交互演示，请稍等。');
  return content();
 }};
}

const identity = value => value;

function mountParagraphPicker(root,{materials,rpc,toast,includeSource,includeFigure,initialSource}) {
 const panel=root.querySelector('[data-manual-source-picker]');
 const materialHost=panel.querySelector('[data-source-material]'),chapterHost=panel.querySelector('[data-source-chapter]');
 const status=panel.querySelector('[data-source-status]'),paragraphHost=panel.querySelector('[data-source-paragraphs]');
 const queryBox=panel.querySelector('[data-source-query]'),results=panel.querySelector('[data-source-results]'),preview=panel.querySelector('[data-source-preview]');
 const byMaterial=new Map(materials.map(item=>[item.id,item]));
 let material=byMaterial.get(initialSource?.materialId),chapter,paragraphs=[],selectedIndex=null,page=0,request=0;
 const setStatus=message=>{status.textContent=message;status.hidden=!message;};
 const currentParagraph=()=>paragraphs.find(item=>item.index===selectedIndex);
 const hasText=paragraph=>typeof paragraph.text==='string'&&!!paragraph.text.trim();
 const figureOptions=paragraph=>(paragraph.figures||[]).filter(item=>item.assetId&&picture.test(item.src||''));
 const columnText=paragraph=>paragraph.displayText||paragraph.text||figureOptions(paragraph).map(item=>item.caption||'原文插图').join('；');
 function locator(paragraph,label=''){
  return {materialId:material.id,materialVersion:material.version,sourceHash:material.hash,chapterId:chapter.id,
   paragraphIndex:paragraph.index,materialName:material.name,chapterTitle:chapter.title,...(label&&{label})};
 }
 function renderSelected(){
  const paragraph=currentParagraph();
  if(!paragraph){preview.replaceChildren();return;}
  const figures=figureOptions(paragraph);
  preview.innerHTML=`<blockquote class="manual-point-source-excerpt">${scienceHtml(brief(columnText(paragraph),550))}</blockquote>`+
   (hasText(paragraph)?textField('链接文字（选填）','source-label','',{limit:160,placeholder:'例如：核对原文'} )+tool('添加原文超链接','Link','attach-source'):'')+
   (figures.length?`<div class="manual-point-figure-options">${figures.map((item,index)=>`<figure><img src="${h(item.src)}" loading="lazy" alt="${h(item.caption||'原文插图')}"><figcaption>${h(brief(item.caption||'原文插图'))}</figcaption>${tool('添加插图','Image','attach-figure',index)}</figure>`).join('')}</div>`:'');
 }
 function renderPage({focus=false}={}){
  const raw=queryBox.value.trim().normalize('NFKC').toLowerCase();
  const number=raw.match(/^(?:第\s*)?(\d+)(?:\s*段)?$/u)?.[1];
  const visible=raw?paragraphs.filter(item=>(number&&item.index+1===Number(number))||String(columnText(item)).normalize('NFKC').toLowerCase().includes(raw)):paragraphs;
  const pageSize=25,count=Math.max(1,Math.ceil(visible.length/pageSize));
  page=Math.max(0,Math.min(page,count-1));
  const candidates=visible.slice(page*pageSize,(page+1)*pageSize);
  const options=candidates.map(paragraph=>({value:String(paragraph.index),label:`第 ${paragraph.index+1} 段 · ${brief(columnText(paragraph))}`}));
  const pager=count>1?'<div class="manual-point-source-pages">'+tool('上一页','ArrowLeft','source-prev','',{disabled:page===0})+
   `<span class="muted">${page+1} / ${count}</span>`+tool('下一页','ChevronRight','source-next','',{disabled:page+1===count})+'</div>':'';
  results.innerHTML=options.length?combo('原文段落','manual-source.paragraph',String(selectedIndex),options,{placeholder:'选择引用段落',onChange:(_,value)=>{selectedIndex=Number(value);renderSelected();}})+pager:
   '<p class="muted" role="status">没有匹配的正文段落或插图。</p>';
  if(focus)results.querySelector('.combo-button')?.focus();
 }
 async function loadChapter(id,preferred=null){
  const token=++request;
  const requested=material;
  chapter=material?.chapters.find(item=>item.id===id);paragraphs=[];selectedIndex=null;page=0;
  queryBox.value='';paragraphHost.hidden=true;results.replaceChildren();preview.replaceChildren();
  if(!chapter){setStatus('');return;}
  setStatus('正在读取本地索引…');
  try{
   const {section,version}=await rpc('material.read',{id:requested.id,chapterId:chapter.id,version:requested.version},{reuseState:true});
   if(token!==request||!panel.isConnected)return;
   if(version!==requested.version)throw Error('索引版本已变化，请重新打开编辑器再选择原文。');
   paragraphs=(section?.paragraphs||[]).filter(item=>Number.isSafeInteger(item.index)&&item.role!=='document-instruction'&&!item.table?.covered&&(hasText(item)||figureOptions(item).length));
   const preferredOffset=paragraphs.findIndex(item=>item.index===preferred);
   if(preferredOffset>=0){selectedIndex=preferred;page=Math.floor(preferredOffset/25);}
   setStatus('');paragraphHost.hidden=false;renderPage();renderSelected();
  }catch(error){if(token===request&&panel.isConnected)setStatus(error.message||'当前章节无法读取。');}
 }
 function renderChapters(current=''){
  chapterHost.innerHTML=material?combo('原文章节','manual-source.chapter',current,material.chapters.map(item=>({value:item.id,label:item.title})),
   {placeholder:'选择章节',onChange:(_,value)=>{void loadChapter(value);}}):'';
 }
 if(!materials.length){setStatus('资料库暂无可引用的已索引资料。');return {refresh(){}};}
 materialHost.innerHTML=combo('来源资料','manual-source.material',material?.id||'',materials.map(item=>({value:item.id,label:item.name})),
  {placeholder:'选择资料',onChange:(_,value)=>{material=byMaterial.get(value);renderChapters();void loadChapter('');}});
 const known=material?.version===initialSource?.materialVersion&&material?.chapters.some(item=>item.id===initialSource?.chapterId);
 renderChapters(known?initialSource.chapterId:'');if(known)void loadChapter(initialSource.chapterId,initialSource.paragraphIndex);
 queryBox.addEventListener('input',()=>{page=0;renderPage();});
 panel.addEventListener('click',event=>{
  const button=event.target.closest('[data-manual-edit]');if(!button||button.disabled)return;
  const action=button.dataset.manualEdit;
  if(action==='source-prev'||action==='source-next'){page+=action==='source-prev'?-1:1;renderPage({focus:true});return;}
  const paragraph=currentParagraph();if(!paragraph)return;
  if(action==='attach-source'&&hasText(paragraph)){
   if(includeSource(locator(paragraph,dialogValue(panel,key('source-label')).trim())))toast('已添加原文超链接。');
  }
  if(action==='attach-figure'){
   const item=figureOptions(paragraph)[Number(button.dataset.editIndex)];
   if(item&&includeFigure({...locator(paragraph,brief(item.caption||'原文插图',160)),assetId:item.assetId}))toast('已添加原文图示。');
  }
 });
 return {refresh:renderSelected};
}

function mountDemoPicker(root,{rpc,toast,demosById,selected,includeDemo,markPending,isPending}) {
 const panel=root.querySelector('[data-manual-panel="demo"]'),body=panel.querySelector('[data-manual-demo-picker]');
 const select=body.querySelector('[data-demo-select]'),status=body.querySelector('[data-demo-status]');
 const add=body.querySelector('[data-manual-edit="add-demo"]'),importButton=body.querySelector('[data-manual-edit="import-demo"]');
 let choice='',loaded=false,loading=false;
 function render(){
  const options=[...demosById.values()].filter(item=>item.current===true&&!selected.includes(item.id))
   .map(item=>({value:item.id,label:item.title}));
  if(!options.some(item=>item.value===choice))choice='';
  select.innerHTML=options.length?combo('本地交互演示','manual-demo.choice',choice,options,
   {placeholder:'选择已有演示',onChange:(_,value)=>{choice=value;add.disabled=!choice;}}):'';
  add.hidden=!options.length;add.disabled=!choice;
  status.textContent=loading?'正在读取本地演示…':loaded&&!options.length?'没有其他可添加的演示。':'';
  status.hidden=!status.textContent;
 }
 async function load(){
  if(loading||loaded)return;
  loading=true;render();
  try{const {demos}=await rpc('manual.knowledge.demo.list',{},{reuseState:true});
   if(!root.isConnected)return;
   for(const item of demos||[])demosById.set(item.id,item);
   loaded=true;
  }catch(error){if(root.isConnected)toast(error.message,true);}
  finally{loading=false;if(root.isConnected)render();}
 }
 panel.addEventListener('toggle',()=>{if(panel.open)void load();});
 add.addEventListener('click',()=>{const item=demosById.get(choice);if(item?.current&&includeDemo(item))render();});
 importButton.addEventListener('click',async()=>{
  if(isPending())return;
  markPending(true);importButton.disabled=true;importButton.setAttribute('aria-busy','true');
  try{const item=await rpc('manual.knowledge.demo.import');if(!root.isConnected||item?.cancelled)return;
   if(item?.id&&includeDemo(item))toast('已导入并添加交互演示。');
  }catch(error){if(root.isConnected)toast(error.message,true);}
  finally{markPending(false);if(root.isConnected){importButton.disabled=false;importButton.removeAttribute('aria-busy');render();}}
 });
 if(panel.open)void load();else render();
 return render;
}

function mountRelatedPicker(root,{nodes,state,selected,includeRelated}) {
 const body=root.querySelector('[data-manual-related-picker]'),input=body.querySelector('[data-related-query]');
 const host=body.querySelector('[data-related-select]'),add=body.querySelector('[data-manual-edit="add-related"]');
 const searchKey=value=>String(value||'').normalize('NFKC').toLowerCase();
 const catalog=nodes.map(item=>{const title=[item.title,state.knowledge[item.topic]].filter(Boolean).join(' · ');return {value:item.id,label:title,search:searchKey(title)};});
 let choice='';
 function render(){
  const term=searchKey(input.value.trim());
  const matches=catalog.filter(item=>!selected.includes(item.value)&&(!term||item.search.includes(term)));
  const options=matches.slice(0,50);
  if(!options.some(item=>item.value===choice))choice='';
  host.innerHTML=(options.length?combo('相关知识点','manual-related.choice',choice,options,{placeholder:'选择一个已纳入的知识点',onChange:(_,value)=>{choice=value;add.disabled=!choice;}}):
   '<p class="muted">暂无匹配的相关知识点。</p>')+(matches.length>options.length?'<p class="muted">可搜索标题或主题，缩小选择范围。</p>':'');
  add.hidden=!options.length;add.disabled=!choice;
 }
 input.addEventListener('input',render);add.addEventListener('click',()=>{if(choice&&includeRelated(choice))render();});
 render();return render;
}
