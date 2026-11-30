import {h,icon} from './ui.js';

export const pointTableLimits={rows:30,columns:16};
const gridSize=8;
const gridSizes=Array.from({length:gridSize*gridSize},(_,i)=>({
 rows:Math.floor(i/gridSize)+1,columns:i%gridSize+1
}));
const sizeLabel=(rows,columns)=>rows+' 行 × '+columns+' 列';

export function pointTablePickerMarkup(){
 const dimension=(name,label)=>'<label><span>'+label+'</span><input type="number" min="1" max="'+pointTableLimits[name]+
  '" step="1" value="3" data-point-dimension="'+name+'"></label>';
 return `<div class="point-table-picker-wrap">
  <button type="button" class="action-button manual-point-tool" data-point-table-picker-button aria-expanded="false" aria-controls="point-table-picker">${icon('LayoutGrid')}表格</button>
  <section class="point-table-picker" id="point-table-picker" aria-label="插入表格" hidden>
   <strong data-point-table-size>3 行 × 3 列</strong>
   <div class="point-table-size-grid" role="group" aria-label="选取表格行列">${gridSizes.map(({rows,columns})=>
    `<button type="button" data-point-table-size-cell data-rows="${rows}" data-columns="${columns}" aria-label="${sizeLabel(rows,columns)}" tabindex="${rows===3&&columns===3?'0':'-1'}"></button>`).join('')}</div>
   <div class="point-table-dimensions">${dimension('rows','行数')}${dimension('columns','列数')}
    <button type="button" class="action-button primary" data-point-table-insert>插入表格</button></div>
  </section>
 </div>`;
}

export function pointTableMarkup(block,index){
 const {cells}=block,rows=cells.length,columns=cells[0].length;
 const rowMarkup=(values,row)=>{
  const tag=row===0?'th':'td';
  return '<tr>'+values.map((value,column)=>{
   const label='第 '+(row+1)+' 行第 '+(column+1)+' 列'+(row===0?'（表头）':'');
   return `<${tag} role="${row===0?'columnheader':'gridcell'}" aria-selected="false"${row===0?' scope="col"':''}><input type="text" data-point-cell data-table-block="${index}" data-row="${row}" data-column="${column}"
    data-history-key="table-${index}-${row}-${column}" aria-label="${label}" value="${h(value)}" autocomplete="off"></${tag}>`;
  }).join('')+'</tr>';
 };
 return `<section class="point-table-block" data-point-table-block="${index}" aria-label="正文表格">
  <header><span>${icon('LayoutGrid')}${sizeLabel(rows,columns)}</span></header>
  <div class="point-table-scroll"><table role="grid" aria-label="编辑表格" aria-multiselectable="true" style="--point-table-columns:${columns}"><thead>${rowMarkup(cells[0],0)}</thead>
   <tbody>${cells.slice(1).map((values,index)=>rowMarkup(values,index+1)).join('')}</tbody></table></div>
 </section>`;
}

export function mountPointTableTools(root,{insert}){
 const picker=root.querySelector('#point-table-picker');
 const trigger=root.querySelector('[data-point-table-picker-button]');
 const grid=picker.querySelector('.point-table-size-grid');
 const buttons=[...grid.querySelectorAll('button')];
 const selectedSize=picker.querySelector('[data-point-table-size]');
 const rowsInput=picker.querySelector('[data-point-dimension="rows"]');
 const columnsInput=picker.querySelector('[data-point-dimension="columns"]');
 const confirm=picker.querySelector('[data-point-table-insert]');
 function select(rows,columns){
  selectedSize.textContent=sizeLabel(rows,columns);
  for(const button of buttons){
   const row=+button.dataset.rows,column=+button.dataset.columns;
   button.classList.toggle('is-selected',row<=rows&&column<=columns);
   button.tabIndex=row===Math.min(gridSize,rows)&&column===Math.min(gridSize,columns)?0:-1;
  }
 }
 function readSize(){
  const rows=rowsInput.valueAsNumber,columns=columnsInput.valueAsNumber;
  if(!Number.isInteger(rows)||!rowsInput.validity.valid||!Number.isInteger(columns)||!columnsInput.validity.valid)return null;
  return {rows,columns};
 }
 function reflectSize(){
  const size=readSize();
  confirm.disabled=!size;
  if(size)select(size.rows,size.columns);
  else selectedSize.textContent='请选择有效的行列数';
 }
 function close({focus=false}={}){
  picker.hidden=true;trigger.setAttribute('aria-expanded','false');
  if(focus)trigger.focus({preventScroll:true});
 }
 function choose(rows,columns){
  close();
  if(!insert(rows,columns))trigger.focus({preventScroll:true});
 }
 function selectButton(button){
  rowsInput.value=button.dataset.rows;columnsInput.value=button.dataset.columns;reflectSize();
 }
 trigger.addEventListener('click',()=>{
  if(!picker.hidden){close();return;}
  picker.hidden=false;trigger.setAttribute('aria-expanded','true');reflectSize();
  grid.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
 });
 grid.addEventListener('pointerover',event=>{
  const button=event.target.closest('[data-point-table-size-cell]');
  if(button)selectButton(button);
 });
 grid.addEventListener('click',event=>{
  const button=event.target.closest('[data-point-table-size-cell]');
  if(button)choose(+button.dataset.rows,+button.dataset.columns);
 });
 grid.addEventListener('keydown',event=>{
  const button=event.target.closest('[data-point-table-size-cell]');
  const delta={ArrowUp:[-1,0],ArrowDown:[1,0],ArrowLeft:[0,-1],ArrowRight:[0,1]}[event.key];
  if(!button||!delta)return;
  const row=Math.min(gridSize,Math.max(1,+button.dataset.rows+delta[0]));
  const column=Math.min(gridSize,Math.max(1,+button.dataset.columns+delta[1]));
  const next=buttons[(row-1)*gridSize+column-1];
  event.preventDefault();selectButton(next);next.focus({preventScroll:true});
 });
 picker.addEventListener('input',event=>{if(event.target.matches('[data-point-dimension]'))reflectSize();});
 confirm.addEventListener('click',()=>{const size=readSize();if(size)choose(size.rows,size.columns);});
 root.addEventListener('pointerdown',event=>{
  if(!picker.hidden&&!event.target.closest('.point-table-picker-wrap'))close();
 });
 root.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!picker.hidden){event.preventDefault();event.stopPropagation();close({focus:true});}
 });
 reflectSize();
}
