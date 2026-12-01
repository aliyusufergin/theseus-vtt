import { Worker } from 'node:worker_threads';
const w = new Worker(`
  const { parentPort } = require('node:worker_threads');
  (async () => {
    const { newQuickJSWASMModule } = await import('quickjs-emscripten');
    const vm = (await newQuickJSWASMModule()).newContext();
    vm.unwrapResult(vm.evalCode("function onEvent(s){const e=JSON.parse(s);return JSON.stringify({ok:true,id:e.id})}")).dispose();
    const fn = vm.getProp(vm.global, 'onEvent');
    parentPort.on('message', (s) => { const a = vm.newString(s); const r = vm.callFunction(fn, vm.undefined, a); a.dispose();
      parentPort.postMessage(vm.getString(r.value)); r.value.dispose(); });
    parentPort.postMessage('ready');
  })();`, { eval: true });
await new Promise(r => w.once('message', r));
const s = [];
for (let i = 0; i < 520; i++) { const t = performance.now(); w.postMessage(JSON.stringify({ id: 't' + i })); await new Promise(r => w.once('message', r)); if (i >= 20) s.push(performance.now() - t); }
s.sort((a, b) => a - b);
console.log(`worker round trip (trivial extension): median ${s[250].toFixed(3)} ms, p95 ${s[475].toFixed(3)} ms`);
await w.terminate();
