// These are display aliases. Source titles and source references stay untouched.
const aliases=new Map([
 ['需求约束与工艺选型','需求与选型'],
 ['CVD 与等离子体成膜','CVD成膜'],
 ['FCVD 填充、转化与固化','FCVD填充'],
 ['ALD 反应、循环与选择性','ALD反应'],
 ['前驱体化学与材料机制','前驱体与材料'],
 ['膜层量测与光学表征','膜层量测'],
 ['栅介质、界面与可靠性','界面与可靠性'],
 ['参考与术语查阅','查阅资料'],
 ['量测方法与工具选型','量测工具选型'],
 ['误差、采样与系统能力','误差与采样'],
 ['介质薄膜的八类角色与五大约束','薄膜角色与约束'],
 ['各工艺对比总表的关键结论','沉积工艺比较'],
 ['栅介质堆栈的材料与核心诉求','栅介质材料与诉求'],
 ['ALD 自限生长与选择性','ALD自限与选择性'],
 ['材料、前驱体与供给','材料与前驱体供给'],
 ['膜质评价、量测与闭环','膜质与量测闭环'],
 ['栅介质电学与界面缺陷','栅介质与界面缺陷'],
]);
const text=value=>String(value??'').replace(/\s+/g,' ').trim();
const valid=value=>typeof value==='string'&&value.trim()&&Array.from(value.trim()).length<=32&&!/[\r\n<>\x00-\x1f]/.test(value);
export function treeLabel(value,kind='node'){
 const record=value&&typeof value==='object'?value:null,original=text(record?.title??value);
 if(record?.manualTitle)return original;
 const preferred=record&&(record.displayTitle||record.shortTitle);
 if(valid(preferred))return preferred.trim();
 if(kind==='field'||kind==='subject'||kind==='topic')return original;
 return aliases.get(original)||original;
}

export function moduleTreeLabel(nodes,group){
 if(nodes?.some(n=>n.group===group&&n.manualGroupTitle))return text(group);
 // The backend snapshot exposes only aliases whose source-title binding is valid.
 const labels=new Set((nodes||[]).filter(n=>n.group===group&&valid(n.moduleDisplayTitle)).map(n=>n.moduleDisplayTitle.trim()));
 if(labels.size===1)return [...labels][0];
 // Conflicting semantic aliases must not silently pick an arbitrary node's name.
 return labels.size>1?text(group):treeLabel(group,'module');
}
