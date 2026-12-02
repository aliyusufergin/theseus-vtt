// Command line for agents (and people) writing extensions.
//   test [folder…] [--json]   run the folders' scenarios on fake tables; with no folder, every
//                             extension in extensions/. The fake tables have every extension of
//                             extensions/ installed, with the given folders added or replacing
//                             one of the same name.
//   propose folder…           test, then send the extensions to the running table (this machine,
//                             --data ./data) for the GM to approve in the browser.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readExtension, readExtensions } from '../server/extensions.ts';
import { bundleScenarios, dependents, loadScenarios, newExtensionProblems, runScenarios, type ScenarioResult } from './scenarios.ts';
import type { ExtensionSource } from '../core/types.ts';
import type { Scenario } from './fake.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' }, extensions: { type: 'string', default: 'extensions' }, data: { type: 'string', default: 'data' } } });
const [cmd, ...folders] = positionals;

if (!(cmd === 'test' || (cmd === 'propose' && folders.length))) {
  console.error('kullanım:\n  npm run ext -- test [eklenti-klasörü…] [--json]\n  npm run ext -- propose eklenti-klasörü…');
  process.exit(2);
}

const sources = new Map<string, ExtensionSource>();
const tested: { ext: string; dir: string }[] = [];
let broken = false;
for (const r of await readExtensions(values.extensions!)) {
  if (r.ok) { sources.set(r.source.manifest.name, r.source); if (!folders.length) tested.push({ ext: r.source.manifest.name, dir: resolve(values.extensions!, r.source.manifest.name) }); }
  else if (!folders.length) { console.error(`✗ ${r.folder}: okunamadı: ${r.error}`); broken = true; }
}
for (const f of folders) {
  try {
    const s = await readExtension(f);
    sources.set(s.manifest.name, s);
    tested.push({ ext: s.manifest.name, dir: f });
  } catch (e) { console.error(`✗ ${f}: okunamadı: ${(e as Error).message}`); broken = true; }
}

const scenarios: { ext: string; list: Scenario[] }[] = [], bundled: { ext: string; code: string }[] = [];
for (const { ext, dir } of tested) {
  try {
    const b = await bundleScenarios(dir);
    if (b) { scenarios.push({ ext, list: await loadScenarios(b) }); bundled.push({ ext, code: b }); }
    else if (folders.length) { console.error(`✗ ${ext}: scenarios.ts yok`); broken = true; }
  } catch (e) { console.error(`✗ ${ext}: senaryolar okunamadı: ${(e as Error).message}`); broken = true; }
}

for (const p of newExtensionProblems(folders.length ? tested.map(t => sources.get(t.ext)!) : [], [...sources.values()])) { console.error('✗ ' + p); broken = true; }

// Installed extensions that need one of the tested ones: do they still hold with it?
if (folders.length) for (const d of dependents([...sources.values()], new Set(tested.map(t => t.ext)))) {
  try { scenarios.push({ ext: d.ext, list: await loadScenarios(d.code) }); }
  catch (e) { console.error(`✗ ${d.ext}: senaryolar okunamadı: ${(e as Error).message}`); broken = true; }
}

const results = await runScenarios([...sources.values()], scenarios);
if (values.json) console.log(JSON.stringify(results, null, 2));
else print(results);
const failed = broken || results.some(r => !r.ok);
if (cmd === 'test') process.exit(failed ? 1 : 0);

// propose
if (failed) { console.error('\nÖneri gönderilmedi: önce bütün senaryolar tutmalı.'); process.exit(1); }
const server = join(values.data!, 'server.json'), meta = join(values.data!, 'table.json');
if (!existsSync(server) || !existsSync(meta)) { console.error(`\nMasa bulunamadı (${values.data}): önce \`npm start\` ile masayı aç.`); process.exit(1); }
const { port } = JSON.parse(readFileSync(server, 'utf8')), { gmKey } = JSON.parse(readFileSync(meta, 'utf8'));
let res: Response;
try {
  res = await fetch(`http://127.0.0.1:${port}/proposals`, {
    method: 'POST', headers: { authorization: 'Bearer ' + gmKey, 'content-type': 'application/json' },
    body: JSON.stringify({ sources: tested.map(t => sources.get(t.ext)!), scenarios: bundled }),
  });
} catch { console.error(`\nMasaya ulaşılamadı (port ${port}): masa açık mı?`); process.exit(1); }
const body = await res.json().catch(() => ({ error: 'HTTP ' + res.status }));
if (body.error) { console.error('\nMasa öneriyi kabul etmedi: ' + body.error); process.exit(1); }
const onTable = body.results as ScenarioResult[];
const bad = onTable.filter(r => !r.ok);
console.log(`\nÖneri GM'in tarayıcısında onay bekliyor. Canlı masadaki eklentilerle ${onTable.length - bad.length}/${onTable.length} senaryo tuttu.`);
for (const r of bad) console.log(`  ✗ ${r.name}\n      ${r.error}`);
process.exit(bad.length ? 1 : 0);

function print(results: ScenarioResult[]) {
  let ext = '';
  for (const r of results) {
    if (r.ext !== ext) console.log((ext = r.ext) + (tested.some(t => t.ext === r.ext) ? '' : ' (buna bağlı, kurulu eklenti)'));
    console.log(`  ${r.ok ? '✓' : '✗'} ${r.name} (${r.ms} ms)`);
    if (r.error) console.log(`      ${r.error}`);
    for (const c of r.changes) {
      const what = c.after === undefined ? 'silindi' : c.before === undefined ? 'eklendi' : 'değişti';
      const who = c.visibleTo === undefined ? '' : c.visibleTo === 'all' ? ', herkes görür' : `, görebilen: GM${c.visibleTo.length ? ', ' + c.visibleTo.map(id => r.users[id] ?? id).join(', ') : ''}`;
      const data = JSON.stringify(c.after ?? c.before);
      console.log(`      ${what}: ${c.ext}/${c.coll}/${c.id}${who}  ${data.length > 160 ? data.slice(0, 157) + '…' : data}`);
    }
  }
  const bad = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} senaryo tuttu`);
}
