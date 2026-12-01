// Browser Web Worker hosting one QuickJS extension. Messages: {src} to load, {seq, payload} to call.
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-browser-release-sync';

let vm, rt, fn;
onmessage = async (ev) => {
  const m = ev.data;
  if (m.src) {
    const QuickJS = await newQuickJSWASMModuleFromVariant(variant);
    rt = QuickJS.newRuntime(); rt.setMemoryLimit(32 << 20);
    vm = rt.newContext();
    vm.unwrapResult(vm.evalCode(m.src)).dispose();
    fn = vm.getProp(vm.global, 'onFrame');
    postMessage({ ready: true });
    return;
  }
  rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 16));
  const a = vm.newString(m.payload);
  const r = vm.callFunction(fn, vm.undefined, a); a.dispose();
  rt.removeInterruptHandler();
  if (r.error) { r.error.dispose(); postMessage({ seq: m.seq, out: '[]' }); return; }
  postMessage({ seq: m.seq, out: vm.getString(r.value) }); r.value.dispose();
};
