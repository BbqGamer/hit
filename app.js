import {setupInstall} from './install.js';
import QrScanner from './vendor/qr-scanner.min.js';
import deck from './deck.js';
import * as spotify from './spotify.js';
import {scanned} from './library.js';

setupInstall();
const $=id=>document.getElementById(id);
const say=(id,text)=>{$(id).textContent=text};
const ids=Object.keys(deck).sort(),seen=new Set();
const video=document.querySelector('video');
let current=null,serial=0,controller,playing=false,inGame=false,links=false;
let initial=scanned(location.href),cameraGeneration=0,noticeTimer,scanner;
let device=null,deviceRequest,remoteStarted=false;
let timer,elapsed=0,since=0,action='',busy=false;
const short=()=>$('shortClip').checked;
$('shortClip').checked=localStorage.getItem('shortClip')!=='no';
$('shortClip').onchange=()=>localStorage.setItem('shortClip',short()?'yes':'no');
function notice(text){
  say('notice',text);clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>say('notice',''),5000);
}
function home(){
  const online=spotify.connected();
  if(!online)device=null;
  $('loggedOut').hidden=online;$('loggedIn').hidden=!online;
  $('connect').hidden=!online;
  $('connect').querySelector('span').textContent=device?.name||'Ustawienia Spotify';
  $('startIcon').setAttribute('href',online&&device?'#scan':'#music');
  $('start').querySelector('span').textContent=!online?'Połącz ze Spotify':!device?'Wybierz urządzenie':initial?'Zagraj kartę '+initial:'Zaczynamy';
  say('mode',online&&device?'Wszyscy zgadują':'Spotify Connect');
  say('subtitle',!online?'Połącz konto Premium raz na całą rozgrywkę. Potem wystarczy zeskanować kartę.':
    !device?'Otwórz Spotify na telefonie lub głośniku i wybierz, gdzie ma grać muzyka.':
    short()?'Skanuj po jednej karcie. Każdy fragment trwa 30 sekund.':'Kolejny skan zmieni utwór. Muzykę możesz zatrzymać w każdej chwili.');
}
$('info').onclick=()=>$('rules').showModal();
document.querySelectorAll('.dismiss').forEach(el=>el.onclick=()=>el.closest('dialog').close());
say('uri',spotify.redirect);
$('copyUri').onclick=async()=>{
  try{await navigator.clipboard.writeText(spotify.redirect);say('copyUri','Skopiowano')}
  catch{say('copyUri','Przytrzymaj adres, by go skopiować')}
};
$('client').value=localStorage.getItem('client')||'';
$('authorization').onsubmit=async e=>{
  e.preventDefault();
  const id=$('client').value.trim();
  localStorage.setItem('client',id);
  try{await spotify.connect(id,inGame?current:initial)}catch(err){say('authError',err.message)}
};
$('logout').onclick=()=>{
  if(inGame)exitGame();
  deviceRequest?.abort();spotify.logout();device=null;
  say('authError','');$('spotify').close();home();
};
const select=$('devices');
select.onchange=()=>{$('applyDevice').disabled=!select.value};
async function refreshDevices(){
  deviceRequest?.abort();deviceRequest=new AbortController();
  const {signal}=deviceRequest;
  select.replaceChildren();select.disabled=true;$('applyDevice').disabled=true;
  say('authError','');say('deviceHint','Szukam urządzeń Spotify…');
  try{
    const list=await spotify.devices(signal);
    if(signal.aborted)return;
    const target=list.find(d=>d.id===device?.id)||list.find(d=>d.is_active);
    const add=(name,value)=>{
      const el=document.createElement('option');el.value=value;el.textContent=name;select.append(el);
    };
    if(!target)add(list.length?'Wybierz urządzenie':'Brak urządzeń','');
    for(const d of list)add(d.name,d.id);
    select.value=target?.id||'';select.disabled=!list.length;select.onchange();
    say('deviceHint',list.length?'Aby dodać urządzenie, otwórz na nim Spotify i odśwież listę.':'Uruchom utwór w Spotify, zatrzymaj go i odśwież listę.');
  }catch(err){
    if(signal.aborted)return;
    say('deviceHint','');say('authError',spotify.connected()?err.message+' Jeśli to starsza sesja, połącz konto ponownie.':'Połącz Spotify ponownie.');home();
  }
}
function settings(){
  home();say('authError','');$('spotify').showModal();
  if(spotify.connected())refreshDevices();
}
$('connect').onclick=$('recover').onclick=settings;
$('refreshDevices').onclick=refreshDevices;
$('applyDevice').onclick=()=>{
  if(!select.value)return;
  device={id:select.value,name:select.selectedOptions[0].textContent};
  $('spotify').close();home();
  if(inGame&&current)choose(current);
};
function cancel(){
  serial++;clearInterval(timer);controller?.abort();controller=new AbortController();
  playing=busy=false;$('toggle').disabled=false;
}
function state(running){
  playing=running;
  say('toggle',playing?'Pauza':action==='retry'?'Ponów próbę':action==='end'?'Powtórz':'Wznów');
}
function progress(seconds){
  $('elapsed').value=seconds;
  say('seconds',Math.max(0,Math.ceil(30-seconds))+' s');
}
function running(){
  action='play';state(true);since=performance.now();
  say('now','Gra w Spotify');$('transport').hidden=false;
  if(!short())return;
  if(document.hidden){busy=false;pause();return}
  $('clip').hidden=false;progress(elapsed);
  clearInterval(timer);
  timer=setInterval(()=>{
    const seconds=elapsed+(performance.now()-since)/1000;
    progress(seconds);
    if(seconds>=30)pause(true);
  },200);
}
function remoteError(err){
  clearInterval(timer);action='retry';state(false);say('now','Nie udało się zagrać');
  say('message',navigator.onLine===false?'Spotify wymaga internetu.':err.message||'Sprawdź połączenie.');
  $('transport').hidden=false;$('recover').hidden=false;$('fix').hidden=false;
}
async function choose(id){
  if(!inGame||!Object.hasOwn(deck,id))return;
  const previous=remoteStarted;
  cancel();current=id;seen.add(id);code.value='';cardFeedback();
  const stamp=serial,signal=controller.signal;
  elapsed=0;action='';
  for(const name of ['openTrack','fix','transport','recover','clip'])$(name).hidden=true;
  $('card').hidden=false;say('card','Karta '+id);say('notice','');say('message','');
  say('now','Chwileczkę…');
  if(links){
    const url=spotify.link(id,deck[id]);
    $('openTrack').href=url;
    say('openTrack',url.includes('/track/')?'Otwórz w Spotify':'Wyszukaj w Spotify');
    $('openTrack').hidden=false;$('fix').hidden=false;say('now','Karta gotowa');return;
  }
  try{
    if(!spotify.connected())throw Error('Połącz Spotify ponownie.');
    const track=await spotify.resolve(id,deck[id],signal);
    if(stamp!==serial)return;
    remoteStarted=true;
    await spotify.play(track,device.id,signal);
    if(stamp===serial)running();
  }catch(err){
    if(stamp!==serial)return;
    if(previous&&spotify.connected())spotify.pause(device.id,signal).catch(()=>notice('Sprawdź, czy muzyka się zatrzymała.'));
    remoteStarted=false;remoteError(err);
  }
}
async function pause(end=false){
  if(busy||!playing)return;
  clearInterval(timer);busy=true;$('toggle').disabled=true;
  elapsed+=(performance.now()-since)/1000;
  const stamp=serial;
  try{
    await spotify.pause(device.id,controller.signal);
    if(serial!==stamp)return;
    remoteStarted=false;
    const done=end||(short()&&elapsed>=30);
    action=done?'end':'resume';state(false);
    if(done)progress(30);
    say('now',done?'Koniec fragmentu':'Pauza');
  }catch(err){
    if(serial===stamp){
      state(true);say('now','Muzyka może nadal grać');say('message','Spróbuj ponownie zatrzymać Spotify.');
      since=performance.now();
    }
  }finally{if(serial===stamp){busy=false;$('toggle').disabled=false}}
}
$('restart').onclick=()=>choose(current);
$('toggle').onclick=async()=>{
  if(busy)return;
  if(playing)return pause();
  if(action!=='resume')return choose(current);
  const stamp=serial;
  busy=true;$('toggle').disabled=true;remoteStarted=true;
  try{
    await spotify.play(null,device.id,controller.signal);
    if(serial===stamp){busy=false;$('toggle').disabled=false;running()}
  }catch(err){
    if(serial===stamp){busy=false;$('toggle').disabled=false;remoteStarted=false;remoteError(err)}
  }
};
$('fix').onclick=()=>{
  $('trackUrl').value=spotify.override(current)?spotify.link(current,deck[current]):'';
  say('badLink','');$('edit').showModal();
};
$('mapping').onsubmit=e=>{
  e.preventDefault();const url=$('trackUrl').value.trim(),id=spotify.parseTrack(url);
  if(url&&!id){say('badLink','Wklej pełny link do utworu z open.spotify.com/track/.');return}
  if(id)localStorage.setItem('track:'+current,id);else localStorage.removeItem('track:'+current);
  sessionStorage.removeItem('hit:resolved:'+current);
  $('edit').close();choose(current);
};
function closeCamera(){
  cameraGeneration++;scanner?.destroy();scanner=null;
  video.srcObject?.getTracks().forEach(track=>track.stop());video.srcObject=null;
}
async function camera(){
  closeCamera();const n=cameraGeneration;
  $('noCam').hidden=true;$('manual').hidden=false;
  $('camera').classList.remove('noPreview');
  say('prompt','Zeskanuj kartę');
  if(!inGame)return;
  if(window.isSecureContext===false){
    cameraOff('Wpisz trzy cyfry lub wybierz zdjęcie jednej karty. Skanowanie na żywo wymaga HTTPS.');
    return;
  }
  try{
    scanner=new QrScanner(video,result=>{
      if(!inGame||n!==cameraGeneration||document.querySelector('dialog[open]'))return;
      const id=scanned(result.data);
      if(!id){notice('To nie jest karta z tej talii.');return}
      if(id!==current)choose(id);
    },{preferredCamera:'environment',maxScansPerSecond:10,returnDetailedScanResult:true});
    await scanner.start();
    if(n===cameraGeneration&&video.srcObject){
      video.srcObject.getVideoTracks()[0].onended=()=>{if(n===cameraGeneration)cameraOff('Aparat został zatrzymany.')};
    }
  }catch{
    if(n===cameraGeneration)cameraOff('Brak dostępu do aparatu. Wpisz kod lub zezwól na dostęp w przeglądarce.');
  }
}
function cameraOff(msg){
  closeCamera();say('camMessage',msg);say('prompt','Wybierz kartę');
  $('reopen').hidden=window.isSecureContext===false;
  $('camera').classList.add('noPreview');
  $('manual').hidden=true;$('noCam').hidden=false;
}
const code=$('quickCode');
function cardFeedback(message=''){
  say('codeError',message);$('codeError').hidden=!message;
}
code.oninput=()=>{
  code.value=code.value.replace(/[^0-9]/g,'').slice(0,3);
  cardFeedback();
  if(code.value.length!==3)return;
  const id=code.value;
  if(!Object.hasOwn(deck,id)){
    cardFeedback('Nie ma takiej karty. Sprawdź numer.');code.select();return;
  }
  code.blur();code.value='';choose(id);
};
$('reopen').onclick=()=>{camera()};
$('photo').onclick=()=>{cardFeedback()};
$('photo').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';
  const url=URL.createObjectURL(file),stamp=serial;
  $('photo').disabled=true;say('photoCaption','Odczytuję kod…');
  try{
    const img=new Image();img.src=url;await img.decode();
    const scale=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale);
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const result=await QrScanner.scanImage(canvas,{returnDetailedScanResult:true});
    if(!inGame||serial!==stamp)return;
    const id=scanned(result.data);
    if(id)choose(id);else cardFeedback('To nie jest karta z tej talii.');
  }catch{if(serial===stamp)cardFeedback('Nie odczytano kodu. Wybierz zbliżenie jednej karty lub wpisz numer.')}
  finally{URL.revokeObjectURL(url);$('photo').disabled=false;say('photoCaption','Wybierz zdjęcie kodu')}
};
$('manual').onclick=()=>{say('unknown','');$('number').value='';$('entry').showModal();$('number').focus()};
$('keypad').onsubmit=e=>{
  e.preventDefault();const id=$('number').value;
  if(!Object.hasOwn(deck,id)){say('unknown','Nie ma takiej karty. Sprawdź trzy cyfry.');return}
  $('entry').close();choose(id);
};
$('draw').onclick=()=>{
  if(seen.size===ids.length)seen.clear();
  const pool=ids.filter(id=>!seen.has(id)&&id!==current);
  choose(pool[Math.floor(Math.random()*pool.length)]);
};
function showGame(flag){
  inGame=flag;$('home').hidden=$('info').hidden=$('foot').hidden=flag;
  $('game').hidden=$('exit').hidden=!flag;window.scrollTo(0,0);
}
function begin(manual=false){
  links=manual;code.value='';cardFeedback();showGame(true);camera();
  if(initial){choose(initial);initial=null;history.replaceState(null,'',spotify.redirect)}
}
$('start').onclick=()=>{
  if(!spotify.connected()||!device)return settings();
  begin();
};
$('manualMode').onclick=()=>{
  $('spotify').close();
  if(inGame){links=true;choose(current)}else begin(true);
};
function exitGame(){
  cancel();clearTimeout(noticeTimer);closeCamera();
  if(remoteStarted&&device&&spotify.connected())spotify.pause(device.id).catch(()=>say('subtitle','W razie potrzeby zatrzymaj utwór w Spotify.'));
  remoteStarted=false;current=null;seen.clear();
  for(const el of ['card','openTrack','fix','transport','recover','clip'])$(el).hidden=true;
  say('now','Czekam na kartę');say('message','');say('notice','');showGame(false);home();
}
$('exit').onclick=exitGame;
document.addEventListener('visibilitychange',()=>{
  if(!inGame)return;
  if(document.hidden){closeCamera();if(playing&&short())pause();return}
  if($('noCam').hidden)camera();
});
addEventListener('pagehide',closeCamera);
addEventListener('pageshow',e=>{if(e.persisted&&inGame)camera()});
addEventListener('hashchange',()=>{
  const id=scanned(location.href);
  if(!id)return;
  if(inGame)choose(id);else {initial=id;home()}
});
async function init(){
  try{
    const pending=await spotify.callback();
    if(pending&&Object.hasOwn(deck,pending))initial=pending;
    if(spotify.connected())settings();
  }catch(err){settings();say('authError',err.message)}
  home();$('start').disabled=false;
  if('serviceWorker' in navigator&&window.isSecureContext&&location.protocol!=='file:'){
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
  }
}
init();
