// Command line for fusion: an agent makes a faster build of this table (core and extensions merged as it
// sees fit); this checks that the build behaves the same. See FUSION.md.
//   check <build-folder> [--data <table data>]   start the build's server (dist/server/main.js) with --test and
//       run, over the network, the scenarios of every extension installed on the table; the build must report
//       the same extensions at the same versions. Then the end-to-end test (test/e2e.ts) against the build:
//       hidden information over the network, restarts, proposals and rollback, export, and the standard
//       build opening what the fused one left behind (--no-e2e skips it; needs Playwright's Chromium).
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readExtensions } from '../server/extensions.ts';
import { Proposals } from '../server/proposals.ts';
import { desktopDataDir } from '../server/places.ts';
import type { ExtensionSource } from '../core/types.ts';
import { loadScenarios, runScenarios, type ScenarioResult } from './scenarios.ts';
import type { Scenario } from './fake.ts';
import { RemoteTable } from './remote.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { data: { type: 'string' }, extensions: { type: 'string', default: 'extensions' }, json: { type: 'boolean' }, 'no-e2e': { type: 'boolean' } } });
const [cmd, folder] = positionals;
if (cmd !== 'check' || !folder) { console.error('kullanım:\n  npm run fuse -- check <sürüm-klasörü> [--data <masa verisi>]'); process.exit(2); }

const build = resolve(folder), serverJs = join(build, 'dist', 'server', 'main.js'), buildExt = join(build, 'extensions');
if (!existsSync(serverJs)) { console.error(`${serverJs} yok: önce sürümü derle (klasörde npm run build).`); process.exit(2); }

// What is installed on the table: the built-ins, replaced by name by what the GM approved later (as the server does).
const dataDir = values.data ?? ['data', desktopDataDir()].find(d => existsSync(join(d, 'table.json'))) ?? 'data';
const approved = Proposals.installed(dataDir).flatMap(r => r.ok ? [r.source] : []);
const names = new Set(approved.map(s => s.manifest.name));
const installed: ExtensionSource[] = [...(await readExtensions(values.extensions!)).flatMap(r => r.ok && !names.has(r.source.manifest.name) ? [r.source] : []), ...approved];

const problems: string[] = [];
// The build must carry the same extensions at the same versions: its data stays the standard build's.
const probe = await RemoteTable.start(serverJs, buildExt, join(dataDir, 'extensions')).catch(e => { console.error('✗ ' + e.message); process.exit(1); });
const reported = new Map(probe.statuses.map(s => [s.name, s]));
await probe.close();
for (const s of installed) {
  const r = reported.get(s.manifest.name);
  if (!r) problems.push(`${s.manifest.name}: sürümde yok`);
  else if (r.version !== s.manifest.version) problems.push(`${s.manifest.name}: masada ${s.manifest.version}, sürümde ${r.version}`);
  else if (r.status !== 'running') problems.push(`${s.manifest.name}: sürümde çalışmıyor (${r.status}${r.reason ? ': ' + r.reason : ''})`);
}

const scenarios: { ext: string; list: Scenario[] }[] = [];
for (const s of installed) if (s.scenarios) {
  try { scenarios.push({ ext: s.manifest.name, list: await loadScenarios(s.scenarios) }); }
  catch (e) { problems.push(`${s.manifest.name}: senaryolar okunamadı: ${(e as Error).message}`); }
}
const results: ScenarioResult[] = await runScenarios(installed, scenarios, undefined, () => RemoteTable.start(serverJs, buildExt, join(dataDir, 'extensions')));

// The end-to-end test, only when every scenario held (it takes a minute).
let e2e: { ok: boolean; output: string } | undefined;
if (!values['no-e2e'] && !problems.length && results.every(r => r.ok)) {
  if (!values.json) console.log('Uçtan uca deneme füzyonlu sürümle koşuyor (yaklaşık bir dakika)…');
  e2e = await new Promise(res => {
    const p = spawn(process.execPath, ['dist/test-e2e/e2e.js'], { env: { ...process.env, THESEUS_BUILD: build }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    p.stdout.on('data', b => { output += b; if (!values.json) process.stdout.write(b); });
    p.stderr.on('data', b => { output += b; });
    p.on('exit', code => res({ ok: code === 0, output: output.slice(-4000) }));
  });
  if (!e2e!.ok) problems.push('uçtan uca deneme düştü:\n' + e2e!.output.split('\n').filter(l => l.trim()).slice(-12).join('\n'));
}

if (values.json) console.log(JSON.stringify({ problems, results, e2e }, null, 2));
else {
  for (const p of problems) console.log('✗ ' + p);
  let ext = '';
  for (const r of results) {
    if (r.ext !== ext) console.log(ext = r.ext);
    console.log(`  ${r.ok ? '✓' : '✗'} ${r.name} (${r.ms} ms)`);
    if (r.error) console.log(`      ${r.error}`);
  }
  const bad = results.filter(r => !r.ok).length;
  console.log(`\nFüzyonlu sürümde ${results.length - bad}/${results.length} senaryo tuttu${e2e ? `, uçtan uca deneme ${e2e.ok ? 'geçti' : 'DÜŞTÜ'}` : values['no-e2e'] ? ', uçtan uca deneme atlandı' : ''}${problems.length ? `; ${problems.length} sorun` : ''}.`);
}
process.exit(problems.length || results.some(r => !r.ok) ? 1 : 0);
