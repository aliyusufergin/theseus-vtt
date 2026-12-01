// Runs one extension's rules inside QuickJS, inside a worker thread the host can kill at any time.
// Messages in:  {t:'load', src, state, deadlineMs} | {t:'call', name, args, user} | {t:'applied', ops}
// Messages out: {t:'loaded'} | {t:'result', json} | {t:'crash', msg}
import { parentPort } from 'node:worker_threads';
import { randomInt, randomUUID } from 'node:crypto';
import { getQuickJS, shouldInterruptAfterDeadline, type QuickJSContext, type QuickJSRuntime } from 'quickjs-emscripten';
import type { ExtState, Op } from '../types.ts';
import { applyOps } from '../visibility.ts';

// The extension-facing API. Lives inside the box; everything it returns is validated by the host anyway.
const PRELUDE = `
const __def = { v: null };
globalThis.defineExtension = (def) => { __def.v = def; };
globalThis.__call = (name, argsJ, userJ) => {
  const def = __def.v;
  if (!def || !def.commands || typeof def.commands[name] !== 'function') return JSON.stringify({ error: 'unknown command: ' + name });
  const ops = [];
  const h = globalThis.__host;
  const ctx = Object.freeze({
    user: Object.freeze(JSON.parse(userJ)),
    random: (sides) => h.random(sides),
    now: () => h.now(),
    newId: () => h.newId(),
    get: (coll, id) => { const r = h.get(String(coll), String(id)); return r === undefined ? undefined : JSON.parse(r); },
    list: (coll) => JSON.parse(h.list(String(coll))),
    put: (coll, id, data, opts) => { ops.push({ op: 'put', coll, id, data, visibleTo: opts && opts.visibleTo !== undefined ? opts.visibleTo : 'all' }); },
    del: (coll, id) => { ops.push({ op: 'del', coll, id }); },
  });
  const res = def.commands[name](ctx, JSON.parse(argsJ));
  if (res && typeof res === 'object' && 'error' in res) return JSON.stringify({ error: String(res.error) });
  return JSON.stringify({ ops });
};
`;

let rt: QuickJSRuntime, vm: QuickJSContext, mirror: ExtState = {}, deadlineMs = 100;
const port = parentPort!;

function defineHost(vm: QuickJSContext) {
  const host = vm.newObject();
  const fn = (name: string, f: (...a: string[]) => string | number | undefined) => {
    const h = vm.newFunction(name, (...args) => {
      const r = f(...args.map(a => vm.getString(a)));
      return r === undefined ? vm.undefined : typeof r === 'number' ? vm.newNumber(r) : vm.newString(r);
    });
    vm.setProp(host, name, h); h.dispose();
  };
  fn('random', s => { const n = Math.floor(Number(s)); if (!(n >= 1 && n <= 1e6)) throw new Error('random: sides must be 1..1000000'); return randomInt(1, n + 1); });
  fn('now', () => Date.now());
  fn('newId', () => randomUUID());
  fn('get', (coll, id) => { const r = mirror[coll]?.[id]; return r ? JSON.stringify(r.data) : undefined; });
  fn('list', coll => JSON.stringify(Object.entries(mirror[coll] ?? {}).map(([id, r]) => ({ id, data: r.data }))));
  vm.setProp(vm.global, '__host', host); host.dispose();
}

function withDeadline<T>(f: () => T): T {
  rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + deadlineMs));
  try { return f(); } finally { rt.removeInterruptHandler(); }
}

function errMsg(vm: QuickJSContext, h: any): string {
  const d = vm.dump(h); h.dispose();
  return typeof d === 'object' && d ? `${d.name ?? 'Error'}: ${d.message ?? JSON.stringify(d)}` : String(d);
}

port.on('message', async (m: any) => {
  try {
    if (m.t === 'load') {
      deadlineMs = m.deadlineMs; mirror = m.state;
      const QuickJS = await getQuickJS();
      rt = QuickJS.newRuntime();
      rt.setMemoryLimit(32 * 1024 * 1024);
      rt.setMaxStackSize(512 * 1024);
      vm = rt.newContext();
      defineHost(vm);
      vm.unwrapResult(vm.evalCode(PRELUDE)).dispose();
      const r = withDeadline(() => vm.evalCode(m.src, 'rules.js'));
      if (r.error) return port.postMessage({ t: 'crash', msg: errMsg(vm, r.error) });
      r.value.dispose();
      return port.postMessage({ t: 'loaded' });
    }
    if (m.t === 'applied') { applyOps(mirror, m.ops as Op[]); return; }
    if (m.t === 'call') {
      const fn = vm.getProp(vm.global, '__call');
      const args = [m.name, JSON.stringify(m.args ?? null), JSON.stringify(m.user)].map(s => vm.newString(s));
      const r = withDeadline(() => vm.callFunction(fn, vm.undefined, ...args));
      args.forEach(a => a.dispose()); fn.dispose();
      if (r.error) return port.postMessage({ t: 'crash', msg: errMsg(vm, r.error) });
      const json = vm.getString(r.value); r.value.dispose();
      return port.postMessage({ t: 'result', json });
    }
  } catch (e) {
    port.postMessage({ t: 'crash', msg: String((e as Error)?.message ?? e) });
  }
});
