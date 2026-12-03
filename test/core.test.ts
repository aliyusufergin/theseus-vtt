import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Table, type Commit } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { readExtension, readExtensions } from '../src/server/extensions.ts';
import type { ExtensionSource, ExtStatus, User } from '../src/core/types.ts';
import { bundleScenarios, loadScenarios, runScenarios } from '../src/agent/scenarios.ts';

const gm: User = { id: 'gm', name: 'GM', role: 'gm' };
const ayse: User = { id: 'p-ayse', name: 'Ayşe', role: 'player' };
const bora: User = { id: 'p-bora', name: 'Bora', role: 'player' };
const dice = await readExtension('extensions/dice');
/** rules: an ES module source, as the loader would produce after bundling. */
const ext = (name: string, rules: string): ExtensionSource => ({ manifest: { name, version: '1.0.0', api: 1 }, rules });
const dirs: string[] = [];
const dir = () => { const d = mkdtempSync(join(tmpdir(), 'theseus-')); dirs.push(d); return d; };
process.on('exit', () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

async function table(d = dir(), opts = {}) {
  const t = new Table(new Store(d), opts);
  await t.install(dice);
  return t;
}
/** Map tiles and fog tiles by their name within the scene (ids carry the scene's id first). */
const inScene = (recs: unknown) => Object.fromEntries(Object.entries((recs ?? {}) as Record<string, any>).map(([k, v]) => [k.replace(/^.*_/, ''), v]));
const rolls = (t: Table, u: User) => Object.values((t.projection(u).dice?.rolls ?? {}) as Record<string, any>);

test('public roll reaches everyone; tagged with extension and version in the log', async () => {
  const d = dir(); const t = await table(d);
  assert.deepEqual(await t.command(ayse, 'dice', 'roll', { expr: '2d6+1' }), { ok: true });
  for (const u of [gm, ayse, bora]) assert.equal(rolls(t, u).length, 1);
  const r = rolls(t, bora)[0];
  assert.equal(r.rolls.length, 2); assert.equal(r.total, r.rolls[0] + r.rolls[1] + 1);
  const log = readFileSync(join(d, 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(log[0].kind, 'install');
  assert.equal(log[1].ext, 'dice'); assert.match(log[1].v, /^\d+\.\d+\.\d+\+[0-9a-f]{12}$/); assert.equal(log[1].by, 'p-ayse');
  t.close();
});

test('hidden roll: roller and GM see it; another player gets nothing, in state or in deltas', async () => {
  const t = await table();
  const commits: Commit[] = [];
  t.onCommit = c => commits.push(c);
  await t.command(ayse, 'dice', 'roll', { expr: '1d20', hidden: true, label: 'SECRET-MARKER' });
  assert.equal(rolls(t, ayse).length, 1);
  assert.equal(rolls(t, gm).length, 1);
  assert.equal(rolls(t, bora).length, 0);
  assert.ok(!JSON.stringify(t.projection(bora)).includes('SECRET-MARKER'));
  const c = commits.find(c => c.ops.length)!;
  assert.equal(c.refilter, false);
  const rec = t.state.exts.dice.rolls[c.ops[0].id];
  assert.equal(t.visible(bora, 'dice', 'rolls', c.ops[0].id, rec), false);
  assert.equal(t.visible(ayse, 'dice', 'rolls', c.ops[0].id, rec), true);
  t.close();
});

test('invalid dice expression is an error for the caller, not a violation', async () => {
  const t = await table();
  const r = await t.command(ayse, 'dice', 'roll', { expr: 'banana' });
  assert.equal(r.ok, false);
  assert.equal(t.statuses().find(s => s.name === 'dice')!.status, 'running');
  t.close();
});

test('state survives a restart: snapshot plus log tail', async () => {
  const d = dir();
  const t = await table(d, { snapshotEvery: 3 });
  for (let i = 0; i < 5; i++) await t.command(ayse, 'dice', 'roll', { expr: '1d6', hidden: i % 2 === 0 });
  const expected = structuredClone(t.state); const seq = t.seq;
  t.close();
  const t2 = await table(d);
  assert.equal(t2.seq, seq);
  assert.deepEqual(t2.state, expected);
  assert.equal(readFileSync(join(d, 'log.jsonl'), 'utf8').trim().split('\n').length, seq, 'reinstalling the same version adds no log entry');
  // The restarted box sees its old data.
  await t2.command(bora, 'dice', 'roll', { expr: '1d4' });
  assert.equal(rolls(t2, gm).length, 6);
  t2.close();
});

test('a crash that loses only the trailing part of a write loses nothing committed', async () => {
  const d = dir();
  const t = await table(d);
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  t.close();
  const p = join(d, 'log.jsonl');
  writeFileSync(p, readFileSync(p, 'utf8') + '\n{"seq":3,"at":1,"kind":"o'); // torn mid-entry
  const t2 = await table(d);
  await t2.command(ayse, 'dice', 'roll', { expr: '1d6' });
  await t2.command(ayse, 'dice', 'roll', { expr: '1d6' });
  t2.close();
  const t3 = await table(d);
  assert.equal(rolls(t3, gm).length, 3);
  t3.close();
});

test('only a hidden roll exists: the other player cannot even tell a collection exists', async () => {
  const t = await table();
  await t.command(ayse, 'dice', 'roll', { expr: '1d6', hidden: true });
  assert.deepEqual(t.projection(bora), {});
  t.close();
});

test('a torn last log line (crash mid-write) is dropped; earlier corruption refuses to load', async () => {
  const d = dir();
  const t = await table(d);
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  t.close();
  appendFileSync(join(d, 'log.jsonl'), '\n{"seq":3,"kind":"op');
  const t2 = await table(d);
  assert.equal(t2.seq, 2); assert.equal(rolls(t2, gm).length, 1);
  await t2.command(ayse, 'dice', 'roll', { expr: '1d6' });
  t2.close();
  const t3 = await table(d);
  assert.equal(rolls(t3, gm).length, 2);
  t3.close();
  const lines = readFileSync(join(d, 'log.jsonl'), 'utf8').split('\n');
  lines[1] = 'garbage';
  writeFileSync(join(d, 'log.jsonl'), lines.join('\n'));
  writeFileSync(join(d, 'snapshot.json'), JSON.stringify({ seq: 0, state: { exts: {}, installed: {} } }));
  assert.throws(() => new Table(new Store(d)), /line 2 is unreadable/);
});

test('an extension that throws: caller gets an error, GM is told, nothing committed, everything keeps working', async () => {
  const t = await table();
  const statuses: ExtStatus[] = [];
  t.onStatus = s => statuses.push(s);
  await t.install(ext('bad', `export default { commands: {
    async go(ctx) { ctx.put('things', 'a', 1); throw new Error('boom'); },
    ok(ctx) { ctx.put('things', 'b', 2); },
  } }`));
  const r = await t.command(ayse, 'bad', 'go', {});
  assert.equal(r.ok, false); assert.match((r as any).error, /boom/);
  assert.deepEqual(statuses.map(s => [s.name, s.status]), [['bad', 'error']]);
  assert.equal(t.state.exts.bad, undefined, 'ops of a failed command are not committed');
  assert.deepEqual(await t.command(ayse, 'bad', 'ok', {}), { ok: true }, 'the extension keeps running');
  assert.deepEqual(await t.command(bora, 'dice', 'roll', { expr: '1d6' }), { ok: true });
  t.close();
});

test('malformed writes (prototype names, bad visibility, non-JSON) are refused and do not touch state', async () => {
  const t = await table();
  await t.install(ext('bad', `export default { commands: {
    proto(ctx) { ctx.put('__proto__', 'token', 'X'); },
    vis(ctx) { ctx.put('a', 'b', 1, { visibleTo: 'nobody' }); },
    fn(ctx) { ctx.put('a', 'b', () => 1); },
  } }`));
  for (const c of ['proto', 'vis', 'fn']) assert.equal((await t.command(ayse, 'bad', c, {})).ok, false, c);
  assert.equal(({} as any).token, undefined, 'Object.prototype untouched');
  assert.equal(t.state.exts.bad, undefined);
  t.close();
});

test('an extension cannot change committed state by mutating what it read', async () => {
  const t = await table();
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  const before = structuredClone(t.state.exts.dice);
  await t.install(ext('dice', `export default { commands: { roll(ctx) { for (const r of ctx.list('rolls')) r.data.total = 999; } } }`));
  await t.command(ayse, 'dice', 'roll', {});
  assert.deepEqual(t.state.exts.dice, before);
  t.close();
});

test('an extension that throws while loading is shown as stopped; others keep working', async () => {
  const t = await table();
  const statuses: ExtStatus[] = [];
  t.onStatus = s => statuses.push(s);
  await t.install(ext('bad', `throw new Error('cannot start')`));
  assert.deepEqual(statuses.map(s => [s.name, s.status]), [['bad', 'stopped']]);
  assert.equal((await t.command(ayse, 'bad', 'go', {})).ok, false);
  assert.deepEqual(await t.command(ayse, 'dice', 'roll', { expr: '1d6' }), { ok: true });
  t.close();
});

test('dice can be replaced by another extension with the same name, live, keeping its data', async () => {
  const t = await table();
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  await t.install({ manifest: { name: 'dice', version: '9.0.0', api: 1 }, rules:
    `export default { commands: { roll(ctx) { ctx.put('rolls', ctx.newId(), { total: 42, n: ctx.list('rolls').length, at: ctx.now() }); } } }` });
  await t.command(bora, 'dice', 'roll', {});
  const rs = rolls(t, gm).sort((a, b) => a.at - b.at);
  assert.equal(rs.length, 2);
  assert.deepEqual([rs[1].total, rs[1].n], [42, 1], 'new code ran and could read the existing roll');
  assert.equal(t.state.installed.dice.split('+')[0], '9.0.0');
  t.close();
});

test('extension folders: paths outside the folder and broken manifests are refused, others still load', async () => {
  const root = dir();
  const mk = (name: string, files: Record<string, string>) => { mkdirSync(join(root, name)); for (const [f, c] of Object.entries(files)) writeFileSync(join(root, name, f), c); };
  mk('dice', { 'manifest.json': JSON.stringify({ name: 'dice', version: '1', api: 1, rules: 'rules.js' }), 'rules.js': "export default { commands: { roll(ctx) { ctx.put('rolls', 'x', 1); } } }" });
  mk('escape', { 'manifest.json': JSON.stringify({ name: 'escape', version: '1', ui: '../dice/manifest.json' }) });
  mk('badjson', { 'manifest.json': '{' });
  mk('badname', { 'manifest.json': JSON.stringify({ name: 'bad name', version: '1' }) });
  const results = await readExtensions(root);
  const errors = results.filter(r => !r.ok).map(r => (r as any).folder).sort();
  assert.deepEqual(errors, ['badjson', 'escape']);
  const t = new Table(new Store(dir()));
  const statuses: ExtStatus[] = [];
  t.onStatus = s => statuses.push(s);
  for (const r of results) if (r.ok) await t.install(r.source);
  assert.deepEqual(statuses.map(s => s.name), ['bad name']);
  assert.deepEqual(await t.command(ayse, 'dice', 'roll', { expr: '1d6' }), { ok: true });
  t.close();
});

test('fog: a player gets only fully revealed map pieces and tokens; owners keep their own; the GM sees all', async () => {
  const d = dir();
  const { Assets } = await import('../src/core/assets.ts');
  const assets = new Assets(d);
  const t = new Table(new Store(d), { assets });
  for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 1000, height: 600, channels: 3, background: '#7a9a5a' } }).png().toBuffer();
  const up = assets.put(png) as { hash: string };
  assert.deepEqual(await t.command(gm, 'map', 'setMap', { asset: up.hash }), { ok: true });
  assert.equal(Object.keys(t.projection(bora).map.tiles).length, 4, '1000×600 in 512 tiles');
  await t.command(gm, 'tokens', 'add', { name: 'Ork', x: 800, y: 400 });
  await t.command(bora, 'tokens', 'add', { name: 'Bora', x: 900, y: 500 });
  assert.equal((await t.command(bora, 'fog', 'enable', { on: true })).ok, false, 'players cannot control fog');
  await t.command(gm, 'fog', 'enable', { on: true });
  const pb = () => t.projection(bora), names = () => Object.values((pb().tokens?.tokens ?? {}) as Record<string, any>).map(x => x.name).sort();
  // The per-image permission (asked per tile request) agrees with the player's whole view, for every image on the table.
  const named = (p: object) => new Set(JSON.stringify(p).match(/[0-9a-f]{64}/g) ?? []);
  const agree = (what: string) => { const v = named(pb()); for (const h of named(t.projection(gm))) assert.equal(t.seesAsset(bora, h), v.has(h), what + ': ' + h); };
  assert.equal(pb().map.tiles, undefined, 'all fogged: no tiles');
  assert.equal(pb().map.source, undefined, 'the full image is GM-only');
  assert.deepEqual(names(), ['Bora'], 'own token stays visible in fog');
  agree('all fogged');
  assert.equal(Object.keys(t.projection(gm).map.tiles).length, 4);
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 300, h: 300 });
  assert.equal(pb().map.tiles, undefined, 'no tile is fully revealed');
  assert.deepEqual(Object.keys(inScene(pb().fog.fogtiles)), ['0-0'], 'the partly revealed tile comes masked');
  agree('partly revealed');
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 1000, h: 600 });
  assert.equal(Object.keys(pb().map.tiles).length, 4);
  assert.equal(pb().fog.fogtiles, undefined);
  assert.deepEqual(names(), ['Bora', 'Ork']);
  agree('all revealed');
  assert.ok(t.seesAsset(bora, Object.values(pb().map.tiles as Record<string, any>)[0].asset));
  // A new map arrives fully fogged even though the old one was revealed.
  const png2 = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#335577' } }).png().toBuffer();
  await t.command(gm, 'map', 'setMap', { asset: (assets.put(png2) as { hash: string }).hash });
  assert.equal(pb().map.tiles, undefined, 'new map starts fogged');
  t.close();
});

