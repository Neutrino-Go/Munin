let api=window.zhifu;
if(!api){
 const bootstrap=await fetch('/api/bootstrap').then(r=>r.json());
 api={command:async(action,input={})=>fetch('/api/command',{method:'POST',headers:{'Content-Type':'application/json','X-Zhifu-Token':bootstrap.token},body:JSON.stringify({action,input})}).then(r=>r.json()),window:async()=>false,setDirty(){},onChange(){return ()=>{};},onCloseRequest(){return ()=>{};},onNavigate(){return ()=>{};}};
}
export default api;
