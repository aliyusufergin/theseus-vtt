// Frame rate while dragging a token on an 8000×8000 map with 50 tokens and fog on (Done means 6).
// Headless Chromium here renders without a GPU, so this is a lower bound, not a real-device number.
// CPU_THROTTLE=4 roughly approximates a phone CPU.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { chromium, devices, type Page } from 'playwright';
import { startServer } from '../src/server/server.ts';

const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: mkdtempSync(join(tmpdir(), 'bench-client-')), extDir: 'extensions', clientDir: 'dist/client' });
const base = `http://127.0.0.1:${srv.port}/`;
const gmUser = { id: 'gm', name: 'GM', role: 'gm' as const };
const noise = Buffer.alloc(800 * 800 * 3); for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
const jpg = await sharp(noise, { raw: { width: 800, height: 800, channels: 3 } }).resize(8000, 8000, { kernel: 'nearest' }).jpeg({ quality: 85 }).toBuffer();
const up = await (await fetch(base + 'asset', { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: jpg })).json();
await srv.table.command(gmUser, 'map', 'setMap', { asset: up.hash });
await srv.table.command(gmUser, 'map', 'setGrid', { size: 100 });
for (let i = 0; i < 49; i++) await srv.table.command(gmUser, 'tokens', 'add', { name: 'T' + i, x: 300 + (i % 7) * 1100, y: 300 + Math.floor(i / 7) * 1100, size: 100 });
const player = srv.ids.join(srv.ids.joinKey, 'Bora') as { user: any; token: string };
await srv.table.command(player.user, 'tokens', 'add', { name: 'Bora', x: 4000, y: 4000, size: 100 });
await srv.table.command(gmUser, 'fog', 'enable', { on: true });
await srv.table.command(gmUser, 'fog', 'reveal', { x: 2000, y: 2000, w: 4000, h: 4000 });
// SESSION=1: two hours of history first (400 rolls, 400 messages), as bench-session.ts writes it.
if (process.env.SESSION) for (let i = 0; i < 400; i++) {
  await srv.table.command(player.user, 'dice', 'roll', { expr: '1d20+3' });
  await srv.table.command(player.user, 'chat', 'say', { text: 'Bir mesaj, biraz uzunca olsun diye ' + i });
}

const rate = Number(process.env.CPU_THROTTLE || 1);
const browser = await chromium.launch();

async function measure(page: Page, label: string, tokenName: string) {
  await page.waitForSelector('#conn[data-ok="1"]');
  await page.waitForTimeout(4000); // tiles load
  if (rate > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate });
  const from = await page.evaluate(async name => {
    const m = await (window as any).theseus.use('map');
    const [, t] = Object.entries((window as any).theseus.state.tokens.tokens).find(([, t]: any) => t.name === name) as any;
    return m.toScreen(t.x, t.y);
  }, tokenName);
  await page.evaluate(() => { (window as any).__frames = []; const loop = (t: number) => { (window as any).__frames.push(t); requestAnimationFrame(loop); }; requestAnimationFrame(loop); });
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  for (let i = 1; i <= 60; i++) await page.mouse.move(from.x + i * 3, from.y + i * 2);
  await page.mouse.up();
  const f: number[] = await page.evaluate(() => (window as any).__frames);
  const gaps = f.slice(1).map((t, i) => t - f[i]).sort((a, b) => a - b);
  const med = gaps[Math.floor(gaps.length / 2)], p95 = gaps[Math.floor(gaps.length * 0.95)];
  console.log(`${label} (CPU ${rate}×): ${(1000 / med).toFixed(0)} fps median, p95 frame ${p95.toFixed(1)} ms, ${gaps.length} frames`);
}

const gm = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await gm.goto(base + '#gm=' + srv.ids.gmKey);
await measure(gm, 'GM laptop view, whole 8000 px map', 'T0');
const phoneCtx = await browser.newContext({ ...devices['Pixel 7'], hasTouch: false });
await phoneCtx.addInitScript(t => localStorage.setItem('theseus:token', t), player.token);
const phone = await phoneCtx.newPage();
await phone.goto(base + '#join=' + srv.ids.joinKey);
await measure(phone, 'Player phone view, fog on', 'Bora');
await browser.close(); await srv.close();
