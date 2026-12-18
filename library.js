import deck from './deck.js';
import {clean} from './spotify.js';
let db;
export function storage(){
  if(!db)db=new Promise((resolve,reject)=>{
    const req=indexedDB.open('czyj-to-hit',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('records');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{req.result.onversionchange=()=>{req.result.close();db=null};resolve(req.result)};
  });
  return db;
}
export async function records(method,...args){
  const handle=await storage();
  return new Promise((resolve,reject)=>{
    const tx=handle.transaction('records',method.startsWith('get')?'readonly':'readwrite');
    const req=tx.objectStore('records')[method](...args);
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
    tx.onerror=()=>reject(tx.error);
  });
}
export async function identify(filename){
  const name=filename.replace(/\.[^.]+$/,'').trim();
  if(/^\d{3}$/.test(name))return Object.hasOwn(deck,name)?name:null;
  for(const candidate of [name,name.replace(/^\d{1,3}[ ._-]+/,'')]){
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(clean(candidate)));
    const key=Array.from(new Uint8Array(bytes).slice(0,10),b=>b.toString(16).padStart(2,'0')).join('');
    const hits=Object.keys(deck).filter(id=>deck[id].keys.includes(key));
    if(hits.length===1)return hits[0];
  }
  return null;
}
// Accept only links generated for this deck. Never navigate to an arbitrary scanned URL.
const printedLinks=new Map(Object.entries(deck).map(([id,s])=>{
  const artist=s.artist.split(/ feat\. | i Anawa|, Bad Bunny/)[0];
  return [s.track?'https://open.spotify.com/track/'+s.track:'https://open.spotify.com/search/'+encodeURIComponent(s.title+' '+artist),id];
}));
export function scanned(text){
  const normalized=text.replaceAll('%21','!');
  if(printedLinks.has(normalized))return printedLinks.get(normalized);
  const id=/^https:\/\/(?:hitster\.akorba\.pl\/|bbqgamer\.github\.io\/hit\/)#(\d{3})$/.exec(text)?.[1];
  return Object.hasOwn(deck,id)?id:null;
}
