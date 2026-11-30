// Demand-driven RAF ownership for the galaxy canvas. No listeners or DOM writes.
export function createFrameScheduler(callback,{
 requestFrame=fn=>requestAnimationFrame(fn),
 cancelFrame=id=>cancelAnimationFrame(id),
 isVisible=()=>!document.hidden
}={}){
 let pending=null,running=false,requested=false,paused=false,disposed=false;
 function cancelPending(){const ticket=pending;pending=null;if(ticket)cancelFrame(ticket.id);}
 function run(ticket,time){
  // A cancelled callback must not clear a newer request after pause/resume.
  if(pending!==ticket)return;pending=null;
  if(disposed||paused||!isVisible())return;
  running=true;requested=false;let again=false,completed=false;
  try{again=!!callback(time);completed=true;}
  finally{
   running=false;const continueWork=completed&&(again||requested);requested=false;
   if(continueWork)request();
  }
 }
 function request(){
  if(disposed||paused||!isVisible())return false;
  // Requests from inside callback are deferred until it returns. A truthy
  // result and any number of nested requests still own only one next frame.
  if(running){const fresh=!requested;requested=true;return fresh;}
  if(pending)return false;
  const ticket={id:null};pending=ticket;
  try{ticket.id=requestFrame(time=>run(ticket,time));}
  catch(error){if(pending===ticket)pending=null;throw error;}
  return true;
 }
 return {
  request,
  pause(){if(disposed)return;paused=true;requested=false;cancelPending();},
  resume(){if(disposed)return false;paused=false;return request();},
  dispose(){if(disposed)return;disposed=true;paused=true;requested=false;cancelPending();}
 };
}
