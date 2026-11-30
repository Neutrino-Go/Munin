'use strict';
const children=(node,name)=>Array.from(node.childNodes||[]).filter(n=>n.nodeName===name);
const ancestor=(n,name)=>{for(let p=n.parentNode;p;p=p.parentNode)if(p.nodeName===name)return p;return null;};
function tables(dom,paragraphNodes){
 const indices=new Map(paragraphNodes.map((p,i)=>[p,i])),meta=new Map();
 for(const [t,table] of Array.from(dom.getElementsByTagName('w:tbl')).entries()){
  if(ancestor(table,'w:tbl'))continue;const rows=children(table,'w:tr'),active=new Map();
  rows.forEach((row,r)=>{let col=0;for(const cell of children(row,'w:tc')){const props=children(cell,'w:tcPr')[0],span=Math.max(1,Math.min(64,Number(props?.getElementsByTagName('w:gridSpan')[0]?.getAttribute('w:val'))||1)),merge=props?.getElementsByTagName('w:vMerge')[0],continuation=!!merge&&merge.getAttribute('w:val')!=='restart';let origin=continuation?active.get(col):null;
    const ps=Array.from(cell.getElementsByTagName('w:p')).filter(p=>ancestor(p,'w:tc')===cell&&ancestor(p,'w:tbl')===table),list=ps.map(p=>indices.get(p)).filter(Number.isInteger),record={table:'table-'+t,row:r,col,colSpan:span,rowSpan:1,paragraphs:list,header:r===0,covered:false};
    if(origin){origin.rowSpan++;record.covered=true;record.origin=origin.paragraphs[0];}else{origin=record;if(!continuation)active.delete(col);}
    if(merge)active.set(col,origin);else active.delete(col);for(const index of list)meta.set(index,record);col+=span;
  }});
 }
 return meta;
}
module.exports={tables};
