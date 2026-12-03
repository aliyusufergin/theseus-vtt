// Builds server, browser client and tests into dist/.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, existsSync, statSync } from 'node:fs';
import sharp from 'sharp';

const node = { bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', logLevel: 'warning', sourcemap: 'inline' };
await build({ ...node, entryPoints: { 'server/main': 'src/server/main.ts', 'server/import': 'src/server/import.ts', 'agent/cli': 'src/agent/cli.ts', 'agent/fusion': 'src/agent/fusion.ts', 'agent/worker': 'src/agent/worker.ts' }, outdir: 'dist' });
// The desktop app (Electron main process); electron itself is provided by the app at run time.
await build({ ...node, entryPoints: { 'desktop/main': 'src/desktop/main.ts' }, outdir: 'dist', external: ['electron'] });
mkdirSync('dist/desktop', { recursive: true });
for (const f of ['start.html', 'preload.cjs']) copyFileSync('src/desktop/' + f, 'dist/desktop/' + f);
await build({ bundle: true, platform: 'browser', format: 'esm', target: 'es2022', logLevel: 'warning', entryPoints: ['src/client/main.ts'], outfile: 'dist/client/client.js' });
mkdirSync('dist/client', { recursive: true });
for (const f of ['index.html', 'sw.js', 'offline.html', 'icon.svg']) copyFileSync('src/client/' + f, 'dist/client/' + f);
// App icons from the one SVG; regenerated only when it changes.
const icons = { 'icon-192.png': [192, 0], 'icon-512.png': [512, 0], 'icon-maskable.png': [512, 0.1], 'apple-touch-icon.png': [180, 0] };
const svg = 'src/client/icon.svg';
for (const [name, [size, pad]] of Object.entries(icons)) {
  const out = 'dist/client/' + name;
  if (existsSync(out) && statSync(out).mtimeMs >= statSync(svg).mtimeMs) continue;
  const inner = Math.round(size * (1 - 2 * pad));
  await sharp(svg, { density: 300 }).resize(inner, inner).extend({ top: (size - inner) >> 1, bottom: size - inner - ((size - inner) >> 1), left: (size - inner) >> 1, right: size - inner - ((size - inner) >> 1), background: '#1b2433' }).png().toFile(out);
}
if (existsSync('test')) {
  const tests = readdirSync('test').filter(f => f.endsWith('.test.ts')).map(f => 'test/' + f);
  if (tests.length) await build({ ...node, entryPoints: tests, outdir: 'dist/test' });
  await build({ ...node, entryPoints: ['test/e2e.ts', 'test/align-check.ts', 'test/look.ts', 'test/tunnel-check.ts', 'test/look-proposal.ts', 'test/shots.ts', 'test/bench.ts', 'test/desktop.ts'].filter(f => existsSync(f)), outdir: 'dist/test-e2e' });
}
