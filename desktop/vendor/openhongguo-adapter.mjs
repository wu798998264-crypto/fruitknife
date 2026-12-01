// GPL-3.0-only. openhongguo itself remains unmodified under Apache-2.0.
import {mkdir,open,readFile,unlink} from 'node:fs/promises';
import {dirname,isAbsolute} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

function fail(code,message){return Object.assign(Error(message),{code});}
const cdns=['qznovelvod.com','fqnovelvod.com','douyinvod.com'];
export function sdkMedia(value,videoId,quality='720p',allowFallback=false,now=Date.now()){
 const p=value?.playback;
 if(String(p?.episode_id)!==videoId)throw fail('IDENTITY_MISMATCH','红果 SDK 返回的分集不一致');
 if(!Number.isFinite(p.duration_seconds)||p.duration_seconds<=0)throw fail('MODEL_INVALID','红果 SDK 缺少整集时长');
 if(p.expires_at!==undefined&&(!Number.isFinite(p.expires_at)||p.expires_at*1000<=now))throw fail('MODEL_EXPIRED','红果 SDK 播放地址已过期');
 const safe=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&cdns.some(d=>u.hostname===d||u.hostname.endsWith('.'+d));}catch{return false;}};
 const streams=(p.streams||[]).filter(s=>Number.isInteger(s.width)&&Number.isInteger(s.height)&&s.width>0&&s.height>0&&!s.hls&&!s.dash&&['h264','avc','avc1','bytevc1','hevc','h265','hev1','hvc1'].includes(s.codec)&&safe(s.url));
 const available=[...new Set(streams.map(s=>Math.min(s.width,s.height)+'p'))];
 const tier=s=>Math.min(s.width,s.height)+'p';
 const s=streams.find(s=>tier(s)===quality)||(allowFallback&&quality==='720p'?streams.find(s=>tier(s)==='360p'):null);
 if(!s)throw fail('QUALITY_UNAVAILABLE','来源未提供所选 '+quality+'。可用档位：'+(available.join('、')||'无'));
 const key=value.contentKey?.key;
 if((p.protected||s.protected)&&!/^[a-f0-9]{32}$/i.test(key||''))throw fail('AUTHENTICATION_REQUIRED','红果 SDK 缺少合法播放授权');
 if(key!==undefined&&!/^[a-f0-9]{32}$/i.test(key))throw fail('MODEL_INVALID','红果 SDK 播放参数格式无效');
 return {url:s.url,key:key||null,quality:tier(s),duration:p.duration_seconds,availableQualities:available,sourceRoute:tier(s)==='360p'&&quality==='720p'?'openhongguo_full_episode_fallback':'openhongguo_0.4.1'};
}

// Lock the full SDK operation, including first registration, across CLI processes.
export async function withSdkLock(profile,fn){
 if(!isAbsolute(profile))throw fail('INVALID_PROFILE','红果 SDK 缓存路径无效');
 await mkdir(dirname(profile),{recursive:true});const lock=profile+'.lock',until=Date.now()+45000;let fd;
 while(!fd){try{fd=await open(lock,'wx',0o600);await fd.writeFile(String(process.pid));}catch(e){
  if(e.code!=='EEXIST')throw e;
  let pid;try{pid=Number(await readFile(lock,'utf8'));}catch(e){if(e.code==='ENOENT')continue;throw e;}
  if(Number.isInteger(pid)&&pid>0){try{process.kill(pid,0);}catch(e){if(e.code==='ESRCH'){await unlink(lock).catch(e=>{if(e.code!=='ENOENT')throw e;});continue;}}}
  if(Date.now()>=until)throw fail('PROFILE_BUSY','红果 SDK 设备缓存正在使用，请稍后重试');await delay(100);
 }}
 try{return await fn();}finally{await fd.close();await unlink(lock);}
}

