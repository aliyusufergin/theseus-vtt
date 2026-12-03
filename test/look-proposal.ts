// Screenshots of the GM's approval screen for a proposal, and of the installs bar after approving: node dist/test-e2e/look-proposal.js <out-dir>
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { chromium, devices } from 'playwright';
import { startServer } from '../src/server/server.ts';

const out = process.argv[2] ?? '.';
const dataDir = mkdtempSync(join(tmpdir(), 'theseus-look-'));
process.on('exit', () => rmSync(dataDir, { recursive: true, force: true }));
const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, extDir: 'extensions', clientDir: 'dist/client' });
await new Promise<void>((res, rej) => execFile('node', ['dist/agent/cli.js', 'propose', 'examples/initiative', '--data', dataDir], e => e ? rej(e) : res()));
const browser = await chromium.launch();
for (const [name, ctx] of [['gm-desktop', {}], ['gm-phone', devices['Pixel 7']]] as const) {
  const p = await (await browser.newContext(ctx)).newPage();
  await p.goto(`http://127.0.0.1:${srv.port}/#gm=${srv.ids.gmKey}`);
  await p.waitForSelector('.proposal');
  await p.locator('.proposal details').nth(1).evaluate(d => (d as HTMLDetailsElement).open = true);
  await p.screenshot({ path: join(out, `proposal-${name}.png`), fullPage: true });
}
// After approval: the installs bar with its rollback button.
const gm = await (await browser.newContext()).newPage();
await gm.goto(`http://127.0.0.1:${srv.port}/#gm=${srv.ids.gmKey}`);
await gm.locator('.proposal button', { hasText: 'Kur' }).click();
await gm.waitForSelector('#installs summary');
await gm.screenshot({ path: join(out, 'installed-gm-desktop.png') });
await browser.close(); await srv.close();
