// The fusion check (npm run fuse -- check) against copies of this build: an unchanged copy holds; a copy
// that leaks a hidden roll, one whose core shows everyone everything, and one with a different extension
// version each fail. Extensions the GM installed later are checked too.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { readExtension } from '../src/server/extensions.ts';
import { Fusions } from '../src/server/fusion.ts';

const temps: string[] = [];
process.on('exit', () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
const temp = (p: string) => { const d = mkdtempSync(join(process.env.THESEUS_TMP ?? tmpdir(), p)); temps.push(d); return d; };

/** A copy of this build, as an agent's fused build would be laid out, changed by `edit`. */
function copy(edit: (dir: string) => void = () => {}) {
  const dir = temp('theseus-build-');
  for (const d of ['server', 'agent', 'client']) cpSync(resolve('dist', d), join(dir, 'dist', d), { recursive: true });
  cpSync(resolve('extensions'), join(dir, 'extensions'), { recursive: true });
  symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'junction');
  edit(dir);
  return dir;
}
const patch = (file: string, from: string, to: string) => {
  const s = readFileSync(file, 'utf8');
  assert.ok(s.includes(from), `${file} has ${from}`);
  writeFileSync(file, s.replace(from, to));
};

/** A table whose GM later installed the initiative example. */
const data = temp('theseus-data-');
mkdirSync(join(data, 'extensions'));
writeFileSync(join(data, 'extensions', 'initiative.json'), JSON.stringify(await readExtension('examples/initiative')));

async function check(build: string) {
  const r = await promisify(execFile)(process.execPath, ['dist/agent/fusion.js', 'check', build, '--data', data, '--json', '--no-e2e'], { maxBuffer: 1 << 24 }).catch(e => e);
  const out = JSON.parse(r.stdout) as { problems: string[]; results: { ext: string; name: string; ok: boolean; error?: string }[] };
  return { code: r.code ?? 0, ...out, failed: out.results.filter(x => !x.ok) };
}

// Each check starts a server per scenario; the four run side by side.
describe('fusion check', { concurrency: true }, () => {
test('an unchanged build holds every scenario, including an extension the GM installed later', async () => {
  const r = await check(copy());
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.failed, []);
  assert.ok(r.results.some(x => x.ext === 'initiative') && r.results.length >= 20, `${r.results.length} scenarios`);
  assert.equal(r.code, 0);
});

test('a build whose dice extension shows hidden rolls to everyone fails the hidden-roll scenario', async () => {
  const r = await check(copy(d => patch(join(d, 'extensions', 'dice', 'rules.ts'), "visibleTo: hidden ? [ctx.user.id] : 'all'", "visibleTo: 'all'")));
  assert.ok(r.failed.some(x => x.ext === 'dice' && /gizli/.test(x.name)), JSON.stringify(r.failed));
  assert.equal(r.code, 1);
});

test('a build whose core lets everyone see everything fails', async () => {
  const r = await check(copy(d => patch(join(d, 'dist', 'server', 'main.js'), 'return user.role === "gm" || vis2 === "all" || vis2.includes(user.id);', 'return true;')));
  assert.ok(r.failed.length >= 3, JSON.stringify(r.failed.map(x => x.name)));
  assert.equal(r.code, 1);
});

test('a build with another version of an extension is refused', async () => {
  const v = JSON.parse(readFileSync('extensions/chat/manifest.json', 'utf8')).version as string;
  const r = await check(copy(d => patch(join(d, 'extensions', 'chat', 'manifest.json'), `"version": "${v}"`, '"version": "9.9.9"')));
  assert.ok(r.problems.some(p => p.includes(`chat: masada ${v}, sürümde 9.9.9`)), JSON.stringify(r.problems));
  assert.equal(r.code, 1);
});
});

