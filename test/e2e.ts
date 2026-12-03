// End to end in real browsers: GM + two players (one on an emulated phone), hidden roll,
// reload, server restart with automatic reconnect, and a throwing extension installed live.
// Run: npm run test:e2e   (needs Playwright's Chromium; see .work/knowledge.md → Ortam)
//      THESEUS_BUILD=<folder> runs the same steps against another build of the server (a fused one: its
//      dist/server/main.js and extensions/, as a separate process), then checks the standard build opens
//      the table that build left behind exactly as it was.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync as mkdtemp, readFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, devices, type Page, type BrowserContext } from 'playwright';
import { startServer } from '../src/server/server.ts';

// Every folder this run makes is removed when it ends, pass or fail.
const temps: string[] = [];
const mkdtempSync = (prefix: string) => { const d = mkdtemp(prefix); temps.push(d); return d; };
const children: { kill(sig?: NodeJS.Signals): boolean }[] = [];
// A build still running would keep writing into its folder: stop it first.
process.on('exit', () => { for (const c of children) c.kill('SIGKILL'); for (const d of temps) rmSync(d, { recursive: true, force: true, maxRetries: 3 }); });
// The agent CLI's fake tables and screenshots go here too (THESEUS_TMP), so they are removed with it.
process.env.THESEUS_TMP = mkdtempSync(join(tmpdir(), 'theseus-e2e-tmp-'));
const dataDir = mkdtempSync(join(tmpdir(), 'theseus-e2e-'));
const opts = { port: 0, host: '127.0.0.1', dataDir, extDir: 'extensions', clientDir: 'dist/client' };
const BUILD = process.env.THESEUS_BUILD ? resolve(process.env.THESEUS_BUILD) : undefined;
interface Served { port: number; ids: { gmKey: string; joinKey: string }; close(): Promise<void>; exited?: Promise<number | null> }

/** The table: this build in this process, or THESEUS_BUILD's server as its own process (seen only from outside). */
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => process.exit(128 + (sig === 'SIGINT' ? 2 : 15))); // so 'exit' handlers run

async function serve(port: number, fused = false): Promise<Served> {
  if (!BUILD) return startServer({ ...opts, port });
  // fused: as the table runs it after the GM chose it (host.ts), which gives the GM the way back and refuses
  // extension installs; the steps before the last run it as a plain server, so they can install and roll back.
  const proc = spawn(process.execPath, [join(BUILD, 'dist', 'server', 'main.js'), '--port', String(port), '--data', dataDir, '--extensions', join(BUILD, 'extensions'), ...(fused ? ['--fused', 'e2e'] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
  const exited = new Promise<number | null>(r => proc.once('exit', r));
  children.push(proc); // a failed step must not leave the build running
  const file = join(dataDir, 'server.json');
  await until(() => existsSync(file), 'the build started', 20000);
  const keys = JSON.parse(readFileSync(join(dataDir, 'table.json'), 'utf8'));
  return { port: JSON.parse(readFileSync(file, 'utf8')).port, ids: { gmKey: keys.gmKey, joinKey: keys.joinKey }, close: async () => { proc.kill('SIGTERM'); await exited; }, exited };
}

/** A command as the GM, over the network as a browser sends it. */
async function gmCommand(ext: string, name: string, args: unknown) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise(r => ws.once('open', r));
  ws.send(JSON.stringify({ t: 'hello', gmKey: srv.ids.gmKey }));
  const ack = new Promise<any>(res => ws.on('message', raw => {
    const m = JSON.parse(String(raw));
    if (m.t === 'welcome') ws.send(JSON.stringify({ t: 'cmd', cid: 1, ext, name, args }));
    if (m.t === 'ack') res(m);
  }));
  const m = await ack; ws.close();
  return m.ok ? { ok: true } : { ok: false, error: m.error };
}

const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await f()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error('timed out waiting for: ' + what);
};
let srv: Served = await serve(0);
const port = srv.port;
const base = `http://127.0.0.1:${port}/`;
const step = (s: string) => console.log('✔ ' + s);

const browser = await chromium.launch();
const gmCtx = await browser.newContext();
const ayseCtx = await browser.newContext();
const boraCtx = await browser.newContext({ ...devices['Pixel 7'] });
const boraFrames: string[] = [];

async function open(ctx: BrowserContext, hash: string, name?: string): Promise<Page> {
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.error('pageerror', e); process.exitCode = 1; });
  p.on('websocket', w => w.on('framereceived', f => { if (ctx === boraCtx) boraFrames.push(String(f.payload)); }));
  await p.goto(base + hash);
  if (name) { await p.fill('#name', name); await p.click('#join button'); }
  await p.waitForSelector('#conn[data-ok="1"]');
  await p.waitForSelector('.dice ol', { state: 'attached' });
  return p;
}
// Panels sit in tabs (and on a phone, over the map): bring one into view before using it.
const show = (p: Page, ext: string) => p.evaluate(n => (window as any).theseus.show(n), ext);
const dice = (p: Page) => p.locator('[data-ext="dice"]');
const text = (p: Page) => dice(p).locator('ol').innerText();
async function roll(p: Page, expr: string, o: { label?: string; hidden?: boolean; tap?: boolean } = {}) {
  await show(p, 'dice');
  await dice(p).locator('input[name=expr]').fill(expr);
  await dice(p).locator('input[name=label]').fill(o.label ?? '');
  await dice(p).locator('input[name=hidden]').setChecked(!!o.hidden);
  await (o.tap ? dice(p).locator('button[name=roll]').tap() : dice(p).locator('button[name=roll]').click());
}

