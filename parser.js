/* Lector de frases de gasto (texto o voz) → {monto, categoria, tarjeta, fecha, desc, palabra}
   Ejemplos: "super lider 25 mil con la roja", "uber 4.500 itau", "ayer farmacia veinte lucas",
             "bencina copec $35.000", "almuerzo 12k", "netflix 9990", "un palo arriendo" */
(function (global) {
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // --- números en palabras → dígitos ("veinticinco mil" → "25000") ---
  const U = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
    diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
    veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
    veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
    setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300,
    trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600,
    seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
    media: 0.5, medio: 0.5 };
  const MULT = { mil: 1000, millon: 1e6, millones: 1e6 };
  const AMBIGUAS = { once: 1, un: 1, una: 1, uno: 1, media: 1, medio: 1 }; // solo son número si siguen más números
  function palabrasANumeros(t) {
    const tk = t.split(/\s+/), out = [];
    for (let i = 0; i < tk.length; i++) {
      if (!(tk[i] in U) && !(tk[i] in MULT)) { out.push(tk[i]); continue; }
      let j = i, total = 0, grupo = 0, visto = false;
      while (j < tk.length) {
        const w = tk[j];
        if (w in U) { grupo += U[w]; visto = true; }
        else if (w in MULT) { total += (grupo || 1) * MULT[w]; grupo = 0; visto = true; }
        else if (w === 'y' && visto && j + 1 < tk.length && (tk[j + 1] in U)) { /* "treinta y cinco" */ }
        else break;
        j++;
      }
      const run = tk.slice(i, j);
      const sigue = tk[j] || '';
      const unidad = /^(lucas?|palos?|k|mil|pesos?|millon(es)?)$/.test(sigue);
      if (run.length === 1 && AMBIGUAS[run[0]] && !unidad) { out.push(tk[i]); continue; }
      out.push(String(total + grupo)); i = j - 1;
    }
    return out.join(' ');
  }

  // --- monto ---
  const UNIDAD = { mil: 1000, k: 1000, luca: 1000, lucas: 1000, palo: 1e6, palos: 1e6, millon: 1e6, millones: 1e6 };
  const RE_NUM = /\$?\s*(\d{1,3}(?:[.,]\d{3})+(?![\d])|\d+(?:[.,]\d{1,2})?|\d+)\s*(mil|k|lucas?|palos?|millon(?:es)?)?(?![a-z\d])/g;
  function leerMonto(t) {
    let mejor = null;
    for (const m of t.matchAll(RE_NUM)) {
      const despues = t.slice(m.index + m[0].length, m.index + m[0].length + 8);
      if (/^\s*cuotas?/.test(despues)) continue;               // "3 cuotas" no es monto
      let s = m[1], v;
      if (/^\d{1,3}([.,]\d{3})+$/.test(s)) v = Number(s.replace(/[.,]/g, ''));  // 25.000 / 25,000
      else v = Number(s.replace(',', '.'));                                   // 1,5 / 12
      const u = m[2] ? UNIDAD[m[2]] : 1;
      v = v * u;
      if (!m[2] && v < 100) v *= 1000;                       // "itau 40" → 40.000 (en Chile no hay gastos < $100)
      v = Math.round(v);
      const cand = { v, ini: m.index, fin: m.index + m[0].length, unidad: !!m[2] };
      if (!mejor || (cand.unidad && !mejor.unidad) || (cand.unidad === mejor.unidad && cand.v > mejor.v)) mejor = cand;
    }
    return mejor;
  }

  // --- coincidencias por palabra completa ---
  const claves = s => String(s || '').split(',').map(x => norm(x).trim()).filter(x => x.length > 1);
  const tiene = (txt, kw) => (' ' + txt + ' ').includes(' ' + kw + ' ') || (' ' + txt + ' ').includes(' ' + kw + 's ') || (' ' + txt + ' ').includes(' ' + kw + 'es ');
  const GENERICAS = new Set(['tarjeta', 'banco', 'de', 'del', 'la', 'el', 'credito', 'debito', 'cuenta', 'visa', 'mastercard']);

  function elegir(txt, lista, extra) {
    let mejor = null, pts = 0, empate = false;
    for (const it of lista) {
      const kws = claves(it.claves).concat(extra ? extra(it) : []);
      let p = 0;
      for (const k of kws) if (tiene(txt, k)) p += k.length;   // palabras más largas pesan más ("aguas andinas" > "agua")
      if (p > pts) { pts = p; mejor = it.nombre; empate = false; } else if (p && p === pts) empate = true;
    }
    return empate ? null : mejor;
  }

  // palabras que no describen el gasto
  const RELLENO = new Set(('gaste gastamos pague pagamos compre compramos fue fueron en de del con la el los las un una unos unas por para pesos peso ' +
    'tarjeta credito debito y mi me hoy ayer anteayer antes cuotas cuota mil k luca lucas palo palos millon millones total ' +
    'que se lo al a o es son le les').split(' '));

  function parse(texto, cfg, hoy) {
    hoy = hoy || new Date();
    const original = String(texto || '').trim();
    let t = norm(original).replace(/[^a-z0-9$.,ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
    t = palabrasANumeros(t);
    // fecha
    const f = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    if (/\b(anteayer|antes de ayer|antier)\b/.test(t)) f.setDate(f.getDate() - 2);
    else if (/\bayer\b/.test(t)) f.setDate(f.getDate() - 1);
    const fecha = f.getFullYear() + '-' + String(f.getMonth() + 1).padStart(2, '0') + '-' + String(f.getDate()).padStart(2, '0');

    const m = leerMonto(t);
    const sinMonto = m ? (t.slice(0, m.ini) + ' ' + t.slice(m.fin)).replace(/\s+/g, ' ').trim() : t;
    const txt = sinMonto.replace(/[$.,]/g, ' ').replace(/\s+/g, ' ').trim();

    const tarjetas = (cfg && cfg.tarjetas) || [], categorias = (cfg && cfg.categorias) || [];
    const tarjeta = elegir(txt, tarjetas, it => norm(it.nombre).split(/\s+/).filter(w => w.length > 2 && !GENERICAS.has(w)));
    const categoria = elegir(txt, categorias, it => [norm(it.nombre)]) || 'Otros';

    // descripción: quita relleno y palabras de la tarjeta
    const deTarjeta = new Set();
    tarjetas.forEach(it => { if (it.nombre === tarjeta) claves(it.claves).concat(norm(it.nombre).split(/\s+/)).forEach(w => w.split(' ').forEach(x => deTarjeta.add(x))); });
    const palabras = txt.split(' ').filter(w => w && !RELLENO.has(w) && !deTarjeta.has(w) && !/^\d+$/.test(w));
    const desc = palabras.join(' ');
    return {
      monto: m ? m.v : 0, fecha, tarjeta, categoria, original,
      desc: desc ? desc.charAt(0).toUpperCase() + desc.slice(1) : '',
      palabra: palabras.find(w => w.length >= 3) || ''        // para "aprender" si corriges la categoría
    };
  }

  global.GastoParser = { parse, norm };
  if (typeof module !== 'undefined') module.exports = global.GastoParser;
})(typeof window !== 'undefined' ? window : globalThis);
