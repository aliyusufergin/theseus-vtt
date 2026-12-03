// The GM aligns the table's grid with a map image's own grid by dragging over its squares, in a real browser;
// then hides the table's lines. Screenshots go to the folder given (default: none).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startServer } from '../src/server/server.ts';
const out = process.argv[2];
const shot = (name: string) => out ? gm.screenshot({ path: join(out, name) }) : undefined;
const temp = mkdtempSync(join(tmpdir(), 'align-'));
const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: temp, extDir: 'extensions', clientDir: 'dist/client' });
const browser = await chromium.launch();
const gm = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const errors: string[] = [];
gm.on('pageerror', e => errors.push(String(e)));
await gm.goto(`http://127.0.0.1:${srv.port}/#gm=${srv.ids.gmKey}`);
await gm.waitForSelector('#conn[data-ok="1"]');
// A 1000×800 map with its own grid: 64 px squares starting at 20, 12.
const png = await gm.evaluate(async () => {
  const c = new OffscreenCanvas(1000, 800), g = c.getContext('2d')!;
  g.fillStyle = '#7a9a5a'; g.fillRect(0, 0, 1000, 800); g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath();
  for (let x = 20; x < 1000; x += 64) { g.moveTo(x, 0); g.lineTo(x, 800); }
  for (let y = 12; y < 800; y += 64) { g.moveTo(0, y); g.lineTo(1000, y); }
  g.stroke();
  return [...new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())];
});
await gm.setInputFiles('[data-ext="map"] input[name=map]', { name: 'map.png', mimeType: 'image/png', buffer: Buffer.from(png) });
await gm.waitForFunction(() => (window as any).theseus.state.map?.scene?.current?.width);
await gm.waitForTimeout(300);
await gm.click('[data-ext="map"] button[name=align]');
await gm.fill('[data-ext="map"] input[name=across]', '4');
// Drag over 4 × 4 of the image's squares, from the corner at (276, 268).
const box = (await gm.locator('[data-ext="map"] canvas').boundingBox())!;
const scene = await gm.evaluate(() => (window as any).theseus.state.map.scene.current);
const scale = Math.min(box.width / scene.width, box.height / scene.height);
const ox = box.x + (box.width - scene.width * scale) / 2, oy = box.y + (box.height - scene.height * scale) / 2;
const at = (x: number, y: number) => [ox + x * scale, oy + y * scale] as const;
await gm.mouse.move(...at(276, 268)); await gm.mouse.down();
await gm.mouse.move(...at(400, 400), { steps: 5 });
await gm.mouse.move(...at(276 + 256, 268 + 256), { steps: 5 });
await shot('align-drag.png');
await gm.mouse.up();
await gm.waitForFunction(() => (window as any).theseus.state.map.scene.current.grid > 0);
const s = await gm.evaluate(() => (window as any).theseus.state.map.scene.current);
assert.ok(Math.abs(s.grid - 64) < 1.5, 'size');
assert.ok(Math.abs(s.gridX - 20) < 3 && Math.abs(s.gridY - 12) < 3, 'origin');
await shot('align-done.png');
await gm.click('[data-ext="map"] button[name=alignDone]');
await gm.locator('[data-ext="map"] input[name=gridShow]').setChecked(false);
await gm.waitForFunction(() => (window as any).theseus.state.map.scene.current.gridHidden === true);
await shot('align-hidden.png');
assert.deepEqual(errors, [], 'no error in the page');
await browser.close(); await srv.close(); rmSync(temp, { recursive: true, force: true });
console.log('Izgara hizalama: tarayıcıda sürükleyerek 64 px ve başlangıç (20, 12) bulundu; çizgiler kapatıldı.');
