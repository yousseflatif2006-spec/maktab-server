// الشبكة أولًا: أي تحديث على السيرفر يظهر على طول، والكاش احتياطي لو النت قطع
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET'||new URL(r.url).pathname.startsWith('/api/'))return;
 e.respondWith(fetch(r).then(res=>{const c=res.clone();caches.open('maktab-v2').then(x=>x.put(r,c)).catch(()=>{});return res}).catch(()=>caches.match(r)))});
