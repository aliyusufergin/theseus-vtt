// Character sheet panel. A player sees and fills their own card; the GM picks any card from a list,
// fills it the same way, and keeps the template new cards start with. A number field has − / +
// buttons and a roll button (1dN + the number). The last rolls are listed underneath.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { DEFAULT_TEMPLATE, DICE, TYPES, type Field, type FieldType, type Roll, type Sheet, type TemplateField } from './rules.ts';

type State = { sheets?: Record<string, Sheet>; template?: { main?: { fields: TemplateField[] } }; rolls?: Record<string, Roll> };

const typeOptions = Object.entries(TYPES).map(([v, l]) => `<option value="${v}">${l}</option>`).join('');

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .cs { display: grid; gap: .75rem; }
      .cs .row { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
      .cs .row > select, .cs .row > input { flex: 1; min-width: 6rem; }
      .cs .fields { display: grid; gap: .6rem; }
      .cs .f { display: grid; gap: .25rem; }
      .cs .f > span { font-size: .85rem; color: var(--muted, #888); font-weight: 600; overflow-wrap: anywhere; }
      .cs .f input, .cs .f textarea { width: 100%; box-sizing: border-box; font-size: 1rem; }
      .cs .f textarea { min-height: 6rem; resize: vertical; font: inherit; }
      .cs .num { display: grid; grid-template-columns: var(--tap, 2.75rem) minmax(3rem, 1fr) var(--tap, 2.75rem) auto; gap: .35rem; }
      .cs .num input { text-align: center; font-variant-numeric: tabular-nums; font-size: 1.15rem; }
      .cs .num button { padding: 0; font-weight: 700; min-height: var(--tap, 2.75rem); }
      .cs .num .roll { padding: 0 .7rem; }
      .cs .edit { display: grid; grid-template-columns: 1fr auto auto auto; gap: .35rem; align-items: center; }
      .cs .edit button { padding: 0; min-width: var(--tap, 2.75rem); min-height: var(--tap, 2.75rem); }
      .cs .who { font-weight: 700; font-size: 1.05rem; }
      .cs ol { list-style: none; padding: 0; margin: 0; display: grid; gap: .35rem; }
      .cs .rolls li { display: flex; gap: .6rem; align-items: center; padding: .35rem .5rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); }
      .cs .rolls .total { min-width: 2.4rem; height: 2.4rem; display: grid; place-items: center; border-radius: var(--radius, 8px); background: var(--raised, #8883); font-weight: 700; font-size: 1.2rem; }
      .cs .rolls li.hidden { outline: 1px dashed var(--danger, #c33); }
      .cs .rolls small { color: var(--muted, #888); display: block; }
      .cs h4 { margin: .25rem 0 0; font-size: .9rem; color: var(--muted, #888); }
      .cs details { border-top: 1px solid var(--line, #8884); padding-top: .5rem; }
      .cs summary { cursor: pointer; min-height: var(--tap, 2.75rem); display: flex; align-items: center; font-weight: 600; }
      .cs .tpl li { display: flex; gap: .5rem; align-items: center; justify-content: space-between; }
      .cs .sheet, .cs .sheet-end { display: grid; gap: .6rem; }
      .cs .head .who { flex: 1; }
      .cs .add input { flex: 1 1 100%; }
      .cs [hidden] { display: none !important; }
    </style>
    <div class="cs">
      <div class="gm row" hidden>
        <select class="pick" aria-label="Kimin kartı"></select>
      </div>
      <div class="gm newcard row" hidden>
        <select class="nocard" aria-label="Kartı olmayan oyuncu"></select>
        <button type="button" class="open">Kart aç</button>
      </div>
      <div class="none" hidden>
        <p class="empty">Henüz bir karakter kartın yok.</p>
        <button type="button" class="primary create">Kartımı oluştur</button>
      </div>
      <div class="sheet" hidden>
        <div class="row head"><span class="who"></span>
          <label>zar <select class="die" aria-label="Zar">${DICE.map(d => `<option value="${d}"${d === 20 ? ' selected' : ''}>d${d}</option>`).join('')}</select></label>
          <label><input type="checkbox" class="hidden-roll"> gizli at</label>
        </div>
        <div class="fields"></div>
      </div>
      <div class="err" role="alert"></div>
      <div class="rollbox" hidden><h4>Son atışlar</h4><ol class="rolls" aria-live="polite"></ol></div>
      <div class="sheet-end" hidden>
        <form class="add row">
          <input name="label" placeholder="yeni alan (ör. Güç)" aria-label="Yeni alanın adı" maxlength="40" autocomplete="off">
          <select name="type" aria-label="Alanın türü">${typeOptions}</select>
          <button class="primary">Alan ekle</button>
        </form>
        <div class="row">
          <button type="button" class="toggle">Alanları düzenle</button>
          <button type="button" class="gm delsheet" hidden>Kartı sil</button>
        </div>
      </div>
      <details class="gm tpl" hidden>
        <summary>Yeni kart şablonu</summary>
        <p class="muted">Yeni açılan kartlar bu alanlarla başlar. Var olan kartlar değişmez.</p>
        <ol class="tpl-list"></ol>
        <form class="tpl-add row">
          <input name="label" placeholder="alan adı" aria-label="Şablon alanının adı" maxlength="40" autocomplete="off">
          <select name="type" aria-label="Alanın türü">${typeOptions}</select>
          <button>Ekle</button>
        </form>
      </details>
    </div>`;
  const $ = <T extends HTMLElement = HTMLElement>(q: string) => el.querySelector<T>(q)!;
  const err = $('.err'), fieldsBox = $('.fields'), pick = $<HTMLSelectElement>('.pick'), nocard = $<HTMLSelectElement>('.nocard');
  const die = $<HTMLSelectElement>('.die'), hiddenRoll = $<HTMLInputElement>('.hidden-roll'), toggle = $<HTMLButtonElement>('.toggle');

  let state: State = {}, chosen = '', editing = false, pending = false;

  const run = async (name: string, args?: unknown) => {
    const r = await table.command(name, args);
    err.textContent = r.ok ? '' : r.error ?? '';
    return r.ok;
  };
  const button = (text: string, label: string, onclick: () => void, cls = '') => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label); b.onclick = onclick;
    if (cls) b.className = cls;
    return b;
  };
  /** Typing in a box must not be undone by a redraw: wait until the box is left. */
  const typing = () => { const a = document.activeElement; return !!a && el.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !!a.closest('.fields'); };

  function fieldRow(sid: string, f: Field): HTMLElement {
    const row = document.createElement('div'); row.className = 'f';
    if (editing) {
      row.className = 'edit';
      const name = document.createElement('input'); name.value = f.label; name.maxLength = 40; name.setAttribute('aria-label', 'Alanın adı');
      name.title = TYPES[f.type];
      name.onchange = () => run('rename', { sheet: sid, field: f.id, label: name.value });
      row.append(name,
        button('↑', `${f.label} yukarı`, () => run('move', { sheet: sid, field: f.id, by: -1 })),
        button('↓', `${f.label} aşağı`, () => run('move', { sheet: sid, field: f.id, by: 1 })),
        button('✕', `${f.label} sil`, () => { if (confirm(`"${f.label}" alanı silinsin mi?`)) run('removeField', { sheet: sid, field: f.id }); }));
      return row;
    }
    const cap = document.createElement('span'); cap.textContent = f.label;
    row.append(cap);
    const set = (value: unknown) => run('setValue', { sheet: sid, field: f.id, value });
    if (f.type === 'number') {
      const box = document.createElement('input');
      box.type = 'text'; box.inputMode = 'decimal'; box.value = String(f.value); box.setAttribute('aria-label', f.label);
      box.onchange = () => set(box.value);
      const n = Number(f.value) || 0;
      const num = document.createElement('div'); num.className = 'num';
      const d = Number(die.value);
      num.append(
        button('−', `${f.label} bir azalt`, () => set(n - 1)),
        box,
        button('+', `${f.label} bir artır`, () => set(n + 1)),
        button(`d${d}${n < 0 ? '' : '+'}${n}`, `${f.label} ile d${d} at`, () => run('roll', { sheet: sid, field: f.id, die: Number(die.value), hidden: hiddenRoll.checked }), 'roll'));
      row.append(num);
    } else if (f.type === 'text') {
      const box = document.createElement('input'); box.value = String(f.value); box.maxLength = 200; box.setAttribute('aria-label', f.label);
      box.onchange = () => set(box.value);
      row.append(box);
    } else {
      const box = document.createElement('textarea'); box.value = String(f.value); box.maxLength = 5000; box.setAttribute('aria-label', f.label);
      box.onchange = () => set(box.value);
      row.append(box);
    }
    return row;
  }

  function render() {
    pending = false;
    const me = table.me;
    if (!me) return;
    const gm = me.role === 'gm';
    const s = state;
    const sheets = Object.entries(s.sheets ?? {}).sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr'));
    el.querySelectorAll<HTMLElement>('.gm').forEach(x => (x.hidden = !gm));

    let sid = me.id;
    if (gm) {
      if (!s.sheets?.[chosen]) chosen = sheets[0]?.[0] ?? '';
      sid = chosen;
      pick.replaceChildren(...sheets.map(([id, sh]) => new Option(`${sh.name} kartı`, id)));
      pick.value = chosen;
      pick.parentElement!.hidden = !sheets.length;
      const without = table.users.filter(u => u.role === 'player' && !s.sheets?.[u.id]);
      nocard.replaceChildren(...without.map(u => new Option(`${u.name} için`, u.id)));
      $('.newcard').hidden = !without.length;
    }
    const sheet = s.sheets?.[sid];
    $('.none').hidden = !!sheet;
    if (gm) {
      $('.none .empty').textContent = 'Henüz kimsenin kartı yok. Oyuncular kendi kartlarını açabilir; sen de yukarıdan birine kart açabilirsin.';
      $('.create').hidden = true;
    }
    $('.sheet').hidden = !sheet;
    $('.sheet-end').hidden = !sheet;
    if (sheet) {
      $('.who').textContent = gm ? sheet.name : `${sheet.name} (sen)`;
      toggle.textContent = editing ? 'Bitti' : 'Alanları düzenle';
      toggle.classList.toggle('primary', editing);
      if (sheet.fields.length) fieldsBox.replaceChildren(...sheet.fields.map(f => fieldRow(sid, f)));
      else fieldsBox.innerHTML = '<p class="empty">Kart boş. Aşağıdan ad, can, notlar gibi istediğin alanları ekle.</p>';
    }

    const rolls = Object.values(s.rolls ?? {}).sort((a, b) => b.n - a.n).slice(0, 5);
    $('.rollbox').hidden = !rolls.length;
    $('.rolls').replaceChildren(...rolls.map(r => {
      const li = document.createElement('li'); if (r.hidden) li.className = 'hidden';
      const t = document.createElement('span'); t.className = 'total'; t.textContent = String(r.total);
      const what = document.createElement('span');
      const who = r.by === r.sheet ? r.by : `${r.by} (${r.sheet} kartı)`;
      what.textContent = `${who}: ${r.label}`;
      const small = document.createElement('small');
      small.textContent = `d${r.die} → ${r.roll} ${r.mod < 0 ? '−' : '+'} ${Math.abs(r.mod)}${r.hidden ? ' · gizli' : ''}`;
      what.append(small);
      li.append(t, what);
      return li;
    }));

    if (gm) {
      const tpl = s.template?.main?.fields ?? DEFAULT_TEMPLATE;
      const list = $('.tpl-list');
      if (!tpl.length) list.innerHTML = '<li class="empty">Şablon boş: yeni kartlar boş başlar.</li>';
      else list.replaceChildren(...tpl.map((f, i) => {
        const li = document.createElement('li');
        const t = document.createElement('span'); t.textContent = `${f.label} · ${TYPES[f.type]}`;
        li.append(t, button('✕', `${f.label} şablondan çıkar`, () => run('templateRemove', { index: i })));
        return li;
      }));
    }
  }

  table.onState(s => { state = s; if (typing()) pending = true; else render(); });
  el.addEventListener('focusout', e => {
    const next = (e as FocusEvent).relatedTarget as HTMLElement | null;
    if (pending && !(next && el.contains(next) && /^(INPUT|TEXTAREA)$/.test(next.tagName) && next.closest('.fields'))) render();
  });

  pick.onchange = () => { chosen = pick.value; editing = false; render(); };
  die.onchange = () => render();
  toggle.onclick = () => { editing = !editing; render(); };
  $('.delsheet').onclick = () => {
    const sh = state.sheets?.[chosen];
    if (sh && confirm(`${sh.name} kartı tamamen silinsin mi?`)) run('removeSheet', { sheet: chosen });
  };
  $('.create').onclick = () => run('create');
  $('.open').onclick = async () => {
    const u = table.users.find(x => x.id === nocard.value);
    if (u && await run('create', { owner: u.id, name: u.name })) { chosen = u.id; render(); }
  };
  const add = $<HTMLFormElement>('.add');
  add.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(add);
    const sid = table.me?.role === 'gm' ? chosen : table.me?.id;
    if (await run('addField', { sheet: sid, label: f.get('label'), type: f.get('type') as FieldType })) (add.elements.namedItem('label') as HTMLInputElement).value = '';
  };
  const tplAdd = $<HTMLFormElement>('.tpl-add');
  tplAdd.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(tplAdd);
    if (await run('templateAdd', { label: f.get('label'), type: f.get('type') })) (tplAdd.elements.namedItem('label') as HTMLInputElement).value = '';
  };
};
export default mount;
