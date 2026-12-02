// Server-side cost of a big map: cutting an 8000×8000 image into tiles, then fog operations.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Table } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { Assets } from '../src/core/assets.ts';
import { readExtension } from '../src/server/extensions.ts';

const d = mkdtempSync(join(tmpdir(), 'bench-fog-'));
const assets = new Assets(d);
const t = new Table(new Store(d), { assets });
for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
const gm = { id: 'gm', name: 'GM', role: 'gm' as const }, p = { id: 'p1', name: 'P', role: 'player' as const };
// A noisy JPEG, closer to a real map than a flat color.
const noise = Buffer.alloc(800 * 800 * 3); for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) >>> 24;
const jpg = await sharp(noise, { raw: { width: 800, height: 800, channels: 3 } }).resize(8000, 8000, { kernel: 'nearest' }).jpeg({ quality: 85 }).toBuffer();
console.log(`map: 8000×8000 JPEG, ${(jpg.length / 1e6).toFixed(1)} MB`);
const time = async (label: string, f: () => Promise<unknown>) => { const s = performance.now(); const r = await f(); console.log(`${label}: ${(performance.now() - s).toFixed(0)} ms`, JSON.stringify(r)); };
const h = (assets.put(jpg) as any).hash;
await time('setMap (tile into 512 px)', () => t.command(gm, 'map', 'setMap', { asset: h }));
await t.command(gm, 'map', 'setGrid', { size: 100 });
for (let i = 0; i < 50; i++) await t.command(gm, 'tokens', 'add', { name: 'T' + i, x: 200 + (i % 10) * 700, y: 200 + Math.floor(i / 10) * 1500 });
await time('fog on (all fogged)', () => t.command(gm, 'fog', 'enable', { on: true }));
await time('reveal 1500×1500 area', () => t.command(gm, 'fog', 'reveal', { x: 1010, y: 1010, w: 1500, h: 1500 }));
await time('reveal all', () => t.command(gm, 'fog', 'all', { show: false }).then(() => t.command(gm, 'fog', 'all', { show: true })));
await t.command(gm, 'fog', 'all', { show: false });
await t.command(gm, 'fog', 'reveal', { x: 1010, y: 1010, w: 3000, h: 3000 });
const id = Object.keys(t.state.exts.tokens.tokens)[0];
let n = 0; const s = performance.now();
for (; n < 100; n++) await t.command(gm, 'tokens', 'move', { id, x: 1500 + n, y: 1500 });
console.log(`token move (command + log): ${((performance.now() - s) / n).toFixed(2)} ms each`);
const s2 = performance.now();
for (let i = 0; i < 20; i++) t.projection(p);
console.log(`player projection (full, ~${Object.keys(t.state.exts.map.tiles).length} tiles + 50 tokens): ${((performance.now() - s2) / 20).toFixed(2)} ms`);
// A tile request: may this player fetch it? After a long session (600 rolls, 600 messages).
for (const n of ['dice', 'chat']) await t.install(await readExtension('extensions/' + n));
for (let i = 0; i < 600; i++) { await t.command(p, 'dice', 'roll', { expr: '1d20' }); await t.command(p, 'chat', 'say', { text: 'mesaj ' + i }); }
const tile = Object.values(t.state.exts.map.tiles).map(r => (r.data as any).asset).find(a => t.seesAsset(p, a))!;
const s3 = performance.now();
for (let i = 0; i < 100; i++) Object.values(t.projection(p)).some(cs => Object.values(cs).some(rs => Object.values(rs).some((d: any) => d?.asset === tile)));
const old = (performance.now() - s3) / 100, s4 = performance.now();
for (let i = 0; i < 100; i++) t.seesAsset(p, tile);
console.log(`tile permission (${Object.values(t.state.exts).reduce((n, cs) => n + Object.values(cs).reduce((m, rs) => m + Object.keys(rs).length, 0), 0)} records): whole view ${old.toFixed(2)} ms, records naming it ${((performance.now() - s4) / 100).toFixed(3)} ms`);
t.close();
