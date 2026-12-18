import {setupInstall} from './install.js';
import QrScanner from './vendor/qr-scanner.min.js';
import deck from './deck.js';
import * as spotify from './spotify.js';
import {records,identify,scanned} from './library.js';

setupInstall();
const $=id=>document.getElementById(id);
const ids=Object.keys(deck).sort();
let files=new Set(),scanner,context,source,buffer,offset=0,since=0,controller;
let current=null,serial=0,playing=false,kind='',seen=new Set(),inGame=false,remoteStarted=false;
let mode=localStorage.getItem('mode')==='local'?'local':'spotify';
let initial=scanned(location.href),cameraGeneration=0,noticeTimer;
const video=document.querySelector('video');
const remote=()=>mode==='spotify';
const say=(id,text)=>{$(id).textContent=text};
function notice(text){
  say('notice',text);clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>say('notice',''),5000);
}
function home(){
  const online=spotify.connected();
  $('spotMode').setAttribute('aria-pressed',String(remote()));
  $('localMode').setAttribute('aria-pressed',String(!remote()));
  $('library').hidden=remote();$('connect').hidden=!remote()||location.protocol==='file:'||window.isSecureContext===false;
  $('loggedOut').hidden=online;$('loggedIn').hidden=!online;
  $('connect').querySelector('span').textContent=online?'Spotify połączone':'Połącz ze Spotify';
  say('count',files.size+' / '+ids.length);
  $('start').querySelector('span').textContent=initial?'Zagraj kartę '+initial:'Zaczynamy';
  say('mode',remote()?(online?'Spotify Premium':'Spotify dla DJ-a'):(files.size?'Twoje nagrania':'Zagadki głosowe'));
  const manual=window.isSecureContext===false;
  if(manual){
    say('subtitle',remote()?'Wpisz numer karty lub wybierz zdjęcie kodu. Otwórz utwór w Spotify jako DJ.':'Wpisz trzy cyfry z karty, by usłyszeć nagranie lub zagadkę.');
    return;
  }
  say('subtitle',remote()?(online?'Włącz Spotify na wybranym urządzeniu. Potem wystarczy zeskanować kartę.':'Zeskanuj kartę i otwórz utwór w Spotify. Tylko DJ powinien widzieć ekran.'):(files.size?'Skan uruchomi muzykę. Dla kart bez nagrania pojawi się zagadka.':'Skanuj karty i zgaduj z podpowiedzi lub dodaj własne nagrania.'));
}
function setMode(m){mode=m;localStorage.setItem('mode',mode);home()}
$('spotMode').onclick=()=>setMode('spotify');
$('localMode').onclick=()=>setMode('local');
$('info').onclick=()=>$('rules').showModal();
document.querySelectorAll('.dismiss').forEach(el=>el.onclick=()=>el.closest('dialog').close());
$('connect').onclick=()=>{$('spotify').showModal()};
say('uri',spotify.redirect);
$('client').value=localStorage.getItem('client')||'';
$('authorization').onsubmit=async e=>{
  e.preventDefault();
  const id=$('client').value.trim();
  localStorage.setItem('client',id);
  try{await spotify.connect(id,initial)}catch(err){say('authError',err.message)}
};
$('logout').onclick=()=>{spotify.logout();say('authError','');home()};
$('speech').checked=localStorage.getItem('speech')!=='no';
$('speech').onchange=()=>localStorage.setItem('speech',$('speech').checked?'yes':'no');
function library(){
  say('totals',files.size+' z '+ids.length+' nagrań na tym urządzeniu.');
  say('missing',ids.filter(id=>!files.has(id)).join(' · ')||'Wszystkie gotowe!');
  $('manage').hidden=!files.size;
  $('stored').replaceChildren();
  for(const id of [...files].sort()){
    const item=document.createElement('div'),remove=document.createElement('button');
    item.textContent=id+' · '+deck[id].title;
    remove.textContent='Usuń';
    remove.onclick=async()=>{
      if(!confirm('Usunąć nagranie '+id+' z tego urządzenia?'))return;
      try{await records('delete',id);files.delete(id);library()}catch{say('report','Nie udało się usunąć nagrania.')}
    };
    item.append(remove);$('stored').append(item);
  }
  home();
}
$('library').onclick=()=>{library();$('lib').showModal()};
function audio(){
  context??=new (window.AudioContext||window.webkitAudioContext)();
  return context;
}
$('files').onchange=async e=>{
  const batch=[...e.target.files],saved=new Set();
  if(!batch.length)return;
  $('files').disabled=true;$('errors').replaceChildren();$('problems').hidden=true;
  $('progress').max=batch.length;$('progress').value=0;$('progress').hidden=false;
  for(const file of batch){
    say('report','Sprawdzam plik '+($('progress').value+1)+' z '+batch.length+'…');
    try{
      const id=await identify(file.name);
      if(!id)throw Error('nieznany numer lub tytuł');
      if(saved.has(id))throw Error('powtórka karty '+id);
      if(file.size>50000000)throw Error('powyżej 50 MB');
      const data=await file.arrayBuffer();
      await audio().decodeAudioData(data.slice(0));
      await records('put',data,id);
      saved.add(id);files.add(id);
    }catch(err){
      const li=document.createElement('li');
      li.textContent=file.name+' — '+(err.name==='QuotaExceededError'?'brak miejsca':err.name==='Error'?err.message:'nie można wczytać nagrania');
      $('errors').append(li);$('problems').hidden=false;
    }
    $('progress').value++;
  }
  $('files').value='';$('files').disabled=false;$('progress').hidden=true;
  say('report','Zapisano '+saved.size+' z '+batch.length+' plików.');library();
};
function stopSource(){
  if(source){source.onended=null;source.stop();source.disconnect();source=null}
  window.speechSynthesis?.cancel();
}
function cancel(){
  serial++;controller?.abort();controller=new AbortController();stopSource();playing=false;
}
function state(running){
  playing=running;
  say('toggle',playing?'Pauza':kind==='clue'?'Przeczytaj':'Wznów');
}
function finished(){
  state(false);offset=0;say('toggle','Powtórz');
  if(kind==='local')say('now','Koniec nagrania');
}
function startFile(){
  stopSource();
  const ctx=audio();
  if(ctx.state!=='running'){say('now','Dotknij „Wznów”, aby zagrać');state(false);return}
  source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);
  source.onended=finished;
  since=ctx.currentTime;
  source.start(0,offset);state(true);say('now','Teraz gra');
}
function clue(){
  kind='clue';say('now','Zagadka');say('message',deck[current].clue);
  if(!$('speech').checked||!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
  const stamp=serial,voice=new SpeechSynthesisUtterance(deck[current].clue);
  voice.lang='pl-PL';voice.rate=.94;
  voice.onend=voice.onerror=()=>{if(serial===stamp)finished()};
  $('transport').hidden=false;state(true);speechSynthesis.speak(voice);
}
function link(){
  const url=spotify.link(current,deck[current]);
  $('openTrack').href=url;
  say('openTrack',url.includes('/track/')?'Otwórz w Spotify':'Wyszukaj w Spotify');
  $('openTrack').hidden=false;$('fix').hidden=false;
}
function remoteError(err){
  state(false);kind='retry';say('now','Nie udało się zagrać');
  say('message',navigator.onLine===false?'Spotify wymaga internetu.':err.message||'Sprawdź połączenie.');
  $('transport').hidden=false;say('toggle','Ponów próbę');link();
}
async function choose(id){
  if(!inGame||!Object.hasOwn(deck,id))return;
  cancel();current=id;seen.add(id);code.value='';cardFeedback();
  const stamp=serial,signal=controller.signal;
  kind='';offset=0;buffer=null;
  $('openTrack').hidden=$('fix').hidden=$('transport').hidden=true;
  $('card').hidden=false;say('card','Karta '+id);say('notice','');say('message','');
  say('now','Chwileczkę…');
  if(remote()){
    if(!spotify.connected()){
      say('now','Karta gotowa');link();
      say('message',navigator.onLine===false?'Spotify wymaga połączenia z internetem.':'Otwórz utwór i zasłoń ekran przed graczami.');return;
    }
    try{
      const track=await spotify.resolve(id,deck[id],signal);
      if(stamp!==serial)return;
      await spotify.play(track,signal);
      if(stamp!==serial)return;
      kind='remote';remoteStarted=true;state(true);say('now','Gra w Spotify');
      $('transport').hidden=false;$('fix').hidden=false;
    }catch(err){if(stamp===serial)remoteError(err)}
    return;
  }
  if(!files.has(id)){clue();return}
  kind='local';
  try{
    const ctx=audio();
    const data=await records('get',id);
    if(stamp!==serial)return;
    const decoded=await ctx.decodeAudioData(data);
    if(stamp!==serial)return;
    buffer=decoded;$('transport').hidden=false;startFile();
  }catch{if(stamp===serial){clue();notice('Nie można odtworzyć pliku. Dodaj go ponownie.')}}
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
function unlock(){
  if(!remote()&&files.size){
    const ctx=audio();
    const silent=ctx.createBufferSource();
    silent.buffer=ctx.createBuffer(1,1,ctx.sampleRate);
    silent.connect(ctx.destination);silent.start();
    ctx.resume().catch(()=>notice('Dotknij „Wznów”, aby włączyć dźwięk.'));
  }
}
$('restart').onclick=()=>{unlock();choose(current)};
$('toggle').onclick=async()=>{
  const stamp=serial;
  if(kind==='retry'||(kind==='clue'&&!playing)){choose(current);return}
  if(kind==='remote'){
    const signal=controller.signal;
    $('toggle').disabled=true;
    try{
      if(playing)await spotify.pause(signal);else await spotify.play(null,signal);
      if(serial===stamp){state(!playing);say('now',playing?'Gra w Spotify':'Pauza')}
    }catch(err){if(serial===stamp)remoteError(err)}
    finally{$('toggle').disabled=false}
  }else if(kind==='local'){
    if(playing){
      offset+=context.currentTime-since;if(offset>=buffer.duration)offset=0;
      stopSource();state(false);say('now','Pauza');
    }else{
      try{await audio().resume();if(serial===stamp)startFile()}catch{notice('Spróbuj ponownie włączyć dźwięk.')}
    }
  }else if(kind==='clue'){stopSource();state(false)}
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
  code.blur();code.value='';unlock();choose(id);
};
$('reopen').onclick=()=>{unlock();camera()};
$('photo').onclick=()=>{unlock();cardFeedback()};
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
  $('entry').close();unlock();choose(id);
};
$('draw').onclick=()=>{
  if(seen.size===ids.length)seen.clear();
  const pool=ids.filter(id=>!seen.has(id)&&id!==current);
  unlock();choose(pool[Math.floor(Math.random()*pool.length)]);
};
function showGame(flag){
  inGame=flag;$('home').hidden=$('info').hidden=$('foot').hidden=flag;
  $('game').hidden=$('exit').hidden=!flag;window.scrollTo(0,0);
}
$('start').onclick=()=>{
  code.value='';cardFeedback();showGame(true);unlock();camera();
  if(initial){choose(initial);initial=null;history.replaceState(null,'',spotify.redirect)}
};
$('exit').onclick=()=>{
  cancel();closeCamera();
  if(remoteStarted&&spotify.connected())spotify.pause().catch(()=>say('subtitle','W razie potrzeby zatrzymaj utwór w Spotify.'));
  remoteStarted=false;current=null;seen.clear();kind='';buffer=null;
  for(const el of ['card','openTrack','fix','transport'])$(el).hidden=true;
  say('now','Czekam na kartę');say('message','');say('notice','');showGame(false);home();
};
document.addEventListener('visibilitychange',()=>{
  if(!inGame)return;
  if(document.hidden){closeCamera();return}
  if($('noCam').hidden)camera();
  if(kind==='local'&&playing&&context.state!=='running'){
    offset=(offset+context.currentTime-since)%buffer.duration;stopSource();state(false);say('now','Wznów nagranie');
  }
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
  }catch(err){say('authError',err.message);$('spotify').showModal()}
  try{files=new Set(await records('getAllKeys'))}
  catch{say('report','Pamięć lokalna niedostępna. Włącz w przeglądarce dane witryn.');$('files').disabled=true}
  home();$('start').disabled=false;
  say('offline','Spotify wymaga internetu. Do trybu offline na telefonie potrzebny jest adres HTTPS.');
  if('serviceWorker' in navigator && window.isSecureContext && location.protocol!=='file:')try{
    await navigator.serviceWorker.register('./sw.js');await navigator.serviceWorker.ready;
    say('offline','Pliki i teksty zagadek są dostępne offline. Spotify wymaga internetu.');
  }catch{say('offline','Tryb offline niedostępny w tej przeglądarce.')}
}
init();
