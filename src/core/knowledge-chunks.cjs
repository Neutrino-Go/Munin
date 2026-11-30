'use strict';
// A table is an evidence unit. Counting each cell as a paragraph must not cut it apart.
function chunks(paragraphs,{targetCharacters=6000,maxParagraphs=600}={}){
 const units=[];for(let i=0;i<paragraphs.length;){const first=paragraphs[i],unit=[first];i++;while(i<paragraphs.length&&first.table&&paragraphs[i].chapterId===first.chapterId&&paragraphs[i].table?.id===first.table.id)unit.push(paragraphs[i++]);const size=unit.reduce((n,p)=>n+p.text.length,0);if(size>60000)require('./domain.cjs').fail('LIMIT','单个表格超过60000字，请拆分表格后更新索引；未截断证据');units.push({paragraphs:unit,size});}
 const out=[];let block=[],size=0;for(const u of units){if(block.length&&(size+u.size>targetCharacters||block.length+u.paragraphs.length>maxParagraphs)){out.push(block);block=[];size=0;}block.push(...u.paragraphs);size+=u.size;}if(block.length)out.push(block);return out;
}
module.exports={chunks,VERSION:'semantic-source-chunks-v1'};
