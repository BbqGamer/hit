const prefix='czyj-hit:'+self.registration.scope+':';
const CACHE=prefix+'v16';
const assets=['./','./index.html','./style.css','./app.js','./camera.js','./deck.js','./library.js','./spotify.js','./install.js','./play.svg','./icon.png','./small.png','./apple-touch-icon.png','./maskable.png','./manifest.webmanifest','./vendor/qr-scanner.min.js','./vendor/qr-scanner-worker.min.js'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(assets.map(url=>new Request(new URL(url,self.registration.scope),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key!==CACHE&&key.startsWith(prefix))await caches.delete(key);
  }
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||!request.url.startsWith(self.registration.scope))return;
  const key=request.mode==='navigate'?self.registration.scope:request;
  event.respondWith(caches.open(CACHE).then(async cache=>(await cache.match(key))||fetch(request)));
});
