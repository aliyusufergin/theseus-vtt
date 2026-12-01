// Run the pathological extension in a worker_thread; the main thread keeps a heartbeat
// and terminates the worker if a call exceeds the watchdog.
import { Worker } from 'node:worker_threads';
const code = process.argv[2];
const workerSrc = `
  const { parentPort } = require('node:worker_threads');
  (async () => {
    const { newQuickJSWASMModule } = await import('quickjs-emscripten');
    const mod = await newQuickJSWASMModule();
    const rt = mod.newRuntime(); rt.setMemoryLimit(32 << 20);
    const vm = rt.newContext();
    parentPort.on('message', (code) => {
      const r = vm.evalCode(code); const err = r.error ? vm.dump(r.error) : null; r.error?.dispose(); r.value?.dispose();
      parentPort.postMessage({ err: err?.message || err });
    });
    parentPort.postMessage('ready');
  })();`;
const rss = () => (process.memoryUsage().rss / 1e6).toFixed(0) + ' MB';
console.log('rss before:', rss());
const w = new Worker(workerSrc, { eval: true, resourceLimits: { maxOldGenerationSizeMb: 64 } });
await new Promise(r => w.once('message', r));
let beats = 0, maxGap = 0, last = performance.now();
const hb = setInterval(() => { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; beats++; }, 5);
const t = performance.now();
const outcome = await new Promise(resolve => {
  const wd = setTimeout(async () => { await w.terminate(); resolve('terminated by watchdog'); }, 100);
  w.once('message', m => { clearTimeout(wd); resolve('returned: ' + JSON.stringify(m)); });
});
console.log(`outcome: ${outcome} after ${(performance.now() - t).toFixed(0)} ms; main-thread max heartbeat gap ${maxGap.toFixed(0)} ms`);
await new Promise(r => setTimeout(r, 500)); clearInterval(hb);
globalThis.gc?.();
console.log('rss after terminate:', rss());
