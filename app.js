// Mapa de las acciones del S&P 500: cada rectángulo es una acción, su área es
// proporcional al volumen negociado en dólares (acciones × precio) y el color
// indica el % de cambio del día. Disposición "squarified treemap" (Bruls et al.)
// para que las piezas sean lo más cuadradas posible.
'use strict';

const cvs = document.getElementById('c');
const ctx = cvs.getContext('2d');
const tip = document.getElementById('tip');
const $ = (id) => document.getElementById(id);

let data = null;          // { date, generated, stocks: [...] }
let rects = [];           // acciones dibujadas: { s, x, y, w, h }
let headers = [];         // cabeceras de sector: { sec, x, y, w, h }
let hover = null, pinned = null, zoom = null, query = '';
let W = 0, H = 0, dpr = 1;

// ---------- formato
const nf1 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
function money(v) {
  if (v >= 1e12) return '$' + nf2.format(v / 1e12) + ' billones';
  if (v >= 1e9) return '$' + nf1.format(v / 1e9) + ' mil M';
  if (v >= 1e6) return '$' + nf0.format(v / 1e6) + ' M';
  return '$' + nf0.format(v);
}
function short(v) {   // para las etiquetas dentro de los rectángulos
  if (v >= 1e9) return '$' + nf1.format(v / 1e9) + ' mil M';
  return '$' + nf0.format(v / 1e6) + ' M';
}
const pct = (c) => (c > 0 ? '+' : '') + nf2.format(c) + '%';

// ---------- color por % de cambio (rojo - gris - verde)
const STOPS = [[-3, [246, 53, 56]], [-2, [191, 64, 69]], [-1, [139, 68, 78]], [0, [65, 69, 84]],
  [1, [53, 118, 78]], [2, [47, 158, 79]], [3, [48, 204, 90]]];
function color(ch) {
  const c = Math.max(-3, Math.min(3, ch));
  for (let i = 1; i < STOPS.length; i++) {
    if (c <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], k = (c - a) / (b - a);
      return `rgb(${ca.map((v, j) => Math.round(v + (cb[j] - v) * k)).join(',')})`;
    }
  }
  return 'rgb(48,204,90)';
}

