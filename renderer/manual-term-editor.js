import {combo,dialogValue,field,h,icon,toast} from './ui.js';

export function openManualTermEditor({showDialog,rpc,term,source,topic,topics={},onSaved}){
 const editing=term?.manual===true;
 const linkedSource=source||term?.manualSource;
 const displaySource=source?.label||term?.source?.label||'';
 const quote=String(source?.quote||'').trim();
 const acronym=/^[A-Z][A-Z0-9-]{1,20}(?=\s|\W|$)/u.exec(quote)?.[0]||'';
 const available=Object.entries(topics).map(([value,label])=>({value,label}));
 let selectedTopic=term?.studyTopic||topic||'';
 if(!Object.hasOwn(topics,selectedTopic))selectedTopic='';
 let saved;
 return showDialog({
  title:editing?'编辑词条':'制作词条',
  confirm:'保存词条',
  body:field('词条名称','manual-term-name',term?.term||source?.suggestedTerm||acronym,{attrs:'required maxlength="100" placeholder="例如：DNS"'})+
   `<div class="field-grid manual-term-full-names">
    ${field('英文全称（选填）','manual-term-full',term?.fullName||'',{attrs:'maxlength="200" placeholder="例如：Domain Name System"'})}
    ${field('中文全称（选填）','manual-term-zh-full',term?.zhFullName||'',{attrs:'maxlength="200" placeholder="例如：域名系统"'})}</div>`+
   field('释义','manual-term-meaning',term?.meaning||'',{area:true,attrs:'required maxlength="5000" placeholder="写下含义、用途或适用情境"'})+
   (available.length?combo('知识主题','manual-term-topic',selectedTopic,[{value:'',label:'暂不归类'},...available],{onChange:(_key,value)=>{selectedTopic=value;}}):'')+
   (linkedSource?`<div class="manual-term-reference">${icon('Link')}<div><strong>${h(displaySource||'原文关联')}</strong>${quote?`<p>${h(quote.slice(0,320))}${quote.length>320?'…':''}</p>`:''}${term?.sourceStale?'<p>这条词条关联的是较早的原文版本。</p>':''}</div></div>`:'')+
   (linkedSource&&editing?'<label class="check"><input type="checkbox" data-field="manual-term-source" checked>保留原文关联</label>':'')+
   `<label class="check"><input type="checkbox" data-field="manual-term-review"${term?.reviewEnabled?' checked':''}>加入词卡复习</label>`,
  onConfirm:async layer=>{
   const name=dialogValue(layer,'manual-term-name').trim();
   const meaning=dialogValue(layer,'manual-term-meaning').trim();
   if(!name||!meaning){toast('请填写词条名称和释义。',true);return false;}
   const keepSource=layer.querySelector('[data-field="manual-term-source"]')?.checked!==false;
   saved=await rpc('terms.manual.save',{
    ...(editing&&{id:term.id,expectedVersion:term.version}),
    term:name,meaning,fullName:dialogValue(layer,'manual-term-full').trim(),zhFullName:dialogValue(layer,'manual-term-zh-full').trim(),topic:selectedTopic,
    review:layer.querySelector('[data-field="manual-term-review"]').checked,
    ...(keepSource&&source?{source}:!keepSource?{source:null}:{})
   });
   return true;
  },
  onClose:()=>{
   if(!saved)return;
   toast('词条已保存。');
   Promise.resolve().then(()=>onSaved?.(saved)).catch(error=>toast(error.message,true));
  }
 });
}
