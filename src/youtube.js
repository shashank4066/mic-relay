// Optional YouTube song picker. Available when the page is served by the bundled launcher (server.cjs).
let helperPromise=null,helperStatus;
function checkHelper(){
 if(helperPromise)return helperPromise;
 if(!/^https?:$/.test(location.protocol))return Promise.resolve(helperStatus=null);
 helperPromise=(async()=>{
  try{
   const res=await fetch('api/status',{cache:'no-store'});
   if(!res.ok)return helperStatus=null;
   const data=await res.json();
   helperStatus=data&&data.ok?data:null;
  }catch{helperStatus=null}
  return helperStatus;
 })();
 return helperPromise;
}
function parseYoutubeId(text){
 const s=String(text||'').trim();
 if(/^[A-Za-z0-9_-]{11}$/.test(s))return s;
 const match=s.match(/(?:youtu\.be\/|\/shorts\/|\/embed\/|\/live\/|\/v\/|[?&]v=)([A-Za-z0-9_-]{11})/);
 if(match)return match[1];
 try{
  const url=new URL(s);
  if(/(^|\.)youtube(?:-nocookie)?\.com$/.test(url.hostname)){
   const v=url.searchParams.get('v');
   if(v&&/^[A-Za-z0-9_-]{11}$/.test(v))return v;
  }
 }catch{}
 return null;
}
async function ytJson(path){
 let res;
 try{res=await fetch(path,{cache:'no-store'})}catch{throw Error('Could not reach the local launcher. Start it with "node server.cjs" and reload.')}
 let data=null;try{data=await res.json()}catch{}
 if(!res.ok)throw Error((data&&data.error)||('Request failed ('+res.status+').'));
 return data;
}
async function fetchYoutubeAudio(id){
 let res;
 try{res=await fetch('api/youtube/audio/'+encodeURIComponent(id))}
 catch{throw Error('Could not reach the local launcher. Start it with "node server.cjs" and reload.')}
 if(!res.ok){
  let message='';
  try{message=(await res.json()).error||''}catch{}
  throw Error(message||'Could not fetch this song from YouTube.');
 }
 const type=(res.headers.get('content-type')||'audio/mp4').split(';')[0].trim()||'audio/mp4';
 const blob=await res.blob();
 const ext=/webm/.test(type)?'.webm':/ogg/.test(type)?'.ogg':/mpeg/.test(type)?'.mp3':/aac/.test(type)?'.aac':'.m4a';
 return {blob,type,ext};
}
function karaokeBusyLabel(info){
 const message=String(info&&info.message||'');
 if(/install|setting up|creating/i.test(message))return 'Setting up vocal remover…';
 if(/download/i.test(message))return 'Downloading vocal model…';
 const pct=Math.max(0,Math.min(100,Number(info&&info.progress)||0));
 return pct>=8&&pct<100?'Separating vocals… '+pct+'%':'Separating vocals…';
}
async function fetchInstrumental(url){
 let res;
 try{res=await fetch(url)}catch{throw Error('Could not download the karaoke backing from the local launcher.')}
 if(!res.ok){let message='';try{message=(await res.json()).error||''}catch{};throw Error(message||'Could not download the karaoke backing.')}
 const type=(res.headers.get('content-type')||'audio/mp4').split(';')[0].trim()||'audio/mp4';
 const blob=await res.blob();
 const ext=/wav/.test(type)?'.wav':'.m4a';
 return {blob,type,ext};
}
async function separateAudio(blob,onProgress){
 let res;
 try{res=await fetch('api/separate',{method:'POST',headers:{'Content-Type':blob.type||'application/octet-stream'},body:blob})}
 catch{throw Error('Could not reach the local launcher for karaoke backing. Start it with "node server.cjs" and reload.')}
 let data=null;try{data=await res.json()}catch{}
 if(!res.ok)throw Error((data&&data.error)||('Vocal separation failed ('+res.status+').'));
 if(onProgress&&data)onProgress(data);
 for(let attempt=0;data&&data.status!=='ready';attempt++){
  if(data.status==='error')throw Error(data.error||data.message||'Vocal separation failed.');
  if(!data.jobId)throw Error(data.message||'Vocal separation did not start.');
  if(attempt>=1800)throw Error('Vocal separation is taking too long. Try again in a moment.');
  await new Promise(resolve=>setTimeout(resolve,attempt<4?400:800));
  let next=null;
  try{
   const r=await fetch('api/separate/status/'+encodeURIComponent(data.jobId),{cache:'no-store'});
   next=await r.json().catch(()=>null);
   if(!r.ok)throw Error((next&&next.error)||'Vocal separation failed.');
  }catch(error){
   if(error&&error.message&&!/failed to fetch|network|load failed/i.test(error.message))throw error;
   throw Error('Lost contact with the vocal remover. Is the local launcher still running?');
  }
  data=next;
  if(onProgress&&data)onProgress(data);
 }
 if(!data||!data.url)throw Error('Vocal separation did not return a backing track.');
 return await fetchInstrumental(data.url);
}
function mountYoutubePicker({isAlive,getLyrics,hint}){
 const form=$('ytForm'),input=$('ytQuery'),go=$('ytGo'),list=$('ytList'),none=$('ytNone'),block=$('ytBlock'),warn=$('ytWarn'),checking=$('ytChecking'),ui=$('ytUi');
 const items=new Map();
 let selected=null,searchToken=0,lyricsToken=0,autoLyrics='',ready=false,busy=false;
 function status(message){if(hint)hint.textContent=message?'· '+message:'· Optional'}
 function notice(message){none.textContent=message||'';none.hidden=!message}
 function blocked(html){block.innerHTML=html;block.hidden=false;ui.hidden=true;ready=false}
 function itemHtml(r){
  return '<button type="button" class="ytitem" role="option" aria-selected="'+(selected&&selected.id===r.id?'true':'false')+'" data-id="'+esc(r.id)+'">'+
   '<img src="'+esc(r.thumb||('api/thumb/'+r.id))+'" alt="" loading="lazy" width="104" height="58">'+
   '<span class="yttext"><strong dir="auto">'+esc(r.title)+'</strong><small>'+esc([r.uploader,r.durationText||time(r.duration||0),r.views].filter(Boolean).join(' · '))+'</small></span>'+ico('check')+'</button>';
 }
 function render(title,rows){
  items.clear();
  for(const r of rows)items.set(r.id,r);
  list.innerHTML=(title?'<div class="ytgroup">'+esc(title)+'</div>':'')+rows.map(itemHtml).join('');
  list.scrollTop=0;
 }
 function markSelection(){
  list.querySelectorAll('.ytitem').forEach(button=>button.setAttribute('aria-selected',String(!!selected&&button.dataset.id===selected.id)));
 }
 async function fillLyrics(item){
  const t=++lyricsToken;
  status('Looking up lyrics…');
  try{
   const params=new URLSearchParams({id:item.id,title:item.title||'',artist:item.uploader||'',duration:String(item.duration||0)});
   const result=await ytJson('api/lyrics?'+params);
   if(t!==lyricsToken||!isAlive())return;
   const area=getLyrics();
   if(result.found&&result.lyrics){
    if(!area.value.trim()||area.value===autoLyrics){area.value=result.lyrics;autoLyrics=result.lyrics}
    status(result.synced?'Synced lyrics from LRCLIB':'Plain lyrics from LRCLIB · set timings in Lyrics & parts');
   }else status('No lyrics found · paste your own or load an LRC file');
  }catch{
   if(t===lyricsToken&&isAlive())status('Lyrics lookup failed · you can still paste lyrics');
  }
 }
 function choose(item){
  if(!item)return;
  selected=item;markSelection();fillLyrics(item);
 }
 list.addEventListener('click',event=>{
  const button=event.target.closest('.ytitem');
  if(button)choose(items.get(button.dataset.id));
 });
 list.addEventListener('keydown',event=>{
  if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
  const buttons=[...list.querySelectorAll('.ytitem')];if(!buttons.length)return;
  event.preventDefault();
  const at=buttons.indexOf(document.activeElement);
  const next=Math.min(buttons.length-1,Math.max(0,at+(event.key==='ArrowDown'?1:-1)));
  buttons[at<0&&event.key==='ArrowUp'?buttons.length-1:next].focus();
 });
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!ready||busy)return;
  const query=input.value.trim();
  if(!query){input.focus();return}
  busy=true;go.disabled=true;go.textContent='Searching…';$('err').textContent='';
  const t=++searchToken;
  try{
   const videoId=parseYoutubeId(query);
   let results,heading='';
   if(videoId){
    const data=await ytJson('api/youtube/info?id='+encodeURIComponent(videoId));
    results=[data.result];heading='Video from your link';
   }else{
    const data=await ytJson('api/youtube/search?q='+encodeURIComponent(query));
    results=data.results||[];
   }
   if(t!==searchToken||!isAlive())return;
   if(!results.length){items.clear();list.innerHTML='';notice('No videos matched “'+query+'”. Try different words.');return}
   notice('');ui.hidden=false;block.hidden=true;
   if(!selected||!results.some(r=>r.id===selected.id)){selected=null;status('')}
   render(heading,results);
   if(videoId)choose(results[0]);
  }catch(error){
   if(t===searchToken&&isAlive())$('err').textContent=error.message;
  }finally{
   if(t===searchToken){busy=false;go.disabled=false;go.textContent='Search'}
  }
 };
 async function loadRecent(){
  try{
   const data=await ytJson('api/youtube/recent');
   if(!isAlive()||searchToken||!ready)return;
   if(data.results&&data.results.length)render('Recently loaded',data.results);
  }catch{}
 }
 async function init(){
  const info=await checkHelper();
  if(!isAlive())return;
  checking.hidden=true;
  if(!info){
   blocked('YouTube search needs the bundled local launcher. In the game folder run <code>node server.cjs</code> and open the address it prints. You can still load audio files from your device.');
   return;
  }
  if(!info.ytdlp||!info.ytdlp.available){
   blocked('yt-dlp was not found, so songs cannot be fetched from YouTube. Install it with <code>python -m pip install -U yt-dlp</code>, restart <code>node server.cjs</code> and reopen this page. You can still load audio files from your device.');
   return;
  }
  ready=true;block.hidden=true;ui.hidden=false;
  if(info.ytdlp.outdated){warn.textContent='yt-dlp '+info.ytdlp.version+' is older than '+info.ytdlp.minVersion+'. If downloads fail, update it with: python -m pip install -U yt-dlp';warn.hidden=false}
  loadRecent();
 }
 init();
 return {
  get selected(){return selected},
  get ready(){return ready},
  lookupLyrics:fillLyrics,
  focus(){if(ready)input.focus()}
 };
}
