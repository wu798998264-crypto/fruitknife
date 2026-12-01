// GPL-3.0-only. JSON subprocess boundary; playback material stays on stdin/stdout.
const fs=require('node:fs'),path=require('node:path');
function selectQuality(media, requested='720p') {
 const supported=['360p','480p','540p','720p','1080p'];
 if(!supported.includes(requested))throw Error('不支持的清晰度，请选择 360p、480p、540p、720p 或 1080p');
 const variants=[media,...(Array.isArray(media.variants)?media.variants:[])].filter(v=>v?.url);
 const tier=v=>Number.parseInt(String(v.quality||''),10);
 const available=supported.filter(label=>variants.some(v=>tier(v)+'p'===label));
 const selected=variants.find(v=>tier(v)+'p'===requested);
 if(selected)return {selected,available};
 // Some public responses publish one stream without a quality label; decode it to verify.
 if(variants.length&&variants.every(v=>!v.quality)&&new Set(variants.map(v=>v.url)).size===1)return {selected:variants[0],available};
 throw Error('来源未提供所选 '+requested+'。可用的目标档位：'+(available.join('、')||'无'));
}
module.exports={selectQuality};
if(require.main===module)(async()=>{try{
 const raw=fs.readFileSync(0,'utf8');if(Buffer.byteLength(raw)>32768)throw Error('请求过大');const p=JSON.parse(raw);let result;
 if(p.action==='prepare'){
  if(!/^[a-f0-9]{32}$/.test(p.key)||!require('node:path').isAbsolute(p.source)||!require('node:path').isAbsolute(p.destination)||fs.existsSync(p.destination))throw Error('播放准备参数无效或目标已存在');
  require('./playback.cjs').decryptMp4File(p.source,p.destination,Buffer.from(p.key,'hex'));result={prepared:true};
 }else{
  const {api,seriesId}=require('./guoapp-host.cjs').createProvider({cacheFile:p.cacheFile});
  if(p.action==='search'){const page=Number(p.cursor||1);if(!Number.isInteger(page)||page<1||page>100)throw Error('无效搜索页');const found=api.search(page,p.keyword);result={items:found.items.filter(v=>/^\d{6,25}$/.test(v.sourceId)).map(v=>({series_id:v.sourceId,title:v.title,total_episodes:Number(v.episodeCount)||null,description:v.intro,cover:v.cover})),nextOffset:found.hasMore?page+1:0,hasMore:found.hasMore,warning:found.warning};}
  else if(p.action==='inspect'){result=await (await import('./openhongguo-adapter.mjs')).resolveSdkEpisode({action:'inspect',seriesId:seriesId(p.source),cacheFile:p.cacheFile});}
  else if(p.action==='resolve'){
   if(!/^\d{6,25}$/.test(p.videoId)||!/^\d{6,25}$/.test(p.seriesId))throw Error('无效剧集编号');
   result=await (await import('./openhongguo-adapter.mjs')).resolveSdkEpisode({...p,quality:p.quality||'720p',allowFallback:p.allowFallback===true});
  }else throw Error('不支持的下载动作');
 }
 process.stdout.write(JSON.stringify(result));
}catch(error){process.stderr.write(String(error.message||error).replace(/https?:\/\/\S+/g,'[URL]').slice(-1800)+'\n');process.exitCode=2;}})();
