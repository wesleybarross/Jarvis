/* Service worker do Jarvis.
 * Estratégia: rede primeiro, cache como reserva. Assim o app sempre pega a
 * versão mais nova quando há internet (importante no GitHub Pages) e ainda
 * abre quando está offline. Só arquivos do próprio site entram no cache;
 * chamadas a APIs (Gemini, Firebase, clima, notícias) nunca são interceptadas. */
const CACHE = "jarvis-v1";
const PRECACHE = [
  "jarvis.html",
  "app.js",
  "style.css",
  "manifest.json",
  "favicon.png",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png"
];

self.addEventListener("install", function(event){
  event.waitUntil(
    caches.open(CACHE)
      .then(function(cache){ return cache.addAll(PRECACHE); })
      .then(function(){ return self.skipWaiting(); })
      .catch(function(){ /* se algum arquivo falhar, o app segue funcionando online */ })
  );
});

self.addEventListener("activate", function(event){
  event.waitUntil(
    caches.keys()
      .then(function(keys){
        return Promise.all(keys.filter(function(k){ return k !== CACHE; })
          .map(function(k){ return caches.delete(k); }));
      })
      .then(function(){ return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function(event){
  const req = event.request;
  if(req.method !== "GET") return;
  const url = new URL(req.url);
  if(url.origin !== self.location.origin) return; // APIs e CDNs passam direto

  event.respondWith(
    fetch(req).then(function(res){
      if(res && res.ok){
        const copy = res.clone();
        caches.open(CACHE).then(function(cache){ cache.put(req, copy); }).catch(function(){});
      }
      return res;
    }).catch(function(){
      return caches.match(req, { ignoreSearch: true }).then(function(hit){
        return hit || (req.mode === "navigate" ? caches.match("jarvis.html") : Response.error());
      });
    })
  );
});