test('a table from before scenes keeps its map, tokens and fog; its first new scene makes it "Sahne 1" and nothing is lost going back and forth', async () => {
  const d = dir();
  const { Assets } = await import('../src/core/assets.ts');
  const assets = new Assets(d);
  const t = new Table(new Store(d), { assets });
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#7a9a5a' } }).png().toBuffer();
  const hash = (assets.put(png) as { hash: string }).hash;
  // The data as v0.2.0's map, tokens and fog left it: no scene ids anywhere.
  const old = (name: string, body: string) => ext(name, `export default { commands: { old(ctx) { ${body} } } };`);
  await t.install(old('map', `ctx.put('scene', 'current', { width: 512, height: 512, grid: 50, tile: 512, rev: 'r1' }); ctx.put('tiles', '0-0', { x: 0, y: 0, w: 512, h: 512, asset: '${hash}', rev: 'r1' }); ctx.put('source', 'current', { asset: '${hash}' }, { visibleTo: [] });`));
  await t.install(old('tokens', `ctx.put('tokens', 't1', { name: 'Ork', color: '#ff0000', x: 100, y: 100, size: 50, owner: null, hidden: false }); ctx.put('tokens', 't2', { name: 'Bora', color: '#00ff00', x: 400, y: 400, size: 50, owner: 'p-bora', hidden: false });`));
  await t.install(old('fog', `ctx.put('fog', 'state', { on: true, cell: 256, cols: 2, rows: 2, rev: 'r1', bits: Buffer.from([1]).toString('base64') });`));
  for (const n of ['map', 'tokens', 'fog']) assert.deepEqual(await t.command(gm, n, 'old', {}), { ok: true });
  for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
  const P = (u: User) => t.projection(u) as any;
  const names = () => Object.values((P(bora).tokens?.tokens ?? {}) as Record<string, any>).map(x => x.name).sort();
  assert.deepEqual(names(), ['Bora', 'Ork'], 'after the update: the token in the revealed cell, and the own one');
  assert.ok(P(bora).map.scene.current, 'players still have the map');
  assert.deepEqual(await t.command(gm, 'map', 'addScene', { name: 'Orman' }), { ok: true });
  const scenes = Object.values(P(gm).map.scenes as Record<string, any>);
  const first = scenes.find(s => s.name === 'Sahne 1')!, forest = scenes.find(s => s.name === 'Orman')!;
  assert.equal(P(bora).map.scene.current.id, first.id, 'players stay on the old map, now Sahne 1');
  assert.deepEqual(Object.values(P(gm).map.tiles as Record<string, any>).map(x => x.scene), [first.id], 'its tile moved into it');
  assert.equal(P(gm).map.source[first.id].asset, hash, 'and its full image');
  assert.equal(P(gm).fog.fog.state.of, first.id, 'its fog stays its own');
  assert.deepEqual(names(), ['Bora', 'Ork']);
  assert.deepEqual(await t.command(gm, 'map', 'goLive', { id: forest.id }), { ok: true });
  assert.deepEqual(names(), [], 'the tokens stay behind, unseen');
  assert.deepEqual(await t.command(gm, 'map', 'goLive', { id: first.id }), { ok: true });
  assert.deepEqual(names(), ['Bora', 'Ork'], 'and come back as they were');
  assert.ok(P(gm).fog.fog.state.on, 'fog is still on'); // its cells now follow the 50 px grid; the opening is the same
  t.close();
});

test('while a scene goes live and its fog is still being drawn, a player who connects or fetches an image gets the table from before or after, never between', async () => {
  const d = dir();
  const { Assets } = await import('../src/core/assets.ts');
  const assets = new Assets(d);
  const t = new Table(new Store(d), { assets });
  for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
  const sharp = (await import('sharp')).default;
  const put = async (w: number, c: string) => (assets.put(await sharp({ create: { width: w, height: w, channels: 3, background: c } }).png().toBuffer()) as { hash: string }).hash;
  await t.command(gm, 'map', 'setMap', { asset: await put(600, '#7a9a5a') });
  await t.command(gm, 'map', 'addScene', { name: 'B' });
  await t.command(gm, 'map', 'setMap', { asset: await put(3000, '#335577') });
  await t.command(gm, 'fog', 'enable', { on: true });
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 1000, h: 1000 });
  await t.command(gm, 'tokens', 'add', { name: 'Pusu', x: 2500, y: 2500 });
  const b = Object.values(t.projection(gm).map.scenes as Record<string, any>).find(s => s.name === 'B')!;
  const hashes = Object.values(t.projection(gm).map.tiles as Record<string, any>).filter(x => x.scene === b.id).map(x => x.asset as string);
  const going = t.command(gm, 'map', 'goLive', { id: b.id });
  const seen = await t.atRest(() => ({ p: JSON.stringify(t.projection(bora)), fetch: hashes.filter(h => t.seesAsset(bora, h)).length }));
  await going;
  assert.ok(!seen.p.includes('Pusu'), 'the token under fog never reaches the player');
  assert.equal(seen.fetch, hashes.filter(h => t.seesAsset(bora, h)).length, 'the player may fetch exactly the tiles of the finished switch');
  assert.ok(seen.fetch < hashes.length, 'not the fogged ones');
  t.close();
});

