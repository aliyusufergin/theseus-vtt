// Command line for agents (and people) writing extensions.
//   test [folder…] [--json]   run the folders' scenarios on fake tables; with no folder, every
//                             extension in extensions/. The fake tables have every extension of
//                             extensions/ installed, with the given folders added or replacing
//                             one of the same name.
//                             Extensions with a UI are also opened in a headless browser at the end of
//                             each scenario, as the GM and as each player (--no-ui skips this).
//   propose folder…           test, then send the extensions to the running table (this machine,
//                             --data ./data, or else the table the desktop app opened) for the GM
//                             to approve in the browser.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readExtension, readExtensions } from '../server/extensions.ts';
import { bundleScenarios, dependents, loadScenarios, newExtensionProblems, runScenarios, type ScenarioResult } from './scenarios.ts';
import type { ExtensionSource } from '../core/types.ts';
import type { Scenario } from './fake.ts';
import { UiCheck } from './ui-check.ts';
import { desktopDataDir } from '../server/places.ts';

const { positionals, values } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' }, 'no-ui': { type: 'boolean' }, extensions: { type: 'string', default: 'extensions' }, data: { type: 'string' } } });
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

// The UI of the extensions being tried, on the table each of their scenarios left behind.
const withUi = new Set(tested.filter(t => sources.get(t.ext)?.ui !== undefined).map(t => t.ext));
let ui: UiCheck | undefined;
if (withUi.size && !values['no-ui']) {
  const u = await UiCheck.open();
  if ('error' in u) { console.error('✗ arayüz sınanamadı: ' + u.error); broken = true; } else ui = u;
}
const results = await runScenarios([...sources.values()], scenarios, async (t, r, i) => {
  if (!ui || !withUi.has(r.ext) || r.error?.includes('saniyede bitmedi')) return; // a timed-out scenario is still running
  r.ui = await ui.look(t, r.ext, String(i + 1).padStart(2, '0'));
  const bad = r.ui.filter(l => l.errors.length).map(l => `${l.user}: ${l.errors.join(' | ')}`);
  if (bad.length) { r.ok = false; r.error = (r.error ? r.error + '; ' : '') + 'arayüz hatası: ' + bad.join('; '); }
});
await ui?.close();
if (values.json) console.log(JSON.stringify(results, null, 2));
else print(results);
const failed = broken || results.some(r => !r.ok);
if (cmd === 'test') process.exit(failed ? 1 : 0);

// propose
if (failed) { console.error('\nÖneri gönderilmedi: önce bütün senaryolar tutmalı.'); process.exit(1); }
// The table running on this machine: --data, or ./data, or the one the desktop app opened. A server.json
// can outlive a crash, so the port must answer as this very table (its manifest echoes only its own join key)
// before the GM key is sent there.
const live = async (dir: string) => {
  try {
    const { port } = JSON.parse(readFileSync(join(dir, 'server.json'), 'utf8')), { joinKey } = JSON.parse(readFileSync(join(dir, 'table.json'), 'utf8'));
    const r = await fetch(`http://127.0.0.1:${port}/manifest.webmanifest?join=${encodeURIComponent(joinKey)}`, { signal: AbortSignal.timeout(3000) });
    return (await r.json()).start_url === '/#join=' + joinKey ? port as number : undefined;
  } catch { return undefined; }
};
let found: { dir: string; port: number } | undefined;
for (const dir of values.data ? [values.data] : ['data', desktopDataDir()]) { const port = await live(dir); if (port) { found = { dir, port }; break; } }
if (!found) { console.error(`\nAçık bir masa bulunamadı (${values.data ?? 'data/ ya da bilgisayar uygulaması'}): önce masayı aç (\`npm start\` ya da bilgisayar uygulaması).`); process.exit(1); }
const { port } = found, { gmKey } = JSON.parse(readFileSync(join(found.dir, 'table.json'), 'utf8'));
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
    for (const l of r.ui ?? [])
      console.log(`      arayüz, ${l.user}${l.user === 'GM' ? '' : ' (telefon)'}: ${l.panel ? 'panelde bir şey var' : 'panel boş'}, ${l.drew ? 'haritaya çizdi' : 'haritaya çizmedi'}${l.errors.length ? ', HATA' : ''}  ${l.shot}`);
  }
  const bad = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} senaryo tuttu`);
  if (results.some(r => r.ui)) console.log(`Arayüz görüntüleri: ${ui!.folder} (her senaryonun sonunda GM'in ve oyuncuların ekranı; bak ve beklediğin gibi mi kontrol et)`);
}
