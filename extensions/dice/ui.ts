// Dice panel: an expression, an optional note, a "hidden" box, and the last 50 rolls.
import type { Roll } from './rules.ts';

interface TableApi { onState(cb: (s: any) => void): void; command(name: string, args?: unknown): Promise<{ ok: boolean; error?: string }> }

export default function mount(el: HTMLElement, table: TableApi) {
  el.innerHTML = `
    <style>
      .dice form { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }
      .dice input[name=expr] { width: 6rem; font-size: 1.1rem; }
      .dice input[name=label] { width: 7rem; }
      .dice button { font-size: 1.1rem; }
      .dice .err { color: #c33; min-height: 1.2em; }
      .dice ol { list-style: none; padding: 0; margin: 0; }
      .dice li { padding: .35rem 0; border-bottom: 1px solid #8883; }
      .dice .total { font-weight: bold; font-size: 1.2rem; }
      .dice .hidden { opacity: .7; font-style: italic; }
    </style>
    <div class="dice">
      <form>
        <input name="expr" value="1d20" aria-label="Zar ifadesi">
        <input name="label" placeholder="not" aria-label="Not">
        <label><input name="hidden" type="checkbox"> gizli</label>
        <button>At</button>
      </form>
      <div class="err"></div>
      <ol></ol>
    </div>`;
  const form = el.querySelector('form')!, err = el.querySelector('.err')!, log = el.querySelector('ol')!;
  table.onState(s => {
    const rolls = (Object.values(s.rolls ?? {}) as Roll[]).sort((a, b) => b.at - a.at).slice(0, 50);
    log.replaceChildren(...rolls.map(r => {
      const li = document.createElement('li');
      if (r.hidden) li.className = 'hidden';
      const t = document.createElement('span'); t.className = 'total'; t.textContent = String(r.total);
      const mod = r.mod ? (r.mod > 0 ? ' +' : ' ') + r.mod : '';
      li.append(t, ` ${r.by}: ${r.expr} [${r.rolls.join(', ')}]${mod}${r.label ? ' (' + r.label + ')' : ''}${r.hidden ? ' (gizli)' : ''}`);
      return li;
    }));
  });
  form.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(form);
    const r = await table.command('roll', { expr: f.get('expr'), label: f.get('label'), hidden: f.get('hidden') === 'on' });
    err.textContent = r.ok ? '' : r.error ?? '';
  };
}
