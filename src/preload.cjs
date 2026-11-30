'use strict';
const {contextBridge,ipcRenderer}=require('electron');
const subscribe=(channel,callback)=>{const listener=(_event,payload)=>callback(payload);ipcRenderer.on(channel,listener);return ()=>ipcRenderer.removeListener(channel,listener);};
contextBridge.exposeInMainWorld('zhifu',{
 command:(action,input={},knownRevision)=>ipcRenderer.invoke('zhifu:command',{action,input,knownRevision}),
 captureDemoPoster:(id,rect)=>ipcRenderer.invoke('zhifu:demo-poster',{id,rect}),
 window:action=>ipcRenderer.invoke('zhifu:window',action),
 setDirty:dirty=>ipcRenderer.send('zhifu:dirty',!!dirty),
 onChange:callback=>subscribe('zhifu:change',callback),
 onCloseRequest:callback=>subscribe('zhifu:close-request',callback),
 onNavigate:callback=>subscribe('zhifu:navigate',callback)
});
