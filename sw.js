const CACHE = 'bolsa-v26';
const FICHEROS = ['./','index.html','styles.css','app.js','importar.js','config.js','manifest.webmanifest','icon-192.png','icon-512.png','escudo.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHEROS.map(f => new Request(f, { cache:'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('bolsa-') && x !== CACHE).map(x => caches.delete(x)))).then(() => clients.claim())));
// Primero la red (para ver siempre lo último); la caché solo si no hay conexión
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache:'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request)));
});
// Aviso enviado por el servicio: llega sin contenido
self.addEventListener('push', e => e.waitUntil(self.registration.showNotification('Te toca elegir turno',
  { body:'Abre la Bolsa de extras para coger un turno o renunciar.', icon:'icon-192.png', tag:'turno', renotify:true })));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({type:'window'}).then(w => w[0] ? w[0].focus() : clients.openWindow('./'))); });
