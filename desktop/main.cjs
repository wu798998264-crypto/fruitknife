const {app,BrowserWindow,ipcMain,dialog,shell,net}=require('electron');
const fs=require('node:fs'),path=require('node:path'),{fork,spawn}=require('node:child_process'),crypto=require('node:crypto');
const {errorDetails,pauseQueue,checkRetry}=require('./task-errors.cjs');
const {enqueueRecords,clearRecords,migrateBatchRecords}=require('./task-records.cjs');
const APPDIR=app.isPackaged?path.dirname(process.execPath):__dirname;
const legacyLayout=path.basename(APPDIR)==='封面下载版';
const ROOT=process.env.FRUITKNIFE_HOME||(legacyLayout?path.dirname(APPDIR):APPDIR);
const TOOLS=[path.join(process.resourcesPath,'tools'),path.join(__dirname,'runtime/tools'),path.join(ROOT,'封面下载版','tools')].find(p=>fs.existsSync(path.join(p,'ffmpeg.exe'))) || path.join(process.resourcesPath,'tools');
app.setAppUserModelId('com.fruitknife.covers');
// Installed programs may be removed during upgrades/uninstall; keep user data outside them.
const DATA=process.env.FRUITKNIFE_DATA||(legacyLayout||process.env.FRUITKNIFE_HOME?path.join(ROOT,'userdata','cover-downloads'):path.join(app.getPath('appData'),'Fruitknife','cover-downloads'));
fs.mkdirSync(DATA,{recursive:true});app.setPath('userData',path.join(DATA,'window'));
const stateFile=path.join(DATA,'state.json'),cacheFile=path.join(DATA,'device.json');
let state={directory:legacyLayout||process.env.FRUITKNIFE_HOME?path.join(ROOT,'高清下载','download'):path.join(app.getPath('downloads'),'水果刀'),quality:'720p',favorites:[],tasks:[]},win,running,closing=false;
try{state={...state,...JSON.parse(fs.readFileSync(stateFile,'utf8'))};}catch(e){if(e.code!=='ENOENT')throw e;}
migrateBatchRecords(state.tasks);
for(const task of state.tasks)if(task.status==='running'||(task.status==='queued'&&!state.queueError)){task.status='interrupted';task.phase='上次退出中断，点击继续';}
const catalogs=new Map(),children=new Set(),covers=new Map(),qualities=['360p','480p','540p','720p','1080p'];
function save(){const tmp=stateFile+'.tmp';fs.writeFileSync(tmp,JSON.stringify(state,null,2));fs.renameSync(tmp,stateFile);}
function publish(){if(win&&!win.isDestroyed())win.webContents.send('state',state);}
function worker(payload,onProgress){
 const proc=fork(path.join(__dirname,'worker.cjs'),[],{execPath:process.execPath,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});children.add(proc);
 let settled=false;
 const promise=new Promise((resolve,reject)=>{const finish=(fn,v)=>{if(!settled){settled=true;fn(v);}};
  proc.on('message',v=>{if(v.progress)onProgress?.(v.progress);if(v.result)finish(resolve,v.result);if(v.error)finish(reject,Object.assign(Error(v.error.message||v.error),typeof v.error==='object'?v.error:{}));});
  proc.on('error',e=>finish(reject,e));proc.on('exit',code=>{children.delete(proc);finish(reject,Error('任务进程中断 '+code+'，可继续'));});
 });proc.send({...payload,cacheFile});return {proc,promise};
}
async function pump(){
 if(running||closing||state.queueError)return;const t=state.tasks.find(t=>t.status==='queued');if(!t)return;
 t.status='running';t.error='';save();publish();
 const job=worker({action:'download',task:t,stage:path.join(DATA,'temporary',t.id),ffmpeg:path.join(TOOLS,'ffmpeg.exe'),ffprobe:path.join(TOOLS,'ffprobe.exe')},progress=>{Object.assign(t,progress);publish();});running={...job,id:t.id};
 try{t.receipt=await job.promise;t.status='done';t.percent=100;t.phase='整集校验通过';}
 catch(e){t.status=t.stopRequested?'interrupted':'failed';t.error=e.message;t.errorDetails=errorDetails(e);t.phase=t.stopRequested?'已停止，可继续':'下载未完成';if(!t.stopRequested)pauseQueue(state,e,t.id);}
 finally{delete t.stopRequested;running=null;save();publish();pump();}
}
function handler(name,fn){ipcMain.handle(name,async(event,p)=>{
 if(event.sender!==win?.webContents)throw Error('无效调用');
 try{return {ok:true,value:await fn(p)};}catch(e){const detail=errorDetails(e);return {ok:false,error:detail.message,errorDetails:detail};}
 });}
