const show=$('show');
let token=0,raf=0,ctx=null,backing=null,groups=[],turn=0,source=null,stream=null,input=null,processor=null,silent=null,playback=null,vocalsUrl='',roundVersion=0,liveInit=false,finishCapture=null;
function stopAudio(){
 token++;finishCapture=null;cancelAnimationFrame(raf);
 music.pause();music.playbackRate=1;if(playback){playback.pause();playback=null}
 if(source){source.onended=null;try{source.stop()}catch{}source.disconnect();source=null}
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
 if(input){input.disconnect();input=null}
 if(processor){if(processor.port){processor.port.onmessage=null;processor.port.close()}else processor.onaudioprocess=null;processor.disconnect();processor=null}
 if(silent){silent.disconnect();silent=null}
}
function resetShow(){
 stopAudio();roundVersion++;
 if(ctx){ctx.close().catch(()=>{});ctx=null}
 backing=null;groups=[];turn=0;liveInit=false;
 if(vocalsUrl){URL.revokeObjectURL(vocalsUrl);vocalsUrl=''}
}
function begin(){
 resetShow();$('lobby').hidden=true;show.hidden=false;$('help').hidden=mode!=='practiceMode';$('toast').hidden=true;window.scrollTo(0,0);
 if(mode==='practiceMode')live();
 else if(mode==='partsMode')prepTakes();
 else{
  groups=[{from:0,to:song.rows.length,start:0,end:song.duration,p:song.rows[0].p,data:null}];
  recordTurn()
 }
}
function quit(){
 if(scene==='live')pauseLive();
 if(scene==='capturing'){if(finishCapture){finishCapture(true);return}if(mode==='continuous'){home();return}ready()}
 if(scene==='record'||scene==='listen')stopReview();
 if((scene==='record'||scene==='finish'||scene==='listen')&&groups.some(g=>g.data)){
  playback?.pause();
  dialog('Leave this round?','<p>Returning to setup will clear the recording. Save a WAV first if you want to keep it.</p>',button('stay','Stay')+button('leave','Leave round','home','primary'));
  $('stay').onclick=closeDialog;$('leave').onclick=()=>{closeDialog();home()};return
 }
 home()
}
function topbar(label){return '<div class="showhead"><button class="link" id="exit">'+ico('home')+'Setup</button><h3 dir="auto">'+esc(song.title)+'</h3><span class="counter" id="counter">'+label+'</span></div>'}
function tag(p){return '<div class="tag" style="--tag:'+hue(p)+'">'+(p===-1?ico('people'):face(p))+'<span dir="auto">'+esc(who(p))+'</span></div>'}
function setTag(p){$('badge').innerHTML=tag(p);$('stage').style.setProperty('--tint',hue(p))}
function stageHTML(){return '<div class="stage" id="stage"><div id="badge"></div><div id="cue"></div><h2 id="active" dir="auto"></h2><div id="meter"><div id="fill"></div></div><div class="next" id="next"></div></div>'}
function words(text){return text.split(/\s+/).map(s=>'<span>'+esc(s)+'</span>').join(' ')}
function cueSize(text){
 const k=text.length>170?.49:text.length>96?.64:text.length>50?.8:1;
 $('active').style.fontSize='clamp('+(1.7*k)+'rem,'+(4.7*k)+'vw,'+(3.6*k)+'rem)';
}
let activeLine=-99,lit=-1;
function display(t,from=0,to=song.rows.length){
 const rows=song.rows;let n=from-1;
 while(n+1<to&&rows[n+1].t<=t)n++;
 const waiting=n<from;
 const current=rows[waiting?from:n],next=n+1<to?rows[n+1]:null;
 const end=rows[n+1]?.t??song.duration;
 const progress=waiting?0:limit((t-current.t)/(end-current.t),0,1);
 if(activeLine!==n){
  activeLine=n;lit=-1;const title=current.text;
  setTag(current.p);$('active').innerHTML=words(title);cueSize(title);
  $('active').classList.toggle('waiting',waiting);
  if(scene==='live')$('counter').textContent='Line '+(waiting?1:n+1)+' / '+rows.length;
  $('next').innerHTML=waiting?'Sing when the countdown ends':next?'<b>Up next · '+esc(who(next.p))+'</b> &nbsp; <span dir="auto">'+esc(next.text)+'</span>':scene==='live'||mode==='continuous'?'Last line!':turn+1<groups.length?'Pass to '+esc(who(groups[turn+1].p))+' after this turn':'Last turn!';
 }
 const cue=waiting?'Get ready · '+Math.ceil(current.t-t):scene==='capturing'?'Recording':current.p===-1?'All together!':'Sing now!';
 if($('cue').dataset.msg!==cue){$('cue').dataset.msg=cue;$('cue').innerHTML=(!waiting&&scene==='capturing'?'<span id="red"></span>':'')+esc(cue)}
 const spans=$('active').children;
 const newLit=waiting?-1:Math.min(spans.length-1,Math.floor(progress*spans.length*1.1));
 if(lit!==newLit){for(let i=0;i<spans.length;i++)spans[i].classList.toggle('lit',i===newLit);lit=newLit}
 $('fill').style.transform='scaleX('+(waiting?limit(1-(current.t-t)/Math.max(1,Math.min(4,current.t||3)),0,1):progress)+')';
}
function live(){
 scene='live';activeLine=-99;music.volume=.82;music.currentTime=0;
 show.innerHTML=topbar('Line 1 / '+song.rows.length)+stageHTML()+'<div class="transport"><button id="playlive" class="round" aria-label="Pause">'+ico('pause')+'</button><div class="bar"><span id="elapsed">0:00</span><input aria-label="Song position" type="range" min="0" max="'+song.duration+'" value="0" step=".01" id="position"><span>'+time(song.duration)+'</span></div><button class="btn" id="again">'+ico('replay')+'Restart</button></div>';
 $('exit').onclick=quit;$('again').onclick=()=>{stopAudio();live()};
 $('position').oninput=e=>{music.currentTime=+e.target.value;preroll=0;liveInit=true;drawLive()};
 $('playlive').onclick=()=>liveRunning?pauseLive():resumeLive();
 preroll=Math.max(0,3-song.rows[0].t);liveInit=false;liveRunning=false;resumeLive();
}
let preroll=0,before=0,liveRunning=false;
function drawLive(){
 const t=preroll>0?-preroll:music.currentTime;
 display(t);$('position').value=music.currentTime;$('elapsed').textContent=time(music.currentTime);
}
function liveFrame(){
 if(scene!=='live'||!liveRunning)return;
 let now=performance.now();
 if(preroll>0){preroll=Math.max(0,preroll-(now-before)/1000);before=now}
 if(preroll<=0&&!liveInit){liveInit=true;playSong()}
 drawLive();raf=requestAnimationFrame(liveFrame)
}
function playSong(){
 const id=token;music.play().catch(e=>{if(id===token&&scene==='live'&&liveRunning&&e.name!=='AbortError'){pauseLive();toast('Press Play to start audio in this browser.')}})
}
function pauseLive(){
 liveRunning=false;music.pause();cancelAnimationFrame(raf);
 if(!$('playlive'))return;
 $('playlive').innerHTML=ico('play');$('playlive').setAttribute('aria-label','Resume');$('cue').textContent='Paused';$('cue').dataset.msg='';
}
function resumeLive(){
 if(liveRunning)return;
 liveRunning=true;before=performance.now();$('playlive').innerHTML=ico('pause');$('playlive').setAttribute('aria-label','Pause');
 if(liveInit)playSong();liveFrame()
}
function finishLive(){if(scene!=='live')return;stopAudio();scene='finish';finishPractice()}
document.addEventListener('keydown',e=>{
 if(modal.open||e.repeat||scene!=='live')return;
 if(e.code==='Space'&&!['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)){
  e.preventDefault();liveRunning?pauseLive():resumeLive()
 }
});
document.addEventListener('visibilitychange',()=>{
 if(!document.hidden)return;
 if(scene==='live'&&liveRunning)pauseLive();
 if(scene==='capturing'){
  if(finishCapture)finishCapture(true,false);
  else if(mode==='continuous')home();
  else ready('Recording stopped when you switched away.')
 }
 if(scene==='listen')stopReview();
});
function stats(rows){
 return singers.map(s=>({id:s.id,total:rows.filter(r=>r.p===s.id||r.p===-1).length})).filter(s=>s.total).map(s=>'<div class="stat" style="--tag:'+hue(s.id)+'">'+face(s.id)+esc(who(s.id))+' · '+s.total+(s.total===1?' line':' lines')+'</div>').join('');
}
function finishPractice(){
 show.innerHTML=topbar('Practice complete')+'<div class="finish"><img alt="" id="artcopy"><h2>Take a bow!</h2><div class="inline">'+stats(song.rows)+'</div><p>Practice is mic-free. Record your next round to hear it back.</p><div class="inline">'+button('repeat','Practice again','replay')+button('doRecord','Record live','mic','primary')+'</div></div>';
 $('artcopy').src=$('art').src;$('exit').onclick=quit;
 $('repeat').onclick=begin;$('doRecord').onclick=()=>{setMode('continuous');begin()};
}
function recordedGroups(){
 const done=[];
 for(const g of groups){if(!g.data)break;done.push(g);if(!g.complete)break}
 return done;
}
function finishRecording(){
 const takes=recordedGroups();
 if(!takes.length){if(mode==='continuous')home();else ready();return}
 stopAudio();scene='finish';
 const last=takes.at(-1),sr=backing.sampleRate,beginAt=takes[0].start;
 const endAt=last.start+last.data.length/sr;
 const partial=takes.length<groups.length||!last.complete;
 const rows=song.rows.filter(r=>r.t<endAt&&r.t>=beginAt);
 const length=endAt-beginAt;
 const duration=length<1?length.toFixed(1)+' s':time(length);
 const badge=partial?'Ended early':'Complete';
 const retry=mode==='continuous'?'Sing again':partial?'Return to turns':'Review turns';
 const castHTML=rows.length?rows.map((r,i)=>'<div class="castline" data-i="'+i+'" style="--tag:'+hue(r.p)+'"><span class="castwho">'+(r.p===-1?ico('people'):face(r.p))+'<b dir="auto">'+esc(who(r.p))+'</b></span><span class="casttext" dir="auto">'+esc(r.text)+'</span></div>').join(''):'<p class="castempty">No lyric lines fall inside this recording.</p>';
 show.innerHTML=topbar(badge)+'<div class="finish replay"><img alt="" id="artcopy"><h2>Your recording is ready!</h2><div class="inline breakdown">'+stats(rows)+'</div>'+
  '<div class="player"><div class="between"><strong id="listenLabel">Your replay</strong><span id="clipDuration">'+duration+' recorded</span></div>'+
  '<div class="listenrow"><button id="listen" class="btn primary">'+ico('play')+'Start listening</button><div class="bar"><span id="listenTime">0:00</span><input id="listenSeek" type="range" min="0" max="'+Math.max(0,length).toFixed(2)+'" value="0" step="0.01" aria-label="Replay position" disabled><span id="listenTotal">'+time(length)+'</span></div></div>'+
  '<audio id="vocals" preload="auto"></audio><label class="backingSwitch"><input id="along" type="checkbox"'+(song.karaoke?' checked':'')+'> Hear '+(song.karaoke?'the karaoke backing':'the song')+' during replay</label></div>'+
  '<div class="castbox"><div class="casthead"><strong>Who sang what</strong><span>Follow along while it plays</span></div><div class="cast" id="cast">'+castHTML+'</div></div>'+
  '<p class="muted">'+(song.karaoke?'Press Start listening to replay your voice with the karaoke backing. Save the full mix to keep your own version, or save just the vocals.':'Press Start listening to replay. The WAV saves only your microphone audio, so save it before leaving this round.')+'</p><div class="inline">'+button('redo',retry,'replay')+button('savewav','Save vocals WAV','download',song.karaoke?'':'primary')+(song.karaoke&&backing?button('savemix','Save full mix','notes','primary'):'')+'</div></div>';
 $('artcopy').src=$('art').src;$('exit').onclick=quit;
 if(vocalsUrl)URL.revokeObjectURL(vocalsUrl);
 vocalsUrl=URL.createObjectURL(makeWav(takes));
 // The separate guide follows the microphone recording and never enters its audio graph.
 const vocals=$('vocals'),along=$('along'),listen=$('listen'),seek=$('listenSeek'),posEl=$('listenTime'),totalEl=$('listenTotal'),label=$('listenLabel'),castEl=$('cast');
 playback=vocals;
 let castActive=-1;
 const sync=(seek=false)=>{
  if(playback!==vocals)return;
  if(!along.checked||vocals.paused||vocals.ended||vocals.seeking){music.pause();return}
  const wanted=beginAt+vocals.currentTime;
  if(wanted>=song.duration){music.pause();return}
  if(seek||Math.abs(music.currentTime-wanted)>.09)music.currentTime=wanted;
  music.volume=song.karaoke?.55:.45;music.playbackRate=vocals.playbackRate;
  if(music.paused)music.play().catch(e=>{if(playback===vocals&&e.name!=='AbortError'){along.checked=false;toast('Backing playback unavailable. Your recording is safe.')}});
 };
 const paint=()=>{
  if(playback!==vocals)return;
  const max=Number.isFinite(vocals.duration)&&vocals.duration>0?vocals.duration:length;
  const t=limit(vocals.currentTime||0,0,max);
  if(!seek.matches(':active'))seek.value=String(t);
  posEl.textContent=time(t);
  let idx=-1;
  for(let i=0;i<rows.length&&rows[i].t<=beginAt+t+.02;i++)idx=i;
  if(idx!==castActive){
   const old=castEl.querySelector('.castline.on');if(old)old.classList.remove('on');
   castActive=idx;
   const cur=castEl.querySelector('.castline[data-i="'+idx+'"]');
   if(cur){
    cur.classList.add('on');
    const box=castEl.getBoundingClientRect(),item=cur.getBoundingClientRect();
    if(item.top<box.top+4||item.bottom>box.bottom-4)castEl.scrollTop+=(item.top-box.top)-(castEl.clientHeight-item.height)/2;
   }
  }
 };
 const refresh=()=>{
  if(playback!==vocals)return;
  if(vocals.ended){listen.innerHTML=ico('replay')+'Listen again';label.textContent='Finished'}
  else if(!vocals.paused){listen.innerHTML=ico('pause')+'Pause';label.textContent='Now playing'}
  else if((vocals.currentTime||0)>.05){listen.innerHTML=ico('play')+'Resume';label.textContent='Paused'}
  else{listen.innerHTML=ico('play')+'Start listening';label.textContent='Your replay'}
 };
 const frame=()=>{
  if(playback!==vocals||vocals.paused||vocals.ended)return;
  paint();raf=requestAnimationFrame(frame);
 };
 listen.onclick=()=>{
  if(playback!==vocals)return;
  if(vocals.paused||vocals.ended){
   if(vocals.ended||(Number.isFinite(vocals.duration)&&vocals.currentTime>=vocals.duration-.02))vocals.currentTime=0;
   const p=vocals.play();
   if(p&&p.catch)p.catch(e=>{if(playback===vocals&&e.name!=='AbortError')toast('Could not play the recording.')});
  }else vocals.pause();
 };
 seek.oninput=()=>{
  if(playback!==vocals||!Number.isFinite(vocals.duration)||vocals.readyState<1)return;
  vocals.currentTime=+seek.value;paint();
 };
 along.onchange=()=>sync(true);
 vocals.onloadedmetadata=()=>{
  if(playback!==vocals)return;
  seek.disabled=false;
  if(Number.isFinite(vocals.duration)){seek.max=String(vocals.duration);totalEl.textContent=time(vocals.duration)}
 };
 vocals.onplay=()=>{if(playback!==vocals)return;sync(true);refresh();cancelAnimationFrame(raf);frame()};
 vocals.onplaying=()=>sync(true);
 vocals.onseeked=()=>{sync(true);paint()};
 vocals.onratechange=()=>sync(true);
 vocals.ontimeupdate=()=>{if(playback!==vocals)return;sync();paint()};
 vocals.onwaiting=vocals.onseeking=()=>{if(playback===vocals)music.pause()};
 vocals.onpause=vocals.onended=()=>{if(playback!==vocals)return;music.pause();refresh();paint()};
 vocals.src=vocalsUrl;
 refresh();paint();
 $('savewav').onclick=()=>{
  const a=document.createElement('a');a.href=vocalsUrl;
  a.download=(song.title+' - Vocals'+(partial?' (partial)':'')+'.wav').replace(/[\\/:*?"<>|]/g,'_');
  document.body.append(a);a.click();a.remove()
 };
 const savemix=$('savemix');
 if(savemix)savemix.onclick=()=>{
  try{
   const link=document.createElement('a');link.href=URL.createObjectURL(makeMixWav(takes,backing,beginAt));
   link.download=(song.title+' - Full mix'+(partial?' (partial)':'')+'.wav').replace(/[\\/:*?"<>|]/g,'_');
   document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),20000);
  }catch(e){toast('Could not create the mixed song.')}
 };
 $('redo').onclick=()=>{
  if(mode==='continuous'){
   vocals.pause();
   dialog('Record again?','<p>Save your WAV first if you want to keep this recording.</p>',button('stay','Stay')+button('newround','Start over','replay','primary'));
   $('stay').onclick=closeDialog;$('newround').onclick=()=>{closeDialog();begin()};return
  }
  turn=partial?Math.min(groups.length-1,takes.length-(last.complete?0:1)):0;ready()
 };
 window.scrollTo(0,0);
}
async function getBacking(){
 if(backing)return;
 const file=song.file;
 if(song.duration>900)throw Error('Please use a track under 15 minutes for recording. Longer tracks can still be played live.');
 const ac=ctx,version=roundVersion;
 const raw=file?await file.arrayBuffer():Uint8Array.from(atob(demoUrl.split(',')[1]),s=>s.charCodeAt(0)).buffer;
 const data=await ac.decodeAudioData(raw);
 if(version===roundVersion)backing=data;
}
function prepTakes(){
 scene='record';groups=[];
 song.rows.forEach((r,i)=>{
  const prev=groups.at(-1);
  if(prev&&prev.p===r.p){prev.to=i+1;prev.end=song.rows[i+1]?.t??song.duration}
  else groups.push({from:i,to:i+1,p:r.p,start:r.t,end:song.rows[i+1]?.t??song.duration,data:null})
 });
 turn=0;ready()
}
function ready(note=''){
 stopAudio();scene='record';
 const g=groups[turn],has=!!g.data;
 const label=has?(g.complete?'Take saved':'Partial take'):turn?'Pass the mic':'First up';
 const text=song.rows.slice(g.from,g.to).map(r=>'<div dir="auto">'+esc(r.text)+'</div>').join('');
 const prev=turn?button('previous','Previous'):'';
 const final=turn===groups.length-1;
 const canEnd=recordedGroups().length>0;
 const next=g.complete&&!final?button('advance','Next turn','check','primary'):'';
 const finish=canEnd?button('endRound',final&&g.complete?'Listen to recording':'Finish & listen','headphones',final&&g.complete?'primary':''):'';
 let hint=has?g.complete?'Listen to your vocals or record this part again.':'Retake this part to keep going, or listen to your recording so far.':'Use headphones. Your mic turns on when you press Record.';
 show.innerHTML=topbar('Turn '+(turn+1)+' / '+groups.length)+'<div class="stage take" style="--tint:'+hue(g.p)+'"><div id="cue">'+label+' · '+time(g.start)+' – '+time(g.end)+'</div>'+tag(g.p)+'<div id="parttext">'+text+'</div><p id="retryNote" role="status">'+esc(note||hint)+'</p></div><div class="transport">'+prev+button('practice',has?'Listen':'Practice','play')+button('recordNow',has?'Retake':'Record','mic',g.complete?'':'primary')+next+finish+'</div>';
 $('exit').onclick=quit;$('practice').onclick=review;$('recordNow').onclick=recordTurn;
 if(turn)$('previous').onclick=()=>{turn--;ready()};
 if(next)$('advance').onclick=()=>{turn++;ready()};
 if(canEnd)$('endRound').onclick=()=>finishRecording();
}
async function audioReady(){
 if(!ctx)ctx=new AudioContext({latencyHint:'interactive'});
 if(ctx.state!=='running')await ctx.resume();
 await getBacking()
}
function playSlice(buffer,start,end,when,gain=1){
 const s=ctx.createBufferSource(),level=ctx.createGain();s.buffer=buffer;level.gain.value=gain;
 s.connect(level);level.connect(ctx.destination);s.start(when,start,end-start);return s;
}
function stopReview(){
 if(scene==='listen')ready();
}
async function review(){
 if(scene==='listen'){ready();return}
 stopAudio();const id=token,g=groups[turn];scene='listen';
 $('practice').innerHTML=ico('stop')+'Stop';
 try{
  await audioReady();if(id!==token)return;
  const pre=g.data?0:Math.min(2,g.start);
  const start=g.start-pre,end=g.end;
  const buffer=g.data?vocalPart(g):backing;
  const when=ctx.currentTime+.06;
  source=playSlice(buffer,g.data?0:start,g.data?buffer.duration:end,when,g.data?1:.82);
  source.onended=()=>{if(id===token)ready()};
  const el=$('parttext');function tick(){
   if(id!==token)return;
   const pos=ctx.currentTime-when+start;
   $('retryNote').textContent=pos<g.start?'Get ready · '+Math.ceil(g.start-pos):g.data?'Playing your take':'Practice · Mic off';
   [...el.children].forEach((child,i)=>child.style.opacity=pos>=song.rows[g.from+i].t&&pos<(song.rows[g.from+i+1]?.t??song.duration)?'1':'.52');
   raf=requestAnimationFrame(tick)
  }tick()
 }catch(e){if(id===token)ready('Could not play this part. '+e.message)}
}
function micError(e){
 if(e.name==='NotAllowedError'||e.name==='SecurityError')return 'Microphone access was blocked. Allow it in your browser or choose Practice to sing without recording.';
 if(e.name==='NotFoundError'||e.name==='NotReadableError')return 'No available microphone. Connect one or return to Setup to sing live.';
 return e.message||'Could not start recording. Try Chrome or Edge, or use Practice.'
}
function captureError(note){
 stopAudio();
 if(mode!=='continuous'){ready(note);return}
 home();
 dialog('Recording stopped','<p>'+esc(note)+'</p>',button('noMic','Practice')+button('retryMic','Try again','mic','primary'));
 $('noMic').onclick=()=>{closeDialog();setMode('practiceMode');begin()};
 $('retryMic').onclick=()=>{closeDialog();begin()}
}
async function recordTurn(){
 stopAudio();const id=token,g=groups[turn],continuous=mode==='continuous';scene='capturing';
 const title=continuous?'Live recording':'Turn '+(turn+1)+' / '+groups.length;
 show.innerHTML=topbar(title)+stageHTML()+'<div class="transport capture"><div class="recTime" id="recTime">Waiting for mic</div><button id="pauseTake" class="btn" disabled>'+ico('pause')+'Pause</button>'+(!continuous?button('cancelTake','Cancel take','close'):'')+button('stopTake','Finish & listen','stop','primary')+'</div>';
 const stop=$('stopTake'),pause=$('pauseTake');
 stop.disabled=true;
 $('exit').onclick=quit;if(!continuous)$('cancelTake').onclick=()=>ready();
 setTag(g.p);$('active').textContent='Getting your mic ready…';$('cue').textContent='Check microphone access';
 try{
  if(!navigator.mediaDevices?.getUserMedia)throw Error('Microphone access is unavailable. Open the game in Chrome or Edge, or choose Practice.');
  await audioReady();if(id!==token)return;
  const mic=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
  if(id!==token){mic.getTracks().forEach(t=>t.stop());return}
  stream=mic;
  const ac=ctx,sr=ac.sampleRate;
  const data=new Float32Array(Math.max(1,Math.round((g.end-g.start)*sr)));
  input=ac.createMediaStreamSource(mic);silent=ac.createGain();silent.gain.value=0;silent.connect(ac.destination);
  let start=Infinity,peak=0,written=0,lastSample=0,paused=false,finished=false;
  function append(block,t){
   if(id!==token||!Number.isFinite(start))return;
   const offset=Math.round((t-start)*sr),lo=Math.max(0,-offset),hi=Math.min(block.length,data.length-offset);
   if(hi<=lo)return;
   data.set(block.subarray(lo,hi),Math.max(0,offset));written+=hi-lo;lastSample=Math.max(lastSample,offset+hi);
   for(let i=lo;i<hi;i++)peak=Math.max(peak,Math.abs(block[i]))
  }
  if(ac.audioWorklet){
   try{
    if(!ac.micModule){
     const workerText="class VocalCapture extends AudioWorkletProcessor{process(inputs){const a=inputs[0][0];if(a)this.port.postMessage([currentTime,a]);return true}} registerProcessor('relay-capture',VocalCapture)";
     await ac.audioWorklet.addModule('data:text/javascript;base64,'+btoa(workerText));ac.micModule=true;
    }
    if(id!==token)return;
    processor=new AudioWorkletNode(ac,'relay-capture');processor.port.onmessage=e=>append(e.data[1],e.data[0]);
   }catch{if(id!==token)return;processor=null}
  }
  if(!processor){
   processor=ac.createScriptProcessor(1024,1,1);processor.onaudioprocess=e=>append(e.inputBuffer.getChannelData(0),ac.currentTime-e.inputBuffer.duration)
  }
  input.connect(processor);processor.connect(silent);
const countIn=continuous?Math.max(0,3-song.rows[0].t):3;
  start=ac.currentTime+countIn+.06;
  const lead=continuous?0:Math.min(g.start,3);
  source=playSlice(backing,g.start-lead,g.end,start-lead,.74);
  activeLine=-99;
  const prior=turn>0&&!!groups[turn-1].data;
  const save=(early=false)=>{
   if(finished||id!==token)return;
   finished=true;
   const elapsed=Math.max(0,ac.currentTime-start);
   const n=early?Math.min(data.length,lastSample,Math.round(elapsed*sr)):data.length;
   const complete=!early||elapsed>=g.end-g.start;
   if(written&&n>0){
    // Keep the whole performance exactly up to the stop mark, even during a quiet passage.
    g.data=n<data.length?data.slice(0,n):data;g.peak=peak;g.complete=complete;
    if(!complete)for(const later of groups.slice(turn+1)){later.data=null;later.complete=false}
   }else if(!prior&&!g.data){
    captureError('No microphone audio arrived. Check your input device, then try again.');return
   }
   if(early||continuous){finishRecording();if(peak<.0003&&written)toast('The microphone was silent. Check your input before recording again.');return}
   ready(peak<.01?'That take was quiet. Listen before you continue.':'')
  };
  finishCapture=save;
  stop.onclick=()=>save(true);
  const track=mic.getAudioTracks()[0];
  track.onended=()=>{if(id===token)save(true)};
  pause.disabled=false;
  pause.onclick=async()=>{
   if(id!==token||finished)return;
   pause.disabled=true;
   try{
    if(paused){
     track.enabled=true;await ac.resume();if(id!==token)return;paused=false;
     pause.innerHTML=ico('pause')+'Pause';$('cue').dataset.msg='';
    }else{
     await ac.suspend();if(id!==token)return;track.enabled=false;paused=true;
     pause.innerHTML=ico('play')+'Resume';$('cue').textContent='Paused';
    }
   }catch{toast('Pause is unavailable on this device.')}
   finally{pause.disabled=false}
  };
  const tick=()=>{
   if(id!==token||finished)return;
   const pos=ac.currentTime-start;
   if(pos>=g.end-g.start+.075){save(false);return}
   stop.disabled=!(prior||g.data||lastSample>0);
   $('recTime').classList.toggle('onAir',pos>=0&&!paused);
   if(!paused){
    const stamp=pos<0?'Starting in '+Math.ceil(-pos):time(Math.max(0,pos))+' / '+time(g.end-g.start);
    $('recTime').textContent=stamp;
    display(g.start+pos,g.from,g.to)
   }
   raf=requestAnimationFrame(tick)
  };tick()
 }catch(e){if(id===token)captureError(micError(e))}
}
// Voice rendering only ever reads mic samples. Backing playback has its own output path.
function writeVocals(g,dest,at){
 const boost=limit(.76/(g.peak||1),.78,6),sr=backing.sampleRate;
 for(let i=0;i<g.data.length&&at+i<dest.length;i++){
  const fade=Math.min(1,i/(sr*.004),(g.data.length-1-i)/(sr*.006));
  dest[at+i]=limit(g.data[i]*boost*fade,-1,1)
 }
}
function vocalPart(g){
 const b=ctx.createBuffer(1,g.data.length,backing.sampleRate);writeVocals(g,b.getChannelData(0),0);return b
}
function makeWav(takes){
 const sr=backing.sampleRate,at=g=>Math.round((g.start-takes[0].start)*sr);
 const last=takes.at(-1),n=at(last)+last.data.length;
 const samples=new Float32Array(n);
 for(const g of takes)writeVocals(g,samples,at(g));
 const bytes=new ArrayBuffer(44+2*n),d=new DataView(bytes);
 function str(off,s){for(let i=0;i<s.length;i++)d.setUint8(off+i,s.charCodeAt(i))}
 str(0,'RIFF');d.setUint32(4,36+2*n,true);str(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);
 d.setUint32(24,sr,true);d.setUint32(28,sr*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);str(36,'data');d.setUint32(40,n*2,true);
 for(let i=0;i<n;i++)d.setInt16(44+i*2,Math.round(samples[i]*32767),true);
 return new Blob([bytes],{type:'audio/wav'})
}
function makeMixWav(takes,bed,beginAt){
 const sr=bed.sampleRate,at=g=>Math.round((g.start-takes[0].start)*sr);
 const last=takes.at(-1),want=at(last)+last.data.length;
 const start=Math.round(beginAt*sr),avail=Math.max(0,bed.length-start);
 const n=Math.max(1,Math.min(want,avail||want));
 const vocals=new Float32Array(n);
 for(const g of takes)writeVocals(g,vocals,at(g));
 const left=bed.getChannelData(0),right=bed.numberOfChannels>1?bed.getChannelData(1):left,gain=.55;
 const mix=new Float32Array(n*2);
 for(let i=0;i<n;i++){
  const v=vocals[i],l=(left[start+i]||0)*gain,r=(right[start+i]||0)*gain;
  mix[i*2]=limit(v+l,-1,1);mix[i*2+1]=limit(v+r,-1,1);
 }
 const bytes=new ArrayBuffer(44+n*4),d=new DataView(bytes);
 function str(off,s){for(let i=0;i<s.length;i++)d.setUint8(off+i,s.charCodeAt(i))}
 str(0,'RIFF');d.setUint32(4,36+n*4,true);str(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,2,true);
 d.setUint32(24,sr,true);d.setUint32(28,sr*4,true);d.setUint16(32,4,true);d.setUint16(34,16,true);str(36,'data');d.setUint32(40,n*4,true);
 for(let i=0;i<n*2;i++)d.setInt16(44+i*2,Math.round(mix[i]*32767),true);
 return new Blob([bytes],{type:'audio/wav'})
}
window.addEventListener('pagehide',()=>{stopAudio()});
