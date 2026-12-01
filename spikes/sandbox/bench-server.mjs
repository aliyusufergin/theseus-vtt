// Server-side spike: cost of running extension logic inside QuickJS-WASM.
import { newQuickJSWASMModule, shouldInterruptAfterDeadline } from 'quickjs-emscripten';
import { makeScene, visibility, VIS_SRC } from './scene.mjs';

const scene = makeScene();
const RADIUS = 1500;
const N = 300, WARM = 20;

function q(samples, p) { const s = [...samples].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
function stats(name, samples) {
  console.log(`${name.padEnd(56)} median ${q(samples, 0.5).toFixed(3)} ms   p95 ${q(samples, 0.95).toFixed(3)} ms`);
}
function time(fn) { const t = performance.now(); fn(); return performance.now() - t; }
function bench(fn) { const s = []; for (let i = 0; i < N + WARM; i++) { const d = time(() => fn(i)); if (i >= WARM) s.push(d); } return s; }
const mem = () => { const m = process.memoryUsage(); return `rss ${(m.rss / 1e6).toFixed(0)} MB, arrayBuffers ${(m.arrayBuffers / 1e6).toFixed(0)} MB`; };

const QuickJS = await newQuickJSWASMModule();

function makeSandbox(extSource, { memMB = 32, deadlineMs = 50 } = {}) {
  const rt = QuickJS.newRuntime();
  rt.setMemoryLimit(memMB * 1024 * 1024);
  rt.setMaxStackSize(1024 * 1024);
  const vm = rt.newContext();
  const core = vm.newObject();
  const visFn = vm.newFunction('visibilityJSON', (xh, yh, rh) =>
    vm.newString(JSON.stringify(visibility(vm.getNumber(xh), vm.getNumber(yh), vm.getNumber(rh), scene.walls))));
  vm.setProp(core, 'visibilityJSON', visFn);
  vm.setProp(vm.global, 'core', core);
  visFn.dispose(); core.dispose();
  vm.unwrapResult(vm.evalCode(`globalThis.WALLS = ${JSON.stringify(scene.walls)};`)).dispose();
  vm.unwrapResult(vm.evalCode(extSource)).dispose();
  const handler = vm.getProp(vm.global, 'onEvent');
  return {
    call(evt) {
      rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + deadlineMs));
      const arg = vm.newString(JSON.stringify(evt));
      const res = vm.callFunction(handler, vm.undefined, arg);
      arg.dispose();
      rt.removeInterruptHandler();
      if (res.error) { const e = vm.dump(res.error); res.error.dispose(); return { error: e }; }
      const out = vm.getString(res.value); res.value.dispose();
      return { value: JSON.parse(out) };
    },
    dispose() { handler.dispose(); vm.dispose(); rt.dispose(); },
  };
}

const EXT = {
  trivial: `function onEvent(s) { const e = JSON.parse(s); return JSON.stringify({ ok: true, id: e.id }); }`,
  initiative: `function onEvent(s) {
    const e = JSON.parse(s);
    return JSON.stringify({ order: e.tokens.filter(t => t.hp > 0).sort((a, b) => b.init - a.init).map(t => t.id) });
  }`,
  // Fog via the core primitive; returns the full polygon (realistic marshalling cost).
  fogHost: `function onEvent(s) {
    const e = JSON.parse(s);
    return JSON.stringify({ token: e.id, poly: JSON.parse(core.visibilityJSON(e.x, e.y, ${RADIUS})) });
  }`,
  // Fog computed entirely inside the sandbox (worst case).
  fogGuest: `${VIS_SRC}
  function onEvent(s) {
    const e = JSON.parse(s);
    return JSON.stringify({ token: e.id, poly: visibility(e.x, e.y, ${RADIUS}, WALLS) });
  }`,
  // Realistic drag event: the fog extension recomputes vision for every viewer (5 PCs).
  fogDrag: `function onEvent(s) {
    const e = JSON.parse(s);
    return JSON.stringify({ polys: e.viewers.map(v => JSON.parse(core.visibilityJSON(v.x, v.y, ${RADIUS}))) });
  }`,
};

console.log(`Scene: ${scene.tokens.length} tokens, ${scene.walls.length / 4} walls, ${scene.size}px, vision radius ${RADIUS}px`);
console.log(`Memory at start: ${mem()}\n`);

