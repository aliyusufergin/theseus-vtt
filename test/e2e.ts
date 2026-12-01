// End to end in real browsers: GM + two players (one on an emulated phone), hidden roll,
// network isolation of extension UIs, reload, and server restart with automatic reconnect.
// Run: npm run test:e2e   (needs Playwright's Chromium; see .work/knowledge.md → Ortam)
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices, type Page, type Frame } from 'playwright';
import { startServer } from '../src/server/server.ts';
import type { ExtensionSource } from '../src/core/types.ts';

const dataDir = mkdtempSync(join(tmpdir(), 'alice-vtt-e2e-'));
const opts = { port: 0, host: '127.0.0.1', dataDir, extDir: 'extensions', clientDir: 'dist/client' };
let srv = await startServer(opts);
const port = srv.port;
const requests: string[] = [];
const watch = (s: typeof srv) => s.http.on('request', r => requests.push(r.url ?? ''));
watch(srv);
const base = `http://127.0.0.1:${port}/`;
const step = (s: string) => console.log('✔ ' + s);
const until = async (f: () => Promise<boolean> | boolean, what: string, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await f()) return; await new Promise(r => setTimeout(r, 50)); }
  throw new Error('timed out waiting for: ' + what);
};

const browser = await chromium.launch();
const gmCtx = await browser.newContext();
const ayseCtx = await browser.newContext();
const boraCtx = await browser.newContext({ ...devices['Pixel 7'] });
const boraFrames: string[] = [];

async function open(ctx: typeof gmCtx, hash: string, name?: string): Promise<Page> {
  const p = await ctx.newPage();
  p.on('pageerror', e => { throw e; });
  p.on('websocket', w => w.on('framereceived', f => { if (ctx === boraCtx) boraFrames.push(String(f.payload)); }));
  await p.goto(base + hash);
  if (name) { await p.fill('#name', name); await p.click('#join button'); }
  await p.waitForSelector('#conn[data-ok="1"]');
  return p;
}
const diceFrame = async (p: Page): Promise<Frame> => {
  await until(() => p.frames().length > 1, 'dice iframe');
  const f = p.frames().find(f => f !== p.mainFrame())!;
  await f.waitForFunction(() => (window as any).table);
  return f;
};
const text = async (p: Page) => (await diceFrame(p)).locator('#log').innerText();

const gm = await open(gmCtx, '#gm=' + srv.ids.gmKey);
const joinHash = (await gm.locator('#links').innerText()).split('/').pop()!;
assert.equal(joinHash, '#join=' + srv.ids.joinKey);
const ayse = await open(ayseCtx, joinHash, 'Ayşe');
const bora = await open(boraCtx, joinHash, 'Bora');
assert.match(await bora.locator('#me').innerText(), /Bora \(oyuncu\)/);
step('GM ve iki oyuncu linkle katıldı (Bora telefon emülasyonunda)');

// Hidden roll by Ayşe, through the extension UI bridge.
const af = await diceFrame(ayse);
const r = await af.evaluate(() => (window as any).table.command('roll', { expr: '1d20', hidden: true, label: 'SECRET-MARKER' }));
assert.deepEqual(r, { ok: true });
await until(async () => (await text(gm)).includes('SECRET-MARKER'), 'GM sees hidden roll');
await until(async () => (await text(ayse)).includes('SECRET-MARKER'), 'Ayşe sees own hidden roll');
step('Ayşe gizli zar attı; Ayşe ve GM görüyor');

// Public roll by Bora by tapping the UI on the phone.
const bf = await diceFrame(bora);
await bf.fill('#expr', '3d6+2');
await bf.locator('button').tap();
for (const p of [gm, ayse, bora]) await until(async () => (await text(p)).includes('Bora: 3d6+2'), 'public roll everywhere');
step('Bora telefonda dokunarak açık zar attı; herkes görüyor');

// Bad expression reports back in the UI.
await bf.fill('#expr', 'banana');
await bf.press('#expr', 'Enter');
await until(async () => (await bf.locator('#err').innerText()).includes('Geçersiz'), 'error shown');
step('Hatalı ifade arayüzde hata olarak gösterildi');