export async function resolveSdkEpisode(args,{loadSdk=()=>import('./openhongguo/index.js'),onDiagnostic=()=>{}}={}){
 const {videoId,seriesId,cacheFile,quality='720p',allowFallback=false,action='resolve'}=args;
 if(!['inspect','resolve'].includes(action)||(action==='resolve'&&!/^\d{6,25}$/.test(videoId))||!/^\d{6,25}$/.test(seriesId)||!isAbsolute(cacheFile||'')||!['360p','480p','540p','720p','1080p'].includes(quality))throw fail('INVALID_INPUT','红果 SDK 参数无效');
 const sdk=await loadSdk(),profile=cacheFile+'.openhongguo.json';
 return withSdkLock(profile,async()=>{
  const original=sdk.fileProfileStore(profile),send=sdk.nodeTransport({timeoutMs:20000}),requests=[];let denied,networkFailure;
  const client=await sdk.createClient({retryAttempts:1,deviceResets:0,timeoutMs:20000,profile:{
   ...original,async load(){const value=await original.load();if(value&&Buffer.byteLength(value)>131072)throw fail('INVALID_PROFILE','红果 SDK 设备缓存过大');return value;},
   reset(){throw fail('DEVICE_RESET_DISABLED','红果 SDK 不自动更换匿名设备');}
  },transport:async req=>{
   const u=new URL(req.url);
   if(u.protocol!=='https:'||u.username||u.password||u.port||!['fqnovel.com','snssdk.com'].some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))throw fail('UNSAFE_ENDPOINT','红果 SDK 请求地址不受支持');
   let r;
   // These POST endpoints only read catalog/playback metadata. Registration and rejections are never retried.
   const readOnly=String(req.method||'GET').toUpperCase()==='GET'||['/novel/player/multi_video_detail/player/v1','/novel/player/video_detail/v1/','/novel/player/multi_video_model/player/v1'].includes(u.pathname);
   for(let attempt=1;attempt<=2;attempt++){
    const started=Date.now(),record={host:u.hostname,path:u.pathname,method:String(req.method||'GET').toUpperCase(),attempt};
    try{r=await send(req);}catch(e){
     record.networkCode=/^[A-Z_0-9]{1,50}$/.test(e.code||'')?e.code:/timed? ?out|timeout/i.test(e.message||'')?'ETIMEDOUT':'CONNECTION_FAILED';
     record.elapsedMs=Date.now()-started;requests.push(record);onDiagnostic(record);
     if(attempt===1&&readOnly&&['ETIMEDOUT','ECONNRESET','EAI_AGAIN','ECONNREFUSED'].includes(record.networkCode)){await delay(1000);continue;}
     networkFailure=fail('TRANSPORT','红果 SDK 网络失败：'+u.hostname+' '+record.networkCode+'；可稍后使用当前身份重试');throw networkFailure;
    }
    Object.assign(record,{status:r.status,bodyBytes:r.body?.byteLength||0,elapsedMs:Date.now()-started});requests.push(record);onDiagnostic(record);break;
   }
   if([401,403,429].includes(r.status)){
    denied=fail(r.status===429?'RATE_LIMITED':'AUTHENTICATION_REQUIRED',r.status===429?'红果 SDK 限流：HTTP 429，请等待后重试':'红果 SDK 授权不足：HTTP '+r.status);
    const header=r.headers?.['retry-after'],seconds=Number(header),wait=header?(Number.isFinite(seconds)?seconds*1000:Date.parse(header)-Date.now()):0;
    denied.retryAfterMs=Number.isFinite(wait)?Math.max(0,wait):0;throw denied;
   }
   return r;
  }});
  try{
   if(action==='inspect'){
    const list=await client.getSeriesBatch([seriesId]),detail=list?.[0],series=detail?.series,episodes=[...(detail?.episodes||[])].sort((a,b)=>a.number-b.number);
    if(list.length!==1||String(series?.id)!==seriesId||!series.title||!episodes.length||series.episode_count!==episodes.length||new Set(episodes.map(e=>e.id)).size!==episodes.length||episodes.some((e,i)=>!/^\d{6,25}$/.test(e.id)||String(e.series_id)!==seriesId||e.number!==i+1))throw fail('IDENTITY_MISMATCH','红果 SDK 未返回可核对的完整集表');
    return {series_id:seriesId,series_title:series.title,cover:series.cover_url||'',description:series.description||'',episodes:episodes.map(e=>({vid:e.id,vid_index:e.number,title:e.title||''}))};
   }
   const catalog=await client.listEpisodes(seriesId),selected=(catalog.items||[]).filter(e=>String(e.id)===videoId&&String(e.series_id)===seriesId);
   if(selected.length!==1||!Number.isInteger(selected[0].number)||selected[0].number<1)throw fail('IDENTITY_MISMATCH','红果 SDK 集表与所选剧集不一致');
   if(selected[0].playable===false)throw fail('AUTHENTICATION_REQUIRED','红果 SDK 当前未授权播放所选集');
   return sdkMedia(await client.resolvePlayback(videoId),videoId,quality,allowFallback);
  }catch(e){
   const error=denied||networkFailure||e;
   const messages={ANONYMOUS_LIMITED:'红果上游对当前匿名请求返回空结果，尚不能确认设备被封禁；请稍后重试',AUTHENTICATION_REQUIRED:'红果上游要求登录或播放授权；当前匿名 SDK 未授权，无法继续',CHALLENGE_REQUIRED:'红果上游要求验证；当前匿名 SDK 未授权，无法继续',DEVICE_REJECTED:'红果上游明确拒绝当前设备；未自动更换设备',SIGNATURE_REJECTED:'红果上游拒绝请求签名；需更新兼容实现',RATE_LIMITED:'红果上游限流，请等待后重试'};
   if(messages[error.code]&&!denied)error.message=messages[error.code];
   error.retryAfterMs=Math.max(0,Number(error.retryAfterMs)||0);error.diagnostics=requests.slice(-12);
   throw error;
  }
 });
}
