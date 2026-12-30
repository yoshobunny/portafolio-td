'use strict';
const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

/* En teléfono se muestran menos épicas de entrada, para no bajar tanto. */
const POR = matchMedia('(max-width:560px)').matches ? 6 : 25;
let D, REAL, s = { fy: null, q: '', l: '', p: '', st: '', txt: '', cur: 'MXN', tab: 1, ver: POR, guia: false };

/* ---------- Entrada ---------- */
async function descifrar(clave) {
  const r = await fetch('datos.json', { cache: 'no-store' });
  if (!r.ok) throw new Error('red');
  const c = await r.json();
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(clave), 'PBKDF2', false, ['deriveKey']);
  const llave = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(c.sal), iterations: c.it },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let plano;
  try { plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(c.iv) }, llave, bytes(c.datos)); }
  catch { throw new Error('clave'); }
  return JSON.parse(new TextDecoder().decode(plano));
}

$('entrada').addEventListener('submit', async ev => {
  ev.preventDefault();
  $('abrir').disabled = true;
  $('aviso').textContent = '';
  try {
    REAL = await descifrar($('clave').value.trim());
    $('clave').value = '';
    iniciar();
  } catch (e) {
    $('aviso').textContent = e.message === 'clave' ? 'La contraseña no es correcta.' : 'No se pudieron cargar los datos. Intenta de nuevo en unos minutos.';
    $('clave').select();
  }
  $('abrir').disabled = false;
});

/* ---------- Cálculos ---------- */
const hoy = new Date();
const HOY = [hoy.getFullYear(), String(hoy.getMonth() + 1).padStart(2, '0'), String(hoy.getDate()).padStart(2, '0')].join('-');
const FY = (hoy.getMonth() >= 7 ? hoy.getFullYear() + 1 : hoy.getFullYear()) % 100;
const QHOY = Math.floor(((hoy.getMonth() + 5) % 12) / 3) + 1;
const QS = [['Q1', 'Ago a Oct'], ['Q2', 'Nov a Ene'], ['Q3', 'Feb a Abr'], ['Q4', 'May a Jul']];

