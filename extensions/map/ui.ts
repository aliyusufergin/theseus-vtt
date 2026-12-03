// The board: a pannable, zoomable canvas showing the map. Other extensions draw on it through
// layers and receive pointer input through handlers (see MapApi). Draws only when something changed.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { gridOrigin, type MapTile, type Scene } from './rules.ts';

export interface View { x: number; y: number; scale: number } // world point at the canvas's top-left, and pixels per world unit
export interface PointerInfo { type: 'down' | 'move' | 'up'; x: number; y: number; id: number }
/**
 * Map images in map coordinates (full tiles, and overview tiles with `scale` < 1), loaded only when
 * they are in view and released when they have been out of view for a while. Zoomed out, the
 * overview is drawn instead of the full tiles, so a phone never holds a whole large map in memory.
 * Also used by fog for its masked tiles.
 */
export function tileCache(table: TableUi, onLoad: () => void, disposed: () => boolean) {
  interface Entry { t: MapTile; bmp?: ImageBitmap; loading?: boolean; used: number }
  const have = new Map<string, Entry>();
  let retry = 0, clock = 0;
  const load = (id: string, e: Entry) => {
    e.loading = true;
    table.asset(e.t.asset).then(b => createImageBitmap(b)).then(bmp => {
      if (disposed() || have.get(id) !== e) bmp.close(); else { e.bmp = bmp; e.loading = false; onLoad(); }
    }).catch(err => {
      // A failed download (network blip, phone asleep) is tried again shortly.
      console.error('tile', id, err);
      e.loading = false;
      if (!retry && !disposed()) retry = window.setTimeout(() => { retry = 0; onLoad(); }, 3000);
    });
  };
  return {
    set(next: Record<string, MapTile>) {
      for (const [id, e] of have) if (next[id]?.asset !== e.t.asset) { e.bmp?.close(); have.delete(id); }
      for (const [id, t] of Object.entries(next)) if (!have.has(id)) have.set(id, { t, used: 0 });
    },
    /**
     * Draw what is in view (the context is already in map coordinates), loading what is missing.
     * overview: the scene's overview scale, if it has one (every cache of a scene must choose alike).
     */
    draw(g: CanvasRenderingContext2D, view: View, overview?: number) {
      clock++;
      const dpr = devicePixelRatio || 1, w = g.canvas.width / dpr / view.scale, h = g.canvas.height / dpr / view.scale;
      const m = 0.25; // load a little beyond the edges, so panning finds tiles ready
      const x0 = view.x - w * m, y0 = view.y - h * m, x1 = view.x + w * (1 + m), y1 = view.y + h * (1 + m);
      const inView = (t: MapTile) => !(t.x >= x1 || t.y >= y1 || t.x + t.w <= x0 || t.y + t.h <= y0);
      const coarse = [...have].filter(([, e]) => (e.t.scale ?? 1) < 1 && inView(e.t));
      const full = [...have].filter(([, e]) => (e.t.scale ?? 1) === 1 && inView(e.t));
      // Full tiles once an overview pixel would cover more than about 1.6 CSS pixels. Not device pixels:
      // on a sharp phone screen that would switch to full tiles while dozens of them are in view.
      const fine = !overview || view.scale > overview * 1.6;
      // Zooming in, the overview stays underneath until the full tiles have arrived.
      const show = fine ? (full.some(([, e]) => !e.bmp) ? [...coarse, ...full] : full) : coarse;
      for (const [id, e] of show) {
        e.used = clock;
        if (e.bmp) g.drawImage(e.bmp, e.t.x, e.t.y, e.t.w, e.t.h);
        else if (!e.loading && !retry && (!fine || (e.t.scale ?? 1) === 1)) load(id, e);
      }
      // Keep a few screens' worth of tiles out of view (decoded tiles cost 1 MB each), oldest go first.
      const kept = [...have.values()].filter(e => e.bmp && e.used < clock).sort((a, b) => b.used - a.used);
      for (const e of kept.slice(48)) { e.bmp!.close(); e.bmp = undefined; }
    },
  };
}

