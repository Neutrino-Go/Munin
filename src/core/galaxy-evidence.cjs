'use strict';
// Select actual cited paragraphs, never invented summaries or uncited neighbours.
const VERSION='semantic-evidence-v1';
function tokens(value){const text=String(value||'').toLowerCase(),out=new Set(text.match(/[a-z][a-z0-9_+-]{1,}/g)||[]);for(const run of text.match(/[\u3400-\u9fff]+/g)||[])for(let i=0;i<run.length-1;i++)out.add(run.slice(i,i+2));return out;}
function select(card,resolve,limit=4){
 const weights=new Map();for(const [text,weight]of [[card.title,3],[card.conclusion,3],[(card.details||[]).join(' '),2],[card.caution,1]])for(const token of tokens(text))weights.set(token,Math.max(weight,weights.get(token)||0));
 const seen=new Set(),candidates=[];for(const ref of card.references||[]){const key=ref.chapterId+':'+ref.paragraphIndex;if(seen.has(key))continue;seen.add(key);const section=resolve(ref.chapterId),paragraph=section?.paragraphs.find(p=>p.index===ref.paragraphIndex),text=String(paragraph?.text||'').trim();if(!text)continue;
  // A chapter title or a column label alone cannot support a semantic edge.
  if(text===String(section.title||'').trim()||paragraph.table?.header||/^[\s─━│┃┌┐└┘╲╱→←↑↓+\-_=]+$/.test(text))continue;
  const matched=[...weights.keys()].filter(t=>text.toLowerCase().includes(t));candidates.push({ref,paragraph,matched,base:Math.min(text.length,160)/160});
 }
 const chosen=[],covered=new Set();while(chosen.length<limit&&candidates.length){for(const c of candidates)c.score=c.base+c.matched.reduce((n,t)=>n+(weights.get(t)||0)*(covered.has(t)?.12:1),0);candidates.sort((a,b)=>b.score-a.score||a.ref.paragraphIndex-b.ref.paragraphIndex);const next=candidates.shift();if(next.score<=1&&chosen.length)break;chosen.push(next);for(const t of next.matched)covered.add(t);}
 return chosen.map(c=>({ref:c.ref,paragraph:c.paragraph}));
}
module.exports={VERSION,select};