const gm = await open(gmCtx, '#gm=' + srv.ids.gmKey);
const joinHash = (await gm.locator('#links code').first().innerText()).split('/').pop()!;
assert.equal(joinHash, '#join=' + srv.ids.joinKey);
const ayse = await open(ayseCtx, joinHash, 'Ayşe');
const bora = await open(boraCtx, joinHash, 'Bora');
assert.match(await bora.locator('#me').innerText(), /Bora \(oyuncu\)/);
step('GM ve iki oyuncu linkle katıldı (Bora telefon emülasyonunda)');

await roll(ayse, '1d20', { hidden: true, label: 'SECRET-MARKER' });
await until(async () => (await text(gm)).includes('SECRET-MARKER'), 'GM sees hidden roll');
await until(async () => (await text(ayse)).includes('SECRET-MARKER'), 'Ayşe sees own hidden roll');
step('Ayşe arayüzden gizli zar attı; Ayşe ve GM görüyor');

await roll(bora, '3d6+2', { tap: true });
for (const p of [gm, ayse, bora]) await until(async () => (await text(p)).includes('Bora: 3d6+2'), 'public roll everywhere');
step('Bora telefonda dokunarak açık zar attı; herkes görüyor');

await dice(bora).locator('input[name=expr]').fill('banana');
await dice(bora).locator('input[name=expr]').press('Enter');
await until(async () => (await dice(bora).locator('.err').innerText()).includes('Geçersiz'), 'error shown');
step('Hatalı ifade arayüzde hata olarak gösterildi');

const boraStorage = await bora.evaluate(() => JSON.stringify(localStorage));
for (const [where, s] of [['WebSocket frames', boraFrames.join('\n')], ['localStorage', boraStorage], ['DOM', await bora.content()]] as const)
  assert.ok(!s.includes('SECRET-MARKER') && !s.includes('"hidden":true'), 'hidden roll leaked to Bora via ' + where);
assert.ok(boraFrames.some(f => f.includes('3d6+2')), 'Bora frames were captured');
step(`Gizli zar Bora'ya hiçbir yoldan ulaşmadı (${boraFrames.length} WebSocket mesajı, localStorage, DOM tarandı)`);

await ayse.reload();
await ayse.waitForSelector('#conn[data-ok="1"]');
assert.match(await ayse.locator('#me').innerText(), /Ayşe \(oyuncu\)/);
await until(async () => (await text(ayse)).includes('SECRET-MARKER'), 'Ayşe sees hidden roll after reload');
step('Ayşe sayfayı yeniledi: aynı kimlikle döndü, gizli zarını hâlâ görüyor');

