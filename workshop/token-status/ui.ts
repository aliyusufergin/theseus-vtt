// Side panel: pick a token (or tap it on the map), then switch its marks on and off and set its
// health. The GM also chooses what players see of a token's health, and edits the mark list.
// On the map: a health bar above each token and small coloured marks along its upper rim.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { MapApi } from '../../extensions/map/ui.ts';
import { DEFAULTS, ROUGH, type Condition, type Hp, type Rough, type Tok } from './rules.ts';

const Z = 11; // just above tokens (10)

type State = { tok?: Record<string, Tok>; hp?: Record<string, Hp>; conditions?: { list?: { items: Condition[] } } };

const ROUGH_FILL: Record<Rough, number> = { ok: 1, hurt: 0.7, bad: 0.3, down: 0 };
const barColor = (f: number) => (f > 0.5 ? '#22c55e' : f > 0.25 ? '#eab308' : '#ef4444');

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .tst { display: grid; gap: .75rem; }
      .tst .marks { display: flex; flex-wrap: wrap; gap: .4rem; }
      .tst .marks button { display: inline-flex; align-items: center; gap: .4rem; }
      .tst .marks button[aria-pressed=true] { border-color: var(--accent, #36f); background: color-mix(in srgb, var(--accent, #36f) 25%, var(--raised, #333)); }
      .tst .dot { width: .9rem; height: .9rem; border-radius: 50%; flex: none; box-shadow: 0 0 0 2px #fff6; }
      .tst .hp { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
      .tst .hp input { width: 5rem; }
      .tst .bar { height: .6rem; border-radius: 99px; background: var(--surface, #8882); overflow: hidden; }
      .tst .bar > i { display: block; height: 100%; }
      .tst section { display: grid; gap: .5rem; }
      .tst h4 { margin: 0; font-size: .9rem; color: var(--muted, #aaa); font-weight: 600; }
      .tst ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; }
      .tst li { display: flex; gap: .5rem; align-items: center; }
      .tst li .name { flex: 1; }
      .tst details summary { cursor: pointer; min-height: var(--tap, 40px); display: flex; align-items: center; }
    </style>
    <div class="tst">
      <label>Token <select name="token" aria-label="Token"></select></label>
      <p class="empty" hidden></p>
      <div class="edit" hidden>
        <section><h4>İşaretler</h4><div class="marks"></div></section>
        <section><h4>Can</h4>
          <div class="bar" hidden><i></i></div>
          <div class="cur muted"></div>
          <form class="hp">
            <input name="cur" type="number" inputmode="numeric" aria-label="Şu anki can" placeholder="can">
            <span>/</span>
            <input name="max" type="number" inputmode="numeric" min="1" aria-label="En yüksek can" placeholder="en çok">
            <button class="primary">Kaydet</button>
          </form>
          <div class="row hp quick">
            <input name="by" type="number" inputmode="numeric" min="1" value="1" aria-label="Miktar">
            <button data-sign="-1">Hasar</button>
            <button data-sign="1">İyileştir</button>
            <button class="clear">Çubuğu kaldır</button>
          </div>
          <label class="show" hidden>Oyuncular canı
            <select name="show">
              <option value="exact">tam görsün</option>
              <option value="rough">kabaca görsün (yaralı, ağır yaralı)</option>
              <option value="none">görmesin</option>
            </select>
          </label>
        </section>
      </div>
      <div class="err" role="alert"></div>
      <details class="list" hidden><summary>İşaret listesi</summary>
        <section>
          <ul></ul>
          <form class="row add">
            <input name="label" maxlength="24" placeholder="Yeni işaret (ör. Kutsanmış)" aria-label="Yeni işaretin adı" autocomplete="off">
            <input name="color" type="color" value="#f97316" aria-label="Renk">
            <button>Ekle</button>
          </form>
        </section>
      </details>
    </div>`;
  const $ = <T extends Element>(s: string) => el.querySelector<T>(s)!;
  const pick = $<HTMLSelectElement>('select[name=token]'), empty = $<HTMLElement>('.empty'), edit = $<HTMLElement>('.edit');
  const marksEl = $<HTMLElement>('.marks'), bar = $<HTMLElement>('.bar'), curEl = $<HTMLElement>('.cur');
  const hpForm = $<HTMLFormElement>('form.hp'), quick = $<HTMLElement>('.quick'), showLabel = $<HTMLElement>('.show');
  const showSel = $<HTMLSelectElement>('select[name=show]'), err = $<HTMLElement>('.err');
  const listBox = $<HTMLElement>('details.list'), listUl = $<HTMLElement>('details.list ul'), addForm = $<HTMLFormElement>('form.add');

  let toks: Record<string, Tok> = {}, hps: Record<string, Hp> = {}, conds: Condition[] = DEFAULTS;
  let selected = '';
  let map: MapApi | undefined;
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; return r; };
  const gm = () => table.me?.role === 'gm';
  const mine = (t: Tok) => gm() || (t.owner === table.me?.id && !t.hidden);
  const cmd = (name: string, args: object) => table.command(name, { token: selected, ...args }).then(say);

  function render() {
    const ids = Object.keys(toks).filter(id => mine(toks[id])).sort((a, b) => toks[a].name.localeCompare(toks[b].name, 'tr'));
    if (!ids.includes(selected)) selected = ids[0] ?? '';
    pick.replaceChildren(...ids.map(id => { const o = new Option(toks[id].name + (toks[id].hidden ? ' (gizli)' : ''), id); o.selected = id === selected; return o; }));
    pick.disabled = !ids.length;
    empty.hidden = !!ids.length;
    empty.textContent = gm() ? 'Haritada token yok. Tokenlar sekmesinden ekle; sonra burada işaret ve can verirsin.' : 'Senin bir tokenın yok. Tokenlar sekmesinden kendi karakterini ekle; işaretlerini ve canını buradan değiştirirsin.';
    edit.hidden = !selected;
    listBox.hidden = !gm();
    listUl.replaceChildren(...conds.map(c => {
      const li = document.createElement('li');
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = c.color;
      const name = document.createElement('span'); name.className = 'name'; name.textContent = c.label;
      const rm = document.createElement('button'); rm.textContent = 'sil';
      rm.onclick = () => table.command('removeCondition', { id: c.id }).then(say);
      li.append(dot, name, rm);
      return li;
    }));
    if (!selected) return;
    const t = toks[selected], h = hps[selected];
    marksEl.replaceChildren(...conds.map(c => {
      const b = document.createElement('button'); b.type = 'button';
      const on = t.marks.includes(c.id);
      b.setAttribute('aria-pressed', String(on));
      const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = c.color;
      b.append(dot, c.label);
      b.onclick = () => cmd('toggle', { mark: c.id, on: !on });
      return b;
    }));
    const shown = h ?? t.hp;
    bar.hidden = !shown;
    if (shown) { const f = Math.max(0, Math.min(1, shown.cur / shown.max)); const i = bar.firstElementChild as HTMLElement; i.style.width = `${f * 100}%`; i.style.background = barColor(f); }
    curEl.textContent = shown ? `${shown.cur} / ${shown.max}` + (h && gm() ? ` · oyuncular: ${h.show === 'exact' ? 'tam görüyor' : h.show === 'rough' ? ROUGH[t.rough ?? 'ok'] + ' görüyor' : 'görmüyor'}` : '') : 'Can çubuğu yok. En yüksek canı girip kaydet.';
    const curIn = hpForm.elements.namedItem('cur') as HTMLInputElement, maxIn = hpForm.elements.namedItem('max') as HTMLInputElement;
    if (document.activeElement !== curIn) curIn.value = shown ? String(shown.cur) : '';
    if (document.activeElement !== maxIn) maxIn.value = shown ? String(shown.max) : '';
    quick.hidden = !shown;
    showLabel.hidden = !(gm() && h);
    if (h) showSel.value = h.show;
  }

  table.onState(s => {
    toks = s.tok ?? {}; hps = s.hp ?? {}; conds = s.conditions?.list?.items ?? DEFAULTS;
    render();
    map?.redraw(Z);
  });

  pick.onchange = () => { selected = pick.value; say({ ok: true }); render(); };
  hpForm.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(hpForm), cur = String(f.get('cur') ?? '').trim();
    cmd('setHp', { max: f.get('max'), ...(cur ? { cur } : {}) });
  };
  for (const b of quick.querySelectorAll<HTMLButtonElement>('[data-sign]'))
    b.onclick = () => cmd('changeHp', { by: Number(b.dataset.sign) * Math.abs(Number((quick.querySelector('input[name=by]') as HTMLInputElement).value) || 0) });
  $<HTMLButtonElement>('.clear').onclick = () => cmd('clearHp', {});
  showSel.onchange = () => cmd('setShow', { show: showSel.value });
  addForm.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(addForm);
    if (say(await table.command('addCondition', { label: f.get('label'), color: f.get('color') })).ok) (addForm.elements.namedItem('label') as HTMLInputElement).value = '';
  };

  // Tokens placed before this extension was installed get their copies once the GM opens the table.
  if (gm()) table.command('sync');

  let offLayer = () => {}, offPointer = () => {}, gone = false;
  table.use<MapApi>('map').then(m => {
    if (gone) return;
    map = m;
    offLayer = m.addLayer(Z, (g, view) => {
      const byId = new Map(conds.map(c => [c.id, c]));
      const px = 1 / view.scale; // one screen pixel
      const here = m.scene()?.id;
      for (const [id, t] of Object.entries(toks)) {
        if (t.scene && here && t.scene !== here) continue; // a token in another scene
        const r = t.size / 2;
        g.globalAlpha = t.hidden ? 0.5 : 1;
        // Health bar above the token: exact if this user may see it, else the rough level.
        const h = hps[id] ?? t.hp;
        const f = h ? Math.max(0, Math.min(1, h.cur / h.max)) : t.rough ? ROUGH_FILL[t.rough] : undefined;
        if (f !== undefined) {
          const w = Math.max(t.size, 24 * px), bh = Math.max(t.size * 0.1, 5 * px), bx = t.x - w / 2, by = t.y - r - bh - 3 * px;
          g.fillStyle = '#000a'; g.fillRect(bx - px, by - px, w + 2 * px, bh + 2 * px);
          g.fillStyle = barColor(f); g.fillRect(bx, by, w * f, bh);
        }
        // Marks: small coloured dots along the token's upper-right rim, with the mark's first letter.
        const marks = t.marks.map(m => byId.get(m)).filter((c): c is Condition => !!c);
        const mr = Math.max(r * 0.24, 7 * px);
        marks.forEach((c, i) => {
          const a = -Math.PI / 2 + Math.PI / 5 + i * (Math.PI / 4.2); // clockwise from just right of the top
          const x = t.x + Math.cos(a) * r, y = t.y + Math.sin(a) * r;
          g.beginPath(); g.arc(x, y, mr, 0, Math.PI * 2);
          g.fillStyle = c.color; g.fill();
          g.lineWidth = Math.max(1.5 * px, mr * 0.18); g.strokeStyle = '#fff'; g.stroke();
          g.fillStyle = '#fff'; g.font = `bold ${mr * 1.2}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.lineWidth = mr * 0.25; g.strokeStyle = '#0008'; g.strokeText(c.label.slice(0, 1).toLocaleUpperCase('tr'), x, y + mr * 0.05);
          g.fillText(c.label.slice(0, 1).toLocaleUpperCase('tr'), x, y + mr * 0.05);
        });
        // The token being edited in this panel gets a ring.
        if (id === selected && !edit.hidden && el.isConnected && el.offsetParent) {
          g.beginPath(); g.arc(t.x, t.y, r + 4 * px, 0, Math.PI * 2);
          g.lineWidth = 2 * px; g.strokeStyle = '#fff'; g.setLineDash([6 * px, 4 * px]); g.stroke(); g.setLineDash([]);
        }
        g.globalAlpha = 1;
      }
    });
    // A tap on a token selects it here; the tap still goes on to the tokens (dragging).
    offPointer = m.onPointer(Z, p => {
      if (p.type !== 'down') return false;
      const here = m.scene()?.id;
      const hit = Object.entries(toks).reverse().find(([, t]) => mine(t) && (!t.scene || !here || t.scene === here) && Math.hypot(p.x - t.x, p.y - t.y) <= t.size / 2);
      if (hit && hit[0] !== selected) { selected = hit[0]; say({ ok: true }); render(); m.redraw(Z); }
      return false;
    });
  });
  return () => { gone = true; offLayer(); offPointer(); };
};
export default mount;
