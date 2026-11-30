const maxRows=250,maxColumns=64,maxCells=12000,maxText=256000,maxHtml=1000000;
const dataTooLarge=()=>Error('剪贴板中的表格太大，请缩小选区后再粘贴。');
const ignoredTags=new Set(['SCRIPT','STYLE','TEMPLATE','NOSCRIPT','META','LINK']);
const lineTags=new Set(['P','DIV','LI','UL','OL','PRE','BLOCKQUOTE','H1','H2','H3','H4','H5','H6','TR']);
const delim=char=>char===undefined||char==='\t'||char==='\r'||char==='\n';

function ensureSize(rows,columns){
 if(rows>maxRows||columns>maxColumns||rows*columns>maxCells)throw dataTooLarge();
}

function rectangular(rows,width){
 if(!rows.length||!width)return null;
 ensureSize(rows.length,width);
 return rows.map(row=>Array.from({length:width},(_,column)=>row[column]??''));
}

function quotedField(text,start){
 let value='',segment=start+1;
 for(let at=segment;at<text.length;at++){
  if(text[at]!=='"')continue;
  if(text[at+1]==='"'){
   value+=text.slice(segment,at)+'"';
   segment=++at+1;
  }else if(delim(text[at+1]))return {value:value+text.slice(segment,at),end:at+1};
  else return null;
 }
 return null;
}

function parseTabSeparated(text){
 if(!text.length)return null;
 if(text.length>maxText)throw dataTooLarge();
 const rows=[];
 let row=[],width=0,at=0;
 while(at<=text.length){
  const quoted=text[at]==='"'?quotedField(text,at):null;
  if(quoted){
   row.push(quoted.value);
   at=quoted.end;
  }else{
   const start=at;
   while(!delim(text[at]))at++;
   row.push(text.slice(start,at));
  }
  if(row.length>maxColumns)throw dataTooLarge();
  const separator=text[at];
  if(separator==='\t'){at++;continue;}
  rows.push(row);
  width=Math.max(width,row.length);
  ensureSize(rows.length,width);
  if(separator===undefined)break;
  at+=separator==='\r'&&text[at+1]==='\n'?2:1;
  // Excel commonly terminates a copied range with one line ending.
  if(at===text.length)break;
  row=[];
 }
 return rectangular(rows,width);
}

function readCell(cell){
 const output=[];
 const blockBreak=Symbol();
 const spacing=part=>typeof part==='string'&&/^[ \t]*$/.test(part);
 const line=()=>{
  while(spacing(output.at(-1)))output.pop();
  if(output.length&&output.at(-1)!==blockBreak&&output.at(-1)!=='\n')output.push(blockBreak);
 };
 // Use an explicit stack because copied page markup may be deeply nested.
 const stack=[{node:cell}];
 while(stack.length){
  const {node,close}=stack.pop(),tag=node.tagName;
  if(close){line();continue;}
  if(node.nodeType===3){
   output.push(node.data.replace(/[\r\n\t\f]+/g,' ').replaceAll('\u00a0',' '));
   continue;
  }
  if(ignoredTags.has(tag))continue;
  if(tag==='BR'){output.push('\n');continue;}
  if(lineTags.has(tag)){line();stack.push({node,close:true});}
  for(let child=node.lastChild;child;child=child.previousSibling)stack.push({node:child});
 }
 let start=0,end=output.length;
 while(output[start]===blockBreak||spacing(output[start]))start++;
 while(end>start&&(output[end-1]===blockBreak||spacing(output[end-1])))end--;
 return output.slice(start,end).map(part=>part===blockBreak?'\n':part).join('').split('\n').map(row=>row.trim()).join('\n');
}

function parseHtmlTable(html){
 if(!/<table(?:\s|>)/i.test(html)||typeof document==='undefined')return null;
 if(html.length>maxHtml)throw dataTooLarge();
 // A detached template keeps copied scripts, images, and links inert. Only
 // plain cell text goes back to the editor, never the clipboard markup.
 const template=document.createElement('template');
 template.innerHTML=html;
 const table=template.content.querySelector('table');
 if(!table?.rows.length)return null;
 ensureSize(table.rows.length,0);
 const rows=Array.from(table.rows);
 const cells=rows.map(()=>[]);
 const sectionEnds=new Map(rows.map((row,index)=>[row.parentElement,index+1]));
 let width=0;
 for(let row=0;row<rows.length;row++){
  const remaining=sectionEnds.get(rows[row].parentElement)-row;
  let column=0;
  for(const cell of rows[row].cells){
   while(cells[row][column]!==undefined)column++;
   const across=cell.colSpan,down=Math.min(cell.rowSpan||remaining,remaining);
   ensureSize(rows.length,column+across);
   width=Math.max(width,column+across);
   for(let y=row;y<row+down;y++){
    for(let x=column;x<column+across;x++){
     if(cells[y][x]!==undefined)throw Error('剪贴板中的合并单元格有重叠，无法粘贴。');
     cells[y][x]='';
    }
   }
   cells[row][column]=readCell(cell);
   column+=across;
  }
 }
 return rectangular(cells,width);
}

export function parseGridClipboard({html='',text=''}={}){
 const markup=String(html),plain=String(text).replace(/^\uFEFF/,'');
 if(markup.length<=maxHtml||!plain.length){
  const table=parseHtmlTable(markup);
  if(table)return table;
 }
 return parseTabSeparated(plain);
}

export function gridClipboardText(cells){
 const width=cells.reduce((largest,row)=>Math.max(largest,row.length),0);
 const matrix=rectangular(cells,width);
 if(!matrix)return '';
 return matrix.map((row,index)=>row.map(value=>{
  const text=String(value);
  const needsQuote=/["\r\n\t]/.test(text)||width===1&&!text&&index===matrix.length-1;
  return needsQuote?'"'+text.replaceAll('"','""')+'"':text;
 }).join('\t')).join('\r\n');
}