// Installable as an app: no installability errors on the phone; a player's app starts at the player link,
// the GM's manifest never carries the GM key.
const cdp = await boraCtx.newCDPSession(bora);
// What Chrome needs to offer installing: a manifest it parsed without errors, with a name, standalone display,
// 192 and 512 px icons that load, and a service worker in control (https or localhost).
const am = await cdp.send('Page.getAppManifest');
assert.ok(am.url.endsWith('/manifest.webmanifest?join=' + srv.ids.joinKey) && am.errors.length === 0, 'manifest parsed: ' + JSON.stringify(am.errors));
const mf = JSON.parse(am.data!);
assert.ok(mf.name && mf.display === 'standalone' && ['192x192', '512x512'].every(z => mf.icons.some((i: any) => i.sizes === z)));
for (const i of mf.icons) assert.equal((await bora.request.get(new URL(i.src, base).href)).status(), 200, i.src);
await until(() => bora.evaluate(() => !!navigator.serviceWorker.controller), 'service worker in control', 10000);
const manifestOf = (p: Page) => p.evaluate(async () => (await fetch(document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href)).json());
assert.equal((await manifestOf(bora)).start_url, '/#join=' + srv.ids.joinKey);
const gmManifest = await manifestOf(gm);
assert.equal(gmManifest.start_url, '/');
assert.ok(!JSON.stringify(gmManifest).includes(srv.ids.gmKey));
step('Telefonda masa uygulama olarak kurulabilir; oyuncunun uygulaması oyuncu linkiyle açılıyor, GM anahtarı hiçbir uygulama bilgisine girmiyor');

await srv.close();
await until(async () => (await gm.locator('#conn').getAttribute('data-ok')) === '0', 'GM notices disconnect');
const away = await boraCtx.newPage();
await away.goto(base);
assert.match(await away.locator('h1').innerText(), /Masaya ulaşılamıyor/);
step('Masa kapalıyken uygulamayı açan oyuncu ne olduğunu anlatan bir sayfa gördü');
srv = await serve(port);
await away.waitForSelector('#conn[data-ok="1"]', { timeout: 15000 });
await away.close();
step('Masa açılınca o sayfa kendiliğinden masaya geçti');
for (const p of [gm, ayse, bora]) await p.waitForSelector('#conn[data-ok="1"]', { timeout: 10000 });
for (const p of [gm, ayse, bora]) assert.ok((await text(p)).includes('Bora: 3d6+2'));
assert.ok((await text(gm)).includes('SECRET-MARKER'));
await roll(ayse, '1d4');
await until(async () => (await text(bora)).includes('Ayşe: 1d4'), 'roll after restart');
step('Sunucu yeniden başlatıldı: üç istemci kendiliğinden bağlandı, veri kaybı yok');

// Chat: a public message and a whisper from Ayşe to the GM.
const say = async (p: Page, text: string, toLabel?: string) => {
  await show(p, 'chat');
  const c = p.locator('[data-ext="chat"]');
  await c.locator('input[name=text]').fill(text);
  await c.locator('select[name=to]').selectOption(toLabel ? { label: toLabel } : { value: '' });
  await c.locator('button').click();
};
const chat = (p: Page) => p.locator('[data-ext="chat"] ol').innerText();
await say(ayse, 'Merhaba masa');
for (const p of [gm, ayse, bora]) await until(async () => (await chat(p)).includes('Merhaba masa'), 'public chat everywhere');
await say(ayse, 'FISILTI-MARKER', 'fısılda: GM');
await until(async () => (await chat(gm)).includes('FISILTI-MARKER'), 'GM gets whisper');
await new Promise(r => setTimeout(r, 300));
assert.ok(!(await chat(bora)).includes('FISILTI-MARKER'));
assert.ok(!boraFrames.join('\n').includes('FISILTI-MARKER'), 'whisper leaked to Bora');
step("Sohbet: açık mesaj herkese gitti; Ayşe'nin GM'e fısıltısı Bora'nın ağ trafiğine ulaşmadı");