// ---------- squarified treemap
// items: [{ val, ... }] ordenados de mayor a menor. Devuelve [{ item, x, y, w, h }].
function squarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, it) => s + it.val, 0);
  if (total <= 0 || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total;
  const areas = items.map((it) => it.val * scale);
  let i = 0;
  while (i < items.length) {
    const side = Math.min(w, h);
    // ampliar la fila mientras no empeore la peor proporción
    let j = i, sum = 0, min = Infinity, max = 0, best = Infinity;
    while (j < items.length) {
      const a = areas[j];
      const s2 = sum + a, mn = Math.min(min, a), mx = Math.max(max, a);
      const worst = Math.max((side * side * mx) / (s2 * s2), (s2 * s2) / (side * side * mn));
      if (worst > best) break;
      best = worst; sum = s2; min = mn; max = mx; j++;
    }
    // colocar la fila i..j-1 a lo largo del lado corto
    const thick = sum / side;
    let off = 0;
    for (let k = i; k < j; k++) {
      const len = areas[k] / thick;
      if (w >= h) out.push({ item: items[k], x, y: y + off, w: thick, h: len });
      else out.push({ item: items[k], x: x + off, y, w: len, h: thick });
      off += len;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i = j;
  }
  return out;
}

// ---------- disposición
function layout() {
  rects = []; headers = [];
  const stocks = data.stocks.filter((s) => !zoom || s.sec === zoom);
  const grouped = $('group').checked || zoom;
  if (!grouped) {
    for (const r of squarify(stocks.map((s) => ({ val: s.dv, s })), 0, 0, W, H)) rects.push({ s: r.item.s, x: r.x, y: r.y, w: r.w, h: r.h });
    return;
  }
  const bySec = new Map();
  for (const s of stocks) { if (!bySec.has(s.sec)) bySec.set(s.sec, []); bySec.get(s.sec).push(s); }
  const secs = [...bySec].map(([sec, list]) => ({ sec, list, val: list.reduce((a, s) => a + s.dv, 0) })).sort((a, b) => b.val - a.val);
  for (const r of squarify(secs, 0, 0, W, H)) {
    const g = 2;  // separación entre sectores
    const x = r.x + g / 2, y = r.y + g / 2, w = r.w - g, h = r.h - g;
    const hh = h > 40 && w > 50 ? Math.min(18, Math.max(13, h * 0.06)) : 0;
    headers.push({ sec: r.item.sec, val: r.item.val, x, y, w, h: hh, fullH: h });
    for (const q of squarify(r.item.list.map((s) => ({ val: s.dv, s })), x, y + hh, w, h - hh)) {
      rects.push({ s: q.item.s, x: q.x, y: q.y, w: q.w, h: q.h });
    }
  }
}

// ---------- dibujo
function fitText(text, maxW, size, weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  const w = ctx.measureText(text).width;
  return w > maxW ? size * maxW / w : size;
}
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0e1116';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const q = query.toUpperCase();
  for (const r of rects) {
    const s = r.s;
    ctx.fillStyle = color(s.ch);
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = '#0e1116'; ctx.lineWidth = 0.6;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    // etiquetas: ticker; si cabe, también volumen y % de cambio
    const pad = 3, mw = r.w - pad * 2;
    if (mw < 10 || r.h < 9) continue;
    let fs = Math.min(r.h * 0.34, 42);
    fs = fitText(s.s, mw, fs);
    if (fs < 7) continue;
    const lines = r.h > fs * 3.2 && fs >= 10;
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.fillText(s.s, r.x + r.w / 2, r.y + r.h / 2 - (lines ? fs * 0.55 : 0));
    if (lines) {
      const fs2 = fitText(short(s.dv) + ' · ' + pct(s.ch), mw, fs * 0.42, 500);
      if (fs2 >= 7) {
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.font = `500 ${fs2}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        ctx.fillText(short(s.dv) + ' · ' + pct(s.ch), r.x + r.w / 2, r.y + r.h / 2 + fs * 0.62);
      }
    }
  }
  // cabeceras de sector
  ctx.textAlign = 'left';
  for (const h of headers) {
    if (!h.h) continue;
    ctx.fillStyle = '#1b202b';
    ctx.fillRect(h.x, h.y, h.w, h.h);
    const label = `${h.sec.toUpperCase()}  ${money(h.val)}`;
    const fs = fitText(label, h.w - 8, h.h * 0.66, 650);
    ctx.fillStyle = '#c9cfdb';
    ctx.font = `650 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
    ctx.fillText(label, h.x + 4, h.y + h.h / 2 + 0.5);
  }
  // resaltados: búsqueda y elemento bajo el cursor
  const mark = (r, col, lw) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(r.x + lw / 2, r.y + lw / 2, r.w - lw, r.h - lw); };
  if (q) for (const r of rects) if (r.s.s.startsWith(q)) mark(r, '#ffd84a', 2.5);
  const cur = pinned || hover;
  if (cur) mark(cur, '#fff', 2);
}

// ---------- tooltip
function showTip(r, cx, cy) {
  const s = r.s;
  const tot = data.stocks.reduce((a, x) => a + x.dv, 0);
  const rank = data.stocks.indexOf(s) + 1;
  tip.innerHTML = `<div class="t">${s.s} <span style="color:${s.ch >= 0 ? '#4ade80' : '#f87171'};font-size:14px">${pct(s.ch)}</span></div>
    <div class="n">${s.n}</div>
    <div class="r"><span>Sector</span><span>${s.sec}</span></div>
    <div class="r"><span>Industria</span><span style="text-align:right">${s.ind}</span></div>
    <div class="r"><span>Cierre</span><span>$${nf2.format(s.p)}</span></div>
    <div class="r"><span>Acciones negociadas</span><span>${nf0.format(s.v)}</span></div>
    <div class="r"><span><b style="color:#e6e8ee">Volumen en $</b></span><span><b>${money(s.dv)}</b></span></div>
    <div class="r"><span>Puesto</span><span>${rank} de ${data.stocks.length} · ${nf2.format((s.dv / tot) * 100)}%</span></div>`;
  tip.style.display = 'block';
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  let x = cx + 14, y = cy + 14;
  if (x + tw > innerWidth - 6) x = cx - tw - 14;
  if (y + th > innerHeight - 6) y = cy - th - 14;
  tip.style.left = Math.max(6, x) + 'px'; tip.style.top = Math.max(6, y) + 'px';
}
const hideTip = () => { tip.style.display = 'none'; };
function hit(px, py) {
  for (const h of headers) if (h.h && px >= h.x && px < h.x + h.w && py >= h.y && py < h.y + h.h) return { header: h };
  for (const r of rects) if (px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) return { rect: r };
  return null;
}
const pos = (e) => { const b = cvs.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };

cvs.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  const h = hit(...pos(e));
  const r = h && h.rect;
  cvs.style.cursor = h && h.header ? 'zoom-in' : 'default';
  if (r !== hover) { hover = r; draw(); }
  if (r && !pinned) showTip(r, e.clientX, e.clientY); else if (!pinned) hideTip();
});
cvs.addEventListener('pointerleave', () => { hover = null; if (!pinned) hideTip(); draw(); });
cvs.addEventListener('click', (e) => {
  const h = hit(...pos(e));
  if (h && h.header && !zoom) { setZoom(h.header.sec); return; }
  if (h && h.rect) {
    if (e.pointerType === 'mouse' || (pinned && pinned === h.rect)) {
      // en PC el clic sobre una acción amplía su sector; en móvil, segundo toque
      if (!zoom) { setZoom(h.rect.s.sec); return; }
    }
    pinned = h.rect; showTip(h.rect, e.clientX, e.clientY);
  } else { pinned = null; hideTip(); }
  draw();
});
function setZoom(sec) {
  zoom = sec; pinned = null; hover = null; hideTip();
  $('back').style.display = sec ? '' : 'none';
  $('group').parentElement.style.display = sec ? 'none' : '';
  layout(); draw(); updateInfo();
}
$('back').addEventListener('click', () => setZoom(null));
$('group').addEventListener('change', () => { layout(); draw(); });
$('q').addEventListener('input', (e) => {
  query = e.target.value.trim();
  const m = query && rects.find((r) => r.s.s === query.toUpperCase());
  if (m) {
    const b = cvs.getBoundingClientRect();
    pinned = m; showTip(m, b.left + m.x + m.w / 2, b.top + m.y + m.h / 2);
  } else if (!query) { pinned = null; hideTip(); }
  draw();
});
addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (zoom) setZoom(null); pinned = null; hideTip(); draw(); } });

