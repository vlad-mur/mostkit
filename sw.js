// офлайн: страница из сети, а без сети из памяти устройства
const V='mostkit-2267e17331',F=["index.html", "lib/pdfmake.min.js", "lib/vfs_fonts.js", "lib/telegram-web-app.js", "fonts/golos-cyrillic.woff2", "fonts/golos-latin.woff2", "manifest.webmanifest", "icons/icon-192.png"];
addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(['./',...F])).then(()=>skipWaiting())));
addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>clients.claim())));
addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.endsWith('.mp4')||u.pathname.endsWith('version.txt'))return;
if(e.request.mode==='navigate')e.respondWith(fetch(e.request.url,{cache:'no-cache'}).then(r=>{if(r.ok){const k=r.clone();caches.open(V).then(c=>c.put('./',k))}return r}).catch(()=>caches.match('./')));
else e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request)))});
