import {planFullResonance} from './galaxy-full-resonance.js';

self.addEventListener('message',async ({data:nodes})=>{
  const started = performance.now();
  let lastProgress = -Infinity;
  try {
    const result = await planFullResonance(nodes,{
      onProgress(done,total) {
        const now = performance.now();
        if (now-lastProgress < 100) return;
        lastProgress = now;
        self.postMessage({type:'progress',progress:{done,total}});
      },
    });
    self.postMessage({type:'result',...result,computeMs:performance.now()-started});
  } catch (error) {
    self.postMessage({type:'error',message:error instanceof Error ? error.message : String(error)});
  }
},{once:true});
