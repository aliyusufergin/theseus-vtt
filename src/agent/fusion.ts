// Command line for fusion: an agent makes a faster build of this table (core and extensions merged as it
// sees fit), checks that it behaves the same, measures it, and proposes it to the GM. See FUSION.md.
//
//   init <folder>        a working copy to fuse: this build's source and every extension installed on the
//                        table (built-ins, and those the GM approved later), with its own `npm run build`.
//   check <folder>       start the build's server (dist/server/main.js) with --test and run, over the network,
//                        the scenarios of every extension installed on the table (the build must report the same
//                        extensions at the same versions); then the end-to-end test against it: hidden
//                        information over the network, restarts, proposals and rollback, export, and going back
//                        to the standard build. --no-e2e skips the latter (it needs Playwright's Chromium).
//   propose <folder>     check, measure against this build (npm run bench -- --build), and send the build to
//                        the running table; the GM sees the results and decides.
//   [--data <dir>]       the table's data (default: ./data, or the desktop app's).
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readExtensions } from '../server/extensions.ts';
import { Proposals } from '../server/proposals.ts';
import type { ExtensionSource } from '../core/types.ts';
import { loadScenarios, runScenarios, type ScenarioResult } from './scenarios.ts';
import type { Scenario } from './fake.ts';
import { RemoteTable } from './remote.ts';
import { findTable, tableDataDir } from './live.ts';
import { Fusions } from '../server/fusion.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { data: { type: 'string' }, extensions: { type: 'string', default: 'extensions' }, json: { type: 'boolean' }, 'no-e2e': { type: 'boolean' } } });
const [cmd, folder] = positionals;
if (!['init', 'check', 'propose'].includes(cmd) || !folder) {
  console.error('kullanım:\n  npm run fuse -- init <klasör>\n  npm run fuse -- check <klasör>\n  npm run fuse -- propose <klasör>\n  (--data <masa verisi>: varsayılan ./data ya da bilgisayar uygulamasınınki)');
  process.exit(2);
}
const dataDir = tableDataDir(values.data);
const build = resolve(folder), serverJs = join(build, 'dist', 'server', 'main.js'), buildExt = join(build, 'extensions');

/** What is installed on the table: the built-ins, replaced by name by what the GM approved later (as the server does). */
async function installed(): Promise<ExtensionSource[]> {
  const approved = Proposals.installed(dataDir).flatMap(r => r.ok ? [r.source] : []);
  const names = new Set(approved.map(s => s.manifest.name));
  return [...(await readExtensions(values.extensions!)).flatMap(r => r.ok && !names.has(r.source.manifest.name) ? [r.source] : []), ...approved];
}

if (cmd === 'init') {
  if (existsSync(build) && readdirSync(build).length) { console.error(`${build} boş değil.`); process.exit(2); }
  mkdirSync(build, { recursive: true });
  for (const f of ['src', 'scripts', 'package.json', 'tsconfig.json', 'FUSION.md']) if (existsSync(f)) cpSync(f, join(build, f), { recursive: true });
  cpSync(values.extensions!, join(build, 'extensions'), { recursive: true });
  // Extensions the GM approved later are kept as bundled code; each goes in as a folder of plain JS,
  // replacing the built-in of the same name, as on the table.
  for (const r of Proposals.installed(dataDir)) if (r.ok) {
    const s = r.source, dir = join(build, 'extensions', s.manifest.name);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...s.manifest, rules: s.rules ? 'rules.js' : undefined, ui: s.ui ? 'ui.js' : undefined, scenarios: undefined }, null, 2));
    if (s.rules) writeFileSync(join(dir, 'rules.js'), s.rules);
    if (s.ui) writeFileSync(join(dir, 'ui.js'), s.ui);
  }
  symlinkSync(resolve('node_modules'), join(build, 'node_modules'), 'junction');
  console.log(`Çalışma kopyası hazır: ${build}\nOrada değiştir, \`npm run build\` ile derle, sonra: npm run fuse -- check ${folder}`);
  process.exit(0);
}

if (!existsSync(serverJs)) { console.error(`${serverJs} yok: önce sürümü derle (klasörde npm run build).`); process.exit(2); }

/** The scenarios of every installed extension over the network, then the end-to-end test, against the build. */
async function check() {
  const exts = await installed();
  const problems: string[] = [];
  // The build must carry the same extensions at the same versions: its data stays the standard build's.
  const probe = await RemoteTable.start(serverJs, buildExt, join(dataDir, 'extensions')).catch(e => { problems.push(String(e.message)); return undefined; });
  if (!probe) return { exts, problems, results: [] as ScenarioResult[], e2e: undefined };
  const reported = new Map(probe.statuses.map(s => [s.name, s]));
  await probe.close();
  for (const s of exts) {
    const r = reported.get(s.manifest.name);
    if (!r) problems.push(`${s.manifest.name}: sürümde yok`);
    else if (r.version !== s.manifest.version) problems.push(`${s.manifest.name}: masada ${s.manifest.version}, sürümde ${r.version}`);
    else if (r.status !== 'running') problems.push(`${s.manifest.name}: sürümde çalışmıyor (${r.status}${r.reason ? ': ' + r.reason : ''})`);
  }
  const scenarios: { ext: string; list: Scenario[] }[] = [];
  for (const s of exts) if (s.scenarios) {
    try { scenarios.push({ ext: s.manifest.name, list: await loadScenarios(s.scenarios) }); }
    catch (e) { problems.push(`${s.manifest.name}: senaryolar okunamadı: ${(e as Error).message}`); }
  }
  const results = await runScenarios(exts, scenarios, undefined, () => RemoteTable.start(serverJs, buildExt, join(dataDir, 'extensions')));
  // The end-to-end test, only when every scenario held (it takes a minute).
  let e2e: { ok: boolean; output: string } | undefined;
  if (!values['no-e2e'] && !problems.length && results.every(r => r.ok)) {
    if (!values.json) console.log('Uçtan uca deneme füzyonlu sürümle koşuyor (yaklaşık bir dakika)…');
    e2e = await run(['dist/test-e2e/e2e.js'], { THESEUS_BUILD: build }, !values.json);
    if (!e2e.ok) problems.push('uçtan uca deneme düştü:\n' + e2e.output.split('\n').filter(l => l.trim()).slice(-12).join('\n'));
  }
  return { exts, problems, results, e2e };
}

