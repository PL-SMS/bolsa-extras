import { firebaseConfig, avisosURL } from './config.js';
import { leerExcel } from './importar.js';
import * as INF from './informes.js';

const EN_LINEA = !!firebaseConfig;
const DOMINIO = '@bolsa.local';
let cerrarSesion, cambiarClave;
// Avisos al móvil "Te toca elegir" (solo en la versión online)
let activarAvisos, avisar, estadoAvisos = '';

const AGENTES = ['A-9','A-12','A-14','A-15','A-19','A-20','A-21','A-22','A-24','A-27','A-28','A-29','A-30'];
const MANDOS = ['J-1','J-2','O-2','O-3'];
const GRUPO1 = ['A-9','A-14','A-15','A-21','A-24','A-28','A-29'];
const GRUPO2 = ['A-12','A-19','A-20','A-22','A-27','A-30'];
const VERSION = '6.83';
const FUERA = ['A-6']; // en el cuadrante, pero no en la bolsa
const AUSENCIAS = ['ND','BJ','HOS','V','AP','VANT','APANT','LD','CP','EX','PAT']; // art. 8: no se les convoca
const TURNOS = { TM:'Mañana', TT:'Tarde', TN:'Noche' };
// Servicios de especial consideración (Reglamento de servicios extraordinarios, art. 4.3): mes-día y turnos
const ESPECIALES = { '12-24':['TM','TT','TN'], '12-25':['TM','TT','TN'], '12-31':['TM','TT','TN'], '01-01':['TM','TT'], '01-05':['TT','TN'], '01-06':['TM','TT'] };
const especial = o => ESPECIALES[o.fecha.slice(5)]?.includes(o.turno) ? '<div class="especial">★ Especial consideración</div>' : '';
const CODIGOS = { M:'Mañana', T:'Tarde', N:'Noche', MT:'10 a 18 h', L:'Libre', V:'Vacaciones', AP:'Asuntos pr.', VANT:'Vac. antig.', APANT:'A.P. antig.', LD:'Libre Disp.', BJ:'Baja', PAT:'Paternidad', CP:'Compens.', HF:'Formación', EX:'Examen', HOS:'Hospital', OF:'Oficial' };
// Baja y paternidad salen con su código, sin motivo; el ingreso hospitalario nunca: solo "No disponible"
if (EN_LINEA) { delete CODIGOS.HOS; CODIGOS.ND = 'No disponible'; }
const PRIVADOS = ['HOS'];
// Los días por antigüedad se guardan sin punto (VANT, APANT) y se enseñan como en el cuadrante
const etq = c => c === 'VANT' ? 'V.ANT' : c === 'APANT' ? 'AP.ANT' : c;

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
// La cuenta 'inspector' es la de J-2; J-1 (Inspector Jefe) tiene la suya
const JEFES = { GESTOR:'Gestor', J1:'J-1', INSPECTOR:'J-2' };
const TRATO = { GESTOR:'Gestor', J1:'Inspector Jefe', INSPECTOR:'Inspector', 'O-2':'Oficial', 'O-3':'Oficial' };
// Oficiales: ven la app como un agente, pero no entran en el reparto (no tienen puntos). Sus extras salen del cuadrante
const OFICIALES = ['O-2','O-3'];
const LECTORES = [...OFICIALES, ...AGENTES]; // quienes reciben y firman como leído el tablón
const oficial = () => OFICIALES.includes(yo);
// Jefe accidental: un oficial, solo en los tramos que le han dado J-1 o J-2 (lo mismo comprueban las reglas)
const tramosDe = a => Object.values(dato('accidental')?.[a.replace('-', '').toLowerCase()] || {}).filter(x => x?.h > Date.now()).sort((x, y) => x.d - y.d);
const accidental = (a = yo) => OFICIALES.includes(a) && tramosDe(a).some(x => x.d <= Date.now());
const manda = () => gestor() || accidental(); // lleva la bolsa hoy
const firma = () => JEFES[yo] || yo; // con qué indicativo firma post-it y citaciones
const autor = () => accidental() ? `${yo} (jefe accidental)` : 'Inspector';
// Un post-it lo leen todos menos quien lo pone
const lectoresDe = n => LECTORES.filter(a => a !== n.de);
const miCodigo = () => gestor() ? JEFES[yo] : yo; // J-1, J-2, O-2 o A-24
if (EN_LINEA) delete JEFES.GESTOR; // online solo gestionan J-1 y J-2
const gestor = () => yo in JEFES;
const puedeCuadrante = () => gestor() && yo !== 'J1'; // J-1 gestiona todo, pero el cuadrante solo lo consulta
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
// Enero a noviembre de 2026 es histórico de consulta (nodo aparte): no genera importes, puntos ni avisos
const enHistorico = f => f >= '2026-01-01' && f < '2026-12-01';
// Quien cambió de número en 2026: hasta la víspera del cambio está en el cuadrante con el anterior y cobra como tal
const CAMBIOS = { 'O-3':{ antes:'A-18', desde:'2026-05-19' } };
const comoEra = (a, fecha) => CAMBIOS[a] && fecha < CAMBIOS[a].desde ? CAMBIOS[a].antes : a;
let histOrigen = null, histUnido = {};
function historicoUnido() {
  const h = dato('hist2026');
  if (h === histOrigen) return histUnido;
  histOrigen = h; histUnido = { ...(h || {}) };
  for (const [a, c] of Object.entries(CAMBIOS)) for (const [k, v] of Object.entries(h || {})) {
    const [quien, fecha] = k.split('_');
    if (quien === c.antes && fecha < c.desde) histUnido[a + '_' + fecha] = v;
  }
  return histUnido;
}
// V y AP son solo de los inspectores: en oficiales y agentes, las dos cuentan como LD (Libre Disposición)
const esInspector = a => a[0] === 'J';
const tipoDe = (a, c) => !esInspector(a) && (c === 'V' || c === 'AP') ? 'LD' : c;
function casilla(a, fecha, e = estado) {
  if (enHistorico(fecha)) {
    const puesta = e.cambios?.[a + '_' + fecha], h = (puesta?.perm ? puesta : null) || historicoUnido()[a + '_' + fecha] || puesta || {};
    return { c:tipoDe(a, h.c || 'L'), c2:h.c2 || '', h:'', x:h.x || '', manual:h.x || '', ofertas:[] };
  }
  const m = e.cambios?.[a + '_' + fecha] || {};
  const ofertas = Object.entries(e.ofertas || {}).filter(([, o]) => o.agente === a && o.fecha === fecha);
  const manual = m.x || '';
  const x = [...'MTN'].filter(l => manual.includes(l) || ofertas.some(([, o]) => o.turno[1] === l)).join('');
  return { c: tipoDe(a, m.c || base(a, fecha)), c2: m.c2 || '', h: m.h || '', x, manual, ofertas };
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
const porque = id => manda() && motivoDe(id) ? `<div class="mu">Motivo: ${esc(motivoDe(id))}</div>` : '';
const guardarMotivo = (id, texto) => EN_LINEA ? escribirMotivo(id, texto) : guardar(e => { (e.motivos ||= {})[id] = texto; });
let escribirMotivo = () => {};
const POS = { TM:1, TT:2, TN:3 };
const lista = () => Object.entries(estado.ofertas || {}).sort((a, b) => a[1].fecha.localeCompare(b[1].fecha) || POS[a[1].turno] - POS[b[1].turno]);
// Un turno cogido sale de Pendientes al terminar (06-14, 14-22, 22-06); uno libre, además, al cambiar de día
const pasado = o => EN_LINEA && (acabado(o.fecha, o.turno, true) || (!o.agente && o.fecha < iso(new Date())));
// Los turnos ya pasados no salen en las listas; se conservan guardados y en el cuadrante
const vigentes = () => lista().filter(([, o]) => !pasado(o));
const libres = () => vigentes().filter(([, o]) => !o.agente);
// Los turnos de mandos van al cuadrante y al aviso del Drive, pero no salen en Turnos ni en el WhatsApp
const deMando = o => MANDOS.includes(o.agente);
const enTurnos = () => vigentes().filter(([, o]) => !deMando(o));
// Con 0 puntos no se entra en el turno: la rotación lo salta sola (si todos están a 0, no se salta a nadie)
const sinPuntos = (e, a) => !(e.puntos[a] > 0) && AGENTES.some(b => e.puntos[b] > 0);
const activos = e => AGENTES.filter(a => !sinPuntos(e, a)).length;
function elige(e) {
  const orden = ordenar(e.puntos, e.detalle), n = orden.length;
  for (let i = 0; i < n; i++) { const a = orden[(e.turno + i) % n]; if (!sinPuntos(e, a)) return a; }
  return orden[e.turno % n];
}
const abierta = () => libres().length > 0 && estado.pasadas < activos(estado);
const leToca = () => abierta() ? elige(estado) : '';
const dia = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'short' });

// ---------- Por qué un agente no puede coger un turno ('' si puede) ----------
const MOTIVOS = { ND:'no estás disponible', V:'estás de vacaciones', AP:'tienes un asunto propio', VANT:'estás de vacaciones por antigüedad', APANT:'tienes un asunto propio por antigüedad', LD:'tienes un día de libre disposición', BJ:'estás de baja', PAT:'estás de permiso de paternidad', CP:'estás de compensación', HF:'tienes formación', EX:'tienes un examen', HOS:'estás en hospital', OF:'tienes servicio oficial' };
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
const REPARTO = ['ofertas','turno','pasadas','volver','log','desde'];
// Fuera de «bolsa»: cada rama tiene sus propios permisos de lectura
const extra = { tarifas:null, precios:null, conceptos:{}, drive:null, revision:undefined, anulados:undefined, cierres:undefined, citaciones:{}, leidos:{}, aviso:null, accidental:{}, solicitudes:{}, hist2026:{}, titulos:{}, sugerencias:{}, permisos:{}, vestuario:{} };
const dato = k => EN_LINEA ? extra[k] : estado?.[k];
const clave = a => a.replace('-', '').toLowerCase();
// Nombre de la cuenta: la de J-2 es «inspector»
const cuenta = a => a === 'J-2' ? 'inspector' : clave(a);
let avisosDirectos = null, avisarCorregido = null, avisarCitacion = null, avisarNota = null, avisarTurno = null, probarAviso = null;
let ponerDato = (ruta, valor) => guardar(e => {
  const partes = ruta.split('/');
  if (partes[0] === 'privado') { e.precios = valor; return; }
  const ultima = partes.pop();
  let o = e;
  partes.forEach(k => o = o[k] ||= {});
  if (valor === null) delete o[ultima]; else o[ultima] = valor;
});

function pantallaAcceso(entrar) {
  estado = null;
  $('#previa')?.open && $('#previa').close();
  navigator.clearAppBadge?.().catch(() => {});
  document.body.classList.add('sin-sesion');
  $('#hoja').open && $('#hoja').close();
  const quienes = [...[...AGENTES, ...OFICIALES].map(a => [a.replace('-', '').toLowerCase(), a]), ...Object.entries(JEFES).map(([k, t]) => [k.toLowerCase(), t])];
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
    let dejar = null, dejarMotivos = null, dejarExtra = [], dejarAcc = null, conAcc = false, usuarioN = '';
    ponerDato = (ruta, valor) => db.set(db.ref(base_, ruta), valor)
      .catch(() => alert('No se ha podido guardar. Falta actualizar las reglas en Firebase.'));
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
          body:JSON.stringify({ para:cuenta(quien) }) });
        return r.ok ? (await r.json()).enviados : -1;
      } catch (err) { console.error(err); return -1; }
    };
    // Marca sin nombres: así el móvil distingue «te toca elegir» de cualquier otro aviso
    avisarTurno = async quien => {
      await db.set(db.ref(base_, 'aviso/turno'), Date.now()).catch(err => console.error(err));
      return avisar(quien);
    };
    enviarSug = async (id, o) => {
      try { await db.set(db.ref(base_, 'sugerencias/' + id), o); } catch (err) { console.error(err); return false; }
      await db.set(db.ref(base_, 'aviso/sugerencia'), Date.now()).catch(err => console.error(err));
      avisar(SOPORTE);
      return true;
    };
    avisarCorregido = async a => {
      const moviles = Object.keys((await db.get(db.ref(base_, 'subs/' + cuenta(a)))).val() || {});
      for (const id of moviles) await ponerDato('aviso/corregido/' + id, Date.now());
      return moviles.length ? avisar(a) : 0;
    };
    avisarCitacion = async a => {
      const moviles = Object.keys((await db.get(db.ref(base_, 'subs/' + clave(a)))).val() || {});
      for (const id of moviles) await ponerDato('aviso/citacion/' + id, Date.now());
      return moviles.length ? avisar(a) : 0;
    };
    avisarNota = async lista => {
      for (const a of lista) {
        try {
          const moviles = Object.keys((await db.get(db.ref(base_, 'subs/' + clave(a)))).val() || {});
          if (!moviles.length) continue;
          for (const id of moviles) await ponerDato('aviso/nota/' + id, Date.now());
          await avisar(a);
        } catch (err) { console.error(err); }
      }
    };
    probarAviso = async () => {
      await (await caches.open('avisos-rol')).put('./prueba', new Response(String(Date.now())));
      return avisar(yo);
    };
    cerrarSesion = async () => {
      try { if (suscripcion) await db.remove(db.ref(base_, suscripcion)); } catch (err) { console.error(err); }
      suscripcion = ''; estadoAvisos = '';
      await au.signOut(auth);
    };
    cambiarClave = clave => au.updatePassword(auth.currentUser, clave);
    const soltar_ = () => {
      dejarMotivos?.(); dejarMotivos = null; motivos = {};
      dejarExtra.forEach(f => f()); dejarExtra = [];
      Object.assign(extra, { tarifas:null, precios:null, conceptos:{}, drive:null, revision:undefined, anulados:undefined, cierres:undefined, citaciones:{}, leidos:{}, solicitudes:{}, hist2026:{}, titulos:{}, sugerencias:{}, permisos:{}, vestuario:{}, leidosListo:false });
    };
    // Lo que se puede leer depende de quién entra; un oficial gana y pierde permisos según sus días de mando
    const suscribir = () => {
      soltar_();
      const n = usuarioN;
      conAcc = accidental();
      const jefe = gestor() || conAcc;
      if (jefe) dejarMotivos = db.onValue(db.ref(base_, 'privado/motivos'), s => { motivos = s.val() || {}; if (estado) pintar(); }, () => {});
      const oir = (ruta, poner) => dejarExtra.push(db.onValue(db.ref(base_, ruta), s => { poner(s.val()); if (estado) pintar(); }, () => {}));
      oir('tarifas', v => extra.tarifas = v);
      oir('hist2026', v => extra.hist2026 = v || {});
      // Permisos: la Jefatura los lee enteros; cada uno, solo los suyos
      if (gestor()) oir('permisos', v => extra.permisos = v || {});
      else for (const anio of new Set([2026, 2027, Number(anioDePermiso(new Date())), Number(anioDePermiso(new Date())) + 1])) oir(`permisos/${anio}/${n}`, v => (extra.permisos[anio] ||= {})[n] = v);
      // Títulos de formación pendientes: la Jefatura ve todos; cada uno, los suyos
      if (gestor()) oir('titulos', v => extra.titulos = v || {});
      else oir(`titulos/${n}`, v => (extra.titulos ||= {})[n] = v || {});
      if (n === clave(SOPORTE)) oir('sugerencias', v => extra.sugerencias = v || {});
      if (vestVe()) oir('vestuario', v => extra.vestuario = v || {});
      oir('leidos', v => { extra.leidos = v || {}; extra.leidosListo = true; });
      if (jefe) {
        oir('privado/precios', v => extra.precios = v);
        oir('conceptos', v => extra.conceptos = v || {});
        oir('drive', v => extra.drive = v);
        oir('revision', v => extra.revision = v || {});
        oir('anulados', v => extra.anulados = v || {});
        oir('cierres', v => extra.cierres = v || {});
        oir('citaciones', v => extra.citaciones = v || {});
        oir('solicitudes', v => extra.solicitudes = v || {});
      } else {
        oir('anulados/' + n, v => extra.anulados = { [n]:v || {} });
        oir('cierres/' + n, v => extra.cierres = { [n]:v || {} });
        oir('conceptos/' + n, v => extra.conceptos = { [n]:v || {} });
        oir('revision/' + n, v => extra.revision = { [n]:v || {} });
        // El oficial manda citaciones siempre y solo lee el precio de su categoría
        if (n[0] === 'o') { oir('citaciones', v => extra.citaciones = v || {}); oir('privado/precios/O', v => extra.precios = { O:v }); }
        else oir('citaciones/' + n, v => extra.citaciones = { [n]:v || {} });
        oir('solicitudes/' + n, v => extra.solicitudes = { [n]:v || {} });
      }
    };
    // Empieza o termina el mando sin cerrar la app
    const revisarMando = () => { if (usuarioN && accidental() !== conAcc) { suscribir(); if (estado) pintar(); } };
    setInterval(revisarMando, 30000);
    setInterval(felicitar, 15000); // por si la app está abierta al dar las doce
    // Un oficial sin mando solo puede escribir los post-it, no el resto
    avisosDirectos = cambio => db.runTransaction(db.ref(base_, 'bolsa/avisos'), v => JSON.parse(JSON.stringify(cambio(Object.values(v || {}))))).catch(fallo);
    au.onAuthStateChanged(auth, async user => {
      dejar?.(); dejar = null; dejarAcc?.(); dejarAcc = null; soltar_(); extra.accidental = {}; usuarioN = ''; conAcc = false;
      if (!user) { $('#modo').textContent = 'Sin sesión'; return pantallaAcceso((c, p) => au.signInWithEmailAndPassword(auth, c, p)); }
      const n = user.email.split('@')[0];
      yo = ['gestor', 'inspector', 'j1'].includes(n) ? n.toUpperCase() : (n[0] === 'o' ? 'O-' : 'A-') + n.slice(1);
      ultimoAvisado = ''; vista = 'inicio'; multi = false; marcadas.clear();
      document.body.classList.remove('sin-sesion');
      try {
        if (puedeCuadrante()) await db.runTransaction(raiz, actual => actual || { puntos:inicial().puntos, reparto:{ turno:0, pasadas:0 } });
      } catch (err) { console.error(err); }
      dejar = db.onValue(raiz, s => { estado = completar(s.val()); pintar(); },
        () => { $('#modo').textContent = 'Sin permiso: revisa las reglas'; });
      usuarioN = n;
      suscribir();
      dejarAcc = db.onValue(db.ref(base_, 'accidental'), s => { extra.accidental = s.val() || {}; revisarMando(); if (estado) pintar(); }, () => {});
      $('#modo').textContent = 'Online · sincronizado';
      if ('Notification' in window && Notification.permission === 'granted') activarAvisos();
    });
    // Transacción: dos móviles no pueden quedarse el mismo turno.
    // El gestor escribe en todo; un agente solo en el reparto (lo imponen las reglas).
    const aQuien = e => {
      if (e.parada) return '';
      const hoy = iso(new Date());
      const quedan = Object.values(e.ofertas || {}).some(o => !o.agente && o.fecha >= hoy);
      return quedan && e.pasadas < activos(e) ? elige(e) : '';
    };
    // A quién le toca, esté o no parada la elección (para contar sus 24 horas)
    const sigue = e => aQuien({ ...e, parada:0 });
    // J-1 no puede escribir el cuadrante (lo impiden las reglas): guarda el reparto y, aparte, cada dato que haya cambiado
    const APARTE = ['puntos','detalle','historico','avisos','docs','parada'];
    const escribirSinCuadrante = async cambio => {
      const previo = structuredClone(estado);
      let nuevo;
      try {
        const r = await db.runTransaction(reparto, actual => {
          if (!actual) return actual;
          const e = { ...structuredClone(previo), ofertas:{}, log:[], volver:'', ...actual };
          const antes = sigue(e);
          if (cambio(e) === false) return;
          if (sigue(e) !== antes) e.desde = Date.now();
          nuevo = e;
          return JSON.parse(JSON.stringify(Object.fromEntries(REPARTO.map(k => [k, e[k]]))));
        });
        if (!r.committed || !nuevo) return r;
        const resto = Object.fromEntries(APARTE.filter(k => JSON.stringify(nuevo[k] || null) !== JSON.stringify(previo[k] || null))
          .map(k => [k, JSON.parse(JSON.stringify(nuevo[k] || null))]));
        if (Object.keys(resto).length) await db.update(raiz, resto);
        return r;
      } catch (err) { fallo(err); }
    };
    const escribirCambio = cambio => yo === 'J1' || accidental() ? escribirSinCuadrante(cambio) : gestor()
      ? db.runTransaction(raiz, v0 => {
          if (!v0) return v0;
          const e = completar(v0), antes = sigue(e);
          if (cambio(e) === false) return;
          if (sigue(e) !== antes) e.desde = Date.now();
          const { puntos, detalle, historico, cambios, avisos, docs, parada, ofertas, turno, pasadas, volver, log, desde } = e;
          return JSON.parse(JSON.stringify({ puntos, detalle, historico, cambios, avisos, docs, parada:parada || null, reparto:{ ofertas, turno, pasadas, volver, log, desde } }));
        }).catch(fallo)
      : db.runTransaction(reparto, r => {
          if (!r) return r;
          const e = { ...structuredClone(estado), ofertas:{}, log:[], volver:'', ...r };
          const antes = sigue(e);
          if (cambio(e) === false) return;
          if (sigue(e) !== antes) e.desde = Date.now();
          return JSON.parse(JSON.stringify(Object.fromEntries(REPARTO.map(k => [k, e[k]]))));
        }).catch(fallo);
    guardar = async cambio => {
      const antes = aQuien(estado);
      const r = await escribirCambio(cambio);
      if (!r?.committed) return r;
      const v = r.snapshot.val();
      const despues = aQuien(puedeCuadrante() ? completar(v) : { ...estado, ...v, ofertas:v?.ofertas || {} });
      if (despues && despues !== antes && despues !== yo) avisarTurno(despues);
      return r;
    };
  } else {
    estado = JSON.parse(leer('estado2') || 'null') || inicial();
    const canal = 'BroadcastChannel' in window ? new BroadcastChannel('bolsa') : null;
    if (canal) canal.onmessage = e => { estado = e.data; pintar(); };
    guardar = async cambio => {
      const copia = structuredClone(estado);
      const antes = leToca();
      if (cambio(copia) === false) return;
      estado = copia; if (leToca() !== antes) estado.desde = Date.now(); escribir('estado2', JSON.stringify(estado)); canal?.postMessage(estado); pintar();
    };
    $('#modo').textContent = 'Demo · datos inventados';
    pintar();
  }
}

// ---------- Acciones ----------
// Si alguien está repitiendo porque le liberaron un turno, después se sigue por donde iba la ronda
function avanzar(e) {
  if (e.volver) { e.turno = ordenar(e.puntos, e.detalle).indexOf(e.volver); e.volver = ''; }
  else e.turno = (ordenar(e.puntos, e.detalle).indexOf(elige(e)) + 1) % AGENTES.length;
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
    if (AGENTES.includes(quien) && !sinPuntos(e, quien) && elige(e) !== quien) {
      e.volver = e.volver || elige(e);
      e.turno = orden.indexOf(quien);
      if (e.volver === quien) e.volver = '';
    }
    anota(e, `Turno liberado: vuelve a elegir ${quien}`);
  }));
}
// Da un turno publicado (id) o uno de libre elección (libre = { fecha, turno }) a un agente o a un mando
const adjudicar = (id, quien, autorizado, libre) => guardar(e => {
  if (libre) (e.ofertas ||= {})[id] = { fecha:libre.fecha, turno:libre.turno, agente:'', libre:1 };
  const o = e.ofertas?.[id];
  if (!o || o.agente || motivo(e, quien, o, autorizado)) return false;
  const sinDescanso = descanso(e, quien, o);
  o.agente = quien;
  // Un mando no está en la rueda: ni mueve el turno de elegir ni el icono de WhatsApp
  if (!MANDOS.includes(quien)) { o.cuando = Date.now(); e.pasadas = 0; if (elige(e) === quien) avanzar(e); }
  anota(e, `${autor()} adjudica a ${quien} ${TURNOS[o.turno].toLowerCase()} del ${dia(o.fecha)}${sinDescanso ? ' (sin descanso, con autorización)' : ''}`);
});
// Deshacer una adjudicación: el de libre elección se borra; el publicado vuelve a quedar libre
function desasignar(e, id) {
  const o = e.ofertas?.[id];
  if (!o) return false;
  if (o.libre) delete e.ofertas[id]; else { o.agente = ''; o.apuntado = ''; o.cuando = 0; }
  e.pasadas = 0;
}
function quitarDeMando(id) {
  const o = estado.ofertas?.[id];
  if (!o?.agente) return;
  confirmar(`¿Quitar el turno a ${o.agente}?`, `Turno de ${TURNOS[o.turno].toLowerCase()} · ${dia(o.fecha)}.${o.libre ? '' : ' Vuelve a salir como libre en Turnos.'}${yaApuntado(o) ? ' Ojo: ya está apuntado, quítalo también del Excel del Drive.' : ''}`, () => guardar(e => {
    const x = e.ofertas?.[id];
    if (!x?.agente) return false;
    anota(e, `Turno quitado a ${x.agente}: ${TURNOS[x.turno].toLowerCase()} del ${dia(x.fecha)}`);
    return desasignar(e, id);
  }));
}
const darTurno = quien => guardar(e => {
  e.turno = ordenar(e.puntos, e.detalle).indexOf(quien); e.pasadas = 0; e.volver = '';
  anota(e, `${autor()}: ahora elige ${quien}`);
});
function confirmar(titulo, detalle, alAceptar, si = 'Aceptar', clase = 'pri') {
  const h = $('#hoja');
  h.innerHTML = `<form method="dialog"><p><b>${esc(titulo)}</b></p><p>${esc(detalle)}</p>
  <div class="botones"><button type="button" data-h="cancelar">Cancelar</button><button type="button" class="${clase}" data-h="aceptar">${esc(si)}</button></div></form>`;
  h.onclick = ev => {
    const q = ev.target.closest('[data-h]')?.dataset.h;
    if (ev.target !== h && !q) return;
    h.close();
    if (q === 'aceptar') alAceptar();
  };
  h.showModal();
}

// Como confirmar(), pero pide un motivo por escrito
function pedirMotivo(titulo, detalle, alAceptar, si = 'Aceptar', texto = '') {
  const h = $('#hoja');
  h.innerHTML = `<form method="dialog"><p><b>${esc(titulo)}</b></p><p>${esc(detalle)}</p><label class="campo ancho"><span>Motivo</span><textarea name="motivo" rows="2" maxlength="150">${esc(texto)}</textarea></label><p class="error" role="alert"></p>
  <div class="botones"><button type="button" data-h="cancelar">Cancelar</button><button type="button" class="mal" data-h="aceptar">${esc(si)}</button></div></form>`;
  h.onclick = ev => {
    const q = ev.target.closest('[data-h]')?.dataset.h;
    if (ev.target !== h && !q) return;
    const motivo = h.querySelector('textarea').value.trim();
    if (q === 'aceptar' && !motivo) return void (h.querySelector('.error').textContent = 'Escribe el motivo.');
    h.close();
    if (q === 'aceptar') alAceptar(motivo);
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
  if (e.parada || !o || o.agente || pasado(o) || elige(e) !== yo) return false;
  if (motivo(e, yo, o)) return false;
  o.agente = yo; o.cuando = Date.now(); e.pasadas = 0; avanzar(e);
  anota(e, `${yo} coge ${TURNOS[o.turno].toLowerCase()} del ${dia(o.fecha)}`);
});
const elegir = async id => { const r = await elegirTurno(id); if (r?.committed) avisar?.('inspector'); };

const pasar = (quien, saltado) => guardar(e => {
  if (e.parada && !saltado) return false;
  if (elige(e) !== quien) return false;
  e.pasadas++; avanzar(e);
  anota(e, saltado ? `${autor()} salta el turno de ${quien}` : `${quien} pasa turno`);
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
function postits(notas, borrar, tablon) {
  if (!notas.length) return '';
  return '<div class="corcho">' + [...notas].sort((a, b) => (a.fecha || '9').localeCompare(b.fecha || '9')).map(n => `<div class="postit">${n.de ? `<small>${esc(n.de)} · ${gestor() ? (n.para ? 'para ' + esc(n.para) : 'para todos') : (n.para ? 'solo para ti' : 'para todos')}</small>` : ''}${n.fecha ? `<b>${esc(dia(n.fecha))}</b>` : ''}<p>${esc(n.texto)}</p>${tablon ? pieNota(n) : ''}${borrar ? `<button data-a="${borrar}" data-id="${esc(n.id)}" aria-label="Borrar nota">✕</button>` : ''}</div>`).join('') + '</div>';
}
// Acuse de lectura del tablón: el agente marca «Leído» y la nota sigue hasta que un mando la quita
const leidosDe = id => dato('leidos')?.[id] || {};
const momento = t => new Date(t).toLocaleString('es-ES', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }).replace(',', '');
function estadoNota(n) {
  const l = leidosDe(n.id);
  if (n.para) return l[clave(n.para)] ? `✓ Leído por ${esc(n.para)} · ${momento(l[clave(n.para)])}` : `Sin leer por ${esc(n.para)}`;
  const faltan = lectoresDe(n).filter(a => !l[clave(a)]);
  return faltan.length ? `Leído ${lectoresDe(n).length - faltan.length} de ${lectoresDe(n).length} · faltan ${faltan.length <= 4 ? faltan.map(a => a.replace('-', '\u2011')).join(', ') : faltan.length}` : '✓ Leído por todos';
}
function pieNota(n) {
  const id = esc(n.id);
  if (manda() || n.de === yo) return `<div class="es">${estadoNota(n)}</div><div class="bt"><button type="button" data-a="quitaraviso" data-id="${id}">✓ Quitar</button><button type="button" data-a="editaraviso" data-id="${id}">✎ Modificar</button></div>`;
  return leidosDe(n.id)[clave(yo)] ? '<div class="es">✓ Leído</div>' : `<div class="bt"><button type="button" data-a="leido" data-id="${id}">✓ Leído</button></div>`;
}
function marcarLeido(id) {
  const n = (estado.avisos || []).find(x => x.id === id);
  if (!n) return;
  const completo = n.para || lectoresDe(n).every(a => a === yo || leidosDe(id)[clave(a)]);
  ponerDato(`leidos/${id}/${clave(yo)}`, Date.now());
  // Aviso a quien la puso; si es para todos, solo cuando la ha leído el último
  if (EN_LINEA && completo) {
    const jefe = cuenta(n.de || 'J-2');
    ponerDato(`aviso/leido/${jefe}`, Date.now());
    avisar(jefe);
  }
}
function editarAviso(id) {
  const n = (estado.avisos || []).find(x => x.id === id);
  if (!n) return;
  const campo = (t, x) => `<label class="campo"><span>${t}</span>${x}</label>`;
  ventana(`<p><b>Modificar el post-it</b></p>`
    + campo('Texto', `<textarea id="ntexto" rows="3" maxlength="200">${esc(n.texto)}</textarea>`)
    + campo('Para quién', `<select id="npara"><option value="">Todos</option>${LECTORES.map(a => `<option ${a === n.para ? 'selected' : ''}>${a}</option>`).join('')}</select>`)
    + campo('Día (opcional)', `<input type="date" id="nfecha" value="${n.fecha || ''}">`)
    + '<p class="mu">Al guardar vuelve a salir como sin leer.</p><div class="botones"><button type="button" data-h="cerrar">Cancelar</button><button type="button" class="pri" id="nguardar">Guardar</button></div>');
  $('#nguardar').onclick = () => {
    const texto = $('#ntexto').value.trim(), para = $('#npara').value, fecha = $('#nfecha').value;
    if (!texto) return alert('Escribe el texto.');
    $('#hoja').close();
    if (texto === n.texto && para === (n.para || '') && fecha === (n.fecha || '')) return;
    publicarNota({ id:'p' + Date.now(), texto, fecha, para, de:firma() }, id);
  };
}
async function publicarNota(nota, sustituye) {
  const poner = lista_ => [...lista_.filter(n => n.id !== sustituye), nota];
  const r = avisosDirectos && oficial() && !accidental() ? await avisosDirectos(poner) : await guardar(est => {
    est.avisos = poner(est.avisos || []);
    anota(est, `Aviso de ${nota.de} para ${nota.para || 'todos'}${sustituye ? ' (modificado)' : ''}`);
  });
  if (sustituye) ponerDato(`leidos/${sustituye}`, null);
  if (avisarNota && r?.committed !== false) avisarNota(nota.para ? [nota.para] : lectoresDe(nota));
}
const formNota = (tipo, pista) => `<form id="nota" class="entra" data-tipo="${tipo}"><textarea name="texto" rows="1" maxlength="200" required placeholder="${pista}" aria-label="${pista}"></textarea>${tipo === 'aviso' ? `<label class="campo"><span>Para quién</span><select name="para"><option value="">Todos</option>${LECTORES.map(a => `<option>${a}</option>`).join('')}</select></label>` : ''}<label class="campo"><span>Día (opcional)</span><input type="date" name="fecha"></label><button class="btn2 pri">${tipo === 'aviso' ? 'Publicar' : 'Guardar'}</button></form>`;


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
      const c = PRIVADOS.includes(k.c) ? 'ND' : k.c, t = c === 'L' ? '–' : c === 'MT' ? 'M/T' : k.c2 ? c + '/' + k.c2 : etq(c);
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
    const hoy = iso(new Date()), toca = leToca(), jefe = gestor(), parada = !!estado.parada;
    const fecha = mayus(new Date().toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' }));
    const tarjeta = (i, n, t, v) => `<button class="box" data-a="ir" data-v="${v}">${ico(i)}<span><b>${n}</b><small>${t}</small></span></button>`;
    let tarjetas, extra = '';
    if (oficial()) {
      const k = casilla(yo, hoy), mesHoy = hoy.slice(0, 7), ant = respuestaDe(yo, mesAnterior());
      tarjetas = tarjeta('cal', k.c === 'L' ? 'Libre' : (CODIGOS[k.c] || 'No disponible') + (k.c2 ? ' y ' + CODIGOS[k.c2].toLowerCase() : ''), 'Tu turno de hoy', 'cuadrante')
        + tarjeta('star', hechosDe(yo, mesHoy).length, 'Extras este mes', 'turnos')
        + tarjeta('chk', ant?.ok === true ? '✓ Hecho' : ant?.ok === false ? 'Error' : 'Día 5', 'Visto bueno', 'turnos')
        + tarjeta('list', hechosDe(yo, hoy.slice(0, 4)).length + extrasHistoricos(yo).filter(t => t.fecha.startsWith(hoy.slice(0, 4))).length, `Extras en ${hoy.slice(0, 4)}`, 'turnos');
      // El próximo extra que consta en el cuadrante y aún no ha terminado
      const sig = misExtras(yo).filter(t => !acabado(t.fecha, t.turno, true)).sort((x, y) => x.fecha.localeCompare(y.fecha) || POS[x.turno] - POS[y.turno])[0];
      const d = sig && new Date(sig.fecha + 'T12:00');
      extra = `<h6>TU PRÓXIMO EXTRA</h6>${caja(sig
        ? `<div class="r"><div class="fecha"><b>${d.getDate()}</b><small>${d.toLocaleDateString('es-ES', { month:'short' }).replace('.', '')}</small></div><div class="t"><b>${TURNOS[sig.turno]} · ${HORAS[sig.turno]}</b><small>${mayus(d.toLocaleDateString('es-ES', { weekday:'long' }))}</small></div><span class="pill ok">✓ Asignado</span></div>`
        : `<div class="r">${ico('cal')}<div class="t"><b>Ninguno asignado</b><small>Cuando conste en el cuadrante saldrá aquí</small></div></div>`)}`;
    } else if (jefe) {
      const fuera = [...MANDOS, ...AGENTES, ...FUERA].filter(a => AUSENCIAS.includes(casilla(a, hoy).c)).length;
      tarjetas = tarjeta('list', libres().length, 'Turnos libres', 'turnos') + tarjeta('chk', enTurnos().filter(([, o]) => o.agente).length, 'Cubiertos', 'turnos')
        + tarjeta('star', toca || '—', 'Elige ahora', 'turnos') + tarjeta('user', fuera, 'Ausentes hoy', 'cuadrante');
    } else {
      const k = casilla(yo, hoy), puesto = ordenar(estado.puntos, estado.detalle).indexOf(yo) + 1;
      tarjetas = tarjeta('cal', k.c === 'L' ? 'Libre' : (CODIGOS[k.c] || 'No disponible') + (k.c2 ? ' y ' + CODIGOS[k.c2].toLowerCase() : ''), 'Tu turno de hoy', 'cuadrante')
        + tarjeta('star', `${puesto}º`, 'Tu puesto', 'clasif') + tarjeta('chk', num2(estado.puntos[yo]), 'Tus puntos', 'clasif') + tarjeta('list', libres().length, 'Turnos libres', 'turnos');
      const mio = vigentes().find(([, o]) => o.agente === yo);
      const d = mio && new Date(mio[1].fecha + 'T12:00');
      extra = `<h6>TU PRÓXIMO EXTRA</h6>${caja(mio
        ? `<div class="r"><div class="fecha"><b>${d.getDate()}</b><small>${d.toLocaleDateString('es-ES', { month:'short' }).replace('.', '')}</small></div><div class="t"><b>${TURNOS[mio[1].turno]} · ${HORAS[mio[1].turno]}</b><small>${mayus(d.toLocaleDateString('es-ES', { weekday:'long' }))}</small></div><span class="pill ok">✓ Tuyo</span></div>`
        : `<div class="r">${ico('cal')}<div class="t"><b>Ninguno cogido</b><small>Cuando elijas un turno saldrá aquí</small></div></div>`)}`;
    }
    const cabeza = parada ? ['rojo', 'Elección parada', 'De momento no se puede elegir']
      : toca === yo ? ['ok', 'Te toca elegir', `${libres().length} libres${plazo() ? ` · plazo ${plazo()}` : ''}`]
      : toca ? ['ok', `Ahora elige ${toca}`, `Reparto en marcha · ${libres().length} ${libres().length === 1 ? 'turno libre' : 'turnos libres'}`] : ['gris', 'Reparto cerrado', 'No hay turnos por elegir'];
    const avisos = postits((estado.avisos || []).filter(n => manda() || !n.para || n.para === yo || n.de === yo), '', true);
    return `<div class="box"><div class="hero">${divisaDe(yo)}<div><h2>Hola, ${TRATO[yo] || yo}</h2><small>${esc(fecha)}</small></div></div><div class="cita">«${FRASES[new Date().getDate() - 1]}»</div></div>
      ${jefe ? '' : misCitaciones() + semana()}
      ${oficial() ? '' : `<div class="box ${toca === yo && !parada ? 'tuyo' : ''}"><div class="r"><div class="t grande_"><b><span class="luz ${cabeza[0]}"></span>${cabeza[1]}</b><small>${cabeza[2]}</small></div><button class="btn2 pri" data-a="ir" data-v="${jefe ? 'gestion' : 'turnos'}">${jefe ? 'Gestionar' : toca === yo && !parada ? 'Elegir' : 'Ver turnos'}</button></div></div>`}
      <div class="g2">${tarjetas}</div>${extra}
      <h6>TABLÓN DE AVISOS</h6>${caja((avisos || '<div class="r"><p class="mu">No hay avisos.</p></div>') + (jefe || oficial() ? formNota('aviso', 'Escribe el aviso') : ''))}
      ${jefe ? '' : `<h6>MI AGENDA</h6>${caja(postits(misNotas(), 'quitarnota') + formNota('mia', 'Escribe tu nota'))}<p class="mu">La agenda solo se guarda en este móvil. No escribas datos de terceros.</p>`}${documentacion()}`;
  },
  turnos() {
    const toca = leToca(), parada = !!estado.parada;
    const pestanas = `<div class="subp">${[['pend', 'Pendientes'], ['hechos', 'Realizados']].map(([k, n]) => `<button data-a="sub" data-sub="${k}" class="${subturnos === k ? 'activo' : ''}" aria-pressed="${subturnos === k}">${n}</button>`).join('')}</div>`;
    if (subturnos === 'hechos') return pestanas + vistaHechos() + (TODOS().includes(miCodigo()) ? formSolicitud() : '');
    let h = pestanas;
    const cabeza = parada ? ['rojo', 'Elección parada', 'El inspector la reanudará. De momento no se puede elegir.']
      : toca === yo ? ['ok', 'Te toca elegir', `Coge un turno o renuncia.${plazo() ? ` Plazo: ${plazo()}.` : ''}`]
      : toca ? ['ok', `Ahora elige ${toca}`, plazo() ? `Plazo: ${plazo()}` : 'Reparto en marcha'] : ['gris', 'Reparto cerrado', 'No hay turnos por elegir'];
    h += `<div class="box ${toca === yo && !parada ? 'tuyo' : ''}"><div class="r"><div class="t grande_"><b><span class="luz ${cabeza[0]}"></span>${cabeza[1]}</b><small>${cabeza[2]}</small></div>${toca === yo && !parada ? '<button class="btn2" data-a="pasar">Renuncio</button>' : ''}</div>${manda() && EN_LINEA && toca && !parada ? `<div class="r"><button class="ancho" data-a="avisar">Volver a avisar a ${toca}</button></div>` : ''}</div>`;
    if (!gestor()) {
      const av = estadoAvisos === 'ok' ? '' : bloqueAvisos();
      if (av) h += `<div class="card">${av}</div>`;
    }
    const turno = ([id, o]) => {
      const no = !o.agente && !gestor() && !oficial() ? motivo(estado, yo, o) : '';
      const d = new Date(o.fecha + 'T12:00');
      const wa = conIcono(o) ? `<a class="wa" target="_blank" rel="noopener" aria-label="Enviar por WhatsApp" href="https://wa.me/?text=${encodeURIComponent(mensajeElegido())}">${ICONO_WA}</a>` : '';
      const der = o.agente ? `${wa}<span class="pill ok">✓ ${esc(o.agente)}</span>`
        : no ? '<span class="pill">Bloqueado</span>'
        : toca === yo && !parada ? `<button class="btn2 pri" data-a="elegir" data-id="${esc(id)}">Me lo quedo</button>` : '<span class="pill">Libre</span>';
      return `<div class="r ${no ? 'bloq' : ''}"><div class="fecha"><b>${d.getDate()}</b><small>${d.toLocaleDateString('es-ES', { month:'short' }).replace('.', '')}</small></div><div class="t"><b>${TURNOS[o.turno]}</b><small>${mayus(d.toLocaleDateString('es-ES', { weekday:'long' }))}</small>${especial(o)}${no ? `<div class="razon">No puedes: ${no}</div>` : ''}</div>${der}</div>`;
    };
    const v = enTurnos(), grupos = [['TURNOS LIBRES', v.filter(([, o]) => !o.agente)], ['CUBIERTOS', v.filter(([, o]) => o.agente)]];
    return h + (grupos.filter(([, l]) => l.length).map(([n, l]) => `<h6>${n} · ${l.length}</h6>${caja(l.map(turno).join(''))}`).join('') || '<p class="mu">No hay turnos publicados.</p>');
  },
  clasif() {
    const pestanas = `<div class="subp pts-vista">${[['mes', 'Mes'], ['anio', 'Media anual']].map(([v, n]) => `<button data-a="ptsvista" data-v="${v}" class="${vistaPts === v ? 'activo' : ''}">${n}</button>`).join('')}</div>`;
    if (vistaPts === 'anio') return `<div class="cl">${pestanas}${mediaAnual()}</div>`;
    const orden = ordenar(estado.puntos, estado.detalle), P = estado.puntos, max = Math.max(...orden.map(a => P[a]), 1), mesP = mesesGuardados().find(k => k > PRIMERO) || mesPorDefecto(), i = orden.indexOf(yo);
    const T = Object.fromEntries(orden.map(a => [a, turnosDe(a, mesP)])), suma = orden.reduce((n, a) => n + P[a], 0), total = orden.reduce((n, a) => n + T[a], 0);
    const libres_ = orden.filter(a => !sinPuntos(estado, a)), q = elige(estado), sig = libres_[(libres_.indexOf(q) + 1) % libres_.length];
    const [rot, clase] = estado.parada ? ['ELECCIÓN PARADA · LE TOCA', 'parada'] : abierta() ? ['ELIGE AHORA', 'viva'] : ['PRÓXIMO EN ELEGIR', ''];
    const pr = puestoRatio(orden.map(a => [P[a], T[a]]));
    const podio = [1, 0, 2].map(n => `<div class="p${n + 1}${orden[n] === yo ? ' yo' : ''}"><em>${n + 1}</em><b>${orden[n]}</b><span>${num2(P[orden[n]])}</span><small class="pj">${T[orden[n]]} ${T[orden[n]] === 1 ? 'turno' : 'turnos'}</small><small class="pj rr">${ratio(P[orden[n]], T[orden[n]])}</small>${T[orden[n]] ? `<small class="pr">${pr(P[orden[n]], T[orden[n]])} en ratio</small>` : ''}</div>`).join('');
    const resto = orden.slice(3).map((a, n) => `<div class="r ${a === yo ? 'mio' : ''}"><span class="n">${n + 4}</span><div class="t"><b>${a}${a === yo ? ' · tú' : ''}</b><div class="barrap"><i style="width:${P[a] / max * 100}%"></i></div></div><span class="cj"><small>turnos</small>${T[a]}</span><span class="cj rr"><small>ratio</small>${ratio(P[a], T[a])}${T[a] ? `<u class="pr">${pr(P[a], T[a])}</u>` : ''}</span><b class="pts">${num2(P[a])}</b></div>`).join('');
    return `<div class="cl">${pestanas}<div class="cl-cab"><img src="escudo.png" alt=""><small>CLASIFICACIÓN DE LA BOLSA</small><b>${nombreMes(mesP)}</b><span>${periodo(mesP)}</span></div>
      <div class="cl-turno"><div class="ahora ${clase}"><small>${rot}</small><b>${q}</b></div><i>›</i><div><small>DESPUÉS</small><b>${sig}</b></div></div>
      ${i < 0 ? '' : `<div class="cl-yo"><div><small>TU PUESTO</small><b>${i + 1}º</b></div><div><small>TUS PUNTOS</small><b>${num2(P[yo])}</b></div><div><small>TURNOS</small><b>${T[yo]}</b></div><div><small>PUNTOS / TURNO</small><b>${ratio(P[yo], T[yo])}</b></div></div>`}
      <div class="podio">${podio}</div>${caja(resto)}<div class="cl-tot"><span><small>MEDIA PUNTOS</small><b>${num2(suma / orden.length)}</b></span><span><small>TURNOS</small><b>${total}</b></span><span><small>RATIO MEDIO</small><b>${ratio(suma, total)}</b></span></div>${i < 0 ? '' : miEvolucion() + miHistorial()}</div>`;
  },
  cuadrante() {
    const n = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
    const fechas = Array.from({ length:n }, (_, i) => new Date(mes.getFullYear(), mes.getMonth(), i + 1, 12));
    const visible = c => !gestor() && PRIVADOS.includes(c) ? 'ND' : c;
    const celda = (a, d) => {
      const f = iso(d), k = casilla(a, f), c = visible(k.c), t = c === 'L' ? '' : c === 'MT' ? 'M/T' : etq(c) + k.c2, hor = k.h ? `<small>${esc(k.h).replace('-', k.h.includes(':') ? '<br>' : '-')}</small>` : '';
      return `<td><button class="celda ${k.x ? 'extra' : 'c-' + c} ${marcadas.has(a + '|' + f) ? 'sel' : ''}" aria-pressed="${marcadas.has(a + '|' + f)}" data-a="casilla" data-ag="${a}" data-f="${f}" ${puedeCuadrante() && !enHistorico(f) ? '' : 'disabled'} aria-label="${a} día ${d.getDate()}: ${t || 'libre'} ${esc(k.h)}${k.x ? ', extra ' + k.x : ''}">${k.x ? `${t ? `<span>${t}</span>` : ''}<em>${k.x}</em>` : t + hor}</button></td>`;
    };
    const ley = (c, t) => `<i><s class="c-${c}">${etq(c)}</s>${t}</i>`;
    if (verPlantilla && gestor()) return plantilla(anioDePermiso(mes));
    return `${misPermisos(anioDePermiso(mes))}${gestor() ? botonPlantilla() : ''}<div class="mes"><button data-a="mes" data-n="-1" aria-label="Mes anterior">‹</button><b>${mes.toLocaleDateString('es-ES', { month:'long', year:'numeric' })}</b><button data-a="mes" data-n="1" aria-label="Mes siguiente">›</button></div>
    <p class="mu">${yo === 'J1' ? 'Solo lectura. Lo modifica J-2.' : !gestor() ? 'Solo lectura. Lo modifica el inspector.' : multi ? 'Toca todas las casillas que quieras cambiar y pulsa Cambiar.' : 'Toca una casilla para cambiarla.'}</p>
    ${puedeCuadrante() ? `<div class="botones modo"><button data-a="multi" class="${multi ? 'pri' : ''}">${multi ? 'Seleccionando varios' : 'Seleccionar varios días'}</button></div>` : ''}
    ${puedeCuadrante() && multi ? `<div class="barra"><b>${marcadas.size} marcadas</b><button data-a="multi">Cancelar</button><button class="pri" data-a="cambiar" ${marcadas.size ? '' : 'disabled'}>Cambiar</button></div>` : ''}
    <div class="tabla"><table><tr><th>Nº</th>${fechas.map(d => `<th class="${d.getDay() % 6 ? '' : 'finde'}">${'DLMXJVS'[d.getDay()]}<br>${d.getDate()}</th>`).join('')}</tr>${
      [...MANDOS, ...[...AGENTES, ...FUERA].sort((x, y) => x.slice(2) - y.slice(2))]
        .map(a => `<tr class="${a === yo ? 'yo' : ''}"><th>${a}</th>${fechas.map(d => celda(a, d)).join('')}</tr>`).join('')}</table></div>
    <div class="grupos">${[['Grupo 1', GRUPO1], ['Grupo 2', GRUPO2]].map(([nombre, g]) => `<div class="card"><b>${nombre}</b><p>${g.map(a => `<span>${a}</span>`).join('')}</p></div>`).join('')}</div>
    <div class="leyenda">${ley('M','Mañana')}${ley('T','Tarde')}${ley('N','Noche')}<i><s class="c-MT">M/T</s>Intermedio (oficiales)</i>${ley('LD','Libre Disposición')}${ley('V','Vacaciones (inspectores)')}${ley('AP','Asuntos propios (inspectores)')}${ley('VANT','Vacaciones por antigüedad')}${ley('APANT','Asuntos propios por antigüedad')}${ley('CP','Compensación')}${ley('HF','Formación')}${ley('EX','Examen')}${ley('OF','Oficial')}${ley('BJ','Baja') + ley('PAT','Paternidad') + (gestor() && !EN_LINEA ? ley('HOS','Hospital') : ley('ND','No disponible'))}<i><s class="celda extra" style="height:22px;width:26px;color:var(--rojo)!important">N</s>Turno extra</i></div>`;
  },
  vestuario() { return vistaVestuario(); },
  ajustes() {
    const fila = (t, sub, accion, der = '›') => `<button class="card fila ajuste" data-a="${accion}"><span><b>${t}</b><span class="mu">${sub}</span></span><span class="mu">${der}</span></button>`;
    const sec = (id, t, sub, html) => `<details class="card" data-sec="${id}" ${abiertas.has(id) ? 'open' : ''}><summary><b>${t}</b><span class="mu">${sub}</span></summary>${html}</details>`;
    const lineas = l => l.map(([t, x]) => `<div class="linea"><b>${t}</b><div class="mu">${x}</div></div>`).join('');
    const jefe = gestor();
    const ficha = jefe ? [JEFES[yo], 'Gestiona la bolsa de extras'] : oficial() ? [yo, 'Los servicios extra te los asigna la jefatura'] : [yo, `${GRUPO1.includes(yo) ? 'Grupo 1' : 'Grupo 2'} · ${ordenar(estado.puntos, estado.detalle).indexOf(yo) + 1}º en la bolsa · ${estado.puntos[yo].toFixed(2).replace('.', ',')} puntos`];
    const avisos = estadoAvisos === 'ok' ? '<div class="card fila"><div><b>Avisos</b><div class="mu">Activados en este móvil</div></div><span class="ok">✓</span></div>'
      : `<div class="card"><b>Avisos</b><div>${bloqueAvisos() || '<span class="mu">Activando…</span>'}</div></div>`;
    const enlace = (url, t, x) => `<a class="card fila ajuste" href="${url}" target="_blank" rel="noopener"><span><b>${t}</b><span class="mu">${x}</span></span><span class="mu">›</span></a>`;
    return `<h3>Ajustes</h3>
    <div class="card ficha"><span class="rango">${TRATO[yo] || 'Agente'}</span>${divisa(yo === 'INSPECTOR' || yo === 'J1', oficial())}${yo === 'J1' ? distintivo : ''}<div><b>${ficha[0]}</b><div class="mu">${ficha[1]}</div></div></div>
    ${EN_LINEA ? `<h3>Mi cuenta</h3>${fila('Cambiar contraseña', 'Mínimo 6 caracteres', 'clave')}` : ''}
    <h3>Este móvil</h3>${EN_LINEA ? avisos : ''}${fila('Probar aviso', 'Manda una notificación a este móvil', 'probaraviso')}${fila('Tamaño de letra', 'Normal · Grande · Muy grande', 'letra', letra()[0] + ' ›')}${fila('Actualizar la app', `Versión ${VERSION}`, 'actualizar')}${fila('Instalar en el móvil', 'Cómo ponerla en la pantalla de inicio', 'instalar')}
    ${panelSugerencias()}
    <h3>Ayuda</h3>${enlace(yo === 'J1' ? 'manual-jefe.pdf' : jefe ? 'manual-inspector.pdf' : 'manual-agente.pdf', 'Manual de uso', TRATO[yo] || 'Agente')}${sec('ayuda', 'Cómo funciona', oficial() ? 'Extras, visto bueno y avisos' : 'Turnos, puntos y avisos', lineas(oficial() ? [
      ['Tus extras', 'Te los asigna la jefatura y salen en rojo en el cuadrante. En Inicio ves el próximo y en Turnos los realizados, con su PDF, Word y Excel. No entras en el reparto de la bolsa.'],
      ['Visto bueno', 'El día 5, a las 9:00, revisa el mes anterior y pulsa «Datos bien» o «Error de datos». La jefatura cierra el mes.'],
      ['Avisos', 'Actívalos en Ajustes para enterarte de los avisos del tablón y del resumen del mes.']] : [
      ['Grupo de WhatsApp', 'Al coger un turno sale un icono de WhatsApp a su lado. Púlsalo, elige el grupo y envía: el mensaje ya lleva los turnos libres y los elegidos, con quién ha cogido cada uno, y a quién le toca elegir si quedan libres. El icono desaparece cuando el siguiente elige.'],
      ['Quién elige', 'Primero quien tiene más puntos. A igualdad, el número de agente más bajo. Quien tiene 0 puntos no entra en el turno: se salta solo.'],
      ['Cuando te toca', 'Pulsa «Me lo quedo» y Aceptar, o «Renuncio esta vez» para que pase al siguiente. Tienes 24 horas para elegir. Si no contestas, a las 24 horas pasa solo al siguiente, sea la hora y el día que sea. Si la elección se para, el reloj se detiene y sigue donde estaba al reanudar. Si la elección está parada, nadie puede elegir hasta que se reanude.'],
      ['Turno bloqueado', 'No se puede coger si estás ausente, si ya trabajas ese turno si ya doblas ese día o si no hay descanso (noche seguida de mañana). Mañana y noche del mismo día sí se puede, si no sales de noche esa mañana. El descanso solo lo puede saltar el inspector con autorización del jefe.'],
      ['Cuadrante', 'Los agentes solo lo consultan. Los turnos extra salen en rojo.'],
      ['Avisos', 'Actívalos en esta pantalla, en cada móvil. Al cerrar sesión dejan de llegar.']]))}
    ${sec('organigrama', 'Organigrama', 'Mandos y grupos', organigrama())}
    ${sec('datos', 'Protección de datos', 'Qué se guarda y quién lo ve', '<p class="mu">Borrador pendiente de revisión por el Ayuntamiento.</p>' + lineas([
      ['Qué se guarda', 'Los títulos de formación que subas (solo hasta que Jefatura los valide o rechace), número de agente (sin nombres ni teléfonos), cuadrante, citaciones (fecha, hora y juzgado), prolongaciones y juicios comunicados (con el número de carta de SYSPOL), puntos, turnos extra, avisos del tablón, enlaces a documentos, precios y conceptos para los informes, historial de movimientos y el identificador de cada móvil con avisos.'],
      ['Salud', 'Al leer el cuadrante del Drive no se guardan los motivos de baja.'],
      ['Quién lo ve', 'Solo las cuentas de la app. Cada agente ve su precio y sus conceptos; los precios de mandos y los conceptos de los demás solo los ven J-1, J-2 y, los días que tenga el mando, el oficial jefe accidental.'],
      ['Dónde está', 'En Firebase (Google), en servidores de Europa. Los avisos pasan por Cloudflare y van sin contenido.'],
      ['Sugerencias', 'El texto que envías y tu indicativo solo los lee A-24, que mantiene la app.'],
      ['Mi agenda', 'Tus notas personales se quedan solo en tu móvil.']]))}
    ${jefe ? enlace('manual.pdf', 'Manual de mantenimiento', 'PDF') : ''}
    ${EN_LINEA ? '<div class="botones"><button class="salir" data-a="salir">Cerrar sesión</button></div>' : ''}`;
  },
  gestion() {
    const toca = leToca(), hoy = iso(new Date()), parada = !!estado.parada;
    const ausentes = [...MANDOS, ...AGENTES, ...FUERA].filter(a => AUSENCIAS.includes(casilla(a, hoy).c)), fuera = ausentes.length;
    const cifra = (n, t, k) => k ? `<button class="${desplegado === k ? 'abierto' : ''}" data-a="detalle" data-k="${k}" aria-expanded="${desplegado === k}"><b>${n}</b><span>${t} ${desplegado === k ? '▴' : '▾'}</span></button>` : `<div><b>${n}</b><span>${t}</span></div>`;
    const linea = (a, b) => `<div class="linea"><b>${esc(a)}</b><div class="mu">${esc(b)}</div></div>`;
    const detalles = {
      libres:['Turnos libres', libres().map(([, o]) => linea(dia(o.fecha), TURNOS[o.turno])), 'No hay turnos libres.'],
      cubiertos:['Turnos cubiertos', enTurnos().filter(([, o]) => o.agente).map(([, o]) => linea(`${o.agente} · ${TURNOS[o.turno]}`, dia(o.fecha))), 'No hay turnos cubiertos.'],
      ausentes:['No disponibles hoy', ausentes.map(a => { const c = casilla(a, hoy).c; return linea(a, PRIVADOS.includes(c) ? 'No disponible' : CODIGOS[c] || 'No disponible'); }), 'Hoy no falta nadie.'],
    };
    const d = detalles[desplegado];
    const panel = d ? `<div class="card"><b>${d[0]}</b>${d[1].join('') || `<p class="mu">${d[2]}</p>`}</div>` : '';
    const globos = `<div class="box tira">${cifra(libres().length, 'Libres', 'libres')}${cifra(enTurnos().filter(([, o]) => o.agente).length, 'Cubiertos', 'cubiertos')}${cifra(toca || '—', 'Elige')}${cifra(fuera, 'Ausentes', 'ausentes')}</div>${panel}`;
    const citar = '<h6>CITACIONES</h6>' + caja(plegable('citaciones', 'msg', 'Citaciones', 'Avisar a un agente y ver si la ha recibido', panelCitaciones()));
    // Oficial sin mando: las cifras del servicio y las citaciones
    if (!manda()) return globos + citar + (tramosDe(yo).length ? `<p class="mu">Jefatura accidental prevista: ${tramosDe(yo).map(textoTramo).join('; ')}.</p>` : '');
    const jefe = gestor(), ver = html => jefe ? html : soloVer(html);
    const cartel = jefe ? '' : `<div class="card"><b class="oro">★ Jefe accidental</b><div class="mu">Hasta el ${esc(finDe(tramosDe(yo)[0]))}. Los importes, solo para consultar.</div></div>`;
    const texto = toca ? `Bolsa de extras: ${toca}, te toca elegir. Quedan ${libres().length} turnos libres.` : 'Bolsa de extras: reparto cerrado.';
    const resumen = mensajeLibres();
    const control = `<div class="box"><div class="r"><div class="t grande_"><b><span class="luz ${parada ? 'rojo' : 'ok'}"></span>Elección ${parada ? 'parada' : 'en marcha'}</b><small>${parada ? 'Nadie puede elegir' : toca ? `Le toca a <em>${toca}</em>${plazo() ? ` · plazo ${plazo()}` : ''}` : 'Reparto cerrado'}</small></div>
      ${parada ? '<button class="btn2 verde" data-a="reanudar">▶ Inicio</button>' : '<button class="btn2 rojo" data-a="parar">■ Stop</button>'}</div>
      ${fila('chk', 'Comprobar cuadrante', 'Drive y app', `<div class="dos_"><button class="btn2 pri" data-a="comprobar" data-p="mes">Mensual</button><button class="btn2" data-a="comprobar" data-p="anio">Anual ${hoy.slice(0, 4)}</button></div>`)}</div>`;
    const p = porApuntar();
    const apuntar = caja(fila('cal', p.length ? `Por apuntar en el Drive: ${p.length}` : 'Cuadrante del Drive al día', p.length ? 'Se quitan solos cuando el Drive ya los tiene' : 'No hay turnos pendientes de apuntar')
      + p.map(([id, o]) => `<div class="r"><div class="t"><b>${esc(o.agente)} · ${TURNOS[o.turno]}</b><small>${esc(dia(o.fecha))}</small></div><button class="btn2 pri" data-a="apuntado" data-id="${esc(id)}">Apuntado</button></div>`).join('')
      + (EN_LINEA && estadoAvisos !== 'ok' && bloqueAvisos() ? `<div class="r">${bloqueAvisos()}</div>` : ''));
    const publicados = enTurnos().map(([id, o]) => `<div class="fila linea"><div>${esc(dia(o.fecha))}<div class="mu">${TURNOS[o.turno]} · ${o.agente || 'libre'}</div>${especial(o)}${porque(id)}</div><div>${o.agente ? `<button data-a="soltar" data-id="${esc(id)}">Liberar</button> ` : ''}<button data-a="borrar" data-id="${esc(id)}" aria-label="Borrar turno">Borrar</button></div></div>`).join('') || '<p class="mu">No hay turnos.</p>';
    const adjudicacion = `${formAdjudicar()}
      <form id="orden"><label class="campo ancho"><span>Quién elige ahora</span><select name="agente">${ordenar(estado.puntos, estado.detalle).filter(a => !sinPuntos(estado, a)).map(a => `<option ${a === elige(estado) ? 'selected' : ''}>${a}</option>`).join('')}</select></label><button class="ancho">Dar el turno de elegir</button></form>${toca ? `<div class="linea"><p class="mu">Ahora elige <b>${toca}</b>. Tiene 24 horas; si no elige, salta solo.</p><div class="botones"><button data-a="saltar">Saltar el turno de ${toca}</button></div></div>` : ''}${estado.volver ? `<p class="mu">Después seguirá ${estado.volver}.</p>` : ''}`;
    // Conceptos añadidos a un funcionario
    const conceptos = formConcepto(hoy);
    return cartel + control
      + globos
      + apuntar
      + `<h6>OFERTAR UN TURNO</h6><div class="box pad"><form id="nueva"><input type="date" name="fecha" required><select name="turno">${Object.entries(TURNOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><label class="campo ancho"><span>Motivo (solo lo ves tú)</span><input name="motivo" maxlength="80" placeholder="Fiestas, control…"></label><button class="pri ancho">Publicar turno</button></form></div>`
      + '<h6>TURNOS Y PUNTOS</h6>' + caja(plegable('lista', 'list', 'Turnos publicados', `${enTurnos().length} en total`, publicados)
        + plegable('adjudicar', 'user', 'Adjudicar turno y orden', 'Dar un turno o decidir quién elige', adjudicacion)
        + plegable('finales', 'star', 'Puntos finales del mes', 'Total de cada agente', seccionFinales())
        + plegable('log', 'clk', 'Historial', 'Últimos movimientos', ((estado.log || []).map(l => `<div class="linea">${esc(l.texto)}<div class="mu">${new Date(l.t).toLocaleString('es-ES', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}</div></div>`).join('') || '<p class="mu">Todavía no hay movimientos.</p>') + (jefe && (estado.log || []).length ? '<div class="botones"><button data-a="borrarlog">Borrar historial</button></div>' : '')))
      + '<h6>IMPORTES</h6>' + caja(panelSolicitudes()
        + plegable('precios', 'euro', 'Precios', dato('tarifas')?.A ? 'Turno de 8 h · hora' : 'Sin poner: no se pueden sacar informes', ver(panelPrecios()))
        + plegable('conceptos', 'mas', jefe ? 'Añadir importe' : 'Importes añadidos', 'Sale en su PDF, Word y Excel', ver(conceptos))
        + plegable('quitar', 'x', jefe ? 'Corregir o eliminar importe' : 'Importes por funcionario', jefe ? 'Corregir errores de meses sin cerrar' : 'Solo consulta', ver(panelQuitar()))
        + plegable('revision', 'star', 'Visto bueno y cierre', 'Quién ha revisado y qué está cerrado', ver(panelRevision())))
      + citar
      + (gestor() ? '<h6>PERSONAL</h6>' + caja(plegable('permisos', 'cal', 'Permisos', 'Días de cada uno y lo que le queda', panelPermisos()) + plegable('modperm', 'mas', 'Modificación de permisos', 'Añadir o quitar días', panelDias()) + plegable('horasf', 'cal', 'Horas de formación', titPendientes().length ? `${titPendientes().length} por validar` : 'Solo las justificadas', panelHF()) + (yo === 'INSPECTOR' ? plegable('vestuario', 'ropa', 'Vestuario · en pruebas', `${vestTodos().filter(p => vestEstado(p) === 'pend').length + vestSolicitudes().filter(x => x.estado === 'pend').length} por resolver`, panelVestuario()) + plegable('apuntos', 'ropa', 'Asignación puntos vestuario', `${apHoy()} · ${vestAsignado(apHoy())} puntos`, apPanel()) : '')) : '')
      + (jefe ? '<h6>MANDO</h6>' + caja(plegable('accidental', 'user', 'Jefe accidental', 'Dar el mando a un oficial', panelMando())) : '')
      + '<h6>HERRAMIENTAS</h6>' + caja(plegable('avisos', 'msg', 'Avisos por WhatsApp', 'Mensaje ya escrito', `<p class="mu">${esc(texto)}</p><div class="botones"><a class="boton pri" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(texto)}">Avisar del turno</a><a class="boton" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(resumen)}">Enviar turnos libres</a></div>`)
        + (puedeCuadrante() ? plegable('excel', 'up', 'Importar cuadrante', 'Desde el Excel 7x7', `<p class="mu">Elige el archivo .xlsx. Sustituye las casillas de los días que traiga; los turnos asignados en la app se mantienen. No se guardan los motivos de baja.</p><input type="file" id="excel" accept=".xlsx">`) : '')
        + plegable('copia', 'dl', 'Copia de seguridad', 'Guardar los datos en un archivo', `<p class="mu">Incluye turnos, puntos, cuadrante, avisos, motivos, precios y conceptos. Tiene datos de los compañeros: guárdalo en el Drive oficial.</p><button class="pri" data-a="copia">Descargar copia</button>`)
        + (jefe ? plegable('ajustes', 'set', 'Reparto y pruebas', 'Plazos y reinicio', `<div class="botones"><button data-a="primero">Empezar por el primero</button>${EN_LINEA ? '' : '<button data-a="reiniciar">Reiniciar demo</button>'}</div>`) : ''));
  }
};

const ICONO_WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.53.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.7.63.71.23 1.36.19 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.79h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26C2.16 6.45 6.6 2.01 12.05 2.01a9.82 9.82 0 0 1 6.99 2.9 9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.89-9.88 9.89M20.46 3.49A11.8 11.8 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89a11.8 11.8 0 0 0-3.48-8.42"/></svg>';
const HORAS_WA = { TM:'06-14', TT:'14-22', TN:'22-06' };
const fechaWa = f => `${['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][new Date(f + 'T12:00').getDay()]} ${f.slice(8)}/${f.slice(5, 7)}`;
const lineaWa = o => `▫️ ${fechaWa(o.fecha)} · *${o.turno}* (${HORAS_WA[o.turno]} h)`;

// ---------- Organigrama ----------
function organigrama() {
  const nodo = (a, clase = '') => `<div class="on ${clase}">${divisa(a[0] === 'J', a[0] === 'O')}${a === 'J-1' ? distintivo : ''}<b>${a}</b></div>`;
  const rama = (o, nombre, g) => `<div>${nodo(o, 'mando')}<i></i><small>${nombre}</small>${g.map(a => nodo(a)).join('<i></i>')}</div>`;
  return `<div class="org">${nodo('J-1', 'mando')}<i></i>${nodo('J-2', 'mando')}<i></i><hr><div class="ramas">${rama('O-2', 'GRUPO 1', GRUPO1)}${rama('O-3', 'GRUPO 2', GRUPO2)}</div></div>`;
}

// ---------- Jefatura accidental ----------
const dele = { quien:'O-2', mes:new Date(new Date().getFullYear(), new Date().getMonth(), 1), dias:new Set() };
const MAX_TRAMOS = 6; // las reglas de Firebase comprueban estos tramos, uno a uno
const medianoche = (f, mas = 0) => { const [a, m, d] = f.split('-').map(Number); return new Date(a, m - 1, d + mas).getTime(); };
const fechaLarga = t => new Date(t).toLocaleDateString('es-ES', { day:'numeric', month:'long' });
const finDe = x => `${fechaLarga(x.h - 1)} a las 23:59`;
const textoTramo = x => fechaLarga(x.d) === fechaLarga(x.h - 1) ? `el ${fechaLarga(x.d)}` : `del ${fechaLarga(x.d)} al ${fechaLarga(x.h - 1)}`;
const diasDe = x => { const l = []; for (let d = new Date(x.d); d.getTime() < x.h; d.setDate(d.getDate() + 1)) l.push(iso(d)); return l; };
function aTramos(dias) {
  const l = [];
  for (const f of [...dias].sort()) {
    const u = l[l.length - 1];
    if (u && u.h === medianoche(f)) u.h = medianoche(f, 1); else l.push({ d:medianoche(f), h:medianoche(f, 1) });
  }
  return l;
}
const guardarTramos = (a, l) => ponerDato('accidental/' + clave(a), l.length ? Object.fromEntries(l.map((x, i) => ['r' + i, x])) : null);
function panelMando() {
  const y = dele.mes.getFullYear(), m = dele.mes.getMonth(), hoy = iso(new Date());
  const hueco = (new Date(y, m, 1).getDay() + 6) % 7, dados = new Set(tramosDe(dele.quien).flatMap(diasDe));
  const celdas = Array.from({ length:new Date(y, m + 1, 0).getDate() }, (_, i) => {
    const f = iso(new Date(y, m, i + 1, 12));
    return `<button type="button" data-a="ddia" data-f="${f}" class="${dele.dias.has(f) ? 'sel' : ''} ${dados.has(f) ? 'dado' : ''}" aria-pressed="${dele.dias.has(f)}" ${f < hoy || dados.has(f) ? 'disabled' : ''}>${i + 1}</button>`;
  }).join('');
  const n = dele.dias.size;
  const dadosTodos = OFICIALES.flatMap(a => tramosDe(a).map(x => `<div class="fila linea"><div><b class="oro">${a}</b><div class="mu">${mayus(textoTramo(x))}${x.d <= Date.now() ? ' · ahora' : ''}</div></div><button type="button" data-a="dquitar" data-quien="${a}" data-d="${x.d}">Quitar</button></div>`));
  return `<label class="campo ancho"><span>Oficial</span><select name="dquien" class="oro">${OFICIALES.map(a => `<option ${a === dele.quien ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
    <div class="calm"><div class="cab"><button type="button" data-a="dmes" data-n="-1" aria-label="Mes anterior">‹</button><b>${nombreMes(claveMes(new Date(y, m, 15)))}</b><button type="button" data-a="dmes" data-n="1" aria-label="Mes siguiente">›</button></div>
    <div class="dias">${[...'LMXJVSD'].map(d => `<span>${d}</span>`).join('')}${'<span></span>'.repeat(hueco)}${celdas}</div></div>
    <button type="button" class="pri ancho" data-a="ddar" ${n ? '' : 'disabled'}>Dar el mando${n ? ` (${n} ${n === 1 ? 'día' : 'días'})` : ''}</button>
    <div class="linea"><p class="mu">Mandos accidentales dados</p>${dadosTodos.join('') || '<p class="mu">Ninguno.</p>'}</div>`;
}
function darMando() {
  const a = dele.quien;
  if (!dele.dias.size) return;
  const tramos = aTramos(new Set([...tramosDe(a).flatMap(diasDe), ...dele.dias]));
  if (tramos.length > MAX_TRAMOS) return alert(`Como máximo ${MAX_TRAMOS} tramos de días separados por oficial. Quita alguno o marca días seguidos.`);
  confirmar(`¿Dar el mando accidental a ${a}?`, `${mayus(tramos.map(textoTramo).join('; '))}. Podrá gestionar la bolsa y consultar los importes. J-1 y J-2 no pierden nada.`, () => { dele.dias.clear(); guardarTramos(a, tramos); });
}
function quitarMando(a, d) {
  const x = tramosDe(a).find(t => t.d === d);
  if (x) confirmar(`¿Quitar el mando a ${a}?`, mayus(textoTramo(x)) + '.', () => guardarTramos(a, tramosDe(a).filter(t => t.d !== d)), 'Quitar', 'rojo');
}
// El jefe accidental ve los importes, pero sin formularios ni botones que cambien nada
function soloVer(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  t.content.querySelectorAll('form, ' + ['editarprecios', 'quitarconcepto', 'cerrarmes', 'reabrir', 'corregido', 'anular', 'recuperar', 'modificar'].map(a => `[data-a=${a}]`).join(', ')).forEach(x => x.remove());
  return t.innerHTML;
}

// ---------- Prolongaciones y juicios que comunican los agentes ----------
const sol = { concepto:'prol', min:'', fecha:'', carta:'' };
const CONCEPTOS_SOL = ['prol', 'cj1', 'cj2', 'cj3'];
const IMPORTES_SOL = k => k === 'prol' ? 'Prolongación de jornada' : IMPORTES[k][2];
const solicitudes = a => (a ? [a] : TODOS()).flatMap(q => Object.entries(dato('solicitudes')?.[clave(q)] || {}).map(([id, x]) => ({ ...x, id, a:q }))).sort((x, y) => y.t - x.t);
const detalleSol = x => `${IMPORTES_SOL(x.concepto)}${x.min ? ' · ' + duracion(x.min) : ''}`;
function formSolicitud() {
  const mias = solicitudes(miCodigo()).slice(0, 10);
  const html = `<form id="solicitud"><label class="campo ancho"><span>Concepto</span><select name="concepto">${CONCEPTOS_SOL.map(k => `<option value="${k}" ${k === sol.concepto ? 'selected' : ''}>${IMPORTES_SOL(k)}</option>`).join('')}</select></label>
    ${sol.concepto === 'prol' ? `<label class="campo ancho"><span>Duración</span><select name="min"><option value="">Elige duración</option>${Array.from({ length:16 }, (_, i) => (i + 1) * 30).map(v => `<option value="${v}" ${String(v) === String(sol.min) ? 'selected' : ''}>${duracion(v)}</option>`).join('')}</select></label>` : ''}
    <label class="campo ancho"><span>Día</span><input type="date" name="fecha" max="${iso(new Date())}" value="${sol.fecha}"></label>
    <label class="campo ancho"><span>N.º de carta SYSPOL</span><input name="carta" maxlength="30" value="${esc(sol.carta)}" placeholder="Número de la carta" autocomplete="off"></label>
    <button class="pri ancho">Enviar a Jefatura</button></form>`
    + mias.map(x => `<div class="fila linea"><div><b>${detalleSol(x)}</b><div class="mu">${esc(dia(x.fecha))} · carta ${esc(x.carta)}</div></div><span class="estado ${x.estado === 'aceptada' ? 'ok' : x.estado === 'rechazada' ? 'no' : ''}">${mayus(x.estado)}</span></div>`).join('');
  return caja(plegable('solicitud', 'mas', 'Comunicar prolongación o juicio', 'Se envía a Jefatura', html));
}
async function enviarSolicitud(f) {
  Object.assign(sol, f);
  const prol = f.concepto === 'prol', carta = (f.carta || '').trim();
  if (prol && !+f.min) return alert('Elige la duración.');
  if (!f.fecha || f.fecha > iso(new Date())) return alert('Elige el día en que se hizo.');
  if (!carta) return alert('Anota el número de carta de SYSPOL.');
  confirmar('¿Enviar a Jefatura?', `${IMPORTES_SOL(f.concepto)}${prol ? ' · ' + duracion(+f.min) : ''} · ${dia(f.fecha)} · carta ${carta}`, async () => {
    const quien = miCodigo();
    Object.assign(sol, { concepto:'prol', min:'', fecha:'', carta:'' });
    document.activeElement?.blur();
    await ponerDato(`solicitudes/${clave(quien)}/s${Date.now()}`, { concepto:f.concepto, fecha:f.fecha, carta, t:Date.now(), estado:'pendiente', ...(prol ? { min:+f.min } : {}) });
    if (!EN_LINEA) return;
    await ponerDato('aviso/solicitud', Date.now());
    ['INSPECTOR', 'J1'].filter(j => j !== yo).forEach(j => avisar?.(j));
  });
}
function panelSolicitudes() {
  const l = solicitudes().filter(x => x.estado === 'pendiente');
  const html = l.map(x => `<div class="linea"><div><b>${x.a}</b> · ${detalleSol(x)}<div class="mu">${esc(dia(x.fecha))} · carta SYSPOL ${esc(x.carta)}</div></div>
    ${gestor() ? `${x.concepto === 'prol' ? `<label class="campo ancho"><span>Tipo de hora</span><select id="tipo_${esc(x.id)}">${TIPOS.map((t, i) => `<option value="${i}">${t}</option>`).join('')}</select></label>` : ''}
    <div class="botones"><button data-a="rechazarsol" data-quien="${x.a}" data-id="${esc(x.id)}">Rechazar</button><button class="pri" data-a="aceptarsol" data-quien="${x.a}" data-id="${esc(x.id)}">Aceptar</button></div>` : ''}</div>`).join('') || '<p class="mu">No hay nada pendiente.</p>';
  return plegable('solicitudes', 'clk', 'Prolongaciones y juicios', l.length ? `${l.length} ${l.length === 1 ? 'pendiente' : 'pendientes'} de revisar` : 'Sin pendientes', html);
}
function resolverSolicitud(quien, id, acepta) {
  if (!gestor()) return;
  const x = solicitudes(quien).find(y => y.id === id);
  if (!x || x.estado !== 'pendiente') return;
  const marcar = estado_ => ponerDato(`solicitudes/${clave(quien)}/${id}/estado`, estado_);
  if (!acepta) return confirmar(`¿Rechazar lo de ${quien}?`, `${detalleSol(x)} · ${dia(x.fecha)}`, () => marcar('rechazada'), 'Rechazar', 'rojo');
  const prol = x.concepto === 'prol', tipo = prol ? +document.getElementById('tipo_' + id).value : 0;
  const importe = prol ? (precioDe(quien) ? redondo(horaDe(quien, tipo), x.min) : 0) : importeDe(x.concepto);
  if (!(importe > 0)) return alert('Faltan los precios en Precios.');
  if (bloqueadoMes(quien, x.fecha)) return;
  confirmar(`¿Aceptar lo de ${quien}?`, `${detalleSol(x)}${prol ? ' · ' + TIPOS[tipo].toLowerCase() : ''} · ${dia(x.fecha)} · ${num2(importe)} €`, () => {
    tocado(quien, x.fecha.slice(0, 7));
    ponerDato(`conceptos/${clave(quien)}/c${Date.now()}`, { fecha:x.fecha, texto:IMPORTES_SOL(x.concepto), importe, carta:x.carta, ...(prol ? { tipo, min:x.min, hora:horaDe(quien, tipo) } : {}) });
    marcar('aceptada');
  });
}

// Divisa de la Policía Local CV (inspector: dos barras; agente: solo escudo), con el escudo de San Miguel
const divisa = (insp, ofi) => `<svg class="divisa" viewBox="0 0 115 67" role="img" aria-label="Divisa de ${insp ? 'inspector' : ofi ? 'oficial' : 'agente'}"><rect x="2" y="2" width="111" height="63" fill="#262c55" stroke="#ffe01b" stroke-width="4"/>${insp ? '<path fill="#ffe01b" d="M8 6h8v55H8zM19 6h8v55h-8z"/>' : ofi ? '<path fill="#ffe01b" d="M8 6h8v55H8z"/>' : ''}<image href="escudo.png" x="${insp || ofi ? 58 : 31.5}" y="8" width="52" height="51"/></svg>`;
// Distintivo de jefatura (lo lleva J-1)
const distintivo = `<svg class="jefatura" viewBox="0 -2 90 40" role="img" aria-label="Distintivo de jefatura"><path fill="#0b0f33" d="M1 9H33L45-1 57 9H89V29H57L45 37 33 29H1z"/><rect x="5" y="13" width="80" height="12" fill="#0b0f33" stroke="#ffe01b" stroke-width="2.4"/><path fill="#0b0f33" stroke="#ffe01b" stroke-width="2.6" d="M45 4 60 19 45 34 30 19z"/><path fill="#ffe01b" d="M45 11 53 19 45 27 37 19z"/></svg>`;
// Saludo de Inicio: la divisa de cada uno (el inspector jefe, además, su distintivo)
const divisaDe = u => `<div class="galon">${divisa(u === 'INSPECTOR' || u === 'J1', OFICIALES.includes(u))}${u === 'J1' ? distintivo : ''}</div>`;

// Mensaje del icono de WhatsApp: todos los turnos libres y todos los cogidos, con quién
function mensajeElegido() {
  const orden = Object.keys(TURNOS);
  const todos = enTurnos().map(([, o]) => o).sort((p, q) => p.fecha.localeCompare(q.fecha) || orden.indexOf(p.turno) - orden.indexOf(q.turno));
  const sinCoger = todos.filter(o => !o.agente), cogidos = todos.filter(o => o.agente);
  const arriba = sinCoger.length ? `🚔 *SERVICIOS EXTRAORDINARIOS LIBRES*\n\n${sinCoger.map(lineaWa).join('\n')}` : '🚔 *SERVICIOS EXTRAORDINARIOS*\n\nNo quedan turnos libres.';
  // Solo si quedan turnos y la ronda sigue abierta (leToca devuelve vacío en otro caso)
  const toca = estado.parada ? '' : leToca();
  return `${arriba}\n\n✅ *TURNOS ELEGIDOS*\n\n${cogidos.map(o => `${lineaWa(o)}: *${o.agente}*`).join('\n')}${toca ? `\n\n👉 *LE TOCA ELEGIR:* ${toca}` : ''}`;
}
// El icono sale en mi turno hasta que otro elige después de mí
const conIcono = o => o.agente === yo && o.cuando > 0 && !lista().some(([, x]) => x.agente && x.agente !== yo && x.cuando > o.cuando);

// Mensaje de WhatsApp: cada uno coge el turno en la app y después se apunta en el grupo
function mensajeLibres() {
  const orden = Object.keys(TURNOS), corta = { TM:'06-14', TT:'14-22', TN:'22-06' };
  const lista = libres().map(([, o]) => o).sort((p, q) => p.fecha.localeCompare(q.fecha) || orden.indexOf(p.turno) - orden.indexOf(q.turno));
  if (!lista.length) return '🚔 *SERVICIOS EXTRAORDINARIOS*\n\nNo quedan turnos libres.';
  const fecha = f => `${['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'][new Date(f + 'T12:00').getDay()]} ${f.slice(8)}/${f.slice(5, 7)}`;
  return `🚔 *SERVICIOS EXTRAORDINARIOS LIBRES*\n\n${lista.map(o => `▫️ ${fecha(o.fecha)} · *${o.turno}* (${corta[o.turno]} h):`).join('\n')}\n\n1️⃣ Primero cógelo en la app\n2️⃣ Después copia este mensaje y pon tu número al lado`;
}

// Adjudicar: lo elegido se guarda aquí para que no se pierda al repintar la pantalla
const adj = { quien:'', modo:'publicado', id:'', fecha:'', turno:'TM' };
// En un turno publicado, quien no puede cogerlo (ausente o ya con turno) sale desactivado
function formAdjudicar() {
  const l = libres();
  if (!l.some(([id]) => id === adj.id)) adj.id = l[0]?.[0] || '';
  const publicado = adj.modo === 'publicado', o = publicado ? estado.ofertas?.[adj.id] : null;
  const no = a => o && motivo(estado, a, o, true);
  if (adj.quien && no(adj.quien)) adj.quien = '';
  const opcion = a => `<label class="${MANDOS.includes(a) ? 'oro' : ''}"><input type="radio" name="agente" value="${a}" ${a === adj.quien ? 'checked' : ''} ${no(a) ? 'disabled' : ''}><span>${a}${no(a) ? ' <small>no puede</small>' : o && descanso(estado, a, o) ? ' <small>sin descanso</small>' : ''}</span></label>`;
  const radio = (v, t) => `<label><input type="radio" name="modo" value="${v}" ${adj.modo === v ? 'checked' : ''}><span>${t}</span></label>`;
  const de = enMandos => vigentes().filter(([, x]) => x.agente && deMando(x) === enMandos);
  return `<form id="adjudicar"><div class="campo ancho"><span>Para</span><details class="quien"><summary class="${MANDOS.includes(adj.quien) ? 'oro' : ''}">${adj.quien || 'Elige mando o agente'}</summary>
      <div class="lista"><h6>MANDOS</h6>${MANDOS.map(opcion).join('')}<h6>AGENTES</h6>${AGENTES.map(opcion).join('')}</div></details></div>
    <div class="campo ancho"><span>Qué turno</span><div class="opc dos">${radio('publicado', 'Turno publicado')}${radio('otro', 'Otro día')}</div></div>
    ${publicado
    ? `<label class="campo ancho"><span>Turno libre</span><select name="libre">${l.map(([id, x]) => `<option value="${esc(id)}" ${id === adj.id ? 'selected' : ''}>${esc(dia(x.fecha))} · ${TURNOS[x.turno]}</option>`).join('') || '<option value="">No hay turnos libres</option>'}</select></label>`
    : `<label class="campo ancho"><span>Día</span><input type="date" name="fecha" min="${iso(new Date())}" value="${adj.fecha}"></label>
      <label class="campo ancho"><span>Turno</span><select name="turno">${Object.entries(TURNOS).map(([k, v]) => `<option value="${k}" ${k === adj.turno ? 'selected' : ''}>${v} (${HORAS[k]})</option>`).join('')}</select></label>`}
    <button class="pri ancho">Adjudicar</button></form>`
    + (de(true).length ? `<div class="linea"><p class="mu">Turnos de mandos (no salen en Turnos)</p>${de(true).map(([id, x]) => `<div class="fila linea"><div><b class="oro">${esc(x.agente)}</b> · ${TURNOS[x.turno]}<div class="mu">${esc(dia(x.fecha))}</div></div><button type="button" data-a="quitarmando" data-id="${esc(id)}">Quitar</button></div>`).join('')}</div>` : '');
}
function enviarAdjudicar() {
  const quien = adj.quien, publicado = adj.modo === 'publicado';
  if (!quien) return alert('Elige para quién es.');
  if (publicado && !estado.ofertas?.[adj.id]) return alert('No hay turnos publicados libres. Usa «Otro día».');
  if (!publicado && (!adj.fecha || adj.fecha < iso(new Date()))) return alert('Elige el día: de hoy en adelante.');
  const o = publicado ? estado.ofertas[adj.id] : { fecha:adj.fecha, turno:adj.turno };
  if (motivo(estado, quien, o, true)) return alert(`${quien} no puede: ese día no está disponible, ya tiene ese turno o ya dobla. Míralo en Cuadrante.`);
  const id = publicado ? adj.id : 'o' + Date.now(), libre = publicado ? null : o, sinDescanso = !!descanso(estado, quien, o);
  confirmar(`¿Adjudicar a ${quien}?`, `Turno de ${TURNOS[o.turno].toLowerCase()} · ${dia(o.fecha)}${sinDescanso ? `. Atención: ${quien} no tendría descanso entre turnos. Acepta solo si el jefe lo ha autorizado expresamente.` : ''}`, () => {
    Object.assign(adj, { quien:'', modo:'publicado', id:'', fecha:'' });
    document.activeElement?.blur();
    adjudicar(id, quien, sinDescanso, libre);
  });
}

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
const PRIMERO = '2026-11';
const periodo = k => { if (k === PRIMERO) return 'Del 1 al 25 nov'; const [a, m] = k.split('-').map(Number), f = d => d.toLocaleDateString('es-ES', { day:'numeric', month:'short' }); return `Del ${f(new Date(a, m - 2, 26, 12))} al ${f(new Date(a, m - 1, 25, 12))}`; };
const mesesGuardados = () => Object.keys(estado.historico || {}).sort().reverse();
const mesesElegibles = () => {
  const h = new Date(), lista = new Set([PRIMERO, ...mesesGuardados()]);
  for (let d = new Date(2026, 11, 15); d <= new Date(h.getFullYear(), h.getMonth() + 1, 15); d.setMonth(d.getMonth() + 1)) lista.add(claveMes(d));
  return [...lista].sort();
};
const opcionesMes = (meses, sel) => meses.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${nombreMes(k)}</option>`).join('');
const ordenMes = p => AGENTES.filter(a => p[a] !== undefined).sort((a, b) => p[b] - p[a]);
let mesPuntos = '', mesVisto = '';
// Turnos M, T y N (ordinarios y extra) que dice el cuadrante en el periodo de un mes de puntos: del 26 del anterior al 25
function turnosDe(a, k) {
  const [y, m] = k.split('-').map(Number);
  let n = 0;
  for (let d = k === PRIMERO ? new Date(y, m - 1, 1, 12) : new Date(y, m - 2, 26, 12), fin = new Date(y, m - 1, 25, 12); d <= fin; d.setDate(d.getDate() + 1)) {
    const c = casilla(a, iso(d));
    n += (c.c === 'MT' ? 2 : [c.c, c.c2].filter(l => ['M', 'T', 'N'].includes(l)).length) + [...(c.x || '')].filter(l => ['M', 'T', 'N'].includes(l)).length;
  }
  return n;
}
const valoresDe = k => estado.historico?.[k] || (k === PRIMERO ? {} : estado.puntos);
const ratio = (puntos, turnos) => turnos ? num2(puntos / turnos) : '–';
// Puesto por ratio: con el mismo ratio (dos decimales) se comparte puesto; sin turnos no hay puesto
function puestoRatio(lista) {
  const valor = ([p, t]) => Math.round(p / t * 100), todos = lista.filter(x => x[1]).map(valor);
  return (p, t) => t ? `${todos.filter(v => v > valor([p, t])).length + 1}º` : '';
}
// Historial de un mes, para Jefatura
function tablaMes(k) {
  const p = estado.historico[k], orden = ordenMes(p), u = 'turnos', T = Object.fromEntries(orden.map(a => [a, turnosDe(a, k)])), suma = orden.reduce((n, a) => n + p[a], 0), total = orden.reduce((n, a) => n + T[a], 0), max = Math.max(...orden.map(a => p[a]), 1);
  return `<div class="cl">${caja(orden.map((a, n) => `<div class="r"><span class="n">${n + 1}</span><div class="t"><b>${a}</b><div class="barrap"><i style="width:${p[a] / max * 100}%"></i></div></div><span class="cj"><small>${u}</small>${T[a]}</span><span class="cj rr"><small>ratio</small>${ratio(p[a], T[a])}</span><b class="pts">${num2(p[a])}</b></div>`).join(''))}
    <div class="cl-tot"><span><small>MEDIA PUNTOS</small><b>${num2(suma / orden.length)}</b></span><span><small>${u.toUpperCase()}</small><b>${total}</b></span><span><small>RATIO MEDIO</small><b>${ratio(suma, total)}</b></span></div></div>`;
}
// Media de puntos de los meses guardados de un año, y ratio de todos sus puntos entre todos sus turnos
let vistaPts = 'mes', anioPts = '';
function mediaAnual() {
  const anios = [...new Set(mesesGuardados().map(k => k.slice(0, 4)))];
  if (!anios.length) return '<div class="box pad"><p class="mu">Aparecerá cuando se guarde el primer mes.</p></div>';
  const anio = anios.includes(anioPts) ? anioPts : anios[0], meses = mesesGuardados().filter(k => k.startsWith(anio)).reverse();
  const filas = AGENTES.map(a => {
    const suyos = meses.filter(k => estado.historico[k][a] !== undefined), suma = suyos.reduce((n, k) => n + estado.historico[k][a], 0), turnos = suyos.reduce((n, k) => n + turnosDe(a, k), 0);
    return suyos.length ? { a, suma, turnos, media:Math.round(suma / suyos.length * 100) / 100 } : null;
    // Con la misma media va delante el de mejor ratio
  }).filter(Boolean).sort((x, y) => y.media - x.media || (y.turnos ? y.suma / y.turnos : 0) - (x.turnos ? x.suma / x.turnos : 0));
  const max = Math.max(...filas.map(x => x.media), 1), suma = filas.reduce((n, x) => n + x.suma, 0), total = filas.reduce((n, x) => n + x.turnos, 0);
  const pr = puestoRatio(filas.map(x => [x.suma, x.turnos]));
  const podio = [1, 0, 2].filter(n => filas[n]).map(n => { const x = filas[n];
    return `<div class="p${n + 1}${x.a === yo ? ' yo' : ''}"><em>${n + 1}</em><b>${x.a}</b><span>${num2(x.media)}</span><small class="pj">${x.turnos} ${x.turnos === 1 ? 'turno' : 'turnos'}</small><small class="pj rr">${ratio(x.suma, x.turnos)}</small>${x.turnos ? `<small class="pr">${pr(x.suma, x.turnos)} en ratio</small>` : ''}</div>`; }).join('');
  const resto = filas.slice(3).map((x, n) => `<div class="r ${x.a === yo ? 'mio' : ''}"><span class="n">${n + 4}</span><div class="t"><b>${x.a}${x.a === yo ? ' · tú' : ''}</b><div class="barrap"><i style="width:${x.media / max * 100}%"></i></div></div><span class="cj"><small>turnos</small>${x.turnos}</span><span class="cj rr"><small>ratio</small>${ratio(x.suma, x.turnos)}${x.turnos ? `<u class="pr">${pr(x.suma, x.turnos)}</u>` : ''}</span><b class="pts">${num2(x.media)}</b></div>`).join('');
  const nombres = meses.map(k => nombreMes(k).split(' ')[0].toLowerCase());
  const lista = nombres.length > 1 ? nombres.slice(0, -1).join(', ') + ' y ' + nombres.at(-1) : nombres[0];
  return `${anios.length > 1 ? `<div class="subp pts-vista">${anios.slice().reverse().map(y => `<button data-a="ptsanio" data-v="${y}" class="${y === anio ? 'activo' : ''}">${y}</button>`).join('')}</div>` : ''}
    <div class="cl-cab"><img src="escudo.png" alt=""><small>MEDIA ANUAL DE LA BOLSA</small><b>Año ${anio}</b><span>${meses.length} ${meses.length === 1 ? 'mes' : 'meses'}: ${lista}</span></div>
    <div class="podio">${podio}</div>${caja(resto)}
    <div class="cl-tot"><span><small>MEDIA PUNTOS</small><b>${num2(filas.reduce((n, x) => n + x.media, 0) / filas.length)}</b></span><span><small>TURNOS</small><b>${total}</b></span><span><small>RATIO ANUAL</small><b>${ratio(suma, total)}</b></span></div>`;
}
function seccionFinales() {
  const mes = mesPuntos || mesPorDefecto(), valores = valoresDe(mes);
  const guardados = mesesGuardados(), ver = guardados.includes(mesVisto) ? mesVisto : guardados[0];
  return `<form id="finales"><label class="campo ancho"><span>Puntos del mes de</span><select name="mes">${opcionesMes(mesesElegibles(), mes)}</select><span id="periodo">${periodo(mes)}</span></label>
    ${AGENTES.map(a => `<label class="campo"><span>${a}</span><input type="text" inputmode="decimal" name="${a}" value="${num2(valores[a] ?? 0)}" autocomplete="off"></label>`).join('')}
    <button class="pri ancho">Guardar puntos</button></form>
    <details class="sub" data-sec="historico" ${abiertas.has('historico') ? 'open' : ''}><summary><b>Historial de puntos</b><span class="mu">Lo que tuvo cada uno en cada mes</span></summary>
    ${ver ? `<label class="campo ancho"><span>Mes</span><select name="vermes">${opcionesMes(guardados, ver)}</select><span>${periodo(ver)}</span></label>
      ${tablaMes(ver)}` : '<p class="mu">Todavía no hay meses guardados.</p>'}</details>`;
}
// Evolución e historial: cada agente ve solo lo suyo
const misMeses = () => mesesGuardados().filter(k => estado.historico[k][yo] !== undefined);
function miEvolucion() {
  const l = misMeses().slice(0, 6).reverse();
  return `<h6>MI EVOLUCIÓN <span>solo la ves tú</span></h6><div class="cl-evo">${l.map((k, n) => { const v = estado.historico[k][yo];
    return `<div class="${n === l.length - 1 ? 'ult' : ''}"><b>${num2(v)}</b><i style="height:${Math.max(v * 9, 3)}px"></i><small>${nombreMes(k).slice(0, 3)}</small><span class="rt">${ratio(v, turnosDe(yo, k))}</span><u>${turnosDe(yo, k)} t.</u></div>`; }).join('') || '<p class="mu">Aparecerá cuando se guarde el primer mes.</p>'}</div>`;
}
function miHistorial() {
  const filas = misMeses().map(k => { const puesto = ordenMes(estado.historico[k]).indexOf(yo) + 1;
    return `<div class="cl-mes"><em class="m${puesto <= 3 ? puesto : 0}">${puesto}º</em><span><b>${nombreMes(k)}</b><small>${periodo(k)}</small></span><span class="cr"><strong>${num2(estado.historico[k][yo])}</strong><small>${turnosDe(yo, k)} turnos · ${ratio(estado.historico[k][yo], turnosDe(yo, k))}</small></span></div>`; }).join('');
  return `<h6>MI HISTORIAL DE PUNTOS</h6><div class="cl-hist">${filas || '<p class="mu">Todavía no hay meses guardados.</p>'}</div>`;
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
    const actual = elige(est);
    est.historico = { ...est.historico, [mes]:Object.fromEntries(nuevos) };
    for (const [a, v] of cambiados) { est.puntos[a] = v; if (est.detalle) delete est.detalle[a]; }
    if (cambiados.length && (est.turno || est.pasadas) && !sinPuntos(est, actual)) est.turno = ordenar(est.puntos, est.detalle).indexOf(actual);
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
// ¿Ha terminado? Extra: 06-14, 14-22, 22-06. Ordinario: 05:50-14:10, 13:50-22:10, 21:50-06:10
function acabado(fecha, turno, extra) {
  const d = new Date(fecha + 'T12:00');
  if (turno === 'TN') d.setDate(d.getDate() + 1);
  d.setHours({ TM:14, TT:22, TN:6 }[turno], extra ? 0 : 10, 0, 0);
  return Date.now() >= d.getTime();
}
// Realizado = turno terminado y en rojo en el cuadrante, que se lee del Drive oficial
const enCuadrante = (a, fecha, turno) => (estado.cambios?.[a + '_' + fecha]?.x || '').includes(turno[1]);
// Enero a noviembre de 2026 sale del histórico y solo entra en los cálculos al sacar un informe o su resumen:
// así no genera visto bueno, cierres ni avisos de meses ya cobrados
let conHist = false;
const conHistorico = fn => { const antes = conHist; conHist = true; try { return fn(); } finally { conHist = antes; } };
const celda_ = (a, f) => enHistorico(f) ? (conHist ? historicoUnido()[a + '_' + f] : undefined) : estado.cambios?.[a + '_' + f];
function celdasDe(a, prefijo) {
  const de = (o, antiguo) => Object.entries(o || {}).filter(([k]) => k.startsWith(a + '_' + prefijo) && enHistorico(k.slice(a.length + 1)) === antiguo);
  return [...de(estado.cambios, false), ...(conHist ? de(historicoUnido(), true) : [])];
}
const hechosDe = (a, prefijo) => celdasDe(a, prefijo)
  .flatMap(([k, m]) => { const fecha = k.slice(a.length + 1); return [...(m.x || '')].reverse().map(l => ({ fecha, turno:'T' + l })).filter(t => acabado(fecha, t.turno, true)); })
  .sort((x, y) => y.fecha.localeCompare(x.fecha));
// Turnos elegidos en la app, ya pasados, que el cuadrante no tiene: no se cuentan y se avisa
const descuadres = () => lista().filter(([, o]) => o.agente && o.fecha < iso(new Date()) && !enCuadrante(o.agente, o.fecha, o.turno) && (gestor() || o.agente === yo));
function avisoDescuadre() {
  const l = descuadres();
  if (!l.length) return '';
  return `<div class="card aviso"><b>${l.length} ${l.length === 1 ? 'turno elegido no consta' : 'turnos elegidos no constan'} en el cuadrante oficial</b><p class="mu">No se cuentan en los resúmenes. ${gestor() ? 'Si se hizo, apúntalo en el Drive; si no, quítalo con la ✕.' : 'Si lo hiciste, avisa al inspector.'}</p>${l.map(([id, o]) => `<div class="fila linea"><div><b>${esc(o.agente)}</b> · ${TURNOS[o.turno]}<div class="mu">${esc(dia(o.fecha))}</div></div>${gestor() ? `<button data-a="quitarhecho" data-id="${esc(id)}" aria-label="Quitar del registro">✕</button>` : ''}</div>`).join('')}</div>`;
}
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
// ---------- Importes ----------
// Los precios por turno los escribe el inspector en la app, no están en el código
const FESTIVOS = '2026-12-06 2026-12-08 2026-12-25 2027-01-01 2027-01-06 2027-03-19 2027-03-26 2027-03-29 2027-05-01 2027-09-28 2027-09-29 2027-10-09 2027-10-12 2027-11-01 2027-12-06 2027-12-08 2027-12-25 2028-01-01';
// San Miguel de Salinas, enero a noviembre de 2026 (nacionales, autonómicos y locales del 28 y 29 de septiembre)
const FESTIVOS_2026 = '2026-01-01 2026-01-06 2026-03-19 2026-04-03 2026-04-06 2026-05-01 2026-06-24 2026-08-15 2026-09-28 2026-09-29 2026-10-09 2026-10-12';
const CATEGORIAS = { A:'Agente', O:'Oficial', J:'Inspector' };
// Reglamento de servicios extraordinarios, arts. 6 y 7. La jefatura de servicio se abona por cada noche ordinaria, solo a los agentes (criterio del jefe). Todos se pueden cambiar en Precios
const IMPORTES = {
  esp:['Día especial', 200, 'Especial consideración'], n2431:['Noche 24 y 31 dic', 350, 'Noche del 24 y 31 de diciembre'],
  jef:['Jefatura servicio', 21.26, 'Jefatura de servicio'],
  moto:['Motocicleta', 12.90, 'Servicio de motocicleta'], cj1:['Citación partido', 111.85, 'Citación judicial (partido judicial)'],
  cj2:['Citación provincia', 128.95, 'Citación judicial (provincia)'], cj3:['Cit. fuera provincia', 139.71, 'Citación judicial (fuera de la provincia)']
};
const CONCEPTOS = ['cj1', 'cj2', 'cj3', 'jef', 'moto'];
const importeDe = k => +(dato('tarifas')?.otros?.[k] ?? IMPORTES[k][1]);
const precioDe = a => a[0] === 'A' ? dato('tarifas')?.A : dato('precios')?.[a[0]];
const TIPOS = ['Diurno laboral', 'Festivo / noct. lab.', 'Nocturno festivo'];
const listaFestivos = () => dato('tarifas')?.festivos || FESTIVOS;
const esFiesta = f => listaFestivos().includes(f) || FESTIVOS_2026.includes(f);
const festivo = f => !(new Date(f + 'T12:00').getDay() % 6) || esFiesta(f);
function tipoDia(t) {
  if (t.turno !== 'TN') return festivo(t.fecha) ? 1 : 0;
  // Acuerdo, art. 14.3: desde las 22 h del viernes hasta el lunes, y desde la víspera de un festivo
  const d = new Date(t.fecha + 'T12:00'), viernes = d.getDay() === 5;
  d.setDate(d.getDate() + 1);
  return viernes || festivo(t.fecha) || esFiesta(iso(d)) ? 2 : 1;
}
const gratificacion = t => esEspecial(t) ? importeDe(t.turno === 'TN' && ['12-24', '12-31'].includes(t.fecha.slice(5)) ? 'n2431' : 'esp') : 0;
function valorar(t, a) {
  const p = precioDe(comoEra(a, t.fecha)), i = tipoDia(t);
  return { i, hora:+(p?.h?.[i] ?? 0), precio:+(p?.t?.[i] ?? 0) };
}
// Turnos ordinarios ya terminados, según el cuadrante del Drive
const ordinariosDe = (a, prefijo) => celdasDe(a, prefijo)
  .flatMap(([k, m]) => {
    const fecha = k.slice(a.length + 1), letras = [m.c, m.c2].map(c => c === 'MT' || c === 'OF' ? 'M' : c).filter(c => ['M', 'T', 'N'].includes(c));
    return [...new Set(letras)].map(l => ({ fecha, turno:'T' + l })).filter(t => acabado(t.fecha, t.turno));
  })
  .sort((x, y) => x.fecha.localeCompare(y.fecha) || POS[x.turno] - POS[y.turno]);

const suma = l => Math.round(l.reduce((s, v) => s + v, 0) * 100) / 100;
const fechaCorta = f => `${f.slice(8)}/${f.slice(5, 7)} ${mayus(new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'short' }).replace('.', ''))}`;

const anuladosDe = a => dato('anulados')?.[clave(a)] || {};
const redondo = (hora, min) => Math.round(Math.round(hora * 100) * min / 60) / 100;
const horaDe = (a, i) => +(precioDe(a)?.h?.[i] ?? 0);
const NOMBRE_COLE = 'Prolongación colegio 30 min';
const duracion = m => [m >= 60 ? `${Math.floor(m / 60)} h` : '', m % 60 ? `${m % 60} min` : ''].filter(Boolean).join(' ');

// ---------- Prolongación del colegio, automática ----------
// Calendario del CEIP Gloria Fuertes. Al empezar otro curso hay que cambiarlo aquí y en el script (cuadrante-bolsa.gs)
const JEF_DESDE = '2026-06-01';
const COLE_DESDE = '2026-09-09', COLE_HASTA = '2027-06-18';
const NO_LECTIVOS = [['2026-09-28', '2026-09-29'], ['2026-10-09'], ['2026-10-12'], ['2026-12-07', '2026-12-08'], ['2026-12-22', '2027-01-06'], ['2027-02-19'], ['2027-03-19'], ['2027-03-25', '2027-04-05'], ['2027-05-03']];
const lectivo = f => f >= COLE_DESDE && f <= COLE_HASTA && new Date(f + 'T12:00').getDay() % 6 !== 0
  && !listaFestivos().includes(f) && !NO_LECTIVOS.some(([de, a = de]) => f >= de && f <= a);
const manana = k => !!k && (k.c === 'M' || k.c2 === 'M');
const SIN_COLE = ['A-12','A-15']; // no firmaron el convenio: se van a su hora y no la cobran
// La cobran los agentes de mañana ordinaria. Un extra de mañana, solo si completa el binomio;
// si hay más extras que huecos no se pone sola y la añade el inspector
function haceCole(a, fecha) {
  if (a[0] !== 'A' || SIN_COLE.includes(a) || !lectivo(fecha)) return false;
  const de = x => celda_(x, fecha);
  if (manana(de(a))) return acabado(fecha, 'TM');
  if (!(de(a)?.x || '').includes('M') || !acabado(fecha, 'TM', true)) return false;
  const huecos = 2 - AGENTES.filter(x => manana(de(x))).length;
  return huecos > 0 && AGENTES.filter(x => !SIN_COLE.includes(x) && !manana(de(x)) && (de(x)?.x || '').includes('M')).length <= huecos;
}
function coleDe(a, prefijo, puestos) {
  const hora = horaDe(a, 0);
  if (!hora) return [];
  return celdasDe(a, prefijo).map(([k]) => k.slice(a.length + 1))
    .filter(f => haceCole(a, f) && !puestos.some(c => c.fecha === f && c.texto === NOMBRE_COLE))
    .map(fecha => ({ k:'p_' + fecha, fecha, texto:NOMBRE_COLE, importe:redondo(hora, 30), min:30, tipo:0, hora }));
}

// Todos los ingresos de un periodo, incluidos los anulados (cada uno con su clave para anular o recuperar)
function ingresos(a, prefijo) {
  const jefe = gestor(), fuera = anuladosDe(a);
  const turnos = hechosDe(a, prefijo).reverse().map(t => {
    const id = lista().find(([, o]) => o.agente === a && o.fecha === t.fecha && o.turno === t.turno)?.[0];
    return { ...t, ...valorar(t, a), k:`x_${t.fecha}_${t.turno}`, motivo:jefe && id ? motivoDe(id) || '' : '' };
  });
  const ordinarios = ordinariosDe(a, prefijo);
  const especiales = [...turnos.filter(esEspecial).map(t => ({ ...t, extra:true })), ...ordinarios.filter(esEspecial)]
    .map(t => ({ ...t, k:`e_${t.fecha}_${t.turno}`, grat:gratificacion(t) })).sort((x, y) => x.fecha.localeCompare(y.fecha) || POS[x.turno] - POS[y.turno]);
  // Jefatura (solo agentes): cada noche del cuadrante, más las que añada el inspector en otra fecha
  const agente = a[0] === 'A';
  const noches = ordinarios.filter(t => agente && t.turno === 'TN' && t.fecha >= JEF_DESDE).map(t => ({ k:'j_' + t.fecha, fecha:t.fecha, turno:'Noche', importe:importeDe('jef') }));
  const esJef = c => c.texto === IMPORTES.jef[2];
  const puestos = Object.entries(dato('conceptos')?.[clave(a)] || {}).filter(([, c]) => c.fecha.startsWith(prefijo))
    .map(([id, c]) => ({ ...c, id, k:'c_' + id })).sort((x, y) => x.fecha.localeCompare(y.fecha));
  const jefaturas = [...noches, ...puestos.filter(c => agente && esJef(c) && !noches.some(n => n.fecha === c.fecha)).map(c => ({ k:c.k, fecha:c.fecha, turno:'-', importe:+c.importe }))]
    .sort((x, y) => x.fecha.localeCompare(y.fecha));
  const prolongaciones = [...puestos.filter(c => c.min), ...coleDe(a, prefijo, puestos)].sort((x, y) => x.fecha.localeCompare(y.fecha)), conceptos = puestos.filter(c => !c.min && !esJef(c));
  const marca = l => l.map(x => ({ ...x, anulado:!!fuera[x.k] }));
  return { turnos:marca(turnos), especiales:marca(especiales), jefaturas:marca(jefaturas), prolongaciones:marca(prolongaciones), conceptos:marca(conceptos) };
}
// Lo que se cobra: sin lo anulado
function datosDe(a, prefijo) {
  const todo = ingresos(a, prefijo), g = { a };
  Object.entries(todo).forEach(([n, l]) => g[n] = l.filter(x => !x.anulado));
  g.keys = Object.values(todo).flat().filter(x => !x.anulado).map(x => x.k);
  g.especiales = g.especiales.map(t => t.extra ? { ...t, sumado:g.turnos.some(x => x.fecha === t.fecha && x.turno === t.turno) ? t.precio : '-' } : t);
  g.importe = suma(g.turnos.map(t => t.precio)); g.especial = suma(g.especiales.map(t => t.grat));
  g.jef = suma(g.jefaturas.map(j => j.importe)); g.prol = suma(g.prolongaciones.map(c => +c.importe)); g.otros = suma(g.conceptos.map(c => +c.importe));
  g.total = suma([g.importe, g.especial, g.jef, g.prol, g.otros]);
  return g;
}

function modelo(prefijo, titulo, firma = 'El Inspector Jefe', solo) {
  const jefe = gestor() && !solo, u = solo || yo;
  const gente = (jefe ? TODOS() : [u]).map(a => datosDe(a, prefijo)).filter(hayIngresos);
  const partes = [], nombre = a => `${a[0] === 'A' ? 'Agente' : a[0] === 'O' ? 'Oficial' : a === 'J-1' ? 'Inspector Jefe' : 'Inspector'} ${a}`;
  const col = (t, u, eur) => ({ t, u, eur });
  const apartado = (rotulo, cols, filas) => partes.push({ h2:rotulo }, { cols, filas });
  // Si en el periodo hay servicios de antes y de después del cambio, van separados y con su subtotal
  const detalle = g => {
    const c = CAMBIOS[g.a], listas = ['turnos', 'especiales', 'jefaturas', 'prolongaciones', 'conceptos'];
    if (!c || !listas.some(n => g[n].some(x => x.fecha < c.desde))) return tablas(g);
    const dm = f => f.split('-').reverse().slice(0, 2).join('/'), vispera = new Date(Date.parse(c.desde) - 864e5).toISOString().slice(0, 10);
    const tramos = [[`COMO AGENTE ${c.antes}, HASTA EL ${dm(vispera)}`, x => x.fecha < c.desde], [`COMO OFICIAL ${g.a}, DESDE EL ${dm(c.desde)}`, x => x.fecha >= c.desde]].map(([rotulo, vale]) => {
      const t = { a:g.a, ...Object.fromEntries(listas.map(n => [n, g[n].filter(vale)])) };
      t.importe = suma(t.turnos.map(x => x.precio)); t.especial = suma(t.especiales.map(x => x.grat)); t.jef = suma(t.jefaturas.map(x => x.importe));
      t.prol = suma(t.prolongaciones.map(x => +x.importe)); t.otros = suma(t.conceptos.map(x => +x.importe));
      t.total = suma([t.importe, t.especial, t.jef, t.prol, t.otros]);
      return { rotulo, t };
    }).filter(x => listas.some(n => x.t[n].length));
    tramos.forEach(x => tablas(x.t, ' · ' + x.rotulo));
    apartado('TOTAL POR PERIODO', [col('Periodo', 12), col('Importe €', 4, true)], tramos.map(x => ({ c:[x.rotulo, x.t.total] })));
  };
  const tablas = (g, cola = '') => {
    if (g.turnos.length) apartado('TURNOS EXTRAORDINARIOS' + cola, [col('Fecha', 3), col('Turno', 2), col('Tipo', 4), col('Horas', 2), col('€/hora', 2, true), col('Turno €', 3, true)],
      [...g.turnos.flatMap(t => [{ c:[fechaCorta(t.fecha), TURNOS[t.turno] + (esEspecial(t) ? ' *' : ''), TIPOS[t.i], 8, t.hora, t.precio] }, ...(t.motivo ? [{ nota:'Motivo: ' + t.motivo }] : [])]),
        { c:['Subtotal', '', '', g.turnos.length * 8, '', g.importe], suma:true }]);
    if (g.especiales.length) apartado('SERVICIOS DE ESPECIAL CONSIDERACIÓN' + cola, [col('Fecha', 3), col('Turno', 2), col('Servicio', 4), col('Gratificación €', 4, true), col('Turno ya sumado €', 3, true)],
      [...g.especiales.map(t => ({ c:[fechaCorta(t.fecha), TURNOS[t.turno], t.extra ? 'Extraordinario' : 'Ordinario', t.grat, t.extra ? t.sumado : '-'] })),
        { c:['Suma', '', `${g.especiales.length} ${g.especiales.length === 1 ? 'servicio' : 'servicios'}`, g.especial, ''], suma:true }]);
    if (g.jefaturas.length) apartado('JEFATURA DE SERVICIO' + cola, [col('Fecha', 6), col('Turno', 6), col('Importe €', 4, true)],
      [...g.jefaturas.map(j => ({ c:[fechaCorta(j.fecha), j.turno, j.importe] })),
        { c:['Suma', `${g.jefaturas.length} ${g.jefaturas.length === 1 ? 'servicio' : 'servicios'}`, g.jef], suma:true }]);
    if (g.prolongaciones.length) apartado('PROLONGACIÓN DE JORNADA' + cola, [col('Fecha', 3), col('Tipo', 5), col('Duración', 3), col('€/hora', 2, true), col('Importe €', 3, true)],
      [...g.prolongaciones.map(c => ({ c:[fechaCorta(c.fecha), TIPOS[c.tipo], duracion(c.min), +c.hora, +c.importe] })), { c:['Suma', '', duracion(g.prolongaciones.reduce((n, c) => n + c.min, 0)), '', g.prol], suma:true }]);
    if (g.conceptos.length) apartado('OTROS CONCEPTOS' + cola, [col('Fecha', 3), col('Concepto', 9), col('Importe €', 4, true)],
      [...g.conceptos.map(c => ({ c:[fechaCorta(c.fecha), c.texto, +c.importe] })), { c:['Suma', '', g.otros], suma:true }]);
  };
  if (jefe) {
    // Primero el detalle de cada uno; al final, el resumen y las firmas
    partes.push({ h1:'VALORACIÓN DE SERVICIOS EXTRAORDINARIOS', sub:'Detalle por funcionario', hoja:'Detalle' });
    gente.forEach((g, n) => {
      partes.push({ h1:nombre(g.a).toUpperCase(), sub:titulo, salto:n > 0 });
      detalle(g);
      partes.push({ total:[`TOTAL BRUTO ${g.a}`, g.total] });
    });
    const cifras = l => ['importe', 'especial', 'jef', 'prol', 'otros', 'total'].map(k => suma(l.map(g => g[k])));
    const filas = [];
    [['mandos', MANDOS], ['agentes', AGENTES]].forEach(([n, grupo]) => {
      const l = gente.filter(g => grupo.includes(g.a));
      if (l.length) filas.push(...l.map(g => ({ c:[g.a, ...cifras([g])] })), { c:[`Total ${n}`, ...cifras(l)], suma:true });
    });
    filas.push({ c:['TOTAL', ...cifras(gente)], suma:true });
    partes.push({ h1:'RESUMEN Y TOTALES', sub:titulo, salto:true, hoja:'Resumen' });
    apartado('RESUMEN POR FUNCIONARIO', [col('Funcionario', 2), col('Turnos €', 3, true), col('Especial €', 3, true), col('Jefat. €', 2, true), col('Prolong. €', 2, true), col('Otros €', 2, true), col('Total €', 2, true)], filas);
    partes.push({ total:['IMPORTE TOTAL BRUTO', suma(gente.map(g => g.total))] }, { firmas:[firma, 'Conforme'] });
  } else if (gente.length) {
    const g = gente[0];
    partes.push({ h1:`MIS SERVICIOS EXTRAORDINARIOS · ${u}`, sub:titulo, hoja:'Resumen' });
    detalle(g);
    apartado('RESUMEN', [col('Apartado', 12), col('Importe €', 4, true)], [['Turnos extraordinarios', g.importe], ['Servicios de especial consideración', g.especial],
      ['Jefatura de servicio', g.jef], ['Prolongación de jornada', g.prol], ['Otros conceptos', g.otros]].filter(([, v]) => v).map(c => ({ c })));
    partes.push({ total:['TOTAL BRUTO', g.total] });
  }
  const hayEsp = gente.some(g => g.especiales.length);
  const pie = `${jefe ? 'Documento interno' : 'Resumen personal orientativo, sin valor de certificado'} · Importes brutos${prefijo < '2026-12' ? ' · Enero a noviembre de 2026 calculado del cuadrante: sin juicios ni otros conceptos' : ''}${hayEsp ? ' · * Especial consideración' : ''} · Generado el ${new Date().toLocaleString('es-ES', { day:'numeric', month:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' })}`;
  return { partes, pie, vacio:!gente.length, gente };
}
// El informe general lo firma el Inspector Jefe o, si no está, el Jefe Accidental: se elige al sacarlo
function pedirFirma(formato, prefijo) {
  ventana(`<p><b>¿Quién firma el informe?</b></p><div class="botones firmas"><button type="button" class="pri" data-f="El Inspector Jefe">El Inspector Jefe</button><button type="button" data-f="El Jefe Accidental">El Jefe Accidental</button></div><div class="botones"><button type="button" data-h="cerrar">Cancelar</button></div>`);
  document.querySelectorAll('#hoja [data-f]').forEach(b => b.onclick = () => { $('#hoja').close(); informe(formato, prefijo, b.dataset.f); });
}
// «solo» saca el resumen personal de un funcionario (el visto bueno de los mandos)
function informe(formato, prefijo, firma, solo) {
  const u = solo || (gestor() ? '' : yo);
  if (!dato('tarifas')?.A || (u ? u[0] !== 'A' && !precioDe(u) : !dato('precios'))) return alert('Todavía no están puestos los precios. Se ponen en Gestión › Precios.');
  const titulo = prefijo.length === 4 ? `Año ${prefijo}` : nomMes(prefijo);
  const m = conHistorico(() => modelo(prefijo, titulo, firma, solo));
  if (m.vacio) return alert('No hay nada que cobrar en ese periodo.');
  if (!u && !firma) return pedirFirma(formato, prefijo);
  vistaPrevia(m, titulo, `Extras ${u || 'todos'} ${prefijo}`, formato);
}
// ---------- Vista previa: la hoja en pantalla antes de descargar nada ----------
const FORMATOS = {
  pdf:['PDF', 'pdf', 'pdf', 'application/pdf'],
  word:['Word', 'docx', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  excel:['Excel', 'xlsx', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
};
function hojasHTML(partes, pie, area) {
  const hojas = [''], mete = h => hojas[hojas.length - 1] += h;
  partes.forEach((p, i) => {
    if (p.h1) {
      if (i && p.salto) hojas.push('');
      mete(`<h3>${esc(p.h1)}</h3>${p.sub ? `<p class="sub">${esc(p.sub)}</p>` : ''}`);
    } else if (p.franja) {
      mete(`<div class="franja_">${p.franja.map(([et, v]) => `<span><b>${esc(et)}:</b> ${esc(v)}</span>`).join('')}</div>`);
    } else if (p.h2) mete(`<h4>${esc(p.h2)}</h4>`);
    else if (p.cols) mete(`<table><colgroup>${p.cols.map(c => `<col style="width:${c.u / 16 * 100}%">`).join('')}</colgroup><tr>${p.cols.map(c => `<th>${esc(c.t)}</th>`).join('')}</tr>`
      + p.filas.map(f => f.nota ? `<tr><td class="nota" colspan="${p.cols.length}">${esc(f.nota)}</td></tr>`
        : `<tr class="${f.suma ? 'suma' : ''}">${f.c.map((v, k) => `<td class="${p.cols[k].eur ? 'eur' : ''}">${esc(typeof v === 'number' && p.cols[k].eur ? INF.dinero(v) : v)}</td>`).join('')}</tr>`).join('') + '</table>');
    else if (p.total) mete(`<div class="total"><span>${esc(p.total[0])}</span><span>${INF.totalTexto(p.total)}</span></div>`);
    else if (p.firmas) mete(`<div class="firmas_">${p.firmas.map(f => `<span>${esc(f)}</span>`).join('')}</div>`);
  });
  return hojas.map((h, i) => `<div class="pagina"><div class="membrete"><img src="escudo.png" alt=""><div><b>POLICÍA LOCAL DE SAN MIGUEL DE SALINAS</b><small>Ayuntamiento de San Miguel de Salinas (Alicante)<br>${esc(area || 'Bolsa de servicios extraordinarios')}</small></div></div>${h}<div class="pie_">${esc(pie)}${hojas.length > 1 ? ` · ${i + 1} de ${hojas.length}` : ''}</div></div>`).join('');
}
function vistaPrevia(m, titulo, nombre, elegido) {
  let d = $('#previa');
  if (!d) { document.body.insertAdjacentHTML('beforeend', '<dialog id="previa"></dialog>'); d = $('#previa'); }
  d.innerHTML = `<div class="cab"><b>Vista previa · ${esc(titulo.toLowerCase())}</b><button type="button" data-v-cerrar aria-label="Cerrar">✕</button></div>
    <div class="papel">${hojasHTML(m.partes, m.pie, m.area)}</div><p class="mu">Desliza para verla entera · toca la hoja para ampliar</p>
    <div class="descargas">${Object.entries(FORMATOS).map(([k, [t]]) => `<button type="button" class="${k === elegido ? 'pri' : ''}" data-f="${k}">⤓ ${t}</button>`).join('')}</div>`;
  const papel = d.querySelector('.papel');
  // La hoja se dibuja a su ancho real y se encoge para que quepa; al tocarla se ve al 100 %
  const ajusta = grande => papel.querySelectorAll('.pagina').forEach(p => p.style.zoom = grande ? 1 : Math.min(1, (papel.clientWidth) / 560));
  let grande = false;
  papel.onclick = () => { grande = !grande; ajusta(grande); };
  d.onclick = ev => {
    if (ev.target.closest('[data-v-cerrar]')) return d.close();
    const f = ev.target.closest('[data-f]')?.dataset.f;
    if (!f) return;
    const [, ext, hacer, tipo] = FORMATOS[f];
    INF.area(m.area); const datos = INF[hacer](m.partes, m.pie); INF.area();
    entregar(`${nombre}.${ext}`, datos, tipo);
  };
  d.open || d.showModal();
  ajusta(false);
  papel.scrollTo(0, 0);
  document.activeElement?.blur?.();
}

// ---------- Precios (solo el inspector) ----------
let editaPrecios = false, verFestivos = false;
const FILAS_PRECIO = ['Diurno laboral', 'Festivo o noche laboral', 'Noche festiva'];
function panelPrecios() {
  const t = dato('tarifas') || {}, pr = { A:t.A, ...(dato('precios') || {}) };
  const ed = editaPrecios, val = v => v > 0 || v === 0 ? num2(v) : '';
  const entrada = (n, v, rot) => `<input name="${n}" inputmode="decimal" aria-label="${rot}" value="${val(v)}">`;
  const tabla = `<div class="tb"><div class="h"></div><div class="h">AGENTE</div><div class="h">OFICIAL</div><div class="h">INSP.</div>${FILAS_PRECIO.map((n, i) => `<div class="n">${n}</div>${Object.keys(CATEGORIAS).map(c => ed
    ? `<div>${entrada(`${c}t${i}`, pr[c]?.t?.[i], `${CATEGORIAS[c]}, ${n}, turno`)}${entrada(`${c}h${i}`, pr[c]?.h?.[i], `${CATEGORIAS[c]}, ${n}, hora`)}</div>`
    : `<div><b>${val(pr[c]?.t?.[i]) || '—'} €</b><small>${val(pr[c]?.h?.[i]) || '—'} €/h</small></div>`).join('')}`).join('')}</div>`;
  const otros = `<div class="ot">${Object.entries(IMPORTES).map(([k, [n]]) => `<div><span>${n}</span>${ed ? entrada('o_' + k, importeDe(k), n) : `<b>${num2(importeDe(k))} €</b>`}</div>`).join('')}<div><span>Prolong. colegio 30 min</span><b>${pr.A ? num2(redondo(+pr.A.h[0], 30)) : '—'} €</b></div></div>`;
  const dias = listaFestivos().split(/\s+/).filter(Boolean);
  if (ed) return `<form id="precios" class="pz">${tabla}<p class="pie">Arriba, turno de 8 h · abajo, por hora</p>${otros}
    <label class="festivos"><span>Festivos además de sábados y domingos (año-mes-día)</span><textarea name="festivos" rows="4">${esc(listaFestivos())}</textarea></label>
    <div class="bt"><button type="button" data-a="cancelarprecios">Cancelar</button><button class="pri">Guardar</button></div></form>`;
  return `<div class="pz">${tabla}<p class="pie">Grande: turno de 8 h · pequeño: por hora</p>${otros}
    <button type="button" class="fe" data-a="festivos" aria-expanded="${verFestivos}"><span>Festivos (además de sáb. y dom.)</span><b>${dias.length} ${verFestivos ? '▴' : '›'}</b></button>
    ${verFestivos ? `<p class="mu">${dias.map(fechaCorta).map((d, i) => `${d} ${dias[i].slice(0, 4)}`).join(' · ')}</p>` : ''}
    <div class="bt"><button type="button" data-a="editarprecios">✎ Editar precios</button></div></div>`;
}
function guardarPrecios(form, f) {
  const n = k => Number(String(f[k] ?? '').replace(',', '.'));
  const cat = c => ({ h:[0, 1, 2].map(i => n(`${c}h${i}`)), t:[0, 1, 2].map(i => n(`${c}t${i}`)) });
  const cats = { A:cat('A'), O:cat('O'), J:cat('J') };
  const mal = Object.entries(cats).filter(([, p]) => [...p.h, ...p.t].some(v => !(v > 0))).map(([c]) => CATEGORIAS[c]);
  const otros = Object.fromEntries(Object.keys(IMPORTES).map(k => [k, n('o_' + k)]));
  if (mal.length || Object.values(otros).some(v => !(v >= 0))) return alert(`Revisa los precios${mal.length ? ' de ' + mal.join(', ') : ''}: faltan cifras.`);
  editaPrecios = false; document.activeElement.blur();
  ponerDato('tarifas', { A:cats.A, otros, festivos:(f.festivos.match(/\d{4}-\d\d-\d\d/g) || []).join(' ') });
  ponerDato('privado/precios', { O:cats.O, J:cats.J });
  pintar();
}

// ---------- Comprobar cuadrante ----------
function desfases(prefijo) {
  const drive = dato('drive') || {}, de = k => { const m = k || {}; return [m.c || 'L', m.c2 || '', m.x || ''].join('|'); };
  const ver = k => { const [c, c2, x] = de(k).split('|'); return (c === 'L' ? 'libre' : etq(c) + c2) + (x ? ` + extra ${x}` : ''); };
  const dentro = k => k.split('_')[1].startsWith(prefijo);
  // Solo los meses que han llegado del Drive
  const meses = new Set(Object.keys(drive).map(k => k.split('_')[1].slice(0, 7)));
  const claves = [...new Set([...Object.keys(drive), ...Object.keys(estado.cambios || {})])].filter(k => dentro(k) && meses.has(k.split('_')[1].slice(0, 7))).sort();
  const distintos = claves.filter(k => de(drive[k]) !== de(estado.cambios?.[k]))
    .map(k => { const [a, f] = k.split('_'); return [`${a} · ${dia(f)}`, `Drive: ${ver(drive[k])} · App: ${ver(estado.cambios?.[k])}`]; });
  const elegidos = lista().filter(([, o]) => AGENTES.includes(o.agente) && o.fecha.startsWith(prefijo) && meses.has(o.fecha.slice(0, 7)));
  const faltan = elegidos.filter(([, o]) => !(drive[o.agente + '_' + o.fecha]?.x || '').includes(o.turno[1]))
    .map(([, o]) => [`${o.agente} · ${TURNOS[o.turno]} · ${dia(o.fecha)}`, 'Elegido en la app, no está en el Drive']);
  const sobran = Object.keys(drive).filter(k => dentro(k) && AGENTES.includes(k.split('_')[0])).sort().flatMap(k => {
    const [a, f] = k.split('_');
    return [...(drive[k].x || '')].filter(l => !elegidos.some(([, o]) => o.agente === a && o.fecha === f && o.turno === 'T' + l)).map(l => {
      const otro = elegidos.find(([, o]) => o.fecha === f && o.turno === 'T' + l && !(drive[o.agente + '_' + f]?.x || '').includes(l))?.[1].agente;
      return [`${a} · ${TURNOS['T' + l]} · ${dia(f)}`, otro ? `Lo eligió ${otro} en la app` : 'Está en el Drive y nadie lo eligió en la app'];
    });
  });
  return { meses, grupos:[['CUADRANTES DISTINTOS', 'distinto', distintos], ['FALTA EN EL DRIVE', 'falta', faltan], ['DE MÁS EN EL DRIVE', 'sobra', sobran]] };
}
function ventana(html) {
  const h = $('#hoja');
  h.innerHTML = `<form method="dialog">${html}</form>`;
  h.onclick = ev => { if (ev.target === h || ev.target.closest('[data-h="cerrar"]')) h.close(); };
  h.open || h.showModal();
}
function comprobar(prefijo) {
  const { meses, grupos } = desfases(prefijo), titulo = prefijo.length === 4 ? `Año ${prefijo}` : nomMes(prefijo);
  const hay = [...meses].some(m => m.startsWith(prefijo));
  const total = grupos.reduce((s, [, , l]) => s + l.length, 0);
  const cuerpo = !hay ? `<p><b>No hay datos del Drive de ${esc(titulo.toLowerCase())}</b></p><p class="mu">Hace falta el script nuevo en la hoja. Se envían los meses desde el anterior al actual en adelante.</p>`
    : !total ? `<p><b class="ok">✓ Sin desfases</b></p><p class="mu">${esc(titulo)}: el Drive y la app coinciden.</p>`
    : `<p><b>${total} ${total === 1 ? 'desfase encontrado' : 'desfases encontrados'}</b></p><p class="mu">${esc(titulo)}. Revísalos antes de sacar los informes.</p>`
      + grupos.filter(([, , l]) => l.length).map(([n, c, l]) => `<div class="desf ${c}">${n} (${l.length})</div>${l.map(([a, b]) => `<div class="linea"><b>${esc(a)}</b><div class="mu">${esc(b)}</div></div>`).join('')}`).join('');
  ventana(`${cuerpo}<div class="botones"><button type="button" class="pri" data-h="cerrar">Revisado</button></div>`);
}
function elegirMes() {
  const meses = [...new Set(Object.keys(dato('drive') || {}).map(k => k.split('_')[1].slice(0, 7)))].sort(), hoy = iso(new Date()).slice(0, 7);
  if (!meses.length) return comprobar(hoy);
  ventana(`<p><b>¿Qué mes quieres comprobar?</b></p><select id="mescomprobar">${meses.map(m => `<option value="${m}" ${m === hoy ? 'selected' : ''}>${nomMes(m)}</option>`).join('')}</select>
    <div class="botones"><button type="button" data-h="cerrar">Cancelar</button><button type="button" class="pri" id="vermescomprobar">Comprobar</button></div>`);
  $('#vermescomprobar').onclick = () => comprobar($('#mescomprobar').value);
}
const HORAS = { TM:'06:00 a 14:00', TT:'14:00 a 22:00', TN:'22:00 a 06:00' }; // turnos extra: 8 horas
const cuantos = (l, k) => l.filter(t => t.turno === k).length;
const plural = n => n === 1 ? 'turno' : 'turnos';
const barra = l => `<div class="barra3">${['TM','TT','TN'].filter(k => cuantos(l, k)).map(k => `<i class="${k}" style="flex:${cuantos(l, k)}"></i>`).join('')}</div>`;
const tres = l => `<div class="tres">${['TM','TT','TN'].map(k => `<div><b>${cuantos(l, k)}</b><span class="mu"><i class="punto ${k}"></i>${TURNOS[k]}</span></div>`).join('')}</div>`;
const desplegable = (id, clase, cabeza, html) => `<details class="${clase}" data-sec="${id}" ${abiertas.has(id) ? 'open' : ''}><summary>${cabeza}</summary>${html}</details>`;
const botones = p => `<div class="botones formatos"><button class="pri" data-a="pdf" data-p="${p}">PDF</button><button data-a="word" data-p="${p}">Word</button><button data-a="excel" data-p="${p}">Excel</button></div>`;
function ficha(t) {
  const d = new Date(t.fecha + 'T12:00'), mes = d.toLocaleDateString('es-ES', { month:'short' }).replace('.', '');
  const pie = [HORAS[t.turno], esEspecial(t) ? '★ Especial' : ''].filter(Boolean).join(' · ');
  const nota = gestor() && t.motivo ? `Motivo: ${t.motivo}` : '';
  return `<div class="dia"><div class="cal"><b>${d.getDate()}</b><small>${mes}</small></div><div class="crece"><b>${mayus(d.toLocaleDateString('es-ES', { weekday:'long' }))}</b><div class="mu">${pie}</div>${nota ? `<div class="mu">${esc(nota)}</div>` : ''}</div><span class="chip ${t.turno}">${TURNOS[t.turno]}</span></div>`;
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
  const anios = [...new Set([actual, ...todo.map(t => t.fecha.slice(0, 4)), ...Object.keys(estado.cambios || {}).map(k => k.split('_')[1].slice(0, 4))])].filter(y => y <= actual).sort().reverse();
  const anio = anios.includes(anioSel) ? anioSel : actual;
  const historico = (jefe ? TODOS() : [yo]).flatMap(a => extrasHistoricos(a).map(t => ({ ...t, agente:a })));
  const delAnio = [...todo, ...historico].filter(t => t.fecha.startsWith(anio)), delMes = todo.filter(t => t.fecha.startsWith(mesHoy));
  const sinHacer = jefe ? 0 : misExtras(yo).filter(t => t.fecha >= hoy).length;
  const nombreHoy = nomMes(mesHoy).replace(' de ', ' '), mesSolo = nombreHoy.split(' ')[0];
  const lado = jefe ? `<div class="lado"><div class="mu">AÑO ${anio}</div><b>${delAnio.length}</b><div class="mu">${plural(delAnio.length)}</div></div>` : '';
  const gente = jefe ? TODOS() : [yo], datos = gente.map(a => datosDe(a, mesHoy)), cuenta = f => datos.reduce((n, g) => n + f(g).length, 0);
  const conJefatura = jefe || yo[0] === 'A';
  const bocadillos = `<div class="${conJefatura ? 'tres_' : 'dos'}"><div><b>${cuenta(g => g.prolongaciones)}</b>Prolonga&shy;ciones</div><div><b>${cuenta(g => g.conceptos.filter(esJuicio))}</b>Juicios</div>${conJefatura ? `<div><b>${cuenta(g => g.jefaturas)}</b>Jefatura de servicio</div>` : ''}</div>`;
  const porMes = [...Array(12)].map((_, i) => delAnio.filter(t => +t.fecha.slice(5, 7) === i + 1).length), tope = Math.max(...porMes, 1);
  return `${miCuadrante()}${anios.length > 1 ? `<label class="campo"><span>Año</span><select name="anio">${anios.map(y => `<option ${y === anio ? 'selected' : ''}>${y}</option>`).join('')}</select></label>` : ''}
    <div class="card heroe"><div class="fila"><div><div class="mu">${jefe ? '' : yo + ' · '}${nombreHoy.toUpperCase()}</div><b class="grande">${delMes.length}</b><div class="mu">${plural(delMes.length)} ${delMes.length === 1 ? 'realizado' : 'realizados'}</div></div>${lado}</div>${barra(delMes)}${tres(delMes)}${bocadillos}</div>
    ${sinHacer ? `<p class="mu">Adjudicados y aún sin realizar: ${sinHacer}.</p>` : ''}
    ${avisoDescuadre()}
    <div class="card"><div class="fila"><b>${jefe ? 'Año' : 'Tu año'} ${anio}</b><b class="oro">${delAnio.length} ${plural(delAnio.length)}</b></div>
      <div class="meses">${porMes.map((n, i) => `<div title="${n}"><span>${n || ''}</span><i class="${n ? 'hay' : ''}" style="height:${n ? Math.max(8, n / tope * 56) : 3}px"></i>${'EFMAMJJASOND'[i]}</div>`).join('')}</div>${botones(anio)}</div>
    <h3>${jefe ? 'Por funcionario · ' : ''}${mesSolo}</h3>
    <div class="card">${jefe ? porAgentes(delMes, mesHoy) + '<p class="mu">Toca un funcionario para ver sus días.</p>' : delMes.map(ficha).join('') || '<p class="mu">Todavía no hay turnos extra realizados este mes.</p>'}${botones(mesHoy)}</div>
    ${anios.slice().filter(y => y >= '2026').map(y => mesesDe(y, mesHoy, jefe, [...todo, ...historico])).join('')}`;
}
// ---------- Histórico mes a mes ----------
const extrasHistoricos = a => Object.entries(historicoUnido()).filter(([k, h]) => k.startsWith(a + '_') && h.x && enHistorico(k.slice(a.length + 1)))
  .flatMap(([k, h]) => [...h.x].reverse().map(l => ({ fecha:k.slice(a.length + 1), turno:'T' + l }))).sort((x, y) => y.fecha.localeCompare(x.fecha));
const esJuicio = c => [IMPORTES.cj1[2], IMPORTES.cj2[2], IMPORTES.cj3[2]].includes(c.texto);
const linea = (t, d) => `<div class="hdia"><span>${esc(t)}</span><span class="mu">${esc(d)}</span></div>`;
function mesesDe(y, mesHoy, jefe, extras) {
  const gente = jefe ? TODOS() : [yo];
  const meses = [...Array(12)].map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`).filter(m => m < mesHoy).reverse().map(m => {
    const l = extras.filter(t => t.fecha.startsWith(m)).sort((x, y) => y.fecha.localeCompare(x.fecha));
    const antiguo = enHistorico(m + '-01');
    const datos = conHistorico(() => gente.map(a => datosDe(a, m)));
    const nJef = datos.reduce((n, g) => n + g.jefaturas.length, 0), nProl = datos.reduce((n, g) => n + g.prolongaciones.length, 0);
    const otros = antiguo ? [] : datos.flatMap(g => [...g.prolongaciones, ...g.conceptos.filter(esJuicio)].map(c => ({ ...c, a:g.a }))).sort((x, y) => x.fecha.localeCompare(y.fecha));
    const hayTurnos = antiguo && gente.some(a => Object.keys(historicoUnido()).some(k => k.startsWith(a + '_' + m)));
    if (!l.length && !otros.length && !hayTurnos) return '';
    const cuerpo = (l.length ? (jefe ? porAgentes(l, 'h' + m) : l.map(ficha).join('')) : '<p class="mu">Sin turnos extra.</p>')
      + otros.map(c => linea(`${fechaCorta(c.fecha)} · ${jefe ? c.a + ' · ' : ''}${c.texto}${c.min ? ' ' + duracion(c.min) : ''}`, '')).join('')
      + (antiguo ? linea('Jefatura de servicio', String(nJef)) + linea('Prolongaciones de colegio', String(nProl)) + '<p class="mu">Juicios y otros conceptos: sin datos antes de diciembre de 2026.</p>' : '')
      + botones(m);
    return desplegable('h' + m, 'sub', `<b>${nomMes(m).split(' ')[0]}</b><span class="mu">${l.length} extra${l.length === 1 ? '' : 's'}</span>`, cuerpo);
  }).join('');
  return meses ? desplegable('anio' + y, 'card', `<b>${y}</b><span class="mu">mes a mes</span>`, meses) : '';
}
const TEXTO_TURNO = { V:'Vacaciones', AP:'Asuntos propios', VANT:'Vacaciones por antigüedad', APANT:'Asuntos propios por antigüedad', LD:'Libre Disposición', CP:'Compensación', HF:'Horas de Formación', EX:'Examen' };
const diasMes = m => Array.from({ length:new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate() }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`);
// ---------- Mi cuadrante (solo lectura) y permisos ----------
let mesMio = EN_LINEA ? new Date(new Date().getFullYear(), new Date().getMonth(), 1) : new Date(2026, 11, 1), verA = '';
const aQuien = () => gestor() ? verA || miCodigo() : yo;
const elegirQuien = () => gestor() ? `<label class="campo ancho"><span>Funcionario</span><select name="vera">${TODOS().map(a => `<option ${a === aQuien() ? 'selected' : ''}>${a}</option>`).join('')}</select></label>` : '';
function miCuadrante() {
  const a = aQuien(), m = iso(mesMio).slice(0, 7), hueco = (new Date(m + '-01T12:00').getDay() + 6) % 7;
  const dias = diasMes(m).map((f, i) => {
    const k = casilla(a, f), c = !gestor() && PRIVADOS.includes(k.c) ? 'ND' : k.c;
    const t = k.x || (c === 'L' ? '' : c === 'MT' ? 'M/T' : etq(c) + k.c2);
    return `<span class="${k.x ? 'ex' : 'k-' + c}"><em>${i + 1}</em>${esc(t) || '&nbsp;'}</span>`;
  }).join('');
  return `<div class="card micua">${elegirQuien()}<div class="fila"><button type="button" data-a="micua" data-n="-1" aria-label="Mes anterior">‹</button><b>Mi cuadrante · ${nomMes(m).replace(' de ', ' ')}</b><button type="button" data-a="micua" data-n="1" aria-label="Mes siguiente">›</button></div>
    <div class="mc">${['L','M','X','J','V','S','D'].map(d => `<small>${d}</small>`).join('')}${'<i></i>'.repeat(hueco)}${dias}</div></div>`;
}
const PERMISOS = ['V','AP','VANT','APANT','LD','CP','HF','EX'];
const permisosDe = a => PERMISOS.filter(c => esInspector(a) ? c !== 'LD' : c !== 'V' && c !== 'AP');
const fichaPermiso = (a, anio) => dato('permisos')?.[anio]?.[cuenta(a)];
// Los permisos de un año se gastan hasta el 31 de enero siguiente; los exámenes cuentan en el año en que son
const anioDePermiso = d => String(d.getFullYear() - (d.getMonth() === 0 ? 1 : 0));
function diasPermiso(a, anio) {
  const l = [], sig = Number(anio) + 1, r = fichaPermiso(a, anio), quita = r?.quita || {}, nuevo = fichaPermiso(a, String(sig))?.enero || {};
  for (const mes_ of [...Array(12)].map((_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`).concat(`${sig}-01`))
    diasMes(mes_).forEach(f => {
      const c = casilla(a, f).c, enero = f.slice(5, 7) === '01', propio = f.startsWith(anio);
      if (!PERMISOS.includes(c) || tipoDe(a, quita[f]) === c) return;
      if (c === 'EX' ? propio : !enero ? true : propio ? tipoDe(a, r?.enero?.[f]) === c : tipoDe(a, nuevo[f]) !== c) l.push({ f, c });
    });
  // Días puestos desde Gestión que no salen en el cuadrante
  Object.entries(r?.extra || {}).forEach(([id, x]) => l.push({ f:x.f, c:tipoDe(a, x.c), id }));
  return l.sort((x, y) => x.f.localeCompare(y.f));
}
// Vacaciones de más: art. 11 del Acuerdo (15, 20, 25 y 30 años). Asuntos propios: DA 14.ª TREBEP, desde el 6.º trienio
const vacAntiguedad = anios => [15, 20, 25, 30].filter(x => anios >= x).length;
const apAntiguedad = anios => { const t = Math.floor(anios / 3); return t >= 8 ? t - 5 : t >= 6 ? 2 : 0; };
// Con años de servicio se calculan; si no se han puesto, valen los días cargados de la hoja de permisos
const diasAntiguedad = r => +r.anios ? [vacAntiguedad(+r.anios), apAntiguedad(+r.anios)] : [+r.vant || 0, +r.apant || 0];
// Horas de Formación: solo cuentan las de cursos justificados, hasta 40 h al año (= 5 días, 8 h por día)
const hfHoras = r => Object.values(r?.cursos || {}).reduce((n, c) => n + (+c.h || 0), 0);
const hfDias = r => Math.floor(Math.min(40, hfHoras(r)) / 8);
const NOTA_HF = '<p class="mu nota-hf">* HF: solo cuentan los cursos justificados. Cada 8 h = 1 día, con un tope de 40 h (5 días) al año.</p>';
// V y AP se apuntan indistintamente: lo que sobra de uno gasta del otro. Los de antigüedad se anotan con su código
// (V.ANT, AP.ANT); si se cogen más LD, V o AP de los que hay, lo que sobra gasta de la antigüedad que quede
function saldoPermisos(dias, r, a) {
  const n = c => dias.filter(d => d.c === c).length, bv = +r.v || 0, ba = +r.ap || 0, [av, aa] = diasAntiguedad(r);
  const comp = Object.keys(r.comp || {}).length;
  const otros = [['HF', 'Horas de Formación *', hfDias(r), n('HF')], ['CP', 'Compensación', comp, n('CP')], ['EX', 'Exámenes', null, n('EX')]];
  const nv = n('VANT'), na = n('APANT');
  const antiguedad = sobra => {
    const pv = Math.min(sobra, Math.max(0, av - nv)), pa = Math.min(sobra - pv, Math.max(0, aa - na));
    return { resto:sobra - pv - pa, filas:[['VANT', 'Vacaciones por antigüedad', av, nv + pv], ['APANT', 'Asuntos propios por antigüedad', aa, na + pa]] };
  };
  if (!esInspector(a)) { // oficiales y agentes: una sola bolsa de LD (lo que antes eran V y AP)
    const bl = bv + ba, cl = Math.min(n('LD'), bl), t = antiguedad(n('LD') - cl);
    return { libres:[['LD', 'Libre Disposición', bl, cl + t.resto], ...t.filas], otros, quedan:bl + av + aa - n('LD') - nv - na };
  }
  let cv = Math.min(n('V'), bv), ca = Math.min(n('AP'), ba), sv = n('V') - cv, sa = n('AP') - ca;
  const x = Math.min(sv, ba - ca); ca += x; sv -= x;
  const y = Math.min(sa, bv - cv); cv += y; sa -= y;
  const t = antiguedad(sv + sa), enV = Math.min(sv, t.resto);
  return { libres:[['V', 'Vacaciones', bv, cv + enV], ['AP', 'Asuntos propios', ba, ca + t.resto - enV], ...t.filas],
    otros,
    quedan:bv + ba + av + aa - n('V') - n('AP') - nv - na };
}
// Lo que queda en total (libres, Horas de Formación y Compensación) y, si hay algo aparte, dónde está
function restoPermisos(s, a) {
  const partes = [[esInspector(a) ? 'V/AP' : 'LD', s.quedan], ...s.otros.filter(o => o[2] !== null).map(([c, , t, g]) => [c, t - g])];
  const total = partes.reduce((n, [, q]) => n + q, 0), hay = partes.filter(([, q]) => q);
  return { total, detalle:partes.slice(1).some(([, q]) => q) ? hay.map(([c, q]) => `${c}${c === 'HF' ? '*' : ''} ${q}`).join(' · ') : '' };
}
const sigla = c => `<s class="c-${c === '+A' ? 'ant' : c}">${etq(c)}</s>`;
function tablaSaldo(filas, mio, total) {
  const resta = (t, g) => t === null ? '–' : t - g;
  return `<table class="saldo"><tr><th></th><th>${mio ? 'Tienes' : 'Tiene'}</th><th>Cogidos</th><th>${mio ? 'Te quedan' : 'Le quedan'}</th></tr>${
    filas.map(([c, nombre, t, g]) => `<tr><td>${sigla(c)}${nombre}</td><td>${t ?? '–'}</td><td>${g}</td><td class="q ${t !== null && t < g ? 'menos' : t === null || t === g ? 'cero' : ''}">${resta(t, g)}</td></tr>`).join('')}${
    total ? (t => `<tr class="tot"><td>TOTAL</td><td>${t[0]}</td><td>${t[1]}</td><td class="q ${t[0] < t[1] ? 'menos' : t[0] === t[1] ? 'cero' : ''}">${t[0] - t[1]}</td></tr>`)([filas.reduce((n, f) => n + f[2], 0), filas.reduce((n, f) => n + f[3], 0)]) : ''}</table>`;
}
const listaDias = (id, dias) => desplegable(id, 'cogidos', `<b>Ver los días cogidos (${dias.length})</b>`, dias.map(d => {
  const x = new Date(d.f + 'T12:00');
  return `<div class="pdia">${sigla(d.c)}<span>${x.toLocaleDateString('es-ES', { weekday:'short', day:'numeric', month:'short' }).replace(',', '')}${d.f > iso(new Date()) ? ' <small>previsto</small>' : ''}</span><small>${TEXTO_TURNO[d.c]}${d.id ? ' · solo permisos' : ''}</small></div>`;
}).join('') || '<p class="mu">Ninguno</p>');
// En el cuadrante: cabecera plegada y, dentro, cada concepto con sus días. El saldo solo está en Gestión
function misPermisos(anio) {
  const a = gestor() ? miCodigo() : yo, hoy = iso(new Date()), usados = {};
  const soloPerm = new Set(), dias = diasPermiso(a, anio), r = fichaPermiso(a, anio);
  // Con la ficha de la Jefatura salen también los que quedan, y entonces cuentan además los días ya pedidos para más adelante
  const s = r && r.v != null ? saldoPermisos(dias, r, a) : null, tiene = {};
  dias.filter(d => s || d.f <= hoy).forEach(d => { (usados[d.c] ||= []).push(d.f); if (d.id) soloPerm.add(d.c + d.f); });
  if (s) {
    s.otros.forEach(([c, , t]) => tiene[c] = t);
    // Lo que sobra de un permiso gasta de otro (antigüedad, V y AP): cada día se enseña donde descuenta
    const sobran = [];
    s.libres.forEach(([c, , t, g]) => { tiene[c] = t; const l = usados[c] || []; sobran.push(...l.slice(g).map(f => [f, c])); usados[c] = l.slice(0, g); });
    sobran.sort((x, y) => x[0].localeCompare(y[0]));
    s.libres.forEach(([c, , , g]) => { while (usados[c].length < g && sobran.length) { const [f, de] = sobran.shift(); usados[c].push(f); if (soloPerm.has(de + f)) soloPerm.add(c + f); } usados[c].sort(); if (!usados[c].length) delete usados[c]; });
  }
  const hay = permisosDe(a).filter(c => usados[c]), total = hay.reduce((n, c) => n + usados[c].length, 0);
  const quedan = c => s && tiene[c] != null ? tiene[c] - (usados[c] || []).length : null;
  const resto = s ? restoPermisos(s, a) : null;
  const cifra = (n, texto, clase = '') => `<span class="pm-total ${clase} ${n < 0 ? 'menos' : ''}"><b>${n ?? '–'}</b><small>${texto}</small></span>`;
  const hoja = (f, c) => { const d = new Date(f + 'T12:00'), t = o => d.toLocaleDateString('es-ES', o).replace('.', '');
    return `<span class="hoja"><em class="c-${c}">${t({ month:'short' }).slice(0, 3)}</em><b>${d.getDate()}</b><small>${soloPerm.has(c + f) ? 'solo perm.' : f > hoy ? 'previsto' : t({ weekday:'short' })}</small></span>`; };
  const NOMBRE = { VANT:'Vac. antigüedad', APANT:'A.P. antigüedad', HF:'Formación *', CP:'Compensación' };
  const concepto = c => {
    const l = usados[c] || [], q = quedan(c), t = s ? tiene[c] : null;
    const cara = `<em class="pt-top c-${c}"></em><span class="pt-h"><s class="c-${c}">${etq(c)}</s><b>${NOMBRE[c] || TEXTO_TURNO[c]}</b></span>
      <span class="pt-q ${q < 0 ? 'menos' : ''}"><b>${t != null ? q : l.length}</b><small>${t != null ? (q === 1 ? 'queda' : 'quedan') : 'cogidos'}</small></span>
      <span class="pt-bar"><i class="c-${c}" style="width:${t ? Math.min(100, l.length / t * 100) : 0}%"></i></span>
      <span class="pt-pie">${t != null ? `${l.length} de ${t} cogidos` : l.length ? 'Toca para ver los días' : 'Ninguno'}</span>`;
    return l.length ? desplegable('perm' + c, 'pt', cara, `<div class="hojas">${l.map(f => hoja(f, c)).join('')}</div>`) : `<div class="pt solo"><div>${cara}</div></div>`;
  };
  return desplegable('perm', 'pm', `<span class="pm-arriba"><span class="pm-divisa">${divisa(a[0] === 'J', a[0] === 'O')}${a === 'J-1' ? distintivo : ''}</span>
      <span class="pm-quien"><small>MIS PERMISOS</small><b>${a} · ${anio}</b></span></span>
    <span class="pm-num"><span><b>${total}</b><small>${total === 1 ? 'COGIDO' : 'COGIDOS'}</small></span>${s ? `<span class="oro ${resto.total < 0 ? 'menos' : ''}"><b>${resto.total}</b><small>${resto.total === 1 ? 'ME QUEDA' : 'ME QUEDAN'}</small>${resto.detalle ? `<i>${resto.detalle}</i>` : ''}</span>` : ''}</span>
    <span class="pm-ver"></span>`,
    `<p class="mu">Los de ${anio} se gastan hasta el 31 de enero de ${Number(anio) + 1}.</p><div class="pt-grid">${['V','AP','LD','VANT','APANT','CP','HF','EX'].filter(c => permisosDe(a).includes(c) && (c !== 'EX' || usados[c])).map(concepto).join('')}</div>${hfTarjeta(a, anio, false)}`);
}

// Tarjeta de Horas de Formación: anillo de 40 h, una casilla por día y los cursos acreditados
let hfN = { n:'', h:'', visto:false }, hfAbre = false;
function hfTarjeta(a, anio, jefe) {
  const f = fichaPermiso(a, anio), horas = hfHoras(f), cuenta40 = Math.min(40, horas), toca = hfDias(f);
  const cogidos = diasPermiso(a, anio).filter(d => d.c === 'HF').length, exceso = cogidos - toca;
  const casillas = [...Array(Math.max(5, cogidos))].map((_, i) => i < cogidos ? (i < toca ? ['gas', '✓', 'COGIDO'] : ['mal', '!', 'COGIDO'])
    : i < toca ? ['lib', '★', 'LIBRE'] : ['no', '–', 'SIN JUST.']).map(([c, i, t]) => `<div class="${c}"><b>${i}</b>${t}</div>`).join('');
  const mios = Object.entries(dato('titulos')?.[cuenta(a)] || {}).filter(([, t]) => t.anio === anio);
  const enviados = jefe ? '' : mios.map(([id, t]) => `<div class="hfx-cur ${t.estado === 'no' ? 'no' : 'pend'}"><i>${t.estado === 'no' ? '✕' : '…'}</i><span>${esc(t.n)}<small>${t.estado === 'no' ? 'RECHAZADO' : 'PENDIENTE DE JEFATURA'}</small></span><strong>${+t.h}<u> h</u></strong><button data-a="tit" data-q="retirar" data-v="${esc(id)}" aria-label="Quitar">✕</button></div>`).join('');
  const subir = jefe ? '' : titAbre ? `<div class="hfx-form"><label class="hfx-foto"><input type="file" name="titfile" accept="image/*,application/pdf"><b>${titN.data ? '✓ ' + esc(titN.nombre) : '📷 Hacer foto o elegir PDF'}</b><small>Que se vean bien todos los datos</small></label>
      <input name="titn" maxlength="120" placeholder="Nombre del curso" value="${esc(titN.n)}"><input name="tith" inputmode="numeric" maxlength="3" placeholder="Horas" value="${esc(titN.h)}">
      <button class="hfx-btn" data-a="tit" data-q="enviar" data-anio="${anio}">Enviar a Jefatura</button><button class="hfx-no" data-a="tit" data-q="cerrar">Cancelar</button></div>`
    : '<button class="hfx-btn" data-a="tit" data-q="abrir">⤒ Subir mi título</button>';
  const cursos = Object.entries(f?.cursos || {}).map(([id, c]) => `<div class="hfx-cur"><i>✓</i><span>${esc(c.n)}<small>JUSTIFICADO</small></span><strong>${+c.h}<u> h</u></strong>${jefe ? `<button data-a="hf" data-q="quitar" data-v="${esc(id)}" aria-label="Quitar curso">✕</button>` : ''}</div>`).join('')
    || (!jefe && mios.length ? '' : `<p class="hfx-sub">${jefe ? 'Ningún curso apuntado.' : 'Ninguno todavía. Sube tu título para que Jefatura lo valide.'}</p>`);
  return `<div class="hfx"><div class="hfx-c">
    <div class="hfx-cab"><img src="escudo.png" alt=""><div><small>${jefe ? 'POLICÍA LOCAL' : 'MIS HORAS DE FORMACIÓN *'}</small><b>${jefe ? 'Horas de Formación' : `${a} · ${anio}`}</b></div></div>
    ${jefe ? quienYAnio(a, anio, [...new Set(['2026', '2027', anioDePermiso(new Date())])].sort()) : ''}
    <div class="hfx-aro" style="--p:${cuenta40 / 40 * 100}%"><div><b>${cuenta40}</b><span>${cuenta40 === 40 ? 'HORAS JUST.' : 'DE 40 H'}</span></div></div>
    <p class="hfx-sub">${jefe ? 'Equivalen a' : 'Te corresponden'} <em>${toca} ${toca === 1 ? 'día' : 'días'}</em>${horas >= 40 ? ' · tope alcanzado' : ''}</p>
    <div class="hfx-dias">${casillas}</div>
    ${exceso > 0 ? `<p class="hfx-av">⚠ ${jefe ? 'Ha cogido' : 'Has cogido'} ${exceso} ${exceso === 1 ? 'día' : 'días'} más de los justificados.</p>` : ''}
    <h5>${jefe ? 'CURSOS ACREDITADOS' : 'MIS CURSOS'}</h5>${cursos}${enviados}${subir}
    ${!jefe ? '<p class="hfx-nota">* Solo cuentan los cursos justificados.<br>8 h = 1 día · máximo 40 h (5 días) al año.</p>'
      : hfAbre ? `<div class="hfx-form"><input name="hfn" maxlength="120" placeholder="Nombre del curso y entidad" value="${esc(hfN.n)}"><input name="hfh" inputmode="numeric" maxlength="3" placeholder="Horas" value="${esc(hfN.h)}">
        <label><input type="checkbox" name="hfvisto" ${hfN.visto ? 'checked' : ''}> He visto el justificante</label>
        <button class="hfx-btn" data-a="hf" data-q="anadir">Guardar curso</button><button class="hfx-no" data-a="hf" data-q="cerrar">Cancelar</button></div>`
      : '<button class="hfx-btn" data-a="hf" data-q="abrir">＋ Añadir curso justificado</button>'}
  </div></div>`;
}
// Títulos que suben los funcionarios: el archivo se borra de la base en cuanto Jefatura lo valida o lo rechaza
let titN = { n:'', h:'', data:'', tipo:'', nombre:'' }, titAbre = false;
const titVacio = () => { titN = { n:'', h:'', data:'', tipo:'', nombre:'' }; titAbre = false; };
const titPendientes = () => Object.entries(dato('titulos') || {}).flatMap(([u, l]) => Object.entries(l || {}).filter(([, t]) => t.estado === 'pend').map(([id, t]) => ({ ...t, u, id }))).sort((x, y) => x.t - y.t);
const titQuien = u => TODOS().find(a => cuenta(a) === u) || u;
// Las fotos se reducen antes de guardarlas; los PDF, hasta 1 MB
function titArchivo(file) {
  return new Promise((ok, mal) => {
    const leer = new FileReader();
    leer.onerror = () => mal('No se ha podido leer el archivo.');
    if (file.type === 'application/pdf') {
      if (file.size > 1048576) return mal('El PDF pasa de 1 MB. Hazle una foto al título.');
      leer.onload = () => ok({ data:leer.result, tipo:'pdf' });
    } else leer.onload = () => {
      const img = new Image();
      img.onerror = () => mal('Ese archivo no es una foto ni un PDF.');
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        ok({ data:c.toDataURL('image/jpeg', .72), tipo:'img' });
      };
      img.src = leer.result;
    };
    leer.readAsDataURL(file);
  });
}
const titAviso = texto => confirmar('Título', texto, () => {}, 'Entendido');
async function titVer(t) {
  const url = URL.createObjectURL(await (await fetch(t.data)).blob()), h = $('#hoja');
  h.innerHTML = `<form method="dialog"><p><b>${esc(t.n)}</b></p>${t.tipo === 'pdf' ? `<p><a class="tit-pdf" href="${url}" target="_blank" rel="noopener">Abrir el PDF</a></p>` : `<img class="tit-img" src="${url}" alt="Título">`}<div class="botones"><button class="pri">Cerrar</button></div></form>`;
  h.onclick = null; h.showModal();
}
function titClic(b) {
  const { q, v, u, anio } = b.dataset;
  if (q === 'abrir') { titAbre = true; return pintar(); }
  if (q === 'cerrar') { titVacio(); return pintar(); }
  const mia = cuenta(miCodigo());
  if (q === 'retirar') return confirmar('¿Quitarlo?', 'Se borra de tu lista.', () => ponerDato(`titulos/${mia}/${v}`, null).then(pintar, sinPermiso), 'Quitar');
  if (q === 'enviar') {
    const n = titN.n.trim(), h = parseInt(titN.h, 10);
    if (!titN.data || !n || !(h > 0)) return titAviso('Adjunta el título y escribe el nombre del curso y las horas.');
    document.activeElement.blur();
    return ponerDato(`titulos/${mia}/t${Date.now()}`, { n, h, anio, t:Date.now(), estado:'pend', tipo:titN.tipo, data:titN.data }).then(() => { titVacio(); pintar(); titAviso('Enviado. Jefatura lo revisará.'); }, sinPermiso);
  }
  const t = dato('titulos')?.[u]?.[v];
  if (!gestor() || !t) return;
  if (q === 'ver') return titVer(t);
  const quien = titQuien(u);
  if (q === 'no') return confirmar('¿Rechazar el título?', `${quien}: ${t.n}. No suma horas y el archivo se borra.`, () => ponerDato(`titulos/${u}/${v}`, { n:t.n, h:t.h, anio:t.anio, t:t.t, estado:'no' }).then(pintar, sinPermiso), 'Rechazar');
  const h = parseInt($(`#vista [name="titv_${v}"]`).value, 10);
  if (!(h > 0)) return titAviso('Pon las horas que se suman.');
  confirmar('¿Validar el título?', `${quien}: ${h} h de «${t.n}» en ${t.anio}. El archivo se borra después.`, async () => {
    // Primero se guarda el curso; el archivo solo se borra si eso ha ido bien
    try { await ponerDato(`permisos/${t.anio}/${u}/cursos/${v}`, { n:t.n, h, por:miCodigo(), t:Date.now() }); await ponerDato(`titulos/${u}/${v}`, null); } catch (err) { sinPermiso(err); }
    pintar();
  }, 'Validar');
}
// Gestión › Horas de formación
const panelHF = () => { const l = titPendientes();
  return (l.length ? `<div class="hfx"><div class="hfx-c"><h5>TÍTULOS POR VALIDAR · ${l.length}</h5>${l.map(t => `<div class="tit-pen"><button class="tit-doc" data-a="tit" data-q="ver" data-u="${esc(t.u)}" data-v="${esc(t.id)}"><b>${t.tipo === 'pdf' ? 'PDF' : 'FOTO'}</b><small>Ver</small></button><span><b>${titQuien(t.u)} · ${esc(t.n)}</b><label>Horas <input name="titv_${esc(t.id)}" inputmode="numeric" maxlength="3" value="${+t.h}"> · ${esc(t.anio)}</label></span></div>
    <div class="tit-bts"><button class="ok" data-a="tit" data-q="si" data-u="${esc(t.u)}" data-v="${esc(t.id)}">✓ Validar</button><button class="ko" data-a="tit" data-q="no" data-u="${esc(t.u)}" data-v="${esc(t.id)}">✕ Rechazar</button></div>`).join('')}</div></div>` : '')
    + hfTarjeta(personaPermisos(), anioPermisos(), true); };

// Gestión › Permisos: lo rellena la Jefatura para cada persona y año
let permQuien = null, permAnio = null, permBorrador = null;
const anioPermisos = () => permAnio || anioDePermiso(new Date());
const personaPermisos = () => permQuien || TODOS()[0];
function borradorPermiso() {
  const k = anioPermisos() + personaPermisos();
  if (permBorrador?.k !== k) permBorrador = { k, sucio:false };
  // Los años de servicio se proponen con los del año anterior, sumando uno
  if (!permBorrador.sucio) {
    const r = fichaPermiso(personaPermisos(), anioPermisos()), ant = fichaPermiso(personaPermisos(), String(anioPermisos() - 1));
    permBorrador.r = { v:r?.v ?? 0, ap:r?.ap ?? 0, anios:r?.anios ?? (ant?.anios ? ant.anios + 1 : 0), hf:r?.hf ?? 0, comp:{ ...(r?.comp || {}) }, vant:r?.vant ?? ant?.vant ?? 0, apant:r?.apant ?? ant?.apant ?? 0 };
    permBorrador.guardado = !!r;
  }
  return permBorrador;
}
const quienYAnio = (a, anio, anios) => `<div class="pdoble"><label class="campo"><span>Funcionario</span><select name="permquien">${[['Mandos · Inspectores', x => x[0] === 'J'], ['Mandos · Oficiales', x => x[0] === 'O'], ['Agentes', x => x[0] === 'A']].map(([t, es]) => `<optgroup label="${t}">${TODOS().filter(es).map(x => `<option ${x === a ? 'selected' : ''}>${x}</option>`).join('')}</optgroup>`).join('')}</select></label>
  ${anios ? `<label class="campo"><span>Año</span><select name="permanio">${anios.map(x => `<option ${x === anio ? 'selected' : ''}>${x}</option>`).join('')}</select></label>` : ''}</div>`;
function panelPermisos() {
  const a = personaPermisos(), anio = anioPermisos(), b = borradorPermiso(), r = b.r, dias = diasPermiso(a, anio), s = saldoPermisos(dias, { ...r, cursos:fichaPermiso(a, anio)?.cursos }, a);
  const paso = (campo, n) => `<span class="paso"><button data-a="perm" data-c="${campo}" data-n="-1" aria-label="Uno menos">−</button><b>${n}</b><button data-a="perm" data-c="${campo}" data-n="1" aria-label="Uno más">+</button></span>`;
  const celda_p = (c, t, campo) => `<div class="pdos"><span>${sigla(c)}<b>${t}</b></span>${paso(campo, r[campo])}</div>`;
  const celda_anios = `<div class="pdos"><span>${sigla('+A')}<b>Años de servicio</b></span><span class="paso"><button data-a="perm" data-c="anios" data-n="-1" aria-label="Uno menos">−</button><input name="permanios" inputmode="numeric" maxlength="2" value="${r.anios}" aria-label="Años de servicio"><button data-a="perm" data-c="anios" data-n="1" aria-label="Uno más">+</button></span></div>`;
  const celda_ant = (c, n, t) => `<div class="pdos">${sigla(c)}<b>${n}</b><small>${t}</small></div>`;
  const porAnios = `<div class="pant">${celda_ant('VANT', diasAntiguedad(r)[0], 'Vacaciones')}${celda_ant('APANT', diasAntiguedad(r)[1], 'Asuntos p.')}</div>`;
  const anios = [...new Set(['2026', '2027', anioDePermiso(new Date())])].sort();
  const comp = Object.entries(r.comp);
  const tiene = s.libres.reduce((n, f) => n + f[2], 0), cogidos = s.libres.reduce((n, f) => n + f[3], 0);
  const resumen = `<div class="presu"><small>${esInspector(a) ? 'VACACIONES Y ASUNTOS PROPIOS' : 'LIBRE DISPOSICIÓN'}</small><b>${a} · ${anio}</b><div><span><b>${cogidos}</b>COGIDOS</span><span class="${tiene < cogidos ? 'menos' : ''}"><b>${tiene - cogidos}</b>LE QUEDAN</span></div></div>`;
  return `${quienYAnio(a, anio, anios)}
    ${resumen}
    <div class="pcaja"><h4 class="rot">1 · PERMISO OFICIAL</h4><div class="pgrid">${esInspector(a) ? celda_p('V', 'Vacaciones', 'v') + celda_p('AP', 'Asuntos propios', 'ap') : `<div class="pdos"><span>${sigla('LD')}<b>Libre Disposición</b></span>${paso('ld', (+r.v || 0) + (+r.ap || 0))}</div>`}${celda_anios}<div class="pdos"><span>${sigla('HF')}<b>Horas de Formación *</b></span><b>${hfDias(fichaPermiso(a, anio))} ${hfDias(fichaPermiso(a, anio)) === 1 ? 'día' : 'días'}</b></div>${porAnios}</div></div>
    <div class="pcaja"><h4 class="rot">2 · ${esInspector(a) ? 'VACACIONES Y ASUNTOS PROPIOS' : 'LIBRE DISPOSICIÓN'}</h4>${tablaSaldo(s.libres, false, true)}</div>
    <div class="pcaja"><h4 class="rot">3 · OTROS PERMISOS</h4><p class="mu">Van aparte, no restan de los de arriba</p>${tablaSaldo(s.otros, false)}${NOTA_HF}
      ${comp.map(([id, x]) => `<div class="linea"><span>Día de compensación · ${esc(x.m)}</span><button data-a="permquita" data-id="${esc(id)}" aria-label="Quitar">✕</button></div>`).join('')}
      <div class="compensa"><select name="permmotivo"><option>Tiro</option><option>Santa Rita</option><option>Otro</option></select><button data-a="permcomp">＋ Dar día de compensación</button></div></div>
    <div class="pcaja">${listaDias('gdias', dias)}</div>
    <div class="botones"><button class="pri" data-a="permguardar">${b.sucio ? 'Guardar' : b.guardado ? 'Guardado' : 'Guardar'}</button></div>`;
}
async function guardarPermiso() {
  const b = borradorPermiso();
  try { const antes = fichaPermiso(personaPermisos(), anioPermisos());
    await ponerDato(`permisos/${anioPermisos()}/${cuenta(personaPermisos())}`, { ...b.r, cursos:antes?.cursos || null, extra:antes?.extra || null, quita:antes?.quita || null, enero:antes?.enero || null }); permBorrador = null; pintar(); }
  catch (err) { console.error(err); alert('No se ha podido guardar. Comprueba que las reglas nuevas están publicadas en Firebase.'); }
}

// ---------- Modificar días de permiso ----------
const SIGLA_TURNO = { M:'TM', T:'TT', N:'TN', MT:'M/T', L:'L', VANT:'V.ANT', APANT:'AP.ANT' };
let mdf = { a:'', anio:'', modo:'add', tipo:'AP', fecha:'', mes:null, cuad:true };
const aniosEnCurso = () => { const y = Number(anioDePermiso(new Date())); return [String(y), String(y + 1)]; };
const mesInicial = anio => { const m = iso(new Date()).slice(0, 7); return m >= anio + '-01' && m <= (Number(anio) + 1) + '-01' ? m : anio + '-01'; };
function panelDias() {
  const a = personaPermisos();
  if (mdf.a !== a) mdf = { a, anio:aniosEnCurso()[0], modo:'add', tipo:'AP', fecha:'', mes:mesInicial(aniosEnCurso()[0]), cuad:puedeCuadrante() };
  const anio = mdf.anio, dias = diasPermiso(a, anio);
  if (!permisosDe(a).includes(mdf.tipo)) mdf.tipo = esInspector(a) ? 'AP' : 'LD';
  const campoAnio = `<select name="mdfanio" aria-label="Año del permiso">${aniosEnCurso().map(x => `<option ${x === anio ? 'selected' : ''}>${x}</option>`).join('')}</select>`;
  const larga = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' });
  const corta = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'short', day:'numeric', month:'short' }).replace(',', '');
  const b = (q, v, cls, html) => `<button data-a="mdf" data-q="${q}" data-v="${v}" class="${cls}">${html}</button>`;
  const casillaTxt = f => { const c = casilla(a, f).c; return { c, s:SIGLA_TURNO[c] || c }; };
  const radio = (v, t, sub, off) => `<button data-a="mdf" data-q="cuad" data-v="${v}" class="mdf-opc ${mdf.cuad === !!+v ? 'on' : ''}" ${off ? 'disabled' : ''}><i></i><span><b>${t}</b><small>${sub}</small></span></button>`;
  let cuerpo;
  if (mdf.modo === 'add') {
    const dm = diasMes(mdf.mes), hueco = (new Date(dm[0] + 'T12:00').getDay() + 6) % 7;
    const sel = mdf.fecha && casillaTxt(mdf.fecha);
    const ya = mdf.fecha && dias.find(d => d.f === mdf.fecha);
    const fuera = mdf.fecha && (mdf.fecha < anio + '-01-01' || mdf.fecha > (Number(anio) + 1) + (mdf.tipo === 'EX' ? '-00' : '-01-31'));
    const pega = ya ? `Ese día ya tiene ${etq(ya.c)} contado en ${anio}.` : fuera ? `Con permisos de ${anio} no se puede coger ese día.` : '';
    cuerpo = `<h4 class="rot">1 · QUÉ PERMISO</h4><div class="mdf-tipos">${permisosDe(a).map(c => b('tipo', c, mdf.tipo === c ? 'on' : '', `<s class="c-${c}">${etq(c)}</s><small>${TEXTO_TURNO[c].replace('Vacaciones por antigüedad', 'Vac. antig.').replace('Asuntos propios por antigüedad', 'A.P. antig.').replace('Horas de ', '').replace('Asuntos propios', 'Asuntos p.').replace('Compensación', 'Compens.').replace('Libre Disposición', 'Libre disp.')}</small>`)).join('')}</div>
      <h4 class="rot">2 · AÑO DEL PERMISO</h4>${campoAnio}
      <h4 class="rot">3 · ASIGNAR DÍA</h4><div class="mdf-cal"><div class="mdf-nav">${b('mes', -1, '', '‹')}<b>${new Date(mdf.mes + '-15T12:00').toLocaleDateString('es-ES', { month:'long', year:'numeric' })}</b>${b('mes', 1, '', '›')}</div>
      <div class="mdf-dias">${['L','M','X','J','V','S','D'].map(x => `<small>${x}</small>`).join('')}${'<i></i>'.repeat(hueco)}${dm.map(f => { const k = casillaTxt(f); return b('dia', f, `c-${k.c} ${f === mdf.fecha ? 'sel' : ''}`, `<em>${+f.slice(8)}</em>${esc(k.s)}`); }).join('')}</div></div>
      ${sel ? `<div class="mdf-hay"><s class="c-${sel.c}">${esc(sel.s)}</s><span><b>${larga(mdf.fecha)}</b><small>Ahora tiene anotado: <b>${esc((CODIGOS[sel.c] || sel.c).toLowerCase())}</b></small></span></div>` : '<p class="mu">Toca un día del calendario.</p>'}
      ${sel && sel.c === 'L' ? '<div class="mdf-aviso">Ese día libra según el cuadrante.</div>' : ''}
      <h4 class="rot">4 · ¿SE APUNTA EN EL CUADRANTE?</h4>
      ${radio(1, 'Sí, que salga en el cuadrante', !puedeCuadrante() ? 'El cuadrante solo lo modifica J-2' : sel ? `La casilla pasa de ${esc(sel.s)} a ${etq(mdf.tipo)}` : 'Sale la casilla ese día', !puedeCuadrante())}
      ${radio(0, 'No, solo en permisos', 'Cuenta como cogido, pero no sale en el cuadrante')}
      <div class="mdf-aviso">${mdf.cuad ? '⚠️ <span><b>Anótalo también en el Drive.</b><br>El cuadrante del Drive es el que manda.</span>' : '⚠️ <span>Al no salir en el cuadrante, <b>la bolsa sí podrá llamarle</b> ese día.</span>'}</div>
      ${pega ? `<p class="error">${pega}</p>` : ''}
      ${b('anadir', '', 'mdf-oro', `Añadir día a ${a}`).replace('<button ', `<button ${!sel || pega ? 'disabled ' : ''}`)}`;
  } else {
    const quitados = Object.entries(fichaPermiso(a, anio)?.quita || {});
    cuerpo = `<h4 class="rot">AÑO DEL PERMISO</h4>${campoAnio}<h4 class="rot">DÍAS COGIDOS</h4>${[...dias].reverse().map(d => `<div class="mdf-fila"><s class="c-${d.c}">${etq(d.c)}</s><span><b>${corta(d.f)}</b><small>${d.id ? 'Solo en permisos' : 'En el cuadrante'}</small></span>${b('quitar', d.f + '|' + d.c + '|' + (d.id || ''), 'mdf-x', '✕')}</div>`).join('') || '<p class="mu">No tiene días cogidos.</p>'}
      ${quitados.length ? `<h4 class="rot">NO SE CUENTAN</h4>${quitados.map(([f, c]) => `<div class="mdf-fila"><s class="c-${c}">${etq(c)}</s><span><b>${corta(f)}</b><small>Sigue en el cuadrante</small></span>${b('recontar', f, '', 'Contar')}</div>`).join('')}` : ''}`;
  }
  return `<div class="mdf">${quienYAnio(a)}<div class="subp">${b('modo', 'add', mdf.modo === 'add' ? 'activo' : '', '＋ Añadir')}${b('modo', 'del', mdf.modo === 'del' ? 'activo' : '', '− Quitar')}</div>${cuerpo}</div>`;
}
const nodoPermiso = (anio = mdf.anio) => `permisos/${anio}/${cuenta(personaPermisos())}`;
const sinPermiso = err => { console.error(err); alert('No se ha podido guardar. Comprueba que las reglas nuevas están publicadas en Firebase.'); };
function ponerCasillaPermiso(a, f, c) {
  return guardar(est => {
    est.cambios ||= {};
    const m = casilla(a, f, est);
    est.cambios[a + '_' + f] = { c, c2:'', x:m.manual || '', h:'', perm:1 };
    anota(est, `Permisos: cuadrante de ${a} cambiado (${dia(f)}): ${etq(c)}`);
  });
}
async function tocarDias(q, v) {
  const a = personaPermisos();
  if (q === 'modo') mdf.modo = v;
  else if (q === 'tipo') mdf.tipo = v;
  else if (q === 'dia') mdf.fecha = v;
  else if (q === 'cuad') mdf.cuad = !!+v;
  else if (q === 'mes') {
    const d = new Date(mdf.mes + '-15T12:00'); d.setMonth(d.getMonth() + Number(v));
    const m = iso(d).slice(0, 7), anio = Number(mdf.anio);
    if (m >= anio + '-01' && m <= (anio + 1) + '-01') { mdf.mes = m; mdf.fecha = ''; }
  } else try {
    if (q === 'recontar') await ponerDato(`${nodoPermiso()}/quita/${v}`, null);
    if (q === 'anadir' && mdf.fecha) {
      const f = mdf.fecha, c = mdf.tipo;
      const anio = mdf.anio, sig = String(Number(anio) + 1);
      mdf.fecha = '';
      if (mdf.cuad && puedeCuadrante()) {
        if (fichaPermiso(a, anio)?.quita?.[f]) await ponerDato(`${nodoPermiso()}/quita/${f}`, null);
        // Enero del propio año hay que marcarlo, y si vuelve al anterior, desmarcarlo
        if (c !== 'EX' && f.startsWith(anio + '-01')) await ponerDato(`${nodoPermiso()}/enero/${f}`, c);
        if (f.startsWith(sig + '-01') && fichaPermiso(a, sig)?.enero?.[f]) await ponerDato(`${nodoPermiso(sig)}/enero/${f}`, null);
        await ponerCasillaPermiso(a, f, c);
      } else await ponerDato(`${nodoPermiso()}/extra/d${Date.now()}`, { f, c });
    }
    if (q === 'quitar') return quitarDia(a, ...v.split('|'));
  } catch (err) { sinPermiso(err); }
  pintar();
}
function quitarDia(a, f, c, id) {
  const h = $('#hoja'), larga = dia(f);
  if (id) return confirmar(`¿Quitar ${etq(c)} del ${larga}?`, 'Estaba apuntado solo en permisos.', async () => { try { await ponerDato(`${nodoPermiso()}/extra/${id}`, null); pintar(); } catch (err) { sinPermiso(err); } }, 'Quitar', 'mal');
  const antes = enHistorico(f) ? 'L' : base(a, f), queda = ['M','T','N'].includes(antes) ? antes : 'L';
  h.innerHTML = `<form method="dialog"><p><b>¿Quitar ${etq(c)} del ${esc(larga)}?</b></p><p class="mu">Está apuntado en el cuadrante.</p>
    <div class="mdf-como">${puedeCuadrante() ? '<label><input type="radio" name="como" value="cuad" checked><span>Quitar también del cuadrante<small>Recuerda borrarlo en el Drive</small></span></label>' : ''}<label><input type="radio" name="como" value="solo" ${puedeCuadrante() ? '' : 'checked'}><span>Solo dejar de contarlo<small>La casilla se queda como está</small></span></label></div>
    ${puedeCuadrante() ? `<label class="campo ancho"><span>La casilla pasa a</span><select name="pasa">${['L','M','T','N'].map(x => `<option value="${x}" ${x === queda ? 'selected' : ''}>${CODIGOS[x]}</option>`).join('')}</select></label>` : ''}
    <div class="botones"><button type="button" data-h="cancelar">Cancelar</button><button type="button" class="mal" data-h="aceptar">Quitar</button></div></form>`;
  h.onclick = async ev => {
    const q = ev.target.closest('[data-h]')?.dataset.h;
    if (ev.target !== h && !q) return;
    const datos = Object.fromEntries(new FormData(h.querySelector('form')));
    h.close();
    if (q !== 'aceptar') return;
    try {
      if (datos.como === 'cuad') { if (fichaPermiso(a, mdf.anio)?.enero?.[f]) await ponerDato(`${nodoPermiso()}/enero/${f}`, null); await ponerCasillaPermiso(a, f, datos.pasa); }
      else await ponerDato(`${nodoPermiso()}/quita/${f}`, c);
      pintar();
    } catch (err) { sinPermiso(err); }
  };
  h.showModal();
}

// Pantalla «Permisos de la plantilla», solo Jefatura
let verPlantilla = false;
const botonPlantilla = () => `<button class="entrada" data-a="plantilla"><img src="escudo.png" alt=""><span><b>Permisos de la plantilla</b><small>Solo Jefatura</small></span><i>›</i></button>`;
function plantilla(anio) {
  const todos = TODOS().map(a => { const d = diasPermiso(a, anio), r = fichaPermiso(a, anio); return { a, d, por:c => d.filter(x => x.c === c), s:r && r.v != null ? saldoPermisos(d, r, a) : null }; });
  const max = Math.max(1, ...todos.map(x => x.d.length)), suma_ = c => todos.reduce((n, x) => n + x.por(c).length, 0);
  const corta = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { day:'numeric', month:'short' });
  const tarjeta = x => desplegable('pl' + x.a, 'persona', `<span class="dv">${divisa(x.a[0] === 'J', x.a[0] === 'O')}${x.a === 'J-1' ? distintivo : ''}</span>
    <span class="medio"><b>${x.a}</b>${x.s ? (r => `<em>Le quedan ${r.total}${r.detalle ? ` · ${r.detalle}` : ''}</em>`)(restoPermisos(x.s, x.a)) : ''}<span class="barrita"><span style="width:${x.d.length / max * 100}%">${PERMISOS.map(c => x.por(c).length ? `<i class="c-${c}" style="flex:${x.por(c).length}"></i>` : '').join('')}</span></span>
    <span class="chips">${PERMISOS.map(c => x.por(c).length ? `<small><i class="c-${c}"></i>${etq(c)} <b>${x.por(c).length}</b></small>` : '').join('')}</span></span>
    <span class="num"><b>${x.d.length}</b><small>días</small></span>`,
    `<div class="fechas">${PERMISOS.map(c => x.por(c).length ? `<div>${sigla(c)}<span>${x.por(c).map(d => corta(d.f)).join(' · ')}</span></div>` : '').join('') || '<p class="mu">Ninguno apuntado</p>'}${x.a === 'O-3' && anio === '2026' ? '<p class="mu">Hasta el 18 de mayo, como agente A-18</p>' : ''}</div>`);
  return `<div class="botones"><button data-a="plantilla">‹ Volver al cuadrante</button></div>
    <div class="cabeza"><div><img src="escudo.png" alt=""><span><b>Permisos de la plantilla</b><small>Policía Local · San Miguel de Salinas</small></span><em>${anio}</em></div>
      <div class="pdatos">${[[todos.reduce((n, x) => n + x.d.length, 0), 'días apuntados'], [suma_('LD'), 'de libre disposición'], [suma_('V') + suma_('AP'), 'V y AP (inspectores)']].map(([n, t]) => `<div><b>${n}</b><small>${t}</small></div>`).join('')}</div></div>
    ${NOTA_HF}<h4 class="rot">MANDOS</h4>${todos.filter(x => x.a[0] !== 'A').map(tarjeta).join('')}<h4 class="rot">AGENTES</h4>${todos.filter(x => x.a[0] === 'A').map(tarjeta).join('')}`;
}

// Documentación: desplegable al final de Inicio
function documentacion() {
  const docs = [...(estado.docs || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const tipo = d => /reglamento|acuerdo|convenio/i.test(d.nombre) ? 0 : /manual|ayuda/i.test(d.nombre) ? 2 : 1;
  const una = d => `<div class="r doc" data-n="${esc(llano(d.nombre))}" ${llano(d.nombre).includes(llano(filtro)) ? '' : 'hidden'}><a href="${esc(esDrive(d.url) ? d.url : '#')}" target="_blank" rel="noopener">${ico('doc')}<span class="t"><b>${esc(d.nombre)}</b><small>Abrir en Drive</small></span></a>${gestor() ? `<button data-a="quitardoc" data-id="${esc(d.id)}" aria-label="Quitar ${esc(d.nombre)}">✕</button>` : '<span class="go">›</span>'}</div>`;
  const grupos = ['REGLAMENTOS Y ACUERDOS', 'DOCUMENTOS', 'AYUDA'].map((n, i) => { const l = docs.filter(d => tipo(d) === i); return l.length ? `<h6>${n}</h6>${l.map(una).join('')}` : ''; }).join('');
  return `<h6>DOCUMENTACIÓN</h6><div class="box docs">${plegable('docs', 'carpeta', 'Documentación', docs.length ? `${docs.length} ${docs.length === 1 ? 'documento' : 'documentos'} en Drive` : 'Aún no hay documentos', `${docs.length ? `<input type="search" id="buscar" placeholder="Buscar documento" aria-label="Buscar documento" value="${esc(filtro)}">` : ''}
  ${grupos || (`<div class="r"><p class="mu">${gestor() ? 'Aún no hay enlaces. Añade el primero abajo.' : 'Aún no hay documentos.'}</p></div>`)}
  ${gestor() ? `<h6>AÑADIR ENLACE</h6><div class="pad"><form id="doc"><label class="campo ancho"><span>Nombre</span><input name="nombre" maxlength="60" required placeholder="Actas y diligencias"></label><label class="campo ancho"><span>Enlace de Drive</span><input type="url" name="url" required placeholder="https://drive.google.com/…"></label><button class="pri ancho">Añadir</button></form></div>` : ''}
  <p class="mu">Se abren en Google Drive, con los permisos de tu cuenta.</p>`)}</div>`;
}

// ---------- Vestuario (en pruebas: solo lo ve el usuario de soporte) ----------
const VEST_PUNTOS = 500;
const VEST_VENTANAS = [[0, 'Enero'], [4, 'Mayo'], [9, 'Octubre']];
const VEST_CATS = ['Todo', 'Diario', 'Abrigo y lluvia', 'Calzado', 'Fundas', 'Complementos', 'Gala'];
// [id, nombre, categoría, dibujo, puntos]. 0 = sin precio todavía: se ponen en «Editar puntos»
const VEST = [
  ['polomc', 'Polo manga corta', 'Diario', 'polo', 45], ['poloml', 'Polo manga larga', 'Diario', 'polo', 55],
  ['pantv', 'Pantalón táctico (verano)', 'Diario', 'pant', 40], ['panti', 'Pantalón de invierno', 'Diario', 'pant', 70],
  ['polar', 'Forro polar', 'Diario', 'jer', 125], ['inter', 'Camiseta interior', 'Diario', 'polo', 0],
  ['divisas', 'Divisas (hombreras)', 'Diario', 'div', 0], ['parche', 'Parche de pecho (escudo)', 'Diario', 'esc', 0],
  ['distintivo', 'Distintivo de jefatura', 'Diario', 'dis', 0],
  ['gorra', 'Gorra copy', 'Diario', 'gor', 40], ['boina', 'Boina (noche)', 'Diario', 'boi', 0],
  ['soft', 'Cazadora softshell', 'Abrigo y lluvia', 'caz', 100],
  ['anorak', 'Anorak', 'Abrigo y lluvia', 'ano', 355], ['jersey', 'Jersey cuello cisne', 'Abrigo y lluvia', 'jer', 25],
  ['agua', 'Traje de agua', 'Abrigo y lluvia', 'llu', 230], ['braga', 'Braga de cuello', 'Abrigo y lluvia', 'cue', 5],
  ['botas', 'Botas', 'Calzado', 'bot', 115], ['zapatos', 'Zapatos', 'Calzado', 'zap', 0],
  ['botasagua', 'Botas de agua', 'Calzado', 'bot', 0], ['calcet', 'Calcetines', 'Calzado', 'cal', 5],
  ['cint', 'Cinturón', 'Complementos', 'cin', 35], ['chaleco', 'Chaleco reflectante', 'Complementos', 'cha', 40],
  ['guantes', 'Guantes anticorte', 'Complementos', 'gua', 20], ['funda', 'Funda de gorra', 'Complementos', 'gor', 0],
  ['silbato', 'Silbato', 'Complementos', 'sil', 0], ['cartera', 'Cartera policial porta placa', 'Complementos', 'car', 0],
  ['fpist', 'Funda pistola Walther P99', 'Fundas', 'fun', 100], ['fcarg', 'Portacargador', 'Fundas', 'fun', 25],
  ['grill', 'Funda de grilletes', 'Fundas', 'fun', 40], ['fwalk', 'Funda de walkie', 'Fundas', 'fun', 15],
  ['flint', 'Funda de linterna', 'Fundas', 'fun', 10], ['fspray', 'Funda de spray', 'Fundas', 'fun', 5],
  ['fdef', 'Porta defensa', 'Fundas', 'fun', 5], ['fguan', 'Portaguantes', 'Fundas', 'fun', 5],
  ['plato', 'Gorra de plato', 'Gala', 'gor', 45], ['corbata', 'Corbata', 'Gala', 'cor', 0], ['pasa', 'Pasacorbatas', 'Gala', 'cin', 0],
];
// Tallas por grupo: [nombre, opciones, prendas]. La funda de pistola pide modelo y mano
const VEST_ALFA = ['XS','S','M','L','XL','XXL','3XL','4XL'], VEST_NUM = (a, b, paso = 1) => Array.from({ length:(b - a) / paso + 1 }, (_, i) => String(a + i * paso));
const VEST_TALLAS = {
  mc:['Polo manga corta', VEST_ALFA, ['polomc']],
  ml:['Polo manga larga', VEST_ALFA, ['poloml']],
  fp:['Forro polar', VEST_ALFA, ['polar']],
  sup:['Camiseta interior y jersey', VEST_ALFA, ['inter','jersey']],
  abr:['Cazadora, anorak y traje de agua', VEST_ALFA, ['soft','anorak','agua']],
  pant:['Pantalón', VEST_NUM(36, 58, 2), ['pantv','panti']],
  calz:['Calzado', VEST_NUM(36, 48), ['botas','zapatos','botasagua']],
  calc:['Calcetines', ['35-38','39-42','43-46','47-50'], ['calcet']],
  cab:['Gorra y boina', [...VEST_NUM(54, 62), 'Única'], ['boina','plato']],
  copy:['Gorra copy', ['S','M','L'], ['gorra']],
  chal:['Chaleco', VEST_ALFA, ['chaleco','chalbal']],
  gua:['Guantes', ['XS','S','M','L','XL','XXL'], ['guantes']],
  cin:['Cinturón', ['S','M','L','XL','XXL'], ['cint']],
  modelo:['Modelo de funda', ['Safariland','Radar'], ['fpist']],
  mano:['Mano', ['Diestro','Zurdo'], ['fpist']],
};
// Gorra copy y divisas salen según el rango de quien las pide; puntos y tallas son los de la prenda base
const VEST_RANGO = { gorra:{ of:'Gorra copy Oficial', in:'Gorra copy Inspector' }, divisas:{ of:'Divisas Oficial (hombreras)', in:'Divisas Inspector (hombreras)' } };
const vestBase = id => id.replace(/-(of|in)$/, '');
const vestRango = codigo => codigo?.[0] === 'J' ? 'in' : codigo?.[0] === 'O' ? 'of' : '';
const vestPara = (p, codigo) => { const id = vestBase(p[0]), r = vestRango(codigo), nombre = VEST_RANGO[id]?.[r]; return nombre ? [id + '-' + r, nombre, ...p.slice(2)] : p; };
// El distintivo de jefatura solo lo piden J-1 y J-2
const vestCatalogo = (codigo = miCodigo()) => VEST.filter(p => p[0] !== 'distintivo' || codigo?.[0] === 'J').map(p => vestPara(p, codigo));
const vestGrupos = id => Object.keys(VEST_TALLAS).filter(g => VEST_TALLAS[g][2].includes(vestBase(id)));
// Polos y abrigo tenían antes una sola talla común (sup): vale hasta que se marque la suya
// '-' = desmarcada a propósito: así no vuelve a salir la común
const VEST_HEREDA = ['mc','ml','abr','fp'];
const vestTallaDe = (t, g) => { const v = t?.[g] || (VEST_HEREDA.includes(g) && t?.sup) || ''; return v === '-' ? '' : v; };
const vestMia = g => vestTallaDe(vestDatos()[vestTallas()], g);
const vestQuitaTalla = g => ponerDato(`vestuario/${vestTallas()}/` + g, VEST_HEREDA.includes(g) ? '-' : null);
// Ficha «Mis tallas»: cada recuadro es [clave, foto, nombre, grupos de talla]
const VEST_FICHA = [
  ['Uniforme', [['mc','polomc','Polo m. corta',['mc']], ['ml','poloml','Polo m. larga',['ml']], ['fp','polar','Forro polar',['fp']], ['pant','pantv','Pantalón',['pant']], ['abr','soft','Abrigo y agua',['abr']], ['chal','chaleco','Chaleco',['chal']], ['sup','jersey','Camiseta y jersey',['sup']]]],
  ['Calzado y cabeza', [['calz','botas','Calzado',['calz']], ['calc','calcet','Calcetines',['calc']], ['cab','boina','Gorra y boina',['cab']], ['copy','gorra','Gorra copy',['copy']]]],
  ['Equipo', [['gua','guantes','Guantes',['gua']], ['cin','cint','Cinturón',['cin']], ['funda','fpist','Funda pistola',['modelo','mano']]]],
];
function vestFicha() {
  const todas = VEST_FICHA.flatMap(x => x[1]), puestas = todas.filter(t => t[3].every(vestMia)).length;
  const panel = ([, , nombre, grupos]) => `<div class="mt-ed"><div class="mt-eh"><b>${grupos.length > 1 ? nombre : VEST_TALLAS[grupos[0]][0]}</b><span>Elige talla</span></div>
    ${grupos.map(g => `${grupos.length > 1 ? `<small>${VEST_TALLAS[g][0]}</small>` : ''}<div class="mt-ch${grupos.length > 1 ? ' largo' : ''}">${VEST_TALLAS[g][1].map(o => `<button data-a="vest" data-q="talla" data-v="|${g}|${o}" class="${vestMia(g) === o ? 'on' : ''}" aria-pressed="${vestMia(g) === o}">${o}</button>`).join('')}</div>`).join('')}
    <button class="mt-sin${grupos.some(vestMia) ? '' : ' on'}" data-a="vest" data-q="sintalla" data-v="${grupos.join('|')}">Sin talla</button></div>`;
  const recuadro = t => { const [k, foto, nombre, grupos] = t, val = vestMia(grupos[0]), abierto = vest.talla === k;
    const pie = k === 'funda' && vestMia('mano') ? `Funda · ${vestMia('mano').toLowerCase()}` : nombre;
    return `<button class="mt-t${abierto ? ' on' : ''}${val ? '' : ' vacio'}" data-a="vest" data-q="ficha" data-v="${k}" aria-expanded="${abierto}"><span class="mt-f">${vestFoto(vestPara([foto], miCodigo())[0])}</span><b class="${val.length > 5 ? 'txt' : ''}">${esc(val) || '—'}</b><small>${esc(pie)}</small></button>${abierto ? panel(t) : ''}`; };
  return `<div class="mt"><button class="mt-h" data-a="vest" data-q="mias" aria-expanded="${vest.mias}"><span class="mt-dv">${divisaDe(yo)}</span><span class="mt-tit"><em>${miCodigo()} · FICHA DE VESTUARIO</em><b>Mis tallas</b></span><span class="mt-n">${puestas}/${todas.length}${puestas === todas.length ? ' ✓' : ''}</span><i class="mt-v">${vest.mias ? '▲' : '▼'}</i></button>
    <div class="mt-bar"><i style="width:${puestas / todas.length * 100}%"></i></div>
    ${vest.mias ? `${VEST_FICHA.map(([titulo, l]) => `<h5>${titulo}</h5><div class="mt-g">${l.map(recuadro).join('')}</div>`).join('')}
    <p>Toca una prenda para elegir o quitar la talla. Se guarda sola.</p>` : ''}</div>`;
}
const vestTalla = (id, sel = {}) => vestGrupos(id).map(g => sel[g]).filter(Boolean).join(' · ');
const vestFalta = id => vestGrupos(id).some(g => !vest.cesta[id]?.sel[g]);
const vestChips = (id, g, on) => `<div class="vtallas">${VEST_TALLAS[g][1].map(o => `<button data-a="vest" data-q="talla" data-v="${id}|${g}|${o}" class="${on === o ? 'on' : ''}">${o}</button>`).join('')}</div>`;
// Cada prenda es un recuadro de la imagen de prendas.css (6 × 6), que solo se carga al abrir Vestuario
const VEST_FOTO = { pantv:2,panti:2,camisa:3,inter:4,gorra:5,boina:6,soft:7,polar:8,anorak:9,jersey:10,agua:11,braga:12,botas:13,zapatos:14,botasagua:15,calcet:16,chaleco:18,guantes:19,funda:20,silbato:21,fpist:22,fcarg:23,grill:24,fwalk:25,flint:26,fspray:27,fdef:28,fguan:29,plato:30,corbata:31,pasa:32,chalbal:33 };
// Las que no están en la imagen común llevan la suya propia (.v-…) en prendas.css
const vestFoto = id => VEST_FOTO[id] == null ? `<i class="vimg v-${id}" role="img"></i>` : `<i class="vimg" role="img" style="background-position:${VEST_FOTO[id] % 6 * 20}% ${Math.floor(VEST_FOTO[id] / 6) * 20}%"></i>`;
// Solo se pide por solicitud extraordinaria, sin puntos
const VEST_EXTRA = [['chalbal', 'Chaleco antibalas con funda', '', '', 0]];
const VEST_MOTIVOS = ['Rotura o deterioro', 'Necesidad del servicio', 'Sin puntos', 'Otro'];
const VEST_ESTADO = { pend:'Pendiente', si:'Aprobada', no:'Denegada' };
let vest = { cat:'Todo', cesta:{}, editar:false, cambia:'', talla:'', mias:false, hoja:'pedido', sol:{ motivo:'', p:'', n:1, sel:{}, texto:'' } };
// En pruebas: solo A-24 y J-2. Pedidos, tallas y solicitudes son de cada uno; los puntos por prenda, comunes
const vestVe = () => yo === SOPORTE || yo === 'INSPECTOR';
const vestTallas = () => yo === SOPORTE ? 'tallas' : 'tallas-j2';
const VEST_PRUEBA = '<div class="vprueba"><b>EN PRUEBAS</b><span>Esta pestaña solo la ven J-2 y A-24. No es oficial: lo que se pida aquí no se tramita.</span></div>';
const vestDatos = () => dato('vestuario') || {};
// Puntos por persona de cada año: si uno no está puesto, vale el último anterior
const vestAsignado = y => { const a = vestDatos().asignacion || {}, k = Object.keys(a).filter(x => x <= String(y)).sort().pop(); return k ? a[k] : VEST_PUNTOS; };
let ap = { anio:'', val:null };
const apHoy = () => new Date().getFullYear();
// Solo se asigna el año en curso; en diciembre se abre también el siguiente
const apAnios = () => [String(apHoy()), ...(new Date().getMonth() === 11 ? [String(apHoy() + 1)] : [])];
const apSel = () => apAnios().includes(ap.anio) ? ap.anio : apAnios().at(-1);
function apPanel() {
  const anios = apAnios(), y = apSel(), val = ap.val ?? vestAsignado(y), hoy = String(apHoy());
  const pasados = [...new Set([hoy, ...Object.keys(vestDatos().asignacion || {})])].filter(a => a <= hoy).sort().reverse();
  return `<div class="ap"><div class="ap-c"><div class="ap-yr">${anios.map(a => `<button data-a="vest" data-q="apanio" data-v="${a}" class="${a === y ? 'on' : ''}">${a}</button>`).join('')}</div>
    <em>PUNTOS POR PERSONA · ${y}</em><div class="ap-n"><button data-a="vest" data-q="apresta" aria-label="Diez menos">−</button><input name="apval" inputmode="numeric" maxlength="4" value="${val}" aria-label="Puntos de ${y}"><button data-a="vest" data-q="apsuma" aria-label="Diez más">+</button></div>
    <small>Toca la cifra para escribirla</small><button class="ap-g" data-a="vest" data-q="apguardar">Guardar puntos de ${y}</button></div>
    ${desplegable('aphist', 'ap-h', 'HISTORIAL', pasados.map(a => `<div class="ap-f"><b>${a}</b><span>${a === hoy ? 'En vigor' : 'Año anterior'}</span><strong>${vestAsignado(a)}</strong></div>`).join(''))}</div>`;
}
const vestPuntos = p => vestDatos().puntos?.[vestBase(p[0])] ?? p[4];
// La ventana abierta o, si no hay ninguna, la siguiente
function vestVentana(d = new Date()) {
  const v = VEST_VENTANAS.find(([m]) => m >= d.getMonth());
  return v ? { anio:d.getFullYear(), mes:v[0], nombre:v[1] } : { anio:d.getFullYear() + 1, mes:0, nombre:'Enero' };
}
const vestPedidos = () => Object.entries(vestDatos().pedidos || {}).map(([id, p]) => ({ ...p, id })).filter(p => (p.quien || SOPORTE) === miCodigo()).sort((a, b) => b.t - a.t);
const vestTotal = lineas => lineas.reduce((n, l) => n + l.n * l.pts, 0);
const vestCesta = () => vestCatalogo().filter(p => vest.cesta[p[0]]).map(p => ({ p:p[0], nombre:p[1], n:vest.cesta[p[0]].n, talla:vestTalla(p[0], vest.cesta[p[0]].sel), pts:vestPuntos(p) }));
// Se puede cambiar o borrar hasta que acaba el mes de su ventana
const vestEstado = p => p.estado || 'pend';
const vestMarca = p => p.oficio ? 'De oficio' : VEST_PED[vestEstado(p)];
const VEST_PED = { pend:'Pendiente', si:'Autorizado', no:'Denegado' };
const vestAbierto = p => vestEstado(p) !== 'si' && Date.now() < new Date(p.anio, p.mes + 1, 1).getTime();
const vestSolicitudes = () => Object.entries(vestDatos().solicitudes || {}).map(([id, s]) => ({ ...s, id })).sort((a, b) => b.t - a.t);
const vestHojas = () => `<div class="vhojas">${[['pedido', 'Mi pedido'], ['extra', 'Extraordinarias']].map(([k, n]) => `<button data-a="vest" data-q="hoja" data-v="${k}" class="${vest.hoja === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
const vestCab = x => `<div class="vlinea"><span class="vmini">${vestFoto(x.p)}</span><span class="vnom"><b>${esc(x.nombre)}</b><small>${x.n} ud.${x.talla ? ' · ' + esc(x.talla) : ''} · ${new Date(x.t).toLocaleDateString('es-ES', { day:'numeric', month:'short', year:'numeric' })}</small></span>`;
const vestDetalle = x => `<p class="vtexto"><b>${esc(x.motivo)}:</b> ${esc(x.texto)}</p>`;

// ---------- Vestuario: autorizar y descargar (Jefatura) ----------
const VEST_MES = { 0:'Enero', 4:'Mayo', 9:'Octubre' };
// Entrega de oficio: la Jefatura carga prendas en la cuenta de cada uno y se descuentan sus puntos
const ofiNuevo = () => ({ para:'todos', quien:'', items:{}, motivo:'Dotación de oficio' });
let ofi = ofiNuevo();
const ofiGente = () => ofi.para === 'todos' ? TODOS() : ofi.quien ? [ofi.quien] : [];
const ofiLineas = () => VEST.filter(p => ofi.items[p[0]] && (p[0] !== 'distintivo' || (ofi.para === 'uno' && ofi.quien[0] === 'J'))).map(p => ({ p:p[0], nombre:p[1], n:ofi.items[p[0]], pts:vestPuntos(p) }));
function ofiPanel() {
  const l = ofiLineas(), total = vestTotal(l), uds = vestUds(l), gente = ofiGente(), w = vestVentana();
  const hechas = Object.values(vestTodos().filter(p => p.oficio).reduce((m, p) => ((m[p.oficio] ||= []).push(p), m), {})).sort((a, b) => b[0].t - a[0].t);
  return `<div class="ofi-cab"><img src="escudo.png" alt=""><span><small>JEFATURA</small><b>Entrega de oficio</b><em>Pedido de ${w.nombre.toLowerCase()} ${w.anio}</em></span></div>
    <div class="ofi-caja"><small class="ofi-rot">PARA</small><div class="ofi-seg">${[['todos', 'Toda la plantilla'], ['uno', 'Un agente']].map(([k, n]) => `<button data-a="vest" data-q="ofpara" data-v="${k}" class="${ofi.para === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      ${ofi.para === 'uno' ? `<select name="ofiquien" aria-label="Agente"><option value="">Elige…</option>${TODOS().map(a => `<option ${a === ofi.quien ? 'selected' : ''}>${a}</option>`).join('')}</select>` : ''}</div>
    <div class="ofi-caja"><small class="ofi-rot">PRENDAS</small>
      ${l.map(x => `<div class="ofi-fila"><span class="vmini">${vestFoto(x.p)}</span><span class="vnom"><b>${esc(x.nombre)}</b><small>${x.pts} pts</small></span>
        <span class="ofi-paso"><button data-a="vest" data-q="ofmenos" data-v="${x.p}" aria-label="Uno menos">−</button><b>${x.n}</b><button data-a="vest" data-q="ofmas" data-v="${x.p}" aria-label="Uno más">+</button></span></div>`).join('')}
      <select name="ofiprenda" class="ofi-mas" aria-label="Añadir prenda"><option value="">＋ Añadir prenda</option>${VEST.filter(p => !ofi.items[p[0]] && (p[0] !== 'distintivo' || (ofi.para === 'uno' && ofi.quien[0] === 'J'))).map(p => `<option value="${p[0]}">${p[1]} · ${vestPuntos(p)} pts</option>`).join('')}</select>
      <input name="ofimotivo" maxlength="80" value="${esc(ofi.motivo)}" aria-label="Motivo">
      <div class="ofi-tot"><span>A cada uno<small>${uds} ${uds === 1 ? 'prenda' : 'prendas'}</small></span><b>${total}<i> pts</i></b></div>
      <button class="ofi-oro" data-a="vest" data-q="ofdar" ${l.length && gente.length ? '' : 'disabled'}>${ofi.para === 'todos' ? 'Añadir a sus cuentas' : 'Añadir a su cuenta'}</button></div>
    ${hechas.length ? `<h4 class="vsec">ENTREGAS HECHAS</h4>${hechas.map(g => `<div class="vped"><div class="vcab"><b>${esc(g[0].motivo || 'De oficio')}</b><em>${vestTotal(g[0].lineas)} pts</em></div>
      <small>${g.length === 1 ? esc(g[0].quien) : g.length + ' usuarios'} · ${new Date(g[0].t).toLocaleDateString('es-ES', { day:'numeric', month:'short', year:'numeric' })} · ${g[0].lineas.map(x => `${x.n} × ${esc(VEST.find(p => p[0] === vestBase(x.p))?.[1] || x.nombre)}`).join(' · ')}</small>
      <div class="vacc"><button data-a="vest" data-q="ofanular" data-v="${g[0].oficio}">Anular entrega</button></div></div>`).join('')}` : ''}`;
}
// Lo que ve cada uno de lo que se le ha dado de oficio: puede marcar su talla hasta que cierra la ventana
function ofiPedido(p) {
  const abierta = Date.now() < new Date(p.anio, p.mes + 1, 1).getTime();
  return `<div class="vped ofi-vale"><div class="ofi-sello"><img src="escudo.png" alt=""><span><b>DE OFICIO</b><small>${esc(p.motivo || '')} · ${p.ventana} ${p.anio}</small></span><em>−${vestTotal(p.lineas || [])}</em></div>
    ${(p.lineas || []).map((l, i) => `<div class="vlinea"><span class="vmini">${vestFoto(l.p)}</span><span class="vnom"><b>${esc(l.nombre)}</b><small>${l.n} ud.${l.talla ? ' · ' + esc(l.talla) : vestGrupos(l.p).length ? ' · falta la talla' : ''}</small></span></div>${
      abierta ? vestGrupos(l.p).map(g => `<small class="vrotulo">${VEST_TALLAS[g][0]}</small><div class="vtallas">${VEST_TALLAS[g][1].map(o => `<button data-a="vest" data-q="ofitalla" data-v="${p.id}|${i}|${g}|${o}" class="${l.sel?.[g] === o ? 'on' : ''}">${o}</button>`).join('')}</div>`).join('') : ''}`).join('')}</div>`;
}
let vg = { hoja:'pedidos', quien:'', anio:'' };
const vestQuien = p => p.quien || SOPORTE;
const vestTodos = () => Object.entries(vestDatos().pedidos || {}).map(([id, p]) => ({ ...p, id, lineas:p.lineas || [] })).sort((a, b) => b.t - a.t);
const vestUds = l => l.reduce((n, x) => n + x.n, 0);
const vestAnio = () => vg.anio || String(vestVentana().anio);
const vestAnios = () => [...new Set([String(vestVentana().anio), ...vestTodos().map(p => String(p.anio))])].sort().reverse();
const vestBotones = k => `<div class="vdoc"><button class="pri" data-a="vest" data-q="doc" data-v="${k}|ver">Vista previa</button>${[['pdf', 'PDF'], ['word', 'Word'], ['excel', 'Excel']].map(([f, n]) => `<button data-a="vest" data-q="doc" data-v="${k}|${f}">⤓ ${n}</button>`).join('')}</div>`;
const vestLineas = (p, quitar) => p.lineas.map((l, i) => `<div class="vlinea vit"><span class="vmini">${vestFoto(l.p)}</span><span class="vnom"><b>${esc(l.nombre)}</b><small>${l.talla ? `${esc(l.talla)} · ` : ''}${l.n} ud.</small></span><em>${l.n * l.pts} pts</em>${quitar ? `<button class="vx" data-a="vest" data-q="vgquitar" data-v="${p.id}|${i}" aria-label="Quitar ${esc(l.nombre)}">✕</button>` : ''}</div>`).join('');
const vestQuitadas = p => (p.quitadas || []).map(l => `<p class="vtexto vq">✕ ${l.n} × ${esc(l.nombre)}${l.talla ? ` (${esc(l.talla)})` : ''}: ${esc(l.motivo)}</p>`).join('');
const vestGastado = (a, anio, mes) => vestTodos().filter(p => vestQuien(p) === a && String(p.anio) === String(anio) && vestEstado(p) !== 'no' && (mes === undefined || p.mes === mes)).reduce((n, p) => n + vestTotal(p.lineas), 0);
const vestPlegado = (p, html) => desplegable('vg-' + p.id, 'vped', `<span class="vcab"><span><b>${esc(vestQuien(p))}</b><small class="vrotulo">${vestUds(p.lineas)} ${vestUds(p.lineas) === 1 ? 'prenda' : 'prendas'} · ${vestTotal(p.lineas)} pts</small></span><span class="vest-${vestEstado(p)}">${vestMarca(p)}</span></span>`, html);
const vestResuelto = p => `${vestLineas(p)}${vestQuitadas(p)}${p.resp ? `<p class="vtexto"><b>Jefatura:</b> ${esc(p.resp)}</p>` : ''}${vestEstado(p) === 'no' ? '' : vestBotones('pedido|' + p.id)}${vestEstado(p) !== 'pend' && !p.oficio ? `<button class="vsec2" data-a="vest" data-q="vgundo" data-v="${p.id}">Volver a pendiente</button>` : ''}`;
const vestImagenes = () => { if (!$('#prendascss')) document.head.insertAdjacentHTML('beforeend', '<link id="prendascss" rel="stylesheet" href="prendas.css">'); };
function panelVestuario() {
  vestImagenes();
  const w = vestVentana(), hoy = new Date(), abierta = hoy.getFullYear() === w.anio && hoy.getMonth() === w.mes, todos = vestTodos(), anio = vestAnio();
  const hojas = `<div class="vhojas v3 v4">${[['pedidos', 'Pedidos'], ['historial', 'Historial'], ['anio', 'Año ' + anio], ['oficio', 'De oficio']].map(([k, n]) => `<button data-a="vest" data-q="vghoja" data-v="${k}" class="${vg.hoja === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  const cifras = l => `<div class="vcifras">${l.map(([n, t]) => `<div><b>${n}</b><small>${t}</small></div>`).join('')}</div>`;
  const resp = id => `<input name="vestresp" data-id="${id}" maxlength="150" placeholder="Respuesta (opcional)" aria-label="Respuesta">`;
  const selAnio = `<select name="vganio" aria-label="Año">${vestAnios().map(a => `<option ${a === anio ? 'selected' : ''}>${a}</option>`).join('')}</select>`;
  let html = '';
  if (vg.hoja === 'oficio') html = ofiPanel();
  else if (vg.hoja === 'pedidos') {
    const ven = todos.filter(p => p.anio === w.anio && p.mes === w.mes), pend = todos.filter(p => vestEstado(p) === 'pend'), sol = vestSolicitudes().filter(x => x.estado === 'pend'), hechos = ven.filter(p => vestEstado(p) !== 'pend');
    html = `<div class="vventanas">${VEST_VENTANAS.map(([m, n]) => `<div class="${m === w.mes ? 'on' : ''}"><b>${n}</b><small>${m === w.mes ? (abierta ? 'abierta' : 'próxima') : '&nbsp;'}</small></div>`).join('')}</div>
      ${cifras([[ven.length, 'pedidos'], [pend.length, 'por autorizar'], [ven.filter(p => vestEstado(p) !== 'no').reduce((n, p) => n + vestTotal(p.lineas), 0), 'puntos']])}
      <div class="vped"><b>Pedido de ${w.nombre.toLowerCase()} ${w.anio}</b><small>Todos los usuarios, estén o no autorizados. Lo denegado no sale.</small>${vestBotones(`ventana|${w.anio}|${w.mes}`)}</div>
      <h4 class="vsec">POR AUTORIZAR · ${pend.length}</h4>${pend.map(p => { const a = vestQuien(p); return vestPlegado(p, `${vestLineas(p, true)}${vestQuitadas(p)}
        <div class="vcab vtotal"><span>Total<small class="vrotulo">Le quedarían ${vestAsignado(p.anio) - vestGastado(a, p.anio)} pts</small></span><em>${vestTotal(p.lineas)} pts</em></div>${resp(p.id)}
        <div class="vacc"><button class="vsi" data-a="vest" data-q="vgsi" data-v="${p.id}">Autorizar</button><button class="vno" data-a="vest" data-q="vgno" data-v="${p.id}">Denegar</button></div>
        <div class="vdoc"><button class="pri" data-a="vest" data-q="doc" data-v="pedido|${p.id}|ver">Vista previa de ${esc(a)}</button></div>`); }).join('') || '<p class="mu">No hay pedidos por autorizar.</p>'}
      <h4 class="vsec">EXTRAORDINARIAS · ${sol.length}</h4>${sol.map(x => desplegable('vs-' + x.id, 'vped', `<span class="vcab"><span><b>${esc(x.quien)}</b><small class="vrotulo">${esc(x.nombre)}</small></span><span class="vest-pend">Pendiente</span></span>`, `${vestCab(x)}</div>${vestDetalle(x)}${resp(x.id)}
        <div class="vacc"><button class="vsi" data-a="vest" data-q="solsi" data-v="${x.id}">Aprobar</button><button class="vno" data-a="vest" data-q="solno" data-v="${x.id}">Denegar</button></div>`)).join('') || '<p class="mu">Nada pendiente de resolver.</p>'}
      ${hechos.length ? `<h4 class="vsec">YA RESUELTOS · ${hechos.length}</h4>${hechos.map(p => vestPlegado(p, vestResuelto(p))).join('')}` : ''}`;
  } else if (vg.hoja === 'historial') {
    const gente = [...new Set([...todos.map(vestQuien), ...vestSolicitudes().map(x => x.quien)])].sort(), lista = todos.filter(p => String(p.anio) === anio && (!vg.quien || vestQuien(p) === vg.quien));
    html = `<div class="vfiltros"><select name="vgquien" aria-label="Agente"><option value="">Todos</option>${gente.map(a => `<option ${a === vg.quien ? 'selected' : ''}>${a}</option>`).join('')}</select>${selAnio}</div>
      ${vg.quien ? `<h4 class="vsec">${esc(vg.quien)} · ${anio}</h4><div class="vped"><div class="vcab"><small>Gastados <b>${vestGastado(vg.quien, anio)}</b></small><small>Disponibles <b>${vestAsignado(anio) - vestGastado(vg.quien, anio)}</b></small></div>${vestBotones(`usuario|${vg.quien}|${anio}`)}</div>` : ''}
      ${VEST_VENTANAS.map(([m, n]) => { const l = lista.filter(p => p.mes === m); return l.length ? `<h4 class="vsec">${n.toUpperCase()} ${anio}</h4>${l.map(p => vestPlegado(p, vestResuelto(p))).join('')}
        ${vg.quien ? '' : `<div class="vped"><b>Pedido de ${n.toLowerCase()} ${anio}</b><small>Todos los usuarios, menos lo denegado</small>${vestBotones(`ventana|${anio}|${m}`)}</div>`}` : ''; }).join('') || '<p class="mu">No hay pedidos.</p>'}`;
  } else {
    const gente = [...new Set(todos.filter(p => String(p.anio) === anio).map(vestQuien))].sort(), suma = gente.reduce((n, a) => n + vestGastado(a, anio), 0);
    html = `<div class="vfiltros">${selAnio}</div>${cifras([[todos.filter(p => String(p.anio) === anio).length, 'pedidos'], [suma, 'gastados'], [vestAsignado(anio), 'por agente']])}
      <h4 class="vsec">PUNTOS DE CADA UNO</h4><div class="vped"><table class="vtabla"><tr><th>Agente</th><th>Ene</th><th>May</th><th>Oct</th><th>Quedan</th></tr>${gente.map(a => `<tr><td><button data-a="vest" data-q="vgver" data-v="${a}">${a}</button></td>${VEST_VENTANAS.map(([m]) => `<td>${vestGastado(a, anio, m) || '—'}</td>`).join('')}<td>${vestAsignado(anio) - vestGastado(a, anio)}</td></tr>`).join('') || '<tr><td colspan="5">Sin pedidos</td></tr>'}</table></div>
      <div class="vped"><b>Resumen de ${anio}</b><small>Una hoja por usuario y el resumen con los totales</small>${vestBotones(`anio|${anio}`)}</div>`;
  }
  return `<div class="vest">${VEST_PRUEBA}${hojas}${html}</div>`;
}
// Informes con el mismo formato que los de servicios extraordinarios. Lo denegado no sale nunca
// en: ventana, año, usuario o un pedido suelto. Devuelve { m:{ partes, pie, area }, titulo, nombre }
function vestInforme([tipo, x, y], quienFirma = 'El Inspector Jefe') {
  const col = (t, u) => ({ t, u }), fin = (anio, mes) => new Date(anio, mes + 1, 1), vale = o => o.estado !== 'no', mio = yo !== 'INSPECTOR';
  const funcionario = a => `${a[0] === 'A' ? 'AGENTE' : a[0] === 'O' ? 'OFICIAL' : a === 'J-1' ? 'INSPECTOR JEFE' : 'INSPECTOR'} ${a}`;
  const estadoDe = p => vestEstado(p) === 'si' ? 'Autorizado' : 'Pendiente de autorizar';
  // Las solicitudes extraordinarias van con la ventana en la que se piden: hasta enero, de febrero a mayo y de junio a octubre
  const ventanaDe = t => { const d = new Date(t); return VEST_VENTANAS.find(([m]) => m >= d.getMonth())?.[0] ?? 9; };
  const pedidos = (a, anio, mes) => vestTodos().filter(p => vale(p) && p.lineas.length && vestQuien(p) === a && String(p.anio) === String(anio) && (mes === undefined || p.mes === +mes)).sort((p, q) => p.mes - q.mes || p.t - q.t);
  const extras = (a, anio, mes) => vestSolicitudes().filter(s => vale(s) && s.quien === a && String(new Date(s.t).getFullYear()) === String(anio) && (mes === undefined || ventanaDe(s.t) === +mes));
  const tabla = (rotulo, lineas) => [{ h2:rotulo }, { cols:[col('Prenda', 7), col('Talla', 3), col('Unidades', 2), col('Puntos/ud.', 2), col('Puntos', 2)], filas:[...lineas.map(l => ({ c:[l.nombre, l.talla || '-', l.n, l.pts, l.n * l.pts] })), { c:['Subtotal', '', vestUds(lineas), '', vestTotal(lineas)], suma:true }] }];
  const tablaExtra = l => l.length ? [{ h2:'SOLICITUDES EXTRAORDINARIAS (SIN PUNTOS)' }, { cols:[col('Prenda', 7), col('Talla', 3), col('Unidades', 2), col('Estado', 4)], filas:l.flatMap(s => [{ c:[s.nombre, s.talla || '-', s.n, VEST_ESTADO[s.estado]] }, { nota:'Motivo: ' + s.motivo.toLowerCase() }]) }] : [];
  const ahora = new Date().toLocaleString('es-ES', { day:'numeric', month:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' });
  const hecho = (partes, titulo, nombre, interno) => ({ m:{ partes, pie:`${interno ? 'Documento interno' : 'Resumen personal'} · EN PRUEBAS, sin validez oficial · Generado el ${ahora}`, area:'Vestuario' }, titulo, nombre });
  const suma_ = l => l.reduce((n, p) => n + vestTotal(p.lineas), 0);
  if (tipo === 'pedido') {
    const p = vestTodos().find(o => o.id === x); if (!p || !vale(p)) return;
    const a = vestQuien(p), total = vestTotal(p.lineas), otros = vestGastado(a, p.anio) - total, rot = `${p.ventana} ${p.anio}`;
    return hecho([{ h1:mio ? `MI PEDIDO DE VESTUARIO · ${a}` : `PEDIDO DE VESTUARIO · ${a}`, sub:`${rot} · ${estadoDe(p)}`, hoja:a }, ...tabla('PRENDAS SOLICITADAS', p.lineas), ...tablaExtra(extras(a, p.anio, p.mes)),
      { h2:'RESUMEN' }, { cols:[col('Apartado', 12), col('Puntos', 4)], filas:[{ c:[`Asignados en ${p.anio}`, vestAsignado(p.anio)] }, { c:['Gastados en otros pedidos del año', otros] }, { c:['Este pedido', total] }, { c:['Disponibles', vestAsignado(p.anio) - otros - total], suma:true }] },
      { total:['TOTAL PUNTOS', total, 'puntos'] }], `vestuario ${a}`, `Vestuario ${a} ${rot}`);
  }
  const hoja = (a, anio, mes) => { const l = pedidos(a, anio, mes); return [...(mes === undefined ? l.flatMap(p => tabla(`${p.ventana.toUpperCase()} · ${estadoDe(p).toUpperCase()}`, p.lineas)) : l.flatMap(p => tabla('PRENDAS SOLICITADAS', p.lineas))), ...tablaExtra(extras(a, anio, mes))]; };
  if (tipo === 'usuario') {
    const g = vestGastado(x, y);
    return hecho([{ h1:`VESTUARIO · ${x}`, sub:`Año ${y}`, hoja:x }, ...hoja(x, y), { h2:'RESUMEN' }, { cols:[col('Apartado', 12), col('Puntos', 4)], filas:[{ c:[`Asignados en ${y}`, vestAsignado(y)] }, ...VEST_VENTANAS.map(([m, n]) => ({ c:[n, vestGastado(x, y, m)] })), { c:['Disponibles', vestAsignado(y) - g], suma:true }] }, { total:['TOTAL PUNTOS', g, 'puntos'] }], `vestuario ${x}`, `Vestuario ${x} ${y}`);
  }
  // Ventana (con mes) o año entero: una hoja por funcionario y, al final, el resumen y las firmas
  const anual = tipo === 'anio', anio = x, mes = anual ? undefined : +y, rot = anual ? `Año ${anio}` : `${VEST_MES[mes]} ${anio}`;
  const gente = TODOS().filter(a => pedidos(a, anio, mes).length || extras(a, anio, mes).length);
  const todos = gente.flatMap(a => pedidos(a, anio, mes)), cierre = anual ? fin(+anio, 9) : fin(+anio, mes), provisional = Date.now() < cierre.getTime();
  const fecha_ = cierre.toLocaleDateString('es-ES', { day:'2-digit', month:'2-digit', year:'numeric' });
  const franja = { franja:[['Periodo', rot], provisional ? ['Cierre (provisional)', fecha_] : ['Cierre', fecha_ + (todos.some(p => vestEstado(p) === 'pend') ? ' · hay pendientes' : '')]] };
  const partes = [{ h1:anual ? 'VESTUARIO DEL AÑO' : 'PEDIDO DE VESTUARIO', hoja:'Detalle' }, franja];
  if (!gente.length) partes.push({ cols:[col('Pedidos', 16)], filas:[{ nota:'No hay pedidos.' }] });
  gente.forEach((a, n) => {
    const l = pedidos(a, anio, mes), est = l.length ? (l.every(p => vestEstado(p) === 'si') ? 'Autorizado' : 'Pendiente de autorizar') : 'Solo solicitudes extraordinarias';
    partes.push({ h1:funcionario(a), sub:`${rot} · ${est}`, salto:n > 0 }, ...hoja(a, anio, mes), { total:[`TOTAL PUNTOS ${a}`, suma_(l), 'puntos'] });
  });
  const filas = gente.map(a => { const l = pedidos(a, anio, mes); return { c:[a, l.length ? (l.every(p => vestEstado(p) === 'si') ? 'Autorizado' : 'Pendiente') : '-', l.reduce((n, p) => n + vestUds(p.lineas), 0), suma_(l), vestAsignado(anio) - vestGastado(a, anio)] }; });
  const r = {}, apunta = (n, t, c) => { const k = `${n}|${t || '-'}`; r[k] = (r[k] || 0) + c; };
  todos.forEach(p => p.lineas.forEach(l => apunta(l.nombre, l.talla, l.n)));
  gente.forEach(a => extras(a, anio, mes).forEach(s => apunta(s.nombre, s.talla, s.n)));
  const claves = Object.keys(r).sort((a, b) => a.localeCompare(b, 'es', { numeric:true })), uds = claves.reduce((n, k) => n + r[k], 0);
  partes.push({ h1:'RESUMEN Y TOTALES', salto:true, hoja:'Resumen' }, franja, { h2:'RESUMEN POR FUNCIONARIO' },
    { cols:[col('Funcionario', 3), col('Estado', 4), col('Prendas', 3), col('Puntos', 3), col('Le quedan', 3)], filas:[...filas, { c:['TOTAL', '', todos.reduce((n, p) => n + vestUds(p.lineas), 0), suma_(todos), ''], suma:true }] },
    { h2:'PRENDAS PARA EL PROVEEDOR (CON LAS EXTRAORDINARIAS)' }, { cols:[col('Prenda', 8), col('Talla', 4), col('Unidades', 4)], filas:[...claves.map(k => ({ c:[...k.split('|'), r[k]] })), { c:['Total', '', uds], suma:true }] },
    { total:['TOTAL PUNTOS', suma_(todos), 'puntos'] }, { firmas:[quienFirma, 'Conforme'] });
  return hecho(partes, `vestuario ${rot.toLowerCase()}`, `Vestuario ${rot}`, true);
}
function vistaSolicitudes() {
  const s = vest.sol, grupos = s.p ? vestGrupos(s.p) : [], todas = vestSolicitudes(), mias = todas.filter(x => x.quien === miCodigo());
  const falta = !s.motivo ? 'Elige el motivo.' : !s.p ? 'Elige la prenda.' : grupos.some(g => !s.sel[g]) ? 'Falta la talla.' : !s.texto.trim() ? 'Explica el motivo.' : '';
  return `<div class="vest">${VEST_PRUEBA}${vestHojas()}
    <h4 class="vsec">NUEVA SOLICITUD A JEFATURA</h4><div class="vcesta">
      <small class="vrotulo">Motivo</small><div class="vtallas">${VEST_MOTIVOS.map(m => `<button data-a="vest" data-q="solmotivo" data-v="${m}" class="${s.motivo === m ? 'on' : ''}">${m}</button>`).join('')}</div>
      <small class="vrotulo">Prenda</small><select name="vestprenda" aria-label="Prenda"><option value="">Elige…</option>${[...VEST_EXTRA, ...vestCatalogo()].map(p => `<option value="${p[0]}" ${s.p === p[0] ? 'selected' : ''}>${p[1]}</option>`).join('')}</select>
      ${s.p ? `<div class="vlinea vsolp"><span class="vmini vgran">${vestFoto(s.p)}</span><span class="vnom"><b>Cantidad</b></span><span class="paso"><button data-a="vest" data-q="solmenos" aria-label="Uno menos">−</button><b>${s.n}</b><button data-a="vest" data-q="solmas" aria-label="Uno más">+</button></span></div>` : ''}
      ${grupos.map(g => `<small class="vrotulo">${VEST_TALLAS[g][0]}</small>${vestChips('*', g, s.sel[g])}`).join('')}
      <small class="vrotulo">Explicación (sin datos de intervenciones ni de salud)</small><textarea name="vesttexto" rows="3" maxlength="300" aria-label="Explicación">${esc(s.texto)}</textarea>
      <p class="error" id="vestfalta">${falta}</p>
      <button class="voro" data-a="vest" data-q="solenviar">Enviar a Jefatura</button>
      <small class="vrotulo">No resta puntos.</small></div>
    <h4 class="vsec">MIS SOLICITUDES</h4>${mias.map(x => `<div class="vped">${vestCab(x)}<span class="vest-${x.estado}">${VEST_ESTADO[x.estado]}</span></div>${vestDetalle(x)}${x.resp ? `<p class="vtexto"><b>Jefatura:</b> ${esc(x.resp)}</p>` : ''}
      <div class="vacc"><button data-a="vest" data-q="solborrar" data-v="${x.id}">${x.estado === 'pend' ? 'Retirar' : 'Borrar'}</button></div></div>`).join('') || '<p class="mu">Todavía no hay solicitudes.</p>'}</div>`;
}
function vistaVestuario() {
  vestImagenes();
  if (vest.hoja === 'extra') return vistaSolicitudes();
  const w = vestVentana(), anio = String(w.anio), pedidos = vestPedidos(), hoy = new Date();
  const gastados = pedidos.filter(p => String(p.anio) === anio && p.id !== vest.cambia && vestEstado(p) !== 'no').reduce((n, p) => n + vestTotal(p.lineas || []), 0);
  const libres = vestAsignado(anio) - gastados, cesta = vestCesta(), total = vestTotal(cesta), abierta = hoy.getFullYear() === w.anio && hoy.getMonth() === w.mes;
  const tarjeta = p => { const pts = vestPuntos(p), en = vest.cesta[p[0]]?.n;
    return `<div class="vp"><div class="vfoto">${vestFoto(p[0])}<span class="vpts">${pts ? pts + ' pts' : 'sin puntos'}</span></div><b>${p[1]}</b>${
      vest.editar ? `<label class="veditar">Puntos <input inputmode="numeric" maxlength="4" name="vestpts" data-id="${vestBase(p[0])}" value="${pts || ''}" aria-label="Puntos de ${p[1]}"></label>`
        : `<button data-a="vest" data-q="mas" data-v="${p[0]}" ${pts ? '' : 'disabled'}>${en ? `En la cesta · ${en}` : 'Añadir'}</button>`}</div>`; };
  const linea = l => `<div class="vitem"><div class="vlinea"><span class="vmini">${vestFoto(l.p)}</span><span class="vnom"><b>${l.nombre}</b><small>${l.pts} pts</small></span>
    <span class="paso"><button data-a="vest" data-q="menos" data-v="${l.p}" aria-label="Uno menos">−</button><b>${l.n}</b><button data-a="vest" data-q="mas" data-v="${l.p}" aria-label="Uno más">+</button></span></div>${
    vestGrupos(l.p).map(g => `<small class="vrotulo">${VEST_TALLAS[g][0]}</small>${vestChips(l.p, g, vest.cesta[l.p].sel[g])}`).join('')}</div>`;
  const faltan = cesta.filter(l => vestFalta(l.p)).map(l => l.nombre);
  const pedido = p => p.oficio ? ofiPedido(p) : `<div class="vped"><div class="vcab"><b>${p.ventana} ${p.anio}</b><span class="vest-${vestEstado(p)}">${VEST_PED[vestEstado(p)]}</span><em>${vestTotal(p.lineas || [])} pts</em></div>
    <small>${(p.lineas || []).map(l => `${l.n} × ${esc(l.nombre)}${l.talla ? ` (${esc(l.talla)})` : ''}`).join(' · ')}</small>
    ${vestAbierto(p) ? `<div class="vacc"><button data-a="vest" data-q="cambiar" data-v="${p.id}">Modificar</button><button data-a="vest" data-q="borrar" data-v="${p.id}">Borrar</button></div>` : vestEstado(p) === 'si' ? '<small>Autorizado: ya no se puede cambiar</small>' : '<small>Ventana cerrada</small>'}${p.quitadas?.length ? `<p class="vtexto"><b>Jefatura ha quitado:</b></p>${vestQuitadas(p)}` : ''}${p.resp ? `<p class="vtexto"><b>Jefatura:</b> ${esc(p.resp)}</p>` : ''}${vestEstado(p) === 'no' ? '' : vestBotones('pedido|' + p.id)}</div>`;
  return `<div class="vest">${VEST_PRUEBA}${vestHojas()}
    <div class="vhero"><div class="vcab"><span class="vrot">VESTUARIO · ${anio}</span><small>${miCodigo()} · en pruebas</small></div>
      <div class="vgrande"><b>${libres}</b> puntos disponibles</div>
      <div class="vbarra"><i style="width:${Math.min(100, gastados / (vestAsignado(anio) || 1) * 100)}%"></i></div>
      <div class="vcab"><small>Gastados <b>${gastados}</b></small><small>Asignados <b>${vestAsignado(anio)}</b></small></div></div>
    <div class="vventanas">${VEST_VENTANAS.map(([m, n]) => `<div class="${m === w.mes ? 'on' : ''}"><b>${n}</b><small>${m === w.mes ? (abierta ? 'abierta' : 'próxima') : '&nbsp;'}</small></div>`).join('')}</div>
    ${vestFicha()}
    ${cesta.length ? `<h4 class="vsec">${vest.cambia ? 'MODIFICANDO PEDIDO' : 'MI CESTA'}</h4><div class="vcesta">${cesta.map(linea).join('')}
      <div class="vcab vtotal"><span>Total</span><em>${total} pts</em></div>${total > libres ? `<p class="error">Te pasas en ${total - libres} puntos.</p>` : ''}
${faltan.length ? `<p class="error">Falta la talla en: ${faltan.join(', ')}.</p>` : ''}
      <button class="voro" data-a="vest" data-q="pedir" ${total > libres || faltan.length ? 'disabled' : ''}>${vest.cambia ? 'Guardar cambios' : `Confirmar pedido de ${w.nombre.toLowerCase()}`}</button>
      <button class="vsec2" data-a="vest" data-q="vaciar">${vest.cambia ? 'Cancelar cambios' : 'Vaciar cesta'}</button></div>` : ''}
    <h4 class="vsec">CATÁLOGO</h4>
    <div class="vchips">${VEST_CATS.map(c => `<button data-a="vest" data-q="cat" data-v="${c}" class="${vest.cat === c ? 'on' : ''}">${c}</button>`).join('')}</div>
    <button class="vsec2" data-a="vest" data-q="editar">${vest.editar ? 'Terminar de editar puntos' : '✎ Editar puntos'}</button>
    <div class="vgrid">${vestCatalogo().filter(p => vest.cat === 'Todo' || p[2] === vest.cat).map(tarjeta).join('')}</div>
    <h4 class="vsec">MIS PEDIDOS</h4>${pedidos.map(pedido).join('') || '<p class="mu">Todavía no hay pedidos.</p>'}</div>`;
}
const vestError = err => { console.error(err); alert('No se ha podido guardar. Comprueba que las reglas nuevas están publicadas en Firebase.'); };
async function tocarVestuario(q, v) {
  const c = vest.cesta, s = vest.sol, resp = $(`[name=vestresp][data-id="${v}"]`)?.value.trim() || '';
  document.activeElement?.blur?.();
  if (q === 'hoja') { vest.hoja = v; scrollTo(0, 0); }
  else if (q === 'solmotivo') s.motivo = v;
  else if (q === 'solmas') s.n = Math.min(20, s.n + 1);
  else if (q === 'solmenos') s.n = Math.max(1, s.n - 1);
  else if (q === 'solenviar') {
    if (!s.motivo || !s.p || !s.texto.trim() || vestGrupos(s.p).some(g => !s.sel[g])) return $('#vestfalta').scrollIntoView({ block:'center' });
    const o = { t:Date.now(), quien:miCodigo(), motivo:s.motivo, p:s.p, nombre:[...VEST_EXTRA, ...vestCatalogo()].find(x => x[0] === s.p)[1], n:s.n, talla:vestTalla(s.p, s.sel), texto:s.texto.trim(), estado:'pend' };
    try { await ponerDato('vestuario/solicitudes/s' + o.t, o); vest.sol = { motivo:'', p:'', n:1, sel:{}, texto:'' }; } catch (err) { vestError(err); }
  } else if (q === 'solborrar') return confirmar('¿Borrar la solicitud?', 'Desaparece también para Jefatura.', async () => {
    try { await ponerDato('vestuario/solicitudes/' + v, null); pintar(); } catch (err) { vestError(err); } }, 'Borrar', 'mal');
  else if (q === 'doc') {
    const partes = v.split('|'), f = partes.pop(), saca = firma => {
      const d = vestInforme(partes, firma);
      // Cada uno descarga lo suyo; lo de los demás, solo J-2
      if (!d || (yo !== 'INSPECTOR' && !(partes[0] === 'pedido' && vestPedidos().some(p => p.id === partes[1])))) return;
      if (f === 'ver') return vistaPrevia(d.m, d.titulo, d.nombre, 'pdf');
      const [, ext, hacer, tipo] = FORMATOS[f];
      INF.area(d.m.area); const datos = INF[hacer](d.m.partes, d.m.pie); INF.area();
      return entregar(`${d.nombre}.${ext}`, datos, tipo);
    };
    if (partes[0] !== 'ventana' && partes[0] !== 'anio') return saca();
    ventana(`<p><b>¿Quién firma el informe?</b></p><div class="botones firmas"><button type="button" class="pri" data-f="El Inspector Jefe">El Inspector Jefe</button><button type="button" data-f="El Jefe Accidental">El Jefe Accidental</button></div><div class="botones"><button type="button" data-h="cerrar">Cancelar</button></div>`);
    return document.querySelectorAll('#hoja [data-f]').forEach(b => b.onclick = () => { $('#hoja').close(); saca(b.dataset.f); });
  }
  else if (q === 'vghoja') vg.hoja = v;
  else if (q === 'ofpara') ofi.para = v;
  else if (q === 'ofmas' && ofi.items[v]) ofi.items[v] = Math.min(20, ofi.items[v] + 1);
  else if (q === 'ofmenos' && ofi.items[v] && --ofi.items[v] < 1) delete ofi.items[v];
  else if (q.startsWith('ap') && yo === 'INSPECTOR') {
    const y = apSel(), val = ap.val ?? vestAsignado(y);
    if (q === 'apanio') Object.assign(ap, { anio:v, val:null });
    else if (q === 'apsuma') ap.val = Math.min(5000, val + 10);
    else if (q === 'apresta') ap.val = Math.max(0, val - 10);
    else if (q === 'apguardar') {
      const justos = TODOS().filter(a => vestGastado(a, Number(y)) > val);
      return confirmar(`¿Asignar ${val} puntos en ${y}?`, `Es la cifra de cada persona.${justos.length ? ` Ya han gastado más y se quedan en negativo: ${justos.join(', ')}.` : ''}`, async () => {
        try { await ponerDato('vestuario/asignacion/' + y, val); Object.assign(ap, { anio:y, val:null }); } catch (err) { vestError(err); }
        pintar();
      }, 'Guardar');
    }
  }
  else if (q === 'ofdar' && yo === 'INSPECTOR') {
    const l = ofiLineas(), gente = ofiGente(), w = vestVentana(), total = vestTotal(l), motivo = ofi.motivo.trim() || 'Dotación de oficio';
    if (!l.length || !gente.length) return;
    const justos = gente.filter(a => vestAsignado(w.anio) - vestGastado(a, w.anio) < total);
    return confirmar(`¿Añadir ${vestUds(l)} ${vestUds(l) === 1 ? 'prenda' : 'prendas'} a ${gente.length === 1 ? gente[0] : gente.length + ' usuarios'}?`, `Se descuentan ${total} puntos a cada uno.${justos.length ? ` Se quedan en negativo: ${justos.join(', ')}.` : ''}`, async () => {
      const t = Date.now();
      try {
        for (const a of gente) {
          const mias = a === SOPORTE ? vestDatos().tallas : a === 'J-2' ? vestDatos()['tallas-j2'] : null;
          const lineas = l.map(b => { const [p, nombre] = vestPara(VEST.find(v => v[0] === b.p), a); return { ...b, p, nombre }; }).map(x => { const sel = Object.fromEntries(vestGrupos(x.p).filter(g => vestTallaDe(mias, g)).map(g => [g, vestTallaDe(mias, g)])); return { ...x, sel, talla:vestTalla(x.p, sel) }; });
          await ponerDato(`vestuario/pedidos/o${t}-${cuenta(a)}`, { t, oficio:t, quien:a, anio:w.anio, mes:w.mes, ventana:w.nombre, estado:'si', motivo, lineas });
        }
        ofi = ofiNuevo();
      } catch (err) { vestError(err); }
      pintar();
    }, 'Añadir');
  }
  else if (q === 'ofanular' && yo === 'INSPECTOR') {
    const l = vestTodos().filter(p => String(p.oficio) === v);
    if (l.length) return confirmar('¿Anular la entrega?', `Se quita a ${l.length === 1 ? l[0].quien : l.length + ' usuarios'} y recuperan los puntos.`, async () => {
      try { for (const p of l) await ponerDato('vestuario/pedidos/' + p.id, null); } catch (err) { vestError(err); }
      pintar();
    }, 'Anular', 'mal');
  }
  else if (q === 'ofitalla') {
    const [idp, i, g, o] = v.split('|'), p = vestPedidos().find(x => x.id === idp), linea = p?.lineas[i];
    if (linea) {
      // La talla vale también para las demás prendas del mismo tipo que aún no la tengan
      const { id, ...resto } = p, pon = (x, k) => { if (k !== +i && (!vestGrupos(x.p).includes(g) || x.sel?.[g])) return x; const sel = { ...x.sel, [g]:o }; return { ...x, sel, talla:vestTalla(x.p, sel) }; };
      try {
        await ponerDato('vestuario/pedidos/' + id, { ...resto, lineas:p.lineas.map(pon) });
        if (!vestMia(g)) await ponerDato(`vestuario/${vestTallas()}/` + g, o);
      } catch (err) { vestError(err); }
    }
  }
  else if (q === 'vgver') { vg.hoja = 'historial'; vg.quien = v; }
  else if (['vgsi', 'vgno', 'vgundo', 'vgquitar'].includes(q) && yo === 'INSPECTOR') {
    const [idp, n] = v.split('|'), lee = () => vestTodos().find(p => p.id === idp), pon = async cambio => {
      const p = lee(); if (!p) return;
      const { id, ...o } = p;
      try { await ponerDato('vestuario/pedidos/' + id, { ...o, quien:vestQuien(o), tr:Date.now(), ...cambio }); pintar(); } catch (err) { vestError(err); }
    };
    const p = lee(); if (!p) return;
    if (q === 'vgno') return pedirMotivo(`¿Denegar el pedido de ${vestQuien(p)}?`, 'Se le devuelven los puntos y no saldrá en el PDF.', motivo => { abiertas.delete('vg-' + idp); pon({ estado:'no', resp:motivo }); }, 'Aceptar', resp);
    if (q === 'vgquitar') {
      const l = p.lineas[n]; if (!l || vestEstado(p) !== 'pend') return;
      return pedirMotivo(`¿Quitar ${l.n} × ${l.nombre}${l.talla ? ` (${l.talla})` : ''}?`, p.lineas.length === 1 ? `Es lo único que pide ${vestQuien(p)}: el pedido quedará denegado.` : `Se quita del pedido de ${vestQuien(p)}, se le devuelven ${l.n * l.pts} puntos y no saldrá en el PDF.`, motivo => {
        // Se busca otra vez: el pedido ha podido cambiar con la ventana abierta
        const ya = lee(), k = ya?.lineas.findIndex(x => x.p === l.p && x.talla === l.talla && x.n === l.n);
        if (!ya || k < 0 || vestEstado(ya) !== 'pend') return alert('El pedido ha cambiado. Revísalo y vuelve a intentarlo.');
        if (ya.lineas.length === 1) { abiertas.delete('vg-' + idp); return pon({ estado:'no', resp:motivo }); }
        pon({ lineas:ya.lineas.filter((_, i) => i !== k), quitadas:[...(ya.quitadas || []), { ...l, motivo }] });
      });
    }
    abiertas.delete('vg-' + idp);
    await pon(q === 'vgsi' ? { estado:'si', resp } : { estado:'pend', resp:'' });
  }
  else if ((q === 'solsi' || q === 'solno') && yo === 'INSPECTOR') {
    const { id, ...o } = vestSolicitudes().find(x => x.id === v) || {};
    if (q === 'solno' && id) return pedirMotivo(`¿Denegar la solicitud de ${o.quien}?`, `${o.nombre}. No saldrá en el PDF.`, async motivo => {
      try { await ponerDato('vestuario/solicitudes/' + id, { ...o, estado:'no', resp:motivo, tr:Date.now() }); pintar(); } catch (err) { vestError(err); } }, 'Aceptar', resp);
    if (id) try { await ponerDato('vestuario/solicitudes/' + id, { ...o, estado:q === 'solsi' ? 'si' : 'no', resp, tr:Date.now() }); } catch (err) { vestError(err); }
  }
  if (q === 'cat') vest.cat = v;
  else if (q === 'editar') vest.editar = !vest.editar;
  else if (q === 'mas') { c[v] ||= { n:0, sel:Object.fromEntries(vestGrupos(v).map(g => [g, vestMia(g)])) }; c[v].n = Math.min(20, c[v].n + 1); }
  else if (q === 'mias') { vest.mias = !vest.mias; vest.talla = ''; }
  else if (q === 'ficha') vest.talla = vest.talla === v ? '' : v;
  else if (q === 'sintalla') { try { for (const g of v.split('|')) await vestQuitaTalla(g); } catch (err) { vestError(err); } }
  else if (q === 'talla') {
    const [id, g, o] = v.split('|');
    if (id === '*') s.sel[g] = o;
    // En la cesta cambia esa prenda; la primera elección queda además como «mi talla»
    if (id && c[id]) { c[id].sel[g] = o; VEST_TALLAS[g][2].forEach(x => { if (c[x] && !c[x].sel[g]) c[x].sel[g] = o; }); }
    const nueva = id ? o : vestMia(g) === o ? null : o;
    if (!id || !vestMia(g)) try { await (nueva === null ? vestQuitaTalla(g) : ponerDato(`vestuario/${vestTallas()}/` + g, nueva)); } catch (err) { vestError(err); }
  }
  else if (q === 'menos' && c[v] && --c[v].n < 1) delete c[v];
  else if (q === 'vaciar') { vest.cesta = {}; vest.cambia = ''; }
  else if (q === 'cambiar') {
    const p = vestPedidos().find(x => x.id === v);
    if (p && vestAbierto(p)) { vest.cambia = v; vest.cesta = Object.fromEntries((p.lineas || []).map(l => [vestPara([vestBase(l.p)], miCodigo())[0], { n:l.n, sel:Object.fromEntries(vestGrupos(l.p).map(g => [g, VEST_TALLAS[g][1].find(o => (l.talla || '').split(' · ').includes(o)) || ''])) }])); scrollTo(0, 0); }
  } else if (q === 'borrar') return confirmar('¿Borrar el pedido?', 'Los puntos vuelven a estar disponibles.', async () => {
    try { await ponerDato('vestuario/pedidos/' + v, null); if (vest.cambia === v) { vest.cambia = ''; vest.cesta = {}; } pintar(); } catch (err) { vestError(err); } }, 'Borrar', 'mal');
  else if (q === 'pedir') {
    const lineas = vestCesta(), w = vestVentana(), antes = vestPedidos().find(x => x.id === vest.cambia);
    if (!lineas.length || lineas.some(l => vestFalta(l.p))) return;
    if (antes && !vestAbierto(antes)) { vest.cesta = {}; vest.cambia = ''; alert('Ese pedido ya está autorizado y no se puede cambiar.'); return pintar(); }
    const o = { t:Date.now(), quien:miCodigo(), anio:antes?.anio ?? w.anio, mes:antes?.mes ?? w.mes, ventana:antes?.ventana ?? w.nombre, lineas, ...(antes?.quitadas ? { quitadas:antes.quitadas } : {}) };
    try { await ponerDato('vestuario/pedidos/' + (vest.cambia || 'p' + Date.now()), o); vest.cesta = {}; vest.cambia = ''; } catch (err) { vestError(err); }
  }
  pintar();
}

// ---------- Piezas del diseño ----------
const ICONOS = { ropa:'<path d="M8 4L3 7l2 5 3-1v9h8v-9l3 1 2-5-5-3-4 4z"/>', carpeta:'<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', cal:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>', chk:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>', list:'<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  user:'<circle cx="10" cy="8" r="4"/><path d="M3 21c0-4 3-6 7-6 1.5 0 3 .3 4 1M15 18l2 2 4-4"/>', star:'<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', clk:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  msg:'<path d="M21 12a8.5 8.5 0 0 1-12.5 7.5L3 21l1.5-5A8.5 8.5 0 1 1 21 12z"/>', up:'<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', dl:'<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  x:'<path d="M7 7l10 10M17 7L7 17"/>', set:'<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>', euro:'<path d="M18 6a7 7 0 1 0 0 12M4 10h9M4 14h8"/>', mas:'<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>', doc:'<path d="M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h7"/>' };
const ico = k => `<i class="ico"><svg viewBox="0 0 24 24">${ICONOS[k]}</svg></i>`;
const caja = html => `<div class="box">${html}</div>`;
const fila = (i, t, sub, der = '') => `<div class="r">${ico(i)}<div class="t"><b>${t}</b><small>${sub}</small></div>${der}</div>`;
const plegable = (id, i, t, sub, html) => `<details class="fold" data-sec="${id}" ${abiertas.has(id) ? 'open' : ''}><summary class="r">${ico(i)}<div class="t"><b>${t}</b><small>${sub}</small></div><span class="go">›</span></summary><div class="cont">${html}</div></details>`;
// Stop pausa el reloj: lo ya consumido de las 24 horas se conserva al reanudar
const consumido = e => e.parada && e.desde ? Math.max(0, e.parada - e.desde) : 0;
const textoHoras = ms => { const min = Math.round(ms / 6e4); return `${Math.floor(min / 60)} h ${min % 60} min`; };
const plazo = () => estado.desde ? new Date(estado.desde + 864e5).toLocaleString('es-ES', { weekday:'short', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '';

// Felicitación de Año Nuevo: una sola vez a cada usuario, del 1 al 6 de enero de 2027
function felicitar() {
  const hoy = iso(new Date());
  if (!estado || document.hidden || hoy < '2027-01-01' || hoy > '2027-01-06' || $('#felicita')) return;
  if (document.body.classList.contains('sin-sesion') || (EN_LINEA && !extra.leidosListo)) return;
  const marca = 'anio2027-' + clave(yo);
  if (leer(marca) || dato('leidos')?.anio2027?.[clave(yo)]) return;
  const d = document.createElement('dialog');
  d.id = 'felicita';
  d.innerHTML = `<div class="fuegos" aria-hidden="true">✦ ✧ ✦</div><div class="anio">2027</div><h2>¡Feliz Año Nuevo, Familia!</h2><hr>
    <small>Nuestro propósito policial</small>
    <p>Cuidarnos entre nosotros, cubrirnos las espaldas y servir a San Miguel de Salinas con la misma ilusión el último turno que el primero. Que todos volvamos a casa al terminar cada servicio.</p>
    <button type="button" class="pri">¡A por el 2027!</button>`;
  document.body.append(d);
  d.querySelector('button').onclick = () => d.close();
  d.onclose = () => d.remove();
  d.showModal();
  // Se anota al mostrarla, en el móvil y en la base: no vuelve a salir aunque se cambie de móvil
  escribir(marca, '1');
  ponerDato(`leidos/anio2027/${clave(yo)}`, Date.now());
}
// Tablet y ordenador: menú a la izquierda e Inicio en bloques. Se pide que el lado corto de la pantalla
// tenga 600 px o más para que un móvil girado (o el teclado abierto) no cambie la disposición
const PANEL = matchMedia('(min-width:700px) and (min-device-width:600px) and (min-device-height:600px)');
// Desde 1000 px de ancho las pantallas se reparten además en dos columnas
const ANCHAS = [matchMedia('(min-width:1000px)'), matchMedia('(min-width:1600px)')];
[PANEL, ...ANCHAS].forEach(m => m.addEventListener('change', () => { document.activeElement?.blur?.(); pintar(); }));
const ROTULOS = { turnos:'Turnos', clasif:'Puntos', cuadrante:'Cuadrante', vestuario:'Vestuario', gestion:'Gestión', ajustes:'Ajustes' };
const nodo = (tag, clase) => { const e = document.createElement(tag); if (clase) e.className = clase; return e; };

// Inicio: el saludo y los cuatro datos en una cabecera, y el resto en bloques alineados
function inicioPanel(m) {
  if (m.querySelector(':scope > .ph')) return;
  const todo = [...m.children], saludo = todo[0], datos = todo.find(e => e.matches('.g2'));
  if (!saludo?.querySelector('.hero') || !datos) return;
  const semana_ = todo.find(e => e.matches('.sem')), ahora = todo.find(e => e.querySelector(':scope > .r > button.btn2[data-a="ir"]'));
  const bloques = [];
  let b = null;
  todo.filter(e => ![saludo, datos, semana_, ahora].includes(e)).forEach(e => {
    if (e.matches('h6')) bloques.push(b = { titulo:e.textContent.trim(), cosas:[] }); else b?.cosas.push(e);
  });
  const saca = t => { const i = bloques.findIndex(x => x.titulo.includes(t)); return i < 0 ? null : bloques.splice(i, 1)[0]; };
  const seccion = (titulo, ...cosas) => {
    const s = nodo('section', 'sc'), h = nodo('h6'), c = nodo('div', 'sc-c');
    h.textContent = titulo; c.append(...cosas.filter(Boolean)); s.append(h, c); return s;
  };
  const bloque = x => x && seccion(x.titulo, ...x.cosas);
  const fila = (clase, ...s) => { s = s.filter(Boolean); if (!s.length) return; const f = nodo('div', 'fl ' + (s.length > 1 ? clase : '')); f.append(...s); m.append(f); };

  const cab = nodo('div', 'ph'), marca = nodo('img', 'marc');
  marca.src = 'escudo.png'; marca.alt = '';
  cab.append(marca, ...saludo.children, datos);
  m.replaceChildren(cab);
  const citas = saca('CITACIONES'), extra_ = saca('EXTRA'), avisos = saca('TABL'), agenda = saca('AGENDA'), docs = saca('DOCUMENT');
  fila('', bloque(citas));
  if (semana_) {
    const lado = [ahora, ...(extra_?.cosas || [])].filter(Boolean);
    fila('f1', seccion('TU SEMANA', semana_), lado.length && seccion(ahora ? 'AHORA' : extra_.titulo, ...lado));
    fila('f2', bloque(avisos), bloque(agenda), bloque(docs), ...bloques.map(bloque));
  } else {
    fila('f3', ahora && seccion('AHORA', ahora), bloque(avisos));
    fila('f2', bloque(agenda), bloque(docs), ...bloques.map(bloque));
  }
}

function pantallaAncha() {
  const m = $('#vista'); m.dataset.v = vista;
  if (PANEL.matches) {
    if (vista === 'inicio') return inicioPanel(m);
    if (ROTULOS[vista] && m.children.length && !m.querySelector(':scope > .tit')) {
      const t = nodo('div', 'tit'), h = nodo('h1'), f = nodo('span');
      h.textContent = ROTULOS[vista];
      f.textContent = mayus(new Date().toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long', year:'numeric' }));
      t.append(h, f); m.prepend(t);
    }
  }
  if (!ANCHAS[0].matches || m.querySelector('.ancho2')) return;
  const raiz = vista === 'clasif' ? m.querySelector('.cl') : m;
  if (!raiz) return;
  const hijos = [...raiz.children].filter(e => !e.matches('.subp, .tit')), desde = e => { const i = hijos.indexOf(e); return i > 0 ? hijos.slice(i) : []; };
  let derecha = [], lado = false;
  if (vista === 'inicio' || vista === 'turnos') derecha = desde(hijos.find(e => e.matches('h6')));
  else if (vista === 'gestion') { const h = hijos.filter(e => e.matches('h6')); derecha = desde(h.find(e => e.textContent.trim().toLowerCase() === 'personal') || h[Math.ceil(h.length / 2)]); }
  else if (vista === 'clasif') derecha = hijos.filter(e => e.matches('.box, .cl-tot'));
  else if (vista === 'cuadrante' && ANCHAS[1].matches) { lado = true; derecha = hijos.filter(e => !e.matches('details.pm, button.entrada, .grupos, .leyenda')); }
  const izquierda = hijos.filter(e => !derecha.includes(e));
  if (!derecha.length || !izquierda.length) return;
  const caja = document.createElement('div'); caja.className = lado ? 'ancho2 lado' : 'ancho2';
  caja.append(...[izquierda, derecha].map(lista => { const d = document.createElement('div'); d.append(...lista); return d; }));
  raiz.append(caja);
}

function pintar() {
  setTimeout(felicitar, 600);
  if (!estado) return;
  porMes.clear();
  // El móvil del inspector apunta si está parada, para saber qué aviso mostrar
  if (EN_LINEA && manda() && 'caches' in window) caches.open('avisos-rol').then(c => c.put('./parada', new Response(estado.parada ? '1' : '')));
  $('#yo').hidden = EN_LINEA;
  // No repintar mientras alguien está rellenando un formulario
  const escribiendo = document.activeElement?.matches?.('#vista input, #vista select, #vista textarea') || (vista === 'gestion' && ($('#finales')?.dataset.sucio || (editaPrecios && $('#precios'))));
  const pest = document.querySelector('nav [data-v=gestion]');
  const conGestion = gestor() || oficial();
  pest.hidden = !conGestion; pest.style.display = conGestion ? '' : 'none';
  if (vista === 'gestion' && !conGestion) vista = 'turnos';
  const ropa = document.querySelector('nav [data-v=vestuario]');
  if (ropa) { ropa.hidden = !vestVe(); ropa.style.display = vestVe() ? '' : 'none'; }
  if (vista === 'vestuario' && !vestVe()) vista = 'inicio';
  const puntos_ = document.querySelector('nav [data-v=clasif]');
  puntos_.hidden = false; puntos_.style.display = '';
  const caja = $('.tabla'), x = caja?.scrollLeft, y = caja?.scrollTop;
  if (!escribiendo) $('#vista').innerHTML = vistas[vista]();
  pantallaAncha();
  if (caja && $('.tabla')) { $('.tabla').scrollLeft = x; $('.tabla').scrollTop = y; }
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('activo', b.dataset.v === vista));
  const clave_ = leToca() + '|' + libres().length + '|' + estado.turno;
  if (!estado.parada && leToca() === yo && clave_ !== ultimoAvisado) notificar('Te toca elegir turno', `Quedan ${libres().length} servicios libres`);
  ultimoAvisado = clave_;
  pintarCampana();
  revisionMensual();
}

// ---------- Sugerencias y errores: las envía cualquiera y solo las lee quien mantiene la app ----------
const SOPORTE = 'A-24';
let borrador = { tipo:'Sugerencia', texto:'' };
let enviarSug = async (id, o) => { await ponerDato('sugerencias/' + id, o); return true; };
const sugerencias = () => Object.entries(dato('sugerencias') || {}).map(([id, s]) => ({ ...s, id })).sort((a, b) => !!a.hecho - !!b.hecho || b.t - a.t);
const deQuien = d => d === 'inspector' ? 'J-2' : d[0].toUpperCase() + '-' + d.slice(1);
function panelSugerencias() {
  if (yo !== SOPORTE) return `<h3>Sugerencias</h3><div class="card sug"><b>Dime qué falta o el error que detectas</b>
    <label class="campo ancho"><span>Tipo</span><select name="sugtipo">${['Sugerencia', 'Error'].map(t => `<option ${t === borrador.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="campo ancho"><span>Mensaje</span><textarea name="sugtexto" rows="4" maxlength="800" placeholder="Ej.: en Turnos me falta… / al pulsar PDF pasa…">${esc(borrador.texto)}</textarea></label>
    <div class="botones"><button type="button" class="pri" data-a="sugenviar">Enviar</button></div>
    <p class="mu">Se envía con tu indicativo. No pongas nombres ni datos de actuaciones.</p></div>`;
  const l = sugerencias(), n = l.filter(s => !s.hecho).length;
  return `<h3>Sugerencias recibidas · ${n} sin hacer</h3>` + (l.map(s => `<div class="card sug ${s.hecho ? 'hecha' : ''}"><div class="fila"><b>${deQuien(s.de)} · ${esc(s.tipo)}</b><span class="mu">${new Date(s.t).toLocaleDateString('es-ES', { day:'numeric', month:'short' })}${s.hecho ? ' · hecho' : ''}</span></div>
    <p>${esc(s.texto)}</p><div class="botones">${s.hecho ? '' : `<button type="button" class="pri" data-a="sughecho" data-id="${s.id}">Hecho</button>`}<button type="button" data-a="sugborrar" data-id="${s.id}">Borrar</button></div></div>`).join('')
    || '<p class="mu">Todavía no hay ninguna.</p>');
}
async function mandarSugerencia() {
  const texto = borrador.texto.trim();
  if (!texto) return alert('Escribe el mensaje.');
  const de = cuenta(miCodigo());
  if (!await enviarSug(`s${Date.now()}_${de}`, { de, tipo:borrador.tipo, texto, t:Date.now() })) return alert('No se ha podido enviar. Revisa la conexión y vuelve a probar.');
  borrador = { tipo:'Sugerencia', texto:'' };
  document.activeElement?.blur(); pintar();
  alert('Enviado. Gracias.');
}

// ---------- Campanita: avisos pendientes de ver y número del icono ----------
// Salen de los datos que ya tiene la app. El ✓ solo quita la notificación, y se recuerda en este móvil
const vistos = () => { try { return JSON.parse(leer('visto-' + yo) ?? memoria['v' + yo] ?? '[]'); } catch { return []; } };
function darVisto(ids) {
  memoria['v' + yo] = JSON.stringify([...new Set([...vistos(), ...ids])].slice(-300));
  escribir('visto-' + yo, memoria['v' + yo]);
  pintarCampana();
}
function notificaciones() {
  if (!estado) return [];
  const l = [], mete = (id, titulo, texto, t) => l.push({ id, titulo, texto, t:t || 0 });
  const turnoDe = o => `${dia(o.fecha)} · ${TURNOS[o.turno].toLowerCase()}`;
  // El visto bueno propio: agentes, oficiales y mandos
  const resumenDe = u => {
    for (const [mes, r] of Object.entries(respuestas(u))) if (r.corregido && r.ok === undefined) mete(`corr:${mes}:${r.corregido}`, 'Resumen corregido', `Revisa ${soloMes(mes)} y da el visto bueno.`, r.corregido);
    const ahora = new Date(), mes = mesAnterior();
    if (mes >= PRIMER_MES && ahora.getDate() >= 5 && dato('tarifas')?.A && (u[0] === 'A' || precioDe(u)) && !respuestaDe(u, mes) && hayIngresos(datosDe(u, mes)) && !cerrado(u, mes))
      mete('res:' + mes, 'Resumen del mes disponible', `Revisa ${soloMes(mes)} y da el visto bueno.`);
  };
  if (gestor()) {
    if (TODOS().includes(JEFES[yo])) resumenDe(JEFES[yo]);
    if (TODOS().includes(JEFES[yo])) for (const x of solicitudes(JEFES[yo]).filter(x => x.estado !== 'pendiente')) mete(`solr:${x.id}:${x.estado}`, `Jefatura: ${x.estado}`, `${IMPORTES_SOL(x.concepto)} · ${dia(x.fecha)}`, x.t);
    for (const a of TODOS().filter(x => x !== JEFES[yo])) for (const [mes, r] of Object.entries(respuestas(a)))
      if (r.ok === false && !cerrado(a, mes)) mete(`err:${a}:${mes}:${r.t}`, `Error de datos de ${a}`, `Resumen de ${soloMes(mes)}. Está en Gestión.`, r.t);
    for (const n of estado.avisos || []) {
      const l_ = leidosDe(n.id), quienes = n.para ? [n.para] : LECTORES;
      if (n.de === JEFES[yo] && quienes.every(a => l_[clave(a)])) mete('leido:' + n.id, n.para ? `${n.para} ha leído tu post-it` : 'Todos han leído tu post-it', n.texto, Math.max(...quienes.map(a => l_[clave(a)])));
    }
    if (estado.parada && libres().length) mete('parada:' + estado.parada, 'Elección parada', `Turnos libres: ${libres().length}. Pulsa Inicio en Gestión.`, estado.parada);
    for (const [id, o] of porApuntar()) mete(`apu:${id}:${o.agente}`, 'Turno por apuntar en el Drive', `${o.agente} · ${turnoDe(o)}`);
    for (const x of solicitudes().filter(x => x.estado === 'pendiente')) mete('sol:' + x.id, `${x.a} comunica ${x.concepto === 'prol' ? 'una prolongación' : 'un juicio'}`, 'Acéptalo o recházalo en Gestión.', x.t);
  } else if (LECTORES.includes(yo)) {
    if (!estado.parada && leToca() === yo) mete('turno:' + estado.desde, 'Te toca elegir turno', `Turnos libres: ${libres().length}${plazo() ? ` · plazo ${plazo()}` : ''}`, estado.desde);
    for (const c of citacionesDe(yo)) if (!c.recibido && c.fecha >= iso(new Date())) mete('cit:' + c.id, 'Nueva citación', `${cuando(c)} · pulsa Recibido en Inicio`, c.t);
    for (const n of estado.avisos || []) if ((!n.para || n.para === yo) && n.de !== yo && !leidosDe(n.id)[clave(yo)]) mete('nota:' + n.id, `Aviso de ${n.de || 'la jefatura'} en el tablón`, n.texto, +n.id.slice(1) || 0);
    resumenDe(yo);
    for (const x of solicitudes(yo).filter(x => x.estado !== 'pendiente')) mete(`solr:${x.id}:${x.estado}`, `Jefatura: ${x.estado}`, `${IMPORTES_SOL(x.concepto)} · ${dia(x.fecha)}`, x.t);
    if (oficial()) {
      for (const n of estado.avisos || []) {
        const l_ = leidosDe(n.id), quienes = n.para ? [n.para] : lectoresDe(n);
        if (n.de === yo && quienes.every(a => l_[clave(a)])) mete('leido:' + n.id, n.para ? `${n.para} ha leído tu post-it` : 'Todos han leído tu post-it', n.texto, Math.max(...quienes.map(a => l_[clave(a)])));
      }
      if (accidental()) {
        mete('mando:' + tramosDe(yo)[0].d, 'Tienes el mando accidental', `Hasta el ${finDe(tramosDe(yo)[0])}.`, tramosDe(yo)[0].d);
        if (estado.parada && libres().length) mete('parada:' + estado.parada, 'Elección parada', `Turnos libres: ${libres().length}. Pulsa Inicio en Gestión.`, estado.parada);
        for (const [id, o] of porApuntar()) mete(`apu:${id}:${o.agente}`, 'Turno por apuntar en el Drive', `${o.agente} · ${turnoDe(o)}`);
      }
    }
  }
  if (yo === SOPORTE) for (const s of sugerencias().filter(s => !s.hecho)) mete('sug:' + s.id, `${deQuien(s.de)}: ${s.tipo.toLowerCase()} sobre la app`, s.texto, s.t);
  return l.sort((a, b) => b.t - a.t);
}
const pendientes = () => { const v = new Set(vistos()); return notificaciones().filter(n => !v.has(n.id)); };
let ultimoNumero = null;
function ponNumero(n) {
  if (n === ultimoNumero) return;
  ultimoNumero = n;
  (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {});
  if ('caches' in window) caches.open('avisos-rol').then(c => c.put('./numero', new Response(String(n))));
  // Sin nada pendiente se retiran también los avisos que queden en la pantalla del móvil
  if (!n) navigator.serviceWorker?.getRegistration().then(r => r?.getNotifications?.()).then(l => l?.forEach(x => x.close())).catch(() => {});
}
function pintarCampana() {
  const n = pendientes().length, i = $('#campana i');
  i.textContent = n > 99 ? '99+' : n;
  i.hidden = !n;
  $('#campana').setAttribute('aria-label', n ? `Notificaciones: ${n} sin ver` : 'Notificaciones');
  ponNumero(n);
}
function abrirCampana() {
  const l = pendientes();
  const hora = t => t ? ` · ${momento(t)}` : '';
  hoja(`<p><b>Notificaciones</b></p>` + (l.map((n, i) => `<div class="noti"><div><b>${esc(n.titulo)}</b><div class="mu">${esc(n.texto)}${hora(n.t)}</div></div><button type="button" data-h="v${i}" aria-label="Visto">✓</button></div>`).join('')
    || '<p class="mu">No tienes nada pendiente.</p>')
    + `<div class="botones"><button type="button" data-h="cerrar">Cerrar</button>${l.length ? '<button type="button" class="pri" data-h="todo">✓ Todo visto</button>' : ''}</div>`,
    { todo:() => { darVisto(l.map(n => n.id)); $('#hoja').close(); }, ...Object.fromEntries(l.map((n, i) => ['v' + i, () => { darVisto([n.id]); abrirCampana(); }])) });
}
$('#rueda').insertAdjacentHTML('beforebegin', '<button id="campana" type="button" aria-label="Notificaciones"><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg><i hidden></i></button>');
$('#campana').onclick = abrirCampana;
// Al volver a la app se pone al día el número, aunque los datos no hayan cambiado
document.addEventListener('visibilitychange', () => { if (!document.hidden && estado) { ultimoNumero = null; pintarCampana(); } });

// ---------- Citaciones: recordatorio con acuse de recibo. Solo fecha, hora y juzgado, nada del asunto ----------
const citacionesDe = a => Object.entries(dato('citaciones')?.[clave(a)] || {}).map(([id, c]) => ({ ...c, id, a }));
const cuando = c => `${mayus(dia(c.fecha))} · ${c.hora} h`;
function misCitaciones() {
  const hoy = iso(new Date()), l = citacionesDe(yo).filter(c => c.fecha >= hoy).sort((x, y) => (x.fecha + x.hora).localeCompare(y.fecha + y.hora));
  if (!l.length) return '';
  return `<h6>CITACIONES</h6>` + caja(l.map(c => `<div class="r"><div class="t"><b>${esc(c.juzgado)}</b><small>${esc(cuando(c))} · de ${esc(c.de)}</small></div>${c.recibido ? '<span class="ok">✓ Recibido</span>' : `<button class="btn2 pri" data-a="recibido" data-id="${esc(c.id)}">Recibido</button>`}</div>`).join(''));
}
function panelCitaciones() {
  const hoy = iso(new Date());
  const l = AGENTES.flatMap(citacionesDe).filter(c => c.fecha >= hoy || !c.recibido).sort((x, y) => (x.fecha + x.hora).localeCompare(y.fecha + y.hora));
  return `<form id="citacion"><label class="campo ancho"><span>Agente</span><select name="agente" required><option value="">Elige agente</option>${AGENTES.map(a => `<option>${a}</option>`).join('')}</select></label>
    <label class="campo"><span>Fecha</span><input type="date" name="fecha" min="${hoy}" required></label><label class="campo"><span>Hora</span><input type="time" name="hora" required></label>
    <label class="campo ancho"><span>Juzgado o lugar</span><input name="juzgado" maxlength="60" required placeholder="Juzgado de Instrucción n.º…"></label><button class="pri ancho">Enviar citación</button></form>
    <p class="mu">Es un recordatorio: no sustituye a la entrega oficial. No escribas nombres ni datos del asunto.</p>`
    + l.map(c => `<div class="fila linea"><div><b>${c.a}</b> · ${esc(c.juzgado)}<div class="mu">${esc(cuando(c))}</div><div class="${c.recibido ? 'ok' : 'mu'}">${c.recibido ? '✓ Recibido' : 'Pendiente de recibir'}</div></div><button data-a="quitarcitacion" data-id="${esc(c.id)}" data-quien="${c.a}" data-texto="${esc(`${c.a} · ${c.juzgado} · ${c.fecha.split('-').reverse().join('/')}`)}" aria-label="Quitar">✕</button></div>`).join('');
}

// ---------- Ajustes de este móvil: tamaño de letra e instalación ----------
const LETRAS = [['Normal', 1], ['Grande', 1.12], ['Muy grande', 1.25]];
const letra = () => LETRAS[+leer('letra') || 0] || LETRAS[0];
const ponLetra = () => ['#vista', '#hoja'].forEach(q => $(q).style.zoom = letra()[1]);
function instalar() {
  ventana(`<p><b>Instalar en el móvil</b></p><p><b>iPhone</b></p><p class="mu">Abre la app en Safari, pulsa Compartir (el cuadrado con la flecha) y «Añadir a pantalla de inicio».</p>
    <p><b>Android</b></p><p class="mu">Ábrela en Chrome, pulsa los tres puntos y «Instalar aplicación» o «Añadir a pantalla de inicio».</p>
    <p class="mu">Después ábrela desde el icono y activa los avisos en Ajustes.</p><div class="botones"><button type="button" class="pri" data-h="cerrar">Entendido</button></div>`);
}

// ---------- Visto bueno del mes ----------
// Desde el día 5 a las 9:00 (el inspector tiene antes unos días para cambios) cada agente revisa el mes anterior.
// La respuesta solo la ven él y el inspector. «Más tarde» la vuelve a sacar al abrir otra vez la app.
const PRIMER_MES = '2026-12';
let revisionPospuesta = false, oculta = 0, mesRevision = '';
document.addEventListener('visibilitychange', () => {
  if (document.hidden) oculta = Date.now();
  else if (oculta && Date.now() - oculta > 60000) { revisionPospuesta = false; pintar(); }
});
function mesAnterior() {
  const d = new Date();
  d.setDate(1); d.setHours(12); d.setMonth(d.getMonth() - 1);
  return claveMes(d);
}
const soloMes = m => new Date(m + '-15T12:00').toLocaleDateString('es-ES', { month:'long' });
const respuestaDe = (a, mes) => (EN_LINEA ? extra.revision : estado?.revision)?.[clave(a)]?.[mes];
const hayIngresos = g => g.keys.length;
const euros = v => v.toLocaleString('es-ES', { minimumFractionDigits:2, maximumFractionDigits:2, useGrouping:'always' }) + ' €';

// Ventana propia: acciones por data-h; si se cierra sin contestar queda para la próxima vez
function hoja(html, acciones) {
  const h = $('#hoja');
  h.innerHTML = `<form method="dialog">${html}</form>`;
  h.onclick = ev => {
    const q = ev.target.closest('[data-h]')?.dataset.h;
    if (ev.target === h) return h.close();
    if (!q) return;
    ev.preventDefault();
    if (acciones[q]) acciones[q](); else h.close();
  };
  h.open || h.showModal();
  document.activeElement?.blur?.();
}
const cierreDe = (a, mes) => (EN_LINEA ? extra.cierres : estado?.cierres)?.[clave(a)]?.[mes];
// Un cierre deja de valer si después entra un ingreso que no estaba
const cerrado = (a, mes, g = datosDe(a, mes)) => { const c = cierreDe(a, mes); return !!c && g.keys.every(k => (c.ids || []).includes(k)); };
const mesDe = t => claveMes(new Date(t));
const respuestas = a => (EN_LINEA ? extra.revision : estado?.revision)?.[clave(a)] || {};
// ---- Qué ha cambiado desde que el agente contestó (o desde el cierre) ----
// Con la respuesta se guarda qué turno ordinario tenía cada día. Nunca el motivo de una ausencia
function cuadranteDe(a, mes) {
  const [anio, m] = mes.split('-').map(Number), dias = {};
  for (let d = 1; d <= new Date(anio, m, 0).getDate(); d++) {
    const dd = String(d).padStart(2, '0'), k = casilla(a, `${mes}-${dd}`);
    dias['d' + dd] = [k.c, k.c2].filter(c => ['M', 'T', 'N', 'MT', 'OF'].includes(c)).join('+');
  }
  return dias;
}
const nomTurno = v => v.split('+').map(c => ({ M:'mañana', T:'tarde', N:'noche', MT:'10 a 18 h', OF:'mañana' })[c]).join(' y ');
const diaLargo = f => new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'long', day:'numeric', month:'long' }).replace(',', '');
const diaBreve = f => mayus(new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday:'short', day:'numeric', month:'short' }).replace(/[.,]/g, ''));
// Una entrada por día afectado: { fecha, turnos:[antes, ahora] o null, frases }. Sin importes
function cambiosDesde(a, mes, previo, g = datosDe(a, mes)) {
  if (!previo?.ids && !previo?.cua) return [];
  const antes = previo.ids || [], fuera = antes.filter(k => !g.keys.includes(k)), nuevas = g.keys.filter(k => !antes.includes(k));
  if (!fuera.length && !nuevas.length) return [];
  const conceptos = dato('conceptos')?.[clave(a)] || {}, dias = {};
  const apunta = (k, quitado) => {
    const c = k.startsWith('c_') ? conceptos[k.slice(2)] : null;
    const [tipo, f, turno] = k.split('_'), fecha = k.startsWith('c_') ? c?.fecha || '' : f;
    const que = tipo === 'j' || c?.texto === IMPORTES.jef[2] ? 'jefatura de servicio' : tipo === 'e' ? 'especial consideración'
      : tipo === 'p' ? 'prolongación del colegio' : tipo === 'x' ? `turno extra de ${TURNOS[turno].toLowerCase()}` : c ? c.texto : 'un concepto añadido por el inspector';
    const d = dias[fecha] ||= { fuera:[], nuevas:[] };
    d[quitado ? 'fuera' : 'nuevas'].push(que);
  };
  fuera.forEach(k => apunta(k, true)); nuevas.forEach(k => apunta(k, false));
  const ahora = previo.cua ? cuadranteDe(a, mes) : null;
  return Object.keys(dias).sort().map(fecha => {
    const d = dias[fecha], k = 'd' + fecha.slice(8);
    const turnos = fecha && ahora && (previo.cua[k] || '') !== ahora[k] ? [previo.cua[k] || '', ahora[k]] : null;
    const frases = [...d.fuera.filter(q => !d.nuevas.includes(q)).map(q => `Ya no lleva ${q}.`), ...d.nuevas.filter(q => !d.fuera.includes(q)).map(q => `Se añade ${q}.`)];
    return { fecha, turnos, frases };
  }).filter(x => x.turnos || x.frases.length);
}
const fraseTurnos = ([antes, ahora]) => antes && ahora ? `has pasado del turno de ${nomTurno(antes)} al de ${nomTurno(ahora)}.`
  : antes ? `ya no consta tu turno de ${nomTurno(antes)}.` : `ahora consta tu turno de ${nomTurno(ahora)}.`;
// Lo que se le enseña al agente
const notaDe = lista => lista.map(x => ({ dia:x.fecha ? mayus(diaLargo(x.fecha)) : '', turno:x.turnos ? fraseTurnos(x.turnos) : '', resto:x.frases.join(' ') }));
// Lo que ve el inspector en su lista
const notaBreve = lista => lista.map(x => `${x.fecha ? diaBreve(x.fecha) + ': ' : ''}${x.turnos?.every(Boolean) ? `de ${nomTurno(x.turnos[0])} a ${nomTurno(x.turnos[1])}` : x.frases.join(' ')}`).join(' · ');
const haCambiado = (a, mes, r, g) => r?.ok !== undefined && (!!r.cambiado || cambiosDesde(a, mes, r, g).length > 0);
const marcaPdf = mes => mes + ':' + (respuestaDe(miCodigo(), mes)?.corregido || '');
function revisionMensual() {
  if (revisionPospuesta || !estado || !TODOS().includes(miCodigo()) || $('#hoja').open || $('#previa')?.open || !dato('tarifas')?.A) return;
  if (EN_LINEA && (extra.revision === undefined || extra.anulados === undefined || extra.cierres === undefined)) return;
  const u = miCodigo();
  if (u[0] !== 'A' && !precioDe(u)) return;
  // Primero lo que el inspector ha corregido; después, el mes anterior si está sin contestar
  let mes = Object.keys(respuestas(u)).sort().find(m => respuestas(u)[m].corregido && respuestas(u)[m].ok === undefined);
  if (!mes) {
    const ahora = new Date();
    mes = mesAnterior();
    if (mes < PRIMER_MES || ahora.getDate() < 5 || (ahora.getDate() === 5 && ahora.getHours() < 9)) return;
    const g = datosDe(u, mes);
    // Si el inspector lo cerró ya terminado el mes, no se pregunta
    if (respuestaDe(u, mes)?.ok !== undefined || !hayIngresos(g) || (cerrado(u, mes, g) && mesDe(cierreDe(u, mes).t) > mes)) return;
  }
  revisionPospuesta = true;
  leer('pdfVisto:' + yo) === marcaPdf(mes) ? pasoRespuesta(mes) : pasoResumen(mes);
}
const verPdf = mes => { escribir('pdfVisto:' + yo, marcaPdf(mes)); pasoRespuesta(mes); informe('pdf', mes, undefined, miCodigo()); };
const pasoResumen = mes => hoja(`<p><b>Resumen de ${soloMes(mes)} ${respuestaDe(miCodigo(), mes)?.corregido ? 'corregido' : 'disponible'}</b></p>${cuerpoAviso(respuestaDe(miCodigo(), mes))}
  <button type="button" class="pri toda" data-h="pdf">Ver mi PDF</button><button type="button" class="toda" data-h="luego">Más tarde</button>`, { pdf:() => verPdf(mes) });
function cuerpoAviso(r) {
  const nota = Object.values(r?.nota || {});
  if (!nota.length) return '<p>Revisa tus servicios antes de dar el visto bueno.</p>';
  return `<p class="mu">${nota.some(n => n.turno) ? 'Ha cambiado el cuadrante' : 'Ha cambiado tu resumen'}:</p>${nota.map(n => `<p>${n.dia ? `<b>${esc(n.dia)}:</b> ` : ''}${esc(n.turno || n.resto || '')}</p>${n.turno && n.resto ? `<p class="mu">${esc(n.resto)}</p>` : ''}`).join('')}`;
}
const pasoRespuesta = mes => hoja(`<p><b>¿Están bien los datos de ${soloMes(mes)}?</b></p><p>Total del mes: ${euros(datosDe(miCodigo(), mes).total)}</p>
  <div class="botones"><button type="button" data-h="error">✕ Error de datos</button><button type="button" class="verde" data-h="bien">✓ Datos bien</button></div>
  <button type="button" class="toda" data-h="pdf">Ver PDF otra vez</button><button type="button" class="toda" data-h="luego">Más tarde</button>`,
  { pdf:() => verPdf(mes), bien:() => pasoBien(mes), error:() => pasoError(mes) });
const pasoBien = mes => hoja(`<p><b>¿Confirmas que los datos están bien?</b></p><p>En Gestión quedará que ${miCodigo()} ha revisado ${soloMes(mes)}.</p>
  <div class="botones"><button type="button" data-h="no">Cancelar</button><button type="button" class="pri" data-h="si">Aceptar</button></div>`,
  { no:() => pasoRespuesta(mes), si:() => responder(mes, true, '') });
const pasoError = (mes, escrito = '') => hoja(`<p><b>Error de datos</b></p><p>Escribe qué no cuadra.</p><textarea rows="3" maxlength="300" id="queFalla">${esc(escrito)}</textarea>
  <div class="botones"><button type="button" data-h="no">Cancelar</button><button type="button" class="pri" data-h="si">Aceptar</button></div>`,
  { no:() => pasoRespuesta(mes), si:() => {
    const texto = $('#queFalla').value.trim();
    if (!texto) return alert('Escribe qué no cuadra.');
    responder(mes, false, texto);
  } });
async function responder(mes, ok, texto) {
  const u = miCodigo(), g = datosDe(u, mes), total = g.total;
  $('#hoja').close();
  await ponerDato(`revision/${clave(u)}/${mes}`, { ok, texto, total, t:Date.now(), ids:g.keys, cua:cuadranteDe(u, mes) });
  if (!ok) { await ponerDato('aviso/error', Date.now()); if (EN_LINEA) { avisar('INSPECTOR'); avisar('J1'); } }
}

// ---- Gestión: visto bueno, cierre del mes, eliminar y añadir ----
let mesQuitar = '', quienQuitar = '';
const hoyMes = () => claveMes(new Date());
function mesesAbiertosYCerrados() {
  const todos = [];
  for (let m = hoyMes(); m >= PRIMER_MES && todos.length < 36;) {
    todos.push(m);
    const d = new Date(m + '-15T12:00'); d.setMonth(d.getMonth() - 1); m = claveMes(d);
  }
  const historicos = todos.filter(m => m < hoyMes() && (l => l.length && l.every(x => x.cerrado))(filasMes(m)));
  return { abiertos:todos.filter(m => !historicos.includes(m)), historicos };
}
// Se calcula una vez por repintado
const porMes = new Map();
const filasMes = mes => porMes.get(mes) || porMes.set(mes, TODOS().map(a => {
  const g = datosDe(a, mes), r = respuestaDe(a, mes), c = cierreDe(a, mes);
  return { a, g, r, c, cerrado:cerrado(a, mes, g) };
}).filter(x => x.r || x.c || hayIngresos(x.g))).get(mes);
// El botón de cerrar sale desde 5 días antes de que termine el mes
function sePuedeCerrar(mes) {
  const h = new Date(), ultimo = new Date(h.getFullYear(), h.getMonth() + 1, 0).getDate();
  return mes < hoyMes() || (mes === hoyMes() && h.getDate() >= ultimo - 5);
}
const corto = t => new Date(t).toLocaleString('es-ES', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
function filaCierre(mes, x) {
  const { a, g, r, c } = x, rango = a[0] === 'A' ? '' : a[0] === 'O' ? 'Oficial' : a === 'J-1' ? 'Inspector Jefe' : 'Inspector', mal = r?.ok === false, cambiado = haCambiado(a, mes, r, g), bien = r?.ok === true && !cambiado;
  // Lo cambiado desde que contestó; si no contestó, desde el cierre
  const lista = cambiosDesde(a, mes, r?.ok !== undefined ? r : c, g);
  const estado_ = x.cerrado ? ['cerrada', mal ? '🔒 Cerrado · con error' : '🔒 Cerrado']
    : mal ? ['mal', '✕ Error'] : bien ? ['si', '✓ Datos bien']
    : cambiado ? ['falta', 'Cambiado · sin avisar'] : ['falta', r?.corregido ? 'Avisado' : 'Pendiente'];
  const detalle = [mal ? `«${esc(r.texto)}»` : '', x.cerrado ? `Cerrado el ${corto(c.t)}` : c ? '<b class="falta">Ingresos nuevos: cierre anulado</b>' : rango, esc(notaBreve(lista)), euros(g.total)].filter(Boolean).join(' · ');
  const boton = (accion, texto, clase = '') => `<button type="button" class="${clase}" data-a="${accion}" data-quien="${a}" data-mes="${mes}">${texto}</button>`;
  const botones = x.cerrado ? boton('reabrir', 'Reabrir')
    : (r && (mal || cambiado) ? boton('corregido', 'Corregido: avisar') : '') + (sePuedeCerrar(mes) ? boton('cerrarmes', '🔒 Cerrar mes', 'pri') : '');
  return `<div class="linea"><div class="fila"><div><b>${a}</b><div class="mu">${detalle}</div></div><b class="estado ${estado_[0]}">${estado_[1]}</b></div>${botones ? `<div class="acc">${botones}</div>` : ''}</div>`;
}
function panelRevision() {
  const { abiertos, historicos } = mesesAbiertosYCerrados();
  const mes = abiertos.includes(mesRevision) ? mesRevision : abiertos.includes(mesAnterior()) ? mesAnterior() : abiertos[0];
  const filas = mes ? filasMes(mes) : [];
  const actual = !mes ? '<p class="mu">No hay meses abiertos.</p>'
    : `<label class="campo ancho"><span>Mes</span><select name="mesrev">${abiertos.map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${nombreMes(m)}</option>`).join('')}</select></label>`
      + (filas.length ? `<p class="cuenta"><b>${filas.filter(x => x.cerrado).length} cerrados de ${filas.length}</b></p>` : '<p class="mu">Todavía no hay ingresos ese mes.</p>')
      + (!sePuedeCerrar(mes) && filas.length ? '<p class="mu">El botón de cerrar sale 5 días antes de acabar el mes.</p>' : '')
      + filas.map(x => filaCierre(mes, x)).join('');
  return actual + (historicos.length ? desplegable('cerrados', 'sub', '<b>Histórico</b><span class="mu">Meses con todos cerrados</span>',
    historicos.map(m => desplegable('h' + m, 'sub', `<b>${nombreMes(m)}</b>`, filasMes(m).map(x => filaCierre(m, x)).join(''))).join('')) : '');
}
function panelQuitar() {
  const { abiertos } = mesesAbiertosYCerrados();
  if (!abiertos.length) return '<p class="mu">No hay meses abiertos.</p>';
  const mes = abiertos.includes(mesQuitar) ? mesQuitar : abiertos.includes(mesAnterior()) ? mesAnterior() : abiertos[0];
  const conAlgo = TODOS().filter(a => Object.values(ingresos(a, mes)).some(l => l.length));
  const quien = conAlgo.includes(quienQuitar) ? quienQuitar : conAlgo[0];
  const mesSel = `<label class="campo"><span>Mes</span><select name="qmes">${abiertos.map(m => `<option value="${m}" ${m === mes ? 'selected' : ''}>${nombreMes(m)}</option>`).join('')}</select></label>`;
  if (!quien) return mesSel + '<p class="mu">No hay ingresos ese mes.</p>';
  const t = ingresos(quien, mes), bloqueado = cerrado(quien, mes);
  const filas = [
    ...t.turnos.map(x => [x, `Turno extra · ${TURNOS[x.turno]}`, x.precio]), ...t.especiales.map(x => [x, `Especial consideración · ${TURNOS[x.turno]}`, x.grat]),
    ...t.jefaturas.map(x => [x, 'Jefatura de servicio', x.importe]), ...t.prolongaciones.map(x => [x, `Prolongación ${duracion(x.min)}`, +x.importe]),
    ...t.conceptos.map(x => [x, x.texto, +x.importe])
  ].filter(([x]) => !(anuladosDe(quien)[x.k] < 0)) // en negativo: borrado del todo, ni suma ni se lista
    .sort((p, q) => p[0].fecha.localeCompare(q[0].fecha));
  return `<div class="dos">${mesSel}<label class="campo"><span>Funcionario</span><select name="qquien">${conAlgo.map(a => `<option ${a === quien ? 'selected' : ''}>${a}</option>`).join('')}</select></label></div>`
    + (bloqueado ? '<p class="mu">Mes cerrado: reábrelo en «Visto bueno y cierre» para cambiarlo.</p>' : '')
    + filas.map(([x, titulo, importe]) => `<div class="fila linea"><div class="${x.anulado ? 'anulado' : ''}"><b>${esc(titulo)}</b><div class="mu">${esc(dia(x.fecha))} · ${num2(importe)} €</div></div>${bloqueado ? '' : `<div class="acc">${x.k.startsWith('c_') && !x.anulado ? `<button type="button" data-a="modificar" data-quien="${quien}" data-k="${esc(x.k)}">Modificar</button>` : ''}<button type="button" data-a="${x.anulado ? 'recuperar' : 'anular'}" data-quien="${quien}" data-k="${esc(x.k)}" data-texto="${esc(`${quien} · ${titulo} · ${x.fecha.split('-').reverse().join('/')} · ${num2(importe)} €`)}" aria-label="${x.anulado ? 'Recuperar' : 'Eliminar'}">${x.anulado ? '↺ Recuperar' : '✕'}</button>${x.anulado ? `<button type="button" data-a="suprimir" data-quien="${quien}" data-k="${esc(x.k)}" data-texto="${esc(`${quien} · ${titulo} · ${x.fecha.split('-').reverse().join('/')} · ${num2(importe)} €`)}" aria-label="Borrar del todo">✕</button>` : ''}</div>`}</div>`).join('');
}
// Si cambian los datos de quien ya había contestado, su respuesta queda pendiente de volver a avisar
function tocado(a, mes) {
  const r = respuestaDe(a, mes);
  if (r && r.ok !== undefined) ponerDato(`revision/${clave(a)}/${mes}`, { ...r, cambiado:true });
}
const bloqueadoMes = (a, fecha) => {
  const mes = fecha.slice(0, 7);
  if (!cerrado(a, mes)) return false;
  alert(`${nombreMes(mes)} de ${a} está cerrado. Reábrelo para cambiarlo.`);
  return true;
};

// Formulario de añadir: lo elegido se guarda aquí para que no se pierda al repintar
const fc = { concepto:'prol', cat:'A', quien:'', fecha:'', tipo:0, min:60, texto:'', importe:null };
const EXTRAS_CONCEPTO = { prol:'Prolongación del servicio', cole:NOMBRE_COLE };
function calculado() {
  if (!precioDe(fc.quien) && (fc.concepto === 'prol' || fc.concepto === 'cole')) return '';
  const v = fc.concepto === 'prol' ? redondo(horaDe(fc.quien, fc.tipo), fc.min) : fc.concepto === 'cole' ? redondo(horaDe(fc.quien, 0), 30) : fc.concepto ? importeDe(fc.concepto) : null;
  return v === null ? '' : num2(v);
}
// Solo lo añadido a mano. Se guarda como un apunte nuevo para que quede constancia del cambio
function modificarImporte(quien, id) {
  const c = dato('conceptos')?.[clave(quien)]?.[id];
  if (!c || bloqueadoMes(quien, c.fecha)) return;
  const prol = !!c.min, fijo = prol || c.texto === NOMBRE_COLE || c.texto === IMPORTES.jef[2];
  const campo = (t, x) => `<label class="campo"><span>${t}</span>${x}</label>`;
  ventana(`<p><b>Modificar importe · ${quien}</b></p>`
    + campo('Fecha', `<input type="date" id="mfecha" value="${c.fecha}">`)
    + campo('Concepto', `<input id="mtexto" maxlength="60" value="${esc(c.texto)}" ${fijo ? 'readonly' : ''}>`)
    + (prol ? campo('Tipo de hora', `<select id="mtipo">${TIPOS.map((t, i) => `<option value="${i}" ${i === c.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select>`)
      + campo('Duración', `<select id="mmin">${Array.from({ length:16 }, (_, i) => (i + 1) * 30).map(m => `<option value="${m}" ${m === c.min ? 'selected' : ''}>${duracion(m)}</option>`).join('')}</select>`) : '')
    + campo('Importe €', `<input id="mimporte" inputmode="decimal" value="${num2(+c.importe)}" ${prol ? 'readonly' : ''}>`)
    + '<div class="botones"><button type="button" data-h="cerrar">Cancelar</button><button type="button" class="pri" id="mguardar">Guardar</button></div>');
  // El importe de una prolongación solo se recalcula si se cambia el tipo de hora o la duración
  let importeProl = +c.importe, hora = c.hora;
  const recalcula = () => { hora = horaDe(quien, +$('#mtipo').value); importeProl = redondo(hora, +$('#mmin').value); $('#mimporte').value = num2(importeProl); };
  if (prol) $('#mtipo').onchange = $('#mmin').onchange = recalcula;
  $('#mguardar').onclick = () => {
    const fecha = $('#mfecha').value, texto = $('#mtexto').value.trim();
    const importe = prol ? importeProl : Number($('#mimporte').value.replace(/\./g, $('#mimporte').value.includes(',') ? '' : '.').replace(',', '.'));
    if (!fecha || !texto || !(importe > 0)) return alert('Revisa la fecha, el concepto y el importe.');
    if (bloqueadoMes(quien, fecha)) return;
    $('#hoja').close();
    const nuevo = { fecha, texto, importe, ...(prol ? { tipo:+$('#mtipo').value, min:+$('#mmin').value, hora } : {}) };
    if (['fecha', 'texto', 'importe', 'tipo', 'min'].every(k => nuevo[k] === c[k])) return;
    [...new Set([c.fecha.slice(0, 7), fecha.slice(0, 7)])].forEach(m => tocado(quien, m));
    ponerDato(`conceptos/${clave(quien)}/c${Date.now()}`, nuevo);
    ponerDato(`conceptos/${clave(quien)}/${id}`, null);
  };
}

function formConcepto(hoy) {
  const gente = TODOS().filter(a => a[0] === fc.cat).sort((a, b) => +a.slice(2) - +b.slice(2));
  if (!gente.includes(fc.quien)) fc.quien = gente[0];
  const op = (v, t, sel) => `<option value="${v}" ${String(v) === String(sel) ? 'selected' : ''}>${t}</option>`;
  const opciones = [...Object.entries(EXTRAS_CONCEPTO), ...CONCEPTOS.map(k => [k, IMPORTES[k][2]]), ['', 'Otro (escribir)']];
  const puestos = TODOS().flatMap(a => Object.entries(dato('conceptos')?.[clave(a)] || {}).map(([id, c]) => ({ ...c, id, a }))).sort((x, y) => y.fecha.localeCompare(x.fecha)).slice(0, 15);
  return `<form id="concepto"><label class="campo ancho"><span>Concepto</span><select name="concepto">${opciones.map(([v, t]) => op(v, t, fc.concepto)).join('')}</select></label>
    ${fc.concepto === '' ? `<label class="campo ancho"><span>Nombre del concepto</span><input name="texto" maxlength="60" value="${esc(fc.texto)}"></label>` : ''}
    <label class="campo"><span>Categoría</span><select name="cat">${Object.entries(CATEGORIAS).map(([v, t]) => op(v, t, fc.cat)).join('')}</select></label>
    <label class="campo"><span>Funcionario</span><select name="quien">${gente.map(a => op(a, a, fc.quien)).join('')}</select></label>
    <label class="campo ancho"><span>Fecha</span><input type="date" name="fecha" value="${fc.fecha || hoy}" required></label>
    ${fc.concepto === 'prol' ? `<label class="campo ancho"><span>Tipo de hora</span><select name="tipo">${TIPOS.map((t, i) => op(i, `${t} · ${num2(horaDe(fc.quien, i))} €/h`, fc.tipo)).join('')}</select></label>
    <label class="campo ancho"><span>Duración</span><select name="min">${Array.from({ length:16 }, (_, i) => (i + 1) * 30).map(m => op(m, duracion(m), fc.min)).join('')}</select></label>` : ''}
    <label class="campo ancho"><span>Importe €</span><input name="importe" inputmode="decimal" value="${esc(fc.importe ?? calculado())}" required ${fc.concepto === 'prol' || fc.concepto === 'cole' ? 'readonly' : ''}></label>
    <button class="pri ancho">＋ Añadir</button></form>`
    + puestos.map(c => `<div class="fila linea"><div><b>${c.a}</b> · ${esc(c.texto)}${c.min ? ' · ' + duracion(c.min) : ''}<div class="mu">${esc(dia(c.fecha))} · ${num2(+c.importe)} €</div></div><button data-a="quitarconcepto" data-id="${esc(c.id)}" data-quien="${c.a}" data-fecha="${c.fecha}" data-texto="${esc(c.a + ' · ' + c.texto)}" aria-label="Quitar">✕</button></div>`).join('');
}

$('#yo').innerHTML = [...AGENTES, ...OFICIALES].map(a => `<option ${a === yo ? 'selected' : ''}>${a}</option>`).join('') + Object.entries(JEFES).map(([v, t]) => `<option value="${v}" ${yo === v ? 'selected' : ''}>${t}</option>`).join('');
$('#yo').onchange = e => { yo = e.target.value; multi = false; marcadas.clear(); escribir('yo', yo); ultimoAvisado = ''; pintar(); };
$('#rueda').onclick = () => { vista = vista === 'ajustes' ? 'inicio' : 'ajustes'; multi = false; marcadas.clear(); document.activeElement.blur(); pintar(); scrollTo(0, 0); };
document.querySelector('nav').onclick = e => { const v = e.target.closest('button')?.dataset.v; if (v) { vista = v; verPlantilla = false; multi = false; marcadas.clear(); document.activeElement.blur(); pintar(); } };

// ---------- Editor de una casilla (solo gestor) ----------
function editar(celdas) {
  const [ag, fecha] = celdas[0], varias = celdas.length > 1;
  const k = casilla(ag, fecha), h = $('#hoja');
  const oficial = celdas.every(([a]) => a[0] === 'O');
  const [ini, fin] = (k.h || '').split('-').map(x => x ? (x.includes(':') ? x : x + ':00').padStart(5, '0') : '');
  const radio = (n, v, sel, t, sub = '') => `<label><input type="radio" name="${n}" value="${v}" ${sel ? 'checked' : ''}><span>${t}<small>${sub}</small></span></label>`;
  h.innerHTML = `<form method="dialog"><div class="fila"><div><b>${varias ? `${celdas.length} casillas` : ag}</b><div class="mu">${varias ? esc([...new Set(celdas.map(c => c[0]))].join(', ')) : esc(dia(fecha))}</div></div><button type="button" data-h="cerrar" aria-label="Cerrar">✕</button></div>
  <p class="mu">Turno o situación</p><div class="opc">${Object.entries(CODIGOS).filter(([c]) => oficial || c !== 'MT').map(([c, t]) => radio('c', c, k.c === c, c === 'L' ? '—' : c === 'MT' ? 'M/T' : etq(c), t)).join('')}</div>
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
      if (q.startsWith('anular:')) return desasignar(est, q.slice(7));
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
  if (a === 'parar' && manda()) return confirmar('¿Parar la elección de turnos?', 'Nadie podrá elegir hasta que pulses Inicio.', () => guardar(est => { est.parada = Date.now(); anota(est, 'Elección de turnos parada'); }), '■ Parar', 'rojo');
  if (a === 'reanudar' && manda()) return confirmar('¿Reanudar la elección?', leToca() ? `Le vuelve a tocar a ${leToca()}. Le quedan ${textoHoras(864e5 - consumido(estado))}.` : 'No hay turnos pendientes de elegir.', () => guardar(est => { est.desde = Date.now() - consumido(est); est.parada = 0; anota(est, 'Elección de turnos reanudada'); }), '▶ Reanudar', 'verde');
  if (a === 'comprobar' && manda()) return t.dataset.p === 'anio' ? comprobar(String(new Date().getFullYear())) : elegirMes();
  if (a === 'quitarconcepto' && gestor()) {
    const { quien, fecha, texto } = t.dataset;
    if (bloqueadoMes(quien, fecha)) return;
    return confirmar('¿Quitar este concepto?', texto, () => { tocado(quien, fecha.slice(0, 7)); ponerDato(`conceptos/${clave(quien)}/${id}`, null); });
  }
  if (a === 'recibido' && !gestor()) return ponerDato(`citaciones/${clave(yo)}/${id}/recibido`, Date.now());
  if (a === 'quitarcitacion' && (gestor() || oficial())) return confirmar('¿Quitar esta citación?', t.dataset.texto, () => ponerDato(`citaciones/${clave(t.dataset.quien)}/${id}`, null), 'Quitar', 'rojo');
  if (a === 'letra') { escribir('letra', String(((+leer('letra') || 0) + 1) % LETRAS.length)); ponLetra(); return pintar(); }
  if (a === 'instalar') return instalar();
  if (a === 'probaraviso') {
    if (!EN_LINEA) return alert('En la demo no se envían avisos.');
    if (estadoAvisos !== 'ok') return alert('Este móvil no tiene los avisos activados. Actívalos en Ajustes o permite las notificaciones en el teléfono.');
    const n = await probarAviso();
    return alert(n > 0 ? 'Aviso enviado. Debe llegar en unos segundos.' : 'No se ha podido enviar el aviso.');
  }
  if (a === 'modificar' && gestor()) return modificarImporte(t.dataset.quien, t.dataset.k.slice(2));
  if (a === 'suprimir' && gestor()) {
    const { quien, k, texto } = t.dataset;
    return confirmar('¿Borrar del todo?', `${texto}. Desaparece de la lista y no se podrá recuperar.`, () => ponerDato(`anulados/${clave(quien)}/${k}`, -Date.now()), 'Aceptar', 'rojo');
  }
  if ((a === 'anular' || a === 'recuperar') && gestor()) {
    const { quien, k, texto } = t.dataset, quita = a === 'anular';
    const mes = (k.startsWith('c_') ? dato('conceptos')?.[clave(quien)]?.[k.slice(2)]?.fecha : k.split('_')[1])?.slice(0, 7);
    return confirmar(quita ? '¿Eliminar este ingreso?' : '¿Recuperar este ingreso?', texto, () => { tocado(quien, mes); ponerDato(`anulados/${clave(quien)}/${k}`, quita ? Date.now() : null); }, 'Aceptar', quita ? 'rojo' : 'pri');
  }
  if (['cerrarmes', 'reabrir', 'corregido'].includes(a) && gestor()) {
    const { quien, mes } = t.dataset, m = soloMes(mes), ruta = `${clave(quien)}/${mes}`;
    if (a === 'reabrir') return confirmar(`¿Seguro que quieres reabrir ${m} de ${quien}?`, 'Se podrá volver a añadir y eliminar.', () => ponerDato('cierres/' + ruta, null));
    if (a === 'corregido') return confirmar(`¿Avisar a ${quien}?`, `Le volverá a salir ${m} para que lo revise y dé el visto bueno.`, async () => {
      const r = respuestaDe(quien, mes), nota = r?.ok !== undefined ? notaDe(cambiosDesde(quien, mes, r)) : [];
      await ponerDato('revision/' + ruta, { corregido:Date.now(), ...(nota.length ? { nota } : {}) });
      if (!avisarCorregido) return;
      try { if (!(await avisarCorregido(quien) > 0)) alert(`${quien} no tiene avisos activados en el móvil: le saldrá la ventana al abrir la app.`); }
      catch (err) { console.error(err); alert('No se ha podido enviar la notificación. Le saldrá la ventana al abrir la app.'); }
    });
    const g = datosDe(quien, mes), r = respuestaDe(quien, mes), cambiado = haCambiado(quien, mes, r, g), sinVb = !(r?.ok === true && !cambiado);
    const porque = r?.ok === false ? 'Tiene un error sin confirmar.' : cambiado ? 'Sus datos han cambiado desde que contestó.' : mes === hoyMes() ? 'El mes no ha terminado y todavía no lo ha revisado.' : 'No ha contestado.';
    return confirmar(sinVb ? `${quien} no ha dado el visto bueno` : `¿Cerrar ${m} de ${quien}?`, sinVb ? `${porque} ¿Cerrar ${m} igualmente?` : `Total: ${euros(g.total)}. No se podrá cambiar sin reabrirlo.`,
      () => ponerDato('cierres/' + ruta, { t:Date.now(), ids:g.keys, total:g.total, sinVb }));
  }
  if (a === 'editarprecios' || a === 'cancelarprecios') { editaPrecios = a === 'editarprecios'; return pintar(); }
  if (a === 'festivos') { verFestivos = !verFestivos; return pintar(); }
  if (a === 'sub') { subturnos = t.dataset.sub; return pintar(); }
  if (a === 'pdf' || a === 'word' || a === 'excel') return informe(a, t.dataset.p);
  if (a === 'micua') { mesMio = new Date(mesMio.getFullYear(), mesMio.getMonth() + Number(t.dataset.n), 1); return pintar(); }
  if (a === 'copia' && manda()) return entregar(`Copia bolsa ${iso(new Date())}.json`, JSON.stringify({ ...estado, motivos:EN_LINEA ? motivos : estado.motivos, ...(EN_LINEA ? extra : {}) }, null, 1), 'application/json');
  if (a === 'quitarhecho' && gestor()) {
    const o = estado.ofertas?.[id];
    if (o) confirmar('¿Quitar este turno del registro?', `${o.agente} · ${TURNOS[o.turno]} · ${dia(o.fecha)}. Solo si no llegó a hacerse.`, () => guardar(est => {
      if (!est.ofertas?.[id]) return false;
      anota(est, `Quitado del registro: ${o.agente}, ${TURNOS[o.turno].toLowerCase()} del ${dia(o.fecha)}`);
      delete est.ofertas[id];
    }));
  }
  if (a === 'casilla' && puedeCuadrante()) {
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
  if (a === 'vest' && vestVe()) return tocarVestuario(t.dataset.q, t.dataset.v);
  if (a === 'ir') { vista = t.dataset.v; multi = false; marcadas.clear(); pintar(); scrollTo(0, 0); }
  if (a === 'quitarnota') { guardarNotas(misNotas().filter(n => n.id !== id)); pintar(); }
  if (a === 'leido' && !gestor()) return marcarLeido(id);
  if (a === 'aceptarsol' || a === 'rechazarsol') return resolverSolicitud(t.dataset.quien, id, a === 'aceptarsol');
  if (a === 'dmes') { dele.mes = new Date(dele.mes.getFullYear(), dele.mes.getMonth() + +t.dataset.n, 1); return pintar(); }
  if (a === 'ddia') { dele.dias.has(t.dataset.f) ? dele.dias.delete(t.dataset.f) : dele.dias.add(t.dataset.f); return pintar(); }
  if (a === 'ddar' && gestor()) return darMando();
  if (a === 'dquitar' && gestor()) return quitarMando(t.dataset.quien, +t.dataset.d);
  if (a === 'editaraviso') return editarAviso(id);
  if (a === 'quitaraviso') return confirmar('¿Quitar este post-it?', 'Desaparece para los mandos y para los agentes.', async () => { const sin = l => l.filter(n => n.id !== id); await (avisosDirectos && oficial() && !accidental() ? avisosDirectos(sin) : guardar(est => { est.avisos = sin(est.avisos || []); })); ponerDato(`leidos/${id}`, null); }, 'Quitar', 'rojo');
  if (a === 'ptsvista') { vistaPts = t.dataset.v; return pintar(); }
  if (a === 'ptsanio') { anioPts = t.dataset.v; return pintar(); }
  if (a === 'mes') { mes = new Date(mes.getFullYear(), mes.getMonth() + Number(t.dataset.n), 1); pintar(); }
  if (a === 'elegir') confirmarEleccion(id);
  if (a === 'pasar') pasar(yo);
  if (a === 'saltar' && manda()) {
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
    const quien = leToca(), n = await avisarTurno(quien);
    alert(n > 0 ? `Aviso enviado a ${quien}.` : n === 0 ? `${quien} no tiene los avisos activados.` : 'No se ha podido enviar el aviso.');
  }
  if (a === 'reiniciar') {
    if (!t.dataset.seguro) { t.dataset.seguro = 1; t.textContent = 'Pulsa otra vez para borrar todo'; return; }
    guardar(est => { Object.assign(est, inicial(), { detalle:{}, log:[], volver:'' }); });
  }
  if (a === 'sugenviar') return mandarSugerencia();
  if (a === 'plantilla') { verPlantilla = !verPlantilla; pintar(); return scrollTo(0, 0); }
  if (a === 'perm' && gestor()) { const b = borradorPermiso(); if (t.dataset.c === 'ld') Object.assign(b.r, { v:Math.max(0, Math.min(90, (+b.r.v || 0) + (+b.r.ap || 0) + Number(t.dataset.n))), ap:0 }); else b.r[t.dataset.c] = Math.max(0, Math.min(60, b.r[t.dataset.c] + Number(t.dataset.n))); b.sucio = true; return pintar(); }
  if (a === 'permcomp' && gestor()) { const b = borradorPermiso(); b.r.comp['c' + Date.now()] = { m:$('#vista [name=permmotivo]').value }; b.sucio = true; document.activeElement.blur(); return pintar(); }
  if (a === 'permquita' && gestor()) { const b = borradorPermiso(); delete b.r.comp[t.dataset.id]; b.sucio = true; return pintar(); }
  if (a === 'permguardar' && gestor()) return guardarPermiso();
  if (a === 'tit') return titClic(e.target.closest('[data-a]'));
  if (a === 'hf' && gestor()) {
    const { q, v } = e.target.closest('[data-a]').dataset, quien = personaPermisos(), ruta = `permisos/${anioPermisos()}/${cuenta(quien)}/cursos/`;
    if (q === 'abrir' || q === 'cerrar') { hfAbre = q === 'abrir'; if (!hfAbre) hfN = { n:'', h:'', visto:false }; return pintar(); }
    if (q === 'quitar') { const c = fichaPermiso(quien, anioPermisos())?.cursos?.[v]; return confirmar('¿Quitar el curso?', `${quien}: ${c?.n || ''} (${c?.h || 0} h)`, () => ponerDato(ruta + v, null).then(pintar, sinPermiso), 'Quitar'); }
    const n = hfN.n.trim(), h = parseInt(hfN.h, 10);
    if (!n || !(h > 0) || !hfN.visto) return confirmar('Faltan datos', 'Escribe el nombre del curso y las horas, y marca que has visto el justificante.', () => {}, 'Entendido');
    document.activeElement.blur();
    return ponerDato(ruta + 'c' + Date.now(), { n, h }).then(() => { hfN = { n:'', h:'', visto:false }; hfAbre = false; pintar(); }, sinPermiso);
  }
  if (a === 'mdf' && gestor()) return tocarDias(t.dataset.q, t.dataset.v);
  if (a === 'sughecho') ponerDato(`sugerencias/${t.dataset.id}/hecho`, Date.now());
  if (a === 'sugborrar') { const sid = t.dataset.id; return confirmar('¿Borrar la sugerencia?', 'No se puede recuperar.', () => ponerDato('sugerencias/' + sid, null)); }
  if (a === 'actualizar') navigator.serviceWorker?.getRegistration().then(r => r?.update()).catch(() => {}).finally(() => location.reload());
  if (a === 'borrarlog' && gestor()) confirmar('¿Borrar el historial?', 'Se borran todos los movimientos apuntados hasta ahora. No cambia turnos, puntos ni cuadrante.', () => guardar(est => { est.log = []; }));
  if (a === 'primero') guardar(est => { est.turno = 0; est.pasadas = 0; est.volver = ''; anota(est, 'El reparto vuelve al primero'); });
  if (a === 'soltar') liberar(id);
  if (a === 'quitarmando') quitarDeMando(id);
  if (a === 'apuntado') guardar(est => { const o = est.ofertas?.[id]; if (!o?.agente) return false; o.apuntado = o.agente; });
  if (a === 'borrar') guardar(est => { delete est.ofertas[id]; est.pasadas = 0; anota(est, 'Turno borrado'); });
};

$('#vista').addEventListener('input', e => { if (e.target.name === 'vesttexto') vest.sol.texto = e.target.value; });
$('#vista').addEventListener('change', e => { if (e.target.name === 'vgquien' || e.target.name === 'vganio') { vg[e.target.name.slice(2)] = e.target.value; e.target.blur(); return pintar(); } if (e.target.name === 'vesttexto' || e.target.name === 'vestprenda') {
  if (e.target.name === 'vestprenda') { vest.sol.p = e.target.value; vest.sol.sel = Object.fromEntries(vestGrupos(vest.sol.p).map(g => [g, vestMia(g)])); e.target.blur(); pintar(); }
  else if (vest.sol.texto.trim() && $('#vestfalta')?.textContent === 'Explica el motivo.') $('#vestfalta').textContent = '';
  return; } if (e.target.name === 'ofiprenda') { if (e.target.value) ofi.items[e.target.value] = 1; e.target.blur(); return pintar(); } if (e.target.name === 'ofiquien') { ofi.quien = e.target.value; e.target.blur(); return pintar(); } if (e.target.name === 'ofimotivo') { ofi.motivo = e.target.value; return; } if (e.target.name === 'apval') { ap.val = Math.min(5000, parseInt(e.target.value, 10) || 0); e.target.value = ap.val; return; } if (e.target.name === 'vestpts' && vestVe()) { const n = Math.max(0, Math.min(2000, parseInt(e.target.value, 10) || 0)); e.target.blur(); ponerDato('vestuario/puntos/' + e.target.dataset.id, n).catch(vestError); return; } if (e.target.name === 'permanios' && gestor()) { const b = borradorPermiso(); b.r.anios = Math.max(0, Math.min(60, parseInt(e.target.value, 10) || 0)); b.sucio = true; e.target.blur(); return void setTimeout(pintar, 250); } if (e.target.name === 'mdfanio') { mdf.anio = e.target.value; mdf.mes = mesInicial(mdf.anio); mdf.fecha = ''; e.target.blur(); return pintar(); } if (e.target.name === 'permquien' || e.target.name === 'permanio') { if (e.target.name === 'permquien') permQuien = e.target.value; else permAnio = e.target.value; permBorrador = null; e.target.blur(); return pintar(); } if (e.target.name === 'vera') { verA = e.target.value; e.target.blur(); return pintar(); } if (e.target.name === 'anio') { anioSel = e.target.value; e.target.blur(); pintar(); } });
$('#vista').addEventListener('change', e => {
  const n = e.target.name, v = e.target.value;
  if (n === 'mesrev') mesRevision = v; else if (n === 'qmes') mesQuitar = v; else if (n === 'qquien') quienQuitar = v; else return;
  document.activeElement?.blur?.(); pintar();
});
$('#vista').addEventListener('input', e => {
  const n = e.target.name;
  if (!e.target.closest('#concepto') || !(n in fc)) return;
  fc[n] = n === 'tipo' || n === 'min' ? +e.target.value : e.target.value;
  if (n !== 'importe' && n !== 'fecha' && n !== 'texto') fc.importe = null;
  if (['concepto', 'cat', 'quien', 'tipo', 'min'].includes(n)) { document.activeElement?.blur?.(); pintar(); }
});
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
$('#vista').addEventListener('input', e => {
  if (e.target.name === 'sugtexto') borrador.texto = e.target.value;
  if (e.target.name === 'sugtipo') borrador.tipo = e.target.value;
});
// Recordar qué apartados están abiertos
$('#vista').addEventListener('toggle', e => { const id = e.target.dataset?.sec; if (id) e.target.open ? abiertas.add(id) : abiertas.delete(id); }, true);

$('#vista').onchange = async e => {
  if (e.target.name === 'vermes') { mesVisto = e.target.value; e.target.blur(); return pintar(); }
  if (e.target.name === 'mes' && e.target.closest('#finales')) {
    const frm = e.target.form;
    mesPuntos = e.target.value;
    $('#periodo').textContent = periodo(mesPuntos);
    const valores = valoresDe(mesPuntos);
    AGENTES.forEach(a => frm.elements[a].value = num2(valores[a] ?? 0));
    delete frm.dataset.sucio;
    return;
  }
  if (e.target.closest('#solicitud')) {
    sol[e.target.name] = e.target.value;
    if (e.target.name === 'concepto') { document.activeElement.blur(); pintar(); }
    return;
  }
  if (e.target.name === 'dquien') { dele.quien = e.target.value; dele.dias.clear(); document.activeElement.blur(); return pintar(); }
  if (e.target.closest('#adjudicar')) {
    const campo = { agente:'quien', libre:'id', modo:'modo', fecha:'fecha', turno:'turno' }[e.target.name];
    adj[campo] = e.target.value;
    // El día y la hora no repintan, para no cerrar el calendario del móvil
    if (campo === 'fecha' || campo === 'turno') return;
    const form = e.target.form, caja_ = form.parentElement;
    document.activeElement.blur();
    const nuevo = document.createElement('template'); nuevo.innerHTML = formAdjudicar();
    caja_.replaceChild(nuevo.content.querySelector('form'), form);
    return;
  }
  if (e.target.id !== 'excel' || !puedeCuadrante()) return;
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
  if (form.id === 'precios') return guardarPrecios(form, f);
  if (form.id === 'solicitud') return enviarSolicitud(f);
  if (form.id === 'adjudicar') return enviarAdjudicar();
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
  if (form.id === 'orden') darTurno(f.agente);
  if (form.id === 'concepto') {
    const quien = f.quien, fecha = f.fecha, mes = fecha.slice(0, 7);
    // En las prolongaciones el importe se calcula al añadir, con lo que hay elegido en ese momento
    const horas = f.concepto === 'prol' ? redondo(horaDe(quien, +f.tipo), +f.min) : f.concepto === 'cole' ? redondo(horaDe(quien, 0), 30) : null;
    const importe = horas ?? Number(String(f.importe).replace(',', '.'));
    const texto = f.concepto === 'prol' ? 'Prolongación de jornada' : f.concepto === 'cole' ? NOMBRE_COLE : f.concepto ? IMPORTES[f.concepto][2] : f.texto.trim();
    if (!texto || !(importe > 0)) return alert(f.concepto === 'prol' || f.concepto === 'cole' ? 'Faltan los precios por hora de esa categoría en Precios.' : 'Escribe el concepto y un precio mayor que cero.');
    if (f.concepto === 'cole' && SIN_COLE.includes(quien)) return alert(`${quien} no está en el convenio de la prolongación del colegio.`);
    if (f.concepto === 'jef' && quien[0] !== 'A') return alert('La jefatura de servicio solo la cobran los agentes.');
    if (bloqueadoMes(quien, fecha)) return;
    const dato_ = { fecha, texto, importe, ...(f.concepto === 'prol' ? { tipo:+f.tipo, min:+f.min, hora:horaDe(quien, +f.tipo) } : {}) };
    document.activeElement.blur();
    const detalle = f.concepto === 'prol' ? `${quien} · ${fecha.split('-').reverse().join('/')} · ${duracion(+f.min)} · ${TIPOS[+f.tipo].toLowerCase()} · ${num2(importe)} €`
      : `${quien} · ${texto} · ${fecha.split('-').reverse().join('/')} · ${num2(importe)} €`;
    confirmar(f.concepto === 'prol' ? '¿Añadir esta prolongación?' : '¿Añadir este concepto?', detalle,
      () => { tocado(quien, mes); ponerDato(`conceptos/${clave(quien)}/c${Date.now()}`, dato_); fc.importe = null; fc.texto = ''; });
  }
  if (form.id === 'citacion' && (gestor() || oficial())) {
    const { agente, fecha, hora } = f, juzgado = f.juzgado.trim();
    if (!agente || !fecha || !hora || !juzgado) return;
    confirmar(`¿Enviar la citación a ${agente}?`, `${juzgado} · ${fecha.split('-').reverse().join('/')} a las ${hora}`, async () => {
      form.reset();
      await ponerDato(`citaciones/${clave(agente)}/z${Date.now()}`, { fecha, hora, juzgado, de:firma(), t:Date.now() });
      if (!avisarCitacion) return;
      try { if (!(await avisarCitacion(agente) > 0)) alert(`${agente} no tiene avisos activados en el móvil: la verá al abrir la app.`); }
      catch (err) { console.error(err); alert('No se ha podido enviar la notificación. La verá al abrir la app.'); }
    });
  }
  if (form.id === 'doc') {
    const nombre = f.nombre.trim(), url = f.url.trim();
    if (!nombre || !esDrive(url)) return alert('Pega un enlace de Google Drive (empieza por https://drive.google.com).');
    guardar(est => { est.docs = [...(est.docs || []), { id:'d' + Date.now(), nombre, url }]; anota(est, `Documentos: añadido ${nombre}`); });
  }
  if (form.id === 'nota') {
    const nota = { id:'p' + Date.now(), texto:f.texto.trim(), fecha:f.fecha || '' };
    if (!nota.texto) return;
    if (form.dataset.tipo === 'mia') { guardarNotas([...misNotas(), nota]); pintar(); }
    else { form.reset(); publicarNota({ ...nota, de:firma(), para:f.para || '' }); }
  }
};

ponLetra();
// Actualización automática: al volver a la app (y cada 30 min) busca versión nueva y, cuando la hay, se recarga sola.
// Si hay una ventana abierta o algo a medio escribir, espera para no perderlo.
if ('serviceWorker' in navigator) {
  let instalada = !!navigator.serviceWorker.controller, pendiente = false;
  const ocupado = () => !!document.querySelector('dialog[open]') || document.activeElement?.matches?.('input, textarea, select')
    || [...document.querySelectorAll('textarea, input[type=text], input[type=number], input:not([type])')].some(e => e.offsetParent && e.value !== e.defaultValue);
  const aplicar = () => { if (pendiente && !ocupado()) { pendiente = false; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!instalada) return void (instalada = true); // primera instalación: no hace falta recargar
    pendiente = true; aplicar();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const buscar = () => { aplicar(); reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) buscar(); });
    setInterval(buscar, 30 * 60000);
    setInterval(aplicar, 15000);
  });
}
conectar().catch(err => { console.error(err); $('#modo').textContent = 'Error de conexión'; });
$('#vista').addEventListener('input', e => { const k = { hfn:'n', hfh:'h', hfvisto:'visto' }[e.target.name]; if (k) hfN[k] = k === 'visto' ? e.target.checked : e.target.value; });
$('#vista').addEventListener('input', e => { const k = { titn:'n', tith:'h' }[e.target.name]; if (k) titN[k] = e.target.value; });
$('#vista').addEventListener('change', e => { if (e.target.name !== 'titfile') return; const f = e.target.files[0]; e.target.blur(); if (f) titArchivo(f).then(x => { Object.assign(titN, x, { nombre:f.name }); pintar(); }, titAviso); });
