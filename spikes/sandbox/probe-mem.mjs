import { newQuickJSWASMModule, shouldInterruptAfterDeadline } from 'quickjs-emscripten';
const [variantName, code] = [process.argv[2], process.argv[3]];
let mod;
if (variantName === 'ng') { const { newQuickJSWASMModuleFromVariant } = await import('quickjs-emscripten-core'); mod = await newQuickJSWASMModuleFromVariant((await import('@jitl/quickjs-ng-wasmfile-release-sync')).default); }
else mod = await newQuickJSWASMModule();
const rt = mod.newRuntime(); rt.setMemoryLimit(32 << 20);
let checks = 0; const dl = Date.now() + 50;
rt.setInterruptHandler(() => { checks++; return Date.now() > dl; });
const vm = rt.newContext();
const rss0 = process.memoryUsage().rss; const t = performance.now();
const r = vm.evalCode(code);
const dt = performance.now() - t;
let err = r.error ? vm.dump(r.error) : null; r.error?.dispose(); r.value?.dispose();
console.log(variantName.padEnd(4), code.slice(0, 60).padEnd(62), `blocked ${dt.toFixed(0)} ms, interrupt checks ${checks}, rss +${((process.memoryUsage().rss - rss0) / 1e6).toFixed(0)} MB, err: ${err?.message || err}`);
