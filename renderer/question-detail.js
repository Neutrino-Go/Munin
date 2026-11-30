import {STATUS} from './config.js';
import {scienceHtml} from './science-text.js';
import {button, empty, h, icon, nav, note, questionCode} from './ui.js';

const withReturn = (destination, route) => ({...destination, returnLocation:{...route}});
const isWritable = question => question.status !== 'archived';

function sourceReferences(state, question) {
 const refs = question.sourceRefs?.length ? question.sourceRefs : [{materialId:question.sourceId, chapterId:question.anchorId,
  materialVersion:question.sourceVersion, paragraphIndex:question.sourceParagraphIndex}];
 return refs.flatMap((ref,index) => {
  if (!ref?.materialId) return [];
  const material = state.materials.find(item => item.id === ref.materialId);
  const chapterId = ref.chapterId || material?.chapters?.[0]?.id;
  const chapter = material?.chapters?.find(item => item.id === chapterId);
  return [{ref,index,material,chapter,chapterId,key:JSON.stringify([ref.materialId, chapterId, ref.materialVersion, ref.paragraphIndex, ref.paragraphIndexes])}];
 });
}

export async function loadQuestionDetailEvidence(state, question, read) {
 if (!question) return {};
 const source = sourceReferences(state, question).find(item => item.material && item.chapterId);
 if (!source) return {};
 const {ref, material, chapterId, key} = source;
 try {
  const {section} = await read('material.read', {id:material.id, chapterId, version:ref.materialVersion});
  const paragraphs = (section?.paragraphs || []).filter(paragraph => typeof paragraph.text === 'string' && paragraph.text.trim() &&
   paragraph.role !== 'document-instruction' && !paragraph.table?.covered);
  const indexes = new Set([ref.paragraphIndex, ...(Array.isArray(ref.paragraphIndexes) ? ref.paragraphIndexes : [])].filter(Number.isSafeInteger));
  const matched = indexes.size ? paragraphs.find(paragraph => indexes.has(paragraph.index)) : paragraphs[0];
  const text = matched?.text.trim() || '';
  return {source:{key, title:section?.title, excerpt:text.length > 500 ? text.slice(0,499).trimEnd() + '…' : text,
   anchored:!!indexes.size, paragraphIndex:matched?.index}};
 } catch {
  return {source:{key, unavailable:true}};
 }
}

function sectionTitle(label, glyph) {
 return `<h2 class="question-detail-section-title">${icon(glyph)}${h(label)}</h2>`;
}

function answerBody(question) {
 if (question.type === '计算') return `<dl class="question-detail-answer-values"><dt>标准答案</dt><dd class="question-detail-answer-key">${h(question.correctNumber)} ${scienceHtml(question.unit)}</dd>
  <dt>${question.toleranceMode === 'relative' ? '相对容差' : '绝对容差'}</dt><dd>${h(question.tolerance)}${question.toleranceMode === 'relative' ? '%' : ''}</dd></dl>`;
 if (question.type === '排序') return `<p class="question-detail-text">${scienceHtml((question.correctOrder||[]).map(id => question.options?.find(item => item.id === id)?.text || '失效步骤').join(' → '))}</p>`;
 if (question.type === '名词解释') return `<dl class="question-detail-answer-values"><dt>英文全称</dt><dd class="question-detail-answer-key">${scienceHtml(question.fullName)}</dd>
  <dt>释义与评分点</dt><dd class="question-detail-text">${scienceHtml(question.rubric)}</dd></dl>`;
 if (question.type === '简答') return `<p class="question-detail-text">${scienceHtml(question.rubric)}</p>`;
 return `<p class="question-detail-text">${scienceHtml((question.correctIds||[]).map(id => question.options?.find(item => item.id === id)?.text || '失效选项').join('；'))}</p>`;
}

function statusMarkup(status) {
 const glyph = status === 'approved' ? 'CircleCheck' : status === 'archived' ? 'ArchiveBox' : ['returned','needsVerification'].includes(status) ? 'CircleAlert' : 'Clock';
 return `<span class="question-detail-status" data-status="${h(status)}">${icon(glyph)}${h(STATUS[status] || status)}</span>`;
}