test('a large map gets an overview; no fogged pixel reaches a player through it, neither from inside a tile nor from the next one', async () => {
  const d = dir();
  const { Assets } = await import('../src/core/assets.ts');
  const assets = new Assets(d);
  const t = new Table(new Store(d), { assets });
  for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
  const sharp = (await import('sharp')).default;
  // 3001×600: black up to x 1024, white to 2048, red to 2560, white beyond. Overview tiles span 2048 map
  // pixels; the last one is 953 wide, so shrinking it is not a whole factor and mixes neighbouring pixels.
  const png = await sharp({ create: { width: 3001, height: 600, channels: 3, background: '#000' } }).composite([
    { input: { create: { width: 1024, height: 600, channels: 3, background: '#fff' } }, left: 1024, top: 0 },
    { input: { create: { width: 512, height: 600, channels: 3, background: '#f00' } }, left: 2048, top: 0 },
    { input: { create: { width: 441, height: 600, channels: 3, background: '#fff' } }, left: 2560, top: 0 },
  ]).png().toBuffer();
  await t.command(gm, 'map', 'setMap', { asset: (assets.put(png) as { hash: string }).hash });
  await t.command(gm, 'map', 'setGrid', { size: 64 });
  const scene = t.projection(bora).map.scene as Record<string, any>;
  assert.equal(scene.current.overview, 0.25);
  const all = inScene(t.projection(gm).map.tiles);
  assert.deepEqual(Object.keys(all).filter(id => id.startsWith('o')).sort(), ['o0-0', 'o1-0']);
  assert.equal(Object.keys(all).length, 12 + 2);
  const pixels = async (hash: string) => { const { data, info } = await sharp(assets.get(hash)!.buf).raw().toBuffer({ resolveWithObject: true }); return { data, ch: info.channels }; };

  await t.command(gm, 'fog', 'enable', { on: true });
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 1024, h: 600 });
  let pb = t.projection(bora);
  const masked = inScene(pb.fog.fogtiles)['o0-0'];
  assert.ok(masked && masked.scale === 0.25, 'the half-revealed overview tile comes masked');
  const m = await pixels(masked.asset);
  let brightest = 0; for (let i = 0; i < m.data.length; i += m.ch) brightest = Math.max(brightest, m.data[i], m.data[i + 1], m.data[i + 2]); // colour, not alpha
  assert.ok(brightest < 10, `the white fogged area must not bleed into the revealed black (brightest ${brightest})`);
  assert.ok(!inScene(pb.map.tiles)['o0-0'] && !inScene(pb.map.tiles)['o1-0'], 'no overview tile goes plain');

  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 2048, h: 600 });
  pb = t.projection(bora);
  const plain = inScene(pb.map.tiles)['o0-0'];
  assert.ok(plain, 'the overview tile is fully revealed now');
  const p = await pixels(plain.asset);
  let reddest = 0; for (let i = 0; i < p.data.length; i += p.ch) reddest = Math.max(reddest, p.data[i] - p.data[i + 1]);
  assert.ok(reddest < 10, `the fogged red beyond the tile must not bleed into it (reddest ${reddest})`);
  // Red revealed next to fogged white, inside the uneven last tile: no white may tint the red.
  await t.command(gm, 'fog', 'reveal', { x: 2048, y: 0, w: 512, h: 600 });
  pb = t.projection(bora);
  const edge = inScene(pb.fog.fogtiles)['o1-0'];
  assert.ok(edge, 'the last overview tile comes masked');
  const e = await pixels(edge.asset);
  let tint = 0; for (let i = 0; i < e.data.length; i += e.ch) tint = Math.max(tint, e.data[i + 1], e.data[i + 2]);
  assert.ok(tint < 10, `the fogged white must not tint the revealed red (green/blue up to ${tint})`);
  for (const h of new Set(JSON.stringify(t.projection(gm)).match(/[0-9a-f]{64}/g) ?? [])) assert.equal(t.seesAsset(bora, h), JSON.stringify(pb).includes(h));
  t.close();
});

test('two JPEG maps that differ only under the fog look exactly the same to a player, pixel for pixel', async () => {
  const sharp = (await import('sharp')).default;
  const { Assets } = await import('../src/core/assets.ts');
  // 3001×700, revealed up to x 1000 and y 350 (not on JPEG block edges); beyond that, different noise per map.
  const W = 3001, H = 700;
  const seen = async (seed: number) => {
    const raw = Buffer.alloc(W * H * 3);
    for (let i = 0; i < raw.length; i++) { const p = Math.floor(i / 3), x = p % W, y = Math.floor(p / W); raw[i] = x < 1000 && y < 350 ? 90 + ((x + y) & 31) : ((x * seed + y * 31 + (i % 3) * 77) % 256); }
    const d = dir(), assets = new Assets(d), t = new Table(new Store(d), { assets });
    for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
    const jpg = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
    await t.command(gm, 'map', 'setMap', { asset: (assets.put(jpg) as { hash: string }).hash });
    await t.command(gm, 'map', 'setGrid', { size: 50 });
    await t.command(gm, 'fog', 'enable', { on: true });
    await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 1000, h: 350 });
    const p = t.projection(bora), images: Record<string, Buffer> = {};
    for (const [coll, recs] of [['tiles', p.map.tiles], ['fogtiles', p.fog.fogtiles]] as const) {
      for (const [id, r] of Object.entries(inScene(recs))) images[coll + ':' + id] = (await sharp(assets.get(r.asset)!.buf).raw().toBuffer());
    }
    t.close();
    return images;
  };
  const a = await seen(3), b = await seen(11);
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  assert.ok(Object.keys(a).some(k => k.startsWith('fogtiles:o')), 'an overview tile is among them');
  for (const k of Object.keys(a)) assert.ok(a[k].equals(b[k]), `${k}: the player's pixels depend on what is under the fog`);
});

test('reactions: an extension can respond to another one\'s change; clients hear about both together', async () => {
  const t = await table();
  await t.install(ext('echo', `export default { reactTo: ['dice'], react(ctx, ch) { if (ch.ext === 'dice') ctx.put('seen', 'last', ch.ops.length); } }`));
  const commits: string[] = [];
  t.onCommit = c => commits.push(c.ext);
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  assert.deepEqual(commits, ['dice', 'echo']);
  assert.equal(t.projection(gm).echo.seen.last, 1);
  t.close();
});

test('fog turned on before any map: the first map arrives fully fogged', async () => {
  const d = dir();
  const { Assets } = await import('../src/core/assets.ts');
  const assets = new Assets(d);
  const t = new Table(new Store(d), { assets });
  for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
  assert.deepEqual(await t.command(gm, 'fog', 'enable', { on: true }), { ok: true });
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 700, height: 700, channels: 3, background: '#7a9a5a' } }).png().toBuffer();
  await t.command(gm, 'map', 'setMap', { asset: (assets.put(png) as { hash: string }).hash });
  assert.equal(t.projection(bora).map.tiles, undefined);
  assert.equal(Object.keys(t.projection(gm).map.tiles).length, 4);
  t.close();
});

test('a visibility extension that fails to load leaves players seeing nothing, not everything', async () => {
  const d = dir();
  const t = await table(d);
  await t.install(ext('veil', `export default { commands: { on(ctx) { ctx.put('s', 'x', 1); } }, seeWhen: ['*'], see: () => false }`));
  await t.command(gm, 'veil', 'on', {});
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  assert.deepEqual(t.projection(bora), {});
  t.close();
  const t2 = await table(d);
  await t2.install(ext('veil', `throw new Error('broken')`));
  assert.deepEqual(t2.projection(bora), {}, 'fails closed');
  assert.ok(Object.keys(t2.projection(gm)).length > 0, 'the GM still sees the table');
  t2.close();
});

test('a write after the command has returned is an error, not silently lost', async () => {
  const t = await table();
  const statuses: ExtStatus[] = [];
  t.onStatus = s => statuses.push(s);
  await t.install(ext('late', `let saved; export default { commands: { go(ctx) { saved = ctx; }, later() { saved.put('a', 'b', 1); } } }`));
  await t.command(ayse, 'late', 'go', {});
  const r = await t.command(ayse, 'late', 'later', {});
  assert.equal(r.ok, false); assert.match((r as any).error, /await/);
  t.close();
});

test('assets: a player cannot unlock an image by writing its hash into something they can see', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const d = dir();
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: d, extDir: 'extensions', clientDir: 'dist/client' });
  const base = `http://127.0.0.1:${srv.port}`;
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#ff0000' } }).png().toBuffer();
  const up = await (await fetch(base + '/asset', { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: png })).json();
  const j = srv.ids.join(srv.ids.joinKey, 'Bora') as { user: User; token: string };
  const get = () => fetch(`${base}/asset/${up.hash}`, { headers: { authorization: 'Bearer ' + j.token } }).then(r => r.status);
  assert.equal(await get(), 404);
  await srv.table.command(j.user, 'chat', 'say', { text: up.hash });
  await srv.table.command(j.user, 'dice', 'roll', { expr: '1d4', label: up.hash });
  assert.equal(await get(), 404);
  assert.equal((await fetch(`${base}/asset/${up.hash}`, { headers: { authorization: 'Bearer ' + srv.ids.gmKey } })).status, 200);
  await srv.close();
});

