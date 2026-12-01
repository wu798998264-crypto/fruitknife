// Separate process: network, WASM, MP4 preparation and decoding never block the UI.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {Readable,Transform}=require('node:stream'),{pipeline}=require('node:stream/promises'),crypto=require('node:crypto');
const vendor=path.join(__dirname,'vendor');
const clean=e=>String(e?.message||e).replace(/https?:\/\/\S+/g,'[地址]').replace(/[a-f0-9]{32,}/gi,'[隐去]').slice(-1000);
const send=v=>process.connected&&process.send(v);
let abort=new AbortController(),child;
process.on('disconnect',()=>{abort.abort();child?.kill();process.exit(2);});
process.on('message',async p=>{
 if(p.action==='cancel'){abort.abort();child?.kill();return;}
 try{send({result:await run(p)});}catch(e){send({error:abort.signal.aborted?'任务已停止，可继续下载':clean(e)});}finally{process.disconnect();}
});
function command(exe,args){return new Promise((resolve,reject)=>{
 abort.signal.throwIfAborted();child=spawn(exe,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});let out='',err='';
 child.stdout.on('data',v=>{out=(out+v).slice(-1000000);});child.stderr.on('data',v=>{err=(err+v).slice(-5000);});
 child.on('error',reject);child.on('close',code=>{child=null;code===0?resolve(out):reject(Error(err||'媒体检查失败 '+code));});
 });}
async function run(p){
 const {createProvider}=require(path.join(vendor,'guoapp-host.cjs'));
 const {resolveSdkEpisode}=await import('./vendor/openhongguo-adapter.mjs');
 if(p.action==='search'){
  const {api}=createProvider({cacheFile:p.cacheFile}),r=api.search(p.page||1,p.query);
  return {items:(r.items||[]).filter(v=>/^\d{6,25}$/.test(v.sourceId)).map(v=>({series_id:v.sourceId,title:v.title,cover:v.cover||'',description:v.intro||'',total_episodes:Number(v.episodeCount)||0})),hasMore:!!r.hasMore,warning:r.warning||''};
 }
 if(p.action==='inspect'){
  const seriesId=createProvider({cacheFile:p.cacheFile}).seriesId(p.source);
  return resolveSdkEpisode({action:'inspect',seriesId,cacheFile:p.cacheFile});
 }
 if(p.action!=='download')throw Error('未知任务');
 const t=p.task,stage=p.stage;await fs.promises.mkdir(stage,{recursive:true});
 const enc=path.join(stage,'source.part'),mp4=path.join(stage,'prepared.mp4');
 send({progress:{phase:'读取完整分集',percent:0}});
 const media=await resolveSdkEpisode({seriesId:t.seriesId,videoId:t.videoId,cacheFile:p.cacheFile,quality:t.quality,allowFallback:false});
 abort.signal.throwIfAborted();
 // No silent redirects to arbitrary hosts, and an idle timeout instead of a total task deadline.
 let idle;const touch=()=>{clearTimeout(idle);idle=setTimeout(()=>abort.abort(),60000);};touch();
 try{
  const response=await fetch(media.url,{signal:abort.signal,redirect:'error'});
  if(!response.ok)throw Error('下载请求失败 HTTP '+response.status);
  const total=Number(response.headers.get('content-length'))||0;if(total>2*1024**3)throw Error('单集超过 2GB，未下载');
  let bytes=0,last=0;
  await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,encoding,cb){
   bytes+=chunk.length;touch();if(bytes>2*1024**3)return cb(Error('单集超过 2GB'));
   if(Date.now()-last>400){last=Date.now();send({progress:{phase:'下载中',bytes,total,percent:total?Math.floor(bytes/total*85):0}});}cb(null,chunk);
  }}),fs.createWriteStream(enc),{signal:abort.signal});
  if(total&&bytes!==total)throw Error('下载不完整，未提交文件');
  send({progress:{phase:'下载完成，准备核验',bytes,total:total||bytes,percent:85}});
 }finally{clearTimeout(idle);}
 abort.signal.throwIfAborted();send({progress:{phase:'准备播放文件',percent:87}});
 if(media.key)require(path.join(vendor,'playback.cjs')).decryptMp4File(enc,mp4,Buffer.from(media.key,'hex'));
 else await fs.promises.copyFile(enc,mp4);
 abort.signal.throwIfAborted();send({progress:{phase:'核验整集与音轨',percent:92}});
 const metadata=JSON.parse(await command(p.ffprobe,['-v','error','-show_format','-show_streams','-of','json',mp4]));
 const video=metadata.streams.find(s=>s.codec_type==='video'),audio=metadata.streams.some(s=>s.codec_type==='audio');
 const duration=Number(metadata.format.duration);
 if(!video||!audio||!Number.isFinite(duration)||duration<=0||duration+Math.max(1,media.duration*.02)<media.duration)throw Error('整集时长或音轨校验未通过');
 const actual=Math.min(video.width,video.height)+'p';if(actual!==t.quality)throw Error('所选 '+t.quality+'，文件实际为 '+actual+'，未作为成功保存');
 await command(p.ffmpeg,['-nostdin','-v','error','-xerror','-i',mp4,'-map','0:v:0','-map','0:a:0','-f','null','-']);
 abort.signal.throwIfAborted();
 const hash=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(mp4))hash.update(chunk);
 const sha256=hash.digest('hex'),bytes=fs.statSync(mp4).size;
 // Exclusive copy keeps existing user files intact, including on a resumed operation.
 await fs.promises.mkdir(path.dirname(t.file),{recursive:true});
 if(fs.existsSync(t.file)){
  const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(t.file))h.update(chunk);
  if(h.digest('hex')!==sha256)throw Error('目标已有其他文件，未覆盖');
 }else{
  // Publish only a fully copied file, without overwriting any existing name.
  const ready=t.file+'.'+t.id+'.ready';
  await fs.promises.unlink(ready).catch(e=>{if(e.code!=='ENOENT')throw e;});
  await fs.promises.copyFile(mp4,ready,fs.constants.COPYFILE_EXCL);
  await fs.promises.link(ready,t.file);
  await fs.promises.unlink(ready);
 }
 const receipt={seriesId:t.seriesId,videoId:t.videoId,episode:t.episode,quality:actual,width:video.width,height:video.height,duration,sourceDuration:media.duration,audio,sha256,bytes,file:t.file,fullDecode:true,completedAt:new Date().toISOString()};
 await fs.promises.writeFile(t.file+'.receipt.json',JSON.stringify(receipt,null,2));
 // Remove only this task's disposable files; never touch the output or old data.
 for(const file of [enc,mp4])await fs.promises.unlink(file).catch(()=>{});
 return receipt;
}
