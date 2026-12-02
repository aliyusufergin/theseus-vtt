// Dice panel: one tap for a single die, or any expression with a note and a "hidden" box; the last 50 rolls.
import type { Roll } from './rules.ts';

interface TableApi { onState(cb: (s: any) => void): void; command(name: string, args?: unknown): Promise<{ ok: boolean; error?: string }> }

const DICE = [4, 6, 8, 10, 12, 20, 100];

export default function mount(el: HTMLElement, table: TableApi) {
  el.innerHTML = `
    <style>
      .dice { display: grid; gap: .75rem; }
      .dice .quick { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: .3rem; }
      .dice .quick button { padding: 0; font-weight: 600; }
      .dice form { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
      .dice form .row { grid-column: 1 / -1; justify-content: space-between; }
      .dice input[name=expr] { font-size: 1.05rem; }
      .dice ol { list-style: none; padding: 0; margin: 0; display: grid; gap: .4rem; }
      .dice li { display: flex; gap: .75rem; align-items: center; padding: .5rem .6rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); }
      .dice .total { min-width: 2.6rem; height: 2.6rem; padding: 0 .3rem; box-sizing: border-box; border-radius: var(--radius, 8px); display: grid; place-items: center; font-size: 1.35rem; font-weight: 700; background: var(--raised, #8883); }
      .dice .what { display: grid; min-width: 0; }
      .dice .what small { color: var(--muted, #888); overflow-wrap: anywhere; }
      .dice li.hidden { outline: 1px dashed var(--danger, #c33); }
      .dice li.hidden .total { color: var(--danger, #c33); }
    </style>
    <div class="dice">
      <div class="quick" role="group" aria-label="Tek zar at">${DICE.map(n => `<button type="button" data-sides="${n}">d${n}</button>`).join('')}</div>
      <form>
        <input name="expr" value="1d20" aria-label="Zar ifadesi" autocomplete="off">
        <input name="label" placeholder="not (ör. algı)" aria-label="Not" autocomplete="off">
        <div class="row">
          <label><input name="hidden" type="checkbox"> gizli at</label>
          <button name="roll" class="primary">At</button>
        </div>
      </form>
      <div class="err" role="alert"></div>
      <ol></ol>
    </div>`;
  const form = el.querySelector('form')!, err = el.querySelector('.err')!, log = el.querySelector('ol')!;
  table.onState(s => {
    const rolls = (Object.values(s.rolls ?? {}) as Roll[]).sort((a, b) => b.at - a.at).slice(0, 50);
    if (!rolls.length) { log.innerHTML = '<li class="empty" style="background:none;justify-content:center">Henüz zar atılmadı.</li>'; return; }
    log.replaceChildren(...rolls.map(r => {
      const li = document.createElement('li');
      if (r.hidden) li.className = 'hidden';
      const t = document.createElement('span'); t.className = 'total'; t.textContent = String(r.total);
      const mod = r.mod ? (r.mod > 0 ? ' +' : ' ') + r.mod : '';
      const what = document.createElement('span'); what.className = 'what';
      const main = document.createElement('span'); main.textContent = `${r.by}: ${r.expr}`;
      const detail = document.createElement('small'); detail.textContent = `[${r.rolls.join(', ')}]${mod}${r.label ? ' · ' + r.label : ''}${r.hidden ? ' · gizli' : ''}`;
      what.append(main, detail);
      li.append(t, what);
      return li;
    }));
  });
  const roll = async (expr: unknown) => {
    const f = new FormData(form);
    const r = await table.command('roll', { expr, label: f.get('label'), hidden: f.get('hidden') === 'on' });
    err.textContent = r.ok ? '' : r.error ?? '';
  };
  form.onsubmit = e => { e.preventDefault(); void roll(new FormData(form).get('expr')); };
  for (const b of el.querySelectorAll<HTMLButtonElement>('.quick button')) b.onclick = () => roll('1d' + b.dataset.sides);
}
