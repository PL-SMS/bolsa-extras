import { firebaseConfig, avisosURL } from './config.js';
import { leerExcel } from './importar.js';

const EN_LINEA = !!firebaseConfig;
const DOMINIO = '@bolsa.local';
let cerrarSesion, cambiarClave;
// Avisos al móvil "Te toca elegir" (solo en la versión online)
let activarAvisos, avisar, estadoAvisos = '';

const AGENTES = ['A-9','A-12','A-14','A-15','A-19','A-20','A-21','A-22','A-24','A-27','A-28','A-29','A-30'];
const MANDOS = ['J-1','J-2','O-2','O-3'];
const GRUPO1 = ['A-12','A-19','A-20','A-22','A-27','A-30'];
const GRUPO2 = ['A-9','A-14','A-15','A-21','A-24','A-28','A-29'];
const VERSION = '5.3';
const FUERA = ['A-6']; // en el cuadrante, pero no en la bolsa
const AUSENCIAS = ['ND','BJ','HOS','V','AP','CP','EX']; // art. 8: no se les convoca
const TURNOS = { TM:'Mañana', TT:'Tarde', TN:'Noche' };
// Servicios de especial consideración (Reglamento de servicios extraordinarios, art. 4.3): mes-día y turnos
const ESPECIALES = { '12-24':['TM','TT','TN'], '12-25':['TM','TT','TN'], '12-31':['TM','TT','TN'], '01-01':['TM','TT'], '01-05':['TT','TN'], '01-06':['TM','TT'] };
const especial = o => ESPECIALES[o.fecha.slice(5)]?.includes(o.turno) ? '<div class="especial">★ Especial consideración</div>' : '';
const CODIGOS = { M:'Mañana', T:'Tarde', N:'Noche', MT:'10 a 18 h', L:'Libre', V:'Vacaciones', AP:'Asuntos pr.', BJ:'Baja', CP:'Compens.', HF:'Formación', EX:'Examen', HOS:'Hospital', OF:'Oficial' };
// Online no se guardan motivos de salud: solo "No disponible"
if (EN_LINEA) { delete CODIGOS.BJ; delete CODIGOS.HOS; CODIGOS.ND = 'No disponible'; }
const PRIVADOS = ['BJ','HOS'];

function inicial() {
  const puntos = {};
  AGENTES.forEach((a, i) => puntos[a] = EN_LINEA ? 0 : +(8.4 - ((i * 5) % 13) * 0.45).toFixed(2));
  if (EN_LINEA) return { puntos, turno:0, pasadas:0 };
  const ofertas = {};
  [['2026-12-26','TM'],['2026-12-26','TT'],['2026-12-26','TN'],['2026-12-27','TM'],['2026-12-27','TN'],['2026-12-28','TN']]
    .forEach(([fecha, turno], i) => ofertas['o' + i] = { fecha, turno, agente:'' });
  return { puntos, ofertas, cambios:{}, turno:0, pasadas:0 };
}

let estado, guardar, vista = 'inicio', ultimoAvisado = '';
let yo = leer('yo') || 'A-19';
let mes = EN_LINEA ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(2026, 11, 1);
let multi = false;
const marcadas = new Set(); // "agente|fecha"
const JEFES = { GESTOR:'Gestor', INSPECTOR:'Inspector' };
if (EN_LINEA) delete JEFES.GESTOR; // online solo gestiona el inspector
const gestor = () => yo in JEFES;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Semanas de trabajo según el grupo (de martes a lunes). Las letras de turno son inventadas.
function base(a, fecha) {
  if (EN_LINEA) return 'L'; // nada inventado: el cuadrante se importa o se edita
  if (a[0] === 'J') return new Date(fecha + 'T12:00').getDay() % 6 ? 'M' : 'L';
  if (FUERA.includes(a)) return 'L';
  const semana = Math.floor((Date.parse(fecha) - Date.parse('2026-12-01')) / 6048e5);
  if (a[0] === 'O') return ['M','L','T','L','N','L'][(((semana + MANDOS.indexOf(a) * 2) % 6) + 6) % 6];
  const grupo = GRUPO1.includes(a) ? 0 : 1;
  if (((semana - grupo) % 2 + 2) % 2) return 'L';
  const lista = grupo ? GRUPO2 : GRUPO1;
  return ['M','T','N'][(((Math.floor((semana - grupo) / 2) + lista.indexOf(a)) % 3) + 3) % 3];
}
// Lo que hay en una casilla: turno ordinario (c), extra (x) y oferta de la que viene
function casilla(a, fecha, e = estado) {
  const m = e.cambios?.[a + '_' + fecha] || {};
  const ofertas = Object.entries(e.ofertas || {}).filter(([, o]) => o.agente === a && o.fecha === fecha);
  const manual = m.x || '';
  const x = [...'MTN'].filter(l => manual.includes(l) || ofertas.some(([, o]) => o.turno[1] === l)).join('');
  return { c: m.c || base(a, fecha), c2: m.c2 || '', h: m.h || '', x, manual, ofertas };
}

function leer(k) { try { return localStorage.getItem(k); } catch { return null; } }
function escribir(k, v) { try { localStorage.setItem(k, v); } catch {} }

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ordenar = (puntos, det) => [...AGENTES].sort((a, b) => puntos[b] - puntos[a]
  || (det?.[b]?.b2 || 0) - (det?.[a]?.b2 || 0) || (det?.[b]?.b1 || 0) - (det?.[a]?.b1 || 0) || (det?.[b]?.anios || 0) - (det?.[a]?.anios || 0));
function anota(e, texto) { e.log = [{ t:Date.now(), texto }, ...(e.log || [])].slice(0, 30); }
const abiertas = new Set();
// Motivos de cada turno: en una rama aparte que solo puede leer el inspector
let motivos = {};
const motivoDe = id => EN_LINEA ? motivos[id] : estado.motivos?.[id];
const porque = id => gestor() && motivoDe(id) ? `<div class="mu">Motivo: ${esc(motivoDe(id))}</div>` : '';
const guardarMotivo = (id, texto) => EN_LINEA ? escribirMotivo(id, texto) : guardar(e => { (e.motivos ||= {})[id] = texto; });
let escribirMotivo = () => {};
const POS = { TM:1, TT:2, TN:3 };
const lista = () => Object.entries(estado.ofertas || {}).sort((a, b) => a[1].fecha.localeCompare(b[1].fecha) || POS[a[1].turno] - POS[b[1].turno]);
const pasado = o => EN_LINEA && o.fecha < iso(new Date());
// Los turnos ya pasados no salen en las listas; se conservan guardados y en el cuadrante
const vigentes = () => lista().filter(([, o]) => !pasado(o));
const libres = () => vigentes().filter(([, o]) => !o.agente);
const abierta = () => libres().length > 0 && estado.pasadas < AGENTES.length;
const leToca = () => abierta() ? ordenar(estado.puntos, estado.detalle)[estado.turno % AGENTES.length] : '';
const dia = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'short' });

// ---------- Por qué un agente no puede coger un turno ('' si puede) ----------
const MOTIVOS = { ND:'no estás disponible', V:'estás de vacaciones', AP:'tienes un asunto propio', BJ:'estás de baja', CP:'estás de compensación', HF:'tienes formación', EX:'tienes un examen', HOS:'estás en hospital', OF:'tienes servicio oficial' };
// Descanso: la noche de un día acaba a la mañana siguiente. Solo el inspector puede saltarlo, con autorización del jefe
function descanso(e, a, o) {
  const vecino = dias => { const d = new Date(o.fecha + 'T12:00'); d.setDate(d.getDate() + dias); return casilla(a, iso(d), e); };
  const trabaja = (k, letras) => [k.c, k.c2, ...k.x].some(c => letras.includes(c));
  if (o.turno === 'TN' && trabaja(vecino(0), ['M','MT','OF']) && trabaja(vecino(-1), ['N'])) return 'esa mañana sales de noche y no habría descanso';
  if (o.turno === 'TN' && trabaja(vecino(1), ['M','MT','OF'])) return 'trabajas de mañana al día siguiente y no habría descanso';
  if (o.turno === 'TM' && trabaja(vecino(-1), ['N'])) return 'trabajas la noche anterior y no habría descanso';
  return '';
}
function motivo(e, a, o, autorizado) {
  const k = casilla(a, o.fecha, e), turno = TURNOS[o.turno].toLowerCase();
  if (MOTIVOS[k.c]) return MOTIVOS[k.c];
  const ordinarios = k.c === 'MT' ? ['M','T'] : [k.c, k.c2].filter(l => ['M','T','N'].includes(l));
  if (ordinarios.includes(o.turno[1])) return `ya trabajas de ${turno} ese día`;
  if (k.x.includes(o.turno[1])) return `ya tienes un extra de ${turno} ese día`;
  if ((k.c === 'MT' ? 1 : ordinarios.length) + k.x.length >= 2) return 'ya doblas turno ese día';
  return autorizado ? '' : descanso(e, a, o);
}

// ---------- Sincronización ----------
const completar = v => ({ ...inicial(), ...v, ...(v?.reparto || {}), ofertas:v?.reparto?.ofertas || {}, cambios:v?.cambios || {} });
const REPARTO = ['ofertas','turno','pasadas','volver','log'];

