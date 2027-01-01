const CACHE = 'bolsa-v6.59';
const FICHEROS = ['./','index.html','styles.css','app.js','importar.js','informes.js','config.js','manifest.webmanifest','icon-192.png','icon-512.png','escudo.png','prendas.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHEROS.map(f => new Request(f, { cache:'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('bolsa-') && x !== CACHE).map(x => caches.delete(x)))).then(() => clients.claim())));
// Primero la red (para ver siempre lo último); la caché solo si no hay conexión
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache:'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request)));
});
// Aviso enviado por el servicio: llega sin contenido; el texto depende de quién use este móvil
const apunte = k => caches.open('avisos-rol').then(c => c.match(k)).then(r => r ? r.text() : '');
// Lo único público de la base: cuándo se mandó el resumen y cuándo hubo un error (sin nombres ni datos)
const AVISO = 'https://bolsa-extras-bbec4-default-rtdb.europe-west1.firebasedatabase.app/aviso.json';
const anota = (k, v) => caches.open('avisos-rol').then(c => c.put(k, new Response(String(v))));
async function movil() {
  const s = await self.registration.pushManager?.getSubscription();
  if (!s) return '';
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s.endpoint)));
  return [...h.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function queAviso() {
  const prueba = Number(await apunte('./prueba'));
  if (prueba && Date.now() - prueba < 12e4) { await anota('./prueba', 0); return ['Aviso de prueba', 'Los avisos llegan bien a este móvil.', 'prueba']; }
  const [rol, parada] = await Promise.all([apunte('./rol'), apunte('./parada')]);
  const av = await fetch(AVISO, { cache:'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) || {};
  // Recordatorio del turno extra de mañana (la marca va por móvil, sin nombres)
  const rec = av.recordatorio?.[await movil()];
  if (rec && rec.t > Number(await apunte('./recordatorioVisto')) && Date.now() - rec.t < 432e5) {
    await anota('./recordatorioVisto', rec.t);
    const tramos = { M:'de mañana (06:00 a 14:00)', T:'de tarde (14:00 a 22:00)', N:'de noche (22:00 a 06:00)' };
    return ['Mañana tienes turno extra', 'Recuerda: turno ' + [...rec.x].map(l => tramos[l]).filter(Boolean).join(' y ') + '.', 'recordatorio'];
  }
  if (rol === 'a24' && av.sugerencia && av.sugerencia > Number(await apunte('./sugerenciaVista')) && Date.now() - av.sugerencia < 432e5) {
    await anota('./sugerenciaVista', av.sugerencia);
    return ['Nueva sugerencia', 'Abre la app y mírala en la campana o en Ajustes.', 'sugerencia'];
  }
  if (rol === 'inspector' || rol === 'j1') {
    if (av.error && av.error > Number(await apunte('./errorVisto')) && Date.now() - av.error < 432e5) {
      await anota('./errorVisto', av.error);
      return ['Error de datos', 'Un agente ha marcado un error en su resumen. Míralo en Gestión.', 'revision'];
    }
    if (av.solicitud && av.solicitud > Number(await apunte('./solicitudVista')) && Date.now() - av.solicitud < 432e5) {
      await anota('./solicitudVista', av.solicitud);
      return ['Prolongación o juicio por revisar', 'Un agente lo ha comunicado. Míralo en Gestión.', 'solicitud'];
    }
    // Los mandos también dan el visto bueno: resumen del día 5 y resumen corregido
    const suyo = av.corregido?.[await movil()];
    if (suyo && suyo > Number(await apunte('./corregidoVisto')) && Date.now() - suyo < 432e5) {
      await anota('./corregidoVisto', suyo);
      return ['Resumen corregido', 'Abre la Bolsa de extras para revisarlo y dar el visto bueno.', 'resumen'];
    }
    if (av.resumen && new Date().getDate() === 5 && await apunte('./resumenVisto') !== av.resumen) {
      await anota('./resumenVisto', av.resumen);
      return ['Resumen del mes disponible', 'Abre la Bolsa de extras para revisarlo y dar el visto bueno.', 'resumen'];
    }
    const leido = av.leido?.[rol];
    if (leido && leido > Number(await apunte('./leidoVisto')) && Date.now() - leido < 432e5) {
      await anota('./leidoVisto', leido);
      return ['Post-it leído', 'Míralo en el tablón de avisos, en Inicio.', 'leido'];
    }
    return parada ? ['Elección parada', 'El sistema está parado y hay turnos libres. Pulsa Inicio en Gestión.', 'parada'] : ['Turno elegido', 'Hay turnos por apuntar en el cuadrante del Drive. Míralo en Gestión.', 'apuntar'];
  }
  // Un oficial también pone post-it: se le avisa cuando lo han leído todos
  const leidoMio = av.leido?.[rol];
  if (leidoMio && leidoMio > Number(await apunte('./leidoVisto')) && Date.now() - leidoMio < 432e5) {
    await anota('./leidoVisto', leidoMio);
    return ['Post-it leído', 'Míralo en el tablón de avisos, en Inicio.', 'leido'];
  }
  const citado = av.citacion?.[await movil()];
  if (citado && citado > Number(await apunte('./citacionVista')) && Date.now() - citado < 432e5) {
    await anota('./citacionVista', citado);
    return ['Nueva citación', 'Abre la Bolsa de extras para verla y pulsar Recibido.', 'citacion'];
  }
  const nota = av.nota?.[await movil()];
  if (nota && nota > Number(await apunte('./notaVista')) && Date.now() - nota < 432e5) {
    await anota('./notaVista', nota);
    return ['Nuevo aviso en el tablón', 'Abre la Bolsa de extras, léelo y pulsa Leído.', 'nota'];
  }
  // El inspector ha corregido los datos de este móvil: la marca va por móvil, sin nombres
  const corregido = av.corregido?.[await movil()];
  if (corregido && corregido > Number(await apunte('./corregidoVisto')) && Date.now() - corregido < 432e5) {
    await anota('./corregidoVisto', corregido);
    return ['Resumen corregido', 'Abre la Bolsa de extras para revisarlo y dar el visto bueno.', 'resumen'];
  }
  const hoy = new Date();
  if (av.resumen && hoy.getDate() === 5 && await apunte('./resumenVisto') !== av.resumen) {
    await anota('./resumenVisto', av.resumen);
    return ['Resumen del mes disponible', 'Abre la Bolsa de extras para revisarlo y dar el visto bueno.', 'resumen'];
  }
  if (av.turno && av.turno > Number(await apunte('./turnoVisto')) && Date.now() - av.turno < 432e5) {
    await anota('./turnoVisto', av.turno);
    return ['Te toca elegir turno', 'Abre la Bolsa de extras para coger un turno o renunciar.', 'turno'];
  }
  return ['Bolsa de extras', 'Tienes un aviso nuevo. Abre la app para verlo.', 'aviso'];
}
self.addEventListener('push', e => e.waitUntil(queAviso().then(async ([titulo, body, tag]) => {
  await self.registration.showNotification(titulo, { body, icon:'icon-192.png', tag, renotify:true });
  // El número del icono sube aquí; al abrir la app se recalcula con lo que falta por ver
  if (tag !== 'prueba' && self.navigator.setAppBadge) {
    const n = (Number(await apunte('./numero')) || 0) + 1;
    await anota('./numero', n);
    await self.navigator.setAppBadge(n).catch(() => {});
  }
})));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil(clients.matchAll({type:'window'}).then(w => w[0] ? w[0].focus() : clients.openWindow('./'))); });
