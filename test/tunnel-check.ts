// One-off check through a real internet tunnel: start a throwaway table with --tunnel (Cloudflare Quick
// Tunnel) or --tailscale (Tailscale Funnel), connect a GM and a player (emulated phone) through the public
// URL, and exercise dice, map and fog. Needs cloudflared on PATH, or Tailscale logged in.
// Run: node dist/test-e2e/tunnel-check.js [--tailscale]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { tailscaleCli } from '../src/server/host.ts';

const dataDir = mkdtempSync(join(tmpdir(), 'tunnel-check-'));
process.on('exit', () => rmSync(dataDir, { recursive: true, force: true }));
const tailscale = process.argv.includes('--tailscale');
const funnelStatus = () => String(execFileSync(tailscaleCli(), ['funnel', 'status']));
const statusBefore = tailscale ? funnelStatus() : '';
const srv = spawn('node', ['dist/server/main.js', '--port', '0', '--data', dataDir, tailscale ? '--tailscale' : '--tunnel'], { stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => srv.kill('SIGINT'));
let out = '';
const links = await new Promise<{ gm: string; join: string }>((res, rej) => {
  // Allowing Funnel on the tailnet the first time is the GM's click: give it time.
  const t = setTimeout(() => rej(new Error('no tunnel URL in time:\n' + out)), tailscale ? 600000 : 60000);
  let allow = '';
  srv.stdout!.on('data', b => {
    out += b;
    const a = /https:\/\/login\.tailscale\.com\/\S+/.exec(out)?.[0];
    if (a && a !== allow) { allow = a; console.log('Funnel izni bekleniyor: ' + a); }
    const gm = /GM:\s+(https:\S+)/.exec(out)?.[1], join = /Oyuncu:\s+(https:\S+)/.exec(out)?.[1];
    if (gm && join) { clearTimeout(t); res({ gm, join }); }
  });
});
console.log('tunnel host:', new URL(links.gm).host);
const step = (s: string) => console.log('✔ ' + s);
try {
  const browser = await chromium.launch();
  const gm = await (await browser.newContext()).newPage();
  // The tunnel's DNS name can take a few seconds to resolve after it is created.
  for (let i = 0; ; i++) { try { await gm.goto(links.gm, { timeout: 15000 }); break; } catch (e) { if (i > 8) throw e; await new Promise(r => setTimeout(r, 3000)); } }
  await gm.waitForSelector('#conn[data-ok="1"]', { timeout: 20000 });
  step('GM tünel üzerinden bağlandı (WebSocket çalışıyor)');
  const bora = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
  await bora.goto(links.join);
  await bora.fill('#name', 'Bora'); await bora.click('#join button');
  await bora.waitForSelector('#conn[data-ok="1"]', { timeout: 20000 });
  await bora.evaluate(() => (window as any).theseus.show('dice'));
  await bora.locator('[data-ext="dice"] input[name=expr]').fill('2d6');
  await bora.locator('[data-ext="dice"] button[name=roll]').tap();
  await gm.waitForFunction(() => /Bora: 2d6/.test(document.querySelector('[data-ext="dice"] ol')?.textContent ?? ''), null, { timeout: 10000 });
  step('Oyuncu telefondan katıldı, zar attı; GM gördü');
  const png = await gm.evaluate(async () => {
    const c = new OffscreenCanvas(2400, 1600), g = c.getContext('2d')!;
    for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360} 50% 50%)`; g.fillRect((i * 97) % 2400, (i * 53) % 1600, 120, 120); }
    return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
  });
  const t0 = Date.now();
  await gm.setInputFiles('[data-ext="map"] input[name=map]', { name: 'm.png', mimeType: 'image/png', buffer: Buffer.from(png) });
  // Every piece the GM has (a map this size also gets overview tiles); no fog yet, so the player gets them all.
  await gm.waitForFunction(() => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length >= 20, null, { timeout: 30000 });
  const count = await gm.evaluate(() => Object.keys((window as any).theseus.state.map.tiles).length);
  await bora.waitForFunction(n => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length === n, count, { timeout: 30000 });
  const tiles = await bora.evaluate(async () => {
    const cred = localStorage.getItem('theseus:token');
    const ts = Object.values((window as any).theseus.state.map.tiles) as any[];
    return Promise.all(ts.map(t => fetch('/asset/' + t.asset, { headers: { authorization: 'Bearer ' + cred } }).then(r => r.status)));
  });
  assert.ok(tiles.every(s => s === 200));
  step(`GM ${(png.length / 1e6).toFixed(1)} MB harita yükledi; oyuncu ${tiles.length} karonun hepsini tünelden aldı (${((Date.now() - t0) / 1000).toFixed(1)} sn)`);
  await gm.evaluate(() => (window as any).theseus.show('fog'));
  await gm.locator('[data-ext="fog"] input[name=on]').check();
  await bora.waitForFunction(() => Object.keys((window as any).theseus.state.map?.tiles ?? {}).length === 0, null, { timeout: 10000 });
  step('GM sisi açtı; oyuncunun karoları kalktı');
  // Round trip: a dice roll from the phone until the GM sees it.
  const rtts: number[] = [];
  for (let i = 0; i < 5; i++) {
    const s = Date.now();
    await bora.locator('[data-ext="dice"] input[name=expr]').fill(`1d${4 + i}`);
    await bora.locator('[data-ext="dice"] button[name=roll]').tap();
    await gm.waitForFunction(n => (document.querySelector('[data-ext="dice"] ol')?.textContent ?? '').includes(`Bora: 1d${n}`), 4 + i, { timeout: 10000 });
    rtts.push(Date.now() - s);
  }
  step(`Telefondaki zardan GM ekranına: ${rtts.join(', ')} ms`);
  await browser.close();
} finally {
  srv.kill('SIGINT');
  await new Promise(r => srv.once('exit', r));
}
if (tailscale) {
  // The funnel lives only as long as the table: nothing stays open on the internet.
  const status = funnelStatus();
  assert.equal(status, statusBefore, 'Tailscale settings changed after the table closed:\n' + status);
  step('Masa kapanınca Funnel da kapandı (tailscale funnel status masadan öncekiyle aynı)');
}