// Map and tokens.
const tokensOf = (p: Page) => p.evaluate(() => (window as any).theseus.state.tokens?.tokens ?? {}) as Promise<Record<string, any>>;
const png = await gm.evaluate(async () => {
  const c = new OffscreenCanvas(1600, 1200), g = c.getContext('2d')!;
  g.fillStyle = '#7a9a5a'; g.fillRect(0, 0, 1600, 1200);
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
});
await gm.setInputFiles('[data-ext="map"] input[name=map]', { name: 'map.png', mimeType: 'image/png', buffer: Buffer.from(png) });
await until(() => bora.evaluate(() => !!(window as any).theseus.state.map?.scene?.current), 'Bora gets the scene');
const scene = await bora.evaluate(() => (window as any).theseus.state.map.scene.current);
assert.deepEqual([scene.width, scene.height], [1600, 1200]);
const fetchAs = (p: Page, hash: string) => p.evaluate(async h => {
  const cred = localStorage.getItem('theseus:gm') ?? localStorage.getItem('theseus:token');
  return (await fetch('/asset/' + h, { headers: { authorization: 'Bearer ' + cred } })).status;
}, hash);
const tile = await bora.evaluate(() => Object.values((window as any).theseus.state.map.tiles)[0] as any);
assert.equal(await fetchAs(bora, tile.asset), 200);
assert.equal(scene.asset, undefined, 'the scene must not name the full image');
// An image no record visible to Bora mentions: the GM can fetch it, Bora cannot.
const secretImg = await gm.evaluate(async () => {
  const c = new OffscreenCanvas(10, 10); c.getContext('2d')!.fillRect(0, 0, 5, 5);
  const r = await fetch('/asset', { method: 'POST', headers: { authorization: 'Bearer ' + localStorage.getItem('theseus:gm') }, body: await c.convertToBlob({ type: 'image/png' }) });
  return (await r.json()).hash as string;
});
assert.equal(await fetchAs(gm, secretImg), 200);
assert.notEqual(await fetchAs(bora, secretImg), 200);
assert.equal(await bora.evaluate(async () => (await fetch('/asset', { method: 'POST', body: 'x' })).status), 403);
step('GM harita yükledi; oyuncu harita karolarını alabiliyor, kendisine görünmeyen bir görseli alamıyor ve görsel yükleyemiyor');

const addToken = async (p: Page, name: string, hidden = false) => {
  await show(p, 'tokens');
  await p.fill('[data-ext="tokens"] input[name=name]', name);
  if (hidden) await p.locator('[data-ext="tokens"] input[name=hidden]').setChecked(true);
  await p.locator('[data-ext="tokens"] button:has-text("Ekle")').click();
  await until(async () => Object.values(await tokensOf(p)).some(t => t.name === name), 'token ' + name);
};
await addToken(gm, 'Kurt');
await addToken(gm, 'GIZLI-ORK', true);
await addToken(bora, 'Bora');
await until(async () => Object.keys(await tokensOf(gm)).length === 3, 'GM sees 3 tokens');
assert.deepEqual(Object.values(await tokensOf(bora)).map(t => t.name).sort(), ['Bora', 'Kurt']);
assert.ok(!boraFrames.join('\n').includes('GIZLI-ORK'), 'hidden token leaked to Bora');
step("GM gizli bir token ekledi; Bora'nın ağ trafiğine hiç ulaşmadı");

const idOf = async (p: Page, name: string) => Object.entries(await tokensOf(p)).find(([, t]) => t.name === name)![0];
const screenOf = (p: Page, id: string) => p.evaluate(async id => {
  const m = await (window as any).theseus.use('map'); const t = (window as any).theseus.state.tokens.tokens[id];
  return m.toScreen(t.x, t.y);
}, id);
async function touchDrag(p: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await show(p, ''); // the map, out from under any panel
  const cdp = await p.context().newCDPSession(p);
  const pt = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from.x, from.y) });
  for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(from.x + dx * i / 8, from.y + dy * i / 8) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const boraId = await idOf(bora, 'Bora'), kurtId = await idOf(bora, 'Kurt');
const before = (await tokensOf(gm))[boraId], kurtBefore = (await tokensOf(gm))[kurtId];
await touchDrag(bora, await screenOf(bora, boraId), 60, 40);
await until(async () => (await tokensOf(gm))[boraId].x > before.x + 20, 'GM sees Bora moved');
await touchDrag(bora, await screenOf(bora, kurtId), 60, 40);
await new Promise(r => setTimeout(r, 500));
assert.deepEqual((await tokensOf(gm))[kurtId], kurtBefore, "Bora moved the GM's token");
step("Bora telefonda parmakla kendi tokenını sürükledi, GM yeni konumu gördü; GM'in tokenını taşıyamadı");

