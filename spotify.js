// Public OAuth identifier for all devices. PKCE does not use a client secret.
const client='a9d58cce38214255b926ed0fe51a8e69';
const API='https://api.spotify.com/v1';
const account='https://accounts.spotify.com';
const error=msg=>{throw new Error(msg)};
const read=k=>JSON.parse(sessionStorage.getItem('hit:'+k)||'null');
const save=(k,v)=>sessionStorage.setItem('hit:'+k,JSON.stringify(v));
const b64=data=>btoa(String.fromCharCode(...new Uint8Array(data))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random=()=>b64(crypto.getRandomValues(new Uint8Array(48)));
export const redirect=location.origin+location.pathname.replace(/\/index\.html$/,'/');
const session=()=>{
  const token=read('token');
  return token?.client===client?token:null;
};
export const connected=()=>!!session()?.access_token;
let generation=0,refreshing;
export function logout(){
  generation++;save('token',null);save('request',null);
}
export async function connect(card){
  if(!window.isSecureContext || !(location.protocol==='https:' || location.hostname==='127.0.0.1'))error('Użyj HTTPS lub adresu 127.0.0.1.');
  const verifier=random(),state=random();
  const challenge=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
  save('request',{client,state,verifier,time:Date.now(),card});
  const params=new URLSearchParams({response_type:'code',client_id:client,scope:'user-read-playback-state user-modify-playback-state',
    redirect_uri:redirect,state,code_challenge_method:'S256',code_challenge:challenge});
  location.assign(account+'/authorize?'+params);
}
async function requestToken(fields,prior){
  const n=generation;
  const response=await fetch(account+'/api/token',{method:'POST',body:new URLSearchParams(fields),cache:'no-store'});
  if(n!==generation)error('Sesja zamknięta.');
  if(!response.ok){
    if(response.status===400||response.status===401)logout();
    error('Nie udało się dokończyć logowania. Połącz Spotify ponownie.');
  }
  const result=await response.json();
  if(n!==generation||!result.access_token)error('Nie udało się otworzyć sesji.');
  const token={client:fields.client_id,access_token:result.access_token,refresh_token:result.refresh_token||prior,
    expires:Date.now()+result.expires_in*1000};
  save('token',token);return token;
}
export async function callback(){
  const q=new URLSearchParams(location.search);
  if(!q.has('code')&&!q.has('error'))return;
  const request=read('request');
  history.replaceState(null,'',redirect);
  if(request?.client!==client||request.state!==q.get('state')||Date.now()-request.time>600000)error('Nieaktualna sesja. Zacznij logowanie ponownie.');
  save('request',null);
  if(q.has('error')||!q.get('code'))error('Anulowano logowanie w Spotify.');
  await requestToken({client_id:request.client,grant_type:'authorization_code',code:q.get('code'),redirect_uri:redirect,code_verifier:request.verifier});
  return request.card;
}
async function auth(force){
  const token=session();
  if(!token)error('Połącz Spotify ponownie.');
  if(!force&&token.expires>Date.now()+45000)return token.access_token;
  if(!token.refresh_token){logout();error('Sesja wygasła. Połącz ponownie.')}
  refreshing??=requestToken({client_id:token.client,grant_type:'refresh_token',refresh_token:token.refresh_token},token.refresh_token).finally(()=>{refreshing=null});
  return (await refreshing).access_token;
}
export class DeviceUnavailable extends Error {}
async function api(path,method='GET',body,signal,retry=false){
  const headers={Authorization:'Bearer '+await auth(retry)};
  if(body)headers['Content-Type']='application/json';
  const res=await fetch(API+path,{method,headers,cache:'no-store',signal,body:body?JSON.stringify(body):undefined});
  if(res.status===401&&!retry)return api(path,method,body,signal,true);
  if(res.status===401){logout();error('Sesja wygasła. Połącz Spotify ponownie.')}
  if(res.status===403){
    const reason=await res.text();
    if(/insufficient.*scope/i.test(reason))error('Spotify (403). Rozłącz i połącz konto ponownie, aby zezwolić na dostęp do urządzeń.');
    if(/registered|allowlist|not approved/i.test(reason))error('Spotify (403). Sprawdź, czy to konto jest dodane w User Management aplikacji Spotify.');
    error('Spotify odmawia dostępu (403). Sprawdź konto Premium oraz dostęp w User Management.');
  }
  if(res.status===404&&path.startsWith('/me/player')){
    throw new DeviceUnavailable('Urządzenie jest niedostępne.');
  }
  if(res.status===429)error('Limit Spotify. Spróbuj za '+(res.headers.get('Retry-After')||30)+' s.');
  if(!res.ok)error('Spotify nie wykonało polecenia. Spróbuj ponownie.');
  if(method==='GET'&&res.status!==204)return res.json();
}
export const clean=text=>text.toLowerCase().replaceAll('ł','l').normalize('NFD').replace(/[^a-z0-9]/g,'');
const mainArtist=s=>s.artist.split(/ feat\. | i Anawa|, Bad Bunny/)[0];
const strip=s=>clean(s).replace(/^the/,'');
export function exactMatch(song,data){
  const artists=[strip(mainArtist(song))];
  if(artists[0]==='bandaiwanda')artists.push('wandaibanda');
  if(artists[0]==='beatakozidrak')artists.push('beata');
  const hits=data.filter(t=>t?.id&&t.is_playable!==false&&t.artists?.some(a=>artists.includes(strip(a.name)))&&
    clean(t.name.split(/\s+(?:\(feat\.|\[feat\.|- (?:\d{4} )?remaster)/i)[0])===clean(song.title));
  return hits[0]?.id;
}
export function parseTrack(link){
  return link.trim().match(/^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/|spotify:track:)([a-zA-Z0-9]{22})(?:\?[^#\s]*)?$/)?.[1];
}
export const override=id=>localStorage.getItem('track:'+id);
const known=(id,s)=>override(id)||s.track||read('resolved:'+id);
export function link(id,s){
  const t=known(id,s);
  return t?'https://open.spotify.com/track/'+t:'https://open.spotify.com/search/'+encodeURIComponent(s.title+' '+mainArtist(s));
}
export async function resolve(id,s,signal){
  let track=known(id,s);
  if(!track){
    for(const q of [s.title+' '+mainArtist(s), s.title]){
      const data=await api('/search?'+new URLSearchParams({q,type:'track',limit:'10'}),'GET',null,signal);
      track=exactMatch(s,data.tracks?.items||[]);
      if(track)break;
    }
    if(!track)error('Brak pewnego dopasowania. Sprawdź numer karty po rundzie albo zeskanuj następną.');
    save('resolved:'+id,track);
  }
  return track;
}
// Spotify may report a currently playing device without a stable ID.
// In that case the documented play/pause target is the active player.
export const ACTIVE='@active';
export async function devices(signal){
  const data=await api('/me/player/devices','GET',null,signal);
  const reported=data?.devices??[];
  const list=reported.filter(d=>d?.id&&!d.is_restricted);
  let active=reported.find(d=>d?.is_active);
  if(!active&&!list.length){
    const state=await api('/me/player','GET',null,signal);
    if(state?.device?.is_active||state?.is_playing)active=state.device;
  }
  if(active&&!active.is_restricted&&!list.some(d=>d.id===active.id)){
    list.unshift({...active,id:active.id||ACTIVE,is_active:true});
  }
  const restricted=!!active?.is_restricted||reported.some(d=>d?.is_restricted);
  return {list,restricted};
}
// Serialize commands. If another card arrives, skip stale queued commands but
// let an already submitted request finish before sending the replacement.
let tail=Promise.resolve();
function command(action,device,body,signal){
  if(!device)error('Wybierz urządzenie Spotify.');
  const send=async()=>{
    signal?.throwIfAborted();
    const timeout=new AbortController();
    const timer=setTimeout(()=>timeout.abort(),10000);
    try{
      const target=device===ACTIVE?'':'?'+new URLSearchParams({device_id:device});
      await api('/me/player/'+action+target,'PUT',body,timeout.signal);
    }finally{clearTimeout(timer)}
  };
  const result=tail.then(send);
  tail=result.catch(()=>{});
  return result;
}
export const play=(track,device,signal)=>command('play',device,track?{uris:['spotify:track:'+track],position_ms:0}:null,signal);
export const pause=(device,signal)=>command('pause',device,null,signal);

// Some Connect clients publish the new track and active device separately.
// A missing player snapshot is not in itself evidence of a disconnection.
function matches(item,track){
  return item?.id===track||item?.linked_from?.id===track||item?.uri==='spotify:track:'+track;
}
async function inspectPlayback(track,device,signal,secondary){
  const state=await api('/me/player','GET',null,signal);
  signal.throwIfAborted();
  const actual=state?.device;
  if(actual?.is_restricted)return {issue:'restricted'};
  if(device!==ACTIVE&&actual?.id&&actual.id!==device)return {issue:'other'};
  let playback=state;
  if(!matches(state?.item,track)&&secondary){
    // The currently-playing endpoint has no device identity. Always corroborate
    // it with a fresh device list before sending a command.
    playback=await api('/me/player/currently-playing','GET',null,signal);
    signal.throwIfAborted();
  }
  if(!matches(playback?.item,track))return {issue:playback?.item?'track':'empty'};
  let target=actual;
  if(!actual?.id||actual.is_active===false||playback!==state){
    const data=await api('/me/player/devices','GET',null,signal);
    signal.throwIfAborted();
    const available=data?.devices||[];
    const active=available.find(d=>d.is_active);
    if(active&&device!==ACTIVE&&active.id!==device)return {issue:'other'};
    target=device===ACTIVE?active:available.find(d=>d.id===device);
    if(!target||target.is_restricted)return {issue:target?'restricted':'empty'};
    // Without an active device, only trust an exact pair from the same
    // snapshot. An inactive Web Player may already have loaded the track.
    if(!target.is_active&&(!actual?.id||actual.id!==target.id||playback!==state))return {issue:'empty'};
  }
  if(typeof playback.is_playing!=='boolean')return {issue:'empty'};
  return {
    id:target.id,paused:!playback.is_playing,muted:target.volume_percent===0,
    position:Number.isFinite(playback.progress_ms)?playback.progress_ms/1000:null,
    canResume:!playback.actions?.disallows?.resuming
  };
}
export async function confirmPlayback(track,device,signal,autoResume,onResume,checkOnly=false){
  const waits=checkOnly?[0,650]:[550,800,1150,1600,2000];
  let resumed=false,status;
  for(let i=0;i<waits.length;i++){
    await new Promise(resolve=>setTimeout(resolve,waits[i]));
    signal.throwIfAborted();
    status=await inspectPlayback(track,device,signal,i===2||i===waits.length-1);
    if(status.issue)continue;
    if(!status.paused)return status;
    if(i===0)continue;
    if(!autoResume||resumed||!status.id||!status.canResume||status.position>=1)return status;
    onResume();resumed=true;
    await play(null,status.id,signal);
    // Allow two fresh observations after a late resume.
    while(waits.length<i+3)waits.push(1250);
  }
  const {list,restricted}=await devices(signal);
  signal.throwIfAborted();
  const selected=list.find(d=>device===ACTIVE?d.is_active:d.id===device);
  if(!selected){
    if(restricted&&status.issue==='restricted')error('Spotify nie pozwala sterować tym urządzeniem.');
    throw new DeviceUnavailable('Wybranego odtwarzacza nie ma już na liście urządzeń.');
  }
  const reason={
    restricted:'Spotify nie pozwala sterować tym urządzeniem.',
    other:'Spotify zgłasza inne aktywne urządzenie.',
    track:'Spotify nadal zgłasza inny utwór.',
    empty:'Odtwarzacz jest dostępny, ale nie zgłasza stanu utworu.'
  };
  return {unconfirmed:reason[status.issue]};
}
