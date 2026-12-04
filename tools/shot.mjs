// Prueba: sirve la carpeta, abre Chromium headless, comprueba el treemap y guarda capturas en shots/.
// Uso: node tools/shot.mjs [url]
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve('.');
const REMOTE = process.argv.find((a) => a.startsWith('http'));
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const srv = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith(path.sep)) f = path.join(f, 'index.html');
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d);
  });
}).listen(8780);
const URL0 = REMOTE || 'http://localhost:8780/';
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox'],
});
let failed = 0;
const errors = [];
const check = (name, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++; };

const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction('window.treemap', null, { timeout: 30000 });

let s = await page.evaluate(() => {
  const r = treemap.rects(), d = treemap.data;
  return { n: r.length, stocks: d.stocks.length, date: d.date, secs: treemap.headers().length };
});
check('una pieza por acción', s.n === s.stocks && s.n > 480, `${s.n} piezas, ${s.secs} sectores, día ${s.date}`);
await page.screenshot({ path: path.join(OUT, '0_sectores.png') });

// sin agrupar: el área debe ser exactamente proporcional al volumen en $
await page.click('#group');
s = await page.evaluate(() => {
  const r = treemap.rects();
  const k = r.map((q) => (q.w * q.h) / q.s.dv);
  const mean = k.reduce((a, b) => a + b, 0) / k.length;
  const dev = Math.max(...k.map((v) => Math.abs(v / mean - 1)));
  const asp = r.map((q) => Math.max(q.w / q.h, q.h / q.w)).sort((a, b) => a - b);
  return { dev, medAsp: asp[asp.length >> 1] };
});
check('área ∝ volumen en $', s.dev < 1e-6, `desviación máx ${s.dev.toExponential(1)}, proporción mediana ${s.medAsp.toFixed(2)}:1`);
await page.screenshot({ path: path.join(OUT, '1_sin_agrupar.png') });
await page.click('#group');

// tooltip al pasar el ratón sobre la mayor
const big = await page.evaluate(() => { const r = treemap.rects()[0]; const b = document.getElementById('c').getBoundingClientRect(); return [b.left + r.x + r.w / 2, b.top + r.y + r.h / 2, r.s.s]; });
await page.mouse.move(big[0], big[1]);
const tipTxt = await page.textContent('#tip');
check('tooltip', tipTxt.includes(big[2]) && tipTxt.includes('Volumen en $'), big[2]);
await page.screenshot({ path: path.join(OUT, '2_tooltip.png') });

// ampliar un sector
await page.evaluate(() => treemap.setZoom('Finanzas'));
s = await page.evaluate(() => treemap.rects().every((r) => r.s.sec === 'Finanzas') && treemap.rects().length);
check('zoom a sector', s > 30, `${s} acciones`);
await page.mouse.move(5, 5);
await page.screenshot({ path: path.join(OUT, '3_finanzas.png') });

// búsqueda
await page.evaluate(() => treemap.setZoom(null));
await page.fill('#q', 'KO');
check('búsqueda', (await page.textContent('#tip')).includes('Coca-Cola'));

// móvil
const m = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
m.on('pageerror', (e) => errors.push(String(e)));
await m.goto(URL0, { waitUntil: 'load' });
await m.waitForFunction('window.treemap');
await m.screenshot({ path: path.join(OUT, '4_movil.png') });

check('sin errores', errors.length === 0, errors.join(' | '));
await browser.close(); srv.close();
process.exit(failed ? 1 : 0);
