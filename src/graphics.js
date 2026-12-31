const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 play:'<path fill="currentColor" stroke-width="2.8" d="M7 4.8L19 12 7 19.2Z"/>',
 pause:'<path stroke-width="4" d="M8 5V19M16 5V19"/>',
 notes:'<path d="M9 17V5L21 3V15M9 9L21 7"/><ellipse cx="5.8" cy="17.8" rx="3.3" ry="2.8" fill="currentColor"/><ellipse cx="17.8" cy="15.8" rx="3.3" ry="2.8" fill="currentColor"/>',
 help:'<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9a2.77 2.77 0 1 1 4.35 2.3Q12 12.4 12 13.7M12 17h.01"/>',
 full:'<path d="M4 9V4H9M15 4H20V9M20 15V20H15M9 20H4V15"/>',
 less:'<path d="M4 9H9V4M15 4V9H20M20 15H15V20M9 20V15H4"/>',
 people:'<circle cx="9" cy="7.5" r="3.6"/><path d="M2 20v-1a7 6 0 0 1 14 0v1ZM16 4.8a3 3 0 0 1 0 6M18.3 14A5 5 0 0 1 22 19v1h-2"/>',
 upload:'<path d="M4 15V19Q4 21 6 21H18Q20 21 20 19V15M12 15V3M7 8L12 3 17 8"/>',
 plus:'<path d="M5 12H19M12 5V19"/>',
 close:'<path d="M6 6L18 18M6 18L18 6"/>',
 pencil:'<path d="M15.7 4.1l.8-.8a3 3 0 0 1 4.2 4.2l-12 12-5.5 1.3 1.3-5.5Z M14 6l4 4"/>',
 shuffle:'<path d="M3 6h1.5C11 6 13 18 19 18h2M18 15l3 3-3 3M3 18h1.5c2.2 0 3.9-1.6 5.4-3.8M13.9 9.5C15.5 7 17 6 19 6h2M18 3l3 3-3 3"/>',
 mic:'<rect x="8" y="2" width="8" height="13" rx="4" fill="currentColor" stroke-width="1.6"/><path d="M4.5 11.5a7.5 7.5 0 0 0 15 0M12 19v3M8.5 22h7"/>',
 replay:'<path d="M3 5v5h5M3 10a9 9 0 1 1 .8 6"/>',
 home:'<path d="M3 10l9-7 9 7v10h-6v-7H9v7H3Z"/>',
 download:'<path d="M4 16v4h16v-4M12 3v12M7 10l5 5 5-5"/>',
 check:'<path d="M4 12l5 5L20 6"/>',
 record:'<circle cx="12" cy="12" r="8" fill="currentColor"/>',
 stop:'<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
 clock:'<circle cx="12" cy="12" r="9.5"/><path d="M12 6v6l4 2"/>',
 headphones:'<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><rect x="3" y="12" width="5" height="8" rx="2"/><rect x="16" y="12" width="5" height="8" rx="2"/>',
 sound:'<path d="M3 9h4l5-4v14l-5-4H3ZM16 8a6 6 0 0 1 0 8M19 5a10 10 0 0 1 0 14"/>',
 trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>'
};
function ico(name){return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">'+paths[name]+'</svg>'}
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=ico(el.dataset.i));
const swatches=[
 ['#ffb4cf','#ff77a7','#ff5899'],['#ffdb88','#ffa342','#f4932c'],['#b8ed9e','#8ad949','#60c83d'],['#addbff','#68bdff','#49a4ee'],
 ['#d7bcff','#c898fa','#b685f6'],['#ffb89f','#ff8566','#f97a5b'],['#96ede1','#58d7cb','#2ec3b6'],['#ffe993','#ffdc44','#eec42e']
];
const ears=[
 '<path fill="COL" d="M14 24C0 0 12-3 21 20C20 0 34-4 28 24Z"/><path d="M13 11l5 10M26 10l-2 10" stroke="#ffdbde" stroke-width="2.8"/>',
 '<path fill="COL" d="M5 27L6 9Q6 5 10 7L21 14L34 6Q38 5 38 9L39 25Z"/>',
 '<circle fill="COL" cx="12.7" cy="17" r="8.4"/><circle fill="COL" cx="31.3" cy="17" r="8.4"/>',
 '<path fill="COL" d="M4 27Q-2 12 7 11Q11 10 18 17M28 17Q35 6 40 14Q44 19 40 28"/>',
 '<path fill="COL" d="M8 23L3 9Q12 6 20 16L37 6L38 24Z"/>',
 '<path fill="COL" d="M8 19Q6 7 18 12Q22-3 27 11Q37 6 36 19Z"/>',
 '<circle fill="COL" cx="8" cy="15" r="6.7"/><circle fill="COL" cx="36" cy="15" r="6.7"/>',
 '<path fill="COL" d="M19 21Q12 12 13 6Q21 8 22 14Q23 4 29 4Q32 11 26 20Z"/>'
];
function face(id){
 const a=id%8;
 let m=ears[a];
 const earY=[16,13,15,13,13,12,12,13][a];
 m+='<path fill="COL" d="M4 29Q4 '+earY+' 22 '+earY+'Q40 '+earY+' 40 29C40 43 4 43 4 29Z"/>';
 if(a===1||a===4)m+='<path fill="COL" stroke="none" d="M6.9 26L7.4 8.3L17 14V25M27 17L36.6 8L37 27H30Z"/><path d="M18 14.5l.6 3.2M22 14v4.9M26 14.5l-.6 3.2" stroke="#d16b31"/>';
 if(a===2)m+='<path fill="COL" stroke="none" d="M6 22Q7 10 13 10Q20 10 21 19Q25 10 32 10Q39 10 38.5 23L33 31H8Z"/>';
 if(a===3)m+='<path fill="COL" stroke="none" d="M4 21L8 13L22 19L36 13L39 21Z"/><path d="M14 14Q22 10 30 14" fill="COL"/>';
 const y=a===2?18:25;
 m+='<g fill="#241936" stroke="none"><ellipse cx="13.5" cy="'+y+'" rx="2.1" ry="2.7"/><ellipse cx="30.5" cy="'+y+'" rx="2.1" ry="2.7"/></g><path d="M9 30h3M32 30h3" stroke-width="3.5" stroke="#fa6b88"/>';
 if(a===3||a===6)m+='<ellipse fill="#fff9e5" stroke="none" cx="22" cy="31" rx="8.1" ry="5.7"/><path d="M20 28h4l-2 2Z" fill="#211938"/>';
 m+=a===1||a===4?'<path d="M17 29Q19 33 22 29Q25 33 27 29" fill="none"/>':a===7?'<path d="M16 29Q22 24 28 29Q22 36 16 29Z" fill="#ff994d"/>':'<path d="M18 29Q22 34 26 29" transform="translate(0 '+(a===2?-4:a===3||a===6?2:0)+')" fill="none"/>';
 return '<svg aria-hidden="true" viewBox="0 0 44 44" class="face"><g stroke="#231831" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">'+m.replace(/COL/g,swatches[a][1])+'</g></svg>';
}
const artCover=`<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
<defs><linearGradient id="sk" x2="0" y2="1"><stop stop-color="#5933c7"/><stop offset=".46" stop-color="#ff77ac"/><stop offset=".72" stop-color="#ffc26b"/></linearGradient><linearGradient id="rd" x2="0" y2="1"><stop stop-color="#aa6be5"/><stop offset="1" stop-color="#3c2775"/></linearGradient><g id="palm" fill="#291946"><path d="M2 0Q-10-37-6-55H-4Q-4-27 7 0Z"/><path d="M-4-55Q-27-73-30-49Q-26-54-17-55L-19-53Q-11-55-4-53Q-17-54-18-36Q-11-41-10-44L-11-41L-5-52Q-5-37 5-35Q6-44 1-50L4-49Q1-53-4-55Q7-55 17-44Q19-54 2-58L11-58Q7-67-4-59Q-5-72-14-69Z"/></g></defs>
<rect width="120" height="120" fill="url(#sk)"/><circle r="25" cx="60" cy="56" fill="#fff69d"/><path stroke="#ffae76" stroke-width="2" d="M33 60h54M33 66h54M33 71h54"/><path fill="#ffcee7" d="M29 29l18-2.3-3.5 2.7h-8L28 31ZM74 20l17-2-4 3H71ZM14 48l23-2-4 2H16Zm52-3 34-3-6 2H78Z"/><path fill="#874794" d="M0 62L21 48 40 65 46 62 66 73 77 65 89 59 98 63 120 50V90H0Z"/><path fill="#402169" d="M0 51L23 67 30 65 55 76H68L83 70 104 63 120 63V89H0Z"/><path d="M0 76H120V120H0Z" fill="#271940"/><path fill="url(#rd)" d="M56 76h8l56 44H0Z"/><path fill="#ffe789" d="M59.6 78h.8l.5 6h-1.8Zm-.7 10h2.2l.8 10h-3.8ZM57.5 105h5l1.3 15h-8Z"/><path stroke="#fd7cc6" stroke-width="2.3" d="M0 109L56 76M120 109L64 76"/><use href="#palm" transform="translate(17 86) rotate(9) scale(1.02)"/><use href="#palm" transform="translate(102 85) rotate(-5) scale(-.82 .82)"/><use href="#palm" transform="translate(92 81) scale(.47)"/><use href="#palm" transform="translate(32 80) scale(-.42 .42)"/><g fill="#fff6ca"><circle cx="47" cy="16" r="1.5"/><circle cx="35" cy="20" r="1"/><circle cx="65" cy="25" r="1.2"/><circle cx="98" cy="11" r="1.3"/><circle cx="77" cy="9" r="1"/><circle cx="21" cy="7" r="1"/></g></svg>`;
$('cover').innerHTML=artCover;
$('wall').innerHTML=[[3,21,64,-18],[90,11,78,18],[5,75,88,15],[92,69,95,-8],[20,92,65,18],[72,88,67,-16],[30,4,32,13],[83,44,44,-20],[1,47,34,17]].map(([x,y,s,a],i)=>'<div style="left:'+x+'%;top:'+y+'%;width:'+s+'px;transform:rotate('+a+'deg)">'+(i%3?ico('notes'):'<svg viewBox="0 0 40 50"><path fill="currentColor" d="M21 32V3Q36 5 34 21Q31 14 26 14V37C25 46 6 52 5 41Q4 31 21 32Z"/></svg>')+'</div>').join('');
