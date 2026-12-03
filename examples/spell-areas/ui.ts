// Side panel: radius, name, colour (GM: hidden), then "Haritada yer seç" and a tap on the map
// places the circle there. Lists the circles with delete (drawer or GM) and hide/show (GM).
// Circles are drawn on the map above the grid and below tokens.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { MapApi } from '../../extensions/map/ui.ts';
import type { Circle } from './rules.ts';

const Z = 8; // above the grid (7), below tokens (10)
const PICK_Z = 20; // while placing, take the tap before tokens do

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const mount: Mount = (el, table: TableUi<{ circles?: Record<string, Circle> }>) => {
  el.innerHTML = `
    <style>
      .spell form { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; }
      .spell input[name=squares] { width: 4rem; }
      .spell input[name=label] { width: 8rem; }
      .spell button { min-height: 2.2rem; }
      .spell .hint { color: #b45309; min-height: 1.2em; }
      .spell .err { color: #c33; min-height: 1.2em; }
      .spell ul { list-style: none; padding: 0; margin: .3rem 0 0; }
      .spell li { display: flex; gap: .4rem; align-items: center; padding: .2rem 0; }
      .spell li .who { opacity: .7; font-size: .85em; }
      .spell li .btns { margin-left: auto; display: flex; gap: .3rem; }
      .spell .dot { width: .9rem; height: .9rem; border-radius: 50%; display: inline-block; flex: none; }
    </style>
    <div class="spell">
      <strong>Büyü alanları</strong>
      <form>
        <label>Yarıçap <input name="squares" type="number" min="0.5" max="200" step="0.5" value="4" inputmode="decimal"> kare</label>
        <input name="label" placeholder="ad (ör. Ateş Topu)" aria-label="Alanın adı" maxlength="30">
        <input name="color" type="color" value="#f97316" aria-label="Renk">
        <label class="gm-only" hidden><input name="hidden" type="checkbox"> gizli (sadece GM görür)</label>
        <button class="pick">Haritada yer seç</button>
      </form>
      <div class="hint"></div>
      <div class="err"></div>
      <ul></ul>
    </div>`;
  const form = el.querySelector('form')!, list = el.querySelector('ul')!;
  const hint = el.querySelector<HTMLElement>('.hint')!, err = el.querySelector<HTMLElement>('.err')!;
  const pick = el.querySelector<HTMLButtonElement>('.pick')!, gmOnly = el.querySelector<HTMLElement>('.gm-only')!;
  let circles: Record<string, Circle> = {};
  let picking = false;
  let map: MapApi | undefined;
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; return r; };
  const setPicking = (on: boolean) => {
    picking = on;
    pick.textContent = on ? 'Vazgeç' : 'Haritada yer seç';
    hint.textContent = on ? 'Dairenin merkezi için haritaya dokun.' : '';
  };
  const nameOf = (id: string) => table.users.find(u => u.id === id)?.name ?? (id === table.me?.id ? table.me?.name : '') ?? '';

  let all: Record<string, Circle> = {};
  /** Only the circles of the scene on screen (the GM may be preparing another). */
  function render() {
    const me = table.me!, here = map?.scene()?.id;
    circles = Object.fromEntries(Object.entries(all).filter(([, c]) => !c.scene || !here || c.scene === here));
    list.replaceChildren(...Object.entries(circles).map(([id, c]) => {
      const li = document.createElement('li');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = c.color;
      const text = document.createElement('span');
      text.innerHTML = `${esc(c.label || 'Alan')} · ${c.squares} kare${c.hidden ? ' <em>(gizli)</em>' : ''} <span class="who">${esc(nameOf(c.owner))}</span>`;
      const btns = document.createElement('span'); btns.className = 'btns';
      if (me.role === 'gm') {
        const h = document.createElement('button'); h.textContent = c.hidden ? 'göster' : 'gizle';
        h.onclick = () => table.command('setHidden', { id, hidden: !c.hidden }).then(say);
        btns.append(h);
      }
      if (me.role === 'gm' || c.owner === me.id) {
        const rm = document.createElement('button'); rm.textContent = 'sil';
        rm.onclick = () => table.command('remove', { id }).then(say);
        btns.append(rm);
      }
      li.append(dot, text, btns);
      return li;
    }));
    map?.redraw(Z);
  }
  table.onState((s, me) => {
    all = s.circles ?? {};
    gmOnly.hidden = me.role !== 'gm';
    render();
  });

  form.onsubmit = e => { e.preventDefault(); say({ ok: true }); setPicking(!picking); };

  let offLayer = () => {}, offPointer = () => {}, gone = false;
  table.use<MapApi>('map').then(m => {
    if (gone) return; // the panel was removed before the map was ready: draw nothing, catch no taps
    map = m;
    const offScene = m.onScene(render);
    render();
    const offL = m.addLayer(Z, (g, view) => {
      for (const c of Object.values(circles)) {
        g.globalAlpha = c.hidden ? 0.6 : 1;
        g.beginPath(); g.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        g.fillStyle = c.color + '40'; g.fill();
        g.lineWidth = 3 / view.scale; g.strokeStyle = c.color;
        if (c.hidden) g.setLineDash([12 / view.scale, 8 / view.scale]);
        g.stroke(); g.setLineDash([]);
        g.beginPath(); g.arc(c.x, c.y, 4 / view.scale, 0, Math.PI * 2); g.fillStyle = c.color; g.fill();
        const size = 14 / view.scale;
        g.font = `bold ${size}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'bottom';
        const label = `${c.label || 'Alan'} (${c.squares})${c.hidden ? ' · gizli' : ''}`;
        g.lineWidth = 3 / view.scale; g.strokeStyle = '#000'; g.strokeText(label, c.x, c.y - 6 / view.scale);
        g.fillStyle = '#fff'; g.fillText(label, c.x, c.y - 6 / view.scale);
        g.globalAlpha = 1;
      }
    });
    offLayer = () => { offL(); offScene(); };
    offPointer = m.onPointer(PICK_Z, p => {
      if (p.type !== 'down' || !picking) return false;
      setPicking(false);
      const f = new FormData(form);
      table.command('add', {
        x: Math.round(p.x), y: Math.round(p.y), squares: Number(f.get('squares')),
        label: f.get('label'), color: f.get('color'), hidden: f.get('hidden') === 'on',
      }).then(r => { if (say(r).ok) (form.elements.namedItem('label') as HTMLInputElement).value = ''; });
      return true;
    });
  });
  return () => { gone = true; offLayer(); offPointer(); };
};
export default mount;
