// Builds server, browser client and tests into dist/.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';

const node = { bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', logLevel: 'warning', sourcemap: 'inline' };
await build({ ...node, entryPoints: { 'server/main': 'src/server/main.ts', 'server/import': 'src/server/import.ts', 'agent/cli': 'src/agent/cli.ts', 'agent/worker': 'src/agent/worker.ts' }, outdir: 'dist' });
await build({ bundle: true, platform: 'browser', format: 'esm', target: 'es2022', logLevel: 'warning', entryPoints: ['src/client/main.ts'], outfile: 'dist/client/client.js' });
mkdirSync('dist/client', { recursive: true });
copyFileSync('src/client/index.html', 'dist/client/index.html');
if (existsSync('test')) {
  const tests = readdirSync('test').filter(f => f.endsWith('.test.ts')).map(f => 'test/' + f);
  if (tests.length) await build({ ...node, entryPoints: tests, outdir: 'dist/test' });
  await build({ ...node, entryPoints: ['test/e2e.ts', 'test/look.ts', 'test/bench-fog.ts', 'test/tunnel-check.ts', 'test/bench-client.ts', 'test/bench-session.ts', 'test/look-proposal.ts', 'test/shots.ts'].filter(f => existsSync(f)), outdir: 'dist/test-e2e' });
}