test('sounds: the GM uploads one, it is served as audio only to whom a visible record names it; the map refuses it; other files are refused', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { silentWav } = await import('../src/agent/fake.ts');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir(), extDir: 'extensions', clientDir: 'dist/client' });
  const base = `http://127.0.0.1:${srv.port}`, gmAuth = { authorization: 'Bearer ' + srv.ids.gmKey };
  const up = await (await fetch(base + '/asset', { method: 'POST', headers: gmAuth, body: new Uint8Array(silentWav(0.5)) })).json();
  assert.match(up.hash, /^[0-9a-f]{64}$/); assert.equal(up.type, 'audio/wav');
  const mp3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64)]);
  assert.equal((await (await fetch(base + '/asset', { method: 'POST', headers: gmAuth, body: new Uint8Array(mp3) })).json()).type, 'audio/mpeg');
  assert.equal((await fetch(base + '/asset', { method: 'POST', headers: gmAuth, body: '<html>not a sound</html>' })).status, 400);
  const gmFetch = await fetch(`${base}/asset/${up.hash}`, { headers: gmAuth });
  assert.equal(gmFetch.headers.get('content-type'), 'audio/wav');
  const j = srv.ids.join(srv.ids.joinKey, 'Bora') as { user: User; token: string };
  assert.equal((await fetch(`${base}/asset/${up.hash}`, { headers: { authorization: 'Bearer ' + j.token } })).status, 404);
  const gm: User = { id: 'gm', name: 'GM', role: 'gm' };
  const r = await srv.table.command(gm, 'map', 'setMap', { asset: up.hash });
  assert.equal(r.ok, false, 'a sound is not a map');
  await srv.close();
});

test('server survives hostile input: null message, oversized frame, bad JSON, bad request line', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { WebSocket } = await import('ws');
  const { connect } = await import('node:net');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir(), extDir: 'extensions', clientDir: 'dist/client' });
  const url = `ws://127.0.0.1:${srv.port}/ws`;
  const hit = (payload: string) => new Promise<void>(res => { const w = new WebSocket(url); w.on('open', () => w.send(payload)); w.on('close', () => res()); w.on('error', () => res()); setTimeout(() => { w.terminate(); res(); }, 1000); });
  await hit('null'); await hit('42'); await hit('{bad'); await hit('x'.repeat(70 * 1024)); await hit(JSON.stringify({ t: 'cmd', ext: 'dice', name: '__defineGetter__' }));
  await new Promise<void>(res => { const s = connect(srv.port, '127.0.0.1', () => s.write('GET http://[ HTTP/1.1\r\nHost: x\r\n\r\n')); s.on('data', () => s.end()); s.on('close', () => res()); s.on('error', () => res()); });
  assert.equal((await fetch(`http://127.0.0.1:${srv.port}/`)).status, 200, 'still serving');
  await srv.close();
});

test('rejoining with the same name returns the same identity, unless that player is online', async () => {
  const { Identity } = await import('../src/server/identity.ts');
  const ids = new Identity(dir());
  const a = ids.join(ids.joinKey, 'Bora') as { user: User; token: string };
  const again = ids.join(ids.joinKey, '  bora ') as { user: User; token: string };
  assert.equal(again.user.id, a.user.id, 'same name (any case, extra spaces) is the same player');
  assert.deepEqual(ids.join(ids.joinKey, 'Bora', new Set([a.user.id])), { error: 'Bu adla biri zaten masada' });
  assert.deepEqual(ids.join(ids.joinKey, 'gm'), { error: 'Bu ad kullanılamaz' });
  assert.equal(ids.join('wrong-key', 'Cem'), undefined);
  assert.equal(ids.users().length, 2);
});

test('fake table: every built-in example scenario holds', async () => {
  const all = await readExtensions('extensions');
  const sources = all.flatMap(r => r.ok ? [r.source] : []);
  assert.equal(sources.length, all.length);
  const scenarios = [];
  for (const s of sources) { const b = await bundleScenarios(join('extensions', s.manifest.name)); if (b) scenarios.push({ ext: s.manifest.name, list: await loadScenarios(b) }); }
  assert.ok(scenarios.length >= 4);
  const results = await runScenarios(sources, scenarios);
  assert.deepEqual(results.filter(r => !r.ok), []);
});

test('fake table: a wrong result and a throwing reaction each fail their scenario, with the reason', async () => {
  const thrower = ext('thrower', `export default { reactTo: ['dice'], react() { throw new Error('REACT-BOOM') } }`);
  const results = await runScenarios([dice, thrower], [{ ext: 'dice', list: [
    { name: 'wrong total', async run(t) { t.dice(1, 1); await t.ok(t.player('A'), 'dice', 'roll', { expr: '2d6' }); assert.equal(t.list('dice', 'rolls')[0].data.total, 3); } },
    { name: 'reaction throws', async run(t) { await t.ok(t.player('A'), 'dice', 'roll', { expr: '1d6' }); } },
  ] }]);
  assert.equal(results[0].ok, false); assert.match(results[0].error!, /2 !== 3|Expected/);
  assert.equal(results[1].ok, false); assert.match(results[1].error!, /thrower.*REACT-BOOM/);
  assert.equal(results[1].changes.length, 1, 'the roll itself was still committed and is reported');
});

test('slow extensions: a command or reaction holding the table, or a slow visibility rule, is reported to the GM by name; the core\'s image work is not counted', async () => {
  const busy = (ms: number) => `const t0 = performance.now(); while (performance.now() - t0 < ${ms}) {}`;
  const d = dir();
  const { Assets } = await import('../src/core/assets.ts');
  const assets = new Assets(d);
  const t = new Table(new Store(d), { assets });
  const said: ExtStatus[] = [];
  t.onStatus = s => said.push(s);
  for (const n of ['map', 'tokens', 'fog']) await t.install(await readExtension('extensions/' + n));
  await t.install(dice);
  await t.install(ext('sluggish', `export default { commands: { go() { ${busy(150)} } }, reactTo: ['dice'], react() { ${busy(150)} } }`));
  await t.install(ext('peeker', `export default { seeWhen: ['*'], see() { ${busy(1)} return true } }`));
  const sharp = (await import('sharp')).default;
  const big = await sharp({ create: { width: 6000, height: 6000, channels: 3, background: '#7a9a5a' } }).jpeg().toBuffer();
  const started = performance.now();
  assert.deepEqual(await t.command(gm, 'map', 'setMap', { asset: (assets.put(big) as { hash: string }).hash }), { ok: true });
  assert.ok(performance.now() - started > 100, 'the image work itself takes a while');
  await t.command(gm, 'fog', 'enable', { on: true });
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 3000, h: 3000 });
  assert.deepEqual(said.filter(s => s.status === 'slow'), [], 'map and fog are not slow: their time is image work');
  assert.deepEqual(await t.command(gm, 'sluggish', 'go', {}), { ok: true });
  assert.ok(!said.some(s => s.status === 'slow'), 'one slow call could be a GC pause: not yet');
  await t.command(gm, 'dice', 'roll', { expr: '1d6' });
  await t.command(gm, 'sluggish', 'go', {});
  const slow = said.filter(s => s.status === 'slow');
  assert.equal(slow.length, 1, 'once a minute per extension');
  assert.equal(slow[0].name, 'sluggish'); assert.match(slow[0].reason!, /tepkide \d+ ms sürdü/, 'the second slow call in a row');
  assert.ok(t.notices().some(s => s.name === 'sluggish' && s.status === 'slow'), 'kept for a GM who reconnects');
  t.projection(gm);
  assert.ok(!said.some(s => s.name === 'peeker'), 'the GM\'s view asks no visibility rule');
  t.projection(ayse);
  const p = said.filter(s => s.name === 'peeker');
  assert.equal(p.length, 1); assert.equal(p[0].status, 'slow'); assert.match(p[0].reason!, /görünürlük kuralı/);
  assert.ok(!said.some(s => s.name === 'fog' || s.name === 'map'), 'only the one that was slow');
  t.close();
});

test('fake table: scenarios run among a few hundred background records; a slow visibility rule fails its scenario', async () => {
  const peeker = ext('peeker', `export default { seeWhen: ['x', 'y'], see() { const t0 = performance.now(); while (performance.now() - t0 < 0.2) {} return true } }`);
  const [r] = await runScenarios([dice, peeker], [{ ext: 'peeker', list: [{ name: 'nothing happens', async run() {} }] }]);
  assert.equal(r.ok, false); assert.match(r.error!, /peeker.*görünürlük kuralı/);
  assert.deepEqual(r.changes, [], 'the background is not reported as a change');
});

test('fake table: dice, clock and ids are repeatable', async () => {
  const run = async () => (await runScenarios([dice], [{ ext: 'dice', list: [{ name: 'x', run: async t => { for (let i = 0; i < 5; i++) await t.ok(t.gm, 'dice', 'roll', { expr: '3d20' }); } }] }]))[0].changes;
  assert.deepEqual(await run(), await run());
});

