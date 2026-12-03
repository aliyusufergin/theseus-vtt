// Shared inventory panel: the party's money, its items (who carries what), and the history of who
// did what and when. The GM also sees hidden items (only the GM's browser receives them) with a
// "Buldular" button, manages the currencies, and sees the history of hidden items.
// Editing a note and confirming a removal happen inside the row (no browser pop-ups: the desktop
// app does not show them, and they are poor on phones).
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { MAX_NAME, MAX_NOTE, type Coin, type Item, type LogLine } from './rules.ts';

type State = { items?: Record<string, Item>; coins?: Record<string, Coin>; log?: Record<string, LogLine>; gmlog?: Record<string, LogLine> };

const SHOWN_LOG = 30;

function when(at: number) {
  const d = new Date(at), now = new Date();
  const hm = d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? hm : `${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} ${hm}`;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {}, ...kids: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') || k === 'role' || k === 'inputmode') e.setAttribute(k, String(v));
    else (e as any)[k] = v;
  }
  e.append(...kids);
  return e;
}

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .loot { display: grid; gap: .9rem; }
      .loot section { display: grid; gap: .45rem; }
      .loot h3 { margin: 0; font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
      .loot ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .35rem; }
      .loot .card { display: grid; gap: .35rem; padding: .5rem .6rem; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--line); }
      .loot .card.secret { border-style: dashed; border-color: var(--danger); }
      .loot .top { display: flex; gap: .5rem; align-items: baseline; flex-wrap: wrap; }
      .loot .name { font-weight: 600; overflow-wrap: anywhere; }
      .loot .qty { font-variant-numeric: tabular-nums; color: var(--muted); }
      .loot .note { color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
      .loot .tag { margin-left: auto; font-size: .75rem; padding: .1rem .45rem; border-radius: 999px; border: 1px solid var(--line); white-space: nowrap; }
      .loot .tag.held { border-color: var(--accent); }
      .loot .tag.hid { border-color: var(--danger); color: var(--danger); }
      .loot .ctl { display: flex; gap: .35rem; align-items: center; flex-wrap: wrap; }
      .loot .ctl button { min-width: var(--tap, 40px); }
      .loot .ctl.ask input { flex: 1 1 8rem; min-width: 0; }
      .loot .ctl.ask .q { flex: 1 1 8rem; font-weight: 600; }
      .loot .ctl.ask button { min-width: 4.5rem; min-height: var(--tap, 40px); }
      .loot button.danger { background: var(--danger); border-color: var(--danger); color: #fff; font-weight: 600; }
      .loot .ctl select { flex: 1 1 7rem; min-width: 0; }
      .loot .coin { display: flex; gap: .35rem; align-items: center; }
      .loot .coin .cname { flex: 1 1 5rem; overflow-wrap: anywhere; }
      .loot .coin .amount { font-size: 1.3rem; font-weight: 700; font-variant-numeric: tabular-nums; min-width: 3ch; text-align: right; }
      .loot .coin input { width: 3.8rem; min-width: 0; }
      .loot .coin .quiet { min-width: 2rem; padding: 0 .3rem; }
      .loot .coin button { min-width: var(--tap, 40px); }
      .loot form { display: grid; gap: .4rem; }
      .loot form .row > input { flex: 1 1 6rem; min-width: 0; }
      .loot form input[name=qty] { flex: 0 0 4.5rem; width: 4.5rem; }
      .loot .log li { display: grid; grid-template-columns: auto 1fr; gap: .1rem .5rem; font-size: .9rem; padding: .25rem 0; border-bottom: 1px solid var(--line); }
      .loot .log time { color: var(--muted); font-variant-numeric: tabular-nums; }
      .loot .log .who { font-weight: 600; }
      .loot .log li.secret .what { color: var(--danger); }
      .loot details summary { cursor: pointer; min-height: var(--tap, 40px); display: flex; align-items: center; color: var(--muted); }
      .loot [hidden] { display: none !important; }
    </style>
    <div class="loot">
      <section>
        <h3>Para</h3>
        <ul class="coins"></ul>
        <div class="err coin-err" role="alert"></div>
        <form class="coin-form gm" hidden>
          <div class="row">
            <input name="name" placeholder="yeni para birimi (ör. altın)" aria-label="Para birimi adı" maxlength="24" autocomplete="off">
            <button class="add-coin">Ekle</button>
          </div>
        </form>
      </section>
      <section>
        <h3>Eşyalar</h3>
        <ul class="items"></ul>
        <form class="item-form">
          <div class="row">
            <input name="name" placeholder="eşya (ör. halat)" aria-label="Eşyanın adı" maxlength="${MAX_NAME}" autocomplete="off">
            <input name="qty" type="number" min="1" value="1" aria-label="Adet" inputmode="numeric">
          </div>
          <input name="note" placeholder="kısa not (isteğe bağlı)" aria-label="Kısa not" maxlength="${MAX_NOTE}" autocomplete="off">
          <div class="row">
            <label class="gm" hidden><input name="hidden" type="checkbox"> gizli (oyuncular bulana kadar)</label>
            <button class="primary" style="margin-left:auto">Ekle</button>
          </div>
        </form>
        <div class="err item-err" role="alert"></div>
      </section>
      <section class="hidden-sec gm" hidden>
        <h3>Gizli eşyalar (oyuncular görmüyor)</h3>
        <ul class="hidden-items"></ul>
      </section>
      <section>
        <details class="log" open>
          <summary>Geçmiş</summary>
          <ul></ul>
        </details>
      </section>
    </div>`;
  const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const err = $('.item-err'), coinErr = $('.coin-err'), coinsUl = $('.coins'), itemsUl = $('.items'), hiddenUl = $('.hidden-items'), logUl = $('.log ul');
  const itemForm = $<HTMLFormElement>('.item-form'), coinForm = $<HTMLFormElement>('.coin-form');
  let meRole = 'player', last: State = {};
  // What one row is asking right now (in this browser only): editing its note, or "remove?".
  let ask: { kind: 'note' | 'del' | 'coin'; id: string } | null = null, draft = '';
  const setAsk = (a: typeof ask) => { ask = a; render(last); };
  const isAsk = (kind: string, id: string) => ask?.kind === kind && ask.id === id;

  const run = async (name: string, args?: unknown, out = err) => {
    const r = await table.command(name, args);
    err.textContent = coinErr.textContent = '';
    if (!r.ok) out.textContent = r.error ?? '';
    return r.ok;
  };
  const btn = (text: string, onclick: () => unknown, cls = '') => { const b = h('button', { type: 'button', textContent: text, className: cls }); b.onclick = onclick; return b; };
  /** "Çıkar?" Evet / Hayır, in place of a row's controls. */
  const confirmRow = (question: string, yes: () => Promise<unknown>) => h('div', { className: 'ctl ask' },
    h('span', { className: 'q' }, question),
    btn('Evet', async () => { ask = null; await yes(); render(last); }, 'danger'),
    btn('Hayır', () => setAsk(null)));

  const players = () => table.users.filter(u => u.role === 'player');
  const nameOf = (id: string, fallback?: string) => table.users.find(u => u.id === id)?.name ?? fallback ?? id;

  function itemCard(id: string, it: Item, gm: boolean) {
    const li = h('li', { className: 'card' + (it.hidden ? ' secret' : '') });
    const top = h('div', { className: 'top' }, h('span', { className: 'name' }, it.name), h('span', { className: 'qty' }, `× ${it.qty}`));
    if (it.hidden) top.append(h('span', { className: 'tag hid' }, 'gizli'));
    else if (it.holder) top.append(h('span', { className: 'tag held' }, nameOf(it.holder, it.holderName)));
    li.append(top);
    if (it.note) li.append(h('div', { className: 'note' }, it.note));

    if (isAsk('del', id)) { li.append(confirmRow(`${it.qty} ${it.name} çıkarılsın mı?`, () => run('remove', { id }))); return li; }
    if (isAsk('note', id)) {
      const input = h('input', { value: draft, maxLength: MAX_NOTE, placeholder: 'kısa not', autocomplete: 'off', 'aria-label': `${it.name} notu` });
      input.oninput = () => { draft = input.value; };
      const save = async () => { if (await run('note', { id, note: input.value })) setAsk(null); };
      input.onkeydown = e => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') setAsk(null); };
      li.append(h('div', { className: 'ctl ask' }, input, btn('Kaydet', save, 'primary'), btn('Vazgeç', () => setAsk(null))));
      queueMicrotask(() => input.focus());
      return li;
    }

    const minus = h('button', { type: 'button', textContent: '−', disabled: it.qty <= 1, 'aria-label': `${it.name} bir azalt` });
    minus.onclick = () => run('count', { id, delta: -1 });
    const plus = h('button', { type: 'button', textContent: '+', 'aria-label': `${it.name} bir artır` });
    plus.onclick = () => run('count', { id, delta: 1 });
    const who = h('select', { 'aria-label': `${it.name} kimde` });
    who.append(h('option', { value: '', textContent: 'Ortak' }));
    const known = players();
    for (const p of known) who.append(h('option', { value: p.id, textContent: p.name }));
    if (it.holder && !known.some(p => p.id === it.holder)) who.append(h('option', { value: it.holder, textContent: it.holderName ?? it.holder }));
    who.value = it.holder ?? '';
    who.onchange = () => run('give', { id, to: who.value, toName: who.value ? nameOf(who.value) : '' });
    const note = h('button', { type: 'button', textContent: '✎', 'aria-label': `${it.name} notunu değiştir` });
    note.onclick = () => { draft = it.note; setAsk({ kind: 'note', id }); };
    const del = h('button', { type: 'button', textContent: '✕', 'aria-label': `${it.name} çıkar` });
    del.onclick = () => setAsk({ kind: 'del', id });
    const ctl = h('div', { className: 'ctl' }, minus, plus, who, note, del);
    if (gm && it.hidden) {
      const found = h('button', { type: 'button', className: 'primary', textContent: 'Buldular' });
      found.onclick = () => run('reveal', { id });
      li.append(ctl, found);
    } else li.append(ctl);
    return li;
  }

  function render(s: State) {
    const gm = meRole === 'gm';
    el.querySelectorAll<HTMLElement>('.gm').forEach(x => (x.hidden = !gm));

    const coins = Object.entries(s.coins ?? {}).sort((a, b) => a[1].n - b[1].n);
    coinsUl.replaceChildren(...coins.map(([id, c]) => {
      if (isAsk('coin', id)) return h('li', { className: 'card' },
        confirmRow(`"${c.name}" kaldırılsın mı?${c.amount ? ` İçindeki ${c.amount} de gider.` : ''}`, () => run('removeCoin', { id }, coinErr)));
      const amt = h('input', { type: 'number', min: '1', placeholder: '1', inputmode: 'numeric', 'aria-label': `${c.name} miktarı` });
      const take = h('button', { type: 'button', textContent: '−', 'aria-label': `${c.name} al` });
      const put = h('button', { type: 'button', textContent: '+', 'aria-label': `${c.name} koy` });
      const n = () => Math.abs(Math.round(Number(amt.value || 1)));
      take.onclick = async () => { if (await run('money', { id, delta: -n() }, coinErr)) amt.value = ''; };
      put.onclick = async () => { if (await run('money', { id, delta: n() }, coinErr)) amt.value = ''; };
      const li = h('li', { className: 'card coin' }, h('span', { className: 'cname' }, c.name), h('span', { className: 'amount' }, String(c.amount)), amt, take, put);
      if (gm) {
        const del = h('button', { type: 'button', className: 'quiet', textContent: '✕', 'aria-label': `${c.name} para birimini kaldır` });
        del.onclick = () => setAsk({ kind: 'coin', id });
        li.append(del);
      }
      return li;
    }));
    if (!coins.length) coinsUl.append(h('li', { className: 'empty' }, gm ? 'Para birimlerini aşağıdan ekle (ör. altın, gümüş).' : 'GM henüz para birimi belirlemedi.'));

    const all = Object.entries(s.items ?? {});
    const shown = all.filter(([, it]) => !it.hidden).sort((a, b) =>
      (a[1].holder ? 1 : 0) - (b[1].holder ? 1 : 0)
      || nameOf(a[1].holder ?? '', a[1].holderName).localeCompare(nameOf(b[1].holder ?? '', b[1].holderName), 'tr')
      || a[1].n - b[1].n);
    itemsUl.replaceChildren(...shown.map(([id, it]) => itemCard(id, it, gm)));
    if (!shown.length) itemsUl.append(h('li', { className: 'empty' }, 'Envanter boş. Bulduğunuz eşyaları aşağıdan ekleyin.'));

    const secret = all.filter(([, it]) => it.hidden).sort((a, b) => a[1].n - b[1].n);
    hiddenUl.replaceChildren(...secret.map(([id, it]) => itemCard(id, it, gm)));
    if (!secret.length) hiddenUl.append(h('li', { className: 'muted' }, 'Gizli eşya yok. Eklerken "gizli"yi işaretle.'));

    const lines = [
      ...Object.values(s.log ?? {}).map(l => ({ l, secret: false })),
      ...Object.values(s.gmlog ?? {}).map(l => ({ l, secret: true })),
    ].sort((a, b) => b.l.at - a.l.at || b.l.n - a.l.n).slice(0, SHOWN_LOG);
    logUl.replaceChildren(...lines.map(({ l, secret: sec }) => h('li', { className: sec ? 'secret' : '' },
      h('time', {}, when(l.at)), h('span', { className: 'what' }, h('span', { className: 'who' }, l.by), ' ', l.text))));
    if (!lines.length) logUl.append(h('li', { className: 'muted' }, 'Henüz bir şey yapılmadı.'));
  }

  table.onState((s, me) => { meRole = me.role; last = s; render(s); });

  itemForm.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(itemForm);
    const ok = await run('add', { name: f.get('name'), qty: f.get('qty'), note: f.get('note'), hidden: f.get('hidden') === 'on' });
    if (ok) { itemForm.reset(); (itemForm.elements.namedItem('name') as HTMLInputElement).focus(); }
  };
  coinForm.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(coinForm);
    if (await run('addCoin', { name: f.get('name') }, coinErr)) coinForm.reset();
  };
};
export default mount;
