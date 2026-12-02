// Manual look: starts a table, GM uploads a map and adds tokens, screenshots GM and phone.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, devices } from 'playwright';
import { startServer } from '../src/server/server.ts';

const out = process.argv[2] ?? '.';
const temp = mkdtempSync(join(tmpdir(), 'look-'));
process.on('exit', () => rmSync(temp, { recursive: true, force: true }));
const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: temp, extDir: 'extensions', clientDir: 'dist/client' });
const base = `http://127.0.0.1:${srv.port}/`;
const browser = await chromium.launch();
const gm = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
gm.on('pageerror', e => console.error('pageerror', e));
gm.on('console', m => { if (m.type() === 'error') console.error('console', m.text()); });
await gm.goto(base + '#gm=' + srv.ids.gmKey);
await gm.waitForSelector('#conn[data-ok="1"]');
// Panels sit in tabs: bring one into view before using it.
const show = (p: typeof gm, ext: string) => p.evaluate(n => (window as any).theseus.show(n), ext);
await gm.waitForTimeout(300);
await gm.screenshot({ path: join(out, 'gm-empty.png') });
const png = await gm.evaluate(async () => {
  const c = new OffscreenCanvas(2000, 1400), g = c.getContext('2d')!;
  g.fillStyle = '#7a9a5a'; g.fillRect(0, 0, 2000, 1400);
  g.fillStyle = '#556'; g.fillRect(300, 200, 600, 400); g.fillStyle = '#358'; g.beginPath(); g.arc(1400, 900, 250, 0, 7); g.fill();
  const b = await c.convertToBlob({ type: 'image/png' });
  return [...new Uint8Array(await b.arrayBuffer())];
});
await gm.setInputFiles('[data-ext="map"] input[name=map]', { name: 'map.png', mimeType: 'image/png', buffer: Buffer.from(png) });
await gm.waitForFunction(() => (window as any).theseus.state.map?.scene?.current);
await gm.fill('[data-ext="map"] input[name=grid]', '100'); await gm.press('[data-ext="map"] input[name=grid]', 'Enter');
await show(gm, 'tokens');
for (const [name, hidden] of [['Ork', true], ['Kurt', false]] as const) {
  await gm.fill('[data-ext="tokens"] input[name=name]', name);
  await gm.locator('[data-ext="tokens"] input[name=hidden]').setChecked(hidden);
  await gm.click('[data-ext="tokens"] button:has-text("Ekle")');
  await gm.waitForFunction(n => Object.values((window as any).theseus.state.tokens?.tokens ?? {}).some((t: any) => t.name === n), name);
}
await gm.waitForFunction(() => Object.keys((window as any).theseus.state.tokens?.tokens ?? {}).length === 2);
const phone = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
phone.on('pageerror', e => console.error('pageerror phone', e));
await phone.goto(base + '#join=' + srv.ids.joinKey);
await phone.fill('#name', 'Bora'); await phone.click('#join button');
await phone.waitForSelector('#conn[data-ok="1"]');
await phone.screenshot({ path: join(out, 'phone-map-empty-tab.png') });
await show(phone, 'tokens');
await phone.fill('[data-ext="tokens"] input[name=name]', 'Bora'); await phone.click('[data-ext="tokens"] button:has-text("Ekle")');
await phone.waitForTimeout(500);
// Fog: on, then reveal a rectangle around the middle of the map.
await show(phone, 'dice');
await phone.locator('[data-ext="dice"] input[name=label]').fill('algı');
await phone.locator('[data-ext="dice"] button[data-sides="20"]').tap();
await phone.waitForTimeout(300);
await phone.screenshot({ path: join(out, 'phone-dice.png') });
await show(phone, '');
await show(gm, 'fog');
await gm.locator('[data-ext="fog"] input[name=on]').check();
await gm.waitForFunction(() => (window as any).theseus.state.fog?.fog?.state?.on);
const r = await gm.evaluate(() => new Promise(res => setTimeout(async () => {
  const m = await (window as any).theseus.use('map');
  res(m);
}, 0)).then(() => 1));
await gm.locator('[data-ext="fog"] button[value=show]').click();
const box = (await gm.locator('[data-ext="map"] canvas').boundingBox())!;
await gm.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
await gm.mouse.down(); await gm.mouse.move(box.x + box.width * 0.62, box.y + box.height * 0.7, { steps: 5 }); await gm.mouse.up();
await phone.waitForTimeout(1500); await gm.waitForTimeout(300);
await gm.screenshot({ path: join(out, 'gm.png') });
await show(gm, 'dice');
await gm.screenshot({ path: join(out, 'gm-dice.png') });
await gm.click('#invite');
await gm.waitForTimeout(200);
await gm.screenshot({ path: join(out, 'gm-invite.png') });
await phone.screenshot({ path: join(out, 'phone.png') });
console.log('fogtiles on phone:', JSON.stringify(Object.entries(await phone.evaluate(() => (window as any).theseus.state.fog?.fogtiles ?? {})).map(([id, t]: any) => [id, t.left, t.top, t.w, t.h])));
console.log('fog:', JSON.stringify(await gm.evaluate(() => { const f = (window as any).theseus.state.fog?.fog?.state; return f && { cell: f.cell, cols: f.cols, rows: f.rows }; })));
console.log('phone sees tokens:', Object.values((await phone.evaluate(() => (window as any).theseus.state.tokens?.tokens)) ?? {}).map((t: any) => t.name));
await browser.close(); await srv.close();