await show(gm, 'tokens');
await gm.locator('[data-ext="tokens"] li', { hasText: 'GIZLI-ORK' }).locator('button:has-text("göster")').click();
await until(async () => Object.values(await tokensOf(bora)).some(t => t.name === 'GIZLI-ORK'), 'revealed token reaches Bora');
await gm.locator('[data-ext="tokens"] li', { hasText: 'GIZLI-ORK' }).locator('button:has-text("gizle")').click();
await until(async () => !Object.values(await tokensOf(bora)).some(t => t.name === 'GIZLI-ORK'), 'hidden again: removed from Bora');
step("GM tokenı gösterdi, Bora gördü; yeniden gizleyince Bora'nın ekranından kalktı");

// Fog: no fogged pixel, and no token in fog, ever reaches Bora.
const red = await gm.evaluate(async () => {
  const c = new OffscreenCanvas(1600, 1200), g = c.getContext('2d')!;
  g.fillStyle = '#7a9a5a'; g.fillRect(0, 0, 1600, 1200);
  g.fillStyle = '#ff0000'; g.fillRect(320, 20, 160, 160);   // fogged, but in a tile that is partly revealed
  g.fillRect(1200, 800, 200, 200);                          // fogged, in a fully fogged tile
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
});
const boraImages: Buffer[] = [];
bora.on('response', async r => { if (r.url().includes('/asset/') && r.ok()) boraImages.push(await r.body()); });
// Fog goes on over the current map, then the GM loads the next map: it must arrive fully fogged.
await show(gm, 'fog');
await gm.locator('[data-ext="fog"] input[name=on]').check();
await until(() => gm.evaluate(() => !!(window as any).theseus.state.fog?.fog?.state?.on), 'fog on');
await gm.locator('[data-ext="fog"] button[name=allShow]').click();
await until(() => bora.evaluate(() => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length > 0), 'old map revealed');
await gm.setInputFiles('[data-ext="map"] input[name=map]', { name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(red) });
await until(() => gm.evaluate(() => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length === 12 && (window as any).theseus.state.fog.fog.state.rev === (window as any).theseus.state.map.scene.current.rev), 'new map tiled, fog caught up');
await until(async () => Object.keys(await tokensOf(bora)).length === 1, 'tokens in fog vanish for Bora');
assert.deepEqual(Object.values(await tokensOf(bora)).map(t => t.name), ['Bora'], 'Bora keeps only their own token');
assert.equal(await bora.evaluate(() => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length), 0, 'no map tile while all is fogged');
// GM reveals the top-left 300×300 by dragging with the "alan aç" tool.
await gm.locator('[data-ext="fog"] button[value=show]').click();
const tl = await gm.evaluate(async () => (await (window as any).theseus.use('map')).toScreen(5, 5));
const br = await gm.evaluate(async () => (await (window as any).theseus.use('map')).toScreen(295, 295));
await gm.mouse.move(tl.x, tl.y); await gm.mouse.down(); await gm.mouse.move(br.x, br.y, { steps: 4 }); await gm.mouse.up();
await gm.locator('[data-ext="fog"] button[value=""]').click();
await until(() => bora.evaluate(() => Object.keys((window as any).theseus.state.fog?.fogtiles ?? {}).length === 1), 'Bora gets the masked tile');
await new Promise(r => setTimeout(r, 800));
const source = await gm.evaluate(() => (Object.values((window as any).theseus.state.map.source)[0] as any).asset);
assert.notEqual(await fetchAs(bora, source), 200, 'Bora fetched the full map');
assert.ok(!boraFrames.join('\n').includes(source), "the full map's hash reached Bora");
const sharp = (await import('sharp')).default;
let checked = 0;
for (const buf of boraImages) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) assert.ok(!(data[i] > 200 && data[i + 1] < 80 && data[i + 2] < 80), 'a fogged (red) pixel reached Bora');
  checked++;
}
assert.ok(checked >= 1);
step(`Sis: GM alan açtı; Bora'ya inen ${checked} görselin hiçbir pikseli sisli alandan değil, tam harita ve sisteki tokenlar ona hiç ulaşmadı`);

await gm.locator('[data-ext="fog"] button[name=allShow]').click();
await until(async () => Object.keys(await tokensOf(bora)).length === 2, 'tokens come back when revealed');
await until(() => bora.evaluate(() => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length === 12), 'all tiles after reveal all');
step('GM hepsini açtı: tokenlar ve haritanın tamamı Bora\'ya geldi');

