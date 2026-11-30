'use strict';
// Built-in semantic defaults are local constants, never provider output or SVG.
// Catalog IDs remain user-owned; editable display names need no fixed UUID map.
const BY_NAME=Object.freeze({'刻蚀工艺':'EtchProcess','外延工艺':'EpitaxyProcess','湿法工艺':'WetProcess','炉管工艺':'TubeFurnace'});
const STARTER_ASSETS=Object.freeze({band:'BandDiagram',mos:'MOSGate',ald:'Deposition',plasma:'Atom',litho:'Lithography',metrology:'Waves'});
const ASSETS=Object.freeze(Object.values(BY_NAME));
const record=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const assetForName=name=>typeof name==='string'&&Object.hasOwn(BY_NAME,name)?BY_NAME[name]:undefined;
function stored(state,visibleKnowledge=state?.knowledge){
 const source=state?.system?.processTopicIcons;if(!record(source)||!record(visibleKnowledge))return {};
 return Object.fromEntries(Object.keys(visibleKnowledge).flatMap(id=>Object.hasOwn(source,id)&&ASSETS.includes(source[id])?[[id,source[id]]]:[]));
}
function resolve(state,id,name=state?.knowledge?.[id]){
 const source=state?.system?.processTopicIcons;
 return record(source)&&Object.hasOwn(source,id)&&ASSETS.includes(source[id])?source[id]:assetForName(name);
}
function project(state,visibleKnowledge=state?.knowledge){
 if(!record(visibleKnowledge))return {};
 return Object.fromEntries(Object.entries(visibleKnowledge).flatMap(([id,name])=>{const asset=resolve(state,id,name);return asset?[[id,asset]]:[];}));
}
const effectiveAsset=(state,topic)=>{
 const active=state.topicIcons?.[topic]?.active;
 return active?(active.scene?null:active.asset||null):resolve(state,topic)||STARTER_ASSETS[topic]||'TopicGeneric';
};
module.exports={ASSETS,assetForName,resolve,project,stored,effectiveAsset};
