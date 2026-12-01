import assert from 'node:assert/strict';
import {readFile,mkdtemp,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {sdkMedia,withSdkLock} from '../vendor/openhongguo-adapter.mjs';
const id='7690261301167475737',sample=q=>({playback:{episode_id:id,duration_seconds:354,protected:true,streams:[{width:q*2,height:q,codec:'hevc',url:'https://v.qznovelvod.com/synthetic.mp4'}]},contentKey:{key:'00112233445566778899aabbccddeeff'}});
for(const q of [360,480,540,720,1080])assert.equal(sdkMedia(sample(q),id,q+'p').quality,q+'p');
assert.throws(()=>sdkMedia(sample(360),id,'720p',false));
assert.equal(sdkMedia(sample(360),id,'720p',true).sourceRoute,'openhongguo_full_episode_fallback');
for(const change of [v=>v.playback.episode_id='12345678',v=>v.playback.duration_seconds=0,v=>v.playback.expires_at=1,v=>v.contentKey.key='',v=>v.playback.streams[0].url='https://qznovelvod.com.evil.invalid/x',v=>v.playback.streams[0].hls=true]){const v=sample(720);change(v);assert.throws(()=>sdkMedia(v,id));}
const dir=await mkdtemp(join(tmpdir(),'fruitknife-offline-'));let current=0,max=0;
await Promise.all([1,2,3].map(()=>withSdkLock(join(dir,'profile'),async()=>{current++;max=Math.max(current,max);await new Promise(r=>setTimeout(r,20));current--;})));
assert.equal(max,1);await assert.rejects(access(join(dir,'profile.lock')));
const upstream=new URL('../vendor/openhongguo/',import.meta.url),manifest=JSON.parse(await readFile(new URL('UPSTREAM.json',upstream)));
for(const row of manifest.files)assert.equal(createHash('sha256').update(await readFile(new URL(row.path,upstream))).digest('hex'),row.sha256);
console.log('PASS five exact tiers, default-only fallback, identity/duration/URL checks, cross-process lock and pinned SDK hashes; no network');
