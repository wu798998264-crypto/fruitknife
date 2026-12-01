const $=s=>document.querySelector(s),api=window.fruitknife;
let state,view='browse',current,selected=new Set(),items=[],query='',page=1,searchSeq=0,detailSeq=0,noticeTimer;
async function call(name,p){const r=await api.call(name,p);if(!r.ok)throw Error(r.error);return r.value;}
function notice(text,error=false){$('#notice').textContent=text;$('#notice').classList.toggle('error',error);$('#notice').style.display='block';clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#notice').style.display='none',error?15000:6000);}
function action(fn){return async()=>{try{await fn();}catch(e){notice(e.message,true);}};}
function el(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function button(text,fn,cls){const b=el('button',text,cls);b.onclick=action(fn);return b;}
async function poster(parent,item){
 parent.replaceChildren(el('span',item.title||'短剧'));if(!item.cover)return;
 try{const src=await call('cover',item.cover);if(!src)return;const img=el('img');img.alt=item.title||'短剧封面';img.src=src;img.onload=()=>parent.replaceChildren(img);img.onerror=()=>{};}catch{}
}
function renderCards(list){const target=$('#cards');target.replaceChildren();if(!list.length){target.append(el('div',view==='favorites'?'还没有收藏。打开短剧详情即可收藏。':'未找到短剧，请尝试其他关键词或粘贴分享链接。','empty'));return;}
 for(const item of list){const card=button('',()=>openDetail(item),'card'),cover=el('div',undefined,'poster'),info=el('div',undefined,'card-info');card.setAttribute('aria-label','查看 '+item.title);info.append(el('strong',item.title),el('small',item.total_episodes?item.total_episodes+' 集 · 查看详情':'查看完整集表'));card.append(cover,info);target.append(card);poster(cover,item);}
}
function switchView(next){view=next;for(const n of ['browse','favorites','downloads'])$('#'+n).classList.toggle('active',n===next);$('#library').hidden=next==='downloads';$('#queue').hidden=next!=='downloads';$('#searchForm').hidden=next==='favorites';$('#more').hidden=true;
 $('#heading').textContent=next==='downloads'?'下载任务':next==='favorites'?'收藏的故事，随时回来':'找到想看的那部短剧';
 if(next==='favorites'){$('#resultsLabel').textContent='收藏 '+state.favorites.length+' 部';renderCards(state.favorites);}else if(next==='browse'&&items.length){$('#resultsLabel').textContent='搜索结果 · '+items.length+' 部';renderCards(items);}renderTasks();
}
function updateState(next){state=next;$('#count').textContent=state.tasks.length;$('#path').textContent='保存位置：'+state.directory;$('#detailPath').textContent='保存到 '+state.directory;$('#quality').value=state.quality;if(next.classicAvailable!==undefined){$('#classic').hidden=!next.classicAvailable;$('.aside-bottom>small').hidden=!next.classicAvailable;}if(next.version)$('.version').textContent='v'+next.version+' · openhongguo';if(view==='favorites')renderCards(state.favorites);renderTasks();favoriteLabel();}
function renderTasks(){if(!state)return;const target=$('#tasks');target.replaceChildren();if(!state.tasks.length){target.append(el('div','选择一部短剧，添加你想保存的分集。','empty'));return;}
 for(const t of [...state.tasks].reverse()){
  const row=el('article',undefined,'task');row.dataset.id=t.id;row.dataset.status=t.status;const top=el('div',undefined,'task-top');top.append(el('strong',t.title+' · 第 '+t.episode+' 集'),el('span',t.quality,'badge'));
  const detail=el('div',undefined,'task-detail');detail.append(el('span',t.phase+(t.status==='done'?' · '+(t.receipt.bytes/1024**2).toFixed(1)+' MB':t.total?' · '+(t.bytes/1024**2).toFixed(1)+' / '+(t.total/1024**2).toFixed(1)+' MB':'')));
  if(t.receipt)detail.append(el('div',`${t.receipt.width} × ${t.receipt.height} · ${t.receipt.duration.toFixed(2)} 秒 · 带音轨 · 全片解码通过`));if(t.error)detail.append(el('div',t.error,'error-text'));
  const bar=el('div',undefined,'bar'),fill=el('span');fill.style.width=(Number(t.percent)||0)+'%';bar.append(fill);
  const actions=el('div',undefined,'task-actions'),act=a=>call('task',{id:t.id,action:a});
  if(['running','queued'].includes(t.status))actions.append(button('停止',()=>act('stop')));
  if(['interrupted','failed'].includes(t.status))actions.append(button('继续下载',()=>act('retry')));
  if(t.status==='done')actions.append(button('打开文件',()=>act('open')));
  actions.append(button('打开所在文件夹',()=>act('folder')));row.append(top,detail,bar,actions);target.append(row);
 }
}
function renderEpisodes(){const target=$('#episodes');target.replaceChildren();if(!current)return;for(const e of current.episodes){const b=button('第 '+e.vid_index+' 集',()=>{selected.has(e.vid_index)?selected.delete(e.vid_index):selected.add(e.vid_index);renderEpisodes();},'episode'+(selected.has(e.vid_index)?' selected':''));b.setAttribute('aria-pressed',selected.has(e.vid_index));target.append(b);}$('#selectedCount').textContent='已选 '+selected.size+' / '+current.episodes.length;$('#download').disabled=!selected.size;}
function favoriteLabel(){if(current&&state)$('#favorite').textContent=state.favorites.some(v=>v.series_id===current.series_id)?'★ 已收藏':'☆ 收藏短剧';}
async function openDetail(item){
 const seq=++detailSeq;current=null;selected.clear();$('#title').textContent=item.title||'正在读取短剧…';$('#meta').textContent='正在读取完整集表';$('#description').textContent=item.description||'';$('#episodes').replaceChildren();$('#download').disabled=true;$('#favorite').disabled=true;poster($('#detailCover'),item);if(!$('#detail').open)$('#detail').showModal();
 try{const r=await call('inspect',item.series_id||item.source);if(seq!==detailSeq)return;
  current={...item,...r,title:r.series_title,cover:r.cover||item.cover,description:r.description||item.description,total_episodes:r.episodes.length};
  $('#title').textContent=current.title;$('#meta').textContent='红果短剧 · 全 '+r.episodes.length+' 集';$('#description').textContent=current.description||'选择需要保存的分集，在下方指定下载清晰度。';poster($('#detailCover'),current);$('#favorite').disabled=false;favoriteLabel();renderEpisodes();
 }catch(e){if(seq===detailSeq){$('#meta').textContent='读取失败：'+e.message;notice(e.message,true);}}
}
async function search(more=false){const value=$('#query').value.trim();if(!value)return;switchView('browse');if(/^\d{6,25}$/.test(value)||/https:\/\//i.test(value)){await openDetail({source:value});return;}
 const seq=++searchSeq;query=value;page=more?page+1:1;$('#search').disabled=true;$('#more').disabled=true;$('#resultsLabel').textContent='正在搜索…';
 try{const result=await call('search',{query,page});if(seq!==searchSeq)return;const next=more?[...items,...result.items]:result.items;items=[...new Map(next.map(i=>[i.series_id,i])).values()];renderCards(items);$('#resultsLabel').textContent='搜索结果 · '+items.length+' 部'+(result.warning?' · '+result.warning:'');$('#more').hidden=!result.hasMore;}
 catch(e){$('#resultsLabel').textContent='搜索失败，可重试';notice(e.message,true);if(more)page--;}
 finally{if(seq===searchSeq){$('#search').disabled=false;$('#more').disabled=false;}}
}
$('#searchForm').onsubmit=e=>{e.preventDefault();search();};$('#more').onclick=()=>search(true);
for(const v of ['browse','favorites','downloads'])$('#'+v).onclick=()=>switchView(v);
$('#closeDetail').onclick=()=>{++detailSeq;$('#detail').close();};$('#selectAll').onclick=()=>{if(current)selected=new Set(current.episodes.map(e=>e.vid_index));renderEpisodes();};$('#clearSelection').onclick=()=>{selected.clear();renderEpisodes();};
$('#favorite').onclick=action(()=>call('favorite',current));$('#quality').onchange=action(()=>call('quality',$('#quality').value));
$('#download').onclick=action(async()=>{if(!current||!selected.size)return;$('#download').disabled=true;try{const ids=await call('enqueue',{seriesId:current.series_id,episodes:[...selected].sort((a,b)=>a-b),quality:$('#quality').value});$('#detail').close();switchView('downloads');notice(ids.length?'已加入 '+ids.length+' 集，开始顺序下载':'所选分集已在队列中或已经完成，无需重复下载');}finally{$('#download').disabled=!selected.size;}});
for(const id of ['directory','changeDirectory'])$('#'+id).onclick=action(()=>call('directory'));$('#openDirectory').onclick=action(()=>call('open-directory'));$('#classic').onclick=action(()=>call('classic'));
api.onState(updateState);call('state').then(updateState).catch(e=>notice(e.message,true));
