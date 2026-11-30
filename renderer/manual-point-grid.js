import {openActionMenu} from './ui.js';
import {gridClipboardText,parseGridClipboard} from './manual-point-grid-clipboard.js';
import {pointTableLimits} from './manual-point-table-ui.js';

const address=input=>({
 index:Number(input.dataset.tableBlock),row:Number(input.dataset.row),column:Number(input.dataset.column)
});
const contains=(range,{index,row,column})=>range?.index===index&&row>=range.top&&row<=range.bottom&&column>=range.left&&column<=range.right;
const bounds=(first,last=first)=>({index:first.index,top:Math.min(first.row,last.row),bottom:Math.max(first.row,last.row),
 left:Math.min(first.column,last.column),right:Math.max(first.column,last.column)});
const multi=range=>!!range&&(range.top!==range.bottom||range.left!==range.right);

export function mountPointGrid(root,{edit,paste,pasteTable,read,toast,writeClipboard}){
 let anchor=null,active=null,drag=null,keepFocus=false;
 const cells=()=>root.querySelectorAll('[data-point-cell]');
 const inputAt=target=>target?.closest?.('th,td')?.querySelector('[data-point-cell]');
 function update(a,b=a){
  anchor=a;
  active=a?bounds(a,b):null;
  for(const input of cells()){
   const selected=contains(active,address(input)),cell=input.parentElement;
   cell.classList.toggle('is-range-selected',selected);
   cell.setAttribute('aria-selected',String(selected));
  }
 }
 function focus(input){
  keepFocus=true;
  try{input.focus({preventScroll:true});}finally{keepFocus=false;}
 }
 function showRange(range){
  update({index:range.index,row:range.top,column:range.left},{index:range.index,row:range.bottom,column:range.right});
 }
 root.addEventListener('focusin',event=>{
  if(keepFocus)return;
  const input=event.target.closest?.('[data-point-cell]');
  if(input)update(address(input));
  else if(active)update(null);
 });
 root.addEventListener('pointerdown',event=>{
  const input=inputAt(event.target);
  if(!input){if(active)update(null);return;}
  if(event.button===2){event.preventDefault();return;}
  if(event.button!==0||event.pointerType==='touch')return;
  const here=address(input);
  if(event.shiftKey&&anchor?.index===here.index){
   event.preventDefault();focus(input);update(anchor,here);return;
  }
  update(here);
  drag={id:event.pointerId,input,start:here,expanded:false};
 });
 root.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId||!(event.buttons&1))return;
  const target=document.elementFromPoint(event.clientX,event.clientY),input=inputAt(target);
  if(!input||!root.contains(input))return;
  const here=address(input);
  if(here.index!==drag.start.index)return;
  const range=bounds(drag.start,here);
  if(!drag.expanded&&!multi(range))return;
  if(!drag.expanded){
   drag.expanded=true;
   drag.input.setPointerCapture?.(event.pointerId);
   drag.input.setSelectionRange?.(0,0);
  }
  event.preventDefault();
  update(drag.start,here);
 });
 function endDrag(event){
  if(!drag||drag.id!==event.pointerId)return;
  const {input,expanded}=drag;drag=null;
  if(expanded&&input.isConnected){
   event.preventDefault();focus(input);input.setSelectionRange?.(0,0);
  }
 }
 root.addEventListener('pointerup',endDrag);
 root.addEventListener('pointercancel',endDrag);
 root.addEventListener('lostpointercapture',endDrag);

 function openMenu(input,point){
  const here=address(input);
  if(!contains(active,here))update(here);
  focus(input);
  const range={...active},block=input.closest('[data-point-table-block]');
  const rows=block.querySelectorAll('tr').length,columns=block.querySelectorAll('thead th').length;
  const selectedRows=range.bottom-range.top+1,selectedColumns=range.right-range.left+1;
  const rowText=selectedRows===1?'一行':' '+selectedRows+' 行',columnText=selectedColumns===1?'一列':' '+selectedColumns+' 列';
  const commands=[
   {command:'copy',label:'复制',icon:'Copy'},
   {command:'paste',label:'粘贴',icon:'FileText'},
   {command:'clear',label:'清除选中内容',icon:'X'},
   {command:'row-above',label:'在上方插入'+rowText,icon:'Plus',disabled:rows+selectedRows>pointTableLimits.rows},
   {command:'row-below',label:'在下方插入'+rowText,icon:'Plus',disabled:rows+selectedRows>pointTableLimits.rows},
   {command:'column-before',label:'在左侧插入'+columnText,icon:'Plus',disabled:columns+selectedColumns>pointTableLimits.columns},
   {command:'column-after',label:'在右侧插入'+columnText,icon:'Plus',disabled:columns+selectedColumns>pointTableLimits.columns},
   {command:'row-remove',label:selectedRows===1?'删除当前行':'删除选中行',icon:'Trash2',disabled:rows<=selectedRows},
   {command:'column-remove',label:selectedColumns===1?'删除当前列':'删除选中列',icon:'Trash2',disabled:columns<=selectedColumns},
   {command:'remove',label:'删除表格',icon:'Trash2'}
  ];
  const summary=multi(range)?'已选 '+selectedRows+' 行 × '+selectedColumns+' 列':'第 '+(here.row+1)+' 行 · 第 '+(here.column+1)+' 列';
  openActionMenu(input,commands,{point,label:'表格右键菜单',contextLabel:summary,onSelect:async({command})=>{
   if(!input.isConnected)return;
   focus(input);showRange(range);
   if(command==='paste'){
    try{
     if(!await window.zhifu?.window('paste'))toast('请按 Ctrl+V 粘贴。',true);
    }catch{toast('请按 Ctrl+V 粘贴。',true);}
   }else if(command==='copy'){
    try{await writeClipboard(gridClipboardText(read(range)));}catch{toast('复制失败，请按 Ctrl+C 重试。',true);}
   }else edit(command,range);
  }});
 }
 root.addEventListener('contextmenu',event=>{
  const input=inputAt(event.target);
  if(!input)return;
  event.preventDefault();event.stopPropagation();
  openMenu(input,event.clientX||event.clientY?{x:event.clientX,y:event.clientY}:undefined);
 });
 root.addEventListener('keydown',event=>{
  const input=event.target.closest?.('[data-point-cell]');
  if(!input||event.isComposing)return;
  if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){
   event.preventDefault();event.stopPropagation();openMenu(input);return;
  }
  if(multi(active)&&!event.ctrlKey&&!event.metaKey&&['Backspace','Delete'].includes(event.key)){
   event.preventDefault();edit('clear',active);
  }
 });
 root.addEventListener('copy',event=>{
  const input=event.target.closest?.('[data-point-cell]');
  if(!input||!event.clipboardData)return;
  const range=contains(active,address(input))?active:bounds(address(input));
  if(!multi(range)&&input.selectionStart!==input.selectionEnd)return;
  event.clipboardData.setData('text/plain',gridClipboardText(read(range)));
  event.preventDefault();event.stopPropagation();
 });
 root.addEventListener('paste',event=>{
  const input=event.target.closest?.('[data-point-cell]'),textArea=event.target.closest?.('[data-point-text]');
  if((!input&&!textArea)||!event.clipboardData)return;
  const html=event.clipboardData.getData('text/html'),text=event.clipboardData.getData('text/plain');
  const structured=/<table(?:\s|>)/i.test(html)||text.includes('\t');
  if(textArea&&!structured)return;
  const range=input&&(contains(active,address(input))?active:bounds(address(input)));
  let matrix;
  try{
   matrix=parseGridClipboard({html,text});
  }catch(error){
   event.preventDefault();toast(error.message,true);return;
  }
  if(!matrix||input&&!structured&&!multi(range)&&matrix.length===1&&matrix[0].length===1)return;
  event.preventDefault();event.stopPropagation();
  if(input)paste(range,matrix);
  else pasteTable(matrix);
 });
 return {showRange,clear:()=>update(null)};
}
