// Side panel: "Cetveli seç" turns the ruler on; then dragging on the map measures (instead of
// panning or moving tokens). Everyone's live lines are drawn on the map with squares and metres.
// The GM sets metres per square here and can clear lines left behind.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { MapApi } from '../../extensions/map/ui.ts';
import { countSquares, DEFAULT_DIAGONAL, DEFAULT_GRID, DEFAULT_METERS, DIAGONALS, toMeters, type Diagonal, type Line, type Settings } from './rules.ts';

const Z = 12; // above tokens (10)
const PICK_Z = 30; // while the ruler is on, take the drag before tokens and panning do
const SEND_EVERY = 80; // ms between updates sent while dragging

const fmt = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const reading = (squares: number, meters: number) => `${fmt(squares)} kare · ${fmt(meters)} m`;

const mount: Mount = (el, table: TableUi<{ lines?: Record<string, Line>; settings?: { scale?: Settings; diagonal?: { rule: Diagonal } } }>) => {
  el.innerHTML = `
    <style>
      .ruler { display: grid; gap: .75rem; }
      .ruler .now { font-size: 1.3rem; font-weight: 600; min-height: 1.6rem; }
      .ruler form { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
      .ruler input[name=meters] { width: 5rem; }
      .ruler ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; }
      .ruler li { display: flex; align-items: center; justify-content: space-between; gap: .5rem; min-height: 2rem; padding: .3rem .6rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); }
      .ruler .toggle { width: 100%; }
      .ruler .hint:empty, .ruler .now:empty, .ruler .scale-view:empty { display: none; }
    </style>
    <div class="ruler">
      <button class="toggle primary" type="button">Cetveli seç</button>
      <div class="muted hint"></div>
      <div class="now" aria-live="polite"></div>
      <div class="scale-view muted"></div>
      <form class="scale" hidden>
        <label>1 kare = <input name="meters" inputmode="decimal" aria-label="Bir karenin metre karşılığı"> metre</label>
        <button>Kaydet</button>
      </form>
      <label class="diag" hidden>Çapraz <select name="diagonal" aria-label="Çapraz adımlar nasıl sayılsın">${Object.entries(DIAGONALS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <div class="err" role="alert"></div>
      <ul></ul>
      <button class="clear-all" type="button" hidden>Tüm ölçümleri sil</button>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const toggle = q<HTMLButtonElement>('.toggle'), hint = q('.hint'), now = q('.now'), scaleView = q('.scale-view');
  const form = q<HTMLFormElement>('.scale'), metersInput = q<HTMLInputElement>('input[name=meters]');
  const diag = q<HTMLElement>('.diag'), diagSelect = q<HTMLSelectElement>('select[name=diagonal]');
  const err = q('.err'), list = q('ul'), clearAll = q<HTMLButtonElement>('.clear-all');

  let lines: Record<string, Line> = {}, perSquare = DEFAULT_METERS, rule: Diagonal = DEFAULT_DIAGONAL;
  let on = false;
  let map: MapApi | undefined;
  /** This user's drag, drawn at once; the server's copy follows. */
  let drag: { pointer: number; x1: number; y1: number; x2: number; y2: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined, lastSent = 0;
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; return r; };
  const nameOf = (id: string) => table.users.find(u => u.id === id)?.name ?? '';
  const meId = () => table.me?.id ?? '';

  const setOn = (v: boolean) => {
    on = v;
    toggle.textContent = v ? 'Cetveli bırak' : 'Cetveli seç';
    toggle.classList.toggle('primary', !v);
    hint.textContent = v ? 'Haritada bir noktadan diğerine sürükle. Bırakınca çizgi kaybolur.' : '';
  };
  toggle.onclick = () => setOn(!on);

  /** Local preview: snap like the server does. */
  const snapped = (d: NonNullable<typeof drag>) => {
    const s = map?.scene(), grid = s?.grid || DEFAULT_GRID, gx = s?.grid ? s.gridX ?? 0 : 0, gy = s?.grid ? s.gridY ?? 0 : 0;
    const cx = (v: number) => Math.floor((v - gx) / grid), cy = (v: number) => Math.floor((v - gy) / grid);
    const [c1, r1, c2, r2] = [cx(d.x1), cy(d.y1), cx(d.x2), cy(d.y2)];
    const squares = countSquares(c2 - c1, r2 - r1, rule);
    return { x1: gx + (c1 + 0.5) * grid, y1: gy + (r1 + 0.5) * grid, x2: gx + (c2 + 0.5) * grid, y2: gy + (r2 + 0.5) * grid, squares, meters: toMeters(squares, perSquare) };
  };

  const send = () => {
    timer = undefined;
    if (!drag) return;
    lastSent = Date.now();
    void table.command('measure', { x1: drag.x1, y1: drag.y1, x2: drag.x2, y2: drag.y2 }).then(say);
  };
  const sendSoon = () => {
    if (timer) return;
    timer = setTimeout(send, Math.max(0, SEND_EVERY - (Date.now() - lastSent)));
  };

  table.onState((s, me) => {
    lines = s.lines ?? {};
    perSquare = s.settings?.scale?.meters ?? DEFAULT_METERS;
    rule = s.settings?.diagonal?.rule ?? DEFAULT_DIAGONAL;
    const gm = me.role === 'gm';
    form.hidden = !gm; diag.hidden = !gm;
    diagSelect.value = rule;
    scaleView.textContent = gm ? '' : `1 kare = ${fmt(perSquare)} metre · ${DIAGONALS[rule] ?? ''}`;
    if (document.activeElement !== metersInput) metersInput.value = fmt(perSquare);
    const others = Object.entries(lines).filter(([id]) => id !== me.id || !drag);
    list.replaceChildren(...others.map(([id, l]) => {
      const li = document.createElement('li');
      const text = document.createElement("span");
      text.textContent = `${id === me.id ? "Sen" : nameOf(l.owner) || "Biri"}: ${reading(l.squares, l.meters)}`;
      li.append(text);
      // My line left behind (the page closed mid-drag): I can remove it.
      if (id === me.id) { const rm = document.createElement("button"); rm.textContent = "sil"; rm.onclick = () => table.command("clear").then(say); li.append(rm); }
      return li;
    }));
    clearAll.hidden = !gm || !Object.keys(lines).length;
    map?.redraw(Z);
  });

  form.onsubmit = async e => {
    e.preventDefault();
    const r = say(await table.command('setScale', { meters: metersInput.value }));
    if (r.ok) metersInput.blur();
  };
  diagSelect.onchange = () => table.command('setDiagonal', { rule: diagSelect.value }).then(say);
  clearAll.onclick = () => table.command('clearAll').then(say);

  let offLayer = () => {}, offPointer = () => {}, gone = false;
  table.use<MapApi>('map').then(m => {
    if (gone) return;
    map = m;
    offLayer = m.addLayer(Z, (g, view) => {
      const items: { x1: number; y1: number; x2: number; y2: number; squares: number; meters: number; who: string; mine: boolean }[] = [];
      for (const [id, l] of Object.entries(lines)) if (!(id === meId() && drag)) items.push({ ...l, who: id === meId() ? '' : nameOf(l.owner), mine: id === meId() });
      if (drag) items.push({ ...snapped(drag), who: '', mine: true });
      const px = 1 / view.scale;
      for (const l of items) {
        const color = l.mine ? '#facc15' : '#38bdf8';
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(l.x1, l.y1); g.lineTo(l.x2, l.y2);
        g.lineWidth = 7 * px; g.strokeStyle = 'rgba(0,0,0,.6)'; g.stroke();
        g.lineWidth = 3.5 * px; g.strokeStyle = color; g.setLineDash([10 * px, 6 * px]); g.stroke(); g.setLineDash([]);
        for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) {
          g.beginPath(); g.arc(x, y, 6 * px, 0, Math.PI * 2); g.fillStyle = color; g.fill();
          g.lineWidth = 2 * px; g.strokeStyle = '#000'; g.stroke();
        }
        // The reading in a dark pill beside the end point, readable over any map.
        const text = (l.who ? l.who + ': ' : '') + reading(l.squares, l.meters);
        const size = 16 * px;
        g.font = `bold ${size}px system-ui`;
        const w = g.measureText(text).width, pad = 6 * px;
        const tx = l.x2 + 14 * px, ty = l.y2 - 14 * px - size;
        g.fillStyle = 'rgba(0,0,0,.75)';
        g.beginPath(); g.roundRect(tx - pad, ty - pad, w + 2 * pad, size + 2 * pad, 6 * px); g.fill();
        g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'top'; g.fillText(text, tx, ty);
      }
    });
    offPointer = m.onPointer(PICK_Z, p => {
      if (p.type === 'down') {
        if (!on || drag) return false;
        drag = { pointer: p.id, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
        now.textContent = reading(0, 0);
        send();
        m.redraw(Z);
        return true;
      }
      if (!drag || drag.pointer !== p.id) return;
      drag.x2 = p.x; drag.y2 = p.y;
      const s = snapped(drag);
      now.textContent = (p.type === 'up' ? 'Son ölçüm: ' : '') + reading(s.squares, s.meters);
      if (p.type === 'up') {
        if (timer) { clearTimeout(timer); timer = undefined; }
        drag = undefined;
        void table.command('clear').then(say);
      } else sendSoon();
      m.redraw(Z);
    });
  });
  return () => { gone = true; if (timer) clearTimeout(timer); offLayer(); offPointer(); if (drag) void table.command('clear'); };
};
export default mount;
