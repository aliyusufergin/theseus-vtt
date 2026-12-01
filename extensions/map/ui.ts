// The board: a pannable, zoomable canvas showing the map. Other extensions draw on it through
// layers and receive pointer input through handlers (see MapApi). Draws only when something changed.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { Scene } from './rules.ts';

export interface View { x: number; y: number; scale: number } // world point at the canvas's top-left, and pixels per world unit
export interface PointerInfo { type: 'down' | 'move' | 'up'; x: number; y: number; id: number }
export interface MapApi {
  /** Draw in world coordinates; higher z is drawn later. */
  addLayer(z: number, draw: (g: CanvasRenderingContext2D, view: View) => void): () => void;
  /** Offered pointer-downs from the highest z first; return true to own that pointer until it is released. */
  onPointer(z: number, handler: (p: PointerInfo) => boolean | void): () => void;
  redraw(): void;
  center(): { x: number; y: number };
  /** World point to client (CSS pixel) coordinates. */
  toScreen(x: number, y: number): { x: number; y: number };
  scene(): Scene | undefined;
}

const mount: Mount = (el, table: TableUi<{ scene?: { current?: Scene } }>) => {
  el.innerHTML = `
    <canvas style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block;background:#222"></canvas>
    <div class="tools" style="position:absolute;top:.5rem;left:.5rem;display:none;flex-wrap:wrap;gap:.5rem;align-items:center;background:#000a;color:#fff;padding:.3rem .5rem;border-radius:6px;font-size:.85rem" hidden>
      <label>Harita: <input type="file" name="map" accept="image/png,image/jpeg,image/webp"></label>
      <label>Izgara <input type="number" name="grid" min="0" max="1000" step="1" style="width:4.5rem"> px</label>
      <span class="msg"></span>
    </div>`;
  const canvas = el.querySelector('canvas')!, g = canvas.getContext('2d')!;
  const tools = el.querySelector<HTMLElement>('.tools')!, msg = tools.querySelector<HTMLElement>('.msg')!;
  const fileInput = tools.querySelector<HTMLInputElement>('input[name=map]')!, gridInput = tools.querySelector<HTMLInputElement>('input[name=grid]')!;

  let scene: Scene | undefined, image: ImageBitmap | undefined, loading = '', fitted = false;
  const view: View = { x: 0, y: 0, scale: 1 };
  const layers: { z: number; draw: (g: CanvasRenderingContext2D, v: View) => void }[] = [];
  const handlers: { z: number; h: (p: PointerInfo) => boolean | void }[] = [];
  let frame = 0, disposed = false;
  const redraw = () => { if (!frame && !disposed) frame = requestAnimationFrame(paint); };

  function paint() {
    frame = 0;
    const dpr = devicePixelRatio || 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, -view.x * view.scale * dpr, -view.y * view.scale * dpr);
    if (scene && image) {
      g.drawImage(image, 0, 0, scene.width, scene.height);
      if (scene.grid > 0) {
        g.beginPath();
        for (let x = 0; x <= scene.width; x += scene.grid) { g.moveTo(x, 0); g.lineTo(x, scene.height); }
        for (let y = 0; y <= scene.height; y += scene.grid) { g.moveTo(0, y); g.lineTo(scene.width, y); }
        g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1 / view.scale; g.stroke();
      }
    }
    for (const l of layers) { g.save(); try { l.draw(g, view); } catch (e) { console.error(e); } g.restore(); }
  }

  function fit() {
    if (!scene || !canvas.clientWidth) return;
    view.scale = Math.min(canvas.clientWidth / scene.width, canvas.clientHeight / scene.height);
    view.x = (scene.width - canvas.clientWidth / view.scale) / 2;
    view.y = (scene.height - canvas.clientHeight / view.scale) / 2;
    fitted = true;
  }

  const resize = new ResizeObserver(() => {
    const dpr = devicePixelRatio || 1;
    canvas.width = Math.round(canvas.clientWidth * dpr); canvas.height = Math.round(canvas.clientHeight * dpr);
    if (!fitted) fit();
    redraw();
  });
  resize.observe(canvas);

  table.onState(async (s, me) => {
    tools.style.display = me.role === 'gm' ? 'flex' : 'none';
    scene = s.scene?.current;
    if (document.activeElement !== gridInput) gridInput.value = String(scene?.grid ?? 0);
    if (scene && scene.asset !== loading) {
      loading = scene.asset; fitted = false;
      try {
        const bmp = await createImageBitmap(await table.asset(scene.asset));
        if (disposed) bmp.close();
        else if (loading === scene?.asset) { image?.close(); image = bmp; fit(); }
      } catch (e) { console.error('map image', e); }
    }
    if (!scene) { image?.close(); image = undefined; loading = ''; }
    redraw();
  });

  // GM tools
  fileInput.onchange = async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    msg.textContent = 'yükleniyor…';
    try {
      const bmp = await createImageBitmap(f);
      const asset = await table.upload(f);
      const r = await table.command('setMap', { asset, width: bmp.width, height: bmp.height });
      bmp.close();
      msg.textContent = r.ok ? '' : r.error ?? '';
    } catch (e) { msg.textContent = String((e as Error).message ?? e); }
    fileInput.value = '';
  };
  gridInput.onchange = async () => {
    const r = await table.command('setGrid', { size: Number(gridInput.value) });
    msg.textContent = r.ok ? '' : r.error ?? '';
  };

  // Pointer input: handlers first, otherwise one finger/mouse pans and two fingers pinch-zoom.
  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: view.x + (e.clientX - r.left) / view.scale, y: view.y + (e.clientY - r.top) / view.scale };
  };
  const owned = new Map<number, (p: PointerInfo) => boolean | void>();
  const panning = new Map<number, { x: number; y: number }>(); // pointerId -> last client position
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    const w = toWorld(e);
    for (const { h } of [...handlers].sort((a, b) => b.z - a.z)) {
      if (panning.size === 0 && h({ type: 'down', ...w, id: e.pointerId })) { owned.set(e.pointerId, h); return; }
    }
    panning.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  canvas.addEventListener('pointermove', e => {
    const h = owned.get(e.pointerId);
    if (h) { h({ type: 'move', ...toWorld(e), id: e.pointerId }); return; }
    const last = panning.get(e.pointerId);
    if (!last) return;
    if (panning.size === 1) {
      view.x -= (e.clientX - last.x) / view.scale; view.y -= (e.clientY - last.y) / view.scale;
    } else if (panning.size === 2) {
      const [a, b] = [...panning.entries()].map(([id, p]) => (id === e.pointerId ? { x: e.clientX, y: e.clientY } : p));
      const [pa, pb] = [...panning.values()];
      const before = Math.hypot(pa.x - pb.x, pa.y - pb.y), after = Math.hypot(a.x - b.x, a.y - b.y);
      if (before > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, after / before);
    }
    panning.set(e.pointerId, { x: e.clientX, y: e.clientY });
    redraw();
  });
  const release = (e: PointerEvent) => {
    const h = owned.get(e.pointerId);
    if (h) { owned.delete(e.pointerId); h({ type: 'up', ...toWorld(e), id: e.pointerId }); }
    panning.delete(e.pointerId);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  function zoomAt(clientX: number, clientY: number, factor: number) {
    const r = canvas.getBoundingClientRect();
    const before = toWorld({ clientX, clientY });
    view.scale = Math.min(8, Math.max(0.02, view.scale * factor));
    view.x = before.x - (clientX - r.left) / view.scale; view.y = before.y - (clientY - r.top) / view.scale;
  }
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY / 500)); redraw(); }, { passive: false });

  const api: MapApi = {
    addLayer(z, draw) { const l = { z, draw }; layers.push(l); layers.sort((a, b) => a.z - b.z); redraw(); return () => { layers.splice(layers.indexOf(l), 1); redraw(); }; },
    onPointer(z, h) { const e = { z, h }; handlers.push(e); return () => { handlers.splice(handlers.indexOf(e), 1); }; },
    redraw,
    center: () => ({ x: view.x + canvas.clientWidth / 2 / view.scale, y: view.y + canvas.clientHeight / 2 / view.scale }),
    scene: () => scene,
    toScreen: (x, y) => { const r = canvas.getBoundingClientRect(); return { x: r.left + (x - view.x) * view.scale, y: r.top + (y - view.y) * view.scale }; },
  };
  return { api, cleanup: () => { disposed = true; cancelAnimationFrame(frame); resize.disconnect(); image?.close(); } };
};
export default mount;
