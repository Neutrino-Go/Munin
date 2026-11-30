// Display only: stored codes, version snapshots and import/export identities stay intact.
const legacy=value=>String(value??'').replace(/^(.+)-Q(\d+)$/i,(_,prefix,digits)=>prefix+'-'+digits.replace(/^0+(?=\d)/,''));
const canonical=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/^([\p{L}\p{N}]{1,20})-(?:q)?0*(\d+)$/u,'$1-$2');
export const questionCode=value=>value&&typeof value==='object'?(/^[\p{L}\p{N}]{1,8}-[1-9]\d*$/u.test(value.displayCode||'')?value.displayCode:legacy(value.code)):legacy(value);
export function questionMatcher(query,{includeTitleAliases=false}={}){
 const term=String(query??'').trim().toLowerCase();
 if(!term)return null;
 const code=/^[\p{L}\p{N}]{1,20}-(?:q)?\d+$/iu.test(term)?canonical(term):null;
 return question=>{
  const codes=[question.code,question.originalCode,legacy(question.code),questionCode(question),...(question.displayCodeAliases||[])].filter(Boolean);
  if(code)return codes.some(value=>canonical(value)===code);
  const titles=includeTitleAliases?[question.title,question.displayTitle,question.listTitle].filter(Boolean):[question.title];
  return [...titles,...codes].join(' ').toLowerCase().includes(term);
 };
}
export const questionMatches=(question,query)=>questionMatcher(query)?.(question)??true;
