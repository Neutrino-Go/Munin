'use strict';
const {extractDocument}=require('../adapters/document-service.cjs'),D=require('./domain.cjs');
const RICH_VERSION=3;
// Refresh all current chapters together so readers and local retrieval share the
// same OMML-aware text. Existing chapter IDs remain valid navigation anchors.
async function refresh(service,material){
 if(material.extension!=='docx'||!material.filePath||material.needsRebind)return false;
 const sections=material.chapters.map(ch=>service.store.getSection(material.id,material.version,ch.id));if(sections.length&&sections.every(section=>section?.richVersion===RICH_VERSION))return false;
 service.structuredDocuments=service.structuredDocuments||new Map();const key=material.id+':'+material.hash+':rich-v'+RICH_VERSION;let document=service.structuredDocuments.get(key);
 if(!document){try{document=await extractDocument(material.filePath);}catch{return false;}if(document.hash!==material.hash)return false;service.structuredDocuments.clear();service.structuredDocuments.set(key,document);}
 if(document.hash!==material.hash)return false;
 const paragraphs=document.chapters.flatMap(ch=>ch.paragraphs).sort((a,b)=>a.index-b.index),starts=material.chapters.map((ch,i)=>{const index=/^chapter-(\d+)$/.exec(ch.id)?.[1];return index===undefined?sections[i]?.paragraphs?.[0]?.index:Number(index);}),updated=[];
 for(let i=0;i<sections.length;i++){const section=sections[i];if(!section||section.richVersion===RICH_VERSION)continue;const rich=document.chapters.find(ch=>ch.id===section.id),ordered=starts.every((start,n)=>Number.isSafeInteger(start)&&(n===0||start>starts[n-1])),body=ordered?paragraphs.filter(p=>(i===0||p.index>=starts[i])&&(i===sections.length-1||p.index<starts[i+1])):rich?.paragraphs;if(body)updated.push({...section,paragraphs:body,richVersion:RICH_VERSION});}
 if(updated.length)service.store.putSections(material.id,material.version,updated);return !!updated.length;
}
async function read(service,input){const row=service.store.db?.prepare("SELECT json FROM entities WHERE collection='materials' AND id=?").get(input.id),material=row?JSON.parse(row.json):service.find(service.read(),'materials',input.id,'资料'),version=input.version||material.version;if(!material.chapters.some(c=>c.id===input.chapterId)&&version===material.version)D.fail('NOT_FOUND','资料章节不存在');let section=service.store.getSection(material.id,version,input.chapterId);if(!section)D.fail('NO_CONTENT','当前资料版本没有已提取正文，请重新绑定并更新索引。');
 if(version===material.version){await refresh(service,material);section=service.store.getSection(material.id,version,input.chapterId)||section;}
 return {section,materialId:material.id,version};
}
module.exports={RICH_VERSION,refresh,read};
