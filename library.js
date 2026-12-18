import deck from './deck.js';
// Accept only links generated for this deck. Never navigate to an arbitrary scanned URL.
const printedLinks=new Map(Object.entries(deck).map(([id,s])=>{
  const artist=s.artist.split(/ feat\. | i Anawa|, Bad Bunny/)[0];
  return [s.track?'https://open.spotify.com/track/'+s.track:'https://open.spotify.com/search/'+encodeURIComponent(s.title+' '+artist),id];
}));
export function scanned(text){
  const normalized=text.replaceAll('%21','!');
  if(printedLinks.has(normalized))return printedLinks.get(normalized);
  const id=/^https:\/\/(?:hit(?:ster)?\.akorba\.pl\/|bbqgamer\.github\.io\/hit\/)#(\d{3})$/.exec(text)?.[1];
  return Object.hasOwn(deck,id)?id:null;
}