// A throwing extension, proposed and installed while everyone is connected; then rolled back in one click.
// Not execFileSync: the server runs in this process and must keep answering.
const { execFile } = await import('node:child_process');
const propose = (folder: string) => new Promise<string>((res, rej) => void children.push(execFile('node', ['dist/agent/cli.js', 'propose', folder, '--data', dataDir], (e, out) => e ? rej(e) : res(out))));
await propose('test/fixtures/bad');
await gm.waitForSelector('.proposal');
await gm.locator('.proposal button', { hasText: 'Kur' }).click();
await until(() => gm.locator('[data-ext="bad"] button').count().then(n => n === 1), 'new extension UI pushed to GM');
await show(bora, 'bad');
await bora.locator('[data-ext="bad"] button').tap();
await until(async () => (await gm.locator('#notices').innerText()).includes('boom'), 'GM notice');
assert.equal(await bora.locator('#notices').innerText(), '');
await roll(bora, '1d8', { label: 'AFTER-BAD', tap: true });
await until(async () => (await text(gm)).includes('AFTER-BAD'), 'dice still works');
step('Hata fırlatan eklenti öneriyle canlı masaya kuruldu: oturum sürdü, GM uyarıldı, zar çalışıyor');

await until(async () => (await text(bora)).includes('AFTER-BAD'), 'Bora has the roll too');
const rollsBefore = await bora.evaluate(() => Object.keys((window as any).theseus.state.dice?.rolls ?? {}).length);
let asked = '';
gm.once('dialog', d => { asked = d.message(); d.accept(); });
await gm.locator('#notices button', { hasText: 'Geri al' }).click(); // right on the notice about it
await until(() => bora.locator('[data-ext="bad"]').count().then(n => n === 0), 'bad extension gone for Bora');
assert.match(asked, /bad/); assert.match(asked, /dice: 1/, 'the GM was told the roll would be lost');
await until(async () => !(await text(bora)).includes('AFTER-BAD'), 'the roll after the install is undone');
assert.equal(await bora.evaluate(() => Object.keys((window as any).theseus.state.dice?.rolls ?? {}).length), rollsBefore - 1);
assert.equal(await gm.locator('#installs').innerText(), '');
assert.ok(!(await gm.locator('#notices').innerText()).includes('boom'), 'the notice about it went with it');
await roll(bora, '1d4', { label: 'AFTER-ROLLBACK', tap: true });
await until(async () => (await text(gm)).includes('AFTER-ROLLBACK'), 'the table goes on');
step('GM tek tıkla geri aldı: önce neyin kaybolacağını gördü; eklenti herkesin ekranından kalktı, kurulumdan sonraki zar geri alındı, masa devam ediyor');

// An agent proposes an extension from the command line; the GM approves it in the browser.
const proposeOut = await propose('examples/initiative');
assert.match(proposeOut, /onay bekliyor/);
await gm.waitForSelector('.proposal');
const proposal = gm.locator('.proposal');
assert.match(await proposal.innerText(), /initiative 0\.1\.0: yeni/);
assert.match(await proposal.innerText(), /12\/12 tuttu/);
assert.match(await proposal.innerText(), /Canı 0 olan canavarın sırası gelince/);
assert.equal(await bora.locator('.proposal').count(), 0, 'players never see proposals');
assert.ok(!boraFrames.some(f => f.includes('proposal')), 'nor receive them');
await proposal.locator('button', { hasText: 'Kur' }).click();
await until(() => bora.locator('[data-ext="initiative"]').count().then(n => n === 1), 'approved extension reaches Bora');
await until(() => gm.locator('.proposal').count().then(n => n === 0), 'proposal gone after approval');
assert.deepEqual(await gmCommand('initiative', 'add', { name: 'Goblin', init: 12, monster: true, hp: 4321 }), { ok: true });
await until(() => bora.evaluate(() => Object.keys((window as any).theseus.state.initiative?.entries ?? {}).length === 1), 'Bora sees the entry');
// As a number on its own: a random id or a timestamp may contain these digits by chance.
assert.ok(!boraFrames.some(f => /(?<![\w-])4321(?![\w-])/.test(f)), 'monster hp never reaches Bora');
// A second proposal, rejected: nothing changes.
await propose('examples/initiative');
await gm.waitForSelector('.proposal');
assert.match(await gm.locator('.proposal').innerText(), /0\.1\.0 sürümünün yerine geçer/);
await gm.locator('.proposal button', { hasText: 'Reddet' }).click();
await until(() => gm.locator('.proposal').count().then(n => n === 0), 'rejected proposal gone');
step('Ajan komut satırından eklenti önerdi; GM tarayıcıda senaryoları gördü ve kurdu, Bora\'nın telefonuna geldi, canavar canı ona ulaşmadı; ikinci öneri reddedildi');