function pantallaAcceso(entrar) {
  estado = null;
  document.body.classList.add('sin-sesion');
  $('#hoja').open && $('#hoja').close();
  const quienes = [...AGENTES.map(a => [a.replace('-', '').toLowerCase(), a]), ...Object.entries(JEFES).map(([k, t]) => [k.toLowerCase(), t])];
  $('#vista').innerHTML = `<form id="acceso" class="card"><img src="escudo.png" width="96" height="92" alt=""><h2>Acceso</h2>
    <label class="campo"><span>Quién eres</span><select name="u">${quienes.map(([v, t]) => `<option value="${v}" ${leer('usuario') === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="campo"><span>Contraseña</span><input type="password" name="p" required autocomplete="current-password"></label>
    <button class="pri">Entrar</button><p class="razon" id="fallo"></p></form>`;
  $('#acceso').onsubmit = async e => {
    e.preventDefault(); e.stopPropagation();
    const { u, p } = Object.fromEntries(new FormData(e.target));
    escribir('usuario', u);
    $('#fallo').textContent = '';
    try { await entrar(u + DOMINIO, p); }
    catch (err) { $('#fallo').textContent = err.code === 'auth/network-request-failed' ? 'Sin conexión.' : 'Usuario o contraseña incorrectos.'; }
  };
}

async function conectar() {
  if (EN_LINEA) {
    const v = 'https://www.gstatic.com/firebasejs/10.12.2/';
    const { initializeApp } = await import(v + 'firebase-app.js');
    const db = await import(v + 'firebase-database.js');
    const au = await import(v + 'firebase-auth.js');
    const app = initializeApp(firebaseConfig);
    const base_ = db.getDatabase(app), auth = au.getAuth(app);
    const raiz = db.ref(base_, 'bolsa'), reparto = db.ref(base_, 'bolsa/reparto');
    let dejar = null, dejarMotivos = null;
    escribirMotivo = (id, texto) => db.set(db.ref(base_, 'privado/motivos/' + id), texto)
      .catch(() => alert('El turno se ha publicado, pero el motivo no se ha guardado. Falta actualizar las reglas en Firebase.'));
    const fallo = () => alert('No se ha podido guardar. Revisa la conexión y tus permisos.');
    // Este móvil se apunta a los avisos del usuario que ha entrado, y se borra al salir
    let suscripcion = '';
    activarAvisos = async () => {
      try {
        const reg = await navigator.serviceWorker.ready;
        const { clave, lista } = await (await fetch(avisosURL + '/clave')).json();
        if (!lista) throw new Error('El servicio de avisos no tiene las claves');
        const bytes = Uint8Array.from(atob(clave.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
        let sub = await reg.pushManager.getSubscription();
        const anterior = sub?.options?.applicationServerKey;
        if (anterior && String(new Uint8Array(anterior)) !== String(bytes)) { await sub.unsubscribe(); sub = null; }
        sub = sub || await reg.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:bytes });
        const huella = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint)));
        const ruta = 'subs/' + auth.currentUser.email.split('@')[0] + '/' + [...huella.slice(0, 12)].map(b => b.toString(16).padStart(2, '0')).join('');
        await db.set(db.ref(base_, ruta), sub.endpoint);
        // El aviso llega sin texto: se anota de quién es este móvil para saber qué mostrar
        await (await caches.open('avisos-rol')).put('./rol', new Response(auth.currentUser.email.split('@')[0]));
        suscripcion = ruta; estadoAvisos = 'ok';
      } catch (err) { console.error(err); estadoAvisos = 'fallo'; }
      pintar();
    };
    avisar = async quien => {
      try {
        const r = await fetch(avisosURL + '/avisar', { method:'POST',
          headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + await auth.currentUser.getIdToken() },
          body:JSON.stringify({ para:quien.replace('-', '').toLowerCase() }) });
        return r.ok ? (await r.json()).enviados : -1;
      } catch (err) { console.error(err); return -1; }
    };
    cerrarSesion = async () => {
      try { if (suscripcion) await db.remove(db.ref(base_, suscripcion)); } catch (err) { console.error(err); }
      suscripcion = ''; estadoAvisos = '';
      await au.signOut(auth);
    };
    cambiarClave = clave => au.updatePassword(auth.currentUser, clave);
    au.onAuthStateChanged(auth, async user => {
      dejar?.(); dejar = null; dejarMotivos?.(); dejarMotivos = null; motivos = {};
      if (!user) { $('#modo').textContent = 'Sin sesión'; return pantallaAcceso((c, p) => au.signInWithEmailAndPassword(auth, c, p)); }
      const n = user.email.split('@')[0];
      yo = n === 'gestor' || n === 'inspector' ? n.toUpperCase() : 'A-' + n.slice(1);
      ultimoAvisado = ''; vista = 'inicio'; multi = false; marcadas.clear();
      document.body.classList.remove('sin-sesion');
      try {
        if (gestor()) await db.runTransaction(raiz, actual => actual || { puntos:inicial().puntos, reparto:{ turno:0, pasadas:0 } });
      } catch (err) { console.error(err); }
      dejar = db.onValue(raiz, s => { estado = completar(s.val()); pintar(); },
        () => { $('#modo').textContent = 'Sin permiso: revisa las reglas'; });
      if (gestor()) dejarMotivos = db.onValue(db.ref(base_, 'privado/motivos'), s => { motivos = s.val() || {}; if (estado) pintar(); }, () => {});
      $('#modo').textContent = 'Online · sincronizado';
      if ('Notification' in window && Notification.permission === 'granted') activarAvisos();
    });
    // Transacción: dos móviles no pueden quedarse el mismo turno.
    // El gestor escribe en todo; un agente solo en el reparto (lo imponen las reglas).
    const aQuien = e => {
      const hoy = iso(new Date());
      const quedan = Object.values(e.ofertas || {}).some(o => !o.agente && o.fecha >= hoy);
      return quedan && e.pasadas < AGENTES.length ? ordenar(e.puntos, e.detalle)[e.turno % AGENTES.length] : '';
    };
    const escribirCambio = cambio => gestor()
      ? db.runTransaction(raiz, v0 => {
          if (!v0) return v0;
          const e = completar(v0);
          if (cambio(e) === false) return;
          const { puntos, detalle, historico, cambios, avisos, docs, ofertas, turno, pasadas, volver, log } = e;
          return JSON.parse(JSON.stringify({ puntos, detalle, historico, cambios, avisos, docs, reparto:{ ofertas, turno, pasadas, volver, log } }));
        }).catch(fallo)
      : db.runTransaction(reparto, r => {
          if (!r) return r;
          const e = { ...structuredClone(estado), ofertas:{}, log:[], volver:'', ...r };
          if (cambio(e) === false) return;
          return JSON.parse(JSON.stringify(Object.fromEntries(REPARTO.map(k => [k, e[k]]))));
        }).catch(fallo);
    guardar = async cambio => {
      const antes = aQuien(estado);
      const r = await escribirCambio(cambio);
      if (!r?.committed) return r;
      const v = r.snapshot.val();
      const despues = aQuien(gestor() ? completar(v) : { ...estado, ...v, ofertas:v?.ofertas || {} });
      if (despues && despues !== antes && despues !== yo) avisar(despues);
      return r;
    };
  } else {
    estado = JSON.parse(leer('estado2') || 'null') || inicial();
    const canal = 'BroadcastChannel' in window ? new BroadcastChannel('bolsa') : null;
    if (canal) canal.onmessage = e => { estado = e.data; pintar(); };
    guardar = async cambio => {
      const copia = structuredClone(estado);
      if (cambio(copia) === false) return;
      estado = copia; escribir('estado2', JSON.stringify(estado)); canal?.postMessage(estado); pintar();
    };
    $('#modo').textContent = 'Demo · datos inventados';
    pintar();
  }
}

// ---------- Acciones ----------
// Si alguien está repitiendo porque le liberaron un turno, después se sigue por donde iba la ronda
function avanzar(e) {
  if (e.volver) { e.turno = ordenar(e.puntos, e.detalle).indexOf(e.volver); e.volver = ''; }
  else e.turno = (e.turno + 1) % AGENTES.length;
}
// Solo el inspector: liberar un turno (vuelve a elegir quien lo tenía), adjudicarlo y decidir quién elige
function liberar(id) {
  const o = estado.ofertas?.[id];
  if (!o?.agente || pasado(o)) return;
  confirmar(`¿Liberar el turno de ${o.agente}?`, `Turno de ${TURNOS[o.turno].toLowerCase()} · ${dia(o.fecha)}. ${o.agente} volverá a elegir.${yaApuntado(o) ? ' Ojo: ya está apuntado, quítalo también del Excel del Drive.' : ''}`, () => guardar(e => {
    const x = e.ofertas?.[id];
    if (!x?.agente) return false;
    const quien = x.agente, orden = ordenar(e.puntos, e.detalle);
    x.agente = ''; x.apuntado = ''; e.pasadas = 0;
    if (AGENTES.includes(quien) && orden[e.turno] !== quien) {
      e.volver = e.volver || orden[e.turno];
      e.turno = orden.indexOf(quien);
      if (e.volver === quien) e.volver = '';
    }
    anota(e, `Turno liberado: vuelve a elegir ${quien}`);
  }));
}
const adjudicar = (id, quien, autorizado) => guardar(e => {
  const o = e.ofertas?.[id];
  if (!o || o.agente || motivo(e, quien, o, autorizado)) return false;
  const sinDescanso = descanso(e, quien, o);
  o.agente = quien; e.pasadas = 0;
  if (ordenar(e.puntos, e.detalle)[e.turno] === quien) avanzar(e);
  anota(e, `Inspector adjudica a ${quien} ${TURNOS[o.turno].toLowerCase()} del ${dia(o.fecha)}${sinDescanso ? ' (sin descanso, con autorización)' : ''}`);
});
const darTurno = quien => guardar(e => {
  e.turno = ordenar(e.puntos, e.detalle).indexOf(quien); e.pasadas = 0; e.volver = '';
  anota(e, `Inspector: ahora elige ${quien}`);
});
function confirmar(titulo, detalle, alAceptar) {
  const h = $('#hoja');
  h.innerHTML = `<form method="dialog"><p><b>${esc(titulo)}</b></p><p>${esc(detalle)}</p>
  <div class="botones"><button type="button" data-h="cancelar">Cancelar</button><button type="button" class="pri" data-h="aceptar">Aceptar</button></div></form>`;
  h.onclick = ev => {
    const q = ev.target.closest('[data-h]')?.dataset.h;
    if (ev.target !== h && !q) return;
    h.close();
    if (q === 'aceptar') alAceptar();
  };
  h.showModal();
}

// Turnos asignados que todavía no figuran en el cuadrante (el inspector los pasa al Drive)
const porApuntar = () => lista().filter(([, o]) => o.agente && o.apuntado !== o.agente && !(estado.cambios?.[o.agente + '_' + o.fecha]?.x || '').includes(o.turno[1]));
const yaApuntado = o => o.apuntado === o.agente || (estado.cambios?.[o.agente + '_' + o.fecha]?.x || '').includes(o.turno[1]);
function bloqueAvisos() {
  if (!('Notification' in window)) return '<p class="mu">Para recibir avisos, añade la app a la pantalla de inicio y ábrela desde su icono.</p>';
  if (Notification.permission === 'denied') return '<p class="mu">Los avisos están bloqueados en los ajustes de este móvil.</p>';
  if (Notification.permission === 'default' || estadoAvisos === 'fallo') return `<button class="pri" data-a="permiso">Activar avisos</button>${estadoAvisos === 'fallo' ? '<p class="razon">No se han podido activar. Inténtalo de nuevo.</p>' : ''}`;
  return estadoAvisos === 'ok' ? '<span class="ok">✓ Avisos activados en este móvil</span>' : '';
}
function tarjetaPendientes() {
  const p = porApuntar();
  return `<div class="card ${p.length ? 'aviso' : ''}"><b>${p.length ? `Por apuntar en el Drive: ${p.length} ${p.length === 1 ? 'turno' : 'turnos'}` : 'Cuadrante del Drive al día'}</b>
  ${p.map(([id, o]) => `<div class="fila linea"><div><b>${esc(o.agente)}</b> · ${TURNOS[o.turno].toLowerCase()} extra<div class="mu">${esc(dia(o.fecha))}</div></div><button data-a="apuntado" data-id="${esc(id)}">Apuntado</button></div>`).join('')}
  ${p.length ? '<p class="mu">Se quitan solos cuando el Excel del Drive ya los tiene.</p>' : ''}${EN_LINEA && estadoAvisos !== 'ok' ? `<div>${bloqueAvisos()}</div>` : ''}</div>`;
}

const elegirTurno = id => guardar(e => {
  const o = e.ofertas?.[id];
  if (!o || o.agente || pasado(o) || ordenar(e.puntos, e.detalle)[e.turno] !== yo) return false;
  if (motivo(e, yo, o)) return false;
  o.agente = yo; e.pasadas = 0; avanzar(e);
  anota(e, `${yo} coge ${TURNOS[o.turno].toLowerCase()} del ${dia(o.fecha)}`);
});
const elegir = async id => { const r = await elegirTurno(id); if (r?.committed) avisar?.('inspector'); };

const pasar = (quien, saltado) => guardar(e => {
  if (ordenar(e.puntos, e.detalle)[e.turno] !== quien) return false;
  e.pasadas++; avanzar(e);
  anota(e, saltado ? `Inspector salta el turno de ${quien}` : `${quien} pasa turno`);
});

async function notificar(titulo, texto) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) reg.showNotification(titulo, { body:texto, icon:'icon-192.png', tag:'turno' });
}

// ---------- Pantallas ----------
// ---------- Post-it: avisos para todos y notas personales ----------
const memoria = {};
const misNotas = () => { try { return JSON.parse(leer('notas-' + yo) ?? memoria[yo] ?? '[]'); } catch { return []; } };
const guardarNotas = n => { memoria[yo] = JSON.stringify(n); escribir('notas-' + yo, memoria[yo]); };
function postits(notas, borrar) {
  return [...notas].sort((a, b) => (a.fecha || '9').localeCompare(b.fecha || '9')).map(n => `<div class="postit">${n.de ? `<small>${esc(n.de)} · ${gestor() ? (n.para ? 'para ' + esc(n.para) : 'para todos') : (n.para ? 'solo para ti' : 'para todos')}</small>` : ''}${n.fecha ? `<b>${esc(dia(n.fecha))}</b>` : ''}<p>${esc(n.texto)}</p>${borrar ? `<button data-a="${borrar}" data-id="${esc(n.id)}" aria-label="Borrar nota">✕</button>` : ''}</div>`).join('');
}
const formNota = (tipo, pista) => `<form id="nota" data-tipo="${tipo}">${tipo === 'aviso' ? `<label class="campo ancho"><span>Para quién</span><select name="para"><option value="">Todos</option>${AGENTES.map(a => `<option>${a}</option>`).join('')}</select></label>` : ''}<textarea name="texto" rows="2" maxlength="200" required placeholder="${pista}" aria-label="${pista}"></textarea><label class="campo"><span>Día (opcional)</span><input type="date" name="fecha"></label><button class="pri">Pegar nota</button></form>`;

// Semana del agente, de martes a lunes. Si la actual la libra entera, la próxima en la que trabaja
function semana() {
  const hoy = iso(new Date()), martes = new Date();
  martes.setHours(12, 0, 0, 0);
  martes.setDate(martes.getDate() - (martes.getDay() + 5) % 7);
  const dias = salto => Array.from({ length:7 }, (_, i) => {
    const d = new Date(martes); d.setDate(d.getDate() + salto * 7 + i);
    return { d, f:iso(d), k:casilla(yo, iso(d)) };
  });
  const salto = [0, 1, 2, 3, 4].find(n => dias(n).some(x => x.k.c !== 'L' || x.k.x)) ?? 0;
  const lista = dias(salto), corto = d => d.toLocaleDateString('es-ES', { day:'numeric', month:'short' });
  const i = lista.findIndex(x => x.f === hoy);
  const turno = k => k.c === 'L' ? 'Libre' : (CODIGOS[k.c] || 'No disponible') + (k.c2 ? ' y ' + CODIGOS[k.c2].toLowerCase() : '');
  const pie = i < 0 ? `Empieza el ${dia(lista[0].f)}` : `Hoy: ${turno(lista[i].k)} · día ${i + 1} de 7`;
  return `<button class="card sem" data-a="ir" data-v="cuadrante"><span class="cab"><b>${salto ? 'Tu próxima semana de turno' : 'Tu semana de turno'}</b><span class="mu">${corto(lista[0].d)} – ${corto(lista[6].d)}</span></span>
    <span class="dias">${lista.map(({ d, f, k }) => {
      const c = PRIVADOS.includes(k.c) ? 'ND' : k.c, t = c === 'L' ? '–' : c === 'MT' ? 'M/T' : k.c2 ? c + '/' + k.c2 : c;
      // Libre con extra: como en el cuadrante, sin la L y con la letra en rojo sobre blanco
      if (c === 'L' && k.x) return `<span class="d solo ${f === hoy ? 'hoy' : ''}"><small>${'DLMXJVS'[d.getDay()]}</small><b>${d.getDate()}</b><i class="${k.x.length > 1 ? 'doble' : ''}">${k.x}</i><em></em></span>`;
      return `<span class="d c-${c} ${f === hoy ? 'hoy' : ''}"><small>${'DLMXJVS'[d.getDay()]}</small><b>${d.getDate()}</b><i class="${t.length > 1 ? 'doble' : ''}">${c === 'L' ? 'L' : t}</i><em>${k.x}</em></span>`;
    }).join('')}</span>
    <span class="mu">${esc(pie)}${lista.some(x => x.k.x) ? ' · en blanco o debajo, turno extra' : ''}</span></button>`;
}

// Una frase al día en el Inicio, según el día del mes
const FRASES = [
  'Servir es la forma más noble de estar.',
  'Tu presencia ya es tranquilidad para alguien.',
  'Detrás del uniforme, una persona que ayuda.',
  'Nadie patrulla solo: somos equipo.',
  'Cuidar del compañero también es servicio.',
  'Calma, cabeza y respeto.',
  'Primero volver a casa; después, todo lo demás.',
  'Firme con los hechos, humano con las personas.',
  'Mientras el pueblo duerme, alguien vela.',
  'Cada turno cuenta, aunque nadie lo aplauda.',
  'La paciencia también es autoridad.',
  'Escuchar primero resuelve más.',
  'Un saludo a tiempo también es seguridad.',
  'Proteger empieza por estar atento.',
  'El respeto se gana en cada intervención.',
  'La calma se contagia: empieza tú.',
  'Tu pueblo te conoce; que sea por tu buen trato.',
  'No todos los días hay héroes; todos hay compromiso.',
  'Hacer lo correcto, también cuando nadie mira.',
  'Prevenir es la victoria que no se ve.',
  'Chaleco puesto y cabeza fría.',
  'La prisa no manda; el criterio, sí.',
  'Una buena palabra desarma muchas tensiones.',
  'Quien pide ayuda hoy, recordará cómo le trataste.',
  'El compañero que avisa, cuida.',
  'Descansar también es parte del servicio.',
  'En casa te esperan: cuídate.',
  'Noche larga, mente despierta.',
  'La ley en la mano y el sentido común al lado.',
  'Hoy también merece la pena.',
  'Un mes más cuidando de los tuyos: gracias.',
];

const vistas = {
  inicio() {
    const hoy = iso(new Date()), toca = leToca();
    const ir = (v, t, pri = '') => `<button class="${pri}" data-a="ir" data-v="${v}">${t}</button>`;
    const dato = (n, t, v) => `<button class="card dato" data-a="ir" data-v="${v}"><b>${n}</b><span class="mu">${t}</span></button>`;
    const fecha = new Date().toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' });
    let datos, extra = '';
    if (gestor()) {
      const fuera = [...MANDOS, ...AGENTES, ...FUERA].filter(a => AUSENCIAS.includes(casilla(a, hoy).c)).length;
      datos = dato(libres().length, 'Turnos libres', 'turnos') + dato(vigentes().filter(([, o]) => o.agente).length, 'Cubiertos', 'turnos') + dato(toca || '—', 'Elige ahora', 'turnos') + dato(fuera, 'Ausentes hoy', 'cuadrante');
    } else {
      const k = casilla(yo, hoy), puesto = ordenar(estado.puntos, estado.detalle).indexOf(yo) + 1;
      datos = dato(k.c === 'L' ? 'Libre' : CODIGOS[k.c] + (k.c2 ? ' y ' + CODIGOS[k.c2].toLowerCase() : ''), 'Tu turno de hoy', 'cuadrante') + dato(`${puesto}º`, 'Tu puesto en la bolsa', 'clasif')
        + dato(estado.puntos[yo].toFixed(2).replace('.', ','), 'Tus puntos', 'clasif') + dato(libres().length, 'Turnos libres', 'turnos');
      const mio = lista().find(([, o]) => o.agente === yo && o.fecha >= hoy);
      extra = `<div class="card"><span class="mu">Tu próximo extra</span><div><b>${mio ? `${esc(dia(mio[1].fecha))} · ${TURNOS[mio[1].turno]}` : 'No tienes ninguno cogido'}</b></div></div>`;
    }
    return `<section class="portada"><img src="escudo.png" width="128" height="122" alt="">
      <h2>${gestor() ? `Hola, ${JEFES[yo]}` : `Hola, ${yo}`}</h2><p class="mu">${esc(fecha)}</p><p class="frase">«${FRASES[new Date().getDate() - 1]}»</p></section>
      ${gestor() ? '' : semana()}
      <div class="card ${toca === yo ? 'aviso' : 'turnoDe'}"><div class="fila"><div>${toca === yo ? '<b>Te toca elegir</b>' : toca ? `Ahora elige <b>${toca}</b>` : '<b>Reparto cerrado</b>'}</div>${ir('turnos', toca === yo ? 'Elegir turno' : 'Ver turnos', toca === yo ? 'pri' : '')}</div></div>
      <div class="datos">${datos}</div>${extra}
      <div class="botones">${ir('cuadrante', 'Ver cuadrante')}${gestor() ? ir('gestion', 'Gestionar', 'pri') : ir('clasif', 'Clasificación')}</div>
      <h3>Tablón de avisos</h3><div class="corcho">${postits((estado.avisos || []).filter(n => gestor() || !n.para || n.para === yo), gestor() ? 'quitaraviso' : '') || '<p class="mu">No hay avisos.</p>'}</div>
      ${gestor() ? `<div class="card">${formNota('aviso', 'Escribe el aviso')}</div>`
        : `<h3>Mi agenda</h3><div class="corcho">${postits(misNotas(), 'quitarnota') || '<p class="mu">Aún no tienes notas.</p>'}</div>
      <div class="card">${formNota('mia', 'Escribe tu nota')}<p class="mu">Solo se guarda en este móvil. No escribas datos de terceros.</p></div>`}`;
  },
  turnos() {
    const toca = leToca();
    const pestanas = `<div class="subp">${[['pend', 'Pendientes'], ['hechos', 'Realizados']].map(([k, n]) => `<button data-a="sub" data-sub="${k}" class="${subturnos === k ? 'activo' : ''}" aria-pressed="${subturnos === k}">${n}</button>`).join('')}</div>`;
    if (subturnos === 'hechos') return pestanas + vistaHechos();
    let h = pestanas;
    h += toca === yo
      ? `<div class="card aviso"><b>Te toca elegir</b><p class="mu">Coge un turno o pasa al siguiente.</p><button data-a="pasar">Renuncio esta vez</button></div>`
      : `<div class="card turnoDe">${toca ? `Ahora elige <b>${toca}</b>` : '<b>Reparto cerrado</b>'}</div>`;
    if (!gestor()) {
      const av = estadoAvisos === 'ok' ? '' : bloqueAvisos();
      if (av) h += `<div class="card">${av}</div>`;
    } else if (EN_LINEA && toca) h += `<div class="card"><button data-a="avisar">Volver a avisar a ${toca}</button></div>`;
    vigentes().forEach(([id, o]) => {
      const no = !o.agente && !gestor() ? motivo(estado, yo, o) : '';
      const der = o.agente ? `<span class="ok">✓ ${esc(o.agente)}</span>`
        : no ? '<span class="candado">Bloqueado</span>'
        : toca === yo ? `<button class="pri" data-a="elegir" data-id="${esc(id)}">Me lo quedo</button>` : '<span class="mu">Libre</span>';
      h += `<div class="card fila oferta ${no ? 'bloqueada' : ''}"><div><b>${esc(dia(o.fecha))}</b><div class="mu">${TURNOS[o.turno]}</div>${especial(o)}${no ? `<div class="razon">No puedes: ${no}</div>` : ''}</div>${der}</div>`;
    });
    return h;
  },
  docs() {
    const docs = [...(estado.docs || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const tarjetas = docs.map(d => `<div class="card fila doc" data-n="${esc(llano(d.nombre))}" ${llano(d.nombre).includes(llano(filtro)) ? '' : 'hidden'}><a href="${esc(esDrive(d.url) ? d.url : '#')}" target="_blank" rel="noopener">${esc(d.nombre)}</a>${gestor() ? `<button data-a="quitardoc" data-id="${esc(d.id)}" aria-label="Quitar ${esc(d.nombre)}">✕</button>` : ''}</div>`).join('');
    return `<h3>Documentos</h3>${docs.length ? `<input type="search" id="buscar" placeholder="Buscar" aria-label="Buscar documento" value="${esc(filtro)}">` : ''}
    ${tarjetas || `<div class="card"><p class="mu">${gestor() ? 'Aún no hay enlaces. Añade el primero abajo.' : 'Aún no hay documentos.'}</p></div>`}
    ${gestor() ? `<div class="card"><b>Añadir enlace</b><form id="doc"><label class="campo ancho"><span>Nombre</span><input name="nombre" maxlength="60" required placeholder="Actas y diligencias"></label><label class="campo ancho"><span>Enlace de Drive</span><input type="url" name="url" required placeholder="https://drive.google.com/…"></label><button class="pri ancho">Añadir</button></form></div>` : ''}
    <p class="mu">Se abren en Google Drive, con los permisos de tu cuenta.</p>`;
  },
  clasif() {
    return ordenar(estado.puntos, estado.detalle).map((a, i) => `<div class="card fila ${i ? '' : 'primero'}"><span><span class="pos">${i + 1}</span><b>${a}</b>${a === yo ? ' (tú)' : ''}</span><b>${estado.puntos[a].toFixed(2).replace('.', ',')}</b></div>`).join('') + (gestor() ? '' : miHistorial());
  },
  cuadrante() {
    const n = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
    const fechas = Array.from({ length:n }, (_, i) => new Date(mes.getFullYear(), mes.getMonth(), i + 1, 12));
    const visible = c => !gestor() && PRIVADOS.includes(c) ? 'ND' : c;
    const celda = (a, d) => {
      const f = iso(d), k = casilla(a, f), c = visible(k.c), t = c === 'L' ? '' : c === 'MT' ? 'M/T' : c + k.c2, hor = k.h ? `<small>${esc(k.h).replace('-', k.h.includes(':') ? '<br>' : '-')}</small>` : '';
      return `<td><button class="celda ${k.x ? 'extra' : 'c-' + c} ${marcadas.has(a + '|' + f) ? 'sel' : ''}" aria-pressed="${marcadas.has(a + '|' + f)}" data-a="casilla" data-ag="${a}" data-f="${f}" ${gestor() ? '' : 'disabled'} aria-label="${a} día ${d.getDate()}: ${t || 'libre'} ${esc(k.h)}${k.x ? ', extra ' + k.x : ''}">${k.x ? `${t ? `<span>${t}</span>` : ''}<em>${k.x}</em>` : t + hor}</button></td>`;
    };
    const ley = (c, t) => `<i><s class="c-${c}">${c}</s>${t}</i>`;
    return `<div class="mes"><button data-a="mes" data-n="-1" aria-label="Mes anterior">‹</button><b>${mes.toLocaleDateString('es-ES', { month:'long', year:'numeric' })}</b><button data-a="mes" data-n="1" aria-label="Mes siguiente">›</button></div>
    <p class="mu">${!gestor() ? 'Solo lectura. Lo modifica el inspector.' : multi ? 'Toca todas las casillas que quieras cambiar y pulsa Cambiar.' : 'Toca una casilla para cambiarla.'}</p>
    ${gestor() ? `<div class="botones modo"><button data-a="multi" class="${multi ? 'pri' : ''}">${multi ? 'Seleccionando varios' : 'Seleccionar varios días'}</button></div>` : ''}
    ${gestor() && multi ? `<div class="barra"><b>${marcadas.size} marcadas</b><button data-a="multi">Cancelar</button><button class="pri" data-a="cambiar" ${marcadas.size ? '' : 'disabled'}>Cambiar</button></div>` : ''}
    <div class="tabla"><table><tr><th>Nº</th>${fechas.map(d => `<th class="${d.getDay() % 6 ? '' : 'finde'}">${'DLMXJVS'[d.getDay()]}<br>${d.getDate()}</th>`).join('')}</tr>${
      [...MANDOS, ...[...AGENTES, ...FUERA].sort((x, y) => x.slice(2) - y.slice(2))]
        .map(a => `<tr class="${a === yo ? 'yo' : ''}"><th>${a}</th>${fechas.map(d => celda(a, d)).join('')}</tr>`).join('')}</table></div>
    <div class="grupos">${[['Grupo 1', GRUPO1], ['Grupo 2', GRUPO2]].map(([nombre, g]) => `<div class="card"><b>${nombre}</b><p>${g.map(a => `<span>${a}</span>`).join('')}</p></div>`).join('')}</div>
    <div class="leyenda">${ley('M','Mañana')}${ley('T','Tarde')}${ley('N','Noche')}<i><s class="c-MT">M/T</s>Intermedio (oficiales)</i>${ley('V','Vacaciones')}${ley('AP','Asuntos propios')}${ley('CP','Compensación')}${ley('HF','Formación')}${ley('EX','Examen')}${ley('OF','Oficial')}${gestor() && !EN_LINEA ? ley('BJ','Baja') + ley('HOS','Hospital') : ley('ND','No disponible')}<i><s class="celda extra" style="height:22px;width:26px;color:var(--rojo)!important">N</s>Turno extra</i></div>`;
  },
  ajustes() {
    // Divisa de la Policía Local CV (inspector: dos barras; agente: solo escudo), con el escudo de San Miguel
    const divisa = insp => `<svg class="divisa" viewBox="0 0 115 67" role="img" aria-label="Divisa de ${insp ? 'inspector' : 'agente'}"><rect x="2" y="2" width="111" height="63" fill="#262c55" stroke="#ffe01b" stroke-width="4"/>${insp ? '<path fill="#ffe01b" d="M8 6h8v55H8zM19 6h8v55h-8z"/>' : ''}<image href="escudo.png" x="${insp ? 58 : 31.5}" y="8" width="52" height="51"/></svg>`;
    const fila = (t, sub, accion, der = '›') => `<button class="card fila ajuste" data-a="${accion}"><span><b>${t}</b><span class="mu">${sub}</span></span><span class="mu">${der}</span></button>`;
    const sec = (id, t, sub, html) => `<details class="card" data-sec="${id}" ${abiertas.has(id) ? 'open' : ''}><summary><b>${t}</b><span class="mu">${sub}</span></summary>${html}</details>`;
    const lineas = l => l.map(([t, x]) => `<div class="linea"><b>${t}</b><div class="mu">${x}</div></div>`).join('');
    const jefe = gestor();
    const ficha = jefe ? ['', 'Gestiona la bolsa de extras'] : [yo, `${GRUPO1.includes(yo) ? 'Grupo 1' : 'Grupo 2'} · ${ordenar(estado.puntos, estado.detalle).indexOf(yo) + 1}º en la bolsa · ${estado.puntos[yo].toFixed(2).replace('.', ',')} puntos`];
    const avisos = estadoAvisos === 'ok' ? '<div class="card fila"><div><b>Avisos</b><div class="mu">Activados en este móvil</div></div><span class="ok">✓</span></div>'
      : `<div class="card"><b>Avisos</b><div>${bloqueAvisos() || '<span class="mu">Activando…</span>'}</div></div>`;
    return `<h3>Ajustes</h3>
    <div class="card ficha"><span class="rango">${jefe ? (yo === 'INSPECTOR' ? 'Inspector' : JEFES[yo]) : 'Agente'}</span>${divisa(yo === 'INSPECTOR')}<div><b>${ficha[0]}</b><div class="mu">${ficha[1]}</div></div></div>
    ${EN_LINEA ? `<h3>Mi cuenta</h3>${fila('Cambiar contraseña', 'Mínimo 6 caracteres', 'clave')}` : ''}
    <h3>Este móvil</h3>${EN_LINEA ? avisos : ''}${fila('Actualizar la app', `Versión ${VERSION}`, 'actualizar')}
    <h3>Ayuda</h3>${sec('ayuda', 'Cómo funciona', 'Turnos, puntos y avisos', lineas([
      ['Quién elige', 'Primero quien tiene más puntos. A igualdad, el número de agente más bajo.'],
      ['Cuando te toca', 'Pulsa «Me lo quedo» y Aceptar, o «Renuncio esta vez» para que pase al siguiente. Tienes 24 horas para elegir. Si no contestas, el inspector puede saltar tu turno.'],
      ['Turno bloqueado', 'No se puede coger si estás ausente, si ya trabajas ese turno si ya doblas ese día o si no hay descanso (noche seguida de mañana). Mañana y noche del mismo día sí se puede, si no sales de noche esa mañana. El descanso solo lo puede saltar el inspector con autorización del jefe.'],
      ['Cuadrante', 'Los agentes solo lo consultan. Los turnos extra salen en rojo.'],
      ['Avisos', 'Actívalos en esta pantalla, en cada móvil. Al cerrar sesión dejan de llegar.']]))}
    ${sec('datos', 'Protección de datos', 'Qué se guarda y quién lo ve', '<p class="mu">Borrador pendiente de revisión por el Ayuntamiento.</p>' + lineas([
      ['Qué se guarda', 'Número de agente (sin nombres ni teléfonos), cuadrante, puntos, turnos extra, avisos del tablón, enlaces a documentos, historial de movimientos y el identificador de cada móvil con avisos.'],
      ['Salud', 'Al leer el cuadrante del Drive no se guardan los motivos de baja.'],
      ['Quién lo ve', 'Solo las cuentas de la app: los agentes y el inspector.'],
      ['Dónde está', 'En Firebase (Google), en servidores de Europa. Los avisos pasan por Cloudflare y van sin contenido.'],
      ['Mi agenda', 'Tus notas personales se quedan solo en tu móvil.']]))}
    ${jefe ? '<a class="card fila ajuste" href="manual.pdf" target="_blank" rel="noopener"><span><b>Manual de mantenimiento</b><span class="mu">PDF</span></span><span class="mu">›</span></a>' : ''}
    ${EN_LINEA ? '<div class="botones"><button class="salir" data-a="salir">Cerrar sesión</button></div>' : ''}`;
  },
  gestion() {
    const toca = leToca(), hoy = iso(new Date());
    const ausentes = [...MANDOS, ...AGENTES, ...FUERA].filter(a => AUSENCIAS.includes(casilla(a, hoy).c)), fuera = ausentes.length;
    const dato = (n, t, k) => k ? `<button class="card dato ${desplegado === k ? 'abierto' : ''}" data-a="detalle" data-k="${k}" aria-expanded="${desplegado === k}"><b>${n}</b><span class="mu">${t} ${desplegado === k ? '▴' : '▾'}</span></button>` : `<div class="card dato"><b>${n}</b><span class="mu">${t}</span></div>`;
    const fila = (a, b) => `<div class="linea"><b>${esc(a)}</b><div class="mu">${esc(b)}</div></div>`;
    const detalles = {
      libres:['Turnos libres', libres().map(([, o]) => fila(dia(o.fecha), TURNOS[o.turno])), 'No hay turnos libres.'],
      cubiertos:['Turnos cubiertos', vigentes().filter(([, o]) => o.agente).map(([, o]) => fila(`${o.agente} · ${TURNOS[o.turno]}`, dia(o.fecha))), 'No hay turnos cubiertos.'],
      ausentes:['No disponibles hoy', ausentes.map(a => { const c = casilla(a, hoy).c; return fila(a, PRIVADOS.includes(c) ? 'No disponible' : CODIGOS[c] || 'No disponible'); }), 'Hoy no falta nadie.'],
    };
    const d = detalles[desplegado];
    const panel = d ? `<div class="card"><b>${d[0]}</b>${d[1].join('') || `<p class="mu">${d[2]}</p>`}</div>` : '';
    const sec = (id, t, sub, html) => `<details class="card" data-sec="${id}" ${abiertas.has(id) ? 'open' : ''}><summary><b>${t}</b><span class="mu">${sub}</span></summary>${html}</details>`;
    const texto = toca ? `Bolsa de extras: ${toca}, te toca elegir. Quedan ${libres().length} turnos libres.` : 'Bolsa de extras: reparto cerrado.';
    const resumen = `Turnos libres:\n${libres().map(([, o]) => `- ${dia(o.fecha)}, ${TURNOS[o.turno].toLowerCase()}`).join('\n') || 'ninguno'}`;
    const num = (k, t) => `<label class="campo"><span>${t}</span><input type="number" name="${k}" min="0" step="1" inputmode="numeric" placeholder="0"></label>`;
    return tarjetaPendientes() + `<div class="datos">${dato(libres().length, 'Turnos libres', 'libres')}${dato(vigentes().filter(([, o]) => o.agente).length, 'Cubiertos', 'cubiertos')}${dato(toca || '—', 'Elige ahora')}${dato(fuera, 'Ausentes hoy', 'ausentes')}</div>${panel}` +
    `<div class="card"><b>Ofertar un turno</b><form id="nueva"><input type="date" name="fecha" required><select name="turno">${Object.entries(TURNOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><label class="campo ancho"><span>Motivo (solo lo ves tú)</span><input name="motivo" maxlength="80" placeholder="Fiestas, control…"></label><button class="pri">Publicar</button></form></div>` +
    sec('lista', 'Turnos publicados', `${vigentes().length} en total`, vigentes().map(([id, o]) => `<div class="fila linea"><div>${esc(dia(o.fecha))}<div class="mu">${TURNOS[o.turno]} · ${o.agente || 'libre'}</div>${especial(o)}${porque(id)}</div><div>${o.agente ? `<button data-a="soltar" data-id="${esc(id)}">Liberar</button> ` : ''}<button data-a="borrar" data-id="${esc(id)}" aria-label="Borrar turno">Borrar</button></div></div>`).join('') || '<p class="mu">No hay turnos.</p>') +
    sec('adjudicar', 'Adjudicar turno y orden', 'Dar un turno o decidir quién elige', `<form id="adjudicar"><label class="campo ancho"><span>Turno libre</span><select name="libre" required>${libres().map(([id, o]) => `<option value="${esc(id)}" ${id === paraAdjudicar ? 'selected' : ''}>${esc(dia(o.fecha))} · ${TURNOS[o.turno]}</option>`).join('') || '<option value="">No hay turnos libres</option>'}</select></label>
      <label class="campo ancho"><span>Para</span><select name="agente" required>${opcionesAgente(estado.ofertas?.[paraAdjudicar] || libres()[0]?.[1])}</select></label><button class="pri ancho">Adjudicar</button></form>
      <form id="orden"><label class="campo ancho"><span>Quién elige ahora</span><select name="agente">${ordenar(estado.puntos, estado.detalle).map(a => `<option ${a === (leToca() || ordenar(estado.puntos, estado.detalle)[estado.turno]) ? 'selected' : ''}>${a}</option>`).join('')}</select></label><button class="ancho">Dar el turno de elegir</button></form>${toca ? `<div class="linea"><p class="mu">Ahora elige <b>${toca}</b>. Tiene 24 horas.</p><div class="botones"><button data-a="saltar">Saltar el turno de ${toca}</button></div></div>` : ''}${estado.volver ? `<p class="mu">Después seguirá ${esc(estado.volver)}.</p>` : ''}`) +
    sec('finales', 'Puntos finales del mes', 'Escribir solo el total de cada agente', seccionFinales()) +
    sec('log', 'Historial', 'Últimos movimientos', ((estado.log || []).map(l => `<div class="linea">${esc(l.texto)}<div class="mu">${new Date(l.t).toLocaleString('es-ES', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}</div></div>`).join('') || '<p class="mu">Todavía no hay movimientos.</p>') + ((estado.log || []).length ? '<div class="botones"><button data-a="borrarlog">Borrar historial</button></div>' : '')) +
    sec('avisos', 'Avisos por WhatsApp', 'Mensaje ya escrito', `<p class="mu">${esc(texto)}</p><div class="botones"><a class="boton pri" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">Avisar del turno</a><a class="boton" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(resumen)}">Enviar turnos libres</a></div>`) +
    sec('excel', 'Importar cuadrante', 'Desde el Excel 7x7', `<p class="mu">Elige el archivo .xlsx. Sustituye las casillas de los días que traiga; los turnos asignados en la app se mantienen. No se guardan los motivos de baja.</p><input type="file" id="excel" accept=".xlsx">`) +
    sec('copia', 'Copia de seguridad', 'Guardar todos los datos en un archivo', `<p class="mu">Incluye turnos, puntos, cuadrante, avisos y motivos. Tiene datos de los compañeros: guárdalo en el Drive oficial.</p><button class="pri" data-a="copia">Descargar copia</button>`) +
    sec('ajustes', 'Reparto y pruebas', 'Plazos y reinicio', `<div class="botones"><button data-a="primero">Empezar por el primero</button>${EN_LINEA ? '' : '<button data-a="reiniciar">Reiniciar demo</button>'}</div>`);
  }
};

// Agentes para adjudicar: los que no pueden (ausentes o ya con turno) salen desactivados
let paraAdjudicar = '';
const opcionesAgente = o => '<option value="">Elige agente</option>' + AGENTES.map(a => {
  const no = o && motivo(estado, a, o, true), aviso = no ? ' (no puede)' : o && descanso(estado, a, o) ? ' (sin descanso)' : '';
  return `<option value="${a}" ${no ? 'disabled' : ''}>${a}${aviso}</option>`;
}).join('');

// Documentos: la app solo guarda nombre y enlace; los archivos siguen en Drive
let filtro = '';
const llano = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const esDrive = u => /^https:\/\/(drive|docs)\.google\.com\//.test(u);

// ---------- Historial de puntos por meses ----------
const num2 = v => v.toFixed(2).replace('.', ',');
const claveMes = d => iso(d).slice(0, 7);
const nombreMes = k => { const t = new Date(k + '-15T12:00').toLocaleDateString('es-ES', { month:'long', year:'numeric' }); return t[0].toUpperCase() + t.slice(1); };
// Los puntos de un mes van del 26 del anterior al 25: hasta el 25 se guardan los del mes anterior
const mesPorDefecto = () => { const h = new Date(); const k = claveMes(new Date(h.getFullYear(), h.getMonth() - (h.getDate() <= 25 ? 1 : 0), 15)); return k < '2026-12' ? '2026-12' : k; };
const periodo = k => { const [a, m] = k.split('-').map(Number), f = d => d.toLocaleDateString('es-ES', { day:'numeric', month:'short' }); return `Del ${f(new Date(a, m - 2, 26, 12))} al ${f(new Date(a, m - 1, 25, 12))}`; };
const mesesGuardados = () => Object.keys(estado.historico || {}).sort().reverse();
const mesesElegibles = () => {
  const h = new Date(), lista = new Set(mesesGuardados());
  for (let d = new Date(2026, 11, 15); d <= new Date(h.getFullYear(), h.getMonth() + 1, 15); d.setMonth(d.getMonth() + 1)) lista.add(claveMes(d));
  return [...lista].sort();
};
const opcionesMes = (meses, sel) => meses.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${nombreMes(k)}</option>`).join('');
const ordenMes = p => AGENTES.filter(a => p[a] !== undefined).sort((a, b) => p[b] - p[a]);
let mesPuntos = '', mesVisto = '';
function seccionFinales() {
  const mes = mesPuntos || mesPorDefecto(), valores = estado.historico?.[mes] || estado.puntos;
  const guardados = mesesGuardados(), ver = guardados.includes(mesVisto) ? mesVisto : guardados[0];
  return `<form id="finales"><label class="campo ancho"><span>Puntos del mes de</span><select name="mes">${opcionesMes(mesesElegibles(), mes)}</select><span id="periodo">${periodo(mes)}</span></label>
    ${AGENTES.map(a => `<label class="campo"><span>${a}</span><input type="text" inputmode="decimal" name="${a}" value="${num2(valores[a] ?? 0)}" autocomplete="off"></label>`).join('')}<button class="pri ancho">Guardar puntos</button></form>
    <details class="sub" data-sec="historico" ${abiertas.has('historico') ? 'open' : ''}><summary><b>Historial de puntos</b><span class="mu">Lo que tuvo cada uno en cada mes</span></summary>
    ${ver ? `<label class="campo ancho"><span>Mes</span><select name="vermes">${opcionesMes(guardados, ver)}</select><span>${periodo(ver)}</span></label>
      ${ordenMes(estado.historico[ver]).map((a, i) => `<div class="linea fila"><span><span class="pos">${i + 1}</span><b>${a}</b></span><b>${num2(estado.historico[ver][a])}</b></div>`).join('')}` : '<p class="mu">Todavía no hay meses guardados.</p>'}</details>`;
}
function miHistorial() {
  const filas = mesesGuardados().filter(k => estado.historico[k][yo] !== undefined).map(k =>
    `<div class="card fila"><div><b>${nombreMes(k)}</b><div class="mu">${periodo(k)} · ${ordenMes(estado.historico[k]).indexOf(yo) + 1}º de la bolsa</div></div><b>${num2(estado.historico[k][yo])}</b></div>`).join('');
  return `<h3>Mi historial</h3>${filas || '<div class="card"><p class="mu">Todavía no hay meses guardados.</p></div>'}`;
}

// Puntos escritos directamente, sin desglose. Solo cambia los agentes cuyo total se ha modificado
async function guardarFinales(form, f) {
  const nuevos = AGENTES.map(a => [a, /^\s*\d{1,2}([.,]\d{1,2})?\s*$/.test(f[a]) ? Number(f[a].replace(',', '.')) : NaN]);
  const mal = nuevos.filter(([, v]) => !(v <= 10)).map(([a]) => a);
  if (mal.length) return alert(`Revisa ${mal.join(', ')}: escribe un número de 0 a 10, por ejemplo 7,50.`);
  const mes = f.mes;
  // Un mes anterior al último guardado solo va al historial: no cambia la clasificación
  const vigente = mes >= (mesesGuardados()[0] || '2026-12');
  const cambiados = vigente ? nuevos.filter(([a, v]) => v !== +estado.puntos[a].toFixed(2)) : [];
  document.activeElement.blur();
  delete form.dataset.sucio;
  mesPuntos = mesVisto = mes;
  const r = await guardar(est => {
    const actual = ordenar(est.puntos, est.detalle)[est.turno];
    est.historico = { ...est.historico, [mes]:Object.fromEntries(nuevos) };
    for (const [a, v] of cambiados) { est.puntos[a] = v; if (est.detalle) delete est.detalle[a]; }
    if (cambiados.length && (est.turno || est.pasadas)) est.turno = ordenar(est.puntos, est.detalle).indexOf(actual);
    anota(est, `Puntos finales de ${nombreMes(mes).toLowerCase()} guardados`);
  });
  pintar();
  if (!r || r.committed) alert(`Puntos de ${nombreMes(mes).toLowerCase()} guardados.${vigente ? '' : ' Es un mes anterior: la clasificación actual no cambia.'}`);
}

// Recuadro de Gestión que está desplegado
let desplegado = '';

// Subpestaña «Realizados»: turnos extra asignados cuya fecha ya pasó, del más reciente al más antiguo
let subturnos = 'pend', anioSel = '';

// ---------- Mis turnos extra: los elegidos en Turnos y los que el inspector apunta en el cuadrante ----------
const mayus = t => t[0].toUpperCase() + t.slice(1);
const nomMes = m => mayus(new Date(m + '-15T12:00').toLocaleDateString('es-ES', { month:'long', year:'numeric' }));
function misExtras(a) {
  const fechas = new Set([...Object.values(estado.ofertas || {}).filter(o => o.agente === a).map(o => o.fecha),
    ...Object.keys(estado.cambios || {}).filter(k => k.startsWith(a + '_')).map(k => k.slice(a.length + 1))]);
  return [...fechas].sort().reverse().flatMap(fecha => [...casilla(a, fecha).x].reverse().map(l => ({ fecha, turno:'T' + l })));
}
const hechosDe = (a, prefijo) => misExtras(a).filter(t => t.fecha < iso(new Date()) && t.fecha.startsWith(prefijo));
// Para el inspector: los de todos, con agente, motivo y la oferta de la que salió
const TODOS = () => [...MANDOS, ...AGENTES];
const hechosTodos = prefijo => TODOS().flatMap(a => hechosDe(a, prefijo).map(t => {
  const [id] = Object.entries(estado.ofertas || {}).find(([, o]) => o.agente === a && o.fecha === t.fecha && o.turno === t.turno) || [];
  return { ...t, agente:a, id, motivo:id ? motivoDe(id) || '' : '' };
})).sort((x, y) => y.fecha.localeCompare(x.fecha) || POS[x.turno] - POS[y.turno] || TODOS().indexOf(x.agente) - TODOS().indexOf(y.agente));
const esEspecial = t => !!ESPECIALES[t.fecha.slice(5)]?.includes(t.turno);
function resumen(l) {
  const n = k => l.filter(t => t.turno === k).length, e = l.filter(esEspecial).length;
  return `${l.length} ${l.length === 1 ? 'turno' : 'turnos'}: ${n('TM')} de mañana, ${n('TT')} de tarde, ${n('TN')} de noche${e ? `. ${e} de especial consideración` : ''}`;
}
// En el móvil se abre el menú de compartir; en el ordenador se descarga
async function entregar(nombre, datos, tipo) {
  const f = new File([datos], nombre, { type:tipo });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files:[f] })) {
    try { return await navigator.share({ files:[f] }); } catch (err) { if (err.name === 'AbortError') return; }
  }
  const e = Object.assign(document.createElement('a'), { href:URL.createObjectURL(f), download:nombre });
  document.body.append(e); e.click(); e.remove();
}
// PDF sin librerías, para que funcione sin conexión
const logo = new Image(); logo.src = 'escudo.png';
const medida = document.createElement('canvas').getContext('2d');
const ancho = (t, s, negrita) => { medida.font = `${negrita ? 'bold ' : ''}${s * 10}px Helvetica, Arial, sans-serif`; return medida.measureText(t).width / 10; };
const AZUL = '.08 .13 .24', ORO = '.79 .64 .15', CREMA = '.94 .89 .74', GRIS = '.35 .35 .35', CLARO = '.956 .965 .98', RAYA = '.87 .89 .93';
function escudoJPG() {
  if (!logo.complete || !logo.naturalWidth) return '';
  const c = document.createElement('canvas'); c.width = 200; c.height = Math.round(200 * logo.naturalHeight / logo.naturalWidth);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(logo, 0, 0, c.width, c.height);
  return { datos:atob(c.toDataURL('image/jpeg', .92).split(',')[1]), w:c.width, h:c.height };
}
// Página A4 (595 x 842). Las coordenadas «y» se miden desde arriba
function documento() {
  const hojas = [], img = escudoJPG();
  const limpio = t => [...String(t)].map(c => c.charCodeAt(0) < 256 ? c : '-').join('').replace(/[\\()]/g, '\\$&');
  const d = {
    y:0,
    caja(x, y, w, h, color) { hojas.at(-1).push(`${color} rg ${x} ${842 - y - h} ${w} ${h} re f`); },
    texto(t, x, y, s = 10, { negrita, color = AZUL, alin } = {}) {
      const dx = alin ? ancho(t, s, negrita) / (alin === 'centro' ? 2 : 1) : 0;
      hojas.at(-1).push(`BT /${negrita ? 'F2' : 'F1'} ${s} Tf ${color} rg ${(x - dx).toFixed(1)} ${842 - y} Td (${limpio(t)}) Tj ET`);
    },
    hoja(titulo, periodo) {
      hojas.push([]);
      if (img) { const h = 52 * img.h / img.w; hojas.at(-1).push(`q 52 0 0 ${h.toFixed(1)} 42 ${(842 - 36 - h).toFixed(1)} cm /Im1 Do Q`); }
      d.texto('POLICÍA LOCAL DE SAN MIGUEL DE SALINAS', 104, 58, 12.5, { negrita:true });
      d.texto('Ayuntamiento de San Miguel de Salinas (Alicante)', 104, 73, 9, { color:GRIS });
      d.texto('Bolsa de servicios', 553, 58, 9, { color:GRIS, alin:'der' });
      d.texto('extraordinarios', 553, 70, 9, { color:GRIS, alin:'der' });
      d.caja(42, 96, 511, 2.2, AZUL);
      d.texto(titulo, 42, 124, 14, { negrita:true });
      d.texto(periodo, 42, 140, 10, { color:GRIS });
      d.y = 156;
    },
    bytes(nota) {
      hojas.forEach((h, i) => {
        h.push(`${RAYA} rg 42 40 511 .8 re f`);
        h.push(`BT /F1 7.5 Tf ${GRIS} rg 42 28 Td (${limpio(nota)}) Tj ET`, `BT /F1 7.5 Tf ${GRIS} rg 505 28 Td (${limpio(`Página ${i + 1} de ${hojas.length}`)}) Tj ET`);
      });
      const base = img ? 6 : 5;
      const obj = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${hojas.length}/Kids[${hojas.map((_, i) => `${base + i * 2} 0 R`).join(' ')}]>>`,
        '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>'];
      if (img) obj.push(`<</Type/XObject/Subtype/Image/Width ${img.w}/Height ${img.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.datos.length}>>\nstream\n${img.datos}\nendstream`);
      hojas.forEach((h, i) => {
        const t = h.join('\n');
        obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>${img ? '/XObject<</Im1 5 0 R>>' : ''}>>/Contents ${base + 1 + i * 2} 0 R>>`, `<</Length ${t.length}>>\nstream\n${t}\nendstream`);
      });
      let pdf = '%PDF-1.4\n';
      const pos = obj.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
      const x = pdf.length;
      pdf += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
      return Uint8Array.from(pdf, c => c.charCodeAt(0));
    }
  };
  return d;
}
// Lo mismo para el PDF y el Excel: tabla por funcionario (inspector) o por mes (agente)
const nombreGrupo = n => !gestor() ? n : (MANDOS.includes(n) ? 'Mando ' : 'Agente ') + n;
function datosInforme(l) {
  const jefe = gestor(), esp = l.filter(esEspecial).length;
  const cifras = x => [cuantos(x, 'TM'), cuantos(x, 'TT'), cuantos(x, 'TN'), ...(esp ? [x.filter(esEspecial).length] : []), x.length];
  const grupos = jefe ? TODOS().map(a => [a, l.filter(t => t.agente === a)])
    : [...new Set(l.map(t => t.fecha.slice(0, 7)))].map(m => [nomMes(m), l.filter(t => t.fecha.startsWith(m))]);
  const cols = [jefe ? 'Funcionario' : 'Mes', 'Mañana', 'Tarde', 'Noche', ...(esp ? ['Especiales'] : []), 'Total'];
  const tabla = [];
  if (jefe) [['mandos', MANDOS], ['agentes', AGENTES]].forEach(([nombre, lista]) => {
    grupos.filter(([n]) => lista.includes(n)).forEach(([n, x]) => tabla.push({ celdas:[n, ...cifras(x)] }));
    tabla.push({ celdas:[`Total ${nombre}`, ...cifras(l.filter(t => lista.includes(t.agente)))], suma:true });
  });
  else grupos.forEach(([n, x]) => tabla.push({ celdas:[n, ...cifras(x)] }));
  tabla.push({ celdas:['TOTAL', ...cifras(l)], suma:true });
  const kpis = [[l.length, 'TURNOS REALIZADOS'], [cuantos(l, 'TM'), 'DE MAÑANA'], [cuantos(l, 'TT'), 'DE TARDE'], [cuantos(l, 'TN'), 'DE NOCHE']];
  return { jefe, esp, cols, tabla, kpis, detalle:grupos.filter(([, x]) => x.length),
    titulo:'SERVICIOS EXTRAORDINARIOS REALIZADOS', tituloTabla:jefe ? 'RESUMEN POR FUNCIONARIO' : 'RESUMEN POR MES',
    tituloDetalle:jefe ? 'DETALLE POR FUNCIONARIO' : 'DETALLE POR MES',
    nota:`Resumen ${jefe ? 'interno' : 'personal'}, sin valor de certificado · Generado el ${new Date().toLocaleDateString('es-ES')}`,
    aviso:esp ? '* Servicio de especial consideración (art. 4.3 del Reglamento de servicios extraordinarios).' : '' };
}
function informePDF(l, periodo, titulo) {
  const d = datosInforme(l), { jefe, esp, cols } = d, doc = documento(), sub = `${titulo} · ${jefe ? 'Todos los funcionarios' : 'Agente ' + yo}`;
  doc.hoja('SERVICIOS EXTRAORDINARIOS REALIZADOS', sub);
  d.kpis.forEach(([n, t], i) => {
    const x = 42 + i * 130;
    doc.caja(x, doc.y, 121, 3, ORO); doc.caja(x, doc.y + 3, 121, 40, CLARO);
    doc.texto(String(n), x + 9, doc.y + 25, 17, { negrita:true }); doc.texto(t, x + 9, doc.y + 37, 7.5, { color:GRIS });
  });
  doc.y += 64;
  const w1 = 100, wr = (511 - w1) / (cols.length - 1);
  const linea = (celdas, fondo, negrita, color) => {
    if (doc.y > 770) doc.hoja('RESUMEN', sub);
    if (fondo) doc.caja(42, doc.y, 511, 19, fondo);
    celdas.forEach((c, i) => doc.texto(String(c), 42 + (i ? w1 + wr * (i - 1) + wr / 2 : w1 / 2), doc.y + 13, 9.5, { negrita:negrita || i === 0 || i === cols.length - 1, color, alin:'centro' }));
    doc.y += 19;
    doc.caja(42, doc.y, 511, .6, RAYA);
  };
  doc.texto(d.tituloTabla, 42, doc.y, 10, { negrita:true }); doc.y += 8;
  linea(cols, AZUL, true, '1 1 1');
  d.tabla.forEach((f, i) => linea(f.celdas, f.suma ? CREMA : i % 2 ? '' : CLARO, f.suma));
  // Detalle en dos columnas
  let col = 0, y = 0;
  const nueva = () => { doc.hoja(d.tituloDetalle, sub); col = 0; y = doc.y; };
  const sitio = alto => { if (y + alto <= 785) return false; if (col) nueva(); else { col = 1; y = doc.y; } return true; };
  const corta = (t, max, s) => { while (ancho(t, s) > max) t = t.slice(0, -2) + '…'; return t.replace('…', '...'); };
  if (l.length) nueva();
  d.detalle.forEach(([nombre, x]) => {
    const cabeza = sigue => {
      const x0 = 42 + col * 263;
      doc.caja(x0, y, 248, 18, CREMA); doc.caja(x0, y, 3, 18, AZUL);
      doc.texto(nombreGrupo(nombre) + (sigue ? ' (sigue)' : ''), x0 + 9, y + 12.5, 9.5, { negrita:true });
      doc.texto(`${x.length} ${plural(x.length)}`, x0 + 241, y + 12.5, 9.5, { negrita:true, alin:'der' });
      y += 18;
    };
    sitio(48); cabeza();
    x.forEach((t, i) => {
      const alto = t.motivo ? 26 : 15;
      if (sitio(alto)) cabeza(true);
      const x0 = 42 + col * 263, f = new Date(t.fecha + 'T12:00');
      if (i % 2) doc.caja(x0, y, 248, alto, CLARO);
      doc.texto(t.fecha.split('-').reverse().join('/'), x0 + 9, y + 10.5, 8.5);
      doc.texto(mayus(f.toLocaleDateString('es-ES', { weekday:'long' })), x0 + 88, y + 10.5, 8.5);
      doc.texto(TURNOS[t.turno] + (esEspecial(t) ? ' *' : ''), x0 + 172, y + 10.5, 8.5);
      if (t.motivo) doc.texto(corta('Motivo: ' + t.motivo, 232, 7.5), x0 + 9, y + 21, 7.5, { color:GRIS });
      y += alto;
      doc.caja(x0, y, 248, .5, RAYA);
    });
    y += 11;
  });
  if (esp) doc.texto(d.aviso, 42, 794, 7.5, { color:GRIS });
  return doc.bytes(d.nota);
}
// Excel (.xlsx) con el mismo diseño que el PDF, también sin librerías
const CRC = [...Array(256)].map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function comprimido(archivos) { // zip sin compresión
  const utf = t => new TextEncoder().encode(t), n2 = v => [v & 255, v >> 8 & 255], n4 = v => [...n2(v & 65535), ...n2(v >>> 16)];
  const partes = [], indice = []; let pos = 0;
  archivos.forEach(([nombre, cont]) => {
    const n = utf(nombre), dat = typeof cont === 'string' ? utf(cont) : cont;
    let c = 0xffffffff; for (const b of dat) c = CRC[(c ^ b) & 255] ^ (c >>> 8); c = (c ^ 0xffffffff) >>> 0;
    const comun = [...n2(20), ...n2(0x800), ...n2(0), ...n4(0x00210000), ...n4(c), ...n4(dat.length), ...n4(dat.length), ...n2(n.length), ...n2(0)];
    partes.push(new Uint8Array([...n4(0x04034b50), ...comun]), n, dat);
    indice.push(new Uint8Array([...n4(0x02014b50), ...n2(20), ...comun, ...n2(0), ...n2(0), ...n2(0), ...n4(0), ...n4(pos)]), n);
    pos += 30 + n.length + dat.length;
  });
  const largo = indice.reduce((s, x) => s + x.length, 0);
  const fin = new Uint8Array([...n4(0x06054b50), ...n4(0), ...n2(archivos.length), ...n2(archivos.length), ...n4(largo), ...n4(pos), ...n2(0)]);
  const todo = [...partes, ...indice, fin], out = new Uint8Array(todo.reduce((s, x) => s + x.length, 0));
  todo.reduce((p, x) => (out.set(x, p), p + x.length), 0);
  return out;
}
const xml = t => String(t).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS = 'http://schemas.openxmlformats.org/', REL = NS + 'officeDocument/2006/relationships';
// Estilos de celda: [letra, relleno, borde, alineación]
const ESTILOS = { normal:[0,0,0,''], membrete:[2,0,0,''], gris:[3,0,0,''], raya:[0,0,2,''], titulo:[2,0,0,''], seccion:[1,0,0,''],
  cifra:[5,4,3,'center'], rotulo:[3,4,0,'center'], th:[4,2,0,'center'], td:[0,0,1,'center'], tdb:[1,0,1,'center'], tdc:[0,4,1,'center'], tdcb:[1,4,1,'center'],
  suma:[1,3,1,'center'], grupo:[1,3,0,'left'], grupod:[1,3,0,'right'], fila:[0,0,1,'left'], filac:[0,4,1,'left'], motivo:[3,0,1,'left'] };
