// Draws tokens on the map and lets you drag the ones you may move. The side panel adds,
// hides and removes tokens.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { MapApi } from '../map/ui.ts';
import type { Token } from './rules.ts';

const Z = 10; // tokens' layer on the map

const mount: Mount = (el, table: TableUi<{ tokens?: Record<string, Token> }>) => {
  el.innerHTML = `
    <style>
      .tokens { display: grid; gap: .75rem; }
      .tokens form { display: grid; grid-template-columns: 1fr auto; gap: .5rem; }
      .tokens form .row { grid-column: 1 / -1; justify-content: space-between; }
      .tokens ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; }
      .tokens li { display: flex; gap: .5rem; align-items: center; padding: .3rem .3rem .3rem .6rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); }
      .tokens li .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .tokens li.hidden .name { color: var(--danger, #c33); }
      .tokens .dot { width: 1rem; height: 1rem; border-radius: 50%; flex: none; box-shadow: 0 0 0 2px #fff6; }
      .tokens li button { min-height: 34px; padding: 0 .6rem; font-size: .9rem; }
      .tokens li.empty { background: none; display: block; }
    </style>
    <div class="tokens">
      <form>
        <input name="name" placeholder="Ad (ör. Goblin)" aria-label="Token adı" maxlength="40" autocomplete="off">
        <input name="color" type="color" value="#3b82f6" aria-label="Renk">
        <div class="row">
          <label class="gm-only" hidden><input name="hidden" type="checkbox"> oyunculardan gizle</label>
          <button class="primary" style="margin-left:auto">Ekle</button>
        </div>
      </form>
      <div class="err" role="alert"></div>
      <ul></ul>
      <details class="away" hidden><summary></summary><p class="muted">Getirdiğin token haritanın ortasına konur.</p><button name="players" hidden>Oyuncuların tokenlarını buraya getir</button><ul></ul></details>
    </div>`;
  const form = el.querySelector('form')!, list = el.querySelector('ul')!, err = el.querySelector<HTMLElement>('.err')!;
  const gmOnly = el.querySelector<HTMLElement>('.gm-only')!;
  const away = el.querySelector<HTMLDetailsElement>('details.away')!, awayList = away.querySelector('ul')!;
  let all: Record<string, Token> = {}, tokens: Record<string, Token> = {};
  const dragging = new Map<string, { x: number; y: number; pointer: number; dx: number; dy: number }>(); // local drag preview, until the server agrees
  let map: MapApi | undefined;
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; return r; };
  const canMove = (t: Token) => table.me?.role === 'gm' || t.owner === table.me?.id;

  /** Tokens of the scene on screen (the GM may be preparing another); the rest are listed apart. */
  function render() {
    const me = table.me!, here = map?.scene()?.id;
    tokens = Object.fromEntries(Object.entries(all).filter(([, t]) => !t.scene || !here || t.scene === here));
    const elsewhere = Object.entries(all).filter(([id]) => !tokens[id]);
    away.hidden = me.role !== 'gm' || !elsewhere.length;
    away.querySelector('summary')!.textContent = `Başka sahnelerde (${elsewhere.length})`;
    away.querySelector<HTMLElement>('button[name=players]')!.hidden = !elsewhere.some(([, t]) => t.owner);
    awayList.replaceChildren(...elsewhere.sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr')).map(([id, t]) => {
      const li = document.createElement('li');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = t.color;
      const name = document.createElement('span'); name.className = 'name'; name.textContent = t.name;
      const b = document.createElement('button'); b.textContent = 'buraya getir';
      b.onclick = () => { const c = map?.center() ?? { x: 0, y: 0 }; void table.command('bring', { id, x: c.x, y: c.y }).then(say); };
      li.append(dot, name, b);
      return li;
    }));
    for (const [id, d] of dragging) if (d.pointer < 0 && tokens[id] && tokens[id].x === d.x && tokens[id].y === d.y) dragging.delete(id);
    if (!Object.keys(tokens).length) list.innerHTML = `<li class="empty">Haritada token yok. ${me.role === 'gm' ? 'Eklediğin token haritanın ortasına konur; sonra sürükleyip yerine taşırsın.' : 'Kendi karakterini ekleyip haritada taşıyabilirsin.'}</li>`;
    else list.replaceChildren(...Object.entries(tokens).sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr')).map(([id, t]) => {
      const li = document.createElement('li');
      if (t.hidden) li.className = 'hidden';
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = t.color;
      const name = document.createElement('span'); name.className = 'name'; name.textContent = t.name + (t.hidden ? ' (gizli)' : '');
      li.append(dot, name);
      if (me.role === 'gm') {
        const h = document.createElement('button'); h.textContent = t.hidden ? 'göster' : 'gizle';
        h.onclick = () => table.command('setHidden', { id, hidden: !t.hidden }).then(say);
        li.append(h);
      }
      if (canMove(t)) {
        const rm = document.createElement('button'); rm.textContent = 'sil';
        rm.onclick = () => table.command('remove', { id }).then(say);
        li.append(rm);
      }
      return li;
    }));
    map?.redraw(Z);
  }
  away.querySelector<HTMLButtonElement>('button[name=players]')!.onclick = () => {
    const c = map?.center() ?? { x: 0, y: 0 };
    void table.command('bringPlayers', c).then(say);
  };
  table.onState((s, me) => {
    all = s.tokens ?? {};
    gmOnly.hidden = me.role !== 'gm';
    render();
  });

  form.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(form);
    const size = map?.scene()?.grid || 70;
    const c = map?.center() ?? { x: 0, y: 0 };
    // Step right past tokens already sitting at the drop point.
    while (Object.values(tokens).some(t => Math.hypot(t.x - c.x, t.y - c.y) < size)) c.x += size;
    const r = say(await table.command('add', { name: f.get('name'), color: f.get('color'), hidden: f.get('hidden') === 'on', x: c.x, y: c.y, size }));
    if (r.ok) (form.elements.namedItem('name') as HTMLInputElement).value = '';
  };

  const pos = (id: string, t: Token) => dragging.get(id) ?? t;
  let offLayer = () => {}, offPointer = () => {}, gone = false;
  table.use<MapApi>('map').then(m => {
    if (gone) return; // the panel was removed before the map was ready: draw nothing, catch no taps
    map = m;
    const offScene = m.onScene(render);
    render();
    const offL = m.addLayer(Z, g => {
      for (const [id, t] of Object.entries(tokens)) {
        const { x, y } = pos(id, t), r = t.size / 2;
        g.globalAlpha = t.hidden ? 0.5 : 1;
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
        g.fillStyle = t.color; g.fill();
        g.lineWidth = Math.max(2, r * 0.08); g.strokeStyle = '#fff';
        if (t.hidden) g.setLineDash([r * 0.2, r * 0.15]);
        g.stroke(); g.setLineDash([]);
        g.fillStyle = '#fff'; g.font = `bold ${r}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(t.name.slice(0, 1).toUpperCase(), x, y);
        g.font = `${Math.max(10, r * 0.45)}px system-ui`; g.textBaseline = 'top';
        g.lineWidth = 3; g.strokeStyle = '#000'; g.strokeText(t.name, x, y + r + 2); g.fillText(t.name, x, y + r + 2);
        g.globalAlpha = 1;
      }
    });
    offLayer = () => { offL(); offScene(); };
    offPointer = m.onPointer(10, p => {
      if (p.type === 'down') {
        // Topmost token under the pointer that this user may move.
        const hit = Object.entries(tokens).reverse().find(([id, t]) => canMove(t) && Math.hypot(p.x - pos(id, t).x, p.y - pos(id, t).y) <= t.size / 2);
        if (!hit) return false;
        const [id, t] = hit, at = pos(id, t);
        dragging.set(id, { x: at.x, y: at.y, pointer: p.id, dx: p.x - at.x, dy: p.y - at.y });
        return true;
      }
      const entry = [...dragging].find(([, d]) => d.pointer === p.id);
      if (!entry) return;
      const [id, d] = entry;
      d.x = p.x - d.dx; d.y = p.y - d.dy;
      if (p.type === 'up') {
        d.pointer = -1; // keep showing the dropped position until the server's copy matches
        table.command('move', { id, x: d.x, y: d.y }).then(r => { if (!say(r).ok) dragging.delete(id); m.redraw(Z); });
      }
      m.redraw(Z);
    });
  });
  return () => { gone = true; offLayer(); offPointer(); };
};
export default mount;