function resize() {
  const b = $('wrap').getBoundingClientRect();
  dpr = Math.min(devicePixelRatio || 1, 3);
  W = b.width; H = b.height;
  cvs.width = Math.round(W * dpr); cvs.height = Math.round(H * dpr);
  if (data) { layout(); draw(); }
}
addEventListener('resize', resize);

function updateInfo() {
  const list = data.stocks.filter((s) => !zoom || s.sec === zoom);
  const tot = list.reduce((a, s) => a + s.dv, 0);
  const d = new Date(data.date + 'T12:00:00Z').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('info').innerHTML = `${zoom ? `<b>${zoom}</b> · ` : ''}${d} · <b>${list.length}</b> acciones · total <b>${money(tot)}</b>`;
}

// ---------- arranque
(async () => {
  const res = await fetch('data/sp500.json', { cache: 'no-cache' });
  data = await res.json();
  $('legend').innerHTML = [-3, -2, -1, 0, 1, 2, 3].map((c) => `<span style="background:${color(c)}">${c > 0 ? '+' : ''}${c}%</span>`).join('');
  $('src').innerHTML = `Datos: Yahoo Finance y Wikipedia · actualizado ${data.generated.replace('T', ' ').replace('Z', ' UTC')} · <a href="https://github.com/alexitous/sp500-volumen">código</a>`;
  updateInfo();
  resize();
  window.treemap = { data, rects: () => rects, headers: () => headers, setZoom };
})();
