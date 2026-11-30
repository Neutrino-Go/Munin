import {Marked} from './assets/vendor/marked/marked.esm.js';

const markdown = new Marked({gfm:true,breaks:true});
const alignMarker = {left:':---',center:':---:',right:'---:'};
const signature = ({cells,align})=>JSON.stringify([cells,align]);
const textBlock = value=>({type:'text',value,original:value});

// Marked reports all token positions after normalizing line endings.
function normalize(source){
 const chars=[],offsets=[0];
 for(let at=0;at<source.length;at++){
  const char=source[at];
  if(char==='\r'&&source[at+1]==='\n')at++;
  chars.push(char==='\r'?'\n':char);
  offsets.push(at+1);
 }
 return {value:chars.join(''),offsets};
}

function rowWidth(line){
 const row=line.trim();
 let separators=0,slashes=0,first=-1,last=-1;
 for(let at=0;at<row.length;at++){
  if(row[at]==='\\'){slashes++;continue;}
  if(row[at]==='|'&&slashes%2===0){
   if(first<0)first=at;
   last=at;
   separators++;
  }
  slashes=0;
 }
 return separators?separators+1-Number(first===0)-Number(last===row.length-1):0;
}

// Marked removes a single backslash used as a table delimiter escape.
// The remaining paired backslashes before the pipe denote literal slashes.
const fromCell = ({text})=>text.replace(/(\\+)\|/g,(_,slashes)=>'\\'.repeat(Math.floor(slashes.length/2))+'|');
const toCell = cell=>String(cell??'').replace(/\r\n?|\n/g,' ').replace(/(\\*)\|/g,
 (_,slashes)=>'\\'.repeat(slashes.length*2+1)+'|');

export function makePointTable(rows,columns){
 if(!Number.isSafeInteger(rows)||!Number.isSafeInteger(columns)||rows<1||columns<1||rows*columns>12000){
  throw Error('表格行列数无效。');
 }
 return {type:'table',cells:Array.from({length:rows},()=>Array(columns).fill('')),align:Array(columns).fill(null)};
}

export function parsePointBody(value){
 const source=String(value??'');
 const normalized=normalize(source);
 let tokens;
 try{tokens=markdown.lexer(normalized.value);}
 catch{return [textBlock(source)];}
 let readAt=0,textAt=0;
 const blocks=[];
 for(const token of tokens){
  // Only top-level tokens become visual tables. Code, quotes and lists remain editable as text.
  const {raw}=token;
  if(!raw||!normalized.value.startsWith(raw,readAt))return [textBlock(source)];
  const start=readAt;
  readAt+=raw.length;
  if(token.type!=='table')continue;

  const tableText=raw.replace(/(?:\n[ \t]*)+$/,'');
  const lines=tableText.split('\n'),width=token.header.length;
  if(rowWidth(lines[0])!==width)continue;
  const rowSizes=lines.slice(2).map(rowWidth);
  // Some GFM rows are padded or truncated by the parser. Let users keep surplus
  // cells as text instead of dropping them when their table is edited.
  if(rowSizes.length!==token.rows.length||rowSizes.some(size=>size>width))continue;
  const firstNonTableRow=rowSizes.indexOf(0);
  if(firstNonTableRow>=0&&rowSizes.slice(firstNonTableRow).some(Boolean))continue;
  const rowCount=firstNonTableRow<0?rowSizes.length:firstNonTableRow;
  const normalizedEnd=start+lines.slice(0,rowCount+2).join('\n').length;
  const originalStart=normalized.offsets[start],originalEnd=normalized.offsets[normalizedEnd];
  const table={type:'table',cells:[token.header,...token.rows.slice(0,rowCount)].map(row=>row.map(fromCell)),
   align:[...token.align],raw:source.slice(originalStart,originalEnd)};
  table.original=signature(table);
  blocks.push(textBlock(source.slice(textAt,originalStart)),table);
  textAt=originalEnd;
 }
 blocks.push(textBlock(source.slice(textAt)));
 return blocks;
}

function tableSource({cells,align}){
 const width=cells[0].length;
 const row=values=>'| '+values.map(toCell).join(' | ')+' |';
 const markers=Array.from({length:width},(_,col)=>alignMarker[align[col]]||'---');
 return [row(cells[0]),row(markers),...cells.slice(1).map(row)].join('\n');
}

function blankGap(left,right){
 const whitespace=left.match(/\s*$/)[0]+right.match(/^\s*/)[0];
 const breaks=whitespace.match(/\r\n?|\n/g)?.length||0;
 return '\n'.repeat(Math.max(0,2-breaks));
}

export function serializePointBody(blocks){
 let source='',previous=null,changedGap=false;
 for(const block of blocks){
  const changed=block.type==='table'?block.original!==signature(block):block.original!==block.value;
  const value=block.type==='table'?(!changed&&block.raw!==undefined?block.raw:tableSource(block)):block.value;
  if(!value){changedGap||=changed;continue;}
  if(previous&&(previous.type==='table'||block.type==='table')&&(changed||previous.changed||changedGap)){
   source+=blankGap(source,value);
  }
  source+=value;
  previous={type:block.type,changed};
  changedGap=false;
 }
 return source;
}
