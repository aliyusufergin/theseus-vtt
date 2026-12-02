// A two-hour session on the server: 5 players, 400 rolls, 400 messages, 3000 token moves, fog
// reveals and two maps, written to a real data folder. Reports how the costs grow: a move, a
// player's whole view (what a reconnect sends), the welcome size, the log, and a restart.
// Run: npm run build && node dist/test-e2e/bench-session.js
import { mkdtempSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Table } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { Assets } from '../src/core/assets.ts';
import { readExtension } from '../src/server/extensions.ts';
import type { User } from '../src/core/types.ts';

const d = mkdtempSync(join(tmpdir(), 'bench-session-'));
const assets = new Assets(d);
const names = ['map', 'tokens', 'fog', 'dice', 'chat'];
const sources = await Promise.all(names.map(n => readExtension('extensions/' + n)));
const open = async () => { const t = new Table(new Store(d), { assets }); for (const s of sources) await t.install(s); return t; };
let t = await open();
const gm: User = { id: 'gm', name: 'GM', role: 'gm' };
const players: User[] = ['Ayşe', 'Bora', 'Cem', 'Deniz', 'Ece'].map((name, i) => ({ id: 'p-' + i, name, role: 'player' }));
const run = async (u: User, ext: string, cmd: string, args: unknown) => { const r = await t.command(u, ext, cmd, args); if (!r.ok) throw new Error(`${ext}.${cmd}: ${r.error}`); };

async function map(seed: number) {
  const noise = Buffer.alloc(400 * 400 * 3); for (let i = 0; i < noise.length; i++) noise[i] = ((i + seed) * 2654435761) >>> 24;
  const jpg = await sharp(noise, { raw: { width: 400, height: 400, channels: 3 } }).resize(4000, 4000, { kernel: 'nearest' }).jpeg({ quality: 85 }).toBuffer();
  await run(gm, 'map', 'setMap', { asset: (assets.put(jpg) as { hash: string }).hash });
  await run(gm, 'map', 'setGrid', { size: 100 });
}
const ms = (f: () => unknown, n = 20) => { const s = performance.now(); for (let i = 0; i < n; i++) f(); return (performance.now() - s) / n; };
const moveCost = async (n = 200) => {
  const ids = Object.keys(t.state.exts.tokens.tokens), s = performance.now();
  for (let i = 0; i < n; i++) await run(gm, 'tokens', 'move', { id: ids[i % ids.length], x: 1000 + (i % 50) * 20, y: 1000 });
  return (performance.now() - s) / n;
};
const records = () => Object.values(t.state.exts).reduce((n, cs) => n + Object.values(cs).reduce((m, rs) => m + Object.keys(rs).length, 0), 0);
function report(label: string, move: number) {
  const view = t.projection(players[0]);
  console.log(`${label}: ${records()} records | move ${move.toFixed(2)} ms | player view ${ms(() => t.projection(players[0])).toFixed(2)} ms, ${(JSON.stringify(view).length / 1024).toFixed(0)} KB | GM view ${(JSON.stringify(t.projection(gm)).length / 1024).toFixed(0)} KB`);
}

await map(1);
for (const p of players) await run(p, 'tokens', 'add', { name: p.name, x: 1200, y: 1200 });
for (let i = 0; i < 15; i++) await run(gm, 'tokens', 'add', { name: 'Canavar ' + i, x: 600 + i * 150, y: 2500 });
await run(gm, 'fog', 'enable', { on: true });
await run(gm, 'fog', 'reveal', { x: 800, y: 800, w: 1000, h: 1000 });
report('start', await moveCost());

// Two hours, in four half-hours; the map changes at the hour.
const hourly = { rolls: 200, msgs: 200, moves: 1500, reveals: 10 };
for (let q = 1; q <= 4; q++) {
  if (q === 3) { await map(2); await run(gm, 'fog', 'reveal', { x: 800, y: 800, w: 1000, h: 1000 }); }
  const ids = Object.keys(t.state.exts.tokens.tokens);
  for (let i = 0; i < hourly.rolls / 2; i++) await run(players[i % 5], 'dice', 'roll', { expr: '1d20+3', hidden: i % 7 === 0 });
  for (let i = 0; i < hourly.msgs / 2; i++) await run(players[i % 5], 'chat', 'say', { text: 'Bir mesaj, biraz uzunca olsun diye ' + i, ...(i % 6 === 0 ? { to: 'gm', toName: 'GM' } : {}) });
  for (let i = 0; i < hourly.reveals / 2; i++) await run(gm, 'fog', 'reveal', { x: 300 * i, y: 200 * q, w: 400, h: 400 });
  const s = performance.now();
  for (let i = 0; i < hourly.moves / 2; i++) await run(i % 3 ? players[i % 5] : gm, 'tokens', 'move', { id: i % 3 ? ids.find(id => (t.state.exts.tokens.tokens[id].data as any).owner === players[i % 5].id)! : ids[i % ids.length], x: 1000 + (i % 40) * 25, y: 1000 + (i % 13) * 30 });
  report(`${q * 30} min`, (performance.now() - s) / (hourly.moves / 2));
}

const size = (f: string) => { try { return statSync(join(d, f)).size; } catch { return 0; } };
console.log(`on disk: log ${(size('log.jsonl') / 1024).toFixed(0)} KB, snapshot ${(size('snapshot.json') / 1024).toFixed(0)} KB, assets ${readdirSync(join(d, 'assets')).length} files`);
t.close();
const s = performance.now();
t = await open();
console.log(`restart (snapshot + log + 5 extensions): ${(performance.now() - s).toFixed(0)} ms`);
t.close();