function run(script: string[], env: Record<string, string>, echo: boolean) {
  return new Promise<{ ok: boolean; output: string }>(res => {
    const p = spawn(process.execPath, script, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    p.stdout.on('data', b => { output += b; if (echo) process.stdout.write(b); });
    p.stderr.on('data', b => { output += b; });
    p.on('exit', code => res({ ok: code === 0, output }));
  });
}

function report(c: Awaited<ReturnType<typeof check>>) {
  for (const p of c.problems) console.log('✗ ' + p);
  let ext = '';
  for (const r of c.results) {
    if (r.ext !== ext) console.log(ext = r.ext);
    console.log(`  ${r.ok ? '✓' : '✗'} ${r.name} (${r.ms} ms)`);
    if (r.error) console.log(`      ${r.error}`);
  }
  const bad = c.results.filter(r => !r.ok).length;
  console.log(`\nFüzyonlu sürümde ${c.results.length - bad}/${c.results.length} senaryo tuttu${c.e2e ? `, uçtan uca deneme ${c.e2e.ok ? 'geçti' : 'DÜŞTÜ'}` : values['no-e2e'] ? ', uçtan uca deneme atlandı' : ''}${c.problems.length ? `; ${c.problems.length} sorun` : ''}.`);
}

/** The build as it will run: dist/ (no tests, no desktop app) and extensions/, read now and again before sending. */
function read() {
  const files: Record<string, string> = {};
  const add = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f), rel = relative(build, p).split('\\').join('/');
      if (f === 'node_modules' || /^dist\/(test|test-e2e|desktop)(\/|$)/.test(rel)) continue;
      if (statSync(p).isDirectory()) add(p); else files[rel] = readFileSync(p).toString('base64');
    }
  };
  add(join(build, 'dist')); add(buildExt);
  return files;
}

const files = cmd === 'propose' ? read() : {};
const c = await check();
const failed = !!c.problems.length || c.results.some(r => !r.ok);
if (cmd === 'check') {
  // Exit only once the output is written: a pipe takes 64 KB at a time, and exiting earlier cuts it there.
  const out = values.json ? JSON.stringify({ problems: c.problems, results: c.results, e2e: c.e2e }, null, 2) + '\n' : (report(c), '');
  await new Promise(done => process.stdout.write(out, done));
  process.exit(failed ? 1 : 0);
}

// propose
report(c);
if (failed || !c.e2e) { console.error('\nÖneri gönderilmedi: senaryoların hepsi ve uçtan uca deneme bu sürümde de tutmalı.'); process.exit(1); }
const table = await findTable(values.data);
if (!table) { console.error('\nAçık bir masa bulunamadı: önce masayı aç (`npm start` ya da bilgisayar uygulaması).'); process.exit(1); }
console.log('\nStandart sürümle karşılaştırmalı ölçüm (bir iki dakika)…');
const bench = await run(['dist/test-e2e/bench.js', '--build', build, '--json'], {}, false);
if (!bench.ok) { console.error('Ölçüm yapılamadı:\n' + bench.output.slice(-2000)); process.exit(1); }
const rows = JSON.parse(bench.output.slice(bench.output.indexOf('{'))).rows;
for (const r of rows) console.log(`  ${r.label}: ${r.standard} → ${r.fused} ${r.unit}${r.noise ? ' (fark yok)' : ` (${r.change < 0 ? '' : '+'}${Math.round(r.change * 100)}%)`}`);

// What was checked and measured is what is sent: a rebuild in the meantime would ship an unchecked build.
if (JSON.stringify(read()) !== JSON.stringify(files)) { console.error('\nSürüm denetim sırasında değişti; öneri gönderilmedi. Yeniden çalıştır: npm run fuse -- propose ' + folder); process.exit(1); }
const res = await fetch(`http://127.0.0.1:${table.port}/fusion`, {
  method: 'POST', headers: { authorization: 'Bearer ' + table.gmKey, 'content-type': 'application/json' },
  body: JSON.stringify({ files, meta: { exts: Fusions.installedNow(values.extensions!, dataDir).map(s => ({ name: s.split(' ')[0], version: s.split(' ')[1] })), check: { scenarios: c.results.length, failed: 0, e2e: true }, bench: rows, standard: Fusions.standardId(resolve('dist/server/main.js')) } }),
}).catch(() => undefined);
const body = res ? await res.json().catch(() => ({ error: 'HTTP ' + res.status })) : { error: 'masaya ulaşılamadı' };
if (body.error) { console.error('\nMasa öneriyi kabul etmedi: ' + body.error); process.exit(1); }
console.log('\nÖneri GM\'in ekranında onay bekliyor: ölçülen fark ve denetim sonucu orada. GM "Bu sürümle çalıştır" derse masa bu sürümle yeniden başlar; istediği an standart sürüme döner.');
