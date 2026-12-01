// Browser spike. Scope: the GM / local-renderer case (the client holds the full map).
// A player client in the real design receives fog from the server; see bench-server.mjs.
//
// Modes:
//   none          – no extension
//   ruler-iframe  – drag-reactive ruler in a sandboxed opaque-origin iframe (postMessage, async)
//   ruler-quickjs – same ruler in QuickJS-WASM, called synchronously each frame
//   fog-quickjs   – fog EXTENSION in QuickJS: each frame it calls the core visibility primitive
//                   for 5 viewers and returns the polygons as a declarative draw description
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-singlefile-browser-release-sync';
import { makeScene, visibility } from './scene.mjs';

const RULER_SRC = `
function onFrame(s) {
  const e = JSON.parse(s);
  const dx = e.x - e.startX, dy = e.y - e.startY;
  const feet = Math.round(Math.hypot(dx, dy) / 100) * 5;
  return JSON.stringify([
    { type: 'line', from: [e.startX, e.startY], to: [e.x, e.y], color: '#ffcc00', width: 12 },
    { type: 'text', at: [e.x + 60, e.y - 60], text: feet + ' ft', size: 120, color: '#ffffff' },
  ]);
}`;
const FOG_SRC = `
function onFrame(s) {
  const e = JSON.parse(s);
  const polys = e.viewers.map(v => JSON.parse(core.visibilityJSON(v.x, v.y, e.radius)));
  return JSON.stringify([{ type: 'fog', polys }]);
}`;

// Handle-based fog: the extension only names whose vision forms the fog; the core computes, caches and draws.
const FOG_HANDLE_SRC = `
function onFrame(s) {
  const e = JSON.parse(s);
  return JSON.stringify([{ type: 'fog-by-vision', viewers: e.viewerIds }]);
}`;

const W = 1280, H = 800, ZOOM = 0.25;
const VISION = 1500;
let QuickJS;

function median(a) { return pct(a, 0.5); }
function pct(a, p) { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.floor(p * (s.length - 1))].toFixed(2); }

// Core-side cache: recompute a token's vision only when it moved.
const visCache = new Map();
function cachedVisibility(t, scene) {
  const c = visCache.get(t.id);
  if (c && c.x === t.x && c.y === t.y) return c.poly;
  const poly = visibility(t.x, t.y, VISION, scene.walls);
  visCache.set(t.id, { x: t.x, y: t.y, poly });
  return poly;
}

async function quickjsExt(src, scene) {
  QuickJS ??= await newQuickJSWASMModuleFromVariant(variant);
  const rt = QuickJS.newRuntime(); rt.setMemoryLimit(32 << 20);
  const vm = rt.newContext();
  const core = vm.newObject();
  const vis = vm.newFunction('visibilityJSON', (x, y, r) =>
    vm.newString(JSON.stringify(visibility(vm.getNumber(x), vm.getNumber(y), vm.getNumber(r), scene.walls))));
  vm.setProp(core, 'visibilityJSON', vis); vm.setProp(vm.global, 'core', core); vis.dispose(); core.dispose();
  vm.unwrapResult(vm.evalCode(src)).dispose();
  const fn = vm.getProp(vm.global, 'onFrame');
  return {
    call(evt) {
      rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 16));
      const a = vm.newString(JSON.stringify(evt));
      const r = vm.callFunction(fn, vm.undefined, a); a.dispose();
      rt.removeInterruptHandler();
      if (r.error) { r.error.dispose(); return []; }
      const out = JSON.parse(vm.getString(r.value)); r.value.dispose(); return out;
    },
  };
}