// Nothing about the hidden roll ever reached Bora.
const boraStorage = await bora.evaluate(() => JSON.stringify(localStorage));
const boraDom = await bf.content() + await bora.content();
for (const [where, s] of [['WebSocket frames', boraFrames.join('\n')], ['localStorage', boraStorage], ['DOM', boraDom]] as const)
  assert.ok(!s.includes('SECRET-MARKER') && !s.includes('"hidden":true'), 'hidden roll leaked to Bora via ' + where);
assert.ok(boraFrames.some(f => f.includes('3d6+2')), 'Bora frames were captured');
step(`Gizli zar Bora'ya hiçbir yoldan ulaşmadı (${boraFrames.length} WebSocket mesajı, localStorage, DOM tarandı)`);

// Extension UI cannot reach the network. On a separate page: a blocked navigation leaves that frame dead.
const probe = await open(boraCtx, joinHash);
const pf = await diceFrame(probe);
requests.length = 0;
await pf.evaluate((port) => {
  try { new Image().src = `http://127.0.0.1:${port}/leak-img`; } catch {}
  try { fetch(`http://127.0.0.1:${port}/leak-fetch`).catch(() => {}); } catch {}
  try { new WebSocket(`ws://127.0.0.1:${port}/leak-ws`); } catch {}
  setTimeout(() => { location.href = `http://127.0.0.1:${port}/leak-nav?secret`; }, 0);
}, port).catch(() => {});
await new Promise(r => setTimeout(r, 1000));
assert.deepEqual(requests.filter(u => u.includes('leak')), [], 'extension UI reached the server');
await probe.close();
step('Eklenti arayüzü ağa çıkamadı (fetch, img, WebSocket, adres değişikliği)');

// Reload: same identity, still sees own hidden roll.
await ayse.reload();
await ayse.waitForSelector('#conn[data-ok="1"]');
assert.match(await ayse.locator('#me').innerText(), /Ayşe \(oyuncu\)/);
await until(async () => (await text(ayse)).includes('SECRET-MARKER'), 'Ayşe sees hidden roll after reload');
step('Ayşe sayfayı yeniledi: aynı kimlikle döndü, gizli zarını hâlâ görüyor');

// Server restart: clients reconnect on their own; nothing is lost.
await srv.close();
await until(async () => (await gm.locator('#conn').getAttribute('data-ok')) === '0', 'GM notices disconnect');
srv = await startServer({ ...opts, port });
watch(srv);
for (const p of [gm, ayse, bora]) await p.waitForSelector('#conn[data-ok="1"]', { timeout: 10000 });
for (const p of [gm, ayse, bora]) assert.ok((await text(p)).includes('Bora: 3d6+2'));
assert.ok((await text(gm)).includes('SECRET-MARKER'));
const af2 = await diceFrame(ayse);
assert.deepEqual(await af2.evaluate(() => (window as any).table.command('roll', { expr: '1d4' })), { ok: true });
await until(async () => (await text(bora)).includes('Ayşe: 1d4'), 'roll after restart');
step('Sunucu yeniden başlatıldı: üç istemci kendiliğinden bağlandı, veri kaybı yok');

// A broken extension installed live: stopped, GM told, dice unaffected.
const bad: ExtensionSource = { manifest: { name: 'bad', version: '1.0.0' }, rules: 'for (;;) {}' };
await srv.table.install(bad);
await until(async () => (await gm.locator('#notices').innerText()).includes('"bad" eklentisi durduruldu'), 'GM notice');
assert.equal(await bora.locator('#notices').innerText(), '');
assert.deepEqual(await af2.evaluate(() => (window as any).table.command('roll', { expr: '1d4' })), { ok: true });
step('Sonsuz döngüdeki eklenti canlı masada durduruldu; GM uyarıldı, zar çalışmaya devam ediyor');

await browser.close();
await srv.close();
console.log('\nUçtan uca deneme geçti.');
