// One performance check for the whole table (Done means 8): the server, the network path and the
// browser, compared with the numbers saved in bench/baseline.json.
//
//   npm run bench                 measure and compare; exits 1 if something got clearly slower
//   npm run bench -- --save       measure and save as the new baseline
//   npm run bench -- --no-browser skip the frame-rate part (needs Playwright's Chromium)
//   npm run bench -- --android   frame times on a real Android phone (adb: USB or wireless debugging); nothing is saved
//   npm run bench -- --build <dir> compare a fused build with this one, side by side (network and browser part;
//                                 nothing is saved). --json prints the comparison as JSON.
//
// Numbers depend on the machine: a baseline saved on another machine is shown but not judged.
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { WebSocket } from 'ws';
import { Table } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { Assets } from '../src/core/assets.ts';
import { readExtension } from '../src/server/extensions.ts';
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
  setMapNet: { label: 'Harita değiştirme, ağdan (8000 px)', unit: 'ms', floor: 150 },
  open: { label: 'Masanın açılışı, 2 saat sonra (süreç)', unit: 'ms', floor: 150 },
  reach: { label: 'İşlemin 5 oyuncuya ulaşması (medyan)', unit: 'ms', floor: 3 },
  reachP95: { label: 'İşlemin 5 oyuncuya ulaşması (p95)', unit: 'ms', floor: 5 },
  frameGm: { label: 'Sürükleme, dizüstü: p95 kare süresi', unit: 'ms', floor: 6 },
  framePhone: { label: 'Sürükleme, telefon (CPU 4×): p95 kare süresi', unit: 'ms', floor: 8 },
  phoneTiles: { label: 'Telefonun indirdiği karo (bütün harita)', unit: 'adet', floor: 4 }, // each is ~1 MB of memory once decoded
};
const RATIO = 1.3; // slower by more than 30% (and more than the floor) is a regression
let out: Record<string, number> = {};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))];
const say = (s: string) => process.stderr.write(s + '\n');
// Each run writes a few hundred MB of map tiles; never leave them behind.
const temps: string[] = [];
const temp = (prefix: string) => { const d = mkdtempSync(join(tmpdir(), prefix)); temps.push(d); return d; };
// Servers it started die with it, whatever stops it.
const children = new Set<import('node:child_process').ChildProcess>();
process.on('exit', () => { for (const c of children) c.kill('SIGKILL'); for (const d of temps) rmSync(d, { recursive: true, force: true }); });
process.on('SIGINT', () => process.exit(130)); // Ctrl-C too
process.on('SIGTERM', () => process.exit(143));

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

// ---- Network and browser: a table served by its own process (8000 px map, 50 tokens, fog, two hours of rolls
// and chat), seen only from outside, so the same measurement fits any build of the server. It runs with --test
// (no per-connection command limit, so the two hours can be played in seconds).
interface Proc { port: number; gmKey: string; joinKey: string; close(): Promise<void> }
async function launch(serverJs: string, extDir: string, dataDir: string): Promise<Proc> {
  rmSync(join(dataDir, 'server.json'), { force: true });
  const p = spawn(process.execPath, [serverJs, '--test', '--port', '0', '--data', dataDir, '--extensions', extDir], { stdio: ['ignore', 'ignore', 'inherit'] });
  children.add(p);
  const exited = new Promise(r => p.once('exit', r)).then(() => children.delete(p));
  while (!existsSync(join(dataDir, 'server.json'))) {
    if (p.exitCode !== null) throw new Error('sunucu açılmadı: ' + serverJs);
    await new Promise(r => setTimeout(r, 10));
  }
  const keys = JSON.parse(readFileSync(join(dataDir, 'table.json'), 'utf8'));
  return { port: JSON.parse(readFileSync(join(dataDir, 'server.json'), 'utf8')).port, gmKey: keys.gmKey, joinKey: keys.joinKey, close: async () => { p.kill('SIGTERM'); await exited; } };
}

