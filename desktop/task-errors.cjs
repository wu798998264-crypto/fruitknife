const pauseCodes=new Set(['ANONYMOUS_LIMITED','AUTHENTICATION_REQUIRED','CHALLENGE_REQUIRED','DEVICE_REJECTED','SIGNATURE_REJECTED','RATE_LIMITED','TRANSPORT']);
function errorDetails(error){
 const code=/^[A-Z_0-9]{1,50}$/.test(error?.code||'')?error.code:'UNKNOWN';
 return {code,message:String(error?.message||error).replace(/https?:\/\/\S+/g,'[地址]').replace(/[a-f0-9]{32,}/gi,'[隐去]').slice(-1000),retryAfterMs:Math.max(0,Number(error?.retryAfterMs)||0)};
}
function pauseQueue(state,error,taskId,now=Date.now()){
 const detail=errorDetails(error);if(!pauseCodes.has(detail.code))return;
 state.queueError={...detail,taskId:taskId||null,at:new Date(now).toISOString(),retryAt:new Date(now+Math.max(detail.retryAfterMs,60000)).toISOString()};
}
function checkRetry(state,now=Date.now()){
 if(state.queueError&&Date.parse(state.queueError.retryAt)>now)throw Object.assign(Error('请等待至 '+new Date(state.queueError.retryAt).toLocaleTimeString()+' 后再重试'),{code:'RETRY_WAIT',retryAfterMs:Date.parse(state.queueError.retryAt)-now});
}
module.exports={errorDetails,pauseQueue,checkRetry};