function sourcePanel(sources, route, evidence) {
 if (!sources.length) return empty('此题暂未关联来源资料。');
 const missing = sources.filter(source => !source.material);
 const sourceList = sources.filter(source => source.material);
 if (!sourceList.length) return note('来源资料不存在，可编辑题目并重新关联。','warn');
 const lead = sourceList.find(source => source.chapterId);
 const content = sourceList.map(source => {
  const {ref, chapter, material, index, chapterId, key} = source;
  const synopsis = evidence?.source?.key === key ? evidence.source : null;
  const caption = synopsis?.title || chapter?.title || (chapterId ? '章节待核实' : '无可读取章节');
  const quickLabel = index ? '查看补充原文' : '查看原文';
  const open = chapterId ? nav(icon('ExternalLink')+quickLabel, withReturn({name:'reader', id:material.id, chapterId,
   version:ref.materialVersion, paragraphIndex:ref.paragraphIndex, paragraphIndexes:ref.paragraphIndexes}, route), {cls:'question-detail-source-button'}) : '';
  const preview = synopsis?.excerpt ? `<blockquote class="question-detail-excerpt">${scienceHtml(synopsis.excerpt)}</blockquote>` :
   synopsis?.unavailable ? '<p class="muted">该版本暂无可预览的索引正文。</p>' :
   synopsis ? '<p class="muted">未找到可预览的引用正文。</p>' :
   source === lead && evidence === undefined ? '<p class="muted" role="status">正在读取索引正文…</p>' : '';
  const sectionLabel = synopsis?.excerpt ? (synopsis.anchored && Number.isSafeInteger(synopsis.paragraphIndex) ? ' · 第 '+(synopsis.paragraphIndex+1)+' 段' : ' · 章节开头') : '';
  return `<section class="question-detail-evidence-item" aria-label="${h(material.name)}"><h3>${h(caption+sectionLabel)}</h3>${index?`<p class="muted question-detail-source-name">${h(material.name)}</p>`:''}${preview}${open}</section>`;
 }).join('');
 return content + (missing.length ? note('部分引用资料已不在资料库中。','warn') : '');
}

function relatedPanel(state, question, linkedTerm, nodes, route) {
 if (linkedTerm.termStudyId) return `<section class="question-detail-evidence-item"><h3>${scienceHtml(linkedTerm.term || linkedTerm.fullName || '关联词条')}${linkedTerm.term && linkedTerm.fullName ? ' · '+scienceHtml(linkedTerm.fullName) : ''}</h3>
  ${linkedTerm.rubric ? `<p class="muted question-detail-evidence-label">本题记录</p><blockquote class="question-detail-excerpt">${scienceHtml(linkedTerm.rubric)}</blockquote>` : ''}
  ${nav(icon('BookOpen')+'复习此词',withReturn({name:'terms',termId:linkedTerm.termStudyId,termSenseId:linkedTerm.termStudySenseId||''},route),{cls:'question-detail-source-button'})}</section>`;
 if (nodes.length) return nodes.map(node => `<section class="question-detail-evidence-item"><h3>${scienceHtml(node.title)}</h3>${node.conclusion ? `<p class="question-detail-text">${scienceHtml(node.conclusion)}</p>` : ''}
  ${nav(icon('Lightbulb')+'查看知识点',withReturn({name:'map',topic:node.topic,materialId:node.materialId,nodeId:node.id,view:'detail'},route),{cls:'question-detail-source-button'})}</section>`).join('');
 return `<section class="question-detail-evidence-item"><h3>${h(state.knowledge[question.topic])}</h3>${nav(icon('Network')+'查看知识点',withReturn({name:'map',topic:question.topic},route),{cls:'question-detail-source-button'})}</section>`;
}