stats('native visibility (no sandbox, warmed)', bench(i => { const t = scene.tokens[i % 50]; visibility(t.x, t.y, RADIUS, scene.walls); }));

for (const name of ['trivial', 'initiative', 'fogHost', 'fogGuest']) {
  const sb = makeSandbox(EXT[name], { deadlineMs: 5000 }); // relaxed only to measure true cost
  stats(`sandbox: ${name}`, bench(i => {
    const t = scene.tokens[i % 50];
    const r = sb.call(name === 'initiative' ? { tokens: scene.tokens } : { id: t.id, x: t.x, y: t.y });
    if (r.error) throw new Error(JSON.stringify(r.error));
  }));
  sb.dispose();
}

// ---------- One drag step, end to end on the server ----------
// boxed fog extension (5 viewers) -> core filters what each of 4 players may see (point in polygon over 50 tokens)
function inPoly(x, y, p) {
  let inside = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    const xi = p[i], yi = p[i + 1], xj = p[j], yj = p[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
{
  const sb = makeSandbox(EXT.fogDrag, { deadlineMs: 50 });
  const viewers = scene.tokens.slice(0, 5);
  stats('drag step: boxed fog (5 viewers) + per-player projection', bench(i => {
    viewers[0].x = 2500 + Math.cos(i / 30) * 1200; viewers[0].y = 2200 + Math.sin(i / 30) * 900;
    const r = sb.call({ viewers: viewers.map(v => ({ x: v.x, y: v.y })) });
    if (r.error) throw new Error(JSON.stringify(r.error));
    for (let p = 1; p < 5; p++) { // 4 players, each sees through their own token
      const poly = r.value.polys[p];
      scene.tokens.filter(t => inPoly(t.x, t.y, poly)).map(t => t.id);
    }
  }));
  sb.dispose();
}

// ---------- Containment, and does everything keep working afterwards? ----------
console.log('\nContainment (all calls run synchronously on the Node main thread):');
const healthy = () => { const sb = makeSandbox(EXT.trivial); const r = sb.call({ id: 'x' }); sb.dispose(); return r.value?.ok === true ? 'new sandbox OK' : 'new sandbox FAILED'; };
{
  const sb = makeSandbox(`let n = 0; function onEvent(s) { if (s === '"again"') return JSON.stringify({ n: ++n }); while (true) {} }`, { deadlineMs: 50 });
  const t = performance.now(); const r = sb.call({}); const dt = performance.now() - t;
  const again = sb.call('again');
  console.log(`infinite loop (50 ms limit)   -> ${r.error ? 'stopped' : 'NOT STOPPED'}; main thread blocked ${dt.toFixed(0)} ms; same sandbox afterwards: ${again.value ? 'works' : 'broken'}; ${healthy()}`);
  sb.dispose();
}
for (const deadlineMs of [50, 5000]) {
  const before = mem();
  const sb = makeSandbox(`function onEvent(s) { const a = []; while (true) a.push(new Array(1e5).fill(1)); }`, { memMB: 32, deadlineMs });
  const t = performance.now(); const r = sb.call({}); const dt = performance.now() - t;
  const why = r.error ? (String(r.error.message || r.error).includes('interrupted') ? 'stopped by time limit' : 'stopped by memory limit') : 'NOT STOPPED';
  sb.dispose();
  console.log(`memory bomb (32 MB, ${String(deadlineMs).padStart(4)} ms)  -> ${why}; main thread blocked ${dt.toFixed(0)} ms; ${healthy()}\n      before: ${before}\n      after:  ${mem()}`);
}
{
  const sb = makeSandbox(`function onEvent(s) { throw new Error('boom'); }`);
  const r = sb.call({});
  console.log(`throws                        -> ${r.error ? 'caught: ' + r.error.message : 'NOT CAUGHT'}; ${healthy()}`);
  sb.dispose();
}
{
  const sb = makeSandbox(`function onEvent(s) { return JSON.stringify({ fetch: typeof fetch, require: typeof require, process: typeof process, XMLHttpRequest: typeof XMLHttpRequest, WebSocket: typeof WebSocket }); }`);
  console.log(`ambient authority (nothing injected) -> ${JSON.stringify(sb.call({}).value)}`);
  sb.dispose();
}