/** A connection as a browser makes it; keeps what it receives; commands resolve on their ack. */
async function client(port: number, hello: object) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const state: Record<string, any> = {}, acks = new Map<number, (m: any) => void>();
  let n = 0, me: any, token: string | undefined;
  await new Promise<void>((res, rej) => {
    ws.on('open', () => ws.send(JSON.stringify(hello)));
    ws.on('error', rej);
    ws.on('message', raw => {
      const m = JSON.parse(String(raw));
      if (m.t === 'welcome') { Object.assign(state, m.state); me = m.me; token = m.token; res(); }
      else if (m.t === 'delta') for (const op of m.ops) { const c = ((state[op.ext] ??= {})[op.coll] ??= {}); if (op.op === 'put') c[op.id] = op.data; else delete c[op.id]; }
      else if (m.t === 'ack') { acks.get(m.cid)?.(m); acks.delete(m.cid); }
    });
  });
  return {
    ws, state, me, token,
    cmd: (ext: string, name: string, args: unknown) => new Promise<any>(res => { const cid = ++n; acks.set(cid, res); ws.send(JSON.stringify({ t: 'cmd', cid, ext, name, args })); }),
  };
}

async function served(serverJs: string, extDir: string) {
  say('ağ ölçülüyor…');
  const dataDir = temp('bench-srv-');
  let srv = await launch(serverJs, extDir, dataDir);
  const base = `http://127.0.0.1:${srv.port}/`;
  try {
    const gm = await client(srv.port, { t: 'hello', gmKey: srv.gmKey });
    const ok = async (c: typeof gm, ext: string, name: string, args: unknown) => { const r = await c.cmd(ext, name, args); if (!r.ok) throw new Error(`${ext}.${name}: ${r.error}`); };
    // Three maps, the last one stays: the median of three changes.
    const sets: number[] = [];
    for (const seed of [1, 2, 0]) {
      const up = await (await fetch(base + 'asset', { method: 'POST', headers: { authorization: 'Bearer ' + srv.gmKey }, body: await mapImage(seed) })).json();
      const set = performance.now();
      await ok(gm, 'map', 'setMap', { asset: up.hash });
      sets.push(performance.now() - set);
    }
    out.setMapNet = median(sets);
    await ok(gm, 'map', 'setGrid', { size: 100 });
    for (let i = 0; i < 45; i++) await ok(gm, 'tokens', 'add', { name: 'T' + i, x: 300 + (i % 7) * 1100, y: 300 + Math.floor(i / 7) * 1100, size: 100 });
    const players = [];
    for (const n of ['Ayşe', 'Bora', 'Cem', 'Deniz', 'Ece']) players.push(await client(srv.port, { t: 'join', joinKey: srv.joinKey, name: n }));
    for (const [i, p] of players.entries()) await ok(p, 'tokens', 'add', { name: p.me.name, x: 3800 + i * 100, y: 4000, size: 100 });
    await ok(gm, 'fog', 'enable', { on: true });
    await ok(gm, 'fog', 'reveal', { x: 2000, y: 2000, w: 4000, h: 4000 });
    for (let i = 0; i < 400; i++) {
      await ok(players[i % 5], 'dice', 'roll', { expr: '1d20+3' });
      await ok(players[i % 5], 'chat', 'say', { text: 'Bir mesaj, biraz uzunca olsun diye ' + i });
    }

    // The GM moves a token everyone can see; how long until every player's socket has it.
    const id = Object.entries(gm.state.tokens.tokens).find(([, t]: any) => t.name === 'Bora')![0];
    const reach: number[] = [];
    for (let i = 0; i < 40; i++) {
      const got = players.map(p => new Promise<void>(res => { const f = (raw: unknown) => { const m = JSON.parse(String(raw)); if (m.t === 'delta' && JSON.stringify(m).includes(id)) { p.ws.off('message', f); res(); } }; p.ws.on('message', f); }));
      const s = performance.now();
      gm.ws.send(JSON.stringify({ t: 'cmd', cid: 1e6 + i, ext: 'tokens', name: 'move', args: { id, x: 4000 + i * 10, y: 4000 } }));
      await Promise.all(got);
      reach.push(performance.now() - s);
      await new Promise(r => setTimeout(r, 20));
    }
    out.reach = median(reach); out.reachP95 = pct(reach, 0.95);
    for (const c of [gm, ...players]) c.ws.close();
    const boraToken = players[1].token!;

    // Opening the table again after the session: process start to the GM's first view.
    await srv.close();
    const opens: number[] = [];
    for (let i = 0; i < 3; i++) {
      const s = performance.now();
      srv = await launch(serverJs, extDir, dataDir);
      (await client(srv.port, { t: 'hello', gmKey: srv.gmKey })).ws.close();
      opens.push(performance.now() - s);
      if (i < 2) await srv.close();
    }
    out.open = median(opens);
    const base2 = `http://127.0.0.1:${srv.port}/`;

    if (args.includes('--android')) { await onAndroid(srv.port, boraToken); return; }
    if (args.includes('--no-browser')) return;
    say('tarayıcı ölçülüyor…');
    let chromium, devices;
    try { ({ chromium, devices } = await import('playwright')); } catch { say('  playwright yok, tarayıcı ölçümü atlandı'); return; }
    let browser;
    // Frames are not tied to the display's clock: headless Chromium on macOS gets no vsync and runs
    // at 10 fps even on an empty page, while on Linux it is capped at 60. Without the cap, a frame
    // lasts as long as its work, so the same number means the same thing on every machine.
    try { browser = await chromium.launch({ args: ['--disable-frame-rate-limit'] }); } catch (e) { say(`  tarayıcı açılamadı, atlandı (${String((e as Error).message).split('\n')[0]})`); return; }
    try {
      const frames = async (page: import('playwright').Page, name: string, rate: number) => {
        await page.waitForSelector('#conn[data-ok="1"]');
        await page.waitForTimeout(4000); // tiles load
        if (rate > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
        const at = () => page.evaluate(async n => {
          const m = await (window as any).theseus.use('map');
          const [, t] = Object.entries((window as any).theseus.state.tokens.tokens).find(([, t]: any) => t.name === n) as any;
          return { ...m.toScreen(t.x, t.y), mx: t.x as number };
        }, name);
        const from = await at();
        // The pointer must land on the map, not on a panel or toolbar drawn over it.
        if (!(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', [from.x, from.y]))) throw new Error(`${name} haritada değil, bir panelin altında`);
        // Each rAF callback marks a frame's start; a pointer move is handled at the start of the
        // next frame, which draws it (the map redraws in rAF). Its cost is that frame's length, or
        // the one after if the drawing slipped there. Idle frames in between are left out.
        await page.evaluate(() => {
          const w = window as any; w.__frames = []; w.__moves = [];
          const loop = () => { w.__frames.push(performance.now()); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
          addEventListener('pointermove', () => w.__moves.push(performance.now()), { capture: true });
        });
        await page.mouse.move(from.x, from.y); await page.mouse.down();
        for (let i = 1; i <= 60; i++) await page.mouse.move(from.x + i * 3, from.y + i * 2);
        await page.mouse.up();
        await page.waitForTimeout(200);
        if (Math.abs((await at()).mx - from.mx) < 20) throw new Error('sürükleme token\'ı taşımadı; ölçülen sürükleme değil');
        const { f, m }: { f: number[]; m: number[] } = await page.evaluate(() => ({ f: (window as any).__frames, m: (window as any).__moves }));
        const cost = m.map(t => { const i = f.findIndex(s => s >= t); return i < 0 || i + 2 >= f.length ? NaN : Math.max(f[i + 1] - f[i], f[i + 2] - f[i + 1]); }).filter(c => c === c);
        if (cost.length < 30) throw new Error(`sürüklemede yeterli kare ölçülemedi (${cost.length})`);
        return pct(cost, 0.95);
      };
      const gmPage = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
      await gmPage.goto(base2 + '#gm=' + srv.gmKey);
      out.frameGm = await frames(gmPage, 'T24', 1); // mid-map (T0 lies under the map's toolbar)
      const ctx = await browser.newContext({ ...devices['Pixel 7'], hasTouch: false });
      await ctx.addInitScript(t => localStorage.setItem('theseus:token', t), boraToken);
      const phone = await ctx.newPage();
      const fetched = new Set<string>();
      phone.on('request', r => { if (r.url().includes('/asset')) fetched.add(r.url()); });
      await phone.goto(base2);
      out.framePhone = await frames(phone, 'Bora', 4);
      out.phoneTiles = fetched.size;
    } finally { await browser.close(); }
  } finally { await srv.close(); }
}

// ---- A real Android phone (Done means 6): the phone's browser (Chrome, Brave, Samsung Internet… any
// Chromium) joins as Bora and drags its token by touch. It needs only adb (USB or wireless debugging):
// the phone reaches the table through `adb reverse`, and the browser's DevTools socket comes back
// through `adb forward`. Frames keep the display's clock, so the number is what the player sees: 33 ms is 30 fps.
const BROWSERS = ['com.android.chrome', 'com.chrome.beta', 'com.brave.browser', 'com.sec.android.app.sbrowser', 'com.microsoft.emmx', 'com.opera.browser', 'com.vivaldi.browser'];
async function onAndroid(port: number, token: string) {
  say('telefon ölçülüyor…');
  const { execFileSync } = await import('node:child_process');
  const sdk = join(process.env.ANDROID_HOME ?? join(process.env.HOME ?? '', 'Library/Android/sdk'), 'platform-tools', 'adb');
  const adbPath = existsSync(sdk) ? sdk : 'adb';
  const serial = String(execFileSync(adbPath, ['devices'])).split('\n').map(l => l.split('\t')).find(([, s]) => s?.trim() === 'device')?.[0];
  if (!serial) throw new Error('bağlı Android cihaz yok (adb devices boş)');
  const adb = (...a: string[]) => String(execFileSync(adbPath, ['-s', serial, ...a]));
  // The browser draws no frames with the screen off or locked; it would wait forever.
  const power = adb('shell', 'dumpsys power; dumpsys window');
  if (!/mWakefulness=Awake/.test(power) || /mDreamingLockscreen=true|isKeyguardShowing=true|mShowingLockscreen=true/.test(power)) throw new Error('telefonun ekranı açık ve kilidi açık olmalı');
  const installed = adb('shell', 'pm list packages');
  const pkg = BROWSERS.find(p => installed.includes('package:' + p + '\n') || installed.endsWith('package:' + p));
  if (!pkg) throw new Error('telefonda Chromium tabanlı bir tarayıcı yok (Chrome, Brave, Samsung Internet…)');
  const model = adb('shell', 'getprop ro.product.model').trim();
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
  const url = `http://127.0.0.1:${port}/`;
  adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, pkg);
  let devtools = 0;
  const { chromium } = await import('playwright');
  try {
    // The socket appears once the browser runs.
    for (let i = 0; i < 50 && !/@chrome_devtools_remote\b/.test(adb('shell', 'cat /proc/net/unix')); i++) await new Promise(r => setTimeout(r, 200));
    devtools = Number(adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote').trim());
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${devtools}`);
    let page: import('playwright').Page | undefined;
    for (let i = 0; i < 50 && !page; i++) { page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith(url)); if (!page) await new Promise(r => setTimeout(r, 200)); }
    if (!page) throw new Error('tarayıcıda masanın sayfası bulunamadı');
    await page.evaluate(t => localStorage.setItem('theseus:token', t), token);
    const ready = async () => { await page!.reload(); await page!.waitForSelector('#conn[data-ok="1"]'); await page!.waitForTimeout(4000); }; // tiles load
    await ready();
    const cdp = await page.context().newCDPSession(page);
    const runs: number[][] = [];
    for (let run = 0; run < 3; run++) {
      const bora = () => page!.evaluate(async () => {
        const m = await (window as any).theseus.use('map');
        const [, t] = Object.entries((window as any).theseus.state.tokens.tokens).find(([, t]: any) => t.name === 'Bora') as any;
        return { ...m.toScreen(t.x, t.y), mx: t.x as number };
      });
      const from = await bora();
      await page.evaluate(() => {
        const w = window as any; w.__frames = []; w.__moves = [];
        const loop = () => { w.__frames.push(performance.now()); requestAnimationFrame(loop); }; requestAnimationFrame(loop);
        addEventListener('pointermove', () => w.__moves.push(performance.now()), { capture: true });
      });
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      const dir = run % 2 ? -1 : 1;
      await touch('touchStart', from.x, from.y);
      for (let i = 1; i <= 60; i++) await touch('touchMove', from.x + dir * i * 2, from.y + dir * i);
      await touch('touchEnd', 0, 0);
      await page.waitForTimeout(300);
      if (Math.abs((await bora()).mx - from.mx) < 20) throw new Error('dokunuş token\'ı taşımadı; ölçülen sürükleme değil');
      const { f, m }: { f: number[]; m: number[] } = await page.evaluate(() => ({ f: (window as any).__frames, m: (window as any).__moves }));
      runs.push(m.map(t => { const i = f.findIndex(s => s >= t); return i < 0 || i + 2 >= f.length ? NaN : Math.max(f[i + 1] - f[i], f[i + 2] - f[i + 1]); }).filter(c => c === c));
      if (run < 2) await ready(); // drops the listeners
    }
    await page.close();
    await browser.close();
    const cost = runs.flat();
    if (cost.length < 60) throw new Error(`sürüklemede yeterli kare ölçülemedi (${cost.length})`);
    const p95 = pct(cost, 0.95);
    console.log(`\nTelefon: ${model}, ${pkg}`);
    console.log(`Sürükleme, gerçek telefon: medyan kare ${median(cost).toFixed(1)} ms, p95 kare ${p95.toFixed(1)} ms (${Math.round(1000 / p95)} fps), en uzun ${Math.max(...cost).toFixed(0)} ms; ${cost.length} hareket`);
    console.log(`Hedef: p95 kare 33 ms ya da altı (30 fps). ${p95 <= 33.4 ? 'Tutuyor.' : 'Tutmuyor.'}`);
  } finally {
    try { adb('reverse', '--remove', `tcp:${port}`); } catch { /* already gone */ }
    if (devtools) try { adb('forward', '--remove', `tcp:${devtools}`); } catch { /* already gone */ }
  }
}

// ---- A fused build next to this one: the same served measurements, side by side.
const buildAt = args.indexOf('--build');
if (buildAt >= 0) {
  const dir = resolve(args[buildAt + 1] ?? '');
  // Standard, fused, fused, standard: whatever else the machine does drifts over both alike. Each side is the mean of its two.
  const sides = { std: [resolve('dist/server/main.js'), resolve('extensions')], fused: [join(dir, 'dist', 'server', 'main.js'), join(dir, 'extensions')] };
  const runs: Record<'std' | 'fused', Record<string, number>[]> = { std: [], fused: [] };
  for (const side of ['std', 'fused', 'fused', 'std'] as const) {
    out = {};
    await served(sides[side][0], sides[side][1]);
    runs[side].push(out);
  }
  const mean = (rs: Record<string, number>[]) => Object.fromEntries(Object.keys(rs[0]).filter(k => rs.every(r => r[k] !== undefined)).map(k => [k, rs.reduce((a, r) => a + r[k], 0) / rs.length]));
  const std = mean(runs.std), fused = mean(runs.fused);
  const rows = Object.entries(METRICS).filter(([k]) => std[k] !== undefined && fused[k] !== undefined).map(([k, m]) => {
    const change = std[k] ? (fused[k] - std[k]) / std[k] : 0, noise = Math.abs(fused[k] - std[k]) <= m.floor;
    return { key: k, label: m.label, unit: m.unit, standard: Number(std[k].toFixed(3)), fused: Number(fused[k].toFixed(3)), change: Number(change.toFixed(3)), noise };
  });
  if (args.includes('--json')) console.log(JSON.stringify({ machine: `${cpus()[0]?.model.trim()} ×${cpus().length}, Node ${process.versions.node}`, rows }, null, 2));
  else {
    const f = (v: number, m: Metric) => `${m.unit === 'adet' || v >= 10 ? v.toFixed(0) : v < 1 ? v.toFixed(2) : v.toFixed(1)} ${m.unit}`;
    console.log(`\n${'Ölçüm'.padEnd(42)}${'standart'.padStart(11)}${'füzyon'.padStart(11)}   fark`);
    for (const r of rows) console.log(`${r.label.padEnd(42)}${f(r.standard, METRICS[r.key]).padStart(11)}${f(r.fused, METRICS[r.key]).padStart(11)}   ${r.noise ? 'fark yok (gürültü)' : `${r.change < 0 ? '' : '+'}${Math.round(r.change * 100)}%${r.change < 0 ? ' (hızlı)' : ' (yavaş)'}`}`);
  }
  process.exit(0);
}

if (args.includes('--android')) { await served(resolve('dist/server/main.js'), resolve('extensions')); process.exit(0); }
await server();
await served(resolve('dist/server/main.js'), resolve('extensions'));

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