test('proposal: GM key required; scenarios rerun on the server; GM approves; stays installed after a restart', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { WebSocket } = await import('ws');
  const d = dir();
  let srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: d, extDir: 'extensions', clientDir: 'dist/client' });
  assert.equal(JSON.parse(readFileSync(join(d, 'server.json'), 'utf8')).port, srv.port);
  const notes: ExtensionSource = { manifest: { name: 'notes', version: '0.1.0', api: 1 }, rules: `export default { commands: { add(ctx, a) { if (ctx.user.role !== 'gm') return { error: 'GM only' }; ctx.put('notes', ctx.newId(), { text: String(a.text) }, { visibleTo: [] }); } } }` };
  const scenarios = [{ ext: 'notes', code: `export default [{ name: 'GM not ekleyince → oyuncu görmüyor', async run(t) { await t.ok(t.gm, 'notes', 'add', { text: 'gizli' }); if (t.sees(t.player('A'), 'notes', 'notes', 'id-1')) throw new Error('leak'); } }]` }];
  const post = (key: string, body: unknown) => fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + key }, body: JSON.stringify(body) });

  assert.equal((await post('nope', { sources: [notes], scenarios })).status, 403);
  const p1 = await post(srv.ids.gmKey, { sources: [notes], scenarios: [] });
  assert.equal(p1.status, 400, 'no scenarios, no proposal');

  const gm = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
  const inbox: any[] = [];
  gm.on('message', m => inbox.push(JSON.parse(String(m))));
  await new Promise(r => gm.on('open', r));
  gm.send(JSON.stringify({ t: 'hello', gmKey: srv.ids.gmKey }));
  const until = async (f: (m: any) => boolean) => { for (let i = 0; i < 100; i++) { const m = inbox.find(f); if (m) return m; await new Promise(r => setTimeout(r, 20)); } throw new Error('timeout'); };
  assert.deepEqual((await until(m => m.t === 'welcome')).proposals, []);

  const res = await post(srv.ids.gmKey, { sources: [notes], scenarios });
  const p = await res.json();
  assert.equal(res.status, 200);
  assert.equal(p.results[0].ok, true);
  assert.deepEqual(p.results[0].changes[0].visibleTo, []);
  assert.deepEqual(p.exts, [{ name: 'notes', version: '0.1.0' }]);
  assert.equal((await until(m => m.t === 'proposals' && m.list.length)).list[0].id, p.id);
  assert.equal(srv.table.statuses().some(s => s.name === 'notes'), false, 'nothing installed before approval');

  gm.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'approve' }));
  await until(m => m.t === 'proposal-result');
  assert.ok(srv.table.statuses().some(s => s.name === 'notes' && s.status === 'running'));
  assert.deepEqual(await srv.table.command({ id: 'gm', name: 'GM', role: 'gm' }, 'notes', 'add', { text: 'x' }), { ok: true });
  gm.close(); await srv.close();

  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: d, extDir: 'extensions', clientDir: 'dist/client' });
  assert.ok(srv.table.statuses().some(s => s.name === 'notes' && s.status === 'running'), 'approved extension survives a restart');
  // A proposal replacing a built-in says so.
  const dice2 = { ...dice, manifest: { ...dice.manifest, version: '9.0.0' } };
  const q = await (await post(srv.ids.gmKey, { sources: [dice2], scenarios: [{ ext: 'dice', code: `export default [{ name: 'x', run() {} }]` }] })).json();
  assert.deepEqual(q.exts, [{ name: 'dice', version: '9.0.0', replaces: dice.manifest.version }]);
  await srv.close();
});

test('proposals approved one after another: each goes in with one click while its scenarios still hold; one that a later install breaks asks again', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { WebSocket } = await import('ws');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir(), extDir: 'extensions', clientDir: 'dist/client' });
  const post = (body: unknown) => fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify(body) }).then(r => r.json());
  const plain = (name: string) => ({ manifest: { name, version: '0.1.0', api: 1 }, rules: `export default { commands: { hi(ctx) { ctx.put('x', 'y', { n: 1 }); } } }` });
  const check = (name: string, needs?: string) => ({ ext: name, code: `export default [{ name: '${name}', async run(t) { await t.ok(t.gm, '${name}', 'hi', {}); ${needs ? `if (t.list('${needs}', 'x').length) throw new Error('bozuldu');` : ''} } }]` });
  const a = await post({ sources: [plain('aa')], scenarios: [check('aa')] });
  const b = await post({ sources: [plain('bb')], scenarios: [check('bb')] });
  // cc's scenario fails once dd is on the table (dd writes on every command of cc's: a reaction).
  const c = await post({ sources: [plain('cc')], scenarios: [check('cc', 'dd')] });
  const dd = { manifest: { name: 'dd', version: '0.1.0', api: 1 }, rules: `export default { reactTo: ['cc'], react(ctx) { ctx.put('x', 'y', { n: 1 }); } }` };
  const d = await post({ sources: [dd], scenarios: [{ ext: 'dd', code: `export default [{ name: 'dd', run() {} }]` }] });
  const gm = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
  const inbox: any[] = [];
  gm.on('message', m => inbox.push(JSON.parse(String(m))));
  await new Promise(r => gm.on('open', r));
  gm.send(JSON.stringify({ t: 'hello', gmKey: srv.ids.gmKey }));
  const approve = async (id: string) => {
    gm.send(JSON.stringify({ t: 'proposal', id, action: 'approve' }));
    for (let i = 0; i < 300; i++) { const k = inbox.findIndex(m => m.t === 'proposal-result' && m.id === id); if (k >= 0) return inbox.splice(k, 1)[0]; await new Promise(r => setTimeout(r, 20)); }
    throw new Error('timeout');
  };
  assert.equal((await approve(a.id)).ok, true);
  assert.equal((await approve(b.id)).ok, true, 'the table changed, but b still holds: no second click');
  assert.equal((await approve(d.id)).ok, true);
  const r = await approve(c.id);
  assert.equal(r.ok, false, 'c no longer holds with dd installed');
  assert.match(r.error, /artık tutmuyor/);
  const running = srv.table.statuses().filter(s => s.status === 'running').map(s => s.name);
  for (const n of ['aa', 'bb', 'dd']) assert.ok(running.includes(n), n);
  assert.ok(!running.includes('cc'));
  gm.close(); await srv.close();
});

test('proposal scenarios run apart from the live table: no shared module state, a hang does not freeze it, bad files in data/extensions do not stop it', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const d = dir();
  mkdirSync(join(d, 'extensions'), { recursive: true });
  writeFileSync(join(d, 'extensions', 'null.json'), 'null');
  writeFileSync(join(d, 'extensions', 'empty.json'), '{}');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: d, extDir: 'extensions', clientDir: 'dist/client', proposalMs: 1500 });
  assert.ok(srv.table.statuses().some(s => s.status === 'stopped'), 'the GM sees the bad file');
  const gmU: User = { id: 'gm', name: 'GM', role: 'gm' };
  const counter: ExtensionSource = { manifest: { name: 'counter', version: '1.0.0', api: 1 }, rules: `let n = 0; export default { commands: { inc(ctx) { n++; ctx.put('c', 'n', { n }); } } }` };
  await srv.table.install(counter);
  await srv.table.command(gmU, 'counter', 'inc', {});
  const post = (body: unknown) => fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify(body) }).then(r => r.json());
  const probe: ExtensionSource = { manifest: { name: 'probe', version: '1.0.0', api: 1 }, rules: `export default {}` };
  const r1 = await post({ sources: [probe], scenarios: [{ ext: 'probe', code: `export default [{ name: 'inc five times', async run(t) { for (let i = 0; i < 5; i++) await t.ok(t.gm, 'counter', 'inc'); } }]` }] });
  assert.equal(r1.results[0].ok, true);
  await srv.table.command(gmU, 'counter', 'inc', {});
  assert.equal((srv.table.state.exts.counter.c.n.data as any).n, 2, 'the live counter was not touched by the scenarios');

  const started = Date.now();
  const r2 = await post({ sources: [probe], scenarios: [{ ext: 'probe', code: `export default [{ name: 'hang', run() { while (true) {} } }]` }] });
  assert.match(r2.error, /bitmedi/);
  assert.ok(Date.now() - started < 5000);
  assert.deepEqual(await srv.table.command(gmU, 'counter', 'inc', {}), { ok: true }, 'the table still answers');
  await srv.close();
  assert.ok(!existsSync(join(d, 'server.json')), 'no stale address after closing');
});

