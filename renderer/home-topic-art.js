import {activeTopicOptions} from './topic-scope.js';

// User-approved defaults, keyed by stable catalog IDs (not editable display names).
// 1/2: approved revision 4; 4: approved revision 5. Other files are their approved originals.
export const HOME_TOPIC_ART=Object.freeze({
 band:'band.png',
 ald:'ald.png',
 'topic-5dd8b420-00af-4beb-8516-c816975a265d':'metrology.png',
 'topic-51f4b57e-2f45-45ee-b914-f8bcb062b44d':'devices.png',
 'topic-a4181c62-e0a3-47a7-8bf8-536be77bc5a3':'lithography.png',
 'topic-fce26339-45b9-4542-9249-f7634c9b35d6':'etch.png',
 'topic-1f64d280-d098-4edd-86b8-3f9c158c6ae0':'plasma.png',
 'topic-73c5db1f-aa4b-4a85-b510-e78fd2709c56':'epitaxy.png',
 'topic-14b586b2-4005-4a88-a267-1a7269e0d51c':'glossary.png',
 'topic-b5eb2273-c879-4304-b5db-7e4566b461f9':'wet.png',
 'topic-801149f2-948c-41b9-a9ea-db59d4b87959':'furnace.png',
 'topic-094f3d27-a65d-469e-9abe-67ad9931e6cd':'diffusion.png'
});

export function homeTopicArtwork(state,topic){
 if(typeof topic!=='string'||!Object.hasOwn(state.knowledge||{},topic)||!activeTopicOptions(state).some(item=>item.id===topic))return {kind:'none',topicId:'',src:null};
 // A user's explicit adoption keeps its existing priority, never a pending/foreign candidate.
 const selected=state.topicCovers?.[topic]?.activeId,cover=(state.covers||[]).find(item=>item.id===selected&&item.topic===topic);
 if(cover&&/^zhifu-asset:\/\/cover\/[a-zA-Z0-9_-]+$/.test(cover.url||''))return {kind:'custom',topicId:topic,src:cover.url};
 if(Object.hasOwn(HOME_TOPIC_ART,topic))return {kind:'approved',topicId:topic,src:'assets/topic-heroes/'+HOME_TOPIC_ART[topic]};
 return {kind:'none',topicId:topic,src:null};
}