function estilos() {
  const letra = (s, color, b) => `<font>${b ? '<b/>' : ''}<sz val="${s}"/><color rgb="FF${color}"/><name val="Arial"/><family val="2"/></font>`;
  const fondo = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const lado = (l, est, c) => `<${l} style="${est}"><color rgb="FF${c}"/></${l}>`;
  return `${CAB}<styleSheet xmlns="${NS}spreadsheetml/2006/main"><fonts count="6">${letra(10, '14213D')}${letra(10, '14213D', true)}${letra(13, '14213D', true)}${letra(9, '595959')}${letra(10, 'FFFFFF', true)}${letra(18, '14213D', true)}</fonts>`
    + `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fondo('14213D')}${fondo('F0E3BD')}${fondo('F4F6FA')}</fills>`
    + `<borders count="4"><border/><border>${lado('bottom', 'thin', 'DDE2EC')}</border><border>${lado('bottom', 'medium', '14213D')}</border><border>${lado('top', 'thick', 'C9A227')}</border></borders>`
    + `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${Object.keys(ESTILOS).length}">${Object.values(ESTILOS).map(([f, r, b, a]) => `<xf numFmtId="0" fontId="${f}" fillId="${r}" borderId="${b}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${a ? ` horizontal="${a}"` : ''}/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
// Una hoja: se rellena por filas y columnas (empiezan en 1) y lleva el membrete con el escudo
function hojaXL(anchos, titulo, periodo) {
  const filas = [], uniones = [], letraCol = c => 'ABCDEFGH'[c - 1];
  const h = {
    pon(f, c, v, estilo = 'normal', hasta = c) {
      for (let i = c; i <= hasta; i++) (filas[f] ||= [])[i] = { v:i === c ? v : '', estilo };
      if (hasta > c) uniones.push(`${letraCol(c)}${f}:${letraCol(hasta)}${f}`);
    },
    xml(nota, conLogo) {
      const celda = (x, f, c) => {
        const ref = `r="${letraCol(c)}${f}" s="${Object.keys(ESTILOS).indexOf(x.estilo)}"`;
        return typeof x.v === 'number' ? `<c ${ref}><v>${x.v}</v></c>` : x.v === '' ? `<c ${ref}/>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${xml(x.v)}</t></is></c>`;
      };
      const datos = filas.map((fila, f) => fila ? `<row r="${f}" ht="${f === h.alta ? 30 : 16}" customHeight="1">${fila.map((x, c) => x ? celda(x, f, c) : '').join('')}</row>` : '').join('');
      return `${CAB}<worksheet xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/>`
        + `<cols>${anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${datos}</sheetData>`
        + (uniones.length ? `<mergeCells count="${uniones.length}">${uniones.map(u => `<mergeCell ref="${u}"/>`).join('')}</mergeCells>` : '')
        + `<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>`
        + `<headerFooter><oddFooter>&amp;L&amp;8${xml(nota)}&amp;R&amp;8Página &amp;P de &amp;N</oddFooter></headerFooter>${conLogo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    }
  };
  const n = anchos.length;
  h.pon(1, 2, 'POLICÍA LOCAL DE SAN MIGUEL DE SALINAS', 'membrete');
  h.pon(2, 2, 'Ayuntamiento de San Miguel de Salinas (Alicante)', 'gris');
  h.pon(3, 2, 'Bolsa de servicios extraordinarios', 'gris');
  for (let c = 1; c <= n; c++) h.pon(4, c, '', 'raya');
  h.pon(6, 1, titulo, 'titulo');
  h.pon(7, 1, periodo, 'gris');
  return h;
}
function informeXLSX(l, titulo) {
  const d = datosInforme(l), sub = `${titulo} · ${d.jefe ? 'Todos los funcionarios' : 'Agente ' + yo}`, img = escudoJPG();
  const n = d.cols.length, res = hojaXL([24, ...Array(n - 1).fill(n > 5 ? 13 : 16)], d.titulo, sub);
  d.kpis.forEach(([num, t], i) => { res.pon(9, i + 1, num, 'cifra'); res.pon(10, i + 1, t, 'rotulo'); });
  res.alta = 9;
  res.pon(12, 1, d.tituloTabla, 'seccion');
  d.cols.forEach((c, i) => res.pon(13, i + 1, c, 'th'));
  d.tabla.forEach((f, j) => f.celdas.forEach((v, i) => {
    const fuerte = i === 0 || i === n - 1;
    res.pon(14 + j, i + 1, v, f.suma ? 'suma' : j % 2 ? (fuerte ? 'tdb' : 'td') : (fuerte ? 'tdcb' : 'tdc'));
  }));
  const det = hojaXL([14, 14, 14, 3, 14, 14, 14], d.tituloDetalle, sub);
  const total = d.detalle.reduce((s, [, x]) => s + x.length + x.filter(t => t.motivo).length + 2, 0);
  let col = 1, f = 9, fin = 9;
  d.detalle.forEach(([nombre, x]) => {
    if (col === 1 && f - 9 >= total / 2) { col = 5; f = 9; }
    det.pon(f, col, nombreGrupo(nombre), 'grupo', col + 1); det.pon(f, col + 2, `${x.length} ${plural(x.length)}`, 'grupod'); f++;
    x.forEach((t, i) => {
      const estilo = i % 2 ? 'filac' : 'fila', dt = new Date(t.fecha + 'T12:00');
      [t.fecha.split('-').reverse().join('/'), mayus(dt.toLocaleDateString('es-ES', { weekday:'long' })), TURNOS[t.turno] + (esEspecial(t) ? ' *' : '')].forEach((v, k) => det.pon(f, col + k, v, estilo));
      f++;
      if (t.motivo) det.pon(f++, col, 'Motivo: ' + t.motivo, 'motivo', col + 2);
    });
    f++; fin = Math.max(fin, f);
  });
  if (d.aviso) det.pon(fin, 1, d.aviso, 'gris');
  const hojas = [['Resumen', res], ...(d.detalle.length ? [['Detalle', det]] : [])];
  const tipo = 'application/vnd.openxmlformats-officedocument.';
  const rels = lista => `${CAB}<Relationships xmlns="${NS}package/2006/relationships">${lista.map(([t, destino], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${t}" Target="${destino}"/>`).join('')}</Relationships>`;
  const alto = img ? Math.round(58 * img.h / img.w) : 0;
  const dibujo = `${CAB}<xdr:wsDr xmlns:xdr="${NS}drawingml/2006/spreadsheetDrawing" xmlns:a="${NS}drawingml/2006/main" xmlns:r="${REL}"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${12 * 9525}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${58 * 9525}" cy="${alto * 9525}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Escudo"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
  const archivos = [
    ['[Content_Types].xml', `${CAB}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}spreadsheetml.worksheet+xml"/>${img ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="${tipo}drawing+xml"/>` : ''}`).join('')}</Types>`],
    ['_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${CAB}<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${hojas.map(([nombre], i) => `<sheet name="${nombre}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([...hojas.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']])],
    ['xl/styles.xml', estilos()]
  ];
  hojas.forEach(([, h], i) => {
    archivos.push([`xl/worksheets/sheet${i + 1}.xml`, h.xml(d.nota, !!img)]);
    if (img) archivos.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, rels([['drawing', `../drawings/drawing${i + 1}.xml`]])],
      [`xl/drawings/drawing${i + 1}.xml`, dibujo], [`xl/drawings/_rels/drawing${i + 1}.xml.rels`, rels([['image', '../media/escudo.jpeg']])]);
  });
  if (img) archivos.push(['xl/media/escudo.jpeg', Uint8Array.from(img.datos, c => c.charCodeAt(0))]);
  return comprimido(archivos);
}
function informe(formato, periodo) {
  const l = (gestor() ? hechosTodos(periodo) : hechosDe(yo, periodo)).reverse();
  const titulo = periodo.length === 4 ? `Año ${periodo}` : nomMes(periodo), nombre = `Extras ${gestor() ? 'todos' : yo} ${periodo}`;
  if (formato === 'excel') return entregar(nombre + '.xlsx', informeXLSX(l, titulo), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  entregar(nombre + '.pdf', informePDF(l, periodo, titulo), 'application/pdf');
}
const HORAS = { TM:'05:50 a 14:10', TT:'13:50 a 22:10', TN:'21:50 a 06:10' }; // Acuerdo, art. 4.1
const cuantos = (l, k) => l.filter(t => t.turno === k).length;
const plural = n => n === 1 ? 'turno' : 'turnos';
const barra = l => `<div class="barra3">${['TM','TT','TN'].filter(k => cuantos(l, k)).map(k => `<i class="${k}" style="flex:${cuantos(l, k)}"></i>`).join('')}</div>`;
const tres = l => `<div class="tres">${['TM','TT','TN'].map(k => `<div><b>${cuantos(l, k)}</b><span class="mu"><i class="punto ${k}"></i>${TURNOS[k]}</span></div>`).join('')}</div>`;
const desplegable = (id, clase, cabeza, html) => `<details class="${clase}" data-sec="${id}" ${abiertas.has(id) ? 'open' : ''}><summary>${cabeza}</summary>${html}</details>`;
const botones = p => `<div class="botones"><button class="pri" data-a="pdf" data-p="${p}">Informe PDF</button><button data-a="excel" data-p="${p}">Excel</button></div>`;
function ficha(t) {
  const d = new Date(t.fecha + 'T12:00'), mes = d.toLocaleDateString('es-ES', { month:'short' }).replace('.', '');
  const pie = [HORAS[t.turno], esEspecial(t) ? '★ Especial' : ''].filter(Boolean).join(' · ');
  const nota = gestor() ? (t.motivo ? `Motivo: ${t.motivo}` : t.id ? '' : 'Apuntado en el cuadrante') : '';
  return `<div class="dia"><div class="cal"><b>${d.getDate()}</b><small>${mes}</small></div><div class="crece"><b>${mayus(d.toLocaleDateString('es-ES', { weekday:'long' }))}</b><div class="mu">${pie}</div>${nota ? `<div class="mu">${esc(nota)}</div>` : ''}</div><span class="chip ${t.turno}">${TURNOS[t.turno]}</span>${gestor() && t.id ? `<button data-a="quitarhecho" data-id="${esc(t.id)}" aria-label="Quitar del registro">✕</button>` : ''}</div>`;
}
function porAgentes(l, mes) {
  const max = Math.max(...TODOS().map(a => l.filter(t => t.agente === a).length), 1);
  return [['Mandos', MANDOS], ['Agentes', AGENTES]].map(([grupo, lista]) => {
    const n = l.filter(t => lista.includes(t.agente)).length;
    return `<div class="grupo">${grupo} · ${n} ${plural(n)}</div>` + lista.map(a => {
      const x = l.filter(t => t.agente === a);
      const cabeza = `<b>${a}</b><span class="carril">${x.length ? `<span style="width:${x.length / max * 100}%">${barra(x)}</span>` : ''}</span><b>${x.length}</b>`;
      return x.length ? desplegable(`${mes}-${a}`, 'ag', cabeza, x.map(ficha).join('')) : `<div class="ag cero">${cabeza}</div>`;
    }).join('');
  }).join('');
}
function vistaHechos() {
  const jefe = gestor(), hoy = iso(new Date()), actual = hoy.slice(0, 4), mesHoy = hoy.slice(0, 7);
  const todo = jefe ? hechosTodos('') : hechosDe(yo, '');
  const anios = [...new Set([actual, ...todo.map(t => t.fecha.slice(0, 4))])].sort().reverse();
  const anio = anios.includes(anioSel) ? anioSel : actual;
  const delAnio = todo.filter(t => t.fecha.startsWith(anio)), delMes = todo.filter(t => t.fecha.startsWith(mesHoy));
  const sinHacer = jefe ? 0 : misExtras(yo).filter(t => t.fecha >= hoy).length;
  const nombreHoy = nomMes(mesHoy).replace(' de ', ' '), mesSolo = nombreHoy.split(' ')[0];
  const lado = jefe ? `<div class="lado"><div class="mu">AÑO ${anio}</div><b>${delAnio.length}</b><div class="mu">${plural(delAnio.length)}</div></div>` : '<img src="escudo.png" width="70" height="67" alt="">';
  const porMes = [...Array(12)].map((_, i) => delAnio.filter(t => +t.fecha.slice(5, 7) === i + 1).length), tope = Math.max(...porMes, 1);
  const anteriores = [...new Set(delAnio.map(t => t.fecha.slice(0, 7)))].filter(m => m !== mesHoy);
  return `${anios.length > 1 ? `<label class="campo"><span>Año</span><select name="anio">${anios.map(y => `<option ${y === anio ? 'selected' : ''}>${y}</option>`).join('')}</select></label>` : ''}
    <div class="card heroe"><div class="fila"><div><div class="mu">${jefe ? '' : yo + ' · '}${nombreHoy.toUpperCase()}</div><b class="grande">${delMes.length}</b><div class="mu">${plural(delMes.length)} ${delMes.length === 1 ? 'realizado' : 'realizados'}</div></div>${lado}</div>${barra(delMes)}${tres(delMes)}</div>
    ${sinHacer ? `<p class="mu">Adjudicados y aún sin realizar: ${sinHacer}.</p>` : ''}
    <div class="card"><div class="fila"><b>${jefe ? 'Año' : 'Tu año'} ${anio}</b><b class="oro">${delAnio.length} ${plural(delAnio.length)}</b></div>
      <div class="meses">${porMes.map((n, i) => `<div title="${n}"><span>${n || ''}</span><i class="${n ? 'hay' : ''}" style="height:${n ? Math.max(8, n / tope * 56) : 3}px"></i>${'EFMAMJJASOND'[i]}</div>`).join('')}</div>${delAnio.length ? botones(anio) : ''}</div>
    <h3>${jefe ? 'Por funcionario · ' : ''}${mesSolo}</h3>
    <div class="card">${jefe || delMes.length ? (jefe ? porAgentes(delMes, mesHoy) + '<p class="mu">Toca un funcionario para ver sus días.</p>' : delMes.map(ficha).join('')) + botones(mesHoy) : '<p class="mu">Todavía no hay turnos realizados este mes.</p>'}</div>
    ${anteriores.length ? '<h3>Meses anteriores</h3>' : ''}
    ${anteriores.map(m => { const l = delAnio.filter(t => t.fecha.startsWith(m));
      return desplegable('mes' + m, 'card', `<b>${nomMes(m)}</b><span class="mu">${resumen(l)}</span>`, (jefe ? porAgentes(l, m) : l.map(ficha).join('')) + botones(m)); }).join('')}`;
}

function pintar() {
  if (!estado) return;
  $('#yo').hidden = EN_LINEA;
  // No repintar mientras alguien está rellenando un formulario
  const escribiendo = document.activeElement?.matches?.('#vista input, #vista select, #vista textarea') || (vista === 'gestion' && $('#finales')?.dataset.sucio);
  const pest = document.querySelector('nav [data-v=gestion]');
  pest.hidden = !gestor(); pest.style.display = gestor() ? '' : 'none';
  if (vista === 'gestion' && !gestor()) vista = 'turnos';
  const caja = $('.tabla'), x = caja?.scrollLeft, y = caja?.scrollTop;
  if (!escribiendo) $('#vista').innerHTML = vistas[vista]();
  if (caja && $('.tabla')) { $('.tabla').scrollLeft = x; $('.tabla').scrollTop = y; }
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('activo', b.dataset.v === vista));
  const clave = leToca() + '|' + libres().length + '|' + estado.turno;
  if (leToca() === yo && clave !== ultimoAvisado) notificar('Te toca elegir turno', `Quedan ${libres().length} servicios libres`);
  ultimoAvisado = clave;
}