// A new tunnel address is a new browser origin: same name, same identity (only when not online).
const boraId0 = await bora.evaluate(() => (window as any).theseus.me.id);
const fresh = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
await fresh.goto(base + joinHash);
await fresh.fill('#name', 'bora'); await fresh.click('#join button');
await fresh.waitForSelector('#error:not([hidden])');
assert.match(await fresh.locator('#error').innerText(), /zaten masada/);
await bora.close();
await new Promise(r => setTimeout(r, 300));
await fresh.reload();
await fresh.fill('#name', 'bora'); await fresh.click('#join button');
await fresh.waitForSelector('#conn[data-ok="1"]');
assert.equal(await fresh.evaluate(() => (window as any).theseus.me.id), boraId0);
assert.ok(Object.values(await tokensOf(fresh)).some(t => t.name === 'Bora' && t.owner === boraId0), 'their token is still theirs');
step('Boş bir tarayıcıdan aynı adla katılan Bora eski kimliğine ve tokenına döndü (o ad masadayken reddedildi)');

// Export from the GM's browser, open it on another installation that has no built-in extensions at all.
assert.equal(await fresh.locator('#export').isVisible(), false, 'players have no export button');
const download = gm.waitForEvent('download');
await gm.locator('#export').click();
const file = join(mkdtempSync(join(tmpdir(), 'theseus-export-')), (await download).suggestedFilename());
await (await download).saveAs(file);
assert.match(file, /masa-\d{12}\.theseus\.json$/);
const otherData = join(mkdtempSync(join(tmpdir(), 'theseus-other-')), 'oyun'), otherExt = mkdtempSync(join(tmpdir(), 'theseus-noext-'));
const imported = await new Promise<string>((res, rej) => void children.push(execFile('node', ['dist/server/import.js', file, '--data', otherData, '--extensions', otherExt], (e, out) => e ? rej(e) : res(out))));
assert.match(imported, /açıldı/);
const gmView = await gm.evaluate(() => (window as any).theseus.state), boraView = await fresh.evaluate(() => (window as any).theseus.state);
const srv2 = await startServer({ ...opts, dataDir: otherData, extDir: otherExt });
const base2 = `http://127.0.0.1:${srv2.port}/`;
const gm2 = await (await browser.newContext()).newPage();
await gm2.goto(base2 + '#gm=' + srv2.ids.gmKey);
await gm2.waitForSelector('[data-ext="initiative"]', { state: 'attached' });
const bora2Ctx = await browser.newContext({ ...devices['Pixel 7'] });
const bora2Frames: string[] = [];
const bora2 = await bora2Ctx.newPage();
bora2.on('pageerror', e => { console.error('pageerror', e); process.exitCode = 1; });
bora2.on('websocket', w => w.on('framereceived', f => bora2Frames.push(String(f.payload))));
await bora2.goto(base2 + '#join=' + srv2.ids.joinKey);
await bora2.fill('#name', 'Bora'); await bora2.click('#join button');
await bora2.waitForSelector('[data-ext="initiative"]', { state: 'attached' });
assert.equal(await bora2.evaluate(() => (window as any).theseus.me.id), boraId0, 'Bora is the same player there');
assert.deepEqual(await gm2.evaluate(() => (window as any).theseus.state), gmView, 'the GM sees the same table');
assert.deepEqual(await bora2.evaluate(() => (window as any).theseus.state), boraView, 'Bora sees exactly what he saw');
assert.ok(!bora2Frames.some(f => /(?<![\w-])4321(?![\w-])/.test(f)), 'monster hp still never reaches Bora');
await until(() => gm2.locator('[data-ext="map"] canvas').count().then(n => n > 0), 'map drawn');
await srv2.close();
step('GM tarayıcıdan dışa aktardı; dosya, hiç yerleşik eklentisi olmayan başka bir kuruluma açıldı: GM ve Bora masayı aynı gördü, eklentiler dosyadan geldi, canavar canı yine Bora\'ya ulaşmadı');

