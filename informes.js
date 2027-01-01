// Informes en PDF, Word y Excel, sin librerías (funcionan sin conexión).
// Reciben una lista de elementos:
//   { h1, sub, hoja, salto }            título (hoja = pestaña del Excel; salto = página nueva)
//   { franja:[[etiqueta, valor], …] }   banda azul bajo el título, con dos columnas
//   { h2 }                              rótulo de apartado
//   { cols:[{ t, u, eur }], filas:[{ c:[…], suma, nota }] }   tabla sobre una rejilla de 16 columnas
//   { total:[rótulo, importe, unidad] }  franja con el total (en euros si no se dice otra unidad)
//   { firmas:[izquierda, derecha] }
export const dinero = v => (+v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.');
export const totalTexto = ([, v, unidad]) => unidad ? `${v} ${unidad}` : `${dinero(v)} €`;
const celdaTexto = (v, col) => typeof v === 'number' && col.eur ? dinero(v) : String(v);

const logo = new Image(); logo.src = 'escudo.png';
const medida = document.createElement('canvas').getContext('2d');
const ancho = (t, s, negrita) => { medida.font = `${negrita ? 'bold ' : ''}${s * 10}px Helvetica, Arial, sans-serif`; return medida.measureText(t).width / 10; };
function escudoJPG() {
  if (!logo.complete || !logo.naturalWidth) return '';
  const c = document.createElement('canvas'); c.width = 200; c.height = Math.round(200 * logo.naturalHeight / logo.naturalWidth);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(logo, 0, 0, c.width, c.height);
  return { datos:atob(c.toDataURL('image/jpeg', .92).split(',')[1]), w:c.width, h:c.height };
}
const CUERPO = ['POLICÍA LOCAL DE SAN MIGUEL DE SALINAS', 'Ayuntamiento de San Miguel de Salinas (Alicante)', 'Bolsa de servicios extraordinarios'], LADO = ['Bolsa de servicios', 'extraordinarios'];
// Cambia el área del membrete (la bolsa, si no se dice otra)
export function area(t) { CUERPO[2] = t || 'Bolsa de servicios extraordinarios'; [LADO[0], LADO[1]] = t ? [t, ''] : ['Bolsa de servicios', 'extraordinarios']; }

// ---------- PDF (A4, 595 x 842; las «y» se miden desde arriba) ----------
const AZUL = '.08 .13 .24', CREMA = '.94 .89 .74', GRIS = '.35 .35 .35', CLARO = '.956 .965 .98', RAYA = '.87 .89 .93', BLANCO = '1 1 1', MARINO = '.09 .129 .239', DORADO = '.788 .643 .298';
export function pdf(partes, pie) {
  const hojas = [], img = escudoJPG();
  const limpio = t => [...String(t)].map(c => c === '€' ? '\x80' : c === '★' ? '*' : c.charCodeAt(0) < 256 ? c : '-').join('').replace(/[\\()]/g, '\\$&');
  const caja = (x, y, w, h, color) => hojas.at(-1).push(`${color} rg ${x.toFixed(1)} ${(842 - y - h).toFixed(1)} ${w.toFixed(1)} ${h} re f`);
  const texto = (t, x, y, s = 10, { negrita, color = AZUL, alin, max } = {}) => {
    while (max && s > 5.5 && ancho(t, s, negrita) > max) s -= .5;
    const dx = alin ? ancho(t, s, negrita) / (alin === 'centro' ? 2 : 1) : 0;
    hojas.at(-1).push(`BT /${negrita ? 'F2' : 'F1'} ${s} Tf ${color} rg ${(x - dx).toFixed(1)} ${(842 - y).toFixed(1)} Td (${limpio(t)}) Tj ET`);
  };
  let y = 0, titulo = '', sub = '';
  const pagina = () => {
    hojas.push([]);
    if (img) { const h = 52 * img.h / img.w; hojas.at(-1).push(`q 52 0 0 ${h.toFixed(1)} 42 ${(842 - 36 - h).toFixed(1)} cm /Im1 Do Q`); }
    texto(CUERPO[0], 104, 58, 12.5, { negrita:true });
    texto(CUERPO[1], 104, 73, 9, { color:GRIS });
    texto(LADO[0], 553, 58, 9, { color:GRIS, alin:'der' });
    texto(LADO[1], 553, 70, 9, { color:GRIS, alin:'der' });
    caja(42, 96, 511, 2.2, AZUL);
    y = 114;
  };
  const sitio = alto => { if (y + alto <= 782) return false; pagina(); texto([titulo, sub].filter(Boolean).join(' · '), 42, y + 4, 9, { color:GRIS }); y += 16; return true; };
  partes.forEach((p, i) => {
    if (p.h1) {
      if (!i || p.salto) pagina(); else if (y + 110 > 782) pagina();
      titulo = p.h1; sub = p.sub;
      texto(p.h1, 42, y + 10, 14, { negrita:true, max:511 });
      if (p.sub) texto(p.sub, 42, y + 26, 10, { color:GRIS });
      y += p.sub ? 36 : 20;
    } else if (p.franja) {
      caja(42, y, 511, 24, MARINO);
      p.franja.forEach(([et, v], k) => { const x = 52 + k * 511 / p.franja.length; texto(et + ':', x, y + 15.5, 9.5, { negrita:true, color:DORADO }); texto(v, x + ancho(et + ':', 9.5, true) + 5, y + 15.5, 9.5, { negrita:true, color:BLANCO }); });
      y += 36;
    } else if (p.h2) {
      sitio(62); texto(p.h2, 42, y + 16, 10, { negrita:true }); y += 22;
    } else if (p.cols) {
      const xs = p.cols.reduce((a, c) => [...a, a.at(-1) + c.u * 511 / 16], [42]);
      const linea = (celdas, fondo, negrita, color) => {
        if (fondo) caja(42, y, 511, 17, fondo);
        celdas.forEach((v, k) => {
          const w = xs[k + 1] - xs[k], col = p.cols[k], der = col.eur && !color;
          texto(celdaTexto(v, col), der ? xs[k + 1] - 4 : xs[k] + w / 2, y + 11.5, color ? 8 : 8.5, { negrita:negrita || k === celdas.length - 1, color, alin:der ? 'der' : 'centro', max:w - 5 });
        });
        y += 17; caja(42, y, 511, .6, RAYA);
      };
      const cabeza = () => linea(p.cols.map(c => c.t), AZUL, true, BLANCO);
      sitio(17 * Math.min(p.filas.length + 1, 4)); cabeza();
      p.filas.forEach((f, n) => {
        if (sitio(f.nota ? 14 : 17)) cabeza();
        if (f.nota) { texto(f.nota, 48, y + 10, 7.5, { color:GRIS, max:500 }); y += 14; caja(42, y, 511, .6, RAYA); }
        else linea(f.c, f.suma ? CREMA : n % 2 ? CLARO : '', f.suma);
      });
      y += 6;
    } else if (p.total) {
      sitio(34); y += 4; caja(42, y, 511, 26, AZUL);
      texto(p.total[0], 52, y + 17, 11, { negrita:true, color:BLANCO });
      texto(totalTexto(p.total), 543, y + 17, 12, { negrita:true, color:BLANCO, alin:'der' });
      y += 34;
    } else if (p.firmas) {
      sitio(80); y += 56;
      p.firmas.forEach((f, k) => { const x = k ? 383 : 42; caja(x, y, 170, .8, AZUL); texto(f, x + 85, y + 13, 9, { alin:'centro' }); });
      y += 20;
    }
  });
  hojas.forEach((h, i) => {
    h.push(`${RAYA} rg 42 40 511 .8 re f`);
    h.push(`BT /F1 7.5 Tf ${GRIS} rg 42 28 Td (${limpio(pie)}) Tj ET`, `BT /F1 7.5 Tf ${GRIS} rg 505 28 Td (${limpio(`Página ${i + 1} de ${hojas.length}`)}) Tj ET`);
  });
  const base = img ? 6 : 5, FUENTE = n => `<</Type/Font/Subtype/Type1/BaseFont/${n}/Encoding/WinAnsiEncoding>>`;
  const obj = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${hojas.length}/Kids[${hojas.map((_, i) => `${base + i * 2} 0 R`).join(' ')}]>>`, FUENTE('Helvetica'), FUENTE('Helvetica-Bold')];
  if (img) obj.push(`<</Type/XObject/Subtype/Image/Width ${img.w}/Height ${img.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.datos.length}>>\nstream\n${img.datos}\nendstream`);
  hojas.forEach((h, i) => {
    const t = h.join('\n');
    obj.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>${img ? '/XObject<</Im1 5 0 R>>' : ''}>>/Contents ${base + 1 + i * 2} 0 R>>`, `<</Length ${t.length}>>\nstream\n${t}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const pos = obj.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const x = out.length;
  out += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
  return Uint8Array.from(out, c => c.charCodeAt(0));
}

// ---------- Comprimido (zip sin compresión) para Word y Excel ----------
const CRC = [...Array(256)].map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function comprimido(archivos) {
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
const rels = lista => `${CAB}<Relationships xmlns="${NS}package/2006/relationships">${lista.map(([t, destino], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${t}" Target="${destino}"/>`).join('')}</Relationships>`;
const bytesImg = img => Uint8Array.from(img.datos, c => c.charCodeAt(0));
const BASE_TIPOS = '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>';

// ---------- Word ----------
export function docx(partes, pie) {
  const img = escudoJPG(), W = NS + 'wordprocessingml/2006/main';
  const texto = (t, { s = 9, b, color = '14213D' } = {}) => `<w:r><w:rPr>${b ? '<w:b/>' : ''}<w:color w:val="${color}"/><w:sz w:val="${s * 2}"/></w:rPr><w:t xml:space="preserve">${xml(t)}</w:t></w:r>`;
  const parr = (runs, { alin, antes = 0, despues = 0, extra = '' } = {}) => `<w:p><w:pPr>${extra}<w:spacing w:before="${antes}" w:after="${despues}"/>${alin ? `<w:jc w:val="${alin}"/>` : ''}</w:pPr>${runs}</w:p>`;
  const borde = (lado, sz, color) => `<w:${lado} w:val="single" w:sz="${sz}" w:color="${color}"/>`;
  const celda = (w, cont, { fondo, bordes = borde('bottom', 4, 'DDE2EC'), span } = {}) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span ? `<w:gridSpan w:val="${span}"/>` : ''}<w:tcBorders>${bordes}</w:tcBorders>${fondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${fondo}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>${cont}</w:tc>`;
  const fila = (celdas, cabecera) => `<w:tr><w:trPr><w:cantSplit/>${cabecera ? '<w:tblHeader/>' : ''}</w:trPr>${celdas}</w:tr>`;
  const tabla = (anchos, filas) => `<w:tbl><w:tblPr><w:tblW w:w="${anchos.reduce((x, y) => x + y)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="60" w:type="dxa"/><w:bottom w:w="30" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${anchos.map(a => `<w:gridCol w:w="${a}"/>`).join('')}</w:tblGrid>${filas}</w:tbl>`;
  let cuerpo = '';
  partes.forEach((p, i) => {
    if (p.h1) cuerpo += parr(texto(p.h1, { s:14, b:true }), { antes:i && !p.salto ? 240 : 0, extra:'<w:keepNext/>' + (p.salto ? '<w:pageBreakBefore/>' : '') }) + (p.sub ? parr(texto(p.sub, { s:10, color:'595959' }), { despues:80, extra:'<w:keepNext/>' }) : parr(texto('', { s:3 }), { extra:'<w:keepNext/>' }));
    else if (p.franja) { const w = Math.floor(10192 / p.franja.length); cuerpo += tabla(p.franja.map(() => w), fila(p.franja.map(([et, v]) => celda(w, parr(texto(et + ': ', { s:9.5, b:true, color:'C9A44C' }) + texto(v, { s:9.5, b:true, color:'FFFFFF' }), { antes:60, despues:60 }), { fondo:'17213D', bordes:'' })).join(''))) + parr(''); }
    else if (p.h2) cuerpo += parr(texto(p.h2, { s:10, b:true }), { antes:200, despues:80, extra:'<w:keepNext/>' });
    else if (p.cols) {
      const a = p.cols.map(c => c.u * 637);
      cuerpo += tabla(a, fila(p.cols.map((c, k) => celda(a[k], parr(texto(c.t, { s:8, b:true, color:'FFFFFF' }), { alin:'center' }), { fondo:'14213D' })).join(''), true)
        + p.filas.map((f, n) => f.nota ? fila(celda(10192, parr(texto(f.nota, { s:8, color:'595959' })), { span:a.length }))
          : fila(f.c.map((v, k) => celda(a[k], parr(texto(celdaTexto(v, p.cols[k]), { s:8.5, b:f.suma || k === f.c.length - 1 }), { alin:p.cols[k].eur ? 'right' : 'center' }), { fondo:f.suma ? 'F0E3BD' : n % 2 ? 'F4F6FA' : '' })).join(''))).join(''));
      cuerpo += parr('');
    } else if (p.total) cuerpo += tabla([7000, 3192], fila(celda(7000, parr(texto(p.total[0], { s:11, b:true, color:'FFFFFF' }), { antes:60, despues:60 }), { fondo:'14213D', bordes:'' })
      + celda(3192, parr(texto(totalTexto(p.total), { s:12, b:true, color:'FFFFFF' }), { alin:'right' }), { fondo:'14213D', bordes:'' }))) + parr('');
    else if (p.firmas) cuerpo += parr('', { antes:1000 }) + tabla([3400, 3392, 3400], fila([p.firmas[0], '', p.firmas[1]].map(f => celda(f ? 3400 : 3392, parr(f ? texto(f) : '', { alin:'center' }), { bordes:f ? borde('top', 6, '14213D') : '' })).join('')));
  });
  cuerpo += `<w:sectPr><w:headerReference w:type="default" r:id="rId1"/><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1900" w:right="850" w:bottom="900" w:left="850" w:header="500" w:footer="400" w:gutter="0"/></w:sectPr>`;
  const ns = `xmlns:w="${W}" xmlns:r="${REL}" xmlns:wp="${NS}drawingml/2006/wordprocessingDrawing" xmlns:a="${NS}drawingml/2006/main" xmlns:pic="${NS}drawingml/2006/picture"`;
  const emu = v => v * 12700, alto = img ? Math.round(54 * img.h / img.w) : 0;
  const dibujo = img ? `<w:r><w:drawing><wp:inline><wp:extent cx="${emu(54)}" cy="${emu(alto)}"/><wp:docPr id="1" name="Escudo"/><a:graphic><a:graphicData uri="${NS}drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="escudo.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(54)}" cy="${emu(alto)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>` : '';
  const raya = borde('bottom', 18, '14213D'), gris = { color:'595959' };
  const membrete = `${CAB}<w:hdr ${ns}>` + tabla([1300, 6500, 2400], fila(celda(1300, parr(dibujo), { bordes:raya })
    + celda(6500, parr(texto(CUERPO[0], { s:13, b:true })) + parr(texto(CUERPO[1], gris)), { bordes:raya })
    + celda(2400, parr(texto(LADO[0], gris), { alin:'right' }) + parr(texto(LADO[1], gris), { alin:'right' }), { bordes:raya }))) + parr('') + '</w:hdr>';
  const nota = { s:7.5, color:'595959' };
  const campo = c => `<w:fldSimple w:instr="${c}">${texto('1', nota)}</w:fldSimple>`;
  const piePag = `${CAB}<w:ftr ${ns}>${parr(texto(pie + ' · Página ', nota) + campo('PAGE') + texto(' de ', nota) + campo('NUMPAGES'))}</w:ftr>`;
  const tipo = 'application/vnd.openxmlformats-officedocument.wordprocessingml.';
  const archivos = [
    ['[Content_Types].xml', `${CAB}<Types xmlns="${NS}package/2006/content-types">${BASE_TIPOS}${[['document', 'document.main'], ['styles', 'styles'], ['header1', 'header'], ['footer1', 'footer']].map(([f, t]) => `<Override PartName="/word/${f}.xml" ContentType="${tipo}${t}+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', rels([['officeDocument', 'word/document.xml']])],
    ['word/document.xml', `${CAB}<w:document ${ns}><w:body>${cuerpo}</w:body></w:document>`],
    ['word/styles.xml', `${CAB}<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="18"/><w:lang w:val="es-ES"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`],
    ['word/header1.xml', membrete], ['word/footer1.xml', piePag],
    ['word/_rels/document.xml.rels', rels([['header', 'header1.xml'], ['footer', 'footer1.xml'], ['styles', 'styles.xml']])]
  ];
  if (img) archivos.push(['word/_rels/header1.xml.rels', rels([['image', 'media/escudo.jpeg']])], ['word/media/escudo.jpeg', bytesImg(img)]);
  return comprimido(archivos);
}

// ---------- Excel ----------
// Estilos de celda: [letra, relleno, borde, alineación, formato]
const ESTILOS = { normal:[0,0,0,''], membrete:[2,0,0,''], gris:[3,0,0,''], raya:[0,0,2,''], titulo:[2,0,0,''], seccion:[1,0,0,''], th:[4,2,0,'center'],
  td:[0,0,1,'center'], tdc:[0,4,1,'center'], suma:[1,3,1,'center'], eur:[0,0,1,'right',4], eurc:[0,4,1,'right',4], eursuma:[1,3,1,'right',4],
  nota:[3,0,1,'left'], total:[4,2,0,'left'], totaleur:[4,2,0,'right',4], firma:[0,0,3,'center'], etiqueta:[5,5,0,'left'], valor:[4,5,0,'left'] };
function estilos() {
  const letra = (s, color, b) => `<font>${b ? '<b/>' : ''}<sz val="${s}"/><color rgb="FF${color}"/><name val="Arial"/><family val="2"/></font>`;
  const fondo = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
  const lado = (l, est, c) => `<${l} style="${est}"><color rgb="FF${c}"/></${l}>`;
  return `${CAB}<styleSheet xmlns="${NS}spreadsheetml/2006/main"><fonts count="6">${letra(9, '14213D')}${letra(9, '14213D', true)}${letra(13, '14213D', true)}${letra(8, '595959')}${letra(9, 'FFFFFF', true)}${letra(9, 'C9A44C', true)}</fonts>`
    + `<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fondo('14213D')}${fondo('F0E3BD')}${fondo('F4F6FA')}${fondo('17213D')}</fills>`
    + `<borders count="4"><border/><border>${lado('bottom', 'thin', 'DDE2EC')}</border><border>${lado('bottom', 'medium', '14213D')}</border><border>${lado('top', 'thin', '14213D')}</border></borders>`
    + `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${Object.keys(ESTILOS).length}">${Object.values(ESTILOS).map(([f, r, b, a, n = 0]) => `<xf numFmtId="${n}" fontId="${f}" fillId="${r}" borderId="${b}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"${a ? ` horizontal="${a}"` : ''} shrinkToFit="1"/></xf>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
}
const letraCol = c => 'ABCDEFGHIJKLMNOP'[c];
function hojaXL() {
  const filas = [], uniones = [], cortes = [];
  let f = 0;
  const h = {
    fila() { return ++f; },
    corte() { cortes.push(f); },
    pon(c, u, v, estilo) {
      for (let i = c; i < c + u; i++) (filas[f] ||= [])[i] = { v:i === c ? v : '', estilo };
      if (u > 1) uniones.push(`${letraCol(c)}${f}:${letraCol(c + u - 1)}${f}`);
    },
    xml(pie, conLogo) {
      const celda = (x, fil, c) => {
        const ref = `r="${letraCol(c)}${fil}" s="${Object.keys(ESTILOS).indexOf(x.estilo)}"`;
        return typeof x.v === 'number' ? `<c ${ref}><v>${x.v}</v></c>` : x.v === '' ? `<c ${ref}/>` : `<c ${ref} t="inlineStr"><is><t xml:space="preserve">${xml(x.v)}</t></is></c>`;
      };
      const datos = filas.map((fila, n) => fila ? `<row r="${n}" ht="16" customHeight="1">${fila.map((x, c) => x ? celda(x, n, c) : '').join('')}</row>` : '').join('');
      return `${CAB}<worksheet xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${REL}"><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/>`
        + `<cols><col min="1" max="16" width="6.3" customWidth="1"/></cols><sheetData>${datos}</sheetData>`
        + (uniones.length ? `<mergeCells count="${uniones.length}">${uniones.map(u => `<mergeCell ref="${u}"/>`).join('')}</mergeCells>` : '')
        + `<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" scale="88" orientation="portrait"/>`
        + `<headerFooter><oddFooter>&amp;L&amp;8${xml(pie)}&amp;R&amp;8Página &amp;P de &amp;N</oddFooter></headerFooter>`
        + (cortes.length ? `<rowBreaks count="${cortes.length}" manualBreakCount="${cortes.length}">${cortes.map(n => `<brk id="${n}" max="16383" man="1"/>`).join('')}</rowBreaks>` : '')
        + `${conLogo ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    }
  };
  CUERPO.forEach((t, i) => { h.fila(); h.pon(2, 14, t, i ? 'gris' : 'membrete'); });
  h.fila(); h.pon(0, 16, '', 'raya'); h.fila();
  return h;
}
export function xlsx(partes, pie) {
  const img = escudoJPG(), hojas = [];
  let h;
  partes.forEach(p => {
    if (p.h1) {
      if (p.hoja && !hojas.some(([n]) => n === p.hoja)) hojas.push([p.hoja, h = hojaXL()]); else { if (p.salto) h.corte(); h.fila(); }
      h.fila(); h.pon(0, 16, p.h1, 'titulo'); if (p.sub) { h.fila(); h.pon(0, 16, p.sub, 'gris'); }
    } else if (p.franja) { const [a, b] = p.franja; h.fila(); h.pon(0, 2, a[0] + ':', 'etiqueta'); h.pon(2, 5, a[1], 'valor'); h.pon(7, 4, b[0] + ':', 'etiqueta'); h.pon(11, 5, b[1], 'valor');
    } else if (p.h2) { h.fila(); h.fila(); h.pon(0, 16, p.h2, 'seccion'); }
    else if (p.cols) {
      const inicio = p.cols.reduce((a, c) => [...a, a.at(-1) + c.u], [0]);
      h.fila(); p.cols.forEach((c, k) => h.pon(inicio[k], c.u, c.t, 'th'));
      p.filas.forEach((f, n) => {
        h.fila();
        if (f.nota) return h.pon(0, 16, f.nota, 'nota');
        f.c.forEach((v, k) => h.pon(inicio[k], p.cols[k].u, v, p.cols[k].eur && typeof v === 'number' ? (f.suma ? 'eursuma' : n % 2 ? 'eurc' : 'eur') : f.suma ? 'suma' : n % 2 ? 'tdc' : 'td'));
      });
    } else if (p.total) { h.fila(); h.fila(); h.pon(0, 11, p.total[0], 'total'); h.pon(11, 5, p.total[2] ? totalTexto(p.total) : p.total[1], 'totaleur'); }
    else if (p.firmas) { h.fila(); h.fila(); h.fila(); h.fila(); h.pon(0, 6, p.firmas[0], 'firma'); h.pon(10, 6, p.firmas[1], 'firma'); }
  });
  const tipo = 'application/vnd.openxmlformats-officedocument.';
  const alto = img ? Math.round(52 * img.h / img.w) : 0;
  const dibujo = `${CAB}<xdr:wsDr xmlns:xdr="${NS}drawingml/2006/spreadsheetDrawing" xmlns:a="${NS}drawingml/2006/main" xmlns:r="${REL}"><xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${6 * 9525}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${52 * 9525}" cy="${alto * 9525}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Escudo"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`;
  const archivos = [
    ['[Content_Types].xml', `${CAB}<Types xmlns="${NS}package/2006/content-types">${BASE_TIPOS}<Override PartName="/xl/workbook.xml" ContentType="${tipo}spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}spreadsheetml.styles+xml"/>${hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}spreadsheetml.worksheet+xml"/>${img ? `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="${tipo}drawing+xml"/>` : ''}`).join('')}</Types>`],
    ['_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${CAB}<workbook xmlns="${NS}spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${hojas.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', rels([...hojas.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml']])],
    ['xl/styles.xml', estilos()]
  ];
  hojas.forEach(([, hoja], i) => {
    archivos.push([`xl/worksheets/sheet${i + 1}.xml`, hoja.xml(pie, !!img)]);
    if (img) archivos.push([`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, rels([['drawing', `../drawings/drawing${i + 1}.xml`]])],
      [`xl/drawings/drawing${i + 1}.xml`, dibujo], [`xl/drawings/_rels/drawing${i + 1}.xml.rels`, rels([['image', '../media/escudo.jpeg']])]);
  });
  if (img) archivos.push(['xl/media/escudo.jpeg', bytesImg(img)]);
  return comprimido(archivos);
}
