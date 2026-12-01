const {contextBridge,ipcRenderer}=require('electron');
const channels=new Set(['state','search','inspect','quality','directory','enqueue','task','clear-records','resume-queue','open-directory','classic','favorite','cover']);
contextBridge.exposeInMainWorld('fruitknife',{call:(name,value)=>{if(!channels.has(name))throw Error('未知调用');return ipcRenderer.invoke(name,value);},onState:fn=>{ipcRenderer.on('state',(_e,v)=>fn(v));}});
