// Fog on the board. Players: the masked edge tiles from the server, and darkness over fogged
// cells. GM: a translucent shade over fogged cells, and tools to reveal or hide by dragging.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { tileCache, type MapApi } from '../map/ui.ts';
import type { FogState, FogTile } from './rules.ts';

const mount: Mount = (el, table: TableUi<{ fog?: { state?: FogState }; fogtiles?: Record<string, FogTile> }>) => {
  el.innerHTML = `
    <style>
      .fog .row { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; margin-top: .3rem; }
      .fog button[aria-pressed=true] { outline: 2px solid #3b82f6; }
      .fog .err { color: #c33; min-height: 1.2em; }
    </style>
    <div class="fog">
      <strong>Sis</strong>
      <div class="row">
        <label><input type="checkbox" name="on"> açık</label>
        <button name="tool" value="" aria-pressed="true">kaydır</button>
        <button name="tool" value="show">alan aç</button>
        <button name="tool" value="hide">alan kapat</button>
      </div>
      <div class="row"><button name="allShow">hepsini aç</button><button name="allHide">hepsini kapat</button></div>
      <div class="err"></div>
    </div>`;
  const on = el.querySelector<HTMLInputElement>('input[name=on]')!, err = el.querySelector<HTMLElement>('.err')!;
  const toolButtons = [...el.querySelectorAll<HTMLButtonElement>('button[name=tool]')];
  let fog: FogState | undefined, tool = '', map: MapApi | undefined, disposed = false;
  let drag: { x0: number; y0: number; x1: number; y1: number; id: number } | undefined;
  const masked = tileCache(table, () => map?.redraw(), () => disposed);
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; };

  table.onState((s, me) => {
    el.style.display = me.role === 'gm' ? '' : 'none';
    fog = s.fog?.state;
    on.checked = !!fog?.on;
    masked.set(Object.fromEntries(Object.entries(s.fogtiles ?? {}).map(([id, t]) => [id, { x: t.left, y: t.top, w: t.w, h: t.h, asset: t.asset, rev: '', scale: t.scale }])));
    map?.redraw();
  });
  on.onchange = () => table.command('enable', { on: on.checked }).then(say);
  for (const b of toolButtons) b.onclick = () => { tool = b.value; for (const o of toolButtons) o.setAttribute('aria-pressed', String(o === b)); };
  el.querySelector<HTMLButtonElement>('button[name=allShow]')!.onclick = () => table.command('all', { show: true }).then(say);
  el.querySelector<HTMLButtonElement>('button[name=allHide]')!.onclick = () => table.command('all', { show: false }).then(say);

  let offLayer = () => {}, offPointer = () => {};
  table.use<MapApi>('map').then(m => {
    map = m;
    // Below tokens (z 10): a player's own token stays visible even inside fog.
    offLayer = m.addLayer(5, (g, view) => {
      const gm = table.me?.role === 'gm';
      if (!gm) masked.draw(g, view, m.scene()?.overview);
      if (fog?.on) {
        const bits = Uint8Array.from(atob(fog.bits), c => c.charCodeAt(0));
        g.fillStyle = gm ? 'rgba(0,0,0,.45)' : '#111';
        g.beginPath();
        for (let r = 0; r < fog.rows; r++) for (let c = 0; c < fog.cols; c++) {
          const i = r * fog.cols + c;
          if (bits[i >> 3] & (1 << (i & 7))) continue;
          let end = c; while (end + 1 < fog.cols && !(bits[(i + end + 1 - c) >> 3] & (1 << ((i + end + 1 - c) & 7)))) end++;
          g.rect(c * fog.cell, r * fog.cell, (end - c + 1) * fog.cell, fog.cell);
          c = end;
        }
        g.fill();
      }
      if (drag) {
        g.strokeStyle = tool === 'show' ? '#4ade80' : '#f87171'; g.lineWidth = 2 / view.scale;
        g.strokeRect(Math.min(drag.x0, drag.x1), Math.min(drag.y0, drag.y1), Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0));
      }
    });
    // Above tokens, so the GM's reveal tool works anywhere; only active while a tool is chosen.
    offPointer = m.onPointer(20, p => {
      if (p.type === 'down') {
        if (!tool || table.me?.role !== 'gm') return false;
        drag = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, id: p.id };
        return true;
      }
      if (!drag || drag.id !== p.id) return;
      drag.x1 = p.x; drag.y1 = p.y;
      if (p.type === 'up') {
        const d = drag; drag = undefined;
        const x = Math.min(d.x0, d.x1), y = Math.min(d.y0, d.y1), w = Math.abs(d.x1 - d.x0), h = Math.abs(d.y1 - d.y0);
        if (w > 1 && h > 1) table.command('reveal', { x, y, w, h, show: tool === 'show' }).then(say);
      }
      m.redraw();
    });
  });
  return () => { disposed = true; offLayer(); offPointer(); masked.set({}); };
};
export default mount;
