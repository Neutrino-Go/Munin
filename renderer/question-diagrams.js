import {h} from './ui.js';
const box=(x,y,w,t,fill='#f3f0ff')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="56" rx="9" fill="'+fill+'" stroke="#b6a9e8"/><text x="'+(x+w/2)+'" y="'+(y+33)+'" text-anchor="middle">'+h(t)+'</text>';
export function questionDiagramHtml(m){
 if(m?.kind!=='diagram')return '';
 let body='';
 if(m.diagramId==='anneal-effects'){
  body=box(225,16,270,'加热（能量）＋保温（时间）')+'<path d="M360 72V96H115V120M360 96V120M360 96H605V120" fill="none" stroke="#9788c0" stroke-width="2"/>';
  const names=m.revealed?['原子互扩散','键重组／缩合','缺陷运动']:['A · 补全微观过程','B · 补全微观过程','C · 补全微观过程'];
  const ends=['合金化','致密化','应力释放'];
  for(let i=0;i<3;i++)body+=box(10+i*245,120,210,names[i])+'<path d="M'+(115+i*245)+' 176V200" stroke="#9788c0" stroke-width="2"/>'+box(10+i*245,200,210,ends[i]);
 }else if(m.diagramId==='gate-stack'){
  const rows=[['金属栅 · W / TiN / TiAlC','#dce2ec'],['偶极层 · La₂O₃ / Al₂O₃','#e4ddfb'],['High-κ · HfO₂','#d6edf3'],['界面层 · SiOₓ'+(m.revealed?' · 本例约0.5 nm':''),'#f5e3c7'],['Si 沟道','#dbe8d9']];
  body=rows.map(([t,c],i)=>box(140,12+i*54,440,t,c)).join('');
 }else return '';
 return '<figure class="question-source-diagram"><svg viewBox="0 0 720 292" role="img" aria-label="'+h(m.diagramId==='anneal-effects'?'热处理分为A合金化、B致密化、C应力释放三条分支，待补充微观过程':'金属栅、偶极层、高κ层、SiOx界面层、Si沟道的层序')+'"><g fill="#28334c" font-family="Microsoft YaHei, sans-serif" font-size="17">'+body+'</g></svg><figcaption>'+h(m.revealed?'重绘示意图；下方保留当前Word原始段落。':'待考机制、数值解释与结论已隐藏；请结合所学作答。')+'</figcaption></figure>';
}
