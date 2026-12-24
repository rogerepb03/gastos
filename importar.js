/* Importador de cartolas: Excel (.xls/.xlsx), CSV, PDF (con o sin clave) o texto pegado desde la web del banco.
   Convierte cada fila en {fecha, desc, monto, cuota, abono}. No sube nada: solo lee el archivo en el teléfono. */
(function (global) {
  const LIBS = {
    xlsx: 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',
    pdf: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    pdfWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'
  };
  // huella SRI: si el CDN entrega un archivo alterado, el navegador no lo ejecuta
  const SRI = {
    [LIBS.xlsx]: 'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT',
    [LIBS.pdf]: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e'
  };
  const cargado = {};
  function cargarScript(url) {
    if (cargado[url]) return cargado[url];
    return cargado[url] = new Promise((ok, mal) => {
      const s = document.createElement('script'); s.src = url; s.onload = ok;
      if (SRI[url]) { s.integrity = SRI[url]; s.crossOrigin = 'anonymous'; }
      s.onerror = () => { delete cargado[url]; mal(new Error('Sin internet para abrir este tipo de archivo')); };
      document.head.append(s);
    });
  }
  const norm = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const pad = n => String(n).padStart(2, '0');
  const MES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };

  // ---------- fechas ----------
  function armarFecha(d, m, y, hoy) {
    d = +d; m = +m;
    if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null;
    if (y == null || y === '') { y = hoy.getFullYear(); if (new Date(y, m - 1, d) > new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + 1)) y--; }
    else { y = +y; if (y < 100) y += 2000; }
    if (y < 2000 || y > 2100) return null;
    if (new Date(y, m - 1, d).getDate() !== d) return null;   // 29/02 en año no bisiesto, 31/04…
    return y + '-' + pad(m) + '-' + pad(d);
  }
  const RE_F1 = /(?:^|[^\d\/])(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{4}|\d{2}))?(?![\d\/])/;
  const RE_F2 = /(?:^|[^\da-z])(\d{1,2})[\s\-\/.]*(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)[a-z]*\.?(?:[\s\-\/.]*(\d{4}|\d{2})(?!\d))?/;
  const RE_F3 = /(?:^|[^\d])(20\d{2})-(\d{2})-(\d{2})(?!\d)/;
  function buscarFecha(txt, hoy) {
    const t = norm(txt);
    let m = RE_F3.exec(t); if (m) { const f = armarFecha(m[3], m[2], m[1], hoy); if (f) return { f, txt: m[0] }; }
    m = RE_F1.exec(t); if (m) { const f = armarFecha(m[1], m[2], m[3], hoy); if (f) return { f, txt: m[0] }; }
    m = RE_F2.exec(t); if (m) { const f = armarFecha(m[1], MES[m[2]], m[3], hoy); if (f) return { f, txt: m[0] }; }
    return null;
  }

  // ---------- montos ----------
  function aNumero(s) {
    if (typeof s === 'number') return s;
    let t = String(s).replace(/\s/g, '').replace(/\$/g, '').replace(/clp/i, '');
    let neg = /^-|-$|^\(.*\)$/.test(t); t = t.replace(/[()\-]/g, '');
    if (!/^[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');      // 12.345 / 12.345,00
    else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, ''); // 12,345.00
    else if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
    else if (/^\d+\.\d{1,2}$/.test(t)) { /* ya es decimal */ }
    else if (!/^\d+$/.test(t)) return null;
    const v = Number(t); return neg ? -v : v;
  }
  const esCuota = s => /^\s*\d{1,2}\s*\/\s*\d{1,2}\s*$/.test(String(s)) || /^\s*\d{1,2}\s+de\s+\d{1,2}\s*$/i.test(String(s));

  // ---------- filas ----------
  const OMITIR = /\b(pago(s)?( de)? (tarjeta|tc|total|minimo|recibido|pesos|dolares)|pago pac|pago en linea|abono|reverso|saldo|cupo|total|subtotal|facturado|monto (a|total|cancelado)|periodo|vencimiento|resumen|tasa|cae|nro|numero de tarjeta)\b/;
  const ENCABEZADO = /\b(fecha|descripcion|detalle|monto|movimiento|operacion|cargo)\b/;

  function leerFila(celdas, hoy) {
    celdas = celdas.map(c => (c instanceof Date) ? c : (typeof c === 'number' ? c : String(c == null ? '' : c).trim())).filter(c => c !== '');
    if (!celdas.length) return null;
    const linea = celdas.map(c => c instanceof Date ? '' : String(c)).join(' ');
    // fecha
    let fecha = null, iF = -1;
    for (let i = 0; i < celdas.length && !fecha; i++) {
      const c = celdas[i];
      if (c instanceof Date && !isNaN(c)) { fecha = c.getFullYear() + '-' + pad(c.getMonth() + 1) + '-' + pad(c.getDate()); iF = i; }
      else if (typeof c === 'string' && !esCuota(c)) { const b = buscarFecha(c, hoy); if (b) { fecha = b.f; iF = i; } }
    }
    if (!fecha) return null;
    if (ENCABEZADO.test(norm(linea)) && !/\d{3}/.test(linea.replace(/(?<![\d.,])\d{1,2}[\/\-.]\d{1,2}([\/\-.]\d{2,4})?(?![\d.,])/g, ''))) return null;
    // monto: primera celda numérica después de la fecha
    let monto = null, cuota = '';
    const textos = [];
    for (let i = 0; i < celdas.length; i++) {
      const c = celdas[i];
      if (i === iF) { if (typeof c === 'string') { const b = buscarFecha(c, hoy); const resto = c.replace(new RegExp(b ? b.txt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '$^', 'i'), ' ').trim(); if (resto) textos.push(resto); } continue; }
      if (c instanceof Date) continue;
      if (esCuota(c)) { const q = String(c).replace(/\s+de\s+/i, '/').replace(/\s/g, ''); if (!cuota && !/\/0+$/.test(q)) cuota = q; continue; }
      const v = aNumero(c);
      if (v != null) { if (monto == null && i > iF && Math.abs(v) >= 50 && Math.abs(v) < 1e8 && !(typeof c === 'string' && /^\d{9,}$/.test(c))) monto = v; continue; }
      if (/\*{2,}\d{3,4}\s*$/.test(String(c))) continue;   // "Titular********7971" (Banco de Chile)
      textos.push(String(c));
    }
    if (/^0*1\/0*1$/.test(cuota)) cuota = '';   // "01/01" = compra al contado
    // una sola celda (texto pegado sin columnas o PDF): buscar dentro de la línea
    let desc = textos.sort((a, b) => b.length - a.length)[0] || '';
    if (monto == null) {
      const b = buscarFecha(linea, hoy);
      let resto = b ? linea.replace(new RegExp(b.txt.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ') : linea;
      const mc = resto.match(/\b\d{1,2}\s*\/\s*\d{1,2}\b/); if (mc) { cuota = mc[0].replace(/\s/g, ''); resto = resto.replace(mc[0], ' '); }
      const fmt = [...resto.matchAll(/(-\s*)?\$\s*-?\s*\d[\d.,]*|(-\s*)?\b\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\b/g)];
      let elegido = fmt[0];
      if (!elegido) { const pl = [...resto.matchAll(/(-\s*)?\b\d{3,8}\b/g)]; elegido = pl[pl.length - 1]; }
      if (!elegido) return null;
      monto = aNumero(elegido[0]);
      desc = resto.slice(0, elegido.index).replace(/\$|\b\d{5,}\b/g, ' ').replace(/\s+/g, ' ').trim() || resto.replace(elegido[0], ' ').replace(/\s+/g, ' ').trim();
    }
    if (monto == null || !Math.abs(monto)) return null;
    desc = desc.replace(/\b\d{6,}\b/g, ' ').replace(/[*#]+/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/\s+\d{1,2}-\d{1,2}\s+cuotas?$/i, '').replace(/\s+compras?$/i, '').replace(/COMPRAS$/, '').trim();   // "LG 8-12 CUOTA", "ENEL COMPRAS" (Itaú), "FARMACIACOMPRAS" (Banco de Chile)
    if (!desc || OMITIR.test(norm(desc))) return null;
    if (desc === desc.toUpperCase()) desc = desc.toLowerCase().replace(/(^|\s)\S/g, s => s.toUpperCase());
    return { fecha, desc: desc.slice(0, 80), monto: Math.round(Math.abs(monto)), abono: monto < 0, cuota };
  }

  // ---------- lectores ----------
  async function filasExcel(buf) {
    await cargarScript(LIBS.xlsx);
    const wb = XLSX.read(buf, { type: 'array', cellDates: true });
    const filas = [];
    wb.SheetNames.forEach(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }).forEach(r => filas.push(r)));
    return filas;
  }
  async function filasPdf(buf, pedirClave) {
    await cargarScript(LIBS.pdf);
    pdfjsLib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
    const tarea = pdfjsLib.getDocument({ data: buf, isEvalSupported: false });   // evita que un PDF malicioso ejecute código (CVE-2024-4367)
    tarea.onPassword = (dar, motivo) => {
      const c = pedirClave(motivo === 2 ? 'Clave incorrecta. Prueba otra vez:' : 'La cartola tiene clave (suele ser tu RUT sin dígito verificador):');
      if (c == null) tarea.destroy(); else dar(c);
    };
    const doc = await tarea.promise, filas = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const items = (await (await doc.getPage(p)).getTextContent()).items.filter(i => i.str.trim());
      const lineas = [];
      items.forEach(i => {
        const y = i.transform[5], x = i.transform[4];
        let l = lineas.find(l => Math.abs(l.y - y) < 3); if (!l) lineas.push(l = { y, it: [] });
        l.it.push({ x, w: i.width, s: i.str });
      });
      lineas.sort((a, b) => b.y - a.y).forEach(l => {
        l.it.sort((a, b) => a.x - b.x);
        const celdas = []; let fin = -1e9;
        l.it.forEach(i => { if (celdas.length && i.x - fin < 6) celdas[celdas.length - 1] += (i.x - fin > 1.5 ? ' ' : '') + i.s; else celdas.push(i.s); fin = i.x + i.w; });
        filas.push(celdas);
      });
    }
    return filas;
  }
  function partirCsv(l, sep) {   // respeta comillas: "1.200,50" no se parte
    const out = []; let c = '', q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (ch === '"') { if (q && l[i + 1] === '"') { c += '"'; i++; } else q = !q; }
      else if (ch === sep && !q) { out.push(c); c = ''; } else c += ch;
    }
    out.push(c); return out;
  }
  const filasTexto = txt => String(txt).split(/\r?\n/).map(l => l.includes('\t') ? l.split('\t') : (l.includes(';') ? l.split(';') : l.split(/\s{2,}/)));

  async function leer({ archivo, texto, pedirClave, hoy }) {
    hoy = hoy || new Date();
    let filas = [];
    if (archivo) {
      if (archivo.size > 15e6) throw new Error('El archivo pesa más de 15 MB; una cartola no debería pesar tanto');
      const buf = new Uint8Array(await archivo.arrayBuffer());
      const nombre = norm(archivo.name);
      const esPdf = /\.pdf$/.test(nombre) || (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46);
      if (esPdf) filas = await filasPdf(buf, pedirClave || (m => prompt(m)));
      else if (/\.(txt)$/.test(nombre)) filas = filasTexto(new TextDecoder().decode(buf));
      else if (/\.csv$/.test(nombre)) {   // CSV: acepta UTF-8 o Latin-1 (Excel en español) y separador ; o ,
        let t = new TextDecoder('utf-8').decode(buf);
        if (t.includes('�')) t = new TextDecoder('windows-1252').decode(buf);
        filas = t.replace(/^﻿/, '').split(/\r?\n/).map(l => partirCsv(l, (l.match(/;/g) || []).length > (l.match(/,/g) || []).length ? ';' : (l.includes('\t') ? '\t' : ',')));
      }
      else filas = await filasExcel(buf);
    }
    if (texto && texto.trim()) filas = filas.concat(filasTexto(texto));
    const out = [];
    filas.forEach(f => { const r = leerFila(Array.isArray(f) ? f : [f], hoy); if (r) out.push(r); });
    return out;
  }

  // ---------- cruce con lo ya anotado ----------
  // Mismo día + mismo monto = posible duplicado. Cada gasto anotado tapa UN solo movimiento:
  // si hiciste dos compras iguales y anotaste una, la otra se agrega igual.
  // Una cuota (2/12 en adelante) repite fecha y monto todos los meses: solo es la misma si cuenta en el mismo mes.
  function cruzar(filas, existentes, tarjeta, periodo) {
    const libres = existentes.slice();
    filas.forEach(f => {
      f.dup = null;
      if (f.abono) return;
      const nCuota = parseInt(f.cuota, 10) || 0;
      const sirve = x => x.fecha === f.fecha && x.monto === f.monto &&
        (nCuota < 2 || (x.mes || x.fecha.slice(0, 7)) === (periodo || f.fecha.slice(0, 7)));
      let i = libres.findIndex(x => sirve(x) && x.tarjeta === tarjeta);
      if (i < 0) i = libres.findIndex(sirve);
      if (i >= 0) f.dup = libres.splice(i, 1)[0];
    });
    return filas;
  }

  global.Cartola = { leer, cruzar, leerFila, aNumero, buscarFecha };
})(typeof window !== 'undefined' ? window : globalThis);
