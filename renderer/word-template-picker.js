import {h, showDialog} from './ui.js';

const templates = [
  ['01', '清朗笔记', '左对齐单栏，适合日常笔记。'],
  ['02', '宋体讲义', '居中书名，宋体正文与首行缩进。'],
  ['03', '工程手册', '编号步骤与紧凑说明。'],
  ['04', '图解教程', '突出主图、图注和分步说明。'],
  ['05', '研读报告', '摘要开篇，适合记录依据与结论。'],
  ['06', '课堂讲义', '突出课节标题和复习要点。'],
  ['07', '双栏札记', '通栏标题，正文使用 Word 双栏。'],
  ['08', '档案索引', '版式规整，便于登记和查阅。'],
  ['09', '留白纪要', '较大字号与较窄版心。'],
  ['10', '编辑简报', '右对齐版头，适合短段落。'],
].map(([id, name, caption]) => ({id, name, caption}));

export const wordTemplateName = id => templates.find(template=>template.id===id)?.name||'';

export function showWordTemplatePicker({templateId,onSelect,onClose}) {
  const current=wordTemplateName(templateId)?templateId:templates[0].id;
  const layer=showDialog({
    title:'选择 Word 模板',
    wide:true,
    body:`<fieldset class="kw-word-templates"><legend class="kw-sr-only">Word 模板</legend>
      ${templates.map(template=>`<label class="kw-word-template" title="${h(template.caption)}">
        <input type="radio" name="kw-word-template" value="${template.id}" aria-label="${h(template.name)}" ${current===template.id?'checked':''}>
        <img src="assets/word-templates/${template.id}.webp" alt="" width="580" height="820" decoding="async"><span>${h(template.name)}</span>
      </label>`).join('')}
    </fieldset>`,
    confirm:'使用此模板',
    onClose,
    onConfirm:panel=>{
      const choice=panel.querySelector('input[name="kw-word-template"]:checked')?.value;
      if(choice)onSelect(choice);
      return true;
    },
  });
  layer.querySelector('input[name="kw-word-template"]:checked')?.focus();
}