$('#yo').innerHTML = AGENTES.map(a => `<option ${a === yo ? 'selected' : ''}>${a}</option>`).join('') + Object.entries(JEFES).map(([v, t]) => `<option value="${v}" ${yo === v ? 'selected' : ''}>${t}</option>`).join('');
$('#yo').onchange = e => { yo = e.target.value; multi = false; marcadas.clear(); escribir('yo', yo); ultimoAvisado = ''; pintar(); };
$('#rueda').onclick = () => { vista = vista === 'ajustes' ? 'inicio' : 'ajustes'; multi = false; marcadas.clear(); document.activeElement.blur(); pintar(); scrollTo(0, 0); };
document.querySelector('nav').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (v) { vista = v; multi = false; marcadas.clear(); document.activeElement.blur(); pintar(); } };

// ---------- Editor de una casilla (solo gestor) ----------
function editar(celdas) {
  const [ag, fecha] = celdas[0], varias = celdas.length > 1;
  const k = casilla(ag, fecha), h = $('#hoja');
  const oficial = celdas.every(([a]) => a[0] === 'O');
  const [ini, fin] = (k.h || '').split('-').map(x => x ? (x.includes(':') ? x : x + ':00').padStart(5, '0') : '');
  const radio = (n, v, sel, t, sub = '') => `<label><input type="radio" name="${n}" value="${v}" ${sel ? 'checked' : ''}><span>${t}<small>${sub}</small></span></label>`;
  h.innerHTML = `<form method="dialog"><div class="fila"><div><b>${varias ? `${celdas.length} casillas` : ag}</b><div class="mu">${varias ? esc([...new Set(celdas.map(c => c[0]))].join(', ')) : esc(dia(fecha))}</div></div><button type="button" data-h="cerrar" aria-label="Cerrar">✕</button></div>
  <p class="mu">Turno o situación</p><div class="opc">${Object.entries(CODIGOS).filter(([c]) => oficial || c !== 'MT').map(([c, t]) => radio('c', c, k.c === c, c === 'L' ? '—' : c === 'MT' ? 'M/T' : c, t)).join('')}</div>
  ${oficial ? `<p class="mu">Horario (opcional, el que haga el oficial)</p><div class="horas"><label class="campo"><span>Entrada</span><input type="time" name="ini" value="${ini || ''}"></label><label class="campo"><span>Salida</span><input type="time" name="fin" value="${fin || ''}"></label></div>
  <div class="botones"><button type="button" data-h="06:00|14:00">6 a 14</button><button type="button" data-h="10:00|18:00">10 a 18</button></div>` : ''}
  <p class="mu">Segundo turno ordinario (si dobla)</p><div class="opc">${['','M','T','N'].map(x => radio('c2', x, k.c2 === x, x || 'No')).join('')}</div>
  <p class="mu">Turnos extra (letra en rojo, hasta dos)</p>${varias ? '' : k.ofertas.map(([id, o]) => `<p><b style="color:#ff6b7f">${o.turno[1]}</b> asignado desde Turnos. <button type="button" data-h="anular:${esc(id)}">Anular</button></p>`).join('')}
  <div class="opc roja">${['M','T','N'].filter(x => varias || !k.ofertas.some(([, o]) => o.turno[1] === x)).map(x => `<label><input type="checkbox" name="x" value="${x}" ${k.manual.includes(x) ? 'checked' : ''}><span><b>${x}</b></span></label>`).join('')}</div><p class="razon" id="error"></p>
  ${varias ? '' : `<p class="mu">Repetir hasta el día (opcional)</p><input type="date" name="hasta" min="${fecha}">`}
  <p></p><div class="botones"><button type="button" data-h="original">Dejar original</button><button type="button" class="pri" data-h="guardar">Guardar</button></div></form>`;
  h.onclick = ev => {
    const q = ev.target.closest('[data-h]')?.dataset.h;
    if (ev.target === h || q === 'cerrar') return h.close();
    if (!q) return;
    if (q.includes('|')) {
      const [a1, a2] = q.split('|'), frm = h.querySelector('form');
      frm.elements.ini.value = a1; frm.elements.fin.value = a2;
      h.querySelector(`[name=c][value=${a1 === '10:00' ? 'MT' : 'M'}]`).checked = true;
      return;
    }
    const datos = new FormData(h.querySelector('form'));
    const f = Object.fromEntries(datos);
    f.x = datos.getAll('x').join('');
    f.c2 = ['M','T','N'].includes(f.c) && f.c2 !== f.c ? f.c2 : '';
    // Máximo dos turnos en un día
    const fijos = varias ? 0 : k.ofertas.filter(([, o]) => !f.x.includes(o.turno[1])).length;
    if (q === 'guardar' && (['M','T','N','MT'].includes(f.c) ? 1 : 0) + (f.c2 ? 1 : 0) + f.x.length + fijos > 2) {
      h.querySelector('#error').textContent = 'Son más de dos turnos en el mismo día.';
      return;
    }
    const fin = f.hasta && f.hasta > fecha ? f.hasta : fecha;
    h.close();
    // Con una sola casilla se puede extender hasta otro día
    const destino = [];
    if (varias) destino.push(...celdas);
    else for (let d = new Date(fecha + 'T12:00'), n = 0; iso(d) <= fin && n < 62; d.setDate(d.getDate() + 1), n++) destino.push([ag, iso(d)]);
    multi = false; marcadas.clear();
    guardar(est => {
      est.cambios ||= {};
      anota(est, destino.length > 1 ? `Cuadrante: ${destino.length} casillas cambiadas` : `Cuadrante de ${ag} cambiado (${dia(fecha)})`);
      if (q.startsWith('anular:')) { est.ofertas[q.slice(7)].agente = ''; est.ofertas[q.slice(7)].apuntado = ''; est.pasadas = 0; return; }
      for (const [a, f2] of destino) {
        const key = a + '_' + f2;
        if (q === 'original') delete est.cambios[key];
        else est.cambios[key] = { c:f.c, c2:f.c2, x:f.x,
          h: f.ini && f.fin && ['M','T','N','MT','OF','HF'].includes(f.c) ? `${f.ini.replace(/^0|:00$/g, '')}-${f.fin.replace(/^0|:00$/g, '')}` : '' };
      }
    });
  };
  h.showModal();
}

