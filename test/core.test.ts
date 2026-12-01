import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Table, type Commit } from '../src/core/table.ts';
import { Store } from '../src/core/store.ts';
import { projectOps } from '../src/core/visibility.ts';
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
  const c = commits[0];
  assert.equal(projectOps(bora, c.ext, c.ops, c.before).length, 0);
  assert.equal(projectOps(ayse, c.ext, c.ops, c.before).length, 1);
  t.close();
});

test('a record that becomes hidden is removed from a player who could see it', () => {
  const before = { rolls: { x: { data: 1, visibleTo: 'all' as const } } };
  const ops = projectOps(bora, 'dice', [{ op: 'put', coll: 'rolls', id: 'x', data: 2, visibleTo: ['p-ayse'] }], before);
  assert.deepEqual(ops, [{ op: 'del', ext: 'dice', coll: 'rolls', id: 'x' }]);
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
