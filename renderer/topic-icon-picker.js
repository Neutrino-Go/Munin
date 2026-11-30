import {h,icon,openIconPicker} from './ui.js';
import {iconLibrary,topicIcon,topicAsset} from './topic-icons.js';
import {activeIconImage} from './asset-ref.js';
export function topicIdentity(state,topic,name=''){
 return `<div class="topic-identity"><button type="button" class="topic-icon-trigger" data-topic-icon aria-label="更换主题图标" aria-haspopup="dialog" aria-expanded="false"><span data-topic-icon-preview>${topic?topicIcon(state,topic):icon('TopicGeneric')}</span><span class="topic-icon-edit">${icon('Pencil')}</span></button><label class="field"><span>主题名称</span><input data-field="topic-name" maxlength="60" placeholder="例如：英语词汇与表达" value="${h(name)}"></label></div><p class="muted topic-icon-next" data-topic-icon-next role="status" hidden></p>`;
}
export function openTopicIconPicker(button,{state,topic,selected,onChoose,onCustom}){
 const image=topic&&activeIconImage(state,'topic:'+topic);
 const current=image?null:topic?topicAsset(state,topic):'TopicGeneric',items=iconLibrary(state);
 if(current===null)items.unshift({asset:'__current',label:'当前专属'});
 return openIconPicker(button,items,selected||current||'__current',{renderIcon:item=>item.asset==='__current'?topicIcon(state,topic):icon(item.asset),customHint:'描述想要的图标，生成后可预览并采用。',onChoose:asset=>onChoose(asset==='__current'?undefined:asset),onCustom});
}
export function mountTopicIcon(layer,{state,topic,initialAsset,onChoose,onCustom}){
 const result={asset:initialAsset,customize:false},button=layer.querySelector('[data-topic-icon]'),preview=layer.querySelector('[data-topic-icon-preview]'),footer=layer.querySelector('[data-dialog=confirm]'),label=footer.textContent,next=layer.querySelector('[data-topic-icon-next]');
 if(result.asset)preview.innerHTML=icon(result.asset);
 button.addEventListener('click',()=>openTopicIconPicker(button,{state,topic,selected:result.asset,onChoose:asset=>{result.asset=asset;result.customize=false;preview.innerHTML=asset===undefined?topicIcon(state,topic):icon(asset);footer.textContent=label;next.hidden=true;onChoose?.(asset);},onCustom:()=>{
  if(onCustom)return onCustom();
  // A new topic needs an ID before its custom workspace can be opened.
  result.customize=true;footer.textContent=topic?'保存并前往定制':'创建并前往定制';next.textContent='保存主题后，可继续描述并生成图标。';next.hidden=false;footer.focus();
 }}));return result;
}
