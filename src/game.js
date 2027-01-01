const music=$("music"),demoUrl=music.getAttribute("src"),modal=$("modal"), noSong=()=>{};
const demoText=[
 "Roll the windows down, the air is sweet",
 "Tap a little rhythm on the backseat",
 "Red light, green light, here we go",
 "Turn that little radio up some more",
 "Left at the diner, right at the moon",
 "I forgot the words, so I made up a tune",
 "You take the high part, I’ll take the low",
 "Ready for the chorus? Here we go!",
 "Hey, hey! Windows down!",
 "Sing it loud all over town!"
];
const singers=[0,1,2,3].map(id=>({id,name:''}));
const person=id=>singers.find(s=>s.id===id);
const who=id=>id===-1?'Everyone':(person(id)?.name.trim()||'Player '+(id+1));
const hue=id=>id===-1?'#ffde5d':swatches[id][0];
const time=t=>Math.floor(Math.max(0,t)/60)+':'+String(Math.floor(Math.max(0,t))%60).padStart(2,'0');
const stamp=t=>time(Math.round(t*100)/100)+'.'+String(Math.round(t*100)%100).padStart(2,'0');
const limit=(x,a,b)=>Math.max(a,Math.min(x,b));
const copy=a=>a.map(o=>({...o}));
function regular(rows){let i=0;for(const r of rows)if(r.p!==-1)r.p=singers[(i++)%singers.length].id;return rows}
function demo(){return {title:'Windows Down',duration:44,src:demoUrl,file:null,rows:regular(demoText.map((text,i)=>({text,t:4+i*4,p:i>7?-1:0})))}}
let song=demo(),mode='continuous',scene='lobby',edited=false,toastTimer,preview=false,cancelModal=noSong;
function toast(message){clearTimeout(toastTimer);$('toast').textContent=message;$('toast').hidden=false;toastTimer=setTimeout(()=>$('toast').hidden=true,3400)}
function closeDialog(){if(modal.open)modal.close();const fn=cancelModal;cancelModal=noSong;fn()}
function dialog(title,body,actions='',wide=false,top=''){
 if(modal.open)closeDialog();
 modal.className=wide?'wide':'';
 $('inside').innerHTML='<div class="modalhead"><h2 id="modaltitle">'+esc(title)+'</h2><button class="close" id="close" aria-label="Close">'+ico('close')+'</button></div>'+top+'<div class="content" id="scrollbox">'+body+'</div>'+(actions?'<div class="act"><div class="error" role="alert" id="err"></div>'+actions+'</div>':'');
 $('close').onclick=closeDialog;modal.showModal();
}
modal.addEventListener('cancel',e=>{e.preventDefault();closeDialog()});
modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientX<r.left||e.clientY<r.top||e.clientX>r.right||e.clientY>r.bottom)closeDialog()}});
const button=(id,label,icon='',cl='')=>'<button class="btn '+cl+'" id="'+id+'">'+(icon?ico(icon):'')+esc(label)+'</button>';
$('help').onclick=()=>{
 if(scene==='live')pauseLive();
 if(scene==='lobby')stopPreview();
 dialog('How to play',[
 ['people','Set up your group','Share one screen with 2–8 friends. Click a player name to change it. Each singer has a color and a character.'],
 ['notes','Choose your song','Try Windows Down and make up your own tune over the beat. Choose Change song to search YouTube for any song (when the game is opened with the bundled local launcher) or load audio and lyrics from your device. Leave Karaoke backing ticked to remove the original vocals and sing over the instrumental. Synced lyrics are looked up automatically when available.'],
 ['shuffle','Split the parts','Choose a singer for each line in Lyrics & parts. Set a chorus to Everyone. Save LRC keeps timing and singer positions in a file you can load again with Change song.'],
 ['mic','Record together or in turns','Record live runs straight through each handoff. Record turns lets you practice or redo one part at a time. Use headphones to keep the backing out of your microphone. Choose Practice to play without a mic.'],
 ['headphones','Listen to your voices','Choose Finish & listen at any point, or play through to the end. Nothing plays by itself: press Start listening to replay your recording, tick “Hear the song during replay” to add the backing track, and follow the highlighted lines to see who sang what. Karaoke songs start with the backing switched on, and Save full mix combines your voices with the instrumental. Save vocals WAV always keeps only the microphone audio.']
 ].map(([i,h,t])=>'<div class="helpitem">'+ico(i)+'<div><strong>'+h+'</strong>'+t+'</div></div>').join('')+'<p class="notice">Songs and recordings stay on this device. Save your vocals before leaving the round or refreshing the page.</p>',button('ok','Got it','check','primary'));
 $('ok').onclick=closeDialog
};
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{toast('Fullscreen is unavailable in this window. Try F11 in your browser.')}};
document.addEventListener('fullscreenchange',()=>{const on=!!document.fullscreenElement;$('full').innerHTML=ico(on?'less':'full');$('full').title=on?'Exit fullscreen':'Fullscreen';$('full').setAttribute('aria-label',$('full').title)});
if(!document.fullscreenEnabled)$('full').hidden=true;
function renderPlayers(){
 $('count').textContent=singers.length+'/8';
 $('add').disabled=singers.length>=8;
 $('players').innerHTML=singers.map(({id,name})=>'<div class="singer" style="--color:'+hue(id)+'">'+face(id)+'<input aria-label="Player '+(id+1)+' name" placeholder="Player '+(id+1)+'" data-id="'+id+'" value="'+esc(name)+'" dir="auto" maxlength="18" autocomplete="off" spellcheck="false">'+(singers.length>2?'<button class="remove" aria-label="Remove '+esc(who(id))+'" data-id="'+id+'">'+ico('close')+'</button>':'')+'</div>').join('');
 $('players').querySelectorAll('input').forEach(el=>{
  const s=person(+el.dataset.id);el.oninput=()=>s.name=el.value;
  el.onfocus=()=>el.select();el.onkeydown=e=>{if(e.key==='Enter')el.blur()};
  el.onblur=()=>{el.value=s.name=s.name.trim();el.nextElementSibling?.setAttribute('aria-label','Remove '+who(s.id))};
 });
 $('players').querySelectorAll('button').forEach(el=>el.onclick=()=>{
  const id=+el.dataset.id;singers.splice(singers.findIndex(s=>s.id===id),1);
  if(!edited)regular(song.rows);else song.rows.forEach((r,i)=>{if(r.p===id)r.p=singers[i%singers.length].id});
  renderPlayers();
 });
}
$('add').onclick=()=>{
 if(singers.length>=8)return;
 const id=swatches.findIndex((_,i)=>!person(i));singers.push({id,name:''});
 if(!edited)regular(song.rows);else toast('Choose lines for '+who(id)+' in Lyrics & parts.');
 renderPlayers();$('players').querySelector('.singer:last-child input').focus();
};
function shuffle(rows){
 const solo=rows.filter(r=>r.p!==-1);if(!solo.length)return false;
 const before=solo.map(r=>r.p);let pool=[];
 for(const r of solo){
  if(!pool.length)pool=singers.map(s=>s.id);
  const prev=solo[solo.indexOf(r)-1]?.p;
  const options=pool.length>1?pool.filter(i=>i!==prev):pool;
  r.p=options[Math.floor(Math.random()*options.length)];pool.splice(pool.indexOf(r.p),1);
 }
 if(solo.every((r,i)=>r.p===before[i]))for(const r of solo)r.p=singers[(singers.findIndex(s=>s.id===r.p)+1)%singers.length].id;
 return true
}
$('shuffle').onclick=()=>{if(shuffle(song.rows)){edited=true;toast('Parts shuffled! '+who(song.rows[0].p)+' starts.')}else toast('All lines are set to Everyone. Pick solo lines in Lyrics & parts.')};
const modes={
 continuous:['Start recording','mic','Use headphones. Only the mic is recorded.'],
 partsMode:['Set up turns','people','Record one part at a time with a chance to retry.'],
 practiceMode:['Start singing','play','Sing along without recording. No mic needed.']
};
function setMode(key){
 mode=key;
 for(const id of Object.keys(modes))$(id).setAttribute('aria-pressed',String(id===key));
 const [label,icon,hint]=modes[key];
 $('start').innerHTML=ico(icon)+label;$('modeInfo').textContent=hint;
}
for(const key of Object.keys(modes))$(key).onclick=()=>setMode(key);
setMode(mode);
function trackInfo(){
 $('songname').textContent=song.title;$('songname').title=song.title;
 $('meta').textContent=time(song.duration)+'  ·  '+song.rows.length+' '+(song.rows.length===1?'line':'lines')+(song.youtubeId?'  ·  YouTube':'')+(song.karaoke?'  ·  Karaoke backing':'');
 $('cover').innerHTML=song.thumb?'<img alt="" src="'+esc(song.thumb)+'">':song.file?ico('notes'):artCover;
 const coverImg=$('cover').querySelector('img');if(coverImg)coverImg.onerror=()=>{$('cover').innerHTML=ico('notes')};
 $('preview').innerHTML=ico('play');
 const wave=[9,15,9,19,26,12,22,30,18,10,16,30,36,23,19,28,12,23,32,22,8,17,24,20,29,11,18,33,29,37,22,18,31,23,12,25,31,16,8,12,22,32,21,16,27,34,27,18,22,13,9];
 $('wave').querySelector('svg').innerHTML=wave.map((v,i)=>'<rect rx="1.85" x="'+(i*5.5)+'" y="'+(20-v/2)+'" width="3.6" height="'+v+'" fill="#9c7be6"/>').join('');
}
function previewPosition(){
 const f=(music.currentTime||0)/song.duration;
 $('previewseek').value=1000*f;
 $('wave').querySelectorAll('rect').forEach((b,i)=>b.setAttribute('fill',i<51*f?'#442091':'#9c7be6'));
 if(preview)requestAnimationFrame(previewFrame)
}
function previewFrame(){if(preview)previewPosition()}
function previewPlay(on){
 preview=on;$('preview').innerHTML=ico(on?'pause':'play');$('preview').title=(on?'Pause':'Play')+' preview';$('preview').setAttribute('aria-label',$('preview').title);
 if(on)previewPosition()
}
function stopPreview(){previewPlay(false);music.pause();music.currentTime=0;previewPosition()}
$('preview').onclick=async()=>{if(preview){music.pause();previewPlay(false);return}
 try{music.volume=.8;await music.play();previewPlay(true)}catch{toast('Could not play this track. Try an MP3 or WAV file.')}};