// Confirmación antes de quedarse un turno, para que un roce no lo coja
function confirmarEleccion(id) {
  const o = estado.ofertas?.[id];
  if (o) confirmar('¿Seguro que quieres este turno extra?', `Turno de ${TURNOS[o.turno].toLowerCase()} · ${dia(o.fecha)}`, () => elegir(id));
}

$('#vista').onclick = async e => {
  const t = e.target.closest('button');
  if (!t) return;
  const { a, id } = t.dataset;
  if (a === 'detalle') { desplegado = desplegado === t.dataset.k ? '' : t.dataset.k; return pintar(); }
  if (a === 'sub') { subturnos = t.dataset.sub; return pintar(); }
  if (a === 'pdf' || a === 'excel') return informe(a, t.dataset.p);
  if (a === 'copia' && gestor()) return entregar(`Copia bolsa ${iso(new Date())}.json`, JSON.stringify({ ...estado, motivos:EN_LINEA ? motivos : estado.motivos }, null, 1), 'application/json');
  if (a === 'quitarhecho' && gestor()) {
    const o = estado.ofertas?.[id];
    if (o) confirmar('¿Quitar este turno del registro?', `${o.agente} · ${TURNOS[o.turno]} · ${dia(o.fecha)}. Solo si no llegó a hacerse.`, () => guardar(est => {
      if (!est.ofertas?.[id]) return false;
      anota(est, `Quitado del registro: ${o.agente}, ${TURNOS[o.turno].toLowerCase()} del ${dia(o.fecha)}`);
      delete est.ofertas[id];
    }));
  }
  if (a === 'casilla' && gestor()) {
    if (!multi) return editar([[t.dataset.ag, t.dataset.f]]);
    const k = t.dataset.ag + '|' + t.dataset.f;
    marcadas.has(k) ? marcadas.delete(k) : marcadas.add(k);
    pintar();
  }
  if (a === 'quitardoc') {
    const d = estado.docs?.find(x => x.id === id);
    if (d) confirmar('¿Quitar este enlace?', `${d.nombre}. El archivo de Drive no se borra.`, () => guardar(est => { est.docs = (est.docs || []).filter(x => x.id !== id); }));
  }
  if (a === 'multi') { multi = !multi; marcadas.clear(); pintar(); }
  if (a === 'cambiar' && marcadas.size) editar([...marcadas].map(k => k.split('|')));
  if (a === 'ir') { vista = t.dataset.v; multi = false; marcadas.clear(); pintar(); scrollTo(0, 0); }
  if (a === 'quitarnota') { guardarNotas(misNotas().filter(n => n.id !== id)); pintar(); }
  if (a === 'quitaraviso') guardar(est => { est.avisos = (est.avisos || []).filter(n => n.id !== id); });
  if (a === 'mes') { mes = new Date(mes.getFullYear(), mes.getMonth() + Number(t.dataset.n), 1); pintar(); }
  if (a === 'elegir') confirmarEleccion(id);
  if (a === 'pasar') pasar(yo);
  if (a === 'saltar' && gestor()) {
    const quien = leToca();
    if (quien) confirmar(`¿Saltar el turno de ${quien}?`, 'Pasa a elegir el siguiente de la lista.', () => pasar(quien, true));
  }
  if (a === 'salir') cerrarSesion();
  if (a === 'clave') {
    const clave = prompt('Nueva contraseña (mínimo 6 caracteres):');
    if (clave) cambiarClave(clave).then(() => alert('Contraseña cambiada.'))
      .catch(err => alert(err.code === 'auth/requires-recent-login' ? 'Pulsa Salir, vuelve a entrar y repítelo.' : 'No se ha podido cambiar. Usa al menos 6 caracteres.'));
  }
  if (a === 'permiso') {
    const permiso = await Notification.requestPermission();
    ultimoAvisado = ''; pintar();
    if (permiso === 'granted') await activarAvisos?.();
  }
  if (a === 'avisar') {
    const quien = leToca(), n = await avisar(quien);
    alert(n > 0 ? `Aviso enviado a ${quien}.` : n === 0 ? `${quien} no tiene los avisos activados.` : 'No se ha podido enviar el aviso.');
  }
  if (a === 'reiniciar') {
    if (!t.dataset.seguro) { t.dataset.seguro = 1; t.textContent = 'Pulsa otra vez para borrar todo'; return; }
    guardar(est => { Object.assign(est, inicial(), { detalle:{}, log:[], volver:'' }); });
  }
  if (a === 'actualizar') navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {}).finally(() => location.reload());
  if (a === 'borrarlog' && gestor()) confirmar('¿Borrar el historial?', 'Se borran todos los movimientos apuntados hasta ahora. No cambia turnos, puntos ni cuadrante.', () => guardar(est => { est.log = []; }));
  if (a === 'primero') guardar(est => { est.turno = 0; est.pasadas = 0; est.volver = ''; anota(est, 'El reparto vuelve al primero'); });
  if (a === 'soltar') liberar(id);
  if (a === 'apuntado') guardar(est => { const o = est.ofertas?.[id]; if (!o?.agente) return false; o.apuntado = o.agente; });
  if (a === 'borrar') guardar(est => { delete est.ofertas[id]; est.pasadas = 0; anota(est, 'Turno borrado'); });
};

