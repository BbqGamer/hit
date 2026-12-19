import deck from './deck.js';
// Accept only links generated for this deck. Never navigate to an arbitrary scanned URL.
const printedLinks=new Map(Object.entries(deck).map(([id,s])=>{
  const artist=s.artist.split(/ feat\. | i Anawa|, Bad Bunny/)[0];
  return [s.track?'https://open.spotify.com/track/'+s.track:'https://open.spotify.com/search/'+encodeURIComponent(s.title+' '+artist),id];
}));
export function scanned(text){
  const normalized=text.replaceAll('%21','!');
  if(printedLinks.has(normalized))return printedLinks.get(normalized);
  try{
    const url=new URL(text);
    const ownDomain=['hit.akorba.pl','hitster.akorba.pl'].includes(url.hostname)&&url.pathname==='/';
    const githubPages=url.hostname==='bbqgamer.github.io'&&['/hit','/hit/'].includes(url.pathname);
    const id=url.hash.match(/^#\/?(\d{3})\/?$/)?.[1];
    if(url.protocol==='https:'&&(ownDomain||githubPages)&&id&&Object.hasOwn(deck,id))return id;
  }catch{}
  return null;
}
