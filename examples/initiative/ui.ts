// Initiative panel. Everyone sees the order and whose turn it is. The GM also sees monster hp
// (only the GM's browser receives it), adds and removes entries, and presses "Sıradaki".
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { order, type Entry, type Turn } from './rules.ts';

type State = { entries?: Record<string, Entry>; hp?: Record<string, { hp: number }>; turn?: { current?: Turn } };

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .ini button { font-size: 1rem; min-height: 2.5rem; padding: 0 .8rem; }
      .ini .bar { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; margin: .4rem 0; }
      .ini ol { list-style: none; padding: 0; margin: 0; }
      .ini li { display: flex; gap: .5rem; align-items: center; padding: .35rem .3rem; border-bottom: 1px solid #8883; }
      .ini li.now { background: #f5b30133; font-weight: bold; }
      .ini li.dead { opacity: .5; text-decoration: line-through; }
      .ini .init { min-width: 2.2rem; text-align: right; font-variant-numeric: tabular-nums; }
      .ini .name { flex: 1; overflow-wrap: anywhere; }
      .ini input[type=number] { width: 4.5rem; font-size: 1rem; min-height: 2.2rem; }
      .ini form { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; margin-top: .5rem; }
      .ini form input[name=name] { flex: 1; min-width: 7rem; font-size: 1rem; min-height: 2.2rem; }
      .ini .err { color: #c33; min-height: 1.2em; }
      .ini .gm-only[hidden] { display: none; }
    </style>
    <div class="ini">
      <strong>İnisiyatif</strong> <span class="round"></span>
      <div class="bar gm-only" hidden>
        <button class="next">Sıradaki ▶</button>
        <button class="clear">Savaşı bitir</button>
      </div>
      <ol></ol>
      <form class="gm-only" hidden>
        <input name="name" placeholder="ad" aria-label="Ad" maxlength="40" autocomplete="off">
        <input name="init" type="number" placeholder="inis." aria-label="İnisiyatif">
        <label><input name="monster" type="checkbox"> canavar</label>
        <input name="hp" type="number" min="0" placeholder="can" aria-label="Can">
        <button>Ekle</button>
      </form>
      <div class="err"></div>
    </div>`;
  const list = el.querySelector('ol')!, form = el.querySelector('form')!, err = el.querySelector<HTMLElement>('.err')!;
  const round = el.querySelector<HTMLElement>('.round')!;

  const run = async (name: string, args?: unknown) => {
    const r = await table.command(name, args);
    err.textContent = r.ok ? '' : r.error ?? '';
    return r.ok;
  };

  table.onState((s, me) => {
    const gm = me.role === 'gm';
    el.querySelectorAll<HTMLElement>('.gm-only').forEach(x => (x.hidden = !gm));
    const cur = s.turn?.current;
    round.textContent = cur ? `(tur ${cur.round})` : '';
    const rows = order(Object.entries(s.entries ?? {}).map(([id, data]) => ({ id, data })));
    list.replaceChildren(...rows.map(({ id, data: e }) => {
      const li = document.createElement('li');
      const hp = s.hp?.[id]?.hp; // only ever present in the GM's browser
      if (cur?.id === id) li.classList.add('now');
      if (gm && e.monster && hp === 0) li.classList.add('dead');
      const init = document.createElement('span'); init.className = 'init'; init.textContent = String(e.init);
      const name = document.createElement('span'); name.className = 'name'; name.textContent = (cur?.id === id ? '▶ ' : '') + e.name;
      li.append(init, name);
      if (gm) {
        if (e.monster) {
          const box = document.createElement('input');
          box.type = 'number'; box.min = '0'; box.value = String(hp ?? ''); box.setAttribute('aria-label', `${e.name} canı`);
          box.onchange = () => run('setHp', { id, hp: box.value });
          li.append('can', box);
        }
        const del = document.createElement('button'); del.textContent = '✕'; del.setAttribute('aria-label', `${e.name} çıkar`);
        del.onclick = () => run('remove', { id });
        li.append(del);
      }
      return li;
    }));
  });

  el.querySelector<HTMLButtonElement>('.next')!.onclick = () => run('next');
  el.querySelector<HTMLButtonElement>('.clear')!.onclick = () => { if (confirm('Savaş bitsin ve liste silinsin mi?')) run('clear'); };
  form.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(form);
    const ok = await run('add', { name: f.get('name'), init: f.get('init'), monster: f.get('monster') === 'on', hp: f.get('hp') });
    if (ok) { (form.elements.namedItem('name') as HTMLInputElement).value = ''; (form.elements.namedItem('init') as HTMLInputElement).value = ''; (form.elements.namedItem('hp') as HTMLInputElement).value = ''; }
  };
};
export default mount;