$('previewseek').oninput=e=>{music.currentTime=e.target.value/1000*song.duration;if(!preview)previewPosition()};
music.addEventListener('ended',()=>{if(scene==='lobby'&&preview)stopPreview();else if(scene==='live')finishLive()});
function setSong(s){stopPreview();if(song.file)URL.revokeObjectURL(song.src);song=s;edited=false;music.src=s.src;music.load();trackInfo()}
function home(){
 resetShow();scene='lobby';$('lobby').hidden=false;$('show').hidden=true;$('show').innerHTML='';$('help').hidden=false;
 window.scrollTo(0,0);
}
$('start').onclick=()=>{
 stopPreview();const names=singers.map(s=>who(s.id).toLocaleLowerCase());
 if(new Set(names).size!==names.length){toast('Give each singer a different name so everyone knows their turn.');return}
 const missing=singers.filter(s=>!song.rows.some(r=>r.p===s.id));
 if(missing.length&&song.rows.some(r=>r.p!==-1)){
 const all=song.rows.some(r=>r.p===-1);
 dialog('Check the parts','<p><b>'+esc(missing.map(s=>who(s.id)).join(', '))+'</b> '+(all?'will only sing on Everyone lines.':'won’t have a turn in this round.')+'</p><p>Use the editor to share out the lines, or play with these parts.</p>',button('parts','Edit parts')+button('anyway','Play anyway','play','primary'));
 $('parts').onclick=()=>{closeDialog();openEditor()};$('anyway').onclick=()=>{closeDialog();begin()};return
 }
 begin();
};
renderPlayers();trackInfo();
