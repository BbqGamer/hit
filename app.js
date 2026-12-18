import {createCamera} from './camera.js';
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
let initial=scanned(location.href),noticeTimer;
let device=null,deviceRequest,remoteStarted=false,pendingCard=null,returnCount=0;
let timer,elapsed=0,since=0,action='',busy=false,currentTrack;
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
  $('connect').hidden=false;
  $('connect').querySelector('span').textContent=device?.name||(online?'Ustawienia Spotify':'Inne opcje');
  $('startIcon').setAttribute('href',online&&device?'#scan':'#music');
  $('start').querySelector('span').textContent=!online?'Połącz ze Spotify':!device?'Wybierz urządzenie':initial?'Zagraj kartę '+initial:'Zaczynamy';
  say('mode',online&&device?'Wszyscy zgadują':'Spotify Connect');
  say('subtitle',!online?'Połącz konto Premium raz na całą rozgrywkę. Potem wystarczy zeskanować kartę.':
    !device?'Otwórz Spotify na telefonie lub głośniku i wybierz, gdzie ma grać muzyka.':
    short()?'Skanuj po jednej karcie. Każdy fragment trwa 30 sekund.':'Kolejny skan zmieni utwór. Muzykę możesz zatrzymać w każdej chwili.');
}
$('info').onclick=()=>$('rules').showModal();
document.querySelectorAll('.dismiss').forEach(el=>el.onclick=()=>el.closest('dialog').close());
async function login(){
  if($('retryLogin').disabled)return;
  $('start').disabled=$('retryLogin').disabled=true;
  say('authError','');
  try{
    await spotify.connect(inGame?current:initial);
  }catch(err){
    if(!$('spotify').open)settings();
    say('authError',err.message);
  }finally{
    $('start').disabled=$('retryLogin').disabled=false;
  }
}
$('retryLogin').onclick=login;
$('logout').onclick=()=>{
  if(inGame)exitGame();
  deviceRequest?.abort();spotify.logout();device=null;select.replaceChildren();
  say('authError','');$('spotify').close();home();
};
const select=$('devices');
const webPlayer=name=>/web player|odtwarzacz internetowy|chrome|firefox|safari|edge|brave|opera/i.test(name);
const browserHint='Na komputerze kliknij raz Play w karcie open.spotify.com. Zostaw ją otwartą i skanuj telefonem.';
function selectedHint(){
  const name=select.selectedOptions[0]?.textContent||'';
  const phoneHint='Włącz muzykę w Spotify na iPhonie i wróć do skanera. Jeśli iOS uśpi Spotify, otwórz je ponownie.';
  say('deviceHint',webPlayer(name)?browserHint:/iphone/i.test(name)?phoneHint:
    'Wybierz, gdzie ma grać muzyka. Karty nadal skanujesz telefonem.');
}
select.onchange=()=>{$('applyDevice').disabled=!select.value;selectedHint()};
function addDevice(name,value=''){
  const option=document.createElement('option');
  option.textContent=name;option.value=value;select.append(option);
}
async function refreshDevices(){
  const wanted=select.value||device?.id;
  deviceRequest?.abort();deviceRequest=new AbortController();
  const {signal}=deviceRequest;
  select.replaceChildren();select.disabled=true;$('applyDevice').disabled=true;
  addDevice('Szukam urządzeń…');
  say('authError','');say('deviceHint','');
  try{
    const {list,restricted}=await spotify.devices(signal);
    if(signal.aborted)return;
    const target=wanted?list.find(d=>d.id===wanted):list.find(d=>d.is_active);
    select.replaceChildren();
    if(!target)addDevice(list.length?'Wybierz urządzenie':'Brak urządzeń');
    for(const d of list)addDevice(d.name||'Aktywny odtwarzacz Spotify',d.id);
    select.value=target?.id||'';select.disabled=!list.length;select.onchange();
    if(!list.length)say('deviceHint',
      restricted?'Spotify nie pozwala sterować tym urządzeniem. Wybierz inny odtwarzacz w Spotify.':
      'Włącz dowolny utwór w Spotify na tym samym koncie. Zostaw go włączonego i wróć tutaj.');
    return list;
  }catch(err){
    if(signal.aborted)return;
    select.replaceChildren();addDevice('Nie pobrano listy');
    const message=err instanceof TypeError?'Nie udało się połączyć ze Spotify. Sprawdź internet i odśwież listę.':err.message;
    say('deviceHint',spotify.connected()?message:'');home();
    if(!spotify.connected())say('authError','Połącz Spotify ponownie.');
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
  if(pendingCard)deviceRequest?.abort();
  pendingCard=null;$('checkPlayback').hidden=true;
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
  $('clip').hidden=false;progress(elapsed);
  clearInterval(timer);
  timer=setInterval(updateClock,200);
  updateClock();
}
function updateClock(){
  const seconds=elapsed+(performance.now()-since)/1000;
  progress(seconds);
  if(seconds>=30)pause(true);
}
// Replaying is opt-in through the original scan, and only for the exact
// device previously selected. Names and the "active" alias can change.
function waitForDevice(err,scanReturn){
  if(!(err instanceof spotify.DeviceUnavailable)||!device||device.id===spotify.ACTIVE)return;
  pendingCard={id:current,deviceId:device.id,checking:false};
  say('now','Czekam na Spotify');
  say('message',err.message+' Otwórz Spotify na urządzeniu „'+device.name+'” i wróć do gry. Karta '+current+' czeka.');
  if(scanReturn!==returnCount&&!document.hidden)retryOnReturn();
}
async function retryOnReturn(){
  const pending=pendingCard;
  if(!pending||pending.checking||!spotify.connected())return;
  pending.checking=true;
  const valid=()=>pending===pendingCard&&inGame&&!document.hidden&&
    pending.id===current&&pending.deviceId===device?.id&&spotify.connected();
  try{
    for(const delay of [0,1200,2400]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(!valid())return;
      const dialog=$('spotify').open;
      if(document.querySelector('dialog[open]')&&!dialog)return;
      if(dialog&&select.value&&select.value!==pending.deviceId)return;
      const list=await refreshDevices();
      if(!valid()||!list||dialog!==$('spotify').open)return;
      if(!list.some(d=>d.id===pending.deviceId))continue;
      if(dialog)$('spotify').close();
      else if(document.querySelector('dialog[open]'))return;
      choose(pending.id);
      return;
    }
    if(valid())say('message','Wciąż nie widzę urządzenia „'+device.name+'”. Włącz na nim muzykę lub wybierz urządzenie ponownie. Karta '+current+' czeka.');
  }finally{pending.checking=false}
}
function remoteError(err){
  $('checkPlayback').hidden=true;clearInterval(timer);action='retry';state(false);say('now','Nie udało się zagrać');
  say('message',navigator.onLine===false?'Spotify wymaga internetu.':err.message||'Sprawdź połączenie.');
  $('transport').hidden=false;$('recover').hidden=false;$('fix').hidden=false;
}
async function startPlaying(track,stamp,signal,mode='start'){
  const target=device.id;
  $('checkPlayback').hidden=true;say('message','');
  if(mode!=='check'){
    say('now',mode==='resume'?'Wznawiam…':'Włączam utwór…');
    await spotify.play(mode==='resume'?null:track,target,signal);
    if(stamp!==serial)return;
  }
  say('now','Sprawdzam odtwarzanie…');
  const status=await spotify.confirmPlayback(track,target,signal,mode==='start',()=>{
    if(stamp===serial)say('now','Spotify zatrzymało utwór. Wznawiam…');
  },mode==='check');
  if(stamp!==serial)return;
  busy=false;$('toggle').disabled=false;
  if(status.unconfirmed||status.paused){
    remoteStarted=false;action=status.paused?'resume':'retry';state(false);
    say('now',status.paused?'Spotify jest na pauzie':'Sprawdź odtwarzacz');
    const help=webPlayer(device.name)?browserHint:'Włącz muzykę na urządzeniu „'+device.name+'”.';
    const reason=status.unconfirmed?status.unconfirmed+' ':'';
    say('message',reason+help+' Gdy usłyszysz muzykę, stuknij „Sprawdź odtwarzanie”.');
    $('transport').hidden=$('recover').hidden=$('checkPlayback').hidden=false;
    return;
  }
  remoteStarted=true;
  if(status.position!=null)elapsed=status.position;
  $('recover').hidden=true;
  running();
  if(status.muted)notice('Urządzenie ma głośność ustawioną na zero.');
}
async function choose(id){
  if(!inGame||!Object.hasOwn(deck,id))return;
  let sending=false;
  const scanReturn=returnCount;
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
    sending=true;remoteStarted=true;
    currentTrack=track;
    await startPlaying(track,stamp,signal);
  }catch(err){
    if(stamp!==serial)return;
    if(remoteStarted&&!sending&&spotify.connected())spotify.pause(device.id,signal).catch(()=>notice('Sprawdź, czy muzyka się zatrzymała.'));
    remoteStarted=false;remoteError(err);
    if(sending)waitForDevice(err,scanReturn);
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
  return continuePlayback('resume');
};
$('checkPlayback').onclick=()=>continuePlayback('check');
async function continuePlayback(mode){
  if(busy||!inGame||!currentTrack)return;
  const stamp=serial,scanReturn=returnCount;
  busy=true;$('toggle').disabled=true;remoteStarted=mode==='resume';
  try{
    await startPlaying(currentTrack,stamp,controller.signal,mode);
  }catch(err){
    if(serial===stamp){busy=false;$('toggle').disabled=false;remoteStarted=false;remoteError(err);waitForDevice(err,scanReturn)}
  }
}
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
const camera=createCamera(video,text=>{
  if(!inGame)return;
  const id=scanned(text);
  if(!id){notice('To nie jest karta z tej talii.');return}
  if(id!==current)choose(id);
},cameraOff);
function openCamera(){
  if(!inGame)return;
  $('noCam').hidden=true;$('manual').hidden=false;
  $('camera').classList.remove('noPreview');
  say('prompt','Zeskanuj kartę');
  camera.open();
}
function cameraOff(msg){
  say('camMessage',msg);say('prompt','Wybierz kartę');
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
$('reopen').onclick=openCamera;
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
  links=manual;code.value='';cardFeedback();showGame(true);openCamera();
  if(initial){choose(initial);initial=null;history.replaceState(null,'',spotify.redirect)}
}
$('start').onclick=()=>{
  if(!spotify.connected())return login();
  if(!device)return settings();
  begin();
};
$('manualMode').onclick=()=>{
  $('spotify').close();
  if(inGame){links=true;choose(current)}else begin(true);
};
function exitGame(){
  cancel();clearTimeout(noticeTimer);camera.close();
  if(remoteStarted&&device&&spotify.connected())spotify.pause(device.id).catch(()=>say('subtitle','W razie potrzeby zatrzymaj utwór w Spotify.'));
  remoteStarted=false;current=null;seen.clear();
  for(const el of ['card','openTrack','fix','transport','recover','clip'])$(el).hidden=true;
  say('now','Czekam na kartę');say('message','');say('notice','');showGame(false);home();
}
$('exit').onclick=exitGame;
function foreground(){
  if(document.hidden)return;
  returnCount++;
  if(inGame&&pendingCard)retryOnReturn();
  else if($('spotify').open&&spotify.connected())refreshDevices();
  if(!inGame)return;
  if(playing&&short()&&!busy)updateClock();
  camera.resume();
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)camera.suspend();
  else foreground();
});
addEventListener('pagehide',e=>e.persisted?camera.suspend():camera.close());
addEventListener('pageshow',e=>{if(e.persisted)foreground()});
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
