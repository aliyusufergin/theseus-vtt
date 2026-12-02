// One performance check for the whole table (Done means 8): the server, the network path and the
// browser, compared with the numbers saved in bench/baseline.json.
//
//   npm run bench                 measure and compare; exits 1 if something got clearly slower
//   npm run bench -- --save       measure and save as the new baseline
//   npm run bench -- --no-browser skip the frame-rate part (needs Playwright's Chromium)
//
// Numbers depend on the machine: a baseline saved on another machine is shown but not judged.
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { WebSocket } from 'ws';
import { Table } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { Assets } from '../src/core/assets.ts';
import { readExtension } from '../src/server/extensions.ts';
import { startServer } from '../src/server/server.ts';
import type { User } from '../src/core/types.ts';

const args = process.argv.slice(2);
const BASELINE = 'bench/baseline.json';

// What is measured. `floor`: a difference smaller than this is noise whatever the ratio.
interface Metric { label: string; unit: 'ms' | 'KB' | 'adet'; floor: number }
const METRICS: Record<string, Metric> = {
  mapLoad: { label: 'Harita yükleme (8000 px)', unit: 'ms', floor: 150 },
  fogReveal: { label: 'Sis açma (1500 px alan)', unit: 'ms', floor: 30 },
  move: { label: 'Token hareketi, sunucuda', unit: 'ms', floor: 0.1 },
  moveLate: { label: 'Token hareketi, 2 saat sonra', unit: 'ms', floor: 0.1 },
  view: { label: 'Oyuncunun tüm görünümü, 2 saat sonra', unit: 'ms', floor: 0.5 },
  viewSize: { label: 'Bağlanınca gönderilen, 2 saat sonra', unit: 'KB', floor: 20 },
  tileAllowed: { label: 'Görsel izni', unit: 'ms', floor: 0.05 },
  restart: { label: 'Yeniden başlatma, 2 saat sonra', unit: 'ms', floor: 30 },
  reach: { label: 'İşlemin 5 oyuncuya ulaşması (medyan)', unit: 'ms', floor: 3 },
  reachP95: { label: 'İşlemin 5 oyuncuya ulaşması (p95)', unit: 'ms', floor: 5 },
  frameGm: { label: 'Sürükleme, dizüstü: p95 kare', unit: 'ms', floor: 6 },
  framePhone: { label: 'Sürükleme, telefon (CPU 4×): p95 kare', unit: 'ms', floor: 8 },
  phoneTiles: { label: 'Telefonun indirdiği karo (bütün harita)', unit: 'adet', floor: 4 }, // each is ~1 MB of memory once decoded
};
const RATIO = 1.3; // slower by more than 30% (and more than the floor) is a regression
const out: Record<string, number> = {};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const say = (s: string) => process.stderr.write(s + '\n');
// Each run writes a few hundred MB of map tiles; never leave them behind.
const temps: string[] = [];
const temp = (prefix: string) => { const d = mkdtempSync(join(tmpdir(), prefix)); temps.push(d); return d; };
process.on('exit', () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
process.on('SIGINT', () => process.exit(130)); // Ctrl-C too

async function mapImage(seed: number, size = 8000) {
  const n = 800, noise = Buffer.alloc(n * n * 3);
  for (let i = 0; i < noise.length; i++) noise[i] = ((i + seed) * 2654435761) >>> 24;
  return sharp(noise, { raw: { width: n, height: n, channels: 3 } }).resize(size, size, { kernel: 'nearest' }).jpeg({ quality: 85 }).toBuffer();
}

// ---- Server: a two-hour session on a real data folder (5 players, 400 rolls, 400 messages, 3000 moves).
async function server() {
  say('sunucu ölçülüyor…');
  const d = temp('bench-');
  const assets = new Assets(d);
  const sources = await Promise.all(['map', 'tokens', 'fog', 'dice', 'chat'].map(n => readExtension('extensions/' + n)));
  const open = async () => { const t = new Table(new Store(d), { assets }); for (const s of sources) await t.install(s); return t; };
  let t = await open();
  const gm: User = { id: 'gm', name: 'GM', role: 'gm' };
  const players: User[] = ['Ayşe', 'Bora', 'Cem', 'Deniz', 'Ece'].map((name, i) => ({ id: 'p-' + i, name, role: 'player' }));
  const run = async (u: User, ext: string, cmd: string, a: unknown) => { const r = await t.command(u, ext, cmd, a); if (!r.ok) throw new Error(`${ext}.${cmd}: ${r.error}`); };
  const timed = async (f: () => Promise<unknown>) => { const s = performance.now(); await f(); return performance.now() - s; };

  const loads: number[] = [];
  for (let i = 0; i < 3; i++) { const h = (assets.put(await mapImage(i)) as { hash: string }).hash; loads.push(await timed(() => run(gm, 'map', 'setMap', { asset: h }))); }
  out.mapLoad = median(loads);
  await run(gm, 'map', 'setGrid', { size: 100 });
  for (const p of players) await run(p, 'tokens', 'add', { name: p.name, x: 1200, y: 1200 });
  for (let i = 0; i < 45; i++) await run(gm, 'tokens', 'add', { name: 'Canavar ' + i, x: 300 + (i % 9) * 850, y: 2500 + Math.floor(i / 9) * 1000 });
  await run(gm, 'fog', 'enable', { on: true });
  const reveals: number[] = [];
  for (let i = 0; i < 5; i++) reveals.push(await timed(() => run(gm, 'fog', 'reveal', { x: 10 + i * 1510, y: 10, w: 1500, h: 1500 })));
  out.fogReveal = median(reveals);

  const ids = Object.keys(t.state.exts.tokens.tokens);
  const moves = async (n: number) => { const s = performance.now(); for (let i = 0; i < n; i++) await run(gm, 'tokens', 'move', { id: ids[i % ids.length], x: 1000 + (i % 50) * 20, y: 1000 }); return (performance.now() - s) / n; };
  out.move = median([await moves(200), await moves(200), await moves(200)]);

  for (let q = 0; q < 4; q++) {
    if (q === 2) { const h = (assets.put(await mapImage(9)) as { hash: string }).hash; await run(gm, 'map', 'setMap', { asset: h }); }
    for (let i = 0; i < 100; i++) await run(players[i % 5], 'dice', 'roll', { expr: '1d20+3', hidden: i % 7 === 0 });
    for (let i = 0; i < 100; i++) await run(players[i % 5], 'chat', 'say', { text: 'Bir mesaj, biraz uzunca olsun diye ' + i, ...(i % 6 === 0 ? { to: 'gm', toName: 'GM' } : {}) });
    for (let i = 0; i < 5; i++) await run(gm, 'fog', 'reveal', { x: 300 * i, y: 200 * q, w: 400, h: 400 });
    for (let i = 0; i < 750; i++) {
      const p = players[i % 5], own = ids.find(id => (t.state.exts.tokens.tokens[id].data as any).owner === p.id)!;
      await run(i % 3 ? p : gm, 'tokens', 'move', { id: i % 3 ? own : ids[i % ids.length], x: 1000 + (i % 40) * 25, y: 1000 + (i % 13) * 30 });
    }
  }
  out.moveLate = median([await moves(200), await moves(200), await moves(200)]);
  const views: number[] = [];
  for (let i = 0; i < 50; i++) t.projection(players[i % 5]); // warm up
  for (let i = 0; i < 300; i++) { const s = performance.now(); t.projection(players[i % 5]); views.push(performance.now() - s); }
  out.view = median(views);
  out.viewSize = JSON.stringify(t.projection(players[0])).length / 1024;
  const tile = Object.values(t.state.exts.map.tiles).map(r => (r.data as any).asset).find(a => t.seesAsset(players[0], a))!;
  const s = performance.now(); for (let i = 0; i < 200; i++) t.seesAsset(players[0], tile);
  out.tileAllowed = (performance.now() - s) / 200;
  t.close();
  const restarts: number[] = [];
  for (let i = 0; i < 3; i++) { const s = performance.now(); t = await open(); restarts.push(performance.now() - s); t.close(); }
  out.restart = median(restarts);
  say(`  kayıt: ${(statSync(join(d, 'log.jsonl')).size / 1024).toFixed(0)} KB`);
}

// ---- Network and browser: a served table (8000 px map, 50 tokens, fog, two hours of rolls and chat).
async function served() {
  say('ağ ölçülüyor…');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: temp('bench-srv-'), extDir: 'extensions', clientDir: 'dist/client' });
  const base = `http://127.0.0.1:${srv.port}/`;
  try {
    const gm: User = { id: 'gm', name: 'GM', role: 'gm' };
    const up = await (await fetch(base + 'asset', { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: await mapImage(0) })).json();
    await srv.table.command(gm, 'map', 'setMap', { asset: up.hash });
    await srv.table.command(gm, 'map', 'setGrid', { size: 100 });
    for (let i = 0; i < 45; i++) await srv.table.command(gm, 'tokens', 'add', { name: 'T' + i, x: 300 + (i % 7) * 1100, y: 300 + Math.floor(i / 7) * 1100, size: 100 });
    const joined = ['Ayşe', 'Bora', 'Cem', 'Deniz', 'Ece'].map(n => srv.ids.join(srv.ids.joinKey, n) as { user: User; token: string });
    for (const [i, p] of joined.entries()) await srv.table.command(p.user, 'tokens', 'add', { name: p.user.name, x: 3800 + i * 100, y: 4000, size: 100 });
    await srv.table.command(gm, 'fog', 'enable', { on: true });
    await srv.table.command(gm, 'fog', 'reveal', { x: 2000, y: 2000, w: 4000, h: 4000 });
    for (let i = 0; i < 400; i++) {
      await srv.table.command(joined[i % 5].user, 'dice', 'roll', { expr: '1d20+3' });
      await srv.table.command(joined[i % 5].user, 'chat', 'say', { text: 'Bir mesaj, biraz uzunca olsun diye ' + i });
    }

    // The GM moves a token everyone can see; how long until every player's socket has it.
    const connect = (hello: object) => new Promise<WebSocket>((res, rej) => {
      const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
      ws.on('open', () => ws.send(JSON.stringify(hello)));
      ws.once('message', () => res(ws)); ws.on('error', rej);
    });
    const gmWs = await connect({ t: 'hello', gmKey: srv.ids.gmKey });
    const pws = await Promise.all(joined.map(p => connect({ t: 'hello', token: p.token })));
    const id = Object.entries(srv.table.state.exts.tokens.tokens).find(([, r]) => (r.data as any).name === 'Bora')![0];
    const reach: number[] = [];
    for (let i = 0; i < 40; i++) {
      const got = pws.map(ws => new Promise<void>(res => { const f = (raw: unknown) => { const m = JSON.parse(String(raw)); if (m.t === 'delta' && JSON.stringify(m).includes(id)) { ws.off('message', f); res(); } }; ws.on('message', f); }));
      const s = performance.now();
      gmWs.send(JSON.stringify({ t: 'cmd', cid: 'b' + i, ext: 'tokens', name: 'move', args: { id, x: 4000 + i * 10, y: 4000 } }));
      await Promise.all(got);
      reach.push(performance.now() - s);
      await new Promise(r => setTimeout(r, 110)); // under the per-connection command limit
    }
    out.reach = median(reach); out.reachP95 = pct(reach, 0.95);
    for (const ws of [gmWs, ...pws]) ws.close();

    if (args.includes('--no-browser')) return;
    say('tarayıcı ölçülüyor…');
    let chromium, devices;
    try { ({ chromium, devices } = await import('playwright')); } catch { say('  playwright yok, tarayıcı ölçümü atlandı'); return; }
    let browser;
    try { browser = await chromium.launch(); } catch (e) { say(`  tarayıcı açılamadı, atlandı (${String((e as Error).message).split('\n')[0]})`); return; }
    try {
      const frames = async (page: import('playwright').Page, name: string, rate: number) => {
        await page.waitForSelector('#conn[data-ok="1"]');
        await page.waitForTimeout(4000); // tiles load
        if (rate > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
        const from = await page.evaluate(async n => {
          const m = await (window as any).theseus.use('map');
          const [, t] = Object.entries((window as any).theseus.state.tokens.tokens).find(([, t]: any) => t.name === n) as any;
          return m.toScreen(t.x, t.y);
        }, name);
        await page.evaluate(() => { (window as any).__frames = []; const loop = (t: number) => { (window as any).__frames.push(t); requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
        await page.mouse.move(from.x, from.y); await page.mouse.down();
        for (let i = 1; i <= 60; i++) await page.mouse.move(from.x + i * 3, from.y + i * 2);
        await page.mouse.up();
        const f: number[] = await page.evaluate(() => (window as any).__frames);
        return pct(f.slice(1).map((t, i) => t - f[i]), 0.95);
      };
      const gmPage = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
      await gmPage.goto(base + '#gm=' + srv.ids.gmKey);
      out.frameGm = await frames(gmPage, 'T0', 1);
      const ctx = await browser.newContext({ ...devices['Pixel 7'], hasTouch: false });
      await ctx.addInitScript(t => localStorage.setItem('theseus:token', t), joined[1].token);
      const phone = await ctx.newPage();
      const fetched = new Set<string>();
      phone.on('request', r => { if (r.url().includes('/asset')) fetched.add(r.url()); });
      await phone.goto(base);
      out.framePhone = await frames(phone, 'Bora', 4);
      out.phoneTiles = fetched.size;
    } finally { await browser.close(); }
  } finally { await srv.close(); }
}

await server();
await served();

// ---- Compare and report.
const machine = `${cpus()[0]?.model.trim()} ×${cpus().length}, Node ${process.versions.node}`;
let base: { machine: string; date: string; results: Record<string, number> } | undefined;
try { base = JSON.parse(readFileSync(BASELINE, 'utf8')); } catch { /* none yet */ }
const same = base?.machine === machine;
const fmt = (v: number | undefined, m: Metric) => v === undefined ? '—' : `${m.unit === 'adet' || v >= 10 ? v.toFixed(0) : v < 1 ? v.toFixed(2) : v.toFixed(1)} ${m.unit}`;
const slower: string[] = [];
console.log(`\n${'Ölçüm'.padEnd(42)}${'şimdi'.padStart(10)}${'kayıtlı'.padStart(10)}`);
for (const [k, m] of Object.entries(METRICS)) {
  const now = out[k], was = base?.results[k];
  let mark = '';
  if (now !== undefined && was !== undefined && now > was * RATIO && now - was > m.floor) { mark = '  YAVAŞLADI'; slower.push(m.label); }
  console.log(`${m.label.padEnd(42)}${fmt(now, m).padStart(10)}${fmt(was, m).padStart(10)}${mark}`);
}
console.log(`\nMakine: ${machine}`);
if (args.includes('--save')) {
  mkdirSync('bench', { recursive: true });
  // What was not measured this time (--no-browser) keeps its saved number, if it was saved on this machine.
  const results = { ...(same ? base!.results : {}), ...Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Number(v.toFixed(3))])) };
  writeFileSync(BASELINE, JSON.stringify({ machine, date: new Date().toISOString().slice(0, 10), results }, null, 2) + '\n');
  console.log(`Kaydedildi: ${BASELINE}`);
} else if (!base) console.log(`Kayıtlı sonuç yok; kaydetmek için: npm run bench -- --save`);
else if (!same) console.log(`Kayıtlı sonuçlar başka bir makinede alınmış (${base.machine}, ${base.date}); karşılaştırma yalnızca fikir verir.`);
else if (slower.length) { console.log(`Belirgin yavaşlama (%${Math.round((RATIO - 1) * 100)}'den fazla): ${slower.join(', ')}. Tekrar çalıştırıp doğrula; sürüyorsa sebebi bulunmalı.`); process.exitCode = 1; }
else console.log(`Gerileme yok (kayıt: ${base.date}).`);