test('rollback: the GM sees what would be lost, then the table, its files and later installs return to before the install; survives a restart', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { WebSocket } = await import('ws');
  const { readdirSync } = await import('node:fs');
  const d = dir();
  const opts = { port: 0, host: '127.0.0.1', dataDir: d, extDir: 'extensions', clientDir: 'dist/client' };
  let srv = await startServer(opts);
  const gmU: User = { id: 'gm', name: 'GM', role: 'gm' };
  const post = (body: unknown) => fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify(body) }).then(r => r.json());
  const ok = (ext: string) => [{ ext, code: `export default [{ name: 'x', run() {} }]` }];
  const notes: ExtensionSource = { manifest: { name: 'notes', version: '0.1.0', api: 1 }, rules: `export default { commands: { add(ctx, a) { ctx.put('notes', ctx.newId(), { text: String(a.text) }); } } }` };
  const dice9 = { ...dice, manifest: { ...dice.manifest, version: '9.0.0' } };

  const gm = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
  const inbox: any[] = [];
  gm.on('message', m => inbox.push(JSON.parse(String(m))));
  await new Promise(r => gm.on('open', r));
  gm.send(JSON.stringify({ t: 'hello', gmKey: srv.ids.gmKey }));
  const until = async (f: (m: any) => boolean) => { for (let i = 0; i < 200; i++) { const k = inbox.findIndex(f); if (k >= 0) return inbox.splice(k, 1)[0]; await new Promise(r => setTimeout(r, 20)); } throw new Error('timeout'); };
  await until(m => m.t === 'welcome');
  const act = (id: string, action: string) => gm.send(JSON.stringify({ t: 'proposal', id, action }));

  await srv.table.command(ayse, 'dice', 'roll', { expr: '1d6' });               // before: kept
  const p1 = await post({ sources: [notes], scenarios: ok('notes') });
  act(p1.id, 'approve'); assert.equal((await until(m => m.t === 'proposal-result')).ok, true);
  await srv.table.command(ayse, 'dice', 'roll', { expr: '1d6' });               // after: lost
  await srv.table.command(gmU, 'notes', 'add', { text: 'n' });                   // after: lost
  const p2 = await post({ sources: [dice9], scenarios: ok('dice') });            // a later install, replacing a built-in
  act(p2.id, 'approve'); assert.equal((await until(m => m.t === 'proposal-result')).ok, true);
  await srv.table.command(ayse, 'dice', 'roll', { expr: '1d6' });               // after: lost
  assert.equal(srv.table.statuses().find(s => s.name === 'dice')!.version, '9.0.0');
  assert.deepEqual((await until(m => m.t === 'proposals' && m.installs.length === 2)).installs.map((i: any) => i.exts[0].name), ['notes', 'dice']);

  act(p1.id, 'loss');
  const loss = await until(m => m.t === 'loss');
  assert.equal(loss.total, 3);
  assert.deepEqual(loss.byExt, { dice: 2, notes: 1 });
  assert.deepEqual(loss.installs.map((e: any) => e.name), ['notes', 'dice']);

  act(p1.id, 'rollback');
  assert.equal((await until(m => m.t === 'proposal-result')).ok, true);
  const fresh = await until(m => m.t === 'welcome');
  assert.equal(Object.keys(fresh.state.dice.rolls).length, 1, 'clients get the rolled-back view');
  assert.equal(fresh.state.notes, undefined);
  assert.deepEqual(fresh.installs, []);
  assert.equal(srv.table.statuses().some(s => s.name === 'notes'), false);
  assert.equal(srv.table.statuses().find(s => s.name === 'dice')!.version, dice.manifest.version, 'the built-in is back');
  assert.deepEqual(readdirSync(join(d, 'extensions')), []);
  const undone = readdirSync(join(d, 'undone')).sort();
  assert.equal(undone.length, 2);
  const tail = undone.find(f => f.endsWith('.jsonl'))!, files = undone.find(f => f.endsWith('-extensions.json'))!;
  assert.ok(readFileSync(join(d, 'undone', tail), 'utf8').includes('"notes"'), 'the undone log entries are kept aside');
  const kept = JSON.parse(readFileSync(join(d, 'undone', files), 'utf8'));
  assert.ok(kept.files.notes.includes('"notes"') && kept.files.dice.includes('9.0.0'), 'so are the undone extensions');
  assert.ok(!existsSync(join(d, 'rollback.json')));
  const expected = structuredClone(srv.table.state);
  gm.close(); await srv.close();

  srv = await startServer(opts);
  assert.deepEqual(srv.table.state, expected, 'the rollback is what the log says now');
  assert.equal(srv.table.statuses().some(s => s.name === 'notes'), false);
  assert.deepEqual(await srv.table.command(ayse, 'dice', 'roll', { expr: '1d6' }), { ok: true }, 'the table goes on');
  await srv.close();
});

test('rollback never serves a player from a table without its visibility rules, even while modules load', async () => {
  const { MemoryStore } = await import('../src/core/store.ts');
  const t = new Table(new MemoryStore());
  const hider = (tag: string): ExtensionSource => ({ manifest: { name: 'hider', version: '1.0.0', api: 1 },
    rules: `await new Promise(r => setTimeout(r, 150)); export default { commands: { put(ctx) { ctx.put('secret', 'x', { v: 'SECRET' }); } }, seeWhen: ['*'], see: (u, rec) => rec.coll !== 'secret' } // ${tag}` });
  await t.install(hider('a'));
  const seq = await t.mark();
  await t.command(gm, 'hider', 'put', {});
  await t.command(gm, 'hider', 'put', {});
  const back = t.rollback(seq, [hider('b')]);
  let leaked = false;
  const watch = setInterval(() => { if (JSON.stringify(t.projection(ayse)).includes('SECRET')) leaked = true; }, 2);
  await back; clearInterval(watch);
  assert.equal(leaked, false);
  assert.equal(t.state.exts.hider?.secret, undefined);
});

test('a rollback cut short by a crash is finished when the server starts; a stale loss is refused', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { WebSocket } = await import('ws');
  const d = dir();
  const opts = { port: 0, host: '127.0.0.1', dataDir: d, extDir: 'extensions', clientDir: 'dist/client' };
  let srv = await startServer(opts);
  const gmU: User = { id: 'gm', name: 'GM', role: 'gm' };
  const notes: ExtensionSource = { manifest: { name: 'notes', version: '0.1.0', api: 1 }, rules: `export default { commands: { add(ctx) { ctx.put('notes', ctx.newId(), { t: 1 }); } } }` };
  const p = await (await fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify({ sources: [notes], scenarios: [{ ext: 'notes', code: `export default [{ name: 'x', run() {} }]` }] }) })).json();
  const gm = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
  const inbox: any[] = [];
  gm.on('message', m => inbox.push(JSON.parse(String(m))));
  await new Promise(r => gm.on('open', r));
  gm.send(JSON.stringify({ t: 'hello', gmKey: srv.ids.gmKey }));
  const until = async (f: (m: any) => boolean) => { for (let i = 0; i < 200; i++) { const k = inbox.findIndex(f); if (k >= 0) return inbox.splice(k, 1)[0]; await new Promise(r => setTimeout(r, 20)); } throw new Error('timeout'); };
  gm.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'approve' }));
  await until(m => m.t === 'proposal-result');
  // The GM is told nothing will be lost; meanwhile a note is added; the rollback must not go ahead.
  gm.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'loss' }));
  assert.equal((await until(m => m.t === 'loss')).total, 0);
  await srv.table.command(gmU, 'notes', 'add', {});
  gm.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'rollback', seen: 0 }));
  const again = await until(m => m.t === 'loss');
  assert.equal(again.total, 1); assert.match(again.note, /yeni işlemler/);
  assert.ok(srv.table.statuses().some(s => s.name === 'notes'), 'nothing was rolled back');
  gm.close(); await srv.close();

  // Crash right after the marker was written: nothing else happened yet.
  const cps = JSON.parse(readFileSync(join(d, 'checkpoints.json'), 'utf8'));
  writeFileSync(join(d, 'rollback.json'), JSON.stringify({ seq: cps[0].seq, keep: 0, files: { notes: null } }));
  srv = await startServer(opts);
  assert.equal(srv.table.statuses().some(s => s.name === 'notes'), false);
  assert.equal(srv.table.state.exts.notes, undefined);
  assert.deepEqual(JSON.parse(readFileSync(join(d, 'checkpoints.json'), 'utf8')), []);
  assert.ok(!existsSync(join(d, 'rollback.json')) && !existsSync(join(d, 'extensions', 'notes.json')));
  await srv.close();
});

