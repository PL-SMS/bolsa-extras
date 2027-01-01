// Lee el Excel del cuadrante en el propio móvil u ordenador (no se sube el archivo a ningún sitio)
const LIBRERIA = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const MESES = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];

// ---------- Interpretación (no depende de Google) ----------
function interpretar(celdas, textos, mes, anio) {
  const esAgente = t => /^[AJO]-\d+$/.test(t.trim());
  const col = textos.map(f => f.findIndex(esAgente)).find(j => j >= 0);
  const filas = textos.map((f, i) => i).filter(i => esAgente(textos[i][col] || ''));
  const esDia = t => /^\d{1,2}(\.0)?$/.test(t.trim());
  const cab = textos.findIndex(f => f.filter(esDia).length >= 20);
  if (col === undefined || cab < 0) throw new Error('No reconozco la estructura del cuadrante');

  // Fechas de cada columna. Un cuadrante puede empezar o acabar en otro mes:
  // se elige el mes de arranque cuyos días de la semana coinciden con la fila L M X J V S D
  const dias7 = textos[cab].map((t, j) => ({ t, j })).filter(x => esDia(x.t));
  const fechas = inicio => {
    let m = inicio, anterior = 0;
    return dias7.map(({ t, j }) => {
      const d = parseInt(t, 10);
      if (d < anterior) m++;
      anterior = d;
      return { j, f:new Date(anio, m, d) };
    });
  };
  const semana = cab > 0 ? textos[cab - 1] : [];
  const aciertos = lista => lista.filter(({ j, f }) => (semana[j] || '').trim().toUpperCase() === 'DLMXJVS'[f.getDay()]).length;
  const opciones = (parseInt(dias7[0].t, 10) > 20 ? [mes - 1, mes] : [mes, mes - 1]).map(fechas);
  const mejor = aciertos(opciones[1]) > aciertos(opciones[0]) ? opciones[1] : opciones[0];
  if (aciertos(mejor) < dias7.length * 0.9) throw new Error('No cuadran las fechas con los días de la semana');
  const columnas = mejor.map(({ j, f }) => ({ j, fecha:`${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}` }));

  return filas.map(i => {
    const dias = columnas.map(({ j, fecha }) => {
      let ordinario = '', extra = '', otro = '';
      (celdas[i][j] || []).forEach(({ t, color }) => {
        const v = t.toUpperCase().trim();
        if (!v) return;
        if (v === 'OF') { // oficina: está trabajando, de mañana
          ordinario += 'M';
        } else if (/^([MTN]( EXTRA)?[ \/]*)+$/.test(v) && v.includes('EXTRA')) { // plantilla: "N extra"
          v.match(/[MTN]( EXTRA)?/g).forEach(x => { if (x.length > 1) extra += x[0]; else ordinario += x[0]; });
        } else if (/^[MTN\/ ]+$/.test(v)) {
          const letras = v.replace(/[^MTN]/g, '');
          // Rojo = extra. Verde = extra escrito sobre fondo naranja
          if (color === 'ff0000' || color === '00ff00') extra += letras; else ordinario += letras;
        } else if (color !== 'ff0000') otro += v;
      });
      return { fecha, ordinario, extra, noDisponible:!!otro, codigo:codigoDe(otro) };
    });
    bloquearPalabras(dias, celdas[i], columnas);
    return { agente:textos[i][col].trim(), dias };
  });
}

// Código de una ausencia; lo que no se reconoce queda como "No disponible"
function codigoDe(otro) {
  const t = otro.replace(/\s/g, '');
  if (['BJ', 'BAJA', 'BAJALABORAL'].includes(t)) return 'BJ';
  if (['PAT', 'PATERNIDAD'].includes(t)) return 'PAT';
  const ant = t.replace(/[.\-]/g, ''); // días por antigüedad: V.ANT y AP.ANT
  if (ant === 'VANT' || ant === 'APANT') return ant;
  return ['V','AP','LD','CP','HF','EX'].includes(t) ? t : 'ND';
}