// The agent's UI check: each scenario's table opened in a headless browser as the GM and the players.
const uiOut = await new Promise<string>(res => void children.push(execFile('node', ['dist/agent/cli.js', 'test', 'test/fixtures/ui-throws', 'test/fixtures/marker', '--json'], (_e, out) => res(out))));
const looks = JSON.parse(uiOut) as { ext: string; name: string; ok: boolean; error?: string; ui?: { user: string; errors: string[]; panel: boolean; drew: boolean; shot: string }[] }[];
const [quiet, broke, marker] = looks;
assert.ok(quiet.ok && quiet.ui!.every(l => l.panel && !l.drew && !l.errors.length), 'ui-throws without a note: panel shown, no errors');
assert.ok(!broke.ok && /arayüz hatası/.test(broke.error!) && broke.ui!.length === 2 && broke.ui!.every(l => l.errors.some(e => e.includes("reading 'text'"))), 'a UI that throws fails the scenario, for the GM and the player');
assert.ok(marker.ok && marker.ui!.every(l => !l.panel && l.drew && existsSync(l.shot)), 'a map-only UI is seen drawing, with a screenshot');
step('Ajanın arayüz sınaması: hata fırlatan arayüz senaryoyu düşürdü; sadece haritaya çizen arayüzün çizdiği görüldü, ekran görüntüsü alındı');

if (BUILD) {
  // The table now runs on the build as the GM's choice (--fused); the GM asks for the standard build back from
  // their screen: the build stops with the agreed code, and the standard build opens the table it left
  // behind, exactly as it was.
  await srv.close();
  srv = await serve(port, true);
  await gm.locator('.fused').waitFor({ timeout: 15000 });
  assert.match(await gm.locator('.fused').innerText(), /hızlandırılmış/);
  // In the mode the GM actually runs it: Bora opens the table again and gets everything he may see, nothing more.
  const fusedFrames: string[] = [];
  const boraFused = await boraCtx.newPage();
  boraFused.on('websocket', w => w.on('framereceived', f => fusedFrames.push(String(f.payload))));
  await boraFused.goto(base);
  await boraFused.waitForSelector('#conn[data-ok="1"]');
  await until(async () => JSON.stringify(await boraFused.evaluate(() => (window as any).theseus.state)) === JSON.stringify(boraView), 'Bora sees the same table on the build as the GM runs it', 10000);
  assert.ok(fusedFrames.some(f => f.includes('3d6+2')), "Bora's frames on the build were captured (his own roll is there)");
  for (const secret of ['SECRET-MARKER', 'FISILTI-MARKER', 'GIZLI-ORK', source]) assert.ok(!fusedFrames.join('\n').includes(secret), `${secret} reached Bora on the build run as the GM's choice`);
  assert.ok(!/(?<![\w-])4321(?![\w-])/.test(fusedFrames.join('\n')), "the monster's hp reached Bora on the build run as the GM's choice");
  await boraFused.close();
  step(`Sürüm GM'in seçtiği kipte (--fused): Bora masayı yeniden açtı, gördüğü aynı; gizli zar, fısıltı, gizli token, canavar canı ve haritanın tamamı yine ulaşmadı (${fusedFrames.length} mesaj tarandı)`);
  gm.once('dialog', d => d.accept());
  await gm.locator('.fused button', { hasText: 'Standart sürüme dön' }).click();
  assert.equal(await srv.exited, 75, 'the build stops with BACK_TO_STANDARD');
  const std = await startServer({ ...opts, port });
  // The GM's page has reconnected to the standard build once its notice of the fused build is gone.
  await gm.locator('.fused').waitFor({ state: 'detached', timeout: 10000 });
  for (const p of [gm, fresh]) await p.waitForSelector('#conn[data-ok="1"]', { timeout: 10000 });
  await until(async () => JSON.stringify(await gm.evaluate(() => (window as any).theseus.state)) === JSON.stringify(gmView), 'GM sees the same table on the standard build', 10000);
  assert.deepEqual(await fresh.evaluate(() => (window as any).theseus.state), boraView, 'Bora sees the same table on the standard build');
  await std.close();
  step('GM ekranındaki düğmeyle standart sürüme dönüldü: masa, öteki sürümün bıraktığı haliyle açıldı; GM ve Bora aynı şeyi görüyor');
} else await srv.close();
await browser.close();
if (process.exitCode) throw new Error('page errors (see above)');
console.log('\nUçtan uca deneme geçti.');