test('export and import: the game, hidden information, images, players and extensions open on another installation exactly as they were', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { importTable } = await import('../src/server/transfer.ts');
  const { WebSocket } = await import('ws');
  const sharp = (await import('sharp')).default;
  const d1 = dir(), bare = dir(); // bare: another installation, without a single built-in extension
  let srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: d1, extDir: 'extensions', clientDir: 'dist/client' });
  const base = () => `http://127.0.0.1:${srv.port}`;
  const get = (path: string, key?: string) => fetch(base() + path, { headers: key ? { authorization: 'Bearer ' + key } : {} });
  const a = srv.ids.join(srv.ids.joinKey, 'Ayşe') as { user: User; token: string };
  const b = srv.ids.join(srv.ids.joinKey, 'Bora') as { user: User; token: string };
  const g: User = { id: 'gm', name: 'GM', role: 'gm' };
  const run = async (u: User, e: string, c: string, args: unknown) => assert.deepEqual(await srv.table.command(u, e, c, args), { ok: true }, `${e}.${c}`);

  // A game in progress, with everything a player must not see.
  const png = await sharp({ create: { width: 1000, height: 600, channels: 3, background: '#7a9a5a' } }).png().toBuffer();
  const up = await (await fetch(base() + '/asset', { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: png })).json();
  await run(g, 'fog', 'enable', { on: true });
  await run(g, 'map', 'setMap', { asset: up.hash });
  await run(g, 'fog', 'reveal', { x: 0, y: 0, w: 300, h: 300 });
  await run(g, 'tokens', 'add', { name: 'Gizli Ork', x: 100, y: 100, hidden: true });
  await run(g, 'tokens', 'add', { name: 'Sisteki Ork', x: 800, y: 400 });
  await run(a.user, 'tokens', 'add', { name: 'Ayşe', x: 900, y: 500 });
  await run(a.user, 'dice', 'roll', { expr: '1d20', hidden: true });
  await run(g, 'chat', 'say', { text: 'sadece Bora', to: b.user.id, toName: 'Bora' });
  // An extension the GM approved from an agent travels too, with its hidden data.
  const gm = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
  const inbox: any[] = [];
  gm.on('message', m => inbox.push(JSON.parse(String(m))));
  await new Promise(r => gm.on('open', r));
  gm.send(JSON.stringify({ t: 'hello', gmKey: srv.ids.gmKey }));
  const notes: ExtensionSource = { manifest: { name: 'notes', version: '0.3.0', api: 1 }, rules: `export default { commands: { add(ctx, a) { ctx.put('notes', ctx.newId(), { text: String(a.text) }, { visibleTo: [] }); } } }` };
  const p = await (await fetch(base() + '/proposals', { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify({ sources: [notes], scenarios: [{ ext: 'notes', code: `export default [{ name: 'x', run() {} }]` }] }) })).json();
  gm.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'approve' }));
  for (let i = 0; i < 200 && !inbox.some(m => m.t === 'proposal-result'); i++) await new Promise(r => setTimeout(r, 20));
  await run(g, 'notes', 'add', { text: 'hazine kapının arkasında' });
  gm.close();

  assert.equal((await get('/export')).status, 403);
  assert.equal((await get('/export', a.token)).status, 403, 'players cannot export: the file holds hidden information');
  const res = await get('/export', srv.ids.gmKey);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-disposition')!, /attachment; filename="masa-\d{12}\.theseus\.json"/);
  const file = await res.text();
  const before = { state: structuredClone(srv.table.state), gm: srv.table.projection(g), ayse: srv.table.projection(a.user), bora: srv.table.projection(b.user), statuses: srv.table.statuses() };
  const assetsBefore = Object.keys(JSON.parse(file).assets);
  assert.ok(assetsBefore.includes(up.hash), 'the map image');
  assert.ok(assetsBefore.length > 1, 'and the masked fog tiles');
  // A stopped extension's code could not go along: refused rather than leaving its rules behind.
  srv.table.fail('broken', '1.0.0', 'yüklenemedi');
  const refused = await get('/export', srv.ids.gmKey);
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /broken/);
  await srv.close();

  // An extension with data whose folder is gone: its code cannot go along, so the export says so here, not on the other machine.
  const gone = dir(), gd = dir();
  for (const n of ['dice', 'chat']) { mkdirSync(join(gone, n)); for (const f of ['manifest.json', 'rules.ts', 'ui.ts']) if (existsSync(join('extensions', n, f))) writeFileSync(join(gone, n, f), readFileSync(join('extensions', n, f))); }
  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: gd, extDir: gone, clientDir: 'dist/client' });
  await run(g, 'chat', 'say', { text: 'x' });
  await srv.close();
  rmSync(join(gone, 'chat'), { recursive: true });
  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: gd, extDir: gone, clientDir: 'dist/client' });
  try {
    const r = await get('/export', srv.ids.gmKey);
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /chat/);
  } finally { await srv.close(); }

  const d2 = join(dir(), 'oyun');
  const r = await importTable(file, d2, bare);
  assert.deepEqual(r.pinned.sort(), ['chat', 'dice', 'fog', 'map', 'notes', 'tokens'], 'with no built-ins here, every extension is kept from the file');
  await assert.rejects(importTable(file, d2, bare), /boş değil/, 'never over an existing game');
  const tampered = JSON.parse(file); tampered.assets[up.hash] = tampered.assets[up.hash].slice(0, -12) + 'AAAAAAAAAAA=';
  await assert.rejects(importTable(JSON.stringify(tampered), join(dir(), 'x'), bare), /Dosya bozuk/, 'a damaged image is refused');
  const noCode = JSON.parse(file); noCode.extensions = noCode.extensions.filter((s: any) => s.manifest.name !== 'fog');
  await assert.rejects(importTable(JSON.stringify(noCode), join(dir(), 'x'), bare), /"fog" eklentisinin verisi var ama kodu yok/, 'never without the rules for data it holds');
  assert.ok(!existsSync(join(dir(), 'x')));
  const d3 = join(dir(), 'oyun');
  assert.deepEqual((await importTable(file, d3, 'extensions')).pinned, ['notes'], 'same built-ins: only what differs is kept');

  srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: d2, extDir: bare, clientDir: 'dist/client' });
  try {
    assert.deepEqual(srv.table.state, before.state, 'the same state, hidden records included');
    const byName = (l: ExtStatus[]) => [...l].sort((x, y) => x.name.localeCompare(y.name));
    assert.deepEqual(byName(srv.table.statuses()), byName(before.statuses), 'the same extensions and versions, all running');
    assert.equal(srv.ids.byGmKey(JSON.parse(readFileSync(join(d1, 'table.json'), 'utf8')).gmKey), undefined, 'the old GM link does not open the new table');
    const a2 = srv.ids.join(srv.ids.joinKey, 'Ayşe') as { user: User; token: string };
    const b2 = srv.ids.join(srv.ids.joinKey, 'Bora') as { user: User; token: string };
    assert.equal(a2.user.id, a.user.id, 'a player rejoining by name is the same player');
    assert.deepEqual(srv.table.projection(g), before.gm);
    assert.deepEqual(srv.table.projection(a2.user), before.ayse, 'each player sees exactly what they saw');
    assert.deepEqual(srv.table.projection(b2.user), before.bora);
    assert.ok(!JSON.stringify(before.bora).includes('Gizli Ork') && !JSON.stringify(before.bora).includes('Sisteki Ork') && !JSON.stringify(before.bora).includes('hazine'));
    assert.equal((await get('/asset/' + up.hash, srv.ids.gmKey)).status, 200, 'the map image is there');
    assert.equal((await get('/asset/' + up.hash, a2.token)).status, 404, 'and still GM-only');
    const tile = Object.values((srv.table.projection(a2.user).fog as any).fogtiles as Record<string, any>)[0].asset;
    assert.equal((await get('/asset/' + tile, a2.token)).status, 200, 'the player\'s masked tile is there');
    assert.deepEqual(await srv.table.command(a2.user, 'dice', 'roll', { expr: '1d6' }), { ok: true }, 'the game goes on');
    assert.equal(srv.table.seq, JSON.parse(file).seq + 1, 'the log continues where the game was');
  } finally { await srv.close(); }
});

test('manifest: the API version is required and checked; hooks say what they are about; missing needs are shown', async () => {
  const t = await table();
  const statuses: ExtStatus[] = [];
  t.onStatus = s => statuses.push(s);
  const src = (name: string, manifest: object, rules = 'export default {}'): ExtensionSource => ({ manifest: { name, version: '1', ...manifest } as any, rules });
  await t.install(src('future', { api: 2 }));
  await t.install(src('loose', { api: 1 }, `export default { react() {} }`));
  await t.install(src('peek', { api: 1 }, `export default { see() { return true; } }`));
  assert.match(statuses.find(s => s.name === 'future')!.reason!, /API 2 için yazılmış; bu masa API 1/);
  assert.match(statuses.find(s => s.name === 'loose')!.reason!, /"reactTo" gerekli/);
  assert.match(statuses.find(s => s.name === 'peek')!.reason!, /"seeWhen" gerekli/);

  // A reaction is called only for the extensions it names; a see rule only for records with its fields.
  await t.install(src('onchat', { api: 1 }, `export default { reactTo: ['chat'], react(ctx) { ctx.put('n', 'x', { n: 1 }); } }`));
  await t.install(src('placed', { api: 1 }, `let asked = 0; export default { commands: { asked(ctx) { ctx.put('a', 'n', { asked }); } }, seeWhen: ['x', 'y'], see(u, rec) { asked++; return true; } }`));
  await t.command(ayse, 'dice', 'roll', { expr: '1d6' });
  assert.equal(t.state.exts.onchat, undefined, 'not called for a dice change');
  t.projection(bora);
  await t.command(gm, 'placed', 'asked', {});
  assert.equal((t.state.exts.placed.a.n.data as any).asked, 0, 'a roll has no x, y: the rule is never asked');

  // needs: an extension whose dependency is missing still runs, and the GM is told once.
  statuses.length = 0;
  await t.install(src('needy', { api: 1, needs: ['ghost'] }));
  await t.install(src('other', { api: 1 }));
  assert.deepEqual(statuses.filter(s => s.name === 'needy').map(s => s.status), ['missing'], 'told once, not on every install');
  assert.match(t.statuses().find(s => s.name === 'needy')!.reason!, /ghost/);
  await t.install(src('ghost', { api: 1 }));
  assert.equal(t.statuses().find(s => s.name === 'needy')!.status, 'running');
  // Not an error for export: nothing is lost by moving it.
  assert.deepEqual((await t.capture()).stopped.map(s => s.name).sort(), ['future', 'loose', 'peek']);
  t.close();
});

test('an extension saved before api existed loads with its old meaning; a stopped visibility rule blinds players instead of leaking', async () => {
  const t = await table();
  // Approved or exported before api 1: no api, a react and a see without reactTo/seeWhen.
  await t.install({ manifest: { name: 'old', version: '1' } as any, rules: `export default { react(ctx, c) { ctx.put('n', c.ext, { seen: true }); }, see: (u, rec) => !(rec.data && rec.data.label === 'GİZLİ') }` });
  assert.equal(t.statuses().find(s => s.name === 'old')!.status, 'running');
  await t.command(ayse, 'dice', 'roll', { expr: '1d6', label: 'GİZLİ' });
  assert.equal((t.state.exts.old.n.dice.data as any).seen, true, 'reacts to every change, as before');
  assert.equal(rolls(t, bora).length, 0, 'its see rule still applies to every record');
  // A rule with no data of its own that stops loading: players get nothing, not the hidden roll.
  const t2 = await table();
  await t2.command(ayse, 'dice', 'roll', { expr: '1d6', label: 'GİZLİ' });
  await t2.install(ext('veil', `export default { see: (u, rec) => !(rec.data && rec.data.label === 'GİZLİ') }`)); // api 1 without seeWhen: stopped
  assert.equal(t2.statuses().find(s => s.name === 'veil')!.status, 'stopped');
  assert.deepEqual(t2.projection(bora), {}, 'fail closed');
  t.close(); t2.close();
});

