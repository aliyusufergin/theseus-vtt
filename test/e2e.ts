// End to end in real browsers: GM + two players (one on an emulated phone), hidden roll,
// reload, server restart with automatic reconnect, and a throwing extension installed live.
// Run: npm run test:e2e   (needs Playwright's Chromium; see .work/knowledge.md → Ortam)
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices, type Page, type BrowserContext } from 'playwright';
import { startServer } from '../src/server/server.ts';

const dataDir = mkdtempSync(join(tmpdir(), 'alice-vtt-e2e-'));
const opts = { port: 0, host: '127.0.0.1', dataDir, extDir: 'extensions', clientDir: 'dist/client' };
let srv = await startServer(opts);
const port = srv.port;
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
const dice = (p: Page) => p.locator('[data-ext="dice"]');
const text = (p: Page) => dice(p).locator('ol').innerText();
async function roll(p: Page, expr: string, o: { label?: string; hidden?: boolean; tap?: boolean } = {}) {
  await dice(p).locator('input[name=expr]').fill(expr);
  await dice(p).locator('input[name=label]').fill(o.label ?? '');
  await dice(p).locator('input[name=hidden]').setChecked(!!o.hidden);
  await (o.tap ? dice(p).locator('button').tap() : dice(p).locator('button').click());
}

const gm = await open(gmCtx, '#gm=' + srv.ids.gmKey);
const joinHash = (await gm.locator('#links').innerText()).split('/').pop()!;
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

await srv.close();
await until(async () => (await gm.locator('#conn').getAttribute('data-ok')) === '0', 'GM notices disconnect');
srv = await startServer({ ...opts, port });
for (const p of [gm, ayse, bora]) await p.waitForSelector('#conn[data-ok="1"]', { timeout: 10000 });
for (const p of [gm, ayse, bora]) assert.ok((await text(p)).includes('Bora: 3d6+2'));
assert.ok((await text(gm)).includes('SECRET-MARKER'));
await roll(ayse, '1d4');
await until(async () => (await text(bora)).includes('Ayşe: 1d4'), 'roll after restart');
step('Sunucu yeniden başlatıldı: üç istemci kendiliğinden bağlandı, veri kaybı yok');

// A throwing extension, and a live replacement of dice, installed while everyone is connected.
await srv.table.install({ manifest: { name: 'bad', version: '1.0.0' }, rules: `export default { commands: { go() { throw new Error('boom'); } } }`,
  ui: `export default function (el, table) { const b = document.createElement('button'); b.textContent = 'go'; b.onclick = () => table.command('go'); el.append(b); }` });
await until(() => gm.locator('[data-ext="bad"] button').count().then(n => n === 1), 'new extension UI pushed to GM');
await bora.locator('[data-ext="bad"] button').tap();
await until(async () => (await gm.locator('#notices').innerText()).includes('boom'), 'GM notice');
assert.equal(await bora.locator('#notices').innerText(), '');
await roll(bora, '1d8', { tap: true });
await until(async () => (await text(gm)).includes('Bora: 1d8'), 'dice still works');
step('Hata fırlatan eklenti canlı masaya kuruldu: oturum sürdü, GM uyarıldı, zar çalışıyor');

await browser.close();
await srv.close();
if (process.exitCode) throw new Error('page errors (see above)');
console.log('\nUçtan uca deneme geçti.');