export interface MapApi {
  /** Draw in world coordinates; higher z is drawn later. */
  addLayer(z: number, draw: (g: CanvasRenderingContext2D, view: View) => void): () => void;
  /** Offered pointer-downs from the highest z first; return true to own that pointer until it is released. */
  onPointer(z: number, handler: (p: PointerInfo) => boolean | void): () => void;
  /** Pass your layer's z when only your layer changed (a token being dragged): what lies beneath is not redrawn. */
  redraw(z?: number): void;
  center(): { x: number; y: number };
  /** World point to client (CSS pixel) coordinates. */
  toScreen(x: number, y: number): { x: number; y: number };
  /**
   * The scene on screen: for players the live one, for the GM the one they are preparing or showing.
   * Records with a `scene` field belong to that scene; draw only those of this one (and those without).
   */
  scene(): Scene | undefined;
  /** The scene the players see (for the GM it may differ from scene()). */
  liveScene(): Scene | undefined;
  /** Called when the scene on screen, or the live one, changes. */
  onScene(cb: () => void): () => void;
}

type MapState = { scene?: { current?: Scene }; scenes?: Record<string, Scene>; view?: { gm?: { id: string } }; tiles?: Record<string, MapTile> };

const mount: Mount = (el, table: TableUi<MapState>) => {
  el.innerHTML = `
    <style>
      .map-tools { position: absolute; top: .6rem; left: .6rem; display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; padding: .4rem; border-radius: 10px; background: color-mix(in srgb, var(--chrome, #1b2433) 92%, transparent); border: 1px solid var(--line, #444); }
      .map-tools label.file { display: inline-flex; align-items: center; min-height: var(--tap, 40px); padding: 0 .9rem; border: 1px solid var(--line, #444); border-radius: var(--radius, 8px); background: var(--raised, #333); cursor: pointer; }
      .map-tools label.file:focus-within { outline: 2px solid var(--accent, #36f); outline-offset: 2px; }
      .map-tools input[type=file] { position: absolute; width: 1px; height: 1px; opacity: 0; }
      .map-tools .grid { display: inline-flex; align-items: center; gap: .4rem; color: var(--muted, #aaa); }
      .map-tools input[name=grid] { width: 4.5rem; }
      .map-tools .msg:empty { display: none; }
      .map-tools .scenes { display: inline-flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
      .map-tools .scenes select { max-width: 12rem; }
      .map-tools .live { color: var(--muted, #aaa); font-size: .9rem; }
      .map-tools .live.away { color: var(--accent, #36f); }
      .map-tools .edit { display: flex; flex-wrap: wrap; gap: .4rem; flex-basis: 100%; }
      .map-tools .edit[hidden] { display: none; }
      .map-tools .edit input { flex: 1; min-width: 8rem; }
      .map-align { position: absolute; left: 50%; bottom: .8rem; transform: translateX(-50%); width: min(36rem, calc(100% - 1.2rem)); display: flex; flex-wrap: wrap; gap: .4rem .6rem; align-items: center; padding: .6rem .8rem; border-radius: 10px; background: color-mix(in srgb, var(--chrome, #1b2433) 94%, transparent); border: 1px solid var(--accent, #36f); }
      .map-align[hidden] { display: none; }
      .map-align input { width: 4.2rem; }
      .map-align p { margin: 0; flex: 1 1 14rem; }
      .map-empty { position: absolute; inset: 0; display: grid; place-items: center; padding: 1.5rem; text-align: center; pointer-events: none; }
      .map-empty > div { max-width: 26rem; display: grid; gap: .6rem; justify-items: center; }
      .map-empty b { font-size: 1.25rem; }
      .map-empty span { color: var(--muted, #aaa); }
      .map-empty .drop { pointer-events: auto; padding: 2rem 1.5rem; border: 2px dashed var(--line, #555); border-radius: 14px; }
      .map-empty .drop.over, .map-drop-over { border-color: var(--accent, #36f) !important; }
    </style>
    <canvas style="position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block"></canvas>
    <div class="map-empty" hidden><div></div></div>
    <div class="map-align" hidden>
      <p>Haritanın kendi ızgarasında <input type="number" name="across" min="1" max="20" value="3" aria-label="Kaç kare"> × aynı sayıda kareyi bir köşeden karşı köşeye sürükle. Ne kadar çok kare, o kadar doğru; yakınlaştırmak da yardım eder. Pembe çizgiler oturana kadar yeniden sürükleyebilirsin.</p>
      <button name="alignDone" class="primary">Bitti</button>
    </div>
    <div class="map-tools" hidden>
      <span class="scenes">
        <select name="scene" aria-label="Sahne"></select>
        <button name="live" class="primary">Oyunculara göster</button>
        <span class="live" role="status"></span>
        <button name="add">Yeni sahne</button>
        <button name="edit" aria-expanded="false">Düzenle</button>
      </span>
      <form class="edit" hidden>
        <input name="name" maxlength="40" aria-label="Sahnenin adı" autocomplete="off">
        <button class="primary">Adı kaydet</button>
        <button type="button" name="remove">Sahneyi sil</button>
        <button type="button" name="close">Kapat</button>
      </form>
      <label class="file">Harita yükle<input type="file" name="map" accept="image/png,image/jpeg,image/webp"></label>
      <label class="grid">Izgara <input type="number" name="grid" min="0" max="1000" step="0.01" aria-label="Izgara kare boyutu (piksel)"> px</label>
      <label class="grid"><input type="checkbox" name="gridShow"> çizgiler</label>
      <button name="align" aria-pressed="false">Haritada hizala</button>
      <span class="msg" role="status"></span>
    </div>`;
  const canvas = el.querySelector('canvas')!, g = canvas.getContext('2d')!;
  const tools = el.querySelector<HTMLElement>('.map-tools')!, msg = tools.querySelector<HTMLElement>('.msg')!;
  const fileInput = tools.querySelector<HTMLInputElement>('input[name=map]')!, gridInput = tools.querySelector<HTMLInputElement>('input[name=grid]')!;
  const empty = el.querySelector<HTMLElement>('.map-empty')!;
  const pickScene = tools.querySelector<HTMLSelectElement>('select[name=scene]')!, liveBtn = tools.querySelector<HTMLButtonElement>('button[name=live]')!;
  const liveNote = tools.querySelector<HTMLElement>('.live')!, editBtn = tools.querySelector<HTMLButtonElement>('button[name=edit]')!;
  const editForm = tools.querySelector<HTMLFormElement>('form.edit')!, nameInput = editForm.querySelector<HTMLInputElement>('input[name=name]')!;

  let scene: Scene | undefined, live: Scene | undefined, fitted = false, rev = '', disposed = false;
  let aligning = false;
  const gridShow = tools.querySelector<HTMLInputElement>('input[name=gridShow]')!;
  const sceneWatchers = new Set<() => void>();
  const tiles = tileCache(table, () => redraw(), () => disposed);
  const view: View = { x: 0, y: 0, scale: 1 };
  const layers: { z: number; draw: (g: CanvasRenderingContext2D, v: View) => void }[] = [];
  layers.push({ z: 7, draw: g => gridLayer(g) });
  const handlers: { z: number; h: (p: PointerInfo) => boolean | void }[] = [];
  let frame = 0;
  // Everything below the z that keeps changing (tokens while one is dragged) is kept as one picture
  // and redrawn only when the view, or something beneath, changes. Phones cannot redraw every tile
  // and the fog each frame.
  const below = document.createElement('canvas'), bg = below.getContext('2d')!;
  let changed = Infinity; // lowest z changed since the last frame; -Infinity: everything
  let hint = -Infinity, belowZ = -Infinity, belowKey = ''; // `below` holds the tiles and the layers under belowZ
  const redraw = (z?: number) => {
    changed = Math.min(changed, typeof z === 'number' && Number.isFinite(z) ? z : -Infinity);
    if (!frame && !disposed) frame = requestAnimationFrame(paint);
  };

  function draw(c: CanvasRenderingContext2D, from: number, to: number) {
    const dpr = devicePixelRatio || 1;
    c.setTransform(dpr * view.scale, 0, 0, dpr * view.scale, -view.x * view.scale * dpr, -view.y * view.scale * dpr);
    if (scene && from === -Infinity) tiles.draw(c, view, scene.overview);
    for (const l of layers) if (l.z >= from && l.z < to) { c.save(); try { l.draw(c, view); } catch (e) { console.error(e); } c.restore(); }
  }

  function paint() {
    frame = 0;
    if (changed > -Infinity && changed < Infinity) hint = changed;
    const key = `${canvas.width} ${canvas.height} ${view.x} ${view.y} ${view.scale}`;
    if (key !== belowKey || changed < belowZ || hint !== belowZ) {
      belowKey = key; belowZ = hint;
      if (below.width !== canvas.width || below.height !== canvas.height) { below.width = canvas.width; below.height = canvas.height; }
      bg.setTransform(1, 0, 0, 1, 0, 0); bg.clearRect(0, 0, below.width, below.height);
      if (belowZ > -Infinity) draw(bg, -Infinity, belowZ);
    }
    changed = Infinity;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    if (belowZ > -Infinity) { g.drawImage(below, 0, 0); draw(g, belowZ, Infinity); }
    else draw(g, -Infinity, Infinity);
  }

  // The grid sits above fog (z 5) and below tokens (z 10).
  // While aligning, the GM's lines show even if hidden, so the GM sees them meet the image's.
  const gridLayer = (g: CanvasRenderingContext2D) => {
    if (!scene || !(scene.grid > 0) || (scene.gridHidden && !aligning)) return;
    const o = gridOrigin(scene), step = scene.grid;
    g.beginPath();
    for (let x = o.x; x <= scene.width; x += step) { g.moveTo(x, 0); g.lineTo(x, scene.height); }
    for (let y = o.y; y <= scene.height; y += step) { g.moveTo(0, y); g.lineTo(scene.width, y); }
    g.strokeStyle = aligning ? 'rgba(255,80,200,.9)' : 'rgba(128,128,128,.45)'; g.lineWidth = (aligning ? 2 : 1) / view.scale; g.stroke();
  };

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
    tools.hidden = me.role !== 'gm';
    const before = `${scene?.id} ${scene?.rev} ${live?.id}`;
    live = s.scene?.current;
    // The GM sees the scene they chose to look at; players always the live one.
    scene = (s.view?.gm && s.scenes?.[s.view.gm.id]) || live;
    const all = Object.values(s.scenes ?? {});
    if (!all.length && live) all.push({ ...live, name: live.name ?? 'Sahne 1' });
    pickScene.replaceChildren(...all.map(o => {
      const opt = document.createElement('option');
      opt.value = o.id ?? ''; opt.textContent = (o.name ?? 'Sahne') + (o.id === live?.id ? ' (oyuncularda)' : '');
      opt.selected = o.id === scene?.id;
      return opt;
    }));
    tools.querySelector<HTMLElement>('.scenes')!.hidden = !scene;
    const here = !!scene && scene.id === live?.id;
    liveBtn.hidden = here; liveNote.classList.toggle('away', !here);
    liveNote.textContent = here ? 'Oyuncular bu sahneyi görüyor' : `Hazırlanıyor; oyuncular ${live?.name ? `“${live.name}”` : 'başka bir sahne'} görüyor`;
    editBtn.hidden = !scene?.id;
    if (document.activeElement !== nameInput) nameInput.value = scene?.name ?? '';
    // An empty table says what to do first.
    empty.hidden = !!scene;
    if (!scene) empty.firstElementChild!.innerHTML = me.role === 'gm'
      ? '<div class="drop"><b>Harita görselini buraya bırak</b><br><span>ya da sol üstteki Harita yükle ile seç. PNG, JPEG ya da WebP; büyük haritalar da olur.</span></div>'
      : '<b>Henüz harita yok</b><span>GM bir harita açınca burada görünecek.</span>';
    if (document.activeElement !== gridInput) gridInput.value = String(scene?.grid ?? 0);
    gridShow.checked = !scene?.gridHidden;
    if (scene && `${scene.id} ${scene.rev}` !== rev) { rev = `${scene.id} ${scene.rev}`; fit(); }
    // Only this scene's tiles (a table from before scenes has tiles without one).
    tiles.set(Object.fromEntries(Object.entries(s.tiles ?? {}).filter(([, t]) => t.scene === scene?.id)));
    redraw();
    if (before !== `${scene?.id} ${scene?.rev} ${live?.id}`) for (const cb of sceneWatchers) try { cb(); } catch (e) { console.error(e); }
  });

  // Scenes (GM): choose one to prepare, show it to the players, add, rename, delete.
  const run = async (name: string, args: unknown) => { const r = await table.command(name, args); msg.textContent = r.ok ? '' : r.error ?? ''; return r.ok; };
  pickScene.onchange = () => void run('view', { id: pickScene.value });
  liveBtn.onclick = () => void run('goLive', { id: scene?.id });
  tools.querySelector<HTMLButtonElement>('button[name=add]')!.onclick = () => void run('addScene', {});
  const openEdit = (open: boolean) => { editForm.hidden = !open; editBtn.setAttribute('aria-expanded', String(open)); if (open) { nameInput.value = scene?.name ?? ''; nameInput.focus(); } };
  editBtn.onclick = () => openEdit(editBtn.getAttribute('aria-expanded') !== 'true');
  editForm.querySelector<HTMLButtonElement>('button[name=close]')!.onclick = () => openEdit(false);
  editForm.onsubmit = async e => { e.preventDefault(); if (await run('renameScene', { id: scene?.id, name: nameInput.value })) openEdit(false); };
  editForm.querySelector<HTMLButtonElement>('button[name=remove]')!.onclick = async () => {
    if (!scene?.id) return;
    if (scene.id === live?.id) { msg.textContent = 'Oyuncuların gördüğü sahne silinemez; önce başka bir sahneye geç'; return; }
    if (!window.confirm(`“${scene.name}” sahnesi, haritası ve içindeki tokenlarla silinsin mi?`)) return;
    if (await run('removeScene', { id: scene.id })) openEdit(false);
  };

  // GM tools: choose a file, or drop one on the map.
  async function upload(f: File) {
    msg.textContent = 'Harita yükleniyor…';
    try {
      const asset = await table.upload(f);
      const r = await table.command('setMap', { asset });
      msg.textContent = r.ok ? '' : r.error ?? '';
    } catch (e) { msg.textContent = String((e as Error).message ?? e); }
  }
  el.addEventListener('dragover', e => { if (table.me?.role !== 'gm' || !e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); el.classList.add('map-drop-over'); empty.querySelector('.drop')?.classList.add('over'); });
  el.addEventListener('dragleave', () => { el.classList.remove('map-drop-over'); empty.querySelector('.drop')?.classList.remove('over'); });
  el.addEventListener('drop', e => {
    el.classList.remove('map-drop-over');
    const f = e.dataTransfer?.files?.[0];
    if (table.me?.role !== 'gm' || !f) return;
    e.preventDefault();
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { msg.textContent = 'Harita PNG, JPEG ya da WebP olmalı.'; return; }
    void upload(f);
  });
  fileInput.onchange = async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    await upload(f);
    fileInput.value = '';
  };
  gridInput.onchange = async () => {
    const r = await table.command('setGrid', { size: Number(gridInput.value) });
    msg.textContent = r.ok ? '' : r.error ?? '';
  };
  gridShow.onchange = () => void run('setGrid', { show: gridShow.checked });

  // Aligning the grid with the image's: the GM drags over n × n of the image's squares, corner to corner.
  const alignBtn = tools.querySelector<HTMLButtonElement>('button[name=align]')!, alignBox = el.querySelector<HTMLElement>('.map-align')!;
  const across = alignBox.querySelector<HTMLInputElement>('input[name=across]')!;
  let mark: { x0: number; y0: number; x1: number; y1: number; id: number } | undefined;
  const setAligning = (on: boolean) => { aligning = on; mark = undefined; alignBox.hidden = !on; alignBtn.setAttribute('aria-pressed', String(on)); redraw(); };
  alignBtn.onclick = () => setAligning(!aligning);
  alignBox.querySelector<HTMLButtonElement>('button[name=alignDone]')!.onclick = () => setAligning(false);
  layers.push({ z: 30, draw: g => {
    if (!mark) return;
    const n = Math.max(1, Math.round(Number(across.value)) || 1);
    const x = Math.min(mark.x0, mark.x1), y = Math.min(mark.y0, mark.y1), w = Math.abs(mark.x1 - mark.x0), h = Math.abs(mark.y1 - mark.y0);
    g.beginPath();
    for (let i = 0; i <= n; i++) { g.moveTo(x + (w * i) / n, y); g.lineTo(x + (w * i) / n, y + h); g.moveTo(x, y + (h * i) / n); g.lineTo(x + w, y + (h * i) / n); }
    g.strokeStyle = '#facc15'; g.lineWidth = 2 / view.scale; g.stroke();
  } });
  handlers.push({ z: 30, h: p => {
    if (p.type === 'down') {
      if (!aligning || table.me?.role !== 'gm') return false;
      mark = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, id: p.id };
      return true;
    }
    if (!mark || mark.id !== p.id) return;
    mark.x1 = p.x; mark.y1 = p.y;
    if (p.type === 'up') {
      const n = Math.max(1, Math.round(Number(across.value)) || 1);
      const left = Math.min(mark.x0, mark.x1), top = Math.min(mark.y0, mark.y1);
      const size = (Math.abs(mark.x1 - mark.x0) + Math.abs(mark.y1 - mark.y0)) / 2 / n;
      mark = undefined;
      // A square starts at the dragged corner: the rules keep it as an offset within one square.
      if (size < 10) msg.textContent = 'Kare çok küçük çıktı: birkaç kareyi köşeden köşeye sürükle.';
      else void run('setGrid', { size, x: left, y: top });
    }
    redraw();
  } });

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
    liveScene: () => live,
    onScene(cb) { sceneWatchers.add(cb); return () => { sceneWatchers.delete(cb); }; },
    toScreen: (x, y) => { const r = canvas.getBoundingClientRect(); return { x: r.left + (x - view.x) * view.scale, y: r.top + (y - view.y) * view.scale }; },
  };
  return { api, cleanup: () => { disposed = true; cancelAnimationFrame(frame); resize.disconnect(); tiles.set({}); } };
};
export default mount;
