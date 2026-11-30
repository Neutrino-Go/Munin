import {button, h, heading, icon, nav, note} from './ui.js';

const currentJobs=(state,material)=>state.jobs.filter(job=>job.kind==='materialOrganization'&&job.materialId===material.id&&job.materialVersion===material.version&&job.sourceHash===material.hash&&job.topic===material.topic);

export function organizationBanner({word=false}={}){
 const manual=button(icon('Pencil')+'手动整理',word?'word.organizer.start':'chapter.groups.edit','',{primary:true});
 const ai=button(icon('Lightbulb')+'AI辅助整理','material.organize.configure');
 return `<section class="material-organize-bar" aria-label="整理资料"><div class="material-organize-intro"><span class="material-organize-mark">${icon('Layers')}</span><div><strong>整理这份资料</strong><p>${word?'拖选原文逐层归类，或使用 AI 生成整理建议。':'创建章节分组，或配置文本 API 生成整理建议。'}</p></div></div>
  <div class="material-organize-controls">${manual}${ai}</div></section>`;
}

export function organizationConnectionActions({state,route,extractionEnabled}){
 const origin=route.materialOrganizationOrigin&&route.returnLocation;
 if(origin?.name!=='material')return '';
 const material=state.materials.find(item=>item.id===origin.id);
 if(!material)return '';
 const latest=currentJobs(state,material).at(-1);
 const analysisReady=!!state.assistantModel?.requestConnections?.length;
 const hasTextSetup=state.connections?.some(item=>item.hasCredential||item.provider==='本地模型');
 const description=!analysisReady?
  (hasTextSetup?'请先测试文本连接。':'请先添加并测试文本 API。'):
  (!extractionEnabled?'请先开启上方的「知识提取」。':'可按当前章节或整份资料生成建议，再逐项审核。');
 const generate=analysisReady&&extractionEnabled?button(icon('Lightbulb')+'生成整理建议','material.organize.request',material.id,{primary:true}):'';
 const review=latest?nav(icon('CopyCheck')+'查看已有建议',{name:'materialOrganization',materialId:material.id,analysisKey:latest.analysisKey,returnLocation:origin}):'';
 return `<div class="material-organize-connection">${icon('Lightbulb')}<div>
  <strong>为「${h(material.name)}」生成整理建议</strong>
  <p class="muted">${description}</p>
  ${generate||review?`<div class="material-organize-controls">${generate}${review}</div>`:''}
 </div></div>`;
}

export function materialOrganizationView({route,state}){
 const material=state.materials.find(item=>item.id===route.materialId);
 const back=nav(icon('ArrowLeft')+'返回资料',route.returnLocation||{name:'material',id:route.materialId},{cls:'quiet'});
 if(!material)return heading('审核整理建议')+back+note('资料已不可用。','warn');
 const jobs=currentJobs(state,material).filter(job=>job.analysisKey===route.analysisKey);
 if(!jobs.length)return heading('审核整理建议',material.name)+back+note('建议对应的索引已变化，或任务已不可用。','warn');
 const pending=jobs.some(job=>['queued','running'].includes(job.status));
 const completed=jobs.filter(job=>job.status==='succeeded');
 const failed=jobs.filter(job=>!['queued','running','succeeded'].includes(job.status));
 const suggestions=completed.flatMap(job=>(job.result?.suggestions||[]).map(item=>({...item,adopted:job.adoptedSuggestionIds?.includes(item.id)})));
 const labels={group:'分组',point:'知识点',term:'词条'};
 const glyph={group:'Layers',point:'Network',term:'BookOpen'};
 const sectionTitle=id=>material.chapters.find(item=>item.id===id)?.title||'原文章节';
 const selected=new Set(route.organizeSelected||[]);
 const rows=Object.keys(labels).map(type=>{
  const entries=suggestions.filter(item=>item.type===type);
  if(!entries.length)return '';
  return `<section class="material-suggestion-list"><h3>${icon(glyph[type])}${labels[type]}建议</h3>${entries.map(item=>{
   const source=item.chapterId?button(icon('Link')+h(sectionTitle(item.chapterId))+' · 第 '+(item.paragraphIndex+1)+' 段',
    'material.organize.source',{chapterId:item.chapterId,paragraphIndex:item.paragraphIndex},{cls:'quiet material-suggestion-source'}):'';
   const detail=item.type==='group'?item.chapterIds.map(sectionTitle).join('、'):item.conclusion||[item.fullName,item.zhFullName,item.meaning].filter(Boolean).join(' · ');
   return `<div class="material-suggestion-row"><label class="check"><input type="checkbox" data-organize-suggestion="${h(item.id)}"${item.adopted?' checked disabled':selected.has(item.id)?' checked':''}><span><strong>${h(item.title)}</strong><small>${h(detail)}</small></span></label>${item.adopted?'<small class="material-suggestion-used">已处理</small>':source}</div>`;
  }).join('')}</section>`;
 }).join('');
 const scope=jobs[0].scope==='chapter'?sectionTitle(jobs[0].chapterId):'整份资料';
 const summary=`${h(scope)} · ${completed.length} / ${jobs.length} 块完成${pending?' · 正在分析':''}`;
 const statusLabels={failed:'失败',blocked:'待处理',cancelled:'已取消',interrupted:'处理中断',uncertain:'状态待确认',needsReview:'结果待核对'};
 const failures=failed.map(job=>`<div class="material-suggestion-job"><span>${h(statusLabels[job.status]||job.status)} · ${h(job.error?.message||'此分析块未完成')}</span>${nav('查看任务',{name:'job',id:job.id,returnLocation:route},{cls:'quiet'})}</div>`).join('');
 return `<div class="material-organization-review">${back}${heading('审核整理建议',material.name)}<div class="card"><p class="muted">${summary}</p><p class="muted">勾选要纳入的项目。已手动整理的章节保留在原分组。</p>${failures}${rows||note(pending?'正在等待文本 API 返回建议。':'还没有可采用的建议。')}
  ${suggestions.some(item=>!item.adopted)?`<div class="form-footer">${button('纳入所选','material.organize.adopt',route.analysisKey,{primary:true,disabled:!selected.size})}</div>`:''}</div></div>`;
}