$('#vista').addEventListener('change', e => { if (e.target.name === 'anio') { anioSel = e.target.value; e.target.blur(); pintar(); } });
$('#vista').oninput = e => {
  if (e.target.id === 'buscar') {
    filtro = e.target.value;
    document.querySelectorAll('.doc').forEach(c => c.hidden = !c.dataset.n.includes(llano(filtro)));
    return;
  }
  const total = e.target.closest('#finales');
  if (e.target.name === 'mes' || e.target.name === 'vermes') return;
  if (total) { total.dataset.sucio = 1; return; }
};
// Recordar qué apartados están abiertos
$('#vista').addEventListener('toggle', e => { const id = e.target.dataset?.sec; if (id) e.target.open ? abiertas.add(id) : abiertas.delete(id); }, true);

$('#vista').onchange = async e => {
  if (e.target.name === 'vermes') { mesVisto = e.target.value; e.target.blur(); return pintar(); }
  if (e.target.name === 'mes' && e.target.closest('#finales')) {
    const frm = e.target.form;
    mesPuntos = e.target.value;
    $('#periodo').textContent = periodo(mesPuntos);
    const valores = estado.historico?.[mesPuntos] || estado.puntos;
    AGENTES.forEach(a => frm.elements[a].value = num2(valores[a] ?? 0));
    delete frm.dataset.sucio;
    return;
  }
  if (e.target.name === 'libre' && e.target.closest('#adjudicar')) {
    paraAdjudicar = e.target.value;
    e.target.form.elements.agente.innerHTML = opcionesAgente(estado.ofertas?.[paraAdjudicar]);
    return;
  }
  if (e.target.id !== 'excel' || !gestor()) return;
  const archivo = e.target.files[0];
  e.target.value = '';
  if (!archivo) return;
  try {
    const validos = [...MANDOS, ...AGENTES, ...FUERA];
    const { casillas, agentes, desde, hasta } = await leerExcel(archivo, validos);
    if (!confirm(`Cuadrante del ${dia(desde)} al ${dia(hasta)}, ${agentes} personas. ¿Importar?`)) return;
    document.activeElement.blur();
    await guardar(est => {
      est.cambios = { ...est.cambios, ...casillas };
      anota(est, `Cuadrante importado: del ${dia(desde)} al ${dia(hasta)}`);
    });
    alert('Cuadrante importado. Revísalo en la pestaña Cuadrante.');
  } catch (err) { console.error(err); alert('No se ha podido leer el Excel: ' + err.message); }
};