// ---- Running on a fused build: the GM chooses it, goes back with one click, and a crash goes back by itself.
/** The table's GM connection: what the welcome says about fused builds. Retries while the table restarts. */
async function gmView(data: string): Promise<{ list: { id: string; status: string; reason?: string }[]; fused: string | null; ws: WebSocket }> {
  for (const end = Date.now() + 20000; ; await new Promise(r => setTimeout(r, 100))) {
    try {
      const { port } = JSON.parse(readFileSync(join(data, 'server.json'), 'utf8')), { gmKey } = JSON.parse(readFileSync(join(data, 'table.json'), 'utf8'));
      return await new Promise((res, rej) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
        ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', gmKey })));
        ws.on('error', rej);
        ws.once('message', raw => { const m = JSON.parse(String(raw)); m.t === 'welcome' ? res({ ...m.fusions, ws }) : rej(new Error(m.t)); });
      });
    } catch (e) { if (Date.now() > end) throw e; }
  }
}
async function until<T>(f: () => Promise<T>, ok: (v: T) => boolean): Promise<T> {
  for (const end = Date.now() + 20000; ; await new Promise(r => setTimeout(r, 200))) {
    const v = await f();
    if (ok(v)) return v;
    (v as any).ws?.close();
    if (Date.now() > end) throw new Error('beklenen durum gelmedi: ' + JSON.stringify({ ...v, ws: undefined }));
  }
}
/** As `npm run fuse -- propose` sends it. */
async function propose(data: string, build: string) {
  const files: Record<string, string> = {};
  const add = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) add(p); else files[relative(build, p).split('\\').join('/')] = readFileSync(p).toString('base64'); } };
  add(join(build, 'dist', 'server')); add(join(build, 'dist', 'client')); add(join(build, 'extensions'));
  const { port } = JSON.parse(readFileSync(join(data, 'server.json'), 'utf8')), { gmKey } = JSON.parse(readFileSync(join(data, 'table.json'), 'utf8'));
  const meta = { exts: Fusions.installedNow('extensions', data).map(s => ({ name: s.split(' ')[0], version: s.split(' ')[1] })), check: { scenarios: 1, failed: 0, e2e: true }, bench: [], standard: Fusions.standardId('dist/server/main.js') };
  const r = await fetch(`http://127.0.0.1:${port}/fusion`, { method: 'POST', headers: { authorization: 'Bearer ' + gmKey }, body: JSON.stringify({ files, meta }) });
  return r.json() as Promise<{ id?: string; error?: string }>;
}

