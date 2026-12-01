const fs=require('node:fs'),{Readable,Transform}=require('node:stream'),{pipeline}=require('node:stream/promises');
const {setTimeout:delay}=require('node:timers/promises');
const fail=(code,message)=>Object.assign(Error(message),{code});
async function downloadMedia(url,file,{signal,onProgress=()=>{},fetchImpl=fetch,idleMs=60000,retryDelayMs=1000}={}){
 for(let attempt=1;attempt<=2;attempt++){
  signal?.throwIfAborted();const idleAbort=new AbortController(),combined=signal?AbortSignal.any([signal,idleAbort.signal]):idleAbort.signal;let idle;
  const touch=()=>{clearTimeout(idle);idle=setTimeout(()=>idleAbort.abort(fail('DOWNLOAD_STALLED','媒体下载连续 60 秒没有新数据')),idleMs);};touch();
  try{
   const response=await fetchImpl(url,{signal:combined,redirect:'error'});
   if(!response.ok){await response.body?.cancel();const e=fail(response.status===429?'RATE_LIMITED':[401,403].includes(response.status)?'AUTHENTICATION_REQUIRED':'DOWNLOAD_HTTP','视频下载请求失败 HTTP '+response.status);const wait=response.headers.get('retry-after');if(wait)e.retryAfterMs=Math.max(0,Number.isFinite(Number(wait))?Number(wait)*1000:Date.parse(wait)-Date.now())||0;throw e;}
   const total=Number(response.headers.get('content-length'))||0;if(total>2*1024**3){await response.body?.cancel();throw fail('MEDIA_TOO_LARGE','单集超过 2GB，未下载');}
   let bytes=0,last=0;
   // A retry truncates only this task's disposable part file; published files are never touched.
   await pipeline(Readable.fromWeb(response.body),new Transform({transform(chunk,encoding,cb){bytes+=chunk.length;touch();if(bytes>2*1024**3)return cb(fail('MEDIA_TOO_LARGE','单集超过 2GB'));if(Date.now()-last>400){last=Date.now();onProgress({phase:'下载中',bytes,total,percent:total?Math.floor(bytes/total*85):0});}cb(null,chunk);}}),fs.createWriteStream(file),{signal:combined});
   if(total&&bytes!==total)throw fail('DOWNLOAD_INCOMPLETE','下载不完整，未提交文件');
   onProgress({phase:'下载完成，准备核验',bytes,total:total||bytes,percent:85});return {bytes,total:total||bytes,attempts:attempt};
  }catch(error){
   if(signal?.aborted)throw signal.reason;const code=error.cause?.code||error.code;
   const transient=idleAbort.signal.aborted||['ECONNRESET','ETIMEDOUT','EAI_AGAIN','ECONNREFUSED','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','UND_ERR_BODY_TIMEOUT','DOWNLOAD_INCOMPLETE'].includes(code);
   if(!transient)throw error;
   if(attempt===2)throw fail('TRANSPORT','视频下载连接中断或停滞，两次尝试均未完成；可稍后使用当前身份重试');
   onProgress({phase:'连接中断，准备重试（1/1）',bytes:0,total:0,percent:0});
  }finally{clearTimeout(idle);}
  await delay(retryDelayMs,undefined,{signal});
 }
}
module.exports={downloadMedia};
