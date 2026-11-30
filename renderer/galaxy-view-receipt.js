// A camera-only receipt must not advance the business revision or replace state.
// Replayed/late receipts cannot replace a newer saved camera preference.
export function applyGalaxyViewReceipt(state,receipt){
 if(!state||state.closedRound||receipt?.saved!==true||typeof receipt.key!=='string'||['__proto__','constructor','prototype'].includes(receipt.key)||!Number.isSafeInteger(receipt.viewRevision)||receipt.viewRevision<1||!receipt.value||Number.isSafeInteger(receipt.stateRevision)&&receipt.stateRevision<state.revision)return false;
 const galaxy=state.galaxy;if(!galaxy||receipt.viewRevision<(galaxy.viewRevision||0))return false;
 galaxy.views||={};for(const key of receipt.removedKeys||[])delete galaxy.views[key];galaxy.views[receipt.key]=structuredClone(receipt.value);galaxy.viewRevision=receipt.viewRevision;return true;
}