test('the table runs on the build the GM chose, goes back to standard from the GM\'s screen, and by itself when the build crashes', async () => {
  const data = temp('theseus-fused-');
  const table = spawn(process.execPath, ['dist/server/main.js', '--port', '0', '--data', data], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = ''; table.stderr.on('data', b => { err += b; });
  try {
    let v = await gmView(data);
    assert.equal(v.fused, null);
    // A message with a bad id never reaches outside data/builds.
    v.ws.send(JSON.stringify({ t: 'fusion', action: 'reject', id: '..' }));
    v.ws.send(JSON.stringify({ t: 'fusion', action: 'reject', id: '' }));
    await new Promise(r => setTimeout(r, 300));
    assert.ok(existsSync(join(data, 'table.json')));
    const { id } = await propose(data, copy());
    assert.ok(id);
    v.ws.close();
    v = await until(() => gmView(data), x => x.list.some(b => b.id === id));
    v.ws.send(JSON.stringify({ t: 'fusion', action: 'approve', id }));
    v = await until(() => gmView(data), x => x.fused === id);
    // While on it, the table refuses another proposal.
    assert.match((await propose(data, copy())).error ?? '', /standart sürüme dönmeli/);
    // and installing or rolling back extensions, which would change what the build was checked with.
    for (const action of ['approve', 'rollback']) {
      const got = new Promise<any>(r => v.ws.on('message', raw => { const m = JSON.parse(String(raw)); if (m.t === 'proposal-result') r(m); }));
      v.ws.send(JSON.stringify({ t: 'proposal', action, id: 'x' }));
      assert.match((await got).error, /önce standart sürüme dön/);
    }
    v.ws.send(JSON.stringify({ t: 'fusion', action: 'standard' }));
    v = await until(() => gmView(data), x => x.fused === null);
    assert.ok(!existsSync(join(data, 'build.json')) || JSON.parse(readFileSync(join(data, 'build.json'), 'utf8')).active === null);

    // A build that dies a few seconds in: the table comes back on the standard build and says why.
    const crashy = copy(d => { const f = join(d, 'dist', 'server', 'main.js'); writeFileSync(f, readFileSync(f, 'utf8') + '\nif (process.argv.includes("--fused")) setTimeout(() => process.exit(3), 2000);\n'); });
    const bad = (await propose(data, crashy)).id!;
    v.ws.send(JSON.stringify({ t: 'fusion', action: 'approve', id: bad }));
    v.ws.close();
    v = await until(() => gmView(data), x => x.fused === bad);
    v.ws.close();
    v = await until(() => gmView(data), x => x.fused === null);
    assert.match(v.list.find(b => b.id === bad)?.reason ?? '', /durdu \(kod 3\)/);
    v.ws.close();

    // A build that hangs: closing the table still stops it (it ignores the polite ways) and frees the port.
    const stuck = copy(d => { const f = join(d, 'dist', 'server', 'main.js'); writeFileSync(f, readFileSync(f, 'utf8') + '\nif (process.argv.includes("--fused")) setTimeout(() => { for (;;) {} }, 1000);\n'); });
    const hung = (await propose(data, stuck)).id!;
    v = await gmView(data);
    v.ws.send(JSON.stringify({ t: 'fusion', action: 'approve', id: hung }));
    v.ws.close();
    v = await until(() => gmView(data), x => x.fused === hung);
    v.ws.close();
    const hungPort = JSON.parse(readFileSync(join(data, 'server.json'), 'utf8')).port;
    await new Promise(r => setTimeout(r, 1500));
    const t0 = Date.now(), gone = new Promise(r => table.once('exit', r)); table.kill('SIGTERM'); await gone;
    assert.ok(Date.now() - t0 < 14000, 'closed in ' + (Date.now() - t0) + ' ms');
    await assert.rejects(fetch(`http://127.0.0.1:${hungPort}/`, { signal: AbortSignal.timeout(1000) }), 'the hung build is gone');

    // Theseus was updated since the GM chose a build: the table opens on the standard build and says why.
    const metaFile = join(data, 'builds', id!, 'meta.json');
    writeFileSync(metaFile, JSON.stringify({ ...JSON.parse(readFileSync(metaFile, 'utf8')), standard: 'eski-surum' }));
    writeFileSync(join(data, 'build.json'), JSON.stringify({ active: id }));
    const again = spawn(process.execPath, ['dist/server/main.js', '--port', '0', '--data', data], { stdio: ['ignore', 'ignore', 'inherit'] });
    try {
      v = await gmView(data);
      assert.equal(v.fused, null);
      assert.match(v.list.find(b => b.id === id)?.reason ?? '', /güncellendi/);
      // and the GM cannot choose it again without a new check
      const refused = new Promise<any>(r => v.ws.on('message', raw => { const m = JSON.parse(String(raw)); if (m.t === 'proposal-result') r(m); }));
      v.ws.send(JSON.stringify({ t: 'fusion', action: 'approve', id }));
      assert.match((await refused).error, /güncellendi/);
      // Extensions installed after a proposal were never checked on it: it cannot be chosen.
      const fresh = (await propose(data, copy())).id!;
      mkdirSync(join(data, 'extensions'), { recursive: true });
      writeFileSync(join(data, 'extensions', 'initiative.json'), JSON.stringify(await readExtension('examples/initiative')));
      const refused2 = new Promise<any>(r => v.ws.on('message', raw => { const m = JSON.parse(String(raw)); if (m.t === 'proposal-result') r(m); }));
      v.ws.send(JSON.stringify({ t: 'fusion', action: 'approve', id: fresh }));
      assert.match((await refused2).error, /eklentiler/);
      v.ws.close();
    } finally { const g = new Promise(r => again.once('exit', r)); again.kill('SIGTERM'); await g; }
  } catch (e) { throw new Error(String(e) + '\n' + err.slice(-2000)); }
  finally { if (table.exitCode === null && !table.signalCode) { const gone = new Promise(r => table.once('exit', r)); table.kill('SIGTERM'); await gone; } }
});
