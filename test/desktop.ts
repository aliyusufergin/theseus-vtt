// The desktop app, driven for real: open a table from the start screen as the GM, a player joins
// with the link the GM's screen shows, a second app joins as a player by pasting the link, an agent's
// proposal finds the app's table, the table runs on a fused build and goes back to the standard one from
// the app's menu, and the table's pages cannot use the app's own functions.
// Run: npm run test:desktop   (Linux without a display: runs Electron with --ozone-platform=headless)
//      THESEUS_APP=<packaged app's executable> npm run test:desktop   tests a packaged build instead.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Fusions } from '../src/server/fusion.ts';
import { _electron as electron, chromium, type ElectronApplication } from 'playwright';

const temps: string[] = [];
const temp = (p: string) => { const d = mkdtempSync(join(process.env.THESEUS_TMP ?? tmpdir(), p)); temps.push(d); return d; };
process.on('exit', () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
const step = (s: string) => console.log('✔ ' + s);
const headless = process.platform === 'linux' && !process.env.DISPLAY ? ['--ozone-platform=headless'] : [];

/** Where an app's per-user folder goes, by OS (see src/server/places.ts): as if on its own computer. */
const homeEnv = (home: string) => ({ XDG_CONFIG_HOME: home, APPDATA: home, ...(process.platform === 'darwin' ? { HOME: home } : {}) });
/** One app with its own per-user folder. */
async function launch(home: string): Promise<ElectronApplication> {
  const app = process.env.THESEUS_APP;
  const a = await electron.launch({
    ...(app ? { executablePath: resolve(app) } : {}),
    args: [...(app ? [] : ['.']), '--no-sandbox', ...headless],
    env: { ...process.env, ...homeEnv(home) } as Record<string, string>,
  });
  // The app's own output (the table's log, errors) goes with the test's, for diagnosing a failure.
  a.process().stdout?.on('data', d => process.stdout.write('[app] ' + d));
  a.process().stderr?.on('data', d => { if (!/GLib|viz_main|dbus|gpu/i.test(String(d))) process.stderr.write('[app] ' + d); });
  return a;
}

// Something else holds port 8080: the app must take another port instead of hanging.
const blocker = createServer();
const blocked = await new Promise<boolean>(r => blocker.once('error', () => r(false)).listen(8080, '0.0.0.0', () => r(true))); // the address the table listens on (Windows lets IPv4 and IPv6 share a port)
const gmHome = temp('theseus-desktop-gm-');
const gmApp = await launch(gmHome);
const apps = [gmApp];
try {
  const gm = await gmApp.firstWindow();
  if (headless.length) await gm.setViewportSize({ width: 1280, height: 820 }); // a headless window is 1×1
  gm.on('pageerror', e => { console.error('pageerror', e); process.exitCode = 1; });
  await gm.waitForSelector('#open');
  await gm.click('#open');
  // Either the table opens, or the start page says why not.
  await gm.waitForFunction(() => document.querySelector('#conn[data-ok="1"]') || document.querySelector('#open-err')?.textContent, null, { timeout: 30000 });
  const err = await gm.locator('#open-err').textContent().catch(() => null);
  assert.ok(!err, 'the table did not open: ' + err);
  await gm.waitForSelector('#conn[data-ok="1"]', { timeout: 20000 });
  assert.match(await gm.locator('#me').innerText(), /GM/);
  const dataDir = join(await gmApp.evaluate(({ app }) => app.getPath('userData')), 'table');
  assert.ok(dataDir.startsWith(gmHome), 'per-user folder under the test home: ' + dataDir);
  assert.ok(existsSync(join(dataDir, 'table.json')) && existsSync(join(dataDir, 'server.json')), 'game data in the per-user folder');
  const { port } = JSON.parse(readFileSync(join(dataDir, 'server.json'), 'utf8'));
  if (blocked) assert.notEqual(port, 8080);
  step(`Başlangıç ekranında "Masayı aç": masa bu bilgisayarda açıldı (port ${port}${blocked ? '; 8080 doluydu' : ''}), GM olarak girildi, veri kullanıcı klasöründe`);

  const links = await gm.locator('#links code').allInnerTexts();
  assert.ok(links.length >= 1 && links.every(l => /#join=/.test(l)), 'player links on the GM screen: ' + links);
  const browser = await chromium.launch();
  const ayse = await (await browser.newContext()).newPage();
  await ayse.goto(links[0]);
  await ayse.fill('#name', 'Ayşe'); await ayse.click('#join button');
  await ayse.waitForSelector('#conn[data-ok="1"]');
  await ayse.evaluate(() => (window as any).theseus.show('dice'));
  await ayse.locator('[data-ext="dice"] input[name=expr]').fill('1d20+3');
  await ayse.locator('[data-ext="dice"] button[name=roll]').click();
  await gm.waitForFunction(() => /Ayşe: 1d20\+3/.test(document.querySelector('[data-ext="dice"] ol')?.textContent ?? ''));
  step(`GM ekranındaki oyuncu linkiyle (${links.map(l => new URL(l).hostname).join(', ')}) bir oyuncu tarayıcıdan katıldı, zar attı, GM gördü`);

  assert.deepEqual(await gm.evaluate(() => (window as any).theseusApp.openTable()), { error: 'izin yok' });
  assert.deepEqual(await gm.evaluate(() => (window as any).theseusApp.join('http://example.com/#join=x')), { error: 'izin yok' });
  step('Masa sayfası uygulamanın işlevlerini (masa açma, link açma) kullanamıyor');

  // A player on another computer: the app's "Masaya katıl".
  const boraApp = await launch(temp('theseus-desktop-bora-'));
  apps.push(boraApp);
  const bora = await boraApp.firstWindow();
  if (headless.length) await bora.setViewportSize({ width: 1280, height: 820 });
  await bora.waitForSelector('#link');
  await bora.fill('#link', 'merhaba');
  await bora.click('#join button');
  assert.match(await bora.locator('#join-err').innerText(), /link değil/);
  await bora.fill('#link', links[0]);
  await bora.click('#join button');
  await bora.waitForSelector('#name');
  await bora.fill('#name', 'Bora'); await bora.click('#join button');
  await bora.waitForSelector('#conn[data-ok="1"]');
  assert.match(await bora.locator('#me').innerText(), /Bora \(oyuncu\)/);
  step('İkinci bir uygulamada "Masaya katıl": geçersiz link reddedildi, oyuncu linkiyle katılındı');

  // An agent on the GM's computer proposes an extension; with no ./data table it finds the app's.
  // A crashed table left ./data/server.json behind, pointing at the port the app now uses: the agent
  // must not send that table's GM key there.
  const cwd = temp('theseus-desktop-agent-');
  mkdirSync(join(cwd, 'data'));
  writeFileSync(join(cwd, 'data', 'server.json'), JSON.stringify({ port }));
  writeFileSync(join(cwd, 'data', 'table.json'), JSON.stringify({ gmKey: 'STALE-GM-KEY', joinKey: 'stale-join', players: [] }));
  const out = await promisify(execFile)(process.execPath, [resolve('dist/agent/cli.js'), 'propose', resolve('examples/initiative'), '--no-ui', '--extensions', resolve('extensions')], {
    cwd, env: { ...process.env, ...homeEnv(gmHome) },
  });
  assert.match(out.stdout, /onay bekliyor/);
  await gm.waitForSelector('.proposal');
  step('Ajanın önerisi, çökmüş bir masanın bıraktığı eski kaydı geçip uygulamanın açtığı masayı buldu; GM ekranında onay bekliyor');

  // A fused build (here a copy of this one), as `npm run fuse -- propose` sends it; the GM runs on it, then
  // goes back with the app's menu, which needs nothing from the fused build.
  const files: Record<string, string> = {};
  const add = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) add(p); else files[relative(resolve('.'), p).split('\\').join('/')] = readFileSync(p).toString('base64'); } };
  add(resolve('dist', 'server')); add(resolve('dist', 'client')); add(resolve('extensions'));
  const { gmKey } = JSON.parse(readFileSync(join(dataDir, 'table.json'), 'utf8'));
  const sent = await (await fetch(`http://127.0.0.1:${port}/fusion`, { method: 'POST', headers: { authorization: 'Bearer ' + gmKey }, body: JSON.stringify({ files, meta: {
    exts: Fusions.installedNow(resolve('extensions'), dataDir).map(s => ({ name: s.split(' ')[0], version: s.split(' ')[1] })),
    check: { scenarios: 1, failed: 0, e2e: true }, bench: [], standard: Fusions.standardId(resolve('dist/server/main.js')),
  } }) })).json();
  assert.ok(sent.id, JSON.stringify(sent));
  // A confirm() opens a native dialog, which brings down Electron with no screen (--ozone-platform=headless): answer it in the page.
  await gm.evaluate(() => { window.confirm = () => true; });
  await gm.locator('[data-fusion] button', { hasText: 'Bu sürümle çalıştır' }).click();
  await gm.waitForSelector('.fused', { timeout: 30000 });
  await gm.waitForSelector('#conn[data-ok="1"]');
  await gmApp.evaluate(({ Menu }) => {
    const find = (items: Electron.MenuItem[]): Electron.MenuItem | undefined => { for (const i of items) { if (/Standart sürüme dön/.test(i.label)) return i; const f = i.submenu && find(i.submenu.items); if (f) return f; } };
    find(Menu.getApplicationMenu()!.items)!.click();
  });
  await gm.locator('.fused').waitFor({ state: 'detached', timeout: 30000 });
  await gm.waitForSelector('#conn[data-ok="1"]');
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'build.json'), 'utf8')).active, null);
  step('GM hızlandırılmış bir sürümle çalıştırdı (uygulamanın içinde ayrı süreç); uygulamanın menüsündeki "Standart sürüme dön" masayı standart sürüme geri getirdi');

  await gmApp.close(); apps.shift();
  assert.ok(!existsSync(join(dataDir, 'server.json')), 'the table closed properly with the app');
  step('Uygulama kapanınca masa düzgün kapandı');
  await browser.close();
} finally {
  blocker.close();
  for (const a of apps) await a.close().catch(() => {});
}
console.log('\nBilgisayar uygulaması denemesi geçti.');
