import {button, h, icon} from './ui.js';

function groupsFor(state,material){
 return (state.system?.chapterGroups||[]).filter(group=>group.materialId===material.id);
}

function current(group,material){
 return group.materialVersion===material.version&&group.sourceHash===material.hash;
}

export function chapterGroupTabs(route){
 const grouped=route.chapterOutline==='groups';
 return `<div class="chapter-outline-tabs" role="group" aria-label="目录视图">${[['source','BookOpen','原文目录',!grouped],['groups','Layers','知识分组',grouped]].map(([value,glyph,label,pressed])=>
  button(icon(glyph)+label,'chapter.outline',value,{cls:'chapter-outline-tab'}).replace('<button ',`<button aria-pressed="${pressed}" `)).join('')}</div>`;
}

function renderChapter(chapter,active){
 return `<button type="button" class="action-button material-detail-chapter" data-action="material.chapter" data-value="${h(chapter.id)}" data-chapter-title="${h(chapter.title)}"
  title="${h(chapter.title)}"${chapter.id===active?' aria-current="location"':''}>${icon('BookOpen','material-detail-chapter-icon')}<span class="material-detail-chapter-title">${h(chapter.title)}</span><span class="material-detail-chapter-meta">${h(chapter.paragraphCount??0)} 段</span></button>`;
}

function renderGroup({title,chapters,group,material,chapterId,route,index,total}){
 const sourceUpdated=group&&!current(group,material);
 const collapsed=route?.collapsedChapterGroups?.includes(group?.id||'@unassigned');
 const controls=group&&`<div class="chapter-group-actions" aria-label="${h(title)}的操作">
  ${button(icon('Pencil'),'chapter.groups.edit',group.id,{aria:'调整分组 '+title,cls:'chapter-group-icon-button'})}
  ${index>0?button(icon('ArrowUp'),'chapter.groups.move',{groupId:group.id,direction:-1},{aria:'上移分组 '+title,cls:'chapter-group-icon-button'}):''}
  ${index<total-1?button(icon('ArrowDown'),'chapter.groups.move',{groupId:group.id,direction:1},{aria:'下移分组 '+title,cls:'chapter-group-icon-button'}):''}
  ${button(icon('Trash2'),'chapter.groups.remove',group.id,{aria:'删除分组 '+title,cls:'chapter-group-icon-button'})}</div>`;
 const message=sourceUpdated?'<p class="chapter-group-empty">原文目录已更新，请调整分组并重新选择章节。</p>':'<p class="chapter-group-empty">还未加入章节。</p>';
 return `<section class="chapter-group-section" data-chapter-group-section><details data-chapter-group="${h(group?.id||'@unassigned')}"${collapsed?'':' open'}>
  <summary>${icon('ChevronRight','chapter-group-disclosure')}${icon(group?'Folder':'Inbox')}<span title="${h(title)}">${h(title)}</span><small>${chapters.length} 章</small></summary>
  <div class="chapter-group-entries">${chapters.length?chapters.map(chapter=>renderChapter(chapter,chapterId)).join(''):message}${controls||''}</div></details></section>`;
}

export function renderChapterGroups({state,material,chapterId,route}){
 const groups=groupsFor(state,material);
 const known=new Map(material.chapters.map(chapter=>[chapter.id,chapter]));
 const used=new Set();
 const markup=groups.map((group,index)=>{
  const chapters=current(group,material)?group.chapters.map(chapter=>known.get(chapter.id)).filter(chapter=>chapter&&!used.has(chapter.id)):[];
  for(const chapter of chapters)used.add(chapter.id);
  return renderGroup({title:group.title,chapters,group,material,chapterId,route,index,total:groups.length});
 }).join('');
 const unassigned=material.chapters.filter(chapter=>!used.has(chapter.id));
 return `<div class="chapter-groups-tools">${button(icon('Plus')+'创建分组','chapter.groups.edit','',{primary:true,cls:'chapter-group-create'})}
 ${groups.length?'':'<p>可按学习顺序把相关章节归为一组。</p>'}</div>
 ${markup}${unassigned.length?renderGroup({title:'未分组章节',chapters:unassigned,material,chapterId,route}):''}`;
}

export function filterChapterGroupSections(list,query){
 for(const section of list.querySelectorAll('[data-chapter-group-section]')){
  section.hidden=!!query&&!section.querySelector('[data-chapter-title]:not([hidden])');
  if(query&&!section.hidden)section.querySelector('details').open=true;
 }
}

export function chapterGroupDialog({state,material,groupId}){
 const groups=groupsFor(state,material);
 const group=groupId?groups.find(item=>item.id===groupId):null;
 if(groupId&&!group)return null;
 const originalSelected=new Set((group?.chapters||[]).map(chapter=>chapter.id));
 const alreadyAssigned=new Map();
 for(const item of groups){
  if(item.id!==groupId&&current(item,material))for(const chapter of item.chapters)alreadyAssigned.set(chapter.id,item.title);
 }
 const rows=material.chapters.map(chapter=>{
  const locked=alreadyAssigned.get(chapter.id);
  return `<label class="chapter-group-choice${locked?' unavailable':''}"><input type="checkbox" data-chapter-group-choice value="${h(chapter.id)}"${!locked&&group&&current(group,material)&&originalSelected.has(chapter.id)?' checked':''}${locked?' disabled':''}>
   <span>${h(chapter.title)}${locked?`<small>已归入 ${h(locked)}</small>`:''}</span></label>`;
 }).join('');
 const sourceUpdated=group&&!current(group,material);
 return {title:group?'调整知识分组':'创建知识分组',expectedVersion:material.version,expectedGroupVersion:group?.version,
  body:`<div class="chapter-group-dialog"><label class="field"><span>分组名称</span><input type="text" data-chapter-group-title maxlength="80" value="${h(group?.title||'')}" placeholder="例如：域名与解析"></label>
   <p class="muted">勾选归入分组的原文章节，也可以先建空分组。</p>${sourceUpdated?`<div class="notice warn"><div>原文章节已更新。${group.chapters.length?`原分组包含 ${group.chapters.map(chapter=>h(chapter.title)).join('、')}。`:''}请在当前目录重新选择。</div></div>`:''}
   <fieldset class="chapter-group-checklist"><legend>原文章节</legend>${rows}</fieldset></div>`};
}

export function readChapterGroupDialog(layer){
 return {title:layer.querySelector('[data-chapter-group-title]').value,
  chapterIds:[...layer.querySelectorAll('[data-chapter-group-choice]:checked:not(:disabled)')].map(input=>input.value)};
}