export function renderQuestionDetail(context, question, materialHtml) {
 const {state, route, questionDetailEvidence} = context;
 const sources = sourceReferences(state, question);
 const lead = sources.find(source => source.material);
 const linkedTerm = state.questions.find(item => item.id === question.termStudyReplacementId) || question;
 const knowledgeNodeIds = new Set(question.knowledgeNodeIds || []);
 const nodes = knowledgeNodeIds.size ? state.galaxy?.nodes?.filter(node => knowledgeNodeIds.has(node.id)) || [] : [];
 const hasRelated = linkedTerm.termStudyId || nodes.length || (lead && state.knowledge[question.topic]);
 const tabs = [['origin','原文片段','FileText',sourcePanel(sources,route,questionDetailEvidence)]];
 if (hasRelated) tabs.push(['term',linkedTerm.termStudyId?'词条卡':'知识关联',linkedTerm.termStudyId?'BookOpen':'Network',relatedPanel(state,question,linkedTerm,nodes,route)]);
 const selected = tabs.some(item => item[0] === route.questionDetailTab) ? route.questionDetailTab : 'origin';
 const tabRow = tabs.length > 1 ? `<div class="question-detail-tabs" role="tablist" aria-label="关联资料">${tabs.map(([id,label,glyph]) =>
  button(icon(glyph)+label,'question.detail.tab',id,{cls:'question-detail-tab'}).replace('<button ',`<button role="tab" id="question-detail-tab-${id}" data-question-detail-tab aria-controls="question-detail-panel-${id}" aria-selected="${selected===id}" tabindex="${selected===id?0:-1}" `)).join('')}</div>` : '';
 const tabPanels = tabs.map(([id,label,,body]) => `<div class="question-detail-evidence-body" id="question-detail-panel-${id}"${tabs.length>1?` role="tabpanel" tabindex="0" aria-labelledby="question-detail-tab-${id}"`:` aria-label="${label}"`}${id!==selected?' hidden':''}>${body}</div>`).join('');
 const code = questionCode(question);
 const back = nav(icon('ArrowLeft')+'返回题库',route.returnLocation||{name:'questions'},{cls:'quiet question-detail-back'});
 const canEdit = isWritable(question);
 const approve = canEdit && question.status !== 'approved';
 const edit = canEdit ? nav(icon('Pencil')+'编辑题目',withReturn({name:'edit',id:question.id,questionEditModal:true},route),{primary:!approve}) : '';
 const approval = approve ? button(icon('CircleCheck')+'审核通过','question.approve',question.id,{primary:true}) : '';
 const more = button(icon('Ellipsis'),'question.detail.menu',question.id,{cls:'icon-button question-detail-more',aria:'更多题目操作'})
  .replace('<button ','<button aria-haspopup="menu" aria-expanded="false" title="更多题目操作" ');
 const reason = (question.status === 'returned' && question.reason) || question.reviewReason;
 const material = question.materialView ? `<section class="question-detail-section">${sectionTitle('题前材料预览','Image')}
  ${context.questionMaterialError?note(context.questionMaterialError,'warn'):materialHtml}
  ${context.questionMaterial?button(icon('ZoomIn')+'放大材料','question.material.expand','',{cls:'question-detail-source-button'}):''}</section>` : '';
 return `<section class="question-detail">${back}
  <header class="question-detail-heading"><div><h1>题目详情 <small>${h(code)}</small></h1>
   <div class="question-detail-meta">${statusMarkup(question.status)}<span>${h(question.type)}</span><span>版本 ${h(question.version)}</span>${state.knowledge[question.topic]?`<span>${h(state.knowledge[question.topic])}</span>`:''}</div></div>
   <div class="question-detail-actions">${edit}${approval}${more}</div></header>
  ${reason?note(reason,'warn'):''}<div class="question-detail-columns">
   <article class="question-detail-card"><section class="question-detail-section">${sectionTitle('题干','NotebookPen')}<p class="question-detail-stem">${scienceHtml(question.title)}</p>
    ${question.options?.length?`<ol class="question-detail-options">${question.options.map(option=>`<li>${scienceHtml(option.text)}</li>`).join('')}</ol>`:''}</section>
    ${material}<section class="question-detail-section">${sectionTitle('审核答案与评分点','CopyCheck')}${answerBody(question)}</section>
    <section class="question-detail-section">${sectionTitle('解析','Lightbulb')}${question.explanation ? `<p class="question-detail-text">${scienceHtml(question.explanation)}</p>` : '<p class="muted">尚未填写解析。</p>'}</section></article>
   <aside class="question-detail-card question-detail-doc"><header>${sectionTitle('资料与关联','BookOpen')}${lead?`<p class="muted question-detail-source-name">${h(lead.material.name)}</p>`:''}</header>
   ${tabRow}${tabPanels}</aside></div></section>`;
}
