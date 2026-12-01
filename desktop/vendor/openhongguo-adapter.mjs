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

export async function resolveSdkEpisode(args,{loadSdk=()=>import('./openhongguo/index.js')}={}){
 const {videoId,seriesId,cacheFile,quality='720p',allowFallback=false,action='resolve'}=args;
 if(!['inspect','resolve'].includes(action)||(action==='resolve'&&!/^\d{6,25}$/.test(videoId))||!/^\d{6,25}$/.test(seriesId)||!isAbsolute(cacheFile||'')||!['360p','480p','540p','720p','1080p'].includes(quality))throw fail('INVALID_INPUT','红果 SDK 参数无效');
 const sdk=await loadSdk(),profile=cacheFile+'.openhongguo.json';
 return withSdkLock(profile,async()=>{
  const original=sdk.fileProfileStore(profile),send=sdk.nodeTransport({timeoutMs:20000});let denied,networkFailure;
  const client=await sdk.createClient({retryAttempts:1,deviceResets:0,timeoutMs:20000,profile:{
   ...original,async load(){const value=await original.load();if(value&&Buffer.byteLength(value)>131072)throw fail('INVALID_PROFILE','红果 SDK 设备缓存过大');return value;},
   reset(){throw fail('DEVICE_RESET_DISABLED','红果 SDK 不自动更换匿名设备');}
  },transport:async req=>{
   const u=new URL(req.url);
   if(u.protocol!=='https:'||u.username||u.password||u.port||!['fqnovel.com','snssdk.com'].some(d=>u.hostname===d||u.hostname.endsWith('.'+d)))throw fail('UNSAFE_ENDPOINT','红果 SDK 请求地址不受支持');
   let r;try{r=await send(req);}catch(e){networkFailure=fail('TRANSPORT','红果 SDK 网络失败：'+u.hostname+' '+(e.code||'请求超时/连接中断'));throw networkFailure;}
   if([401,403,429].includes(r.status)){denied=fail(r.status===429?'RATE_LIMITED':'AUTHENTICATION_REQUIRED',r.status===429?'红果 SDK 限流：HTTP 429，请稍后重试':'红果 SDK 授权不足：HTTP '+r.status);throw denied;}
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
   if(denied)throw denied;
   if(networkFailure)throw networkFailure;
   if(e.code==='ANONYMOUS_LIMITED')throw fail(e.code,'红果 SDK 匿名设备受到限制，请稍后重试；未更换设备');
   throw e;
  }
 });
}