// "BAJA LABORAL" o "PATERNIDAD" escritas una letra por casilla
function bloquearPalabras(dias, fila, columnas) {
  const letras = [];
  columnas.forEach(({ j }, k) => (fila[j] || []).forEach(({ t, color }) => {
    const v = t.toUpperCase().trim();
    if (v.length === 1 && color !== 'ff0000') letras.push({ v, k });
  }));
  const seguidas = letras.map(l => l.v).join('');
  ['BAJALABORAL', 'PATERNIDAD'].forEach(palabra => {
    // Basta con las 8 primeras letras, por si la última está cambiada
    for (let p = seguidas.indexOf(palabra.slice(0, 8)); p >= 0; p = seguidas.indexOf(palabra.slice(0, 8), p + 1)) {
      let n = 8;
      while (n < palabra.length && seguidas[p + n] === palabra[n]) n++;
      for (let k = letras[p].k; k <= letras[p + n - 1].k; k++) Object.assign(dias[k], { ordinario:'', noDisponible:true, codigo:palabra[0] === 'B' ? 'BJ' : 'PAT' });
    }
  });
}

const cargar = () => window.ExcelJS ? Promise.resolve() : new Promise((ok, mal) => {
  const s = document.createElement('script');
  s.src = LIBRERIA; s.onload = ok; s.onerror = () => mal(new Error('no hay conexión para cargar el lector'));
  document.head.append(s);
});
const rgb = c => c?.argb ? c.argb.slice(-6).toLowerCase() : '';

export async function leerExcel(archivo, validos) {
  await cargar();
  const libro = new window.ExcelJS.Workbook();
  await libro.xlsx.load(await archivo.arrayBuffer());
  const hoja = libro.worksheets[0];
  const celdas = [], textos = [];
  for (let i = 1; i <= Math.min(hoja.rowCount, 60); i++) {
    const fc = [], ft = [];
    for (let j = 1; j <= 50; j++) {
      const c = hoja.getCell(i, j), v = c.value?.result ?? c.value, base = rgb(c.font?.color);
      const tramos = v?.richText
        ? v.richText.map(r => ({ t:r.text, color:rgb(r.font?.color) || (r.font ? '' : base) }))
        : [{ t:v == null || typeof v === 'object' ? '' : String(v), color:base }];
      fc.push(tramos); ft.push(tramos.map(r => r.t).join(''));
    }
    celdas.push(fc); textos.push(ft);
  }
  // Mes y año: del nombre del archivo y, si no, del título de la hoja
  const patron = new RegExp(`(${MESES.join('|')})\\s+(20\\d\\d)`);
  const hallado = [archivo.name, ...textos.flat()].map(t => t.toUpperCase().replace(/_/g, ' ').match(patron)).find(Boolean);
  if (!hallado) throw new Error('no encuentro el mes y el año');
  const filas = interpretar(celdas, textos, MESES.indexOf(hallado[1]), +hallado[2]).filter(f => validos.includes(f.agente));
  if (!filas.length) throw new Error('no encuentro agentes');

  const casillas = {};
  filas.forEach(({ agente, dias }) => dias.forEach(d => {
    const letras = [...new Set(d.ordinario.replace(/\//g, ''))].filter(l => 'MTN'.includes(l));
    const intermedio = agente[0] === 'O' && letras.join('') === 'MT';
    casillas[agente + '_' + d.fecha] = {
      c: d.noDisponible ? d.codigo : intermedio ? 'MT' : letras[0] || 'L',
      c2: d.noDisponible || intermedio ? '' : letras[1] || '',
      x: [...'MTN'].filter(l => d.extra.includes(l)).join(''),
      h: ''
    };
  }));
  const fechas = filas[0].dias.map(d => d.fecha);
  return { casillas, agentes:filas.length, desde:fechas[0], hasta:fechas.at(-1) };
}
