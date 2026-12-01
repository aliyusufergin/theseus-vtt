import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Table, type Commit } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { readExtension, readExtensions } from '../src/server/extensions.ts';
import type { ExtensionSource, ExtStatus, User } from '../src/core/types.ts';

const gm: User = { id: 'gm', name: 'GM', role: 'gm' };
const ayse: User = { id: 'p-ayse', name: 'Ayşe', role: 'player' };
const bora: User = { id: 'p-bora', name: 'Bora', role: 'player' };
const dice = await readExtension('extensions/dice');
/** rules: an ES module source, as the loader would produce after bundling. */
const ext = (name: string, rules: string): ExtensionSource => ({ manifest: { name, version: '1.0.0' }, rules });
const dir = () => mkdtempSync(join(tmpdir(), 'alice-vtt-'));

async function table(d = dir(), opts = {}) {
  const t = new Table(new Store(d), opts);
  await t.install(dice);
  return t;
}
const rolls = (t: Table, u: User) => Object.values((t.projection(u).dice?.rolls ?? {}) as Record<string, any>);

test('public roll reaches everyone; tagged with extension and version in the log', async () => {
  const d = dir(); const t = await table(d);
  assert.deepEqual(await t.command(ayse, 'dice', 'roll', { expr: '2d6+1' }), { ok: true });
  for (const u of [gm, ayse, bora]) assert.equal(rolls(t, u).length, 1);
  const r = rolls(t, bora)[0];
  assert.equal(r.rolls.length, 2); assert.equal(r.total, r.rolls[0] + r.rolls[1] + 1);
  const log = readFileSync(join(d, 'log.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(log[0].kind, 'install');
  assert.equal(log[1].ext, 'dice'); assert.match(log[1].v, /^0\.2\.0\+[0-9a-f]{12}$/); assert.equal(log[1].by, 'p-ayse');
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
  await t.install({ manifest: { name: 'dice', version: '9.0.0' }, rules:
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
  mk('dice', { 'manifest.json': JSON.stringify({ name: 'dice', version: '1', rules: 'rules.js' }), 'rules.js': "export default { commands: { roll(ctx) { ctx.put('rolls', 'x', 1); } } }" });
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
  assert.equal(pb().map.tiles, undefined, 'all fogged: no tiles');
  assert.equal(pb().map.source, undefined, 'the full image is GM-only');
  assert.deepEqual(names(), ['Bora'], 'own token stays visible in fog');
  assert.equal(Object.keys(t.projection(gm).map.tiles).length, 4);
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 300, h: 300 });
  assert.equal(pb().map.tiles, undefined, 'no tile is fully revealed');
  assert.deepEqual(Object.keys(pb().fog.fogtiles), ['0-0'], 'the partly revealed tile comes masked');
  await t.command(gm, 'fog', 'reveal', { x: 0, y: 0, w: 1000, h: 600 });
  assert.equal(Object.keys(pb().map.tiles).length, 4);
  assert.equal(pb().fog.fogtiles, undefined);
  assert.deepEqual(names(), ['Bora', 'Ork']);
  // A new map arrives fully fogged even though the old one was revealed.
  const png2 = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#335577' } }).png().toBuffer();
  await t.command(gm, 'map', 'setMap', { asset: (assets.put(png2) as { hash: string }).hash });
  assert.equal(pb().map.tiles, undefined, 'new map starts fogged');
  t.close();
});

test('reactions: an extension can respond to another one\'s change; clients hear about both together', async () => {
  const t = await table();
  await t.install(ext('echo', `export default { react(ctx, ch) { if (ch.ext === 'dice') ctx.put('seen', 'last', ch.ops.length); } }`));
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
  await t.install(ext('veil', `export default { commands: { on(ctx) { ctx.put('s', 'x', 1); } }, see: () => false }`));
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