$('#vista').onsubmit = e => {
  e.preventDefault();
  const form = e.target, f = Object.fromEntries(new FormData(form));
  // Puntos finales: si hay un dato mal, no se borra lo escrito
  if (form.id === 'finales') return guardarFinales(form, f);
  document.activeElement.blur();
  delete form.dataset.sucio;
  form.reset();
  if (form.id === 'nueva') {
    const nuevo = 'o' + Date.now();
    guardar(est => {
      est.ofertas ||= {};
      est.ofertas[nuevo] = { fecha:f.fecha, turno:f.turno, agente:'' };
      est.pasadas = 0; anota(est, `Publicado turno de ${TURNOS[f.turno].toLowerCase()} del ${dia(f.fecha)}`);
    }).then(() => f.motivo?.trim() && guardarMotivo(nuevo, f.motivo.trim()));
  }
  if (form.id === 'adjudicar' && f.libre && f.agente) {
    const o = estado.ofertas[f.libre];
    const sinDescanso = descanso(estado, f.agente, o);
    confirmar(`¿Adjudicar a ${f.agente}?`, `Turno de ${TURNOS[o.turno].toLowerCase()} · ${dia(o.fecha)}${sinDescanso ? `. Atención: ${f.agente} no tendría descanso entre turnos. Acepta solo si el jefe lo ha autorizado expresamente.` : ''}`, () => adjudicar(f.libre, f.agente, !!sinDescanso));
  }
  if (form.id === 'orden') darTurno(f.agente);
  if (form.id === 'doc') {
    const nombre = f.nombre.trim(), url = f.url.trim();
    if (!nombre || !esDrive(url)) return alert('Pega un enlace de Google Drive (empieza por https://drive.google.com).');
    guardar(est => { est.docs = [...(est.docs || []), { id:'d' + Date.now(), nombre, url }]; anota(est, `Documentos: añadido ${nombre}`); });
  }
  if (form.id === 'nota') {
    const nota = { id:'p' + Date.now(), texto:f.texto.trim(), fecha:f.fecha || '' };
    if (!nota.texto) return;
    if (form.dataset.tipo === 'mia') { guardarNotas([...misNotas(), nota]); pintar(); }
    else { const aviso = { ...nota, de:JEFES[yo], para:f.para || '' }; guardar(est => { est.avisos = [...(est.avisos || []), aviso]; anota(est, `Aviso de ${aviso.de} para ${aviso.para || 'todos'}`); }); }
  }
};

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
conectar().catch(err => { console.error(err); $('#modo').textContent = 'Error de conexión'; });
