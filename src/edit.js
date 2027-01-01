function parseTime(s){
 let v=s.trim().replace(',','.');
 if(/^\d+([.]\d{1,3})?$/.test(v))return Number(v);
 let m=v.match(/^(\d+):([0-5]?\d(?:\.\d{1,3})?)$/);return m?+m[1]*60+(+m[2]):NaN
}
function parseLyrics(raw,duration){
 const assigned=raw.match(/^\[relay:([0-8]+)\]\s*$/im)?.[1];
 const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/).map(s=>s.trim()).filter(s=>s&&!/^\[(ar|ti|al|by|au|offset|re|ve|length|relay):/i.test(s));
 const offset=Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000;
 let timed=[],anyTime=false;
 for(const line of lines){
  const marks=Array.from(line.matchAll(/\[(\d+:[0-5]?\d(?:[.,]\d{1,3})?)\]/g));
  const text=line.replace(/\[\d+:[0-5]?\d(?:[.,]\d{1,3})?\]/g,'').replace(/<\d+:\d+(?:[.]\d+)?>/g,'').trim();
  if(marks.length)anyTime=true;
  if(!text)continue;
  if(!marks.length)timed.push({text,t:NaN,p:0});
  else for(const m of marks)timed.push({text,t:Math.max(0,parseTime(m[1])-offset),p:0});
 }
 if(anyTime&&timed.some(r=>!isFinite(r.t)))throw Error('Some lines have no timestamp. Add times to all lines or use plain text.');
 if(!timed.length)timed=singers.map(()=>({text:'Sing your part!',p:0,t:0}));
 if(timed.length>600)throw Error('Please use up to 600 lyric lines.');
 if(!anyTime)timed.forEach((r,i)=>r.t=Math.round(i*duration/timed.length*100)/100);
 else{
  timed.sort((a,b)=>a.t-b.t);
  const merged=[];
  for(const r of timed){const last=merged.at(-1);if(last&&last.t===r.t){if(last.text!==r.text)last.text+=' / '+r.text}else merged.push(r)}
  timed=merged;
 }
 regular(timed);
 if(assigned?.length===timed.length)timed.forEach((r,i)=>{const n=+assigned[i];r.p=n===0?-1:(singers[n-1]?.id??r.p)});
 return timed
}
function validate(rows,dur){
 if(!rows.length)return 'Add at least one line.';
 for(let i=0;i<rows.length;i++){
  const row=rows[i],start='Line '+(i+1)+' ';
  if(!row.text.trim())return start+'needs words.';
  if(!Number.isFinite(row.t)||row.t<0)return start+'needs a time like 0:04.00.';
  if(row.t>=dur)return start+'starts after the track ends.';
  if(i&&row.t<=rows[i-1].t)return start+'must start after line '+i+'.';
 }
 return ''
}
function probe(url){
 return new Promise((ok,bad)=>{
  const audio=new Audio();let timer;
  function done(v){clearTimeout(timer);audio.onloadedmetadata=audio.onerror=null;audio.removeAttribute('src');audio.load();isFinite(v)&&v>0?ok(v):bad(Error('Could not read that audio. Try a local MP3 or WAV file.'))}
  audio.preload='metadata';audio.onloadedmetadata=()=>done(audio.duration);audio.onerror=()=>done(NaN);timer=setTimeout(()=>done(NaN),15000);audio.src=url;
 });
}
// A session-only library of local files and YouTube songs. Files are only read when selected.
const library=[],sidecars=new Map();
const basename=name=>name.replace(/\.[^.]+$/,'').toLocaleLowerCase();
const libraryLabel=entry=>entry.yt?'YouTube · '+entry.title:entry.name;
$('change').onclick=()=>{
 stopPreview();
 dialog('Change song',
  '<div class="tabs" role="tablist" aria-label="Song source">'+
   '<button type="button" class="tab" role="tab" id="tabYoutube" aria-selected="true" aria-controls="paneYoutube">YouTube</button>'+
   '<button type="button" class="tab" role="tab" id="tabDevice" aria-selected="false" aria-controls="paneDevice">My device</button>'+
  '</div>'+
  '<div id="paneYoutube" role="tabpanel" aria-labelledby="tabYoutube">'+
   '<p class="muted" id="ytChecking">Checking for the local YouTube launcher…</p>'+
   '<div class="notice ytblock" id="ytBlock" hidden></div>'+
   '<div id="ytUi" hidden>'+
    '<form id="ytForm" class="ytform" autocomplete="off"><input id="ytQuery" type="search" placeholder="Search YouTube or paste a video link" aria-label="Search YouTube or paste a video link" maxlength="200"><button class="btn" id="ytGo" type="submit">Search</button></form>'+
    '<p class="muted ytwarn" id="ytWarn" hidden></p>'+
    '<div class="ytlist" id="ytList" role="listbox" aria-label="YouTube songs"></div>'+
    '<p class="muted ytnone" id="ytNone" hidden></p>'+
   '</div>'+
  '</div>'+
  '<div id="paneDevice" role="tabpanel" aria-labelledby="tabDevice" hidden>'+
   '<label class="field">Add songs from your device<input type="file" multiple id="audiofile" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.lrc,.txt"></label>'+
   '<p class="muted">Choose one or more audio files. Add matching LRC files with the same names to load timed lyrics automatically.</p>'+
   '<label class="field" id="libraryField" hidden>Song for this round<select class="finput" id="songList"></select></label>'+
   '<label class="field">Load lyrics from a file<input id="lrc" type="file" accept=".txt,.lrc,text/plain"></label>'+
  '</div>'+
  '<label class="karaokeField" id="karaokeField" hidden><input type="checkbox" id="karaokeMode" checked><span><strong>Karaoke backing</strong><small>Remove the original vocals and sing over the instrumental. First use sets up the vocal remover (one-time download).</small></span></label>'+
  '<label class="field">Lyrics <small id="lyricsHint">· Optional</small><textarea id="lyrics" dir="auto" rows="4" placeholder="Paste one line at a time, or add timed lyrics like [00:04.00]Sing this line"></textarea></label>'+
  '<p class="notice">Without lyrics, everyone gets an equal stretch. Songs stay on this device and the song list clears when you close the game.</p>',
  button('demo','Use demo')+button('load','Load song','notes','primary'));
 let alive=true,reading=0,tab='youtube',touchedTab=false;
 cancelModal=()=>{alive=false;reading++};
 const list=$('songList'),area=$('lyrics'),load=$('load');
 function setTab(name){
  tab=name;
  $('tabYoutube').setAttribute('aria-selected',String(name==='youtube'));
  $('tabDevice').setAttribute('aria-selected',String(name==='device'));
  $('paneYoutube').hidden=name!=='youtube';$('paneDevice').hidden=name!=='device';
 }
 $('tabYoutube').onclick=()=>{touchedTab=true;setTab('youtube')};
 $('tabDevice').onclick=()=>{touchedTab=true;setTab('device')};
 $('tabYoutube').parentElement.addEventListener('keydown',e=>{
  if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
  e.preventDefault();touchedTab=true;setTab(tab==='youtube'?'device':'youtube');$(tab==='youtube'?'tabYoutube':'tabDevice').focus();
 });
 setTab('youtube');
 const yt=mountYoutubePicker({isAlive:()=>alive,getLyrics:()=>area,hint:$('lyricsHint')});
 checkHelper().then(info=>{
  if(!alive)return;
  if(info&&info.separator&&info.separator.available)$('karaokeField').hidden=false;
  if(!touchedTab)setTab(info?'youtube':'device');
 });
 const karaokeOn=()=>{const field=$('karaokeField');return !!(field&&!field.hidden&&$('karaokeMode')?.checked)};
 function setLoadBusy(label){load.disabled=!!label;load.innerHTML=label?ico('clock')+esc(label):ico('notes')+'Load song'}
 function populate(index){
  $('libraryField').hidden=!library.length;
  list.innerHTML='<option value="-1">Current song · '+esc(song.title)+'</option>'+library.map((f,i)=>'<option value="'+i+'">'+esc(libraryLabel(f))+'</option>').join('');
  list.value=String(index);
 }
 async function readLyrics(f){
  const action=++reading;
  load.disabled=true;
  try{if(f.size>2e6)throw Error();const v=await f.text();if(alive&&reading===action)area.value=v}
  catch{if(alive&&reading===action)$('err').textContent='Use a TXT or LRC lyrics file under 2 MB.'}
  finally{if(alive&&reading===action)load.disabled=false}
 }
 function select(clear){
  reading++;setLoadBusy('');$('err').textContent='';
  if(clear){area.value='';$('lrc').value=''}
  const audio=library[+list.value];
  if(audio&&audio.yt){yt.lookupLyrics(audio);return}
  if(!audio&&song.youtubeId){yt.lookupLyrics({id:song.youtubeId,title:song.title,uploader:song.uploader||'',duration:song.duration});return}
  const file=audio||song.file;
  const lyrics=file&&sidecars.get(basename(file.name));
  if(lyrics)readLyrics(lyrics);
 }
 async function loadYoutube(item){
  const action=++reading;
  const karaoke=karaokeOn();
  setLoadBusy('Getting audio…');
  let url='';
  try{
   const audio=await fetchYoutubeAudio(item.id);
   if(!alive||reading!==action)return;
   const safe=(item.title||'YouTube song').replace(/[\\/:*?"<>|]/g,'_').slice(0,120)||'YouTube song';
   const originalFile=new File([audio.blob],safe+audio.ext,{type:audio.type});
   const existing=library.find(f=>f.yt&&f.id===item.id);
   let karaokeFile=existing?.karaokeFile||null;
   if(karaoke&&!karaokeFile){
    const inst=await separateAudio(audio.blob,info=>{if(alive&&reading===action)setLoadBusy(karaokeBusyLabel(info))});
    if(!alive||reading!==action)return;
    karaokeFile=new File([inst.blob],safe+' (karaoke)'+inst.ext,{type:inst.type});
   }
   const songFile=karaoke?karaokeFile:originalFile;
   url=URL.createObjectURL(songFile);
   const duration=await probe(url);
   if(!alive||reading!==action){URL.revokeObjectURL(url);return}
   const text=area.value,rows=parseLyrics(text,duration).filter(r=>r.t<duration);
   const problem=validate(rows,duration);if(problem)throw Error(problem);
   const thumb=item.thumb||('api/thumb/'+item.id);
   const entry={yt:true,id:item.id,title:item.title||'YouTube song',uploader:item.uploader||'',duration,thumb,originalFile,karaokeFile:karaokeFile||null};
   if(existing)Object.assign(existing,entry);else library.push(entry);
   setSong({title:entry.title,duration,src:url,file:songFile,rows,youtubeId:item.id,uploader:entry.uploader,thumb,karaoke:!!karaoke});
   edited=/^\[relay:/im.test(text);closeDialog();openEditor();
  }catch(e){
   if(url)URL.revokeObjectURL(url);
   if(alive&&reading===action){$('err').textContent=e.message;setLoadBusy('')}
  }
 }
 async function loadCachedYoutube(entry){
  const action=++reading;
  const karaoke=karaokeOn();
  const needsSeparation=karaoke&&!entry.karaokeFile;
  setLoadBusy(needsSeparation?'Separating vocals…':'Loading song…');
  let url='';
  try{
   if(needsSeparation){
    const inst=await separateAudio(entry.originalFile||entry.file,info=>{if(alive&&reading===action)setLoadBusy(karaokeBusyLabel(info))});
    if(!alive||reading!==action)return;
    const base=(entry.title||'YouTube song').replace(/[\\/:*?"<>|]/g,'_').slice(0,120)||'song';
    entry.karaokeFile=new File([inst.blob],base+' (karaoke)'+inst.ext,{type:inst.type});
   }
   const songFile=karaoke?entry.karaokeFile:entry.originalFile;
   url=URL.createObjectURL(songFile);
   const duration=await probe(url);
   if(!alive||reading!==action){URL.revokeObjectURL(url);return}
   const text=area.value,rows=parseLyrics(text,duration).filter(r=>r.t<duration);
   const problem=validate(rows,duration);if(problem)throw Error(problem);
   entry.duration=duration;
   setSong({title:entry.title,duration,src:url,file:songFile,rows,youtubeId:entry.id,uploader:entry.uploader||'',thumb:entry.thumb,karaoke:!!(karaoke&&entry.karaokeFile)});
   edited=/^\[relay:/im.test(text);closeDialog();openEditor();
  }catch(e){if(url)URL.revokeObjectURL(url);if(alive&&reading===action){$('err').textContent=e.message;setLoadBusy('')}}
 }
 populate(-1);
 list.onchange=()=>select(true);
 $('audiofile').onchange=e=>{
  let first=-1,single;
  for(const file of e.target.files){
   if(/\.(lrc|txt)$/i.test(file.name)){sidecars.set(basename(file.name),file);single=file;continue}
   let i=library.findIndex(f=>!f.yt&&f.name===file.name&&f.size===file.size&&f.lastModified===file.lastModified);
   if(i<0)i=library.push(file)-1;
   if(first<0)first=i;
  }
  if(first<0&&single){readLyrics(single);return}
  const old=+list.value;populate(first);select(old!==-1&&old!==first)
 };
 $('lrc').onchange=e=>{const f=e.target.files[0];if(f)readLyrics(f)};
 $('demo').onclick=async()=>{
  if(!karaokeOn()){setSong(demo());closeDialog();toast('Windows Down is ready.');return}
  const action=++reading,demoBtn=$('demo');
  demoBtn.disabled=true;
  setLoadBusy('Separating vocals…');
  try{
   const mime=/^data:([^;,]+)/.exec(demoUrl)?.[1]||'audio/mpeg';
   const bin=atob(demoUrl.slice(demoUrl.indexOf(',')+1)),bytes=new Uint8Array(bin.length);
   for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
   const originalFile=new File([bytes],'Windows Down.mp3',{type:mime});
   const inst=await separateAudio(originalFile,info=>{if(alive&&reading===action)setLoadBusy(karaokeBusyLabel(info))});
   if(!alive||reading!==action)return;
   const kFile=new File([inst.blob],'Windows Down (karaoke)'+inst.ext,{type:inst.type});
   const url=URL.createObjectURL(kFile),base=demo();
   setSong({...base,src:url,file:kFile,karaoke:true});
   closeDialog();toast('Windows Down karaoke backing is ready.');
  }catch(e){
   if(alive&&reading===action){demoBtn.disabled=false;$('err').textContent=e.message;setLoadBusy('')}
  }
 };
 $('load').onclick=async()=>{
  $('err').textContent='';
  if(tab==='youtube'){
   const item=yt.selected;
   if(!item){$('err').textContent='Search YouTube or paste a video link, pick a result, then choose Load song.';return}
   await loadYoutube(item);return;
  }
  const file=library[+list.value];
  if(file&&file.yt){await loadCachedYoutube(file);return}
  if(!file){
   if(!area.value.trim()){$('err').textContent='Choose your audio file or add lyrics for the current song.';return}
   try{
    const rows=parseLyrics(area.value,song.duration).filter(r=>r.t<song.duration),problem=validate(rows,song.duration);
    if(problem)throw Error(problem);
    closeDialog();openEditor(rows);return
   }catch(e){$('err').textContent=e.message;return}
  }
  const action=++reading;
  const karaoke=karaokeOn();
  const title=file.name.replace(/\.[^.]+$/,'')||'My song';
  let url='';
  try{
   let songFile=file;
   if(karaoke&&!file.karaokeFile){
    setLoadBusy('Separating vocals…');
    const inst=await separateAudio(file,info=>{if(alive&&reading===action)setLoadBusy(karaokeBusyLabel(info))});
    if(!alive||reading!==action)return;
    file.karaokeFile=new File([inst.blob],title+' (karaoke)'+inst.ext,{type:inst.type});
   }
   if(karaoke)songFile=file.karaokeFile;
   setLoadBusy('Loading song…');
   url=URL.createObjectURL(songFile);
   const duration=await probe(url);
   if(!alive||reading!==action){URL.revokeObjectURL(url);return}
   const text=area.value,rows=parseLyrics(text,duration);
   const error=validate(rows,duration);if(error)throw Error(error);
   setSong({title,duration,src:url,file:songFile,rows,karaoke:!!(karaoke&&file.karaokeFile)});edited=/^\[relay:/im.test(text);closeDialog();openEditor();
  }catch(e){if(url)URL.revokeObjectURL(url);if(alive&&reading===action){$('err').textContent=e.message;setLoadBusy('')}}
 };
};
$('edit').onclick=()=>openEditor();
function openEditor(initial=song.rows){
 stopPreview();
 const draft=copy(initial),duration=song.duration;
 let syncing=false,idx=0,restore=null;
 dialog('Lyrics & parts','<p id="edithelp" class="muted">Set the start time, words and singer for each line. Pick Everyone for shared parts.</p><div id="lines"></div><div class="toolbar"><button class="link" id="newLine">'+ico('plus')+'Add line</button><button class="link" id="spaceout">'+ico('clock')+'Space evenly</button><button class="link" id="auto">'+ico('people')+'Take turns</button><button class="link" id="mixup">'+ico('shuffle')+'Shuffle</button></div>',button('cancel','Cancel')+button('save','Save parts','check','primary'),true,'<div id="syncbar"><button id="playedit" class="round" aria-label="Play song">'+ico('play')+'</button><span id="syncpos">0:00</span><input id="seekedit" type="range" aria-label="Song position" min="0" max="'+duration+'" step=".01" value="0"><span>'+time(duration)+'</span>'+button('sync','Tap to sync','clock')+'</div>');
 const lines=$('lines'), seek=$('seekedit');
 const exportLrc=document.createElement('button');
 exportLrc.className='link';exportLrc.id='exportLrc';
 exportLrc.innerHTML=ico('download')+'Save LRC';
 exportLrc.title='Download the lyrics, times and parts for next time';
 document.querySelector('.toolbar').append(exportLrc);
 exportLrc.onclick=()=>{
  pull();const error=validate(draft,duration);if(error){$('err').textContent=error;return}
  const positions=draft.map(r=>r.p===-1?0:1+singers.findIndex(s=>s.id===r.p)).join('');
  const out=['[re:Mic Relay]','[relay:'+positions+']',...draft.map(r=>'['+stamp(r.t).padStart(8,'0')+']'+r.text)].join('\r\n');
  const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([out],{type:'text/plain;charset=utf-8'}));
  link.download=(song.title+'.lrc').replace(/[\\/:*?"<>|]/g,'_');
  $('inside').append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),15000);
  $('err').textContent='';
 };
 const pull=()=>{[...lines.children].forEach((el,i)=>{draft[i]={p:+el.querySelector('select').value,text:el.querySelector('.lyr').value.trim(),t:parseTime(el.querySelector('.at').value)}})};
 function render(){
  lines.innerHTML=draft.map((r,i)=>'<div class="line"><input class="at" aria-label="Line '+(i+1)+' start time" value="'+(isFinite(r.t)?stamp(r.t):'')+'"><input dir="auto" class="lyr" placeholder="Type a lyric" aria-label="Line '+(i+1)+' lyrics" value="'+esc(r.text)+'"><select aria-label="Line '+(i+1)+' singer" style="background-color:'+hue(r.p)+'">'+[...singers.map(s=>s.id),-1].map(id=>'<option value="'+id+'"'+(r.p===id?' selected':'')+'>'+esc(who(id))+'</option>').join('')+'</select><button class="del" aria-label="Delete line '+(i+1)+'" data-i="'+i+'">'+ico('trash')+'</button></div>').join('');
  lines.querySelectorAll('select').forEach(s=>s.onchange=()=>s.style.backgroundColor=hue(+s.value));
  lines.querySelectorAll('.del').forEach(b=>b.onclick=()=>{pull();draft.splice(+b.dataset.i,1);render()});
 }
 render();
 const clockEdit=()=>{seek.value=music.currentTime;$('syncpos').textContent=time(music.currentTime)};
 const playState=()=>{const p=music.paused;$('playedit').innerHTML=ico(p?'play':'pause');$('playedit').setAttribute('aria-label',p?'Play song':'Pause song')};
 async function playPause(){
  try{if(music.paused)await music.play();else music.pause()}catch{$('err').textContent='Audio unavailable. Load another track.'}
 }
 seek.oninput=()=>music.currentTime=+seek.value;
 $('playedit').onclick=playPause;
 music.addEventListener('timeupdate',clockEdit);music.addEventListener('play',playState);music.addEventListener('pause',playState);
 $('newLine').onclick=()=>{pull();const end=draft.at(-1)?.t;
  if(draft.length>=600){$('err').textContent='Up to 600 lines fit in one round.';return}
  draft.push({t:end>=0?Math.min(end+4,(end+duration)/2):0,text:'',p:singers[draft.length%singers.length].id});
  render();lines.lastElementChild.querySelector('.lyr').focus()
 };
 $('spaceout').onclick=()=>{pull();draft.forEach((r,i)=>r.t=i*duration/draft.length);render()};
 $('auto').onclick=()=>{pull();regular(draft);render()};
 $('mixup').onclick=()=>{pull();shuffle(draft);render()};
 $('cancel').onclick=closeDialog;
 function markNext(){
  const row=lines.children[idx];if(!row)return;
  row.classList.add('target');row.scrollIntoView({block:'nearest'});
  $('sync').textContent='Mark line '+(idx+1);
 }
 function endSync(cancel){
  syncing=false;music.pause();if(cancel&&restore)draft.splice(0,draft.length,...restore);render();
  $('sync').textContent='Tap to sync';$('sync').classList.remove('primary');
  $('edithelp').textContent='Set the start time, words and singer for each line. Pick Everyone for shared parts.';
  $('cancel').textContent='Cancel';$('cancel').onclick=closeDialog;$('save').disabled=false;
  document.querySelector('.toolbar').hidden=false;
 }
 function sync(){
  if(!syncing){
   pull();if(!draft.length){$('err').textContent='Add your lyrics first.';return}
   restore=copy(draft);idx=0;syncing=true;music.currentTime=0;
   $('err').textContent='';$('edithelp').textContent='Press Space or tap Mark at the start of each line. Use the slider to skip or replay.';
   $('sync').classList.add('primary');$('cancel').textContent='Undo sync';$('cancel').onclick=()=>endSync(true);
   $('save').disabled=true;document.querySelector('.toolbar').hidden=true;
   lines.querySelectorAll('input,select,button').forEach(el=>el.disabled=true);
   markNext();music.play().catch(()=>{});return
  }
  const pos=music.currentTime;
  if(music.paused||pos>=duration){$('err').textContent='Play the song to mark this line.';return}
  if(idx&&pos<=draft[idx-1].t){$('err').textContent='Choose a later time than the previous line.';return}
  $('err').textContent='';draft[idx].t=pos;
  const row=lines.children[idx];row.classList.remove('target');row.querySelector('.at').value=stamp(pos);idx++;
  if(idx===draft.length)endSync(false);else markNext();
 }
 $('sync').onclick=sync;
 const hot=e=>{if(syncing&&e.code==='Space'){e.preventDefault();if(!e.repeat)sync()}};
 modal.addEventListener('keydown',hot);
 cancelModal=()=>{music.removeEventListener('timeupdate',clockEdit);music.removeEventListener('play',playState);music.removeEventListener('pause',playState);modal.removeEventListener('keydown',hot);stopPreview()};
 $('save').onclick=()=>{pull();const error=validate(draft,duration);if(error){$('err').textContent=error;return}
  song.rows=copy(draft);edited=true;trackInfo();closeDialog();toast('Parts saved for this round.')
 };
}
