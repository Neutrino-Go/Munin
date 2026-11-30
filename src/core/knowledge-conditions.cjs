'use strict';
const D=require('./domain.cjs');
const strings=values=>[...new Set(values.filter(value=>typeof value==='string'&&value.trim()))];
const rule='限制口径审核：cautionAuthority为human-reviewed-current时，当前caution是人工核对后的完整限制口径。historicalSourceCautions仅是历史提取审计，不能再当作本卡答案、出题条件或扣分依据，也不能用历史误述覆盖当前caution。没有有效人工口径标识时，仍须保留caution与全部sourceCautions条件；不得静默丢弃未审核条件。';
function active(card){const r=card.cautionReview;return !!r&&r.kind==='human'&&r.schemaVersion===1&&r.cautionHash===D.hash(card.caution||'')&&r.sourceCautionsHash===D.hash(card.sourceCautions||[])&&Array.isArray(r.previousSourceCautions)&&r.previousSourceCautions.every(value=>typeof value==='string')&&typeof r.previousCaution==='string'&&typeof r.reviewedAt==='string';}
function review(card,previousCaution){
 if(previousCaution===card.caution||!Array.isArray(card.sourceCautions)||!card.sourceCautions.length)return;
 const prior=card.cautionReview,history=prior?[...(Array.isArray(prior.history)?D.clone(prior.history):[]),Object.fromEntries(Object.entries(D.clone(prior)).filter(([key])=>key!=='history'))]:[];
 if(history.length>=50)D.fail('LIMIT','此知识限制口径已达50版审核历史，保留历史，本次未提交。');
 const record={schemaVersion:1,kind:'human',cautionHash:D.hash(card.caution||''),sourceCautionsHash:D.hash(card.sourceCautions),previousCaution,previousSourceCautions:D.clone(card.sourceCautions),reviewedAt:D.now(),...(history.length?{history}:{})};
 if(Buffer.byteLength(JSON.stringify(record))>1024*1024)D.fail('LIMIT','知识限制口径审核历史超过1MiB，保留历史，本次未提交。');card.cautionReview=record;
}
function conditions(card){return strings([card.caution,...(active(card)?[]:Array.isArray(card.sourceCautions)?card.sourceCautions:[])]);}
function prompt(card,{includeCautionInSources=false}={}){return active(card)?{caution:card.caution||'',cautionAuthority:'human-reviewed-current',historicalSourceCautions:{purpose:'仅保留历史提取审计，不是当前出题或归并限制',values:D.clone(card.sourceCautions||[])}}:{caution:card.caution||'',sourceCautions:includeCautionInSources?conditions(card):D.clone(card.sourceCautions||[])};}
module.exports={rule,active,review,conditions,prompt};
