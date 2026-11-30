import {button,composerModelPicker,h,icon} from './ui.js';

export const historyModelIcon='BrainCircuit';
const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const dayFormat=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric'});
const fullDay=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric'});
const sameDay=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();

export function groupHistory(entries,dateOf){
 const groups=new Map(),now=new Date(),yesterday=new Date(now);
 yesterday.setDate(now.getDate()-1);
 for(const entry of entries){
  const date=new Date(dateOf(entry)||'');
  const label=!Number.isFinite(+date)?'日期未记录':sameDay(date,now)?'今天':sameDay(date,yesterday)?'昨天':
   (date.getFullYear()===now.getFullYear()?dayFormat:fullDay).format(date);
  if(!groups.has(label))groups.set(label,[]);
  groups.get(label).push(entry);
 }
 return groups;
}

export function historyTime(value,full=false){
 const date=new Date(value||'');
 if(!Number.isFinite(+date))return '';
 return (full?fullDay.format(date)+' ':'')+clock.format(date);
}

export function historyTabId(prefix,scope){return prefix+'-tab-'+scope;}

export function nextHistoryTab(key,scope){
 if(key==='Home')return 'history';
 if(key==='End')return 'archived';
 if(key==='ArrowLeft'||key==='ArrowRight')return scope==='history'?'archived':'history';
 return '';
}

export function historyTabs(prefix,archived,count,action){
 const tabs=[['history','历史对话'],['archived','已归档']].map(([scope,label])=>{
  const selected=archived===(scope==='archived');
  return '<button type="button" id="'+historyTabId(prefix,scope)+'" class="assistant-history-tab" role="tab" aria-selected="'+
   selected+'" tabindex="'+(selected?0:-1)+'" aria-controls="'+prefix+'-results" data-action="'+action+'" data-value="'+scope+'">'+label+
   (scope==='archived'?'<span class="assistant-history-count">'+count+'</span>':'')+'</button>';
 }).join('');
 return '<div class="assistant-history-tabs" role="tablist" aria-label="对话范围">'+tabs+'</div>';
}

export function historyTools({query,inputKey,value,options,modelKey,clearAction}){
 const filter=composerModelPicker({key:modelKey,value,options,iconOnly:true,fallback:historyModelIcon,
  pickerLabel:'筛选模型',closeOnSelect:true});
 const clear=button(icon('X'),clearAction,'',{aria:'清空搜索',cls:'assistant-message-action assistant-history-clear'})
  .replace('<button ','<button '+(query?'':'hidden '));
 return '<div class="assistant-history-tools"><div class="assistant-history-search" role="search">'+icon('Search')+
  '<input type="search" data-field="'+inputKey+'" value="'+h(query)+'" aria-label="搜索对话" placeholder="搜索对话" maxlength="100">'+clear+
  '</div><div class="assistant-history-model-filter">'+filter+'</div></div>';
}
