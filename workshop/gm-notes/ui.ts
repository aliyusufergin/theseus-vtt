// The GM's notes panel: write session, scene and token notes; read, edit and delete them. On the map
// the GM sees a small note mark on each token that has notes; tapping it opens the notes right there.
// Players never receive any of this data, and the panel hides itself for them (no empty tab).
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { MapApi, View } from '../../extensions/map/ui.ts';
import { MAX_TEXT, MAX_TITLE, type Kind, type Note, type TokenCopy } from './rules.ts';

type State = { notes?: Record<string, Note>; tokens?: Record<string, TokenCopy> };
const Z = 11; // just above tokens (10)
const KIND_NAMES: Record<Kind, string> = { session: 'Oturum', scene: 'Sahne', token: 'Token' };

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .gmn { display: grid; gap: .8rem; }
      .gmn form { display: grid; gap: .5rem; }
      .gmn form .row { gap: .5rem; flex-wrap: wrap; }
      .gmn form select { flex: 1; min-width: 8rem; }
      .gmn textarea { width: 100%; box-sizing: border-box; min-height: 6rem; resize: vertical; font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: .5rem; }
      .gmn h3 { margin: .2rem 0 .3rem; font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
      .gmn h4 { margin: .5rem 0 .2rem; font-size: .95rem; display: flex; gap: .4rem; align-items: center; }
      .gmn .dot { width: .8rem; height: .8rem; border-radius: 50%; flex: none; }
      .gmn ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .35rem; }
      .gmn details { background: var(--raised); border: 1px solid var(--line); border-radius: var(--radius); padding: .1rem .6rem; }
      .gmn summary { min-height: var(--tap, 40px); display: flex; align-items: center; cursor: pointer; overflow-wrap: anywhere; }
      .gmn .text { white-space: pre-wrap; overflow-wrap: anywhere; margin: .2rem 0 .5rem; }
      .gmn .acts { display: flex; gap: .4rem; justify-content: flex-end; padding-bottom: .5rem; }
      .gmn .editing { color: var(--accent); flex: 1; }
    </style>
    <div class="gmn">
      <p class="muted" style="margin:0">Bu notları yalnız sen görürsün; oyunculara hiçbir şekilde gitmez.</p>
      <form>
        <div class="row">
          <select name="kind" aria-label="Not türü">
            <option value="session">Oturum notu</option>
            <option value="scene">Sahne notu</option>
            <option value="token">Token notu</option>
          </select>
          <select name="token" aria-label="Token" hidden></select>
        </div>
        <input name="title" placeholder="Başlık (ör. Hana dönüş)" aria-label="Başlık" maxlength="${MAX_TITLE}" autocomplete="off">
        <textarea name="text" placeholder="Not" aria-label="Not" maxlength="${MAX_TEXT}"></textarea>
        <div class="row">
          <span class="editing muted"></span>
          <button type="button" name="cancel" hidden>Vazgeç</button>
          <button class="primary" name="save">Kaydet</button>
        </div>
      </form>
      <div class="err" role="alert"></div>
      <div class="lists"></div>
    </div>`;
  const form = el.querySelector('form')!, err = el.querySelector<HTMLElement>('.err')!, lists = el.querySelector<HTMLElement>('.lists')!;
  const kindSel = form.elements.namedItem('kind') as HTMLSelectElement, tokenSel = form.elements.namedItem('token') as HTMLSelectElement;
  const titleIn = form.elements.namedItem('title') as HTMLInputElement, textIn = form.elements.namedItem('text') as HTMLTextAreaElement;
  const cancel = el.querySelector<HTMLButtonElement>('button[name=cancel]')!, saveBtn = el.querySelector<HTMLButtonElement>('button[name=save]')!;
  const editingLabel = el.querySelector<HTMLElement>('.editing')!;

  let notes: Record<string, Note> = {}, tokens: Record<string, TokenCopy> = {};
  let editing: string | undefined, synced = false, map: MapApi | undefined, view: View | undefined, gone = false;
  let popFor: string | undefined;
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; return r; };
  const tokenName = (id?: string) => (id && tokens[id]?.name) || 'Silinmiş token';
  const label = (n: Note) => n.title || n.text.trim().split('\n')[0].slice(0, 60) || 'Not';
  const newestFirst = (a: [string, Note], b: [string, Note]) => (b[1].at - a[1].at) || b[0].localeCompare(a[0]);
  const withNotes = () => { const s = new Set<string>(); for (const n of Object.values(notes)) if (n.token && tokens[n.token]) s.add(n.token); return s; };

  const showToken = () => { tokenSel.hidden = kindSel.value !== 'token'; };
  kindSel.onchange = showToken;

  const fillTokens = () => {
    const keep = tokenSel.value;
    const entries = Object.entries(tokens).sort((a, b) => a[1].name.localeCompare(b[1].name, 'tr'));
    tokenSel.replaceChildren(...(entries.length ? entries.map(([id, t]) => new Option(t.name, id)) : [new Option('Haritada token yok', '')]));
    if (keep && tokens[keep]) tokenSel.value = keep;
  };

  const reset = () => {
    editing = undefined; titleIn.value = ''; textIn.value = '';
    cancel.hidden = true; saveBtn.textContent = 'Kaydet'; editingLabel.textContent = '';
  };
  const edit = (id: string) => {
    const n = notes[id]; if (!n) return;
    editing = id; kindSel.value = n.kind; showToken();
    if (n.token) tokenSel.value = n.token;
    titleIn.value = n.title; textIn.value = n.text;
    cancel.hidden = false; saveBtn.textContent = 'Güncelle'; editingLabel.textContent = 'Düzenleniyor: ' + label(n);
    closePop(); titleIn.focus();
  };
  const remove = (id: string) => { if (confirm(`"${label(notes[id])}" silinsin mi?`)) table.command('remove', { id }).then(r => { if (say(r).ok && editing === id) reset(); }); };
  cancel.onclick = () => { reset(); say({ ok: true }); };

  form.onsubmit = async e => {
    e.preventDefault();
    const r = say(await table.command('save', { id: editing, kind: kindSel.value, token: kindSel.value === 'token' ? tokenSel.value : undefined, title: titleIn.value, text: textIn.value }));
    if (r.ok) reset();
  };

  const noteItem = (id: string, n: Note) => {
    const li = document.createElement('li'), d = document.createElement('details'), s = document.createElement('summary');
    s.textContent = label(n);
    const text = document.createElement('div'); text.className = 'text'; text.textContent = n.text;
    const acts = document.createElement('div'); acts.className = 'acts';
    const ed = document.createElement('button'); ed.type = 'button'; ed.textContent = 'Düzenle'; ed.onclick = () => edit(id);
    const rm = document.createElement('button'); rm.type = 'button'; rm.textContent = 'Sil'; rm.onclick = () => remove(id);
    acts.append(ed, rm); d.append(s, text, acts); li.append(d);
    return li;
  };

  const render = () => {
    const all = Object.entries(notes).sort(newestFirst);
    if (!all.length) { lists.innerHTML = `<p class="empty">Henüz not yok. Yukarıdan bir oturum, sahne ya da token notu yaz.</p>`; return; }
    const parts: HTMLElement[] = [];
    for (const kind of ['session', 'scene'] as Kind[]) {
      const these = all.filter(([, n]) => n.kind === kind);
      if (!these.length) continue;
      const h = document.createElement('h3'); h.textContent = KIND_NAMES[kind] + ' notları';
      const ul = document.createElement('ul'); ul.append(...these.map(([id, n]) => noteItem(id, n)));
      parts.push(h, ul);
    }
    const byToken = new Map<string, [string, Note][]>();
    for (const e of all) if (e[1].kind === 'token') { const k = e[1].token ?? ''; byToken.set(k, [...(byToken.get(k) ?? []), e]); }
    if (byToken.size) {
      const h = document.createElement('h3'); h.textContent = 'Token notları';
      parts.push(h);
      for (const [tid, list] of [...byToken].sort((a, b) => tokenName(a[0]).localeCompare(tokenName(b[0]), 'tr'))) {
        const h4 = document.createElement('h4');
        const dot = document.createElement('span'); dot.className = 'dot'; dot.style.background = tokens[tid]?.color ?? 'var(--muted)';
        h4.append(dot, tokenName(tid));
        const ul = document.createElement('ul'); ul.append(...list.map(([id, n]) => noteItem(id, n)));
        parts.push(h4, ul);
      }
    }
    lists.replaceChildren(...parts);
  };

  // The notes of one token, opened from its mark on the map.
  const pop = document.createElement('div');
  pop.className = 'gmn-pop';
  pop.style.cssText = 'position:fixed;z-index:50;max-width:min(22rem,90vw);max-height:60vh;overflow:auto;padding:.6rem .8rem;display:none;' +
    'background:var(--surface,#1b2433);color:var(--text,#eee);border:1px solid var(--line,#444);border-radius:var(--radius,8px);box-shadow:0 6px 24px #0008';
  document.body.append(pop);
  const closePop = () => { popFor = undefined; pop.style.display = 'none'; };
  const openPop = (tid: string) => {
    const t = tokens[tid], m = map;
    const list = Object.entries(notes).filter(([, n]) => n.token === tid).sort(newestFirst);
    if (!t || !m || !list.length) return closePop();
    popFor = tid;
    const head = document.createElement('div'); head.className = 'row'; head.style.justifyContent = 'space-between';
    const b = document.createElement('strong'); b.textContent = t.name + ' · GM notu';
    const x = document.createElement('button'); x.type = 'button'; x.textContent = 'Kapat'; x.onclick = closePop;
    head.append(b, x);
    const body = list.map(([id, n]) => {
      const box = document.createElement('div'); box.style.margin = '.5rem 0';
      if (n.title) { const tt = document.createElement('div'); tt.style.fontWeight = 'bold'; tt.textContent = n.title; box.append(tt); }
      const tx = document.createElement('div'); tx.style.whiteSpace = 'pre-wrap'; tx.style.overflowWrap = 'anywhere'; tx.textContent = n.text; box.append(tx);
      const ed = document.createElement('button'); ed.type = 'button'; ed.textContent = 'Düzenle'; ed.style.marginTop = '.3rem'; ed.onclick = () => edit(id);
      box.append(ed);
      return box;
    });
    pop.replaceChildren(head, ...body);
    pop.style.display = 'block';
    const at = m.toScreen(t.x + t.size / 2, t.y - t.size / 2);
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, at.x + 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(window.innerHeight - h - 8, at.y)) + 'px';
  };

  const badge = (t: TokenCopy) => {
    const r = t.size / 2, s = view?.scale ?? 1;
    return { x: t.x + r * 0.75, y: t.y - r * 0.75, r: Math.max(r * 0.32, 11 / s) };
  };

  table.onState((s, me) => {
    const gm = me.role === 'gm';
    el.style.display = gm ? '' : 'none';
    if (!gm) { closePop(); return; }
    notes = s.notes ?? {}; tokens = s.tokens ?? {};
    if (!synced) { synced = true; table.command('sync').then(say); }
    if (editing && !notes[editing]) reset();
    fillTokens(); showToken(); render();
    if (popFor) openPop(popFor);
    map?.redraw(Z);
  });

  let offLayer = () => {}, offPointer = () => {};
  table.use<MapApi>('map').then(m => {
    if (gone) return;
    map = m;
    offLayer = m.addLayer(Z, (g, v) => {
      view = v;
      if (table.me?.role !== 'gm') return;
      for (const tid of withNotes()) {
        const b = badge(tokens[tid]);
        g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        g.fillStyle = '#f5b301'; g.fill();
        g.lineWidth = Math.max(1.5 / v.scale, b.r * 0.12); g.strokeStyle = '#1b2433'; g.stroke();
        // a little page with lines
        const w = b.r * 0.9, h = b.r * 1.1;
        g.fillStyle = '#fff'; g.fillRect(b.x - w / 2, b.y - h / 2, w, h);
        g.strokeStyle = '#1b2433'; g.lineWidth = Math.max(1 / v.scale, b.r * 0.08);
        for (let i = 1; i <= 3; i++) { const ly = b.y - h / 2 + (h * i) / 4; g.beginPath(); g.moveTo(b.x - w * 0.32, ly); g.lineTo(b.x + w * 0.32, ly); g.stroke(); }
      }
    });
    offPointer = m.onPointer(Z, p => {
      if (p.type !== 'down') return;
      if (table.me?.role !== 'gm') return false;
      const hit = [...withNotes()].reverse().find(tid => { const b = badge(tokens[tid]); return Math.hypot(p.x - b.x, p.y - b.y) <= b.r * 1.2; });
      if (!hit) { closePop(); return false; }
      if (popFor === hit) closePop(); else openPop(hit);
      return true;
    });
    m.redraw(Z);
  });

  return () => { gone = true; offLayer(); offPointer(); pop.remove(); };
};
export default mount;