handler('state',()=>({...state,version:app.getVersion(),classicAvailable:fs.existsSync(path.join(ROOT,'水果刀.exe'))&&path.resolve(path.join(ROOT,'水果刀.exe'))!==path.resolve(process.execPath)}));
handler('search',async p=>{if(typeof p?.query!=='string'||!p.query.trim()||p.query.length>300||!Number.isInteger(p.page)||p.page<1||p.page>100)throw Error('请输入剧名');return worker({action:'search',query:p.query,page:p.page}).promise;});
handler('inspect',async source=>{if(typeof source!=='string'||source.length>3000)throw Error('链接无效');checkRetry(state);try{const r=await worker({action:'inspect',source}).promise;catalogs.set(r.series_id,r);if(!state.queueError?.taskId)delete state.queueError;save();publish();return r;}catch(e){pauseQueue(state,e);save();publish();throw e;}});
handler('resume-queue',()=>{checkRetry(state);const task=state.tasks.find(t=>t.id===state.queueError?.taskId);if(task?.status==='failed'){task.status='queued';task.phase='等待重试';}delete state.queueError;save();publish();pump();return true;});
handler('quality',q=>{if(!qualities.includes(q))throw Error('清晰度无效');state.quality=q;save();return q;});
handler('directory',async()=>{const r=await dialog.showOpenDialog(win,{title:'选择视频保存位置',defaultPath:state.directory,properties:['openDirectory','createDirectory']});if(!r.canceled){state.directory=r.filePaths[0];save();publish();}return state.directory;});
handler('enqueue',p=>{
 const added=enqueueRecords(state,catalogs.get(p?.seriesId),p,fs.existsSync);
 for(const t of added)fs.mkdirSync(path.dirname(t.file),{recursive:true});
 state.tasks.push(...added);save();publish();pump();return added.map(t=>t.id);
});
handler('clear-records',p=>{const result=clearRecords(state,p?.ids);save();publish();return result;});
handler('task',async p=>{
 const t=state.tasks.find(t=>t.id===p?.id);if(!t)throw Error('任务不存在');
 if(p.action==='stop'){
  if(t.status==='queued'){t.status='interrupted';t.phase='已停止，可继续';}
  if(running?.id===t.id){t.stopRequested=true;running.proc.send({action:'cancel'});}save();publish();
 }else if(p.action==='retry'){
  if(!['failed','interrupted'].includes(t.status))return;checkRetry(state);delete state.queueError;t.status='queued';t.phase='等待继续';save();publish();pump();
 }else if(p.action==='folder'){if(fs.existsSync(t.file))shell.showItemInFolder(t.file);else{await fs.promises.mkdir(path.dirname(t.file),{recursive:true});await shell.openPath(path.dirname(t.file));}}
 else if(p.action==='open'){if(t.status!=='done'||!fs.existsSync(t.file))throw Error('文件尚未完成或已移走');const error=await shell.openPath(t.file);if(error)throw Error(error);}
 else throw Error('未知操作');return true;
});
handler('open-directory',async()=>{await fs.promises.mkdir(state.directory,{recursive:true});const e=await shell.openPath(state.directory);if(e)throw Error(e);return true;});
handler('classic',()=>{const exe=path.join(ROOT,'水果刀.exe');if(!fs.existsSync(exe))throw Error('未找到原播放器');spawn(exe,[],{cwd:ROOT,detached:true,windowsHide:false,stdio:'ignore'}).unref();return true;});
handler('favorite',p=>{if(!/^\d{6,25}$/.test(p?.series_id)||typeof p.title!=='string')throw Error('短剧无效');const i=state.favorites.findIndex(v=>v.series_id===p.series_id);if(i>=0)state.favorites.splice(i,1);else state.favorites.push({series_id:p.series_id,title:p.title,cover:p.cover||'',description:p.description||'',total_episodes:p.total_episodes||0});save();publish();return state.favorites;});
handler('cover',async value=>{
 if(typeof value!=='string'||!value)return '';if(covers.has(value))return covers.get(value);
 const u=new URL(value),allowed=['byteimg.com','bytecdn.cn','ibytedtos.com','pstatp.com','fqnovelpic.com','novelpic.com'];
 if(u.protocol!=='https:'||u.username||u.password||u.port||!allowed.some(h=>u.hostname===h||u.hostname.endsWith('.'+h)))return '';
 const response=await net.fetch(value,{redirect:'error',signal:AbortSignal.timeout(15000)});if(!response.ok)return '';
 if(Number(response.headers.get('content-length'))>5*1024**2)return '';let size=0,chunks=[];
 for await(const chunk of response.body){size+=chunk.length;if(size>5*1024**2)throw Error('封面过大');chunks.push(Buffer.from(chunk));}
 let data=Buffer.concat(chunks),mime=response.headers.get('content-type')||'';
 if(data.subarray(4,8).toString()==='ftyp'){
  const image=await require('heic-decode')({buffer:data});data=require('jpeg-js').encode(image,85).data;mime='image/jpeg';
 }
 if(!/^image\/(jpeg|png|webp|gif|avif)/i.test(mime))return '';
 const result='data:'+mime.split(';')[0]+';base64,'+data.toString('base64');if(covers.size>100)covers.clear();covers.set(value,result);return result;
});
async function requestClose(event){
 if(closing)return;
 if(children.size){
  event.preventDefault();
  const choice=dialog.showMessageBoxSync(win&&!win.isDestroyed()?win:undefined,{type:'question',title:'退出水果刀',message:'仍有任务正在执行',detail:'退出会停止当前任务并保留记录。下次打开可点击继续。',buttons:['继续运行','停止并退出'],defaultId:0,cancelId:0});
  if(choice===0)return;closing=true;
  for(const t of state.tasks)if(['queued','running'].includes(t.status)){t.status='interrupted';t.phase='退出中断，可继续';t.stopRequested=true;}save();
  for(const c of children)if(c.connected)c.send({action:'cancel'});
  const deadline=Date.now()+10000;while(children.size&&Date.now()<deadline)await new Promise(r=>setTimeout(r,100));
  for(const c of children)c.kill();app.quit();return;
 }
 closing=true;save();
}
if(!app.requestSingleInstanceLock())app.quit();else{
 app.on('second-instance',()=>{win?.show();win?.focus();});
 app.whenReady().then(()=>{save();win=new BrowserWindow({width:1240,height:850,minWidth:920,minHeight:650,title:'水果刀 · 封面下载',backgroundColor:'#0e131d',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});win.setMenu(null);win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.on('close',requestClose);win.once('ready-to-show',()=>win.show());win.loadFile(path.join(__dirname,'index.html'));});
 app.on('before-quit',requestClose);app.on('window-all-closed',()=>app.quit());
}
