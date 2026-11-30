import {h} from './ui.js';
import {scienceHtml,scientificRuns} from './science-text.js';
export function figureHtml(figure){return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(figure.src||'')?'<figure class="document-figure"><button type="button" data-action="figure.open" data-caption="'+h(figure.caption||'原文插图')+'" aria-label="放大'+h(figure.caption||'原文插图')+'"><img src="'+h(figure.src)+'" alt="'+h(figure.caption||'原文插图')+'" loading="lazy"></button><figcaption>'+scienceHtml(figure.caption||'原文插图')+'</figcaption></figure>':'';}
export function documentBlocks(section,matched,query='',paragraphTools){
 const ps=section?.paragraphs||[],done=new Set();let html='';
 const captions=new Set(ps.flatMap(p=>p.figures||[]).map(f=>f.caption?.trim()));
 const selected=new Set(Array.isArray(matched)?matched:[matched]);
 const paragraph=p=>{if(!p.figures?.length&&captions.has(p.text?.trim()))return '<span id="paragraph-'+p.index+'"></span>';const inner=p.runs?.length?scientificRuns(p.runs,query):scienceHtml(p.displayText||p.text,query),cls=(selected.has(p.index)?' matched':'')+(p.preformatted?' document-preformatted':''),body='<'+(p.preformatted?'pre':'p')+' id="paragraph-'+p.index+'" class="'+cls.trim()+'">'+inner+'</'+(p.preformatted?'pre':'p')+'>';
  const tools=paragraphTools&&!p.table&&p.role!=='document-instruction'&&(p.displayText||p.text||'').trim()?paragraphTools(p):'';
  const content=p.role==='document-instruction'?'<details class="document-instruction"><summary>原文件操作说明（仅适用于Word）</summary>'+body+'</details>':tools?'<div class="manual-source-mark">'+body+tools+'</div>':body;
  return content+(p.figures||[]).map(figureHtml).join('');};
 for(const p of ps){if(!p.table){html+=paragraph(p);continue;}const id=p.table.table;if(done.has(id))continue;done.add(id);const tableParas=ps.filter(x=>x.table?.table===id),rows=new Map();for(const item of tableParas){const m=item.table,key=m.row+':'+m.col;let row=rows.get(m.row);if(!row)rows.set(m.row,row=new Map());if(!row.has(key))row.set(key,{meta:m,ps:[]});row.get(key).ps.push(item);}
  for(const cells of rows.values())for(const cell of cells.values())if(cell.meta.covered){for(const targets of rows.values())for(const origin of targets.values())if(origin.ps.some(p=>p.index===cell.meta.origin))origin.ps.push(...cell.ps);}
  html+='<div class="document-table-wrap"><table class="document-table"><tbody>'+[...rows.values()].map(cells=>'<tr>'+[...cells.values()].map(cell=>{const m=cell.meta;if(m.covered)return '';const tag=m.header?'th':'td';return '<'+tag+' colspan="'+Math.min(64,Number(m.colSpan)||1)+'" rowspan="'+Math.min(100,Number(m.rowSpan)||1)+'">'+cell.ps.map(paragraph).join('')+'</'+tag+'>';}).join('')+'</tr>').join('')+'</tbody></table></div>';
 }
 return html;
}
