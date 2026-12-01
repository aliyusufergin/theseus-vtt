// Bundles client.mjs, serves it, and measures each mode in headless Chromium.
// Usage: node bench-client.mjs            (normal CPU)
//        CPU_THROTTLE=4 node bench-client.mjs   (rough phone-class CPU)
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

await build({ entryPoints: ['client.mjs'], bundle: true, format: 'esm', outfile: 'dist/client.js', logLevel: 'error' });
await build({ entryPoints: ['worker.mjs'], bundle: true, format: 'esm', outfile: 'dist/worker.js', logLevel: 'error' });
const html = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#000">
<canvas id=c width=1280 height=800></canvas><script type=module src="/client.js"></script>`;
const beaconHits = [];
const server = createServer(async (req, res) => {
  if (req.url.startsWith('/beacon')) { beaconHits.push(req.url); res.end('ok'); return; }
  if (req.url === '/client.js' || req.url === '/worker.js') { res.setHeader('content-type', 'text/javascript'); res.end(await readFile('dist' + req.url)); }
  else {
    // /strict: host page forbids frames from navigating anywhere (srcdoc frames still allowed).
    if (req.url === '/strict') res.setHeader('content-security-policy', "frame-src 'none'");
    res.setHeader('content-type', 'text/html'); res.end(html);
  }
});
server.on('upgrade', (req, sock) => { beaconHits.push('websocket-upgrade ' + req.url); sock.destroy(); });
server.listen(0);
const url = `http://localhost:${server.address().port}/`;

const rate = Number(process.env.CPU_THROTTLE || 1);
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

async function page(path = '') {
  const p = await ctx.newPage();
  p.on('pageerror', e => console.error('pageerror', e));
  if (rate > 1) { const cdp = await ctx.newCDPSession(p); await cdp.send('Emulation.setCPUThrottlingRate', { rate }); }
  await p.goto(url + path); await p.waitForFunction(() => window.run);
  return p;
}

console.log(`CPU throttle: ${rate}x`);
const runs = process.env.ISO_ONLY ? [] : process.env.MODES ? process.env.MODES.split(',').map(mode => ({ mode, mapPx: 8000 })) : [
  ...['none', 'ruler-iframe', 'ruler-worker', 'ruler-quickjs', 'fog-quickjs', 'fog-handle'].map(mode => ({ mode, mapPx: 8000 })),
];
for (const r of runs) {
  for (let rep = 0; rep < 2; rep++) {
    const p = await page();
    console.log(JSON.stringify(await p.evaluate(a => window.run(a.mode, { mapPx: a.mapPx }), r)));
    await p.close();
  }
}

if (rate === 1) {
  for (const [path, csp, label] of [['', false, 'iframe sandbox only'], ['', true, 'iframe sandbox + CSP'], ['strict', true, "iframe sandbox + CSP + host frame-src 'none'"]]) {
    const p = await page(path);
    beaconHits.length = 0;
    const iso = await p.evaluate(c => window.isolationTest(c), csp);
    await new Promise(r => setTimeout(r, 300));
    console.log(JSON.stringify({ isolation: label, ...iso, serverSawBeacons: [...beaconHits] }));
    await p.close();
  }
}
for (const where of ['main', 'worker']) {
  const p = await page();
  console.log(JSON.stringify({ bomb: await p.evaluate(w => window.bombTest(w), where) }));
  await p.close();
}
await browser.close(); server.close();