test('proposal replacing an extension others need: their scenarios run too, and show what it breaks', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir(), extDir: 'extensions', clientDir: 'dist/client' });
  try {
    // A "map" that keeps the name but drops every command: fog and tokens both need map.
    const hollow: ExtensionSource = { manifest: { name: 'map', version: '9.0.0', api: 1, slot: 'main' }, rules: 'export default {}' };
    const res = await fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify({ sources: [hollow], scenarios: [{ ext: 'map', code: `export default [{ name: 'x', run() {} }]` }] }) });
    const p = await res.json();
    assert.equal(res.status, 200, JSON.stringify(p));
    const byExt = (e: string) => p.results.filter((r: any) => r.ext === e);
    assert.equal(byExt('map').length, 1);
    assert.ok(byExt('fog').length > 0 && byExt('tokens').length > 0, 'the scenarios of what needs map were run');
    assert.ok(byExt('fog').some((r: any) => !r.ok && /map/.test(r.error)), 'fog\'s scenarios show it breaks');
    assert.equal(byExt('dice').length, 0, 'dice does not need map');
    const noApi = await fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify({ sources: [{ manifest: { name: 'z', version: '1' }, rules: 'export default {}' }], scenarios: [{ ext: 'z', code: 'export default []' }] }) });
    assert.match((await noApi.json()).error, /"api" yok/, 'a new extension must declare its api');
    const needy = await fetch(`http://127.0.0.1:${srv.port}/proposals`, { method: 'POST', headers: { authorization: 'Bearer ' + srv.ids.gmKey }, body: JSON.stringify({ sources: [{ manifest: { name: 'skip', version: '1', api: 1, needs: ['initiative'] }, rules: 'export default {}' }], scenarios: [{ ext: 'skip', code: 'export default []' }] }) });
    assert.match((await needy.json()).error, /kurulu değil: initiative/, 'what it needs must be installed or come along');
  } finally { await srv.close(); }
});

test('Tailscale Funnel: the lasting address joins the GM\'s player links; allowing Funnel, logging in and installing are asked of the GM; the GM\'s own Tailscale settings are left alone; closing the table closes the funnel, and a funnel left by a table killed outright is closed when it opens again', { skip: process.platform === 'win32' && 'the stand-in for tailscale is a shell script' }, async () => {
  const { openTable } = await import('../src/server/host.ts');
  const { WebSocket } = await import('ws');
  const { chmodSync } = await import('node:fs');
  // A stand-in for Tailscale's command line, printing what `tailscale funnel <port>` prints.
  const bin = dir(), seen = join(bin, 'seen');
  writeFileSync(seen, '');
  const cli = join(bin, 'tailscale');
  writeFileSync(cli, `#!/usr/bin/env node
const fs = require('node:fs');
const mode = fs.readFileSync(${JSON.stringify(join(bin, 'mode'))}, 'utf8').trim();
if (process.argv[3] === 'status') { console.log(mode === 'busy' ? '{"TCP":{"443":{"HTTPS":true}}}' : '{}'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(seen)}, process.argv.slice(2).join(' ') + '\\n');
if (mode === 'out') { console.error('Logged out.'); process.exit(1); }
process.on('SIGTERM', () => { fs.appendFileSync(${JSON.stringify(seen)}, 'closed\\n'); process.exit(0); });
const ok = () => console.log('Available on the internet:\\n\\nhttps://masa.tail1a2b.ts.net/\\n|-- proxy http://127.0.0.1:' + process.argv[3] + '\\n\\nPress Ctrl+C to exit.');
if (mode === 'allow') { console.log('Funnel is not enabled on your tailnet.\\nTo enable, visit:\\n\\n         https://login.tailscale.com/f/funnel?node=nABC\\n'); setTimeout(ok, 400); } else ok();
setInterval(() => {}, 1000);
`);
  chmodSync(cli, 0o755);
  const was = process.env.THESEUS_TAILSCALE;
  process.env.THESEUS_TAILSCALE = cli;
  const until = async (f: () => unknown, what: string) => { for (let i = 0; i < 150; i++) { if (f()) return; await new Promise(r => setTimeout(r, 20)); } throw new Error('timeout: ' + what); };
  // A funnel left behind by a table that was killed outright is closed when the table opens again.
  const data = dir();
  writeFileSync(join(bin, 'mode'), 'ok');
  const { spawn } = await import('node:child_process');
  const orphan = spawn(cli, ['funnel', '9'], { stdio: 'ignore' });
  writeFileSync(join(data, 'tunnel.pid'), String(orphan.pid));
  const orphanGone = new Promise(r => orphan.once('exit', r));
  orphan.unref(); setTimeout(() => orphan.kill('SIGKILL'), 10000).unref(); // never hang the tests
  await until(() => readFileSync(seen, 'utf8').includes('funnel 9'), 'orphan started');
  const host = await openTable({ port: 0, host: '127.0.0.1', dataDir: data, extDir: 'extensions', clientDir: 'dist/client', test: true });
  await orphanGone;
  assert.ok(!existsSync(join(data, 'tunnel.pid')));
  const need = () => host.tunnelNeed; // read fresh (it changes under the assertions)
  try {
    // Funnel not yet allowed on the tailnet: the GM gets the page to allow it; then the address comes.
    writeFileSync(join(bin, 'mode'), 'allow');
    const needs: string[] = [];
    host.onChange = () => { if (host.tunnelNeed?.url) needs.push(host.tunnelNeed.url); };
    host.startTunnel('tailscale');
    await until(() => host.tunnelUrl, 'funnel address');
    assert.equal(host.tunnelUrl, 'https://masa.tail1a2b.ts.net');
    assert.deepEqual([...new Set(needs)], ['https://login.tailscale.com/f/funnel?node=nABC']);
    assert.equal(host.tunnelNeed, undefined, 'nothing is asked once the funnel is open');
    assert.ok(readFileSync(seen, 'utf8').split('\n').includes(`funnel ${host.port}`), 'the funnel points at the table\'s port');
    assert.equal(readFileSync(join(data, 'tunnel.pid'), 'utf8').length > 0, true, 'its process is noted, for a table killed outright');

    const gm = new WebSocket(`ws://127.0.0.1:${host.port}/ws`);
    const inbox: any[] = [];
    gm.on('message', m => inbox.push(JSON.parse(String(m))));
    await new Promise(r => gm.on('open', r));
    gm.send(JSON.stringify({ t: 'hello', gmKey: host.gmKey }));
    await until(() => inbox.find(m => m.t === 'welcome'), 'welcome');
    assert.equal(inbox.find(m => m.t === 'welcome').links.bases[0], 'https://masa.tail1a2b.ts.net/', 'the lasting address is the first player link');
    gm.close();

    host.stopTunnel();
    await until(() => readFileSync(seen, 'utf8').split('closed').length === 3, 'funnel closed');
    assert.equal(host.tunnelUrl, undefined);
    assert.ok(!existsSync(join(data, 'tunnel.pid')));

    // Tailscale settings of the GM's own already on this computer: the table does not mix into them.
    writeFileSync(join(bin, 'mode'), 'busy');
    const before = readFileSync(seen, 'utf8');
    host.startTunnel('tailscale');
    await until(() => need() && !host.tunnelOn, 'refused');
    assert.match(need()!.text, /başka bir serve\/funnel ayarı/);
    assert.equal(readFileSync(seen, 'utf8'), before, 'no funnel was started');

    // Logged out of Tailscale: the GM is told to log in.
    writeFileSync(join(bin, 'mode'), 'out');
    host.startTunnel('tailscale');
    await until(() => !host.tunnelOn, 'funnel gave up');
    assert.match(need()?.text ?? '', /oturum açık değil/);

    // Not installed at all: the GM gets the download page.
    process.env.THESEUS_TAILSCALE = join(bin, 'yok');
    host.startTunnel('tailscale');
    await until(() => need()?.url === 'https://tailscale.com/download', 'install page');

    // Closing the table closes the funnel with it.
    process.env.THESEUS_TAILSCALE = cli;
    writeFileSync(join(bin, 'mode'), 'ok');
    host.startTunnel('tailscale');
    await until(() => host.tunnelUrl, 'funnel address again');
    await host.close();
    await until(() => readFileSync(seen, 'utf8').split('closed').length === 4, 'funnel closed with the table');
  } finally {
    if (was === undefined) delete process.env.THESEUS_TAILSCALE; else process.env.THESEUS_TAILSCALE = was;
    await host.close();
  }
});

test('the GM chooses the internet address from the table; a player cannot; everyone hears who is connected', async () => {
  const { startServer } = await import('../src/server/server.ts');
  const { WebSocket } = await import('ws');
  const asked: string[] = [];
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir: dir(), extDir: 'extensions', clientDir: 'dist/client', onTunnel: k => asked.push(k) });
  const open = async (hello: object) => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`), inbox: any[] = [];
    ws.on('message', m => inbox.push(JSON.parse(String(m))));
    await new Promise(r => ws.on('open', r));
    ws.send(JSON.stringify(hello));
    const until = async (f: (m: any) => boolean) => { for (let i = 0; i < 100; i++) { const m = [...inbox].reverse().find(f); if (m) return m; await new Promise(r => setTimeout(r, 20)); } throw new Error('timeout'); };
    return { ws, until };
  };
  const gm = await open({ t: 'hello', gmKey: srv.ids.gmKey });
  assert.equal((await gm.until(m => m.t === 'welcome')).links.tunnel.can, true);
  const ayse = await open({ t: 'join', joinKey: srv.ids.joinKey, name: 'Ayşe' });
  const me = (await ayse.until(m => m.t === 'welcome')).me;
  assert.equal((await ayse.until(m => m.t === 'welcome')).links, undefined, 'a player gets no links');
  await gm.until(m => m.t === 'users' && m.online.includes(me.id));

  ayse.ws.send(JSON.stringify({ t: 'tunnel', kind: 'tailscale' }));
  gm.ws.send(JSON.stringify({ t: 'tunnel', kind: 'nonsense' }));
  gm.ws.send(JSON.stringify({ t: 'tunnel', kind: 'tailscale' }));
  for (let i = 0; i < 50 && !asked.length; i++) await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(asked, ['tailscale'], "only the GM's valid choice reaches the host");

  ayse.ws.close();
  await gm.until(m => m.t === 'users' && !m.online.includes(me.id) && m.users.some((u: any) => u.id === me.id));
  gm.ws.close(); await srv.close();
});
