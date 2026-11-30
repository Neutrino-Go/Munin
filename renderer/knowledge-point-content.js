import {scienceHtml} from './science-text.js';
import {chatRichHtml} from './chat-rich-text.js';

const plain = text => scienceHtml(text).replace(/\r?\n/g, '<br>');

export function knowledgeTextSections(point, {sourceLink, showEmptyDetails=false}={}) {
 const {conclusion, body, details=[], caution, sourceDetails=[], sourceCautions=[]}=point;
 const conditions=[...new Set([...sourceDetails,...sourceCautions])];
 return (conclusion?'<h2>核心结论</h2><p class="galaxy-conclusion">'+plain(conclusion)+'</p>':'')+
  (body?.trim()?'<section class="knowledge-point-body"><h2>正文</h2>'+chatRichHtml(body,{filterCitations:false,sourceLink})+'</section>':'')+
  (details.length||showEmptyDetails?'<h2>理解要点</h2><ol>'+details.map(item=>'<li>'+plain(item)+'</li>').join('')+'</ol>':'')+
  (caution?'<h2>易混淆点</h2><p>'+plain(caution)+'</p>':'')+
  (conditions.length?'<details class="knowledge-conditions"><summary>补充条件与细节</summary><ul>'+
   conditions.map(item=>'<li>'+plain(item)+'</li>').join('')+'</ul></details>':'');
}
