'use strict';
const D=require('./domain.cjs');
const rule='为每个知识卡片和学习模块分别提供可选displayTitle显示简称，完整title必须保留，不能用简称覆盖。简称通常2–12个汉字，合理英文或中英混排最长24个字符。先理解学习目标，再写可辨认的名词短语；保留关键术语、适用条件、因果方向和比较对象，不能机械截断、只留泛称、混淆不同概念或把有条件结论改成普遍结论。例：“介质薄膜的八类角色与五大约束”可简称“薄膜角色与约束”；“各工艺对比总表的关键结论”可简称“沉积工艺比较”。不能安全缩短时保留核心术语，不强行丢掉前提。简称仍须人工核对。';
const valid=value=>typeof value==='string'&&Array.from(value.trim()).length>=2&&Array.from(value.trim()).length<=24&&!/[\x00-\x1f<>]/.test(value);
function metadata(value,title,{allowClear=false}={}){
 if(value===undefined||allowClear&&value==='')return {};
 if(!valid(value))D.fail('MODEL_SCHEMA','显示简称需为2–24个字符，不能含换行或页面标记');
 return {displayTitle:value.trim(),displayTitleFor:D.hash(title)};
}
function visible(record){return record&&valid(record.displayTitle)&&record.displayTitleFor===D.hash(record.title)?{displayTitle:record.displayTitle,displayTitleFor:record.displayTitleFor}:{};}
function project(record){const {displayTitle,displayTitleFor,...rest}=record;return {...rest,...visible(record)};}
module.exports={rule,valid,metadata,visible,project};
