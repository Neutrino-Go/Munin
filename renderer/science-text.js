// Conservative presentation: raw content stays editable/searchable; unknown notation is not guessed.
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const elements=new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U'.split(' '));
const variables={Cox:['C','ox'],Cit:['C','it'],Dit:['D','it'],Cdep:['C','dep'],CLF:['C','LF'],CHF:['C','HF'],Ion:['I','on'],Ioff:['I','off'],Vt:['V','t'],Vth:['V','th'],Vdd:['V','dd'],VG:['V','G'],Ec:['E','c'],Ev:['E','v'],Ei:['E','i'],EF:['E','F'],'εox':['ε','ox'],'ε0':['ε','0']};
function chemistry(raw,math=false){if(/^[A-Z][a-z]?\d+$/.test(raw)&&! /^(?:H2|N2|O2|O3|F2|Cl2|Br2|I2|P4|S8)$/.test(raw))return null;let i=0,changed=false;function group(end){let out='';while(i<raw.length&&raw[i]!==end){let base;if(raw[i]==='('){i++;const inner=group(')');if(raw[i]!==')')throw Error();i++;base=math?'<mrow><mo>(</mo>'+inner+'<mo>)</mo></mrow>':'('+inner+')';}else{const m=/^[A-Z][a-z]?/.exec(raw.slice(i));if(!m||!elements.has(m[0]))throw Error();base=math?'<mtext>'+escape(m[0])+'</mtext>':escape(m[0]);i+=m[0].length;}const count=/^(?:\d+|[xyz])/.exec(raw.slice(i))?.[0];if(count){i+=count.length;changed=true;out+=math?'<msub><mrow>'+base+'</mrow><mtext>'+escape(count)+'</mtext></msub>':base+'<sub>'+escape(count)+'</sub>';}else out+=base;}return out;}try{const value=group();return i===raw.length&&changed?value:null;}catch{return null;}}
function variable(raw){const known=variables[raw],explicit=/^([^_]+)_(.+)$/.exec(raw),pair=known||explicit?.slice(1);if(pair){const sub=chemistry(pair[1],true)||'<mtext>'+escape(pair[1])+'</mtext>';return '<msub><mi>'+escape(pair[0])+'</mi><mrow>'+sub+'</mrow></msub>';}const chem=chemistry(raw,true);if(chem)return '<mrow>'+chem+'</mrow>';return /^(EOT|SS|nm|cm|eV|MPa|Pa|kPa|ln10)$/.test(raw)?'<mtext>'+escape(raw)+'</mtext>':'<mi>'+escape(raw)+'</mi>';}
export function mathFormula(raw){
 const source=raw.replace(/−/g,'-'),tokens=source.match(/(?:[A-Za-z\u0370-\u03ff][A-Za-z\u0370-\u03ff0-9]*(?:_[A-Za-z0-9]+)?)|(?:\d*\.\d+|\d+)|[+\-×*·/÷=≈∝<>≤≥()[\]_^{}]/g)||[];
 if(tokens.join('')!==source.replace(/\s/g,''))return null;let i=0;
 const row=x=>'<mrow>'+x+'</mrow>';
 function atom(){const t=tokens[i++];if(!t)throw Error();let value;if(['(','[','{'].includes(t)){const end={'(':')','[':']','{':'}'}[t];value=expression();if(tokens[i++]!==end)throw Error();if(t!=='{')value='<mo>'+t+'</mo>'+value+'<mo>'+end+'</mo>';value=row(value);}else if(t==='-'||t==='+')value=row('<mo>'+t+'</mo>'+atom());else if(/^\d/.test(t))value='<mn>'+t+'</mn>';else if(/^[A-Za-z\u0370-\u03ff]/.test(t))value=variable(t);else throw Error();while(tokens[i]==='^'||tokens[i]==='_'){const type=tokens[i++]==='^'?'msup':'msub';value='<'+type+'>'+value+row(atom())+'</'+type+'>';}return value;}
 function product(){let value=atom();while(['×','*','·','/','÷'].includes(tokens[i])){const op=tokens[i++],next=atom();value=op==='/'||op==='÷'?'<mfrac>'+row(value)+row(next)+'</mfrac>':row(value+'<mo>'+(op==='*'?'×':op)+'</mo>'+next);}return value;}
 function expression(){let value=product();while(['+','-','=','≈','∝','<','>','≤','≥'].includes(tokens[i])){const op=tokens[i++];value+= '<mo>'+escape(op)+'</mo>'+product();}return row(value);}
 try{const body=expression();if(i!==tokens.length)return null;return '<math xmlns="http://www.w3.org/1998/Math/MathML" display="inline" aria-label="'+escape(raw)+'">'+body+'</math>';}catch{return null;}
}
function plainParts(value,query){const term=String(query||'').trim().slice(0,200);if(!term)return escape(value);const re=new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');let html='',at=0;for(const m of value.matchAll(re)){html+=escape(value.slice(at,m.index))+'<mark class="search-match">'+escape(m[0])+'</mark>';at=m.index+m[0].length;}return html+escape(value.slice(at));}
const tokens=/(?:C_?ox|C_?it|D_?it|EOT|SS|ΔP|V_?t|I_?on|E_?[cvFi]|C_?[LH]F|ε_?ox|ε_?0)\s*(?:=|≈|∝)\s*[A-Za-z0-9_\u0370-\u03ff\s{}()[\].+−\-×*·/÷=≈∝<>≤≥^]+|\b(?:[A-Z][a-z]?(?:\d+|[xyz])?|\([A-Za-z0-9]+\)\d+){2,}|\b[A-Z][a-z]?\d+\b|\bsp[23]\b|\b(?:cm|nm|µm|μm|m|s|eV)(?:\^[-−]?\d+|[23]|[-−][123])\b|\b[A-Za-z][A-Za-z0-9]*_(?:\{[^{}]+\}|[A-Za-z0-9]+)|\b(?:Cox|Cit|Dit|Cdep|CLF|CHF|Ion|Ioff|Vth|Vdd|Ec|Ev|Ei|EF|VG)\b|ε(?:ox|0)/g;
export function scienceHtml(value,query=''){
 const text=String(value??'');let html='',at=0;
 for(const match of text.matchAll(tokens)){let raw=match[0],tail='';if(/[=≈∝]/.test(raw)){const trim=raw.match(/[\s.]+$/)?.[0]||'';raw=raw.slice(0,raw.length-trim.length);tail=trim;}
  let formatted;
  if(/[=≈∝]/.test(raw))formatted=mathFormula(raw);
  else if(/^sp[23]$/.test(raw))formatted='sp<sup>'+raw.slice(2)+'</sup>';
  else if(variables[raw])formatted=escape(variables[raw][0])+'<sub>'+escape(variables[raw][1])+'</sub>';
  else if(/^ε/.test(raw))formatted=escape(raw[0])+'<sub>'+escape(raw.slice(1))+'</sub>';
  else if(/^(cm|nm|µm|μm|m|s|eV)(?:\^|[-−]?\d)/.test(raw)){const m=/^([A-Za-zµμ]+)\^?(.+)$/.exec(raw);formatted=escape(m[1])+'<sup>'+escape(m[2])+'</sup>';}
  else if(raw.includes('_')){const [base,...sub]=raw.split('_');formatted=escape(base)+'<sub>'+(chemistry(sub.join('_'))||escape(sub.join('_').replace(/[{}]/g,'')))+'</sub>';}
  else formatted=chemistry(raw);
  if(!formatted)continue;html+=plainParts(text.slice(at,match.index),query);if(formatted){const hit=query&&raw.toLowerCase().includes(String(query).toLowerCase());html+=(hit?'<mark class="search-match">':'')+'<span class="science-text" data-original="'+escape(raw)+'">'+formatted+'</span>'+(hit?'</mark>':'')+plainParts(tail,query);}else html+=plainParts(match[0],query);
  at=match.index+match[0].length;
 }
 return html+plainParts(text.slice(at),query);
}
// Parse only the MathML emitted by the local OMML adapter, then serialize a new
// tree. Imported markup, namespaces, attributes and entities are never trusted.
const mathNamespace='http://www.w3.org/1998/Math/MathML';
const mathTags=new Set('math mrow mi mn mo mtext mspace mfrac msub msup msubsup msqrt mroot munder mover munderover mmultiscripts mprescripts mtable mtr mtd'.split(' '));
const mathTokens=new Set(['mi','mn','mo','mtext']),emptyMathTags=new Set(['mspace','mprescripts']);
function mathText(raw){
 if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw))throw Error();let at=0,out='';const names={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
 for(const match of raw.matchAll(/&(?:amp|lt|gt|quot|apos|#(?:[0-9]+|x[0-9a-fA-F]+));/g)){const prefix=raw.slice(at,match.index);if(prefix.includes('&'))throw Error();out+=prefix;const name=match[0].slice(1,-1);if(name[0]==='#'){const hex=name[1]==='x',code=Number.parseInt(name.slice(hex?2:1),hex?16:10);if(!Number.isSafeInteger(code)||code>0x10ffff||code<0x20&&![9,10,13].includes(code)||code>=0xd800&&code<=0xdfff||(code&0xffff)>=0xfffe)throw Error();out+=String.fromCodePoint(code);}else out+=names[name];at=match.index+match[0].length;}const tail=raw.slice(at);if(tail.includes('&'))throw Error();return out+tail;
}
export function ommlMathHtml(value,label=''){
 if(typeof value!=='string'||!value.length||value.length>500000)return null;let at=0,count=0,root=null;const stack=[];
 try{
  while(at<value.length){
   if(value[at]!=='<'){const next=value.indexOf('<',at),end=next<0?value.length:next,text=mathText(value.slice(at,end)),parent=stack.at(-1);if(!parent){if(text.trim())throw Error();}else if(mathTokens.has(parent.tag))parent.children.push(text);else if(text.trim())throw Error();at=end;continue;}
   const end=value.indexOf('>',at);if(end<0)throw Error();const token=value.slice(at,end+1);at=end+1;
   const closing=token.match(/^<\/([a-z][a-z0-9]*)\s*>$/);if(closing){if(stack.pop()?.tag!==closing[1])throw Error();continue;}
   const opening=token.match(/^<([a-z][a-z0-9]*)([\s\S]*?)(\/)?>$/);if(!opening||!mathTags.has(opening[1])||++count>20000||stack.length>=128)throw Error();const tag=opening[1],parent=stack.at(-1),selfClosing=!!opening[3],attributes=Object.create(null);let rest=opening[2];
   if(parent&&mathTokens.has(parent.tag)||emptyMathTags.has(tag)!==selfClosing)throw Error();
   while(rest.trim()){const attribute=rest.match(/^\s+([a-z][a-z0-9-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/);if(!attribute||Object.hasOwn(attributes,attribute[1]))throw Error();attributes[attribute[1]]=mathText(attribute[2]??attribute[3]);rest=rest.slice(attribute[0].length);}
   if(tag==='math'){if(parent||root||attributes.xmlns!==mathNamespace||attributes.display!=='inline'||Object.keys(attributes).some(key=>!['xmlns','display','aria-label'].includes(key)))throw Error();}
   else if(!parent||Object.keys(attributes).some(key=>tag!=='mspace'||key!=='width')||tag==='mspace'&&attributes.width!=='0.25em')throw Error();
   const node={tag,children:[]};if(parent)parent.children.push(node);else root=node;if(!selfClosing)stack.push(node);
  }
  if(stack.length||!root||root.tag!=='math')throw Error();
  function serialize(node,parent){const children=node.children.filter(child=>typeof child!=='string'),arity={mfrac:2,msub:2,msup:2,msubsup:3,mroot:2,munder:2,mover:2,munderover:3};if(mathTokens.has(node.tag)){if(children.length)throw Error();return '<'+node.tag+'>'+node.children.map(escape).join('')+'</'+node.tag+'>';}
   if(arity[node.tag]!==undefined&&children.length!==arity[node.tag]||node.tag==='msqrt'&&!children.length||node.tag==='mtable'&&children.some(child=>child.tag!=='mtr')||node.tag==='mtr'&&(parent!=='mtable'||children.some(child=>child.tag!=='mtd'))||node.tag==='mtd'&&parent!=='mtr'||node.tag==='mprescripts'&&parent!=='mmultiscripts')throw Error();
   if(emptyMathTags.has(node.tag)){if(node.children.length)throw Error();return node.tag==='mspace'?'<mspace width="0.25em"/>':'<mprescripts/>';}
   const content=children.map(child=>serialize(child,node.tag)).join('');return node.tag==='math'?'<math xmlns="'+mathNamespace+'" display="inline" aria-label="'+escape(label)+'">'+content+'</math>':'<'+node.tag+'>'+content+'</'+node.tag+'>';
  }
  return serialize(root,null);
 }catch{return null;}
}
export function scientificRuns(runs,query=''){
 const merged=[],hasMath=run=>run&&Object.hasOwn(run,'math');for(const raw of runs||[]){const run={...raw,text:String(raw?.text??'')},last=merged.at(-1);if(last&&!hasMath(last)&&!hasMath(run)&&last.script===run.script)last.text+=run.text;else merged.push(run);}
 return merged.map(run=>{if(hasMath(run)){const math=run.math?.format==='omml-v1'?ommlMathHtml(run.math.mathml,run.text):null;if(!math)return plainParts(run.text,query);const hit=String(query||'').trim()&&run.text.toLowerCase().includes(String(query).toLowerCase());return (hit?'<mark class="search-match">':'')+'<span class="science-text" data-original="'+escape(run.text)+'">'+math+'</span>'+(hit?'</mark>':'');}return run.script==='superscript'?'<sup>'+plainParts(run.text,query)+'</sup>':run.script==='subscript'?'<sub>'+plainParts(run.text,query)+'</sub>':scienceHtml(run.text,query);}).join('');
}
