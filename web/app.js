'use strict';
const $ = id => document.getElementById(id);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

let D, s = { fy: null, q: '', l: '', p: '', st: '', txt: '', cur: 'MXN', tab: 1, ver: 25, guia: true };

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
    D = await descifrar($('clave').value.trim());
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

/* Suma solo lo capturado. Si nadie ha capturado nada regresa null, que se muestra como Pendiente. */
const suma = (l, k) => { const v = l.map(e => e[k]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const dinero = (x, d = 2) => {
  if (x == null) return 'Pendiente';
  const usd = s.cur === 'USD', v = (usd ? x / D.metas.tipo_cambio : x) / 1e6;
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + (usd ? ' MDD' : ' MDP');
};
const num = x => x == null ? 'Pendiente' : x.toLocaleString('en-US', { maximumFractionDigits: 0 });
const abierta = e => e.cat !== 'done' && e.cat !== 'cancel';
const vencida = e => abierta(e) && e.end && e.end < HOY;
/* Por liberar: lo proyectado de las épicas abiertas, menos lo que ya liberaron. */
const porLiberar = l => { const v = l.filter(e => e.proy != null); return v.length ? v.filter(abierta).reduce((t, e) => t + Math.max(0, e.proy - (e.lib || 0)), 0) : null; };
/* -1 si el trimestre ya pasó, 0 si es el actual, 1 si falta. */
const momento = i => Math.sign((s.fy - FY) * 4 + (i + 1 - QHOY));

/* ---------- Pantalla ---------- */
const PEND = '<span class="pend">Pendiente</span>';
const plata = (x, d) => x == null ? PEND : dinero(x, d);
const opciones = (l, sel) => l.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(t)}</option>`).join('');

function iniciar() {
  s = { ...s, fy: FY, q: '', l: '', p: '', st: '', txt: '', ver: 25 };
  $('moneda').hidden = !(D.metas.tipo_cambio > 0);
  if ($('moneda').hidden) s.cur = 'MXN';
  document.title = 'Portafolio Transformación Digital';
  $('puerta').hidden = true;
  $('tablero').hidden = false;
  pintar();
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

/* Cuántas épicas de la vista ya tienen cada campo. Las canceladas no cuentan. */
const DE_CAMPO = { trim: 'trim', tipo: 'tipo', plan: 'plan', eje: 'eje', proy: 'proy', lib: 'lib', hrs: 'hrs', flex: 'flex', fin: 'fin' };
const captura = l => { const v = l.filter(e => e.cat !== 'cancel'); return { total: v.length, campos: D.campos.map(c => ({ ...c, hay: v.filter(e => e[DE_CAMPO[c.k]] != null).length })) }; };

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
  const [cifra, unidad] = dinero(lib).split(' ');
  const max = Math.max(plan || 0, eje || 0, lib || 0, pl || 0);
  const riel = (t, v, c) => `<div><span>${t}</span><span class="riel${v == null ? ' vacio' : ''}">${v == null ? '' : v ? `<i style="width:${100 * v / max}%;background:${c}"></i>` : ''}</span><b>${v == null ? 'Pendiente' : dinero(v, 1)}</b></div>`;
  $('portada').innerHTML = `<div><h2>Valor de negocio liberado</h2>
    <div class="cifra${lib == null ? ' vacia' : ''}">${lib == null ? 'Pendiente' : `${cifra}<small>${unidad}</small>`}</div>
    <p>${lib == null ? 'Aparecerá cuando los PO capturen el <b>Valor liberado MXN</b> en sus épicas de Jira.'
      : eje ? `<b>ROI ${(lib / eje).toFixed(1)}x</b> sobre ${dinero(eje)} ejercidos${plan ? `, el ${Math.round(100 * eje / plan)}% de lo planeado` : ''}.` : 'El ROI aparecerá cuando se capture la inversión ejercida.'}</p></div>
    <div class="escala">${riel('Planeado', plan, 'var(--bandaS)')}${riel('Ejercido', eje, '#a9c3ff')}${riel('Liberado', lib, 'var(--menta)')}${riel('Por liberar', pl, '#5fa98d')}</div>`;

  /* Aviso de captura */
  const cap = captura(vista), sinCrear = D.campos.filter(c => !c.creado).length;
  const listas = vista.filter(e => e.cat !== 'cancel' && e.plan != null && e.proy != null).length;
  $('falta').hidden = !cap.total || (!sinCrear && listas === cap.total);
  $('falta').innerHTML = `<div class="ancho"><span>${sinCrear ? `<b>Faltan ${sinCrear} de ${D.campos.length} campos por crear en Jira.</b> Mientras tanto, los montos dicen Pendiente.`
    : `<b>${listas} de ${cap.total} épicas ya tienen inversión planeada y valor proyectado.</b> Los totales solo suman lo capturado.`}</span><button data-tab="4">Ver qué falta</button></div>`;

  /* Trimestres */
  $('trimestres').innerHTML = QS.map(([q, meses], i) => {
    const l = anio.filter(e => e.q === q), m = momento(i), hechas = l.filter(e => e.cat === 'done').length, ok = l.filter(e => e.fin).length;
    const [sello, c] = m < 0 ? [l.length && ok === l.length ? 'Cerrado y auditado' : 'Cerrado', 'pasado'] : m === 0 ? ['En curso', 'hoy']
      : [q === 'Q3' ? 'Ventana Flex Capacity' : q === 'Q4' ? 'Cierre de año operativo' : 'Por iniciar', ''];
    return `<button class="q" data-q="${q}" aria-pressed="${s.q === q}"><span class="t"><b>${q}</b><span>${meses}</span></span><span class="sello ${c}">${sello}</span>
      <dl><div><dt>${m < 0 ? 'Inversión ejercida' : 'Inversión planeada'}</dt><dd>${plata(suma(l, m < 0 ? 'eje' : 'plan'), 1)}</dd></div>
      <div><dt>${m > 0 ? 'Valor proyectado' : 'Valor liberado'}</dt><dd class="v">${plata(suma(l, m > 0 ? 'proy' : 'lib'), 1)}</dd></div></dl>
      <span class="p"><span class="avance"><i style="width:${l.length ? 100 * hechas / l.length : 0}%"></i></span>${l.length ? `${hechas} de ${l.length} épicas terminadas` : 'Sin épicas registradas'}</span></button>`;
  }).join('');
  const sinQ = base.filter(e => e.fy == null).length;
  $('sinQ').textContent = sinQ ? `${sinQ} ${sinQ === 1 ? 'épica no tiene' : 'épicas no tienen'} trimestre ni fecha fin en Jira, así que no ${sinQ === 1 ? 'aparece' : 'aparecen'} en ningún año.` : '';

  /* Indicadores */
  const hrs = suma(vista, 'hrs'), tarde = vista.filter(vencida).length;
  $('indicadores').innerHTML = [
    ['Cumplimiento de metas', M.cumplimiento == null ? PEND : M.cumplimiento + '%', M.admitidos == null ? 'Dato anual, no viene de Jira' : num(M.admitidos) + ' admitidos YTD. Dato anual de todos los productos'],
    ['Eficiencia operativa liberada', hrs == null ? PEND : num(hrs) + ' hrs', 'Automatización, FinOps y Autogestión'],
    ['Flex Capacity', plata(suma(vista, 'flex'), 1), 'Refuerzo de especialistas'],
    ['Épicas en esta vista', num(vista.length), tarde ? `<span class="rojo">${tarde} ${tarde === 1 ? 'vencida' : 'vencidas'}</span>, ${vista.filter(e => e.cat === 'done').length} terminadas` : `${vista.filter(e => e.cat === 'done').length} terminadas, ninguna vencida`],
  ].map(([t, v, n]) => `<div class="kpi"><b>${t}</b><strong>${v}</strong><small>${n}</small></div>`).join('');

  $('pestanas').innerHTML = ['Inversión y metas por Q', 'Épicas y valor entregado', 'Flex Capacity', 'Captura en Jira']
    .map((t, i) => `<button data-tab="${i + 1}" aria-pressed="${s.tab === i + 1}">${t}</button>`).join('');
  $('contenido').innerHTML = [verTrimestres, verEpicas, verFlex, verCaptura][s.tab - 1](anio, vista);
  if (s.tab === 2) filas(vista);

  $('pie').textContent = 'Actualizado: ' + new Date(D.act).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' })
    + (s.cur === 'USD' ? ` · Tipo de cambio: ${D.metas.tipo_cambio} pesos por dólar` : '')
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
  if (!l.length) return '<p class="gris">Todavía no hay Flex Capacity capturado en esta vista. Los PO lo llenan en el campo Flex Capacity MXN de cada épica.</p>';
  return `<div class="barras angosto">${l.map(e => barra(esc(`${e.n} (${e.p}, ${e.q})`), e.flex, l[0].flex, 'violet')).join('')}</div>`;
}

function verCaptura(_, vista) {
  const c = captura(vista);
  return `<div class="captura"><p>Avance de captura de las ${c.total} épicas de esta vista. Usa los filtros para ver qué le falta a cada producto.</p>${c.campos.map(x => `<div class="campo"><b>${esc(x.n)}</b>
    <span class="avance"><i style="width:${c.total ? 100 * x.hay / c.total : 0}%"></i></span><span>${x.creado ? `${x.hay} de ${c.total} épicas` : '<span class="pend">Falta crearlo en Jira</span>'}</span></div>`).join('')}</div>`;
}

const ESTADOS = [['', 'Todas', () => true], ['new', 'Por hacer', e => e.cat === 'new'], ['indeterminate', 'En curso', e => e.cat === 'indeterminate'],
  ['done', 'Terminadas', e => e.cat === 'done'], ['late', 'Vencidas', vencida], ['sin', 'Sin montos', e => e.cat !== 'cancel' && e.plan == null]];

function verEpicas(_, vista) {
  return `<div class="estados">${ESTADOS.map(([k, t, f]) => `<button data-st="${k}" aria-pressed="${s.st === k}">${t}<span>${vista.filter(f).length}</span></button>`).join('')}
    <input id="buscar" type="search" placeholder="Buscar épica o clave" aria-label="Buscar épica o clave" value="${esc(s.txt)}"></div>
    <div class="tabla"><table><thead><tr><th>Épica</th><th>Producto</th><th>Q</th><th>Estado</th><th>Tipo</th><th class="n">Planeado</th><th class="n">Ejercido</th><th class="n">Liberado</th><th class="n">Horas</th></tr></thead><tbody id="filas"></tbody></table></div>
    <p id="vacio" class="gris" hidden style="padding:20px 0">No hay épicas con estos filtros.</p><button id="mas" class="mas">Ver más</button>`;
}

function filas(vista) {
  const t = s.txt.trim().toLowerCase(), f = ESTADOS.find(x => x[0] === s.st)[2];
  const l = vista.filter(e => f(e) && (!t || (e.k + ' ' + e.n).toLowerCase().includes(t)))
    .sort((a, b) => (a.q || '').localeCompare(b.q || '') || a.k.localeCompare(b.k, 'es', { numeric: true }));
  const v = x => plata(x);
  $('filas').innerHTML = l.slice(0, s.ver).map(e => `<tr><th scope="row"><a href="${esc(D.jira)}/browse/${encodeURIComponent(e.k)}" target="_blank" rel="noopener noreferrer">${esc(e.n)}</a><small>${esc(e.k)}</small></th>
    <td>${esc(e.p)}</td><td>${e.q || ''}</td><td><span class="st ${vencida(e) ? 'rojo' : { done: 'verde', indeterminate: 'azul' }[e.cat] || 'gris'}">${esc(e.st)}${vencida(e) ? ', vencida' : ''}</span></td><td>${e.tipo ? esc(e.tipo) : PEND}</td>
    <td class="n">${v(e.plan)}</td><td class="n">${v(e.eje)}</td><td class="n">${v(e.lib)}</td><td class="n">${e.hrs == null ? PEND : num(e.hrs)}</td></tr>`).join('');
  $('vacio').hidden = l.length > 0;
  $('mas').hidden = l.length <= s.ver;
}

/* ---------- Clics ---------- */
const cambiar = o => { Object.assign(s, o); pintar(); };
$('anio').addEventListener('change', e => cambiar({ fy: +e.target.value, q: '', ver: 25 }));
$('periodo').addEventListener('change', e => cambiar({ q: e.target.value, ver: 25 }));
$('linea').addEventListener('change', e => cambiar({ l: e.target.value, p: '', ver: 25 }));
$('producto').addEventListener('change', e => cambiar({ p: e.target.value, ver: 25 }));
$('limpiar').addEventListener('click', () => { cambiar({ fy: FY, q: '', l: '', p: '', ver: 25 }); $('anio').focus(); });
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
  if (d.q) { sel = `[data-q="${d.q}"]`; cambiar({ q: s.q === d.q ? '' : d.q, ver: 25 }); }
  else if (d.m) cambiar({ cur: d.m });
  else if (d.tab) { sel = `.pestanas [data-tab="${d.tab}"]`; const lejos = b.closest('.falta'); cambiar({ tab: +d.tab }); if (lejos) $('pestanas').scrollIntoView(); }
  else if (d.st != null) { sel = `[data-st="${d.st}"]`; cambiar({ st: d.st, ver: 25 }); }
  else if (b.id === 'mas') { s.ver += 25; refrescar(); }
  if (sel) document.querySelector(sel)?.focus({ preventScroll: true });
});
const refrescar = () => filas(D.epicas.filter(e => (!s.l || e.l === s.l) && (!s.p || e.p === s.p) && e.fy === s.fy && (!s.q || e.q === s.q)));
$('tablero').addEventListener('input', ev => { if (ev.target.id === 'buscar') { s.txt = ev.target.value; s.ver = 25; refrescar(); } });
