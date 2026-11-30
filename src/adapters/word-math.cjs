'use strict';
const {fail}=require('../core/domain.cjs');
// OMML is data, not markup to inject. Only these constructors emit MathML tags;
// source text and property values are escaped, and LaTeX never receives macros.
const LIMITS={nodes:20000,depth:64,characters:20000};
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const children=node=>Array.from(node?.childNodes||[]).filter(n=>n.nodeType===1);
const named=(node,name)=>children(node).find(n=>n.nodeName===name);
const property=(node,pr,name,attribute='m:val',fallback='')=>{const p=named(named(node,pr),name),value=p?.hasAttribute(attribute)?p.getAttribute(attribute):fallback;if(value.length>8)fail('DOCUMENT','Word公式符号属性超过安全范围。');return value;};
const latexText=value=>String(value??'').replace(/[\\{}%$&#_^~]/g,c=>({'\\':'\\backslash{}','{':'\\{','}':'\\}','%':'\\%','$':'\\$','&':'\\&','#':'\\#','_':'\\_','^':'\\textasciicircum{}','~':'\\textasciitilde{}'}[c])).replace(/−/g,'-').replace(/×/g,'\\times ').replace(/·/g,'\\cdot ').replace(/π/g,'\\pi ').replace(/≤/g,'\\le ').replace(/≥/g,'\\ge ').replace(/∞/g,'\\infty ');
const atom=value=>{const tokens=String(value).match(/\s+|\d+(?:\.\d+)?|[A-Za-z\u0370-\u03ff]+|[=+−\-×*·/÷≈<>≤≥()[\]{}|,;:]|[^\s\dA-Za-z\u0370-\u03ff=+−\-×*·/÷≈<>≤≥()[\]{}|,;:]+/gu)||[];return tokens.map(t=>/^\s+$/.test(t)?'<mspace width="0.25em"/>':/^\d/.test(t)?'<mn>'+escape(t)+'</mn>':/^[A-Za-z\u0370-\u03ff]+$/.test(t)?'<mi>'+escape(t)+'</mi>':t.length===1&&/[=+−\-×*·/÷≈<>≤≥()[\]{}|,;:]/.test(t)?'<mo>'+escape(t)+'</mo>':'<mtext>'+escape(t)+'</mtext>').join('');};
const result=(text,latex,body)=>({text,latex,body});
const row=items=>result(items.map(x=>x.text).join(''),items.map(x=>x.latex).join(''),'<mrow>'+items.map(x=>x.body).join('')+'</mrow>');
function extract(node){
 let count=0,characters=0;const unsupported=new Set();
 function parse(n,depth=0){
  if(++count>LIMITS.nodes||depth>LIMITS.depth)fail('DOCUMENT','Word公式结构超过安全读取范围。');if(!n)return row([]);const name=n.nodeName;
  const all=()=>row(children(n).filter(c=>!/(?:Pr)$/.test(c.nodeName)).map(c=>parse(c,depth+1))),part=key=>parse(named(n,key),depth+1),wrap=(tag,items)=>'<'+tag+'>'+items.map(x=>x.body).join('')+'</'+tag+'>';
  if(name==='m:t'||name==='w:t'){const value=n.textContent||'';characters+=value.length;if(characters>LIMITS.characters)fail('DOCUMENT','Word公式文字超过安全读取范围。');return result(value,/[\u3400-\u9fff]/u.test(value)?'\\text{'+latexText(value)+'}':latexText(value),'<mrow>'+atom(value)+'</mrow>');}
  if(/(?:Pr)$/.test(name))return row([]);
  if(name==='m:f'){const a=part('m:num'),b=part('m:den');return result('('+a.text+')/('+b.text+')','\\frac{'+a.latex+'}{'+b.latex+'}',wrap('mfrac',[a,b]));}
  if(['m:sSub','m:sSup','m:sSubSup'].includes(name)){const base=part('m:e'),sub=name!=='m:sSup'?part('m:sub'):null,sup=name!=='m:sSub'?part('m:sup'):null;return result(base.text+(sub?'_{'+sub.text+'}':'')+(sup?'^{'+sup.text+'}':''),'{'+base.latex+'}'+(sub?'_{'+sub.latex+'}':'')+(sup?'^{'+sup.latex+'}':''),wrap(sub&&sup?'msubsup':sub?'msub':'msup',[base,...(sub?[sub]:[]),...(sup?[sup]:[])]));}
  if(name==='m:sPre'){const e=part('m:e'),sub=part('m:sub'),sup=part('m:sup');return result('_{'+sub.text+'}^{'+sup.text+'}'+e.text,'{}_{'+sub.latex+'}^{'+sup.latex+'}{'+e.latex+'}','<mmultiscripts>'+e.body+'<mprescripts/>'+sub.body+sup.body+'</mmultiscripts>');}
  if(name==='m:rad'){const e=part('m:e'),deg=part('m:deg'),hidden=property(n,'m:radPr','m:degHide')==='1'||!deg.text;return result(hidden?'sqrt('+e.text+')':'root('+deg.text+','+e.text+')','\\sqrt'+(hidden?'':'['+deg.latex+']')+'{'+e.latex+'}',wrap(hidden?'msqrt':'mroot',hidden?[e]:[e,deg]));}
  if(name==='m:d'){const es=children(n).filter(c=>c.nodeName==='m:e').map(c=>parse(c,depth+1)),a=property(n,'m:dPr','m:begChr','m:val','('),b=property(n,'m:dPr','m:endChr','m:val',')'),sep=property(n,'m:dPr','m:sepChr','m:val','|');return result(a+es.map(e=>e.text).join(sep)+b,latexText(a)+es.map(e=>e.latex).join(latexText(sep))+latexText(b),'<mrow><mo>'+escape(a)+'</mo>'+es.map(e=>e.body).join('<mo>'+escape(sep)+'</mo>')+'<mo>'+escape(b)+'</mo></mrow>');}
  if(name==='m:func'){const f=part('m:fName'),e=part('m:e');return result(f.text+'('+e.text+')','\\operatorname{'+latexText(f.text)+'}{'+e.latex+'}','<mrow>'+f.body+'<mo>&#x2061;</mo>'+e.body+'</mrow>');}
  if(name==='m:nary'){const symbol=property(n,'m:naryPr','m:chr','m:val','∫'),sub=part('m:sub'),sup=part('m:sup'),e=part('m:e'),op=result(symbol,latexText(symbol),'<mo>'+escape(symbol)+'</mo>'),withLimits=sub.text&&sup.text?wrap('munderover',[op,sub,sup]):sub.text?wrap('munder',[op,sub]):sup.text?wrap('mover',[op,sup]):op.body;return result(symbol+(sub.text?'_{'+sub.text+'}':'')+(sup.text?'^{'+sup.text+'}':'')+'('+e.text+')',latexText(symbol)+(sub.text?'_{'+sub.latex+'}':'')+(sup.text?'^{'+sup.latex+'}':'')+'{'+e.latex+'}','<mrow>'+withLimits+e.body+'</mrow>');}
  if(name==='m:limLow'||name==='m:limUpp'){const e=part('m:e'),limit=part('m:lim'),lower=name==='m:limLow';return result(e.text+(lower?'_{':'^{')+limit.text+'}',(lower?'\\underset{':'\\overset{')+limit.latex+'}{'+e.latex+'}',wrap(lower?'munder':'mover',[e,limit]));}
  if(name==='m:acc'||name==='m:bar'||name==='m:groupChr'){const e=part('m:e'),symbol=name==='m:acc'?property(n,'m:accPr','m:chr','m:val','̂'):name==='m:bar'?'¯':property(n,'m:groupChrPr','m:chr','m:val','⏟'),lower=property(n,name==='m:bar'?'m:barPr':'m:groupChrPr','m:pos')==='bot'||name==='m:groupChr'&&property(n,'m:groupChrPr','m:pos','m:val','bot')==='bot',accent=result(symbol,latexText(symbol),'<mo>'+escape(symbol)+'</mo>');return result(e.text+'['+symbol+']',(lower?'\\underset{':'\\overset{')+accent.latex+'}{'+e.latex+'}',wrap(lower?'munder':'mover',[e,accent]));}
  if(name==='m:m'||name==='m:eqArr'){const rows=name==='m:m'?children(n).filter(c=>c.nodeName==='m:mr').map(c=>children(c).filter(x=>x.nodeName==='m:e').map(x=>parse(x,depth+1))):children(n).filter(c=>c.nodeName==='m:e').map(c=>[parse(c,depth+1)]);return result('['+rows.map(r=>r.map(x=>x.text).join(', ')).join('; ')+']','\\begin{matrix}'+rows.map(r=>r.map(x=>x.latex).join(' & ')).join(' \\\\ ')+'\\end{matrix}','<mtable>'+rows.map(r=>'<mtr>'+r.map(x=>'<mtd>'+x.body+'</mtd>').join('')+'</mtr>').join('')+'</mtable>');}
  if(!['m:oMath','m:oMathPara','m:r','m:e','m:num','m:den','m:sub','m:sup','m:deg','m:lim','m:fName','m:box','m:borderBox','m:phant'].includes(name))unsupported.size<10&&unsupported.add(String(name||'unknown').slice(0,100));return all();
 }
 const output=parse(node);return {text:output.text,latex:output.latex,mathml:'<math xmlns="http://www.w3.org/1998/Math/MathML" display="inline" aria-label="'+escape(output.text)+'">'+output.body+'</math>',...(unsupported.size?{warnings:['部分公式结构仅保留可读取内容：'+[...unsupported].join('、')]}:{})};
}
module.exports={extract,LIMITS};
