const path=require('node:path'),crypto=require('node:crypto');
const active=t=>['running','queued'].includes(t.status);
function folderName(title){const value=String(title||'短剧').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'').slice(0,70)||'短剧';return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)?'短剧_'+value:value;}
function enqueueRecords(state,catalog,input,exists){
 if(!catalog||!['360p','480p','540p','720p','1080p'].includes(input?.quality)||!Array.isArray(input.episodes)||!input.episodes.length)throw Error('请先选择短剧、集数和清晰度');
 const episodes=[...new Set(input.episodes)];if(episodes.some(n=>!catalog.episodes.some(e=>e.vid_index===n)))throw Error('所选集数不在目录中');
 const batchId=episodes.length>1?crypto.randomUUID():'',title=catalog.series_title,createdAt=new Date().toISOString();
 const directory=path.join(state.directory,folderName(title)+(batchId?'_'+input.quality+'_'+batchId.slice(0,8):'')),added=[];
 for(const n of episodes){
  if(state.tasks.some(t=>t.seriesId===input.seriesId&&t.episode===n&&t.quality===input.quality&&(active(t)||t.status==='done'&&exists(t.file))))continue;
  const id=crypto.randomUUID();
  added.push({id,title,seriesId:input.seriesId,videoId:catalog.episodes.find(e=>e.vid_index===n).vid,episode:n,quality:input.quality,status:'queued',phase:'等待下载',percent:0,createdAt,...batchId?{batchId,batchDirectory:directory}:{},file:path.join(directory,`第${String(n).padStart(3,'0')}集_${input.quality}${batchId?'':'_'+id.slice(0,8)}.mp4`)});
 }
 return added;
}
// Record-only operation: no filesystem deletion, worker cancellation or implicit retry.
function clearRecords(state,ids){
 if(!Array.isArray(ids)||!ids.length||ids.some(id=>typeof id!=='string'||id.length>100))throw Error('请选择需要清除的记录');
 const selected=new Set(ids),found=state.tasks.filter(t=>selected.has(t.id));
 if(found.some(active))throw Error('所选任务仍在下载或排队，请先停止后再清除记录');
 state.tasks=state.tasks.filter(t=>!selected.has(t.id));
 if(state.queueError&&selected.has(state.queueError.taskId))delete state.queueError.taskId;
 return {cleared:found.length,filesDeleted:false};
}
function migrateBatchRecords(tasks){
 const groups=new Map();for(const t of tasks){if(t.batchId||typeof t.file!=='string'||!path.isAbsolute(t.file))continue;const directory=path.dirname(t.file),key=JSON.stringify([directory,t.seriesId]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);}
 for(const [key,rows]of groups)if(rows.length>1){const batchId='legacy-'+crypto.createHash('sha256').update(key).digest('hex').slice(0,24);for(const t of rows){t.batchId=batchId;t.batchDirectory=path.dirname(t.file);}}
}
module.exports={enqueueRecords,clearRecords,migrateBatchRecords};