/* Suma solo lo capturado. Si nadie ha capturado nada regresa null, que se muestra como N/D. */
const suma = (l, k) => { const v = l.map(e => e[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const dinero = (x, d = 2) => {
  const usd = s.cur === 'USD';
  if (x == null || (usd && !(D.metas.tipo_cambio > 0))) return 'N/D';
  const v = (usd ? x / D.metas.tipo_cambio : x) / 1e6;
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + (usd ? ' MDD' : ' MDP');
};
const num = x => x == null ? 'N/D' : x.toLocaleString('en-US', { maximumFractionDigits: 0 });
const abierta = e => e.cat !== 'done' && e.cat !== 'cancel';
const vencida = e => abierta(e) && e.end && e.end < HOY;
/* Por liberar: lo proyectado de las épicas abiertas, menos lo que ya liberaron. */
const porLiberar = l => { const v = l.filter(e => e.proy != null); return v.length ? v.filter(abierta).reduce((t, e) => t + Math.max(0, e.proy - (e.lib || 0)), 0) : null; };
/* -1 si el trimestre ya pasó, 0 si es el actual, 1 si falta. */
const momento = i => Math.sign((s.fy - FY) * 4 + (i + 1 - QHOY));

/* ---------- Pantalla ---------- */
const gris = t => t === 'N/D' ? '<span class="gris">N/D</span>' : t;
const plata = (x, d) => gris(dinero(x, d));
/* Sirve para quitar el botón del ejemplo cuando Jira ya trae montos. El tablero no cambia de campos: lo que falta dice N/D. */
const conDinero = l => l.some(e => ['plan', 'eje', 'proy', 'lib'].some(k => e[k] != null));
const opciones = (l, sel) => l.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(t)}</option>`).join('');

/* ---------- Ejemplo lleno ----------
   Cifras inventadas para enseñar cómo se ve el tablero con montos. Usa los productos reales.
   El botón desaparece solo en cuanto Jira trae el primer monto. */
function ejemplo() {
  /* plan, ejercido, proyectado, liberado (millones), horas, flex (millones); cuatro épicas por trimestre */
  const M = [[5, 4.8, 14, 14, 12000, 0], [3, 3, 9, 9, 8000, 0], [2.5, 2.4, 6, 6.5, 5000, 0], [2, 1.9, 5, 5, 4500, 0],
    [4.5, 4.4, 13, 12.5, 15000, 0], [3.5, 3.4, 10, 10.5, 9000, 0], [4, 1.5, 11, 0, 0, 1], [3, 1, 8, 0, 0, .5],
    [6, 0, 20, 0, 0, 2.5], [4, 0, 12, 0, 0, 2], [3.5, 0, 11, 0, 0, 1.5], [3, 0, 9, 0, 0, 1],
    [4.5, 0, 16, 0, 0, 1], [4, 0, 15, 0, 0, 1], [3.5, 0, 12, 0, 0, .5], [3, 0, 10, 0, 0, .5]];
  const fines = ['-09-30', '-12-11', '-03-26', '-06-25'], P = REAL.productos;
  const epicas = M.map(([plan, eje, proy, lib, hrs, flex], i) => {
    const t = Math.floor(i / 4), m = Math.sign(t + 1 - QHOY), p = P[i * 4 % P.length];
    const cat = m < 0 || (m === 0 && i % 4 < 2) ? 'done' : m === 0 ? 'indeterminate' : 'new', x = v => v * 1e6;
    const ya = cat === 'done', va = cat === 'indeterminate';
    return { k: 'EJEMPLO-' + (i + 1), n: 'Épica de ejemplo ' + (i + 1), p: p.p, l: p.l, q: 'Q' + (t + 1), fy: FY, cat,
      st: ya ? 'Terminada' : va ? 'En curso' : 'Por hacer', end: (1999 + FY + (t > 1 || (va && t) ? 1 : 0)) + (va ? ['-10-31', '-01-31', '-04-30', '-07-31'][t] : fines[t]),
      tipo: i % 2 ? 'OPEX' : 'CAPEX', fin: m < 0, plan: x(plan), proy: x(proy), eje: ya ? x(eje || plan) : va ? x(eje || plan / 3) : 0,
      lib: ya ? x(lib || proy) : 0, hrs: ya ? hrs || plan * 2500 : 0, flex: x(flex) };
  });
  return { ejemplo: true, act: REAL.act, jira: '', productos: P, sinAcceso: [], epicas, metas: { cumplimiento: 92, admitidos: 10000, tipo_cambio: 18 } };
}

/* Cambia entre lo que hay en Jira y el ejemplo, sin perder línea, producto ni periodo. */
function usar(v) {
  D = v === 'ejemplo' ? ejemplo() : REAL;
  $('franja').hidden = !D.ejemplo;
  $('vista').hidden = conDinero(REAL.epicas);
  document.querySelectorAll('#vista button').forEach(b => b.setAttribute('aria-pressed', (b.dataset.v === 'ejemplo') === !!D.ejemplo));
  Object.assign(s, { fy: FY, st: '', txt: '', ver: POR });
  pintar();
}

function iniciar() {
  document.title = 'Portafolio Transformación Digital';
  $('puerta').hidden = true;
  $('tablero').hidden = false;
  usar('jira');
}

function pintarFiltros() {
  const anios = [...new Set([FY, ...D.epicas.map(e => e.fy).filter(x => x != null)])].sort((a, b) => a - b);
  $('anio').innerHTML = opciones(anios.map(a => [a, `FY${a} (${1999 + a} a ${2000 + a})`]), s.fy);
  $('periodo').innerHTML = opciones([['', 'Año completo'], ...QS.map(([q, m]) => [q, `${q} (${m})`])], s.q);
  const lineas = [...new Set(D.productos.map(p => p.l))];
  $('linea').innerHTML = opciones([['', `Todas las líneas (${lineas.length})`], ...lineas.map(l => [l, l])], s.l);
  const prods = D.productos.filter(p => !s.l || p.l === s.l), de = l => prods.filter(p => p.l === l).map(p => [p.p, p.p]);
  $('producto').innerHTML = opciones([['', `Todos los productos (${prods.length})`]], s.p)
    + (s.l ? opciones(de(s.l), s.p) : lineas.map(l => `<optgroup label="${esc(l)}">${opciones(de(l), s.p)}</optgroup>`).join(''));
  [['anio', s.fy !== FY], ['periodo', s.q], ['linea', s.l], ['producto', s.p]].forEach(([id, a]) => $(id).classList.toggle('activo', !!a));
  $('limpiar').disabled = s.fy === FY && !s.q && !s.l && !s.p;
}

function pintar() {
  const base = D.epicas.filter(e => (!s.l || e.l === s.l) && (!s.p || e.p === s.p));
  const anio = base.filter(e => e.fy === s.fy), vista = anio.filter(e => !s.q || e.q === s.q);
  const plan = suma(vista, 'plan'), eje = suma(vista, 'eje'), lib = suma(vista, 'lib'), pl = porLiberar(vista), M = D.metas;

  pintarFiltros();
  $('guia').hidden = !s.guia;
  $('guiaBoton').textContent = 'Guía Narrativa SM: ' + (s.guia ? 'ON' : 'OFF');
  $('guiaBoton').setAttribute('aria-pressed', s.guia);
  document.querySelectorAll('#moneda button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === s.cur));

  /* Portada */
  const cuenta = c => vista.filter(e => e.cat === c).length, tarde = vista.filter(vencida).length;
  const max = Math.max(plan || 0, eje || 0, lib || 0, pl || 0);
  const riel = (t, v, c) => `<div><span>${t}</span><span class="riel">${v ? `<i style="width:${100 * v / max}%;background:${c}"></i>` : ''}</span><b>${dinero(v, 1)}</b></div>`;
  const [cifra, unidad = ''] = dinero(lib).split(' ');
  $('portada').innerHTML = `<div><h2>Valor de negocio liberado</h2><div class="cifra">${cifra}<small>${unidad}</small></div>
      <p><b>ROI ${eje && lib != null ? (lib / eje).toFixed(1) + 'x' : 'N/D'}</b><br>Ejercido: ${dinero(eje)} de ${dinero(plan)} planeados${plan && eje != null ? ` (${Math.round(100 * eje / plan)}%)` : ''}</p></div>
      <div class="escala">${riel('Planeado', plan, 'var(--bandaS)')}${riel('Ejercido', eje, '#a9c3ff')}${riel('Liberado', lib, 'var(--menta)')}${riel('Por liberar', pl, '#5fa98d')}</div>`;

  /* Trimestres */
  const partido = x => { const [a, b = ''] = dinero(x, 1).split(' '); return `${gris(a)}<small>${b || '&nbsp;'}</small>`; };
  const mes = hoy.toLocaleDateString('es-MX', { month: 'long' });
  $('trimestres').innerHTML = QS.map(([q, meses], i) => {
    const l = anio.filter(e => e.q === q), m = momento(i), n = c => l.filter(e => e.cat === c).length, ok = l.length && l.every(e => e.fin);
    const [sello, c] = m < 0 ? [ok ? 'Cerrado y auditado' : 'Cerrado', 'pasado'] : m === 0 ? ['En curso', 'hoy']
      : [q === 'Q3' ? 'Ventana Flex Capacity' : q === 'Q4' ? 'Cierre de año operativo' : 'Por iniciar', 'futuro'];
    const nota = m < 0 ? (ok ? 'Beneficios auditados con Finanzas' : 'Auditoría con Finanzas: N/D') : m === 0 ? 'Corte operativo a ' + mes
      : q === 'Q3' ? 'Planeación y refuerzo de especialistas' : q === 'Q4' ? 'Captura total de ROI anual' : 'Planeación del trimestre';
    const datos = [[m < 0 ? 'Inversión ejercida' : 'Inversión planeada', partido(suma(l, m < 0 ? 'eje' : 'plan'))], [m > 0 ? 'Valor proyectado' : 'Valor liberado', partido(suma(l, m > 0 ? 'proy' : 'lib'))]];
    return `<button class="q ${c}" data-q="${q}" aria-pressed="${s.q === q}"><span class="t"><b>${q}</b><span>${meses}</span><em>${sello}</em></span>
      <dl>${datos.map(([t, v], k) => `<div><dt>${t}</dt><dd${k ? ' class="v"' : ''}>${v}</dd></div>`).join('')}</dl>
      <span class="p"><b>${nota}</b><span class="avance"><i style="width:${l.length ? 100 * n('done') / l.length : 0}%"></i></span>${l.length ? `${n('done')} de ${l.length} épicas terminadas` : 'Sin épicas registradas'}</span></button>`;
  }).join('');
  const sinQ = base.filter(e => e.fy == null).length;
  $('sinQ').textContent = sinQ ? `${sinQ} ${sinQ === 1 ? 'épica no tiene' : 'épicas no tienen'} trimestre ni fecha fin en Jira, así que no ${sinQ === 1 ? 'aparece' : 'aparecen'} en ningún año.` : '';

  /* Indicadores */
  $('indicadores').innerHTML = [
    ['Cumplimiento de metas', M.cumplimiento != null ? M.cumplimiento + '%' : 'N/D', `${num(M.admitidos)} admitidos YTD, ${D.productos.length} productos`],
    ['Eficiencia operativa liberada', suma(vista, 'hrs') == null ? 'N/D' : num(suma(vista, 'hrs')) + ' hrs', 'Automatización, FinOps y Autogestión'],
    ['Flex Capacity', plata(suma(vista, 'flex'), 1), 'Refuerzo de especialistas'],
    ['Épicas en esta vista', num(vista.length), (tarde ? `<span class="rojo">${tarde} ${tarde === 1 ? 'vencida' : 'vencidas'}</span>, ` : '') + `${cuenta('done')} terminadas`],
  ].map(([t, v, n]) => `<div class="kpi"><b>${t}</b><strong>${gris(v)}</strong><small>${n}</small></div>`).join('');

  $('pestanas').innerHTML = ['Inversión y metas por Q', 'Épicas y valor entregado', 'Flex Capacity']
    .map((t, i) => `<button data-tab="${i + 1}" aria-pressed="${s.tab === i + 1}">${t}</button>`).join('');
  $('contenido').innerHTML = [verTrimestres, verEpicas, verFlex][s.tab - 1](anio, vista);
  if (s.tab === 2) filas(vista);

  $('pie').textContent = D.ejemplo ? 'Ejemplo con cifras inventadas, no son datos de Jira.' : 'Actualizado: ' + new Date(D.act).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' })
    + (s.cur === 'USD' ? ` · Tipo de cambio: ${D.metas.tipo_cambio ? D.metas.tipo_cambio + ' pesos por dólar' : 'N/D'}` : '')
    + (D.sinAcceso.length ? ` · Sin acceso en Jira a: ${D.sinAcceso.join(', ')}` : '');
}

const barra = (t, v, max, color, d = 1) => `<div class="barra"><span>${t}<strong>${plata(v, d)}</strong></span><div><i style="width:${max ? 100 * (v || 0) / max : 0}%;background:var(--${color})"></i></div></div>`;

function verTrimestres(anio) {
  const g = QS.filter(([q]) => !s.q || q === s.q).map(([q, m]) => {
    const l = anio.filter(e => e.q === q);
    return [q, m, [['Planeado', suma(l, 'plan'), 'soft'], ['Ejercido', suma(l, 'eje'), 'blue'], ['Liberado', suma(l, 'lib'), 'green'], ['Por liberar', porLiberar(l), 'mint']]];
  });
  const max = Math.max(...g.flatMap(x => x[2].map(y => y[1] || 0)));
  return `<div class="barras4">${g.map(([q, m, b]) => `<div class="barras"><h3>${q}, ${m}</h3>${b.map(([t, v, c]) => barra(t, v, max, c)).join('')}</div>`).join('')}</div>`;
}

function verFlex(_, vista) {
  const l = vista.filter(e => e.flex > 0).sort((a, b) => b.flex - a.flex);
  if (!l.length) return `<div class="barras angosto">${barra('Flex Capacity en esta vista', suma(vista, 'flex'), 0, 'violet')}</div>`;
  return `<div class="barras angosto">${l.map(e => barra(esc(`${e.n} (${e.p}, ${e.q})`), e.flex, l[0].flex, 'violet')).join('')}</div>`;
}

const ESTADOS = [['', 'Todas', () => true], ['new', 'Por hacer', e => e.cat === 'new'], ['indeterminate', 'En curso', e => e.cat === 'indeterminate'],
  ['done', 'Terminadas', e => e.cat === 'done'], ['late', 'Vencidas', vencida]];

function verEpicas(_, vista) {
  return `<div class="estados">${ESTADOS.map(([k, t, f]) => `<button data-st="${k}" aria-pressed="${s.st === k}">${k ? `<i class="punto ${k}"></i>` : ''}${t}<span>${vista.filter(f).length}</span></button>`).join('')}
    <input id="buscar" type="search" placeholder="Buscar épica o clave" aria-label="Buscar épica o clave" value="${esc(s.txt)}"></div>
    <div class="tabla"><table><thead><tr><th>Épica</th><th>Producto</th><th>Estado</th><th>Tipo</th><th class="n">Planeado</th><th class="n">Ejercido</th><th class="n">Liberado</th><th class="n">Horas</th></tr></thead><tbody id="filas"></tbody></table></div>
    <p id="vacio" class="gris" hidden style="padding:20px 0">No hay épicas con estos filtros.</p><button id="mas" class="mas">Ver más</button>`;
}

function filas(vista) {
  const t = s.txt.trim().toLowerCase(), f = ESTADOS.find(x => x[0] === s.st)[2];
  const l = vista.filter(e => f(e) && (!t || (e.k + ' ' + e.n).toLowerCase().includes(t)))
    .sort((a, b) => (a.q || '').localeCompare(b.q || '') || a.k.localeCompare(b.k, 'es', { numeric: true }));
  const td = (t, v) => `<td class="n m" data-l="${t}">${v}</td>`;
  let q = null;
  $('filas').innerHTML = l.slice(0, s.ver).map(e => {
    let grupo = '';
    if (e.q !== q) {
      q = e.q;
      const g = l.filter(x => x.q === q), sub = (t, k, c = '') => `<td class="n${c}" data-l="${t}">${plata(suma(g, k), 1)}</td>`;
      grupo = `<tr class="grupo"><th scope="rowgroup">${q}, ${(QS.find(x => x[0] === q) || [])[1]}</th><td class="x">${g.length} ${g.length === 1 ? 'épica' : 'épicas'}</td><td class="x"></td><td class="x"></td>${sub('Planeado', 'plan')}${sub('Ejercido', 'eje', ' o')}${sub('Liberado', 'lib')}<td class="n x">${gris(num(suma(g, 'hrs')))}</td></tr>`;
    }
    return grupo + `<tr><th scope="row">${D.ejemplo ? esc(e.n) : `<a href="${esc(D.jira)}/browse/${encodeURIComponent(e.k)}" target="_blank" rel="noopener noreferrer">${esc(e.n)}</a>`}<small>${esc(e.k)}</small></th>
      <td class="d p2">${esc(e.p)}</td><td class="e"><span class="st ${vencida(e) ? 'rojo' : { done: 'verde', indeterminate: 'azul', new: 'ambar' }[e.cat] || 'gris'}">${vencida(e) ? 'Vencida' : esc(e.st)}</span></td>
      <td class="d tp">${gris(esc(e.tipo || 'N/D'))}</td>${td('Planeado', plata(e.plan))}${td('Ejercido', plata(e.eje))}${td('Liberado', plata(e.lib))}${td('Horas', gris(num(e.hrs)))}</tr>`;
  }).join('');
  $('vacio').hidden = l.length > 0;
  $('mas').hidden = l.length <= s.ver;
}

/* ---------- Clics ---------- */
const cambiar = o => { Object.assign(s, o); pintar(); };
$('anio').addEventListener('change', e => cambiar({ fy: +e.target.value, q: '', ver: POR }));
$('periodo').addEventListener('change', e => cambiar({ q: e.target.value, ver: POR }));
$('linea').addEventListener('change', e => cambiar({ l: e.target.value, p: '', ver: POR }));
$('producto').addEventListener('change', e => cambiar({ p: e.target.value, ver: POR }));
$('limpiar').addEventListener('click', () => { cambiar({ fy: FY, q: '', l: '', p: '', ver: POR }); $('anio').focus(); });
$('guiaBoton').addEventListener('click', () => cambiar({ guia: !s.guia }));
$('modo').addEventListener('click', () => document.documentElement.classList.toggle('oscuro'));
$('guionBoton').addEventListener('click', e => {
  const abrir = $('guion').hidden;
  $('guion').hidden = !abrir;
  e.target.setAttribute('aria-expanded', abrir);
  e.target.textContent = abrir ? 'Ocultar Script' : 'Ver Script de 5 Minutos';
});
$('tablero').addEventListener('click', ev => {
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  let sel;
  if (d.q) { sel = `[data-q="${d.q}"]`; cambiar({ q: s.q === d.q ? '' : d.q, ver: POR }); }
  else if (d.v) { usar(d.v); $('vista').querySelector(`[data-v="${d.v}"]`).focus({ preventScroll: true }); }
  else if (d.m) cambiar({ cur: d.m });
  else if (d.tab) { sel = `.pestanas [data-tab="${d.tab}"]`; cambiar({ tab: +d.tab }); }
  else if (d.st != null) { sel = `[data-st="${d.st}"]`; cambiar({ st: d.st, ver: POR }); }
  else if (b.id === 'mas') { s.ver += POR; refrescar(); }
  if (sel) document.querySelector(sel)?.focus({ preventScroll: true });
});
const refrescar = () => filas(D.epicas.filter(e => (!s.l || e.l === s.l) && (!s.p || e.p === s.p) && e.fy === s.fy && (!s.q || e.q === s.q)));
$('tablero').addEventListener('input', ev => { if (ev.target.id === 'buscar') { s.txt = ev.target.value; s.ver = POR; refrescar(); } });