async function makeExtension(mode, scene) {
  if (mode === 'none') return { frame: () => [], stats: () => ({}) };
  if (mode === 'ruler-quickjs' || mode === 'fog-quickjs' || mode === 'fog-handle') {
    const ext = await quickjsExt({ 'fog-quickjs': FOG_SRC, 'fog-handle': FOG_HANDLE_SRC }[mode] || RULER_SRC, scene);
    return { frame: (evt) => ext.call(evt), stats: () => ({}) };
  }
  if (mode === 'ruler-worker') {
    const w = new Worker('/worker.js', { type: 'module' });
    w.postMessage({ src: RULER_SRC });
    await new Promise(r => w.onmessage = r);
    let latest = { seq: 0, out: [] }; let seq = 0; const sentAtFrame = new Map(); const lagFrames = []; let lastCounted = 0;
    w.onmessage = ev => { latest = { seq: ev.data.seq, out: JSON.parse(ev.data.out) }; };
    return {
      frame(evt, frameIdx) {
        sentAtFrame.set(++seq, frameIdx);
        w.postMessage({ seq, payload: JSON.stringify(evt) });
        if (latest.seq && latest.seq !== lastCounted) { lagFrames.push(frameIdx - sentAtFrame.get(latest.seq)); lastCounted = latest.seq; }
        return latest.out;
      },
      stats: () => ({ workerLagFramesMedian: median(lagFrames), workerLagFramesP95: pct(lagFrames, 0.95) }),
    };
  }
  if (mode === 'ruler-iframe') {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.display = 'none';
    iframe.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'">
      <script>${RULER_SRC}
      addEventListener('message', ev => parent.postMessage({ seq: ev.data.seq, out: onFrame(ev.data.payload) }, '*'));<\/script>`;
    document.body.appendChild(iframe);
    await new Promise(r => iframe.onload = r);
    let latest = { seq: 0, out: [] }; let seq = 0; const sentAtFrame = new Map(); const lagFrames = [];
    addEventListener('message', ev => { if (ev.source === iframe.contentWindow) latest = { seq: ev.data.seq, out: JSON.parse(ev.data.out) }; });
    let lastCounted = 0;
    return {
      frame(evt, frameIdx) {
        // Send at the START of the frame, before any drawing.
        sentAtFrame.set(++seq, frameIdx);
        iframe.contentWindow.postMessage({ seq, payload: JSON.stringify(evt) }, '*');
        if (latest.seq && latest.seq !== lastCounted) { lagFrames.push(frameIdx - sentAtFrame.get(latest.seq)); lastCounted = latest.seq; }
        return latest.out;
      },
      stats: () => ({ iframeLagFramesMedian: median(lagFrames), iframeLagFramesP95: pct(lagFrames, 0.95) }),
    };
  }
}

function makeMap(size) {
  const c = new OffscreenCanvas(size, size); const g = c.getContext('2d');
  const step = size / 16;
  for (let y = 0; y < size; y += step) for (let x = 0; x < size; x += step) {
    g.fillStyle = `hsl(${((x + y) / 50) % 360} 30% ${25 + ((x * 7 + y * 3) % 20)}%)`; g.fillRect(x, y, step, step);
  }
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 4;
  for (let i = 0; i <= size; i += size / 80) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, size); g.moveTo(0, i); g.lineTo(size, i); g.stroke(); }
  return c;
}

export async function run(mode, { frames = 300, mapPx = 8000 } = {}) {
  const scene = makeScene();
  const canvas = document.getElementById('c'); const g = canvas.getContext('2d', { willReadFrequently: false });
  const fog = new OffscreenCanvas(W, H); const fg = fog.getContext('2d');
  const map = makeMap(mapPx);
  const mapScale = mapPx / scene.size; // map bitmap px per scene px
  const ext = await makeExtension(mode, scene);

  const tok = scene.tokens[0]; const startX = 1000, startY = 1000;
  const viewers = scene.tokens.slice(0, 5);
  const T = { map: [], tokens: [], ext: [], fog: [], overlay: [], flush: [], total: [] };
  const intervals = []; let last = null; let i = 0;

  return new Promise(resolve => {
    function frame(now) {
      if (last !== null) intervals.push(now - last); last = now;
      let t = performance.now(); const t0 = t;
      const lap = (k) => { const n = performance.now(); T[k].push(n - t); t = n; };

      tok.x = startX + 1500 + Math.cos(i / 30) * 1200; tok.y = startY + 1200 + Math.sin(i / 30) * 900;

      // Extension first (iframe gets its message before we draw).
      const evt = mode === 'fog-quickjs'
        ? { radius: VISION, viewers: viewers.map(v => ({ x: v.x, y: v.y })) }
        : mode === 'fog-handle' ? { viewerIds: viewers.map(v => v.id) }
        : { id: tok.id, startX, startY, x: tok.x, y: tok.y };
      const overlay = ext.frame(evt, i);
      // Fog polygons: from the fog extension if present, otherwise computed by the core directly.
      const fogDraw = overlay.find(d => d.type === 'fog');
      const byVision = overlay.find(d => d.type === 'fog-by-vision');
      const polys = fogDraw ? fogDraw.polys
        : byVision ? byVision.viewers.map(id => cachedVisibility(scene.tokens.find(t => t.id === id), scene))
        : viewers.map(v => visibility(v.x, v.y, VISION, scene.walls));
      lap('ext');

      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(map, 0, 0, (W / ZOOM) * mapScale, (H / ZOOM) * mapScale, 0, 0, W, H);
      lap('map');

      g.setTransform(ZOOM, 0, 0, ZOOM, 0, 0);
      for (const tk of scene.tokens) { g.fillStyle = tk === tok ? '#e33' : '#36c'; g.beginPath(); g.arc(tk.x, tk.y, 50, 0, 7); g.fill(); }
      lap('tokens');

      fg.setTransform(1, 0, 0, 1, 0, 0); fg.globalCompositeOperation = 'source-over';
      fg.fillStyle = 'rgba(0,0,0,0.85)'; fg.fillRect(0, 0, W, H);
      fg.setTransform(ZOOM, 0, 0, ZOOM, 0, 0); fg.globalCompositeOperation = 'destination-out'; fg.fillStyle = '#000';
      for (const p of polys) { fg.beginPath(); fg.moveTo(p[0], p[1]); for (let k = 2; k < p.length; k += 2) fg.lineTo(p[k], p[k + 1]); fg.closePath(); fg.fill(); }
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(fog, 0, 0);
      lap('fog');

      g.setTransform(ZOOM, 0, 0, ZOOM, 0, 0);
      for (const d of overlay) {
        if (d.type === 'line') { g.strokeStyle = d.color; g.lineWidth = d.width; g.beginPath(); g.moveTo(...d.from); g.lineTo(...d.to); g.stroke(); }
        if (d.type === 'text') { g.fillStyle = d.color; g.font = `${d.size}px sans-serif`; g.fillText(d.text, ...d.at); }
      }
      lap('overlay');

      g.getImageData(0, 0, 1, 1); // force rasterisation so its cost is counted
      lap('flush');
      T.total.push(performance.now() - t0);

      if (++i < frames) requestAnimationFrame(frame);
      else {
        const sections = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, median(v)]));
        resolve({ mode, mapPx, frameMsMedian: sections.total, frameMsP95: pct(T.total, 0.95), sections,
          intervalMedian: median(intervals), intervalP95: pct(intervals, 0.95), intervalMax: pct(intervals, 1), ...ext.stats() });
      }
    }
    requestAnimationFrame(frame);
  });
}

// Isolation test for the UI layer: can a sandboxed iframe reach the parent or the network?
export async function isolationTest(withCsp) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', 'allow-scripts');
  const csp = withCsp ? `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'">` : '';
  const origin = location.origin;
  iframe.srcdoc = `${csp}<script>
    (async () => {
      const r = {};
      try { r.parentDocument = typeof parent.document.title; } catch (e) { r.parentDocument = 'blocked'; }
      try { const res = await fetch('${origin}/beacon?via=fetch'); r.fetch = 'reached:' + res.status; } catch (e) { r.fetch = 'blocked'; }
      r.img = await new Promise(ok => { const i = new Image(); i.onload = () => ok('reached'); i.onerror = () => ok('error'); i.src = '${origin}/beacon?via=img'; setTimeout(() => ok('timeout'), 2000); });
      r.websocket = await new Promise(ok => { try { const ws = new WebSocket('${origin.replace('http', 'ws')}/ws'); ws.onopen = () => ok('open'); ws.onerror = () => ok('error'); setTimeout(() => ok('timeout'), 2000); } catch (e) { ok('blocked: ' + e.name); } });
      parent.postMessage({ isolation: r }, '*');
      setTimeout(() => { location.href = '${origin}/beacon?via=self-navigation'; }, 50);
    })();<\/script>`;
  const done = new Promise(ok => addEventListener('message', ev => { if (ev.data && ev.data.isolation) ok(ev.data.isolation); }));
  document.body.appendChild(iframe);
  const res = await done; await new Promise(r => setTimeout(r, 1000)); iframe.remove();
  return res;
}

const BOMB_SRC = `function onFrame(s) { const a = []; while (true) a.push(new Array(1e5).fill(1)); }`;
export async function bombTest(where) {
  let maxGap = 0, last = performance.now(), on = true;
  (function hb() { const n = performance.now(); maxGap = Math.max(maxGap, n - last); last = n; if (on) setTimeout(hb, 5); })();
  await new Promise(r => setTimeout(r, 50));
  const t = performance.now(); let outcome;
  if (where === 'main') {
    const ext = await quickjsExt(BOMB_SRC, makeScene()); ext.call({}); outcome = 'returned (QuickJS limit)';
  } else {
    const w = new Worker('/worker.js', { type: 'module' }); w.postMessage({ src: BOMB_SRC });
    await new Promise(r => w.onmessage = r);
    w.postMessage({ seq: 1, payload: '{}' });
    outcome = await new Promise(r => { const wd = setTimeout(() => { w.terminate(); r('terminated by watchdog'); }, 100); w.onmessage = () => { clearTimeout(wd); r('returned'); }; });
  }
  const dt = performance.now() - t;
  await new Promise(r => setTimeout(r, 100)); on = false;
  return { where, outcome, ms: Math.round(dt), mainThreadMaxGapMs: Math.round(maxGap) };
}

window.run = run; window.isolationTest = isolationTest; window.bombTest = bombTest;
