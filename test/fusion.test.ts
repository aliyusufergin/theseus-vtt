// The fusion check (npm run fuse -- check) against copies of this build: an unchanged copy holds; a copy
// that leaks a hidden roll, one whose core shows everyone everything, and one with a different extension
// version each fail. Extensions the GM installed later are checked too.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { readExtension } from '../src/server/extensions.ts';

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
  const r = await check(copy(d => patch(join(d, 'extensions', 'chat', 'manifest.json'), '"version": "0.1.0"', '"version": "0.1.1"')));
  assert.ok(r.problems.some(p => /chat: masada 0\.1\.0, sürümde 0\.1\.1/.test(p)), JSON.stringify(r.problems));
  assert.equal(r.code, 1);
});
});
