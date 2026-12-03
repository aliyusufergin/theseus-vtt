// Handouts panel. The GM keeps a list of pictures, shows one to everyone or to one player, and
// closes it. A shown picture opens big over the whole screen of whoever it was shown to; players
// keep a list of what they were shown and can open it again themselves.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { EVERYONE, type Open, type Picture, type Seen } from './rules.ts';

type State = { library?: Record<string, Picture>; open?: Record<string, Open>; seen?: Record<string, Seen> };

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .ho { display: grid; gap: .8rem; }
      .ho h3 { margin: 0; font-size: .95rem; color: var(--muted); font-weight: 600; }
      .ho label.file { display: inline-flex; align-items: center; justify-content: center; min-height: var(--tap, 40px); padding: 0 1rem; border-radius: var(--radius, 8px); background: var(--accent); color: var(--on-accent, #fff); cursor: pointer; font-weight: 600; }
      .ho label.file:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
      .ho input[type=file] { position: absolute; width: 1px; height: 1px; opacity: 0; }
      .ho ul { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
      .ho li.pic { display: grid; grid-template-columns: 4rem 1fr; gap: .6rem; padding: .5rem; border: 1px solid var(--line); border-radius: var(--radius); background: var(--surface); }
      .ho .thumb { width: 4rem; height: 4rem; border-radius: 6px; background: var(--raised); object-fit: cover; padding: 0; border: 0; cursor: zoom-in; display: block; }
      .ho .thumb img { width: 100%; height: 100%; object-fit: cover; border-radius: 6px; display: block; }
      .ho .info { display: grid; gap: .4rem; min-width: 0; }
      .ho .name { font-weight: 600; overflow-wrap: anywhere; }
      .ho .tag { font-size: .8rem; }
      .ho .live { border-color: var(--accent); }
      .ho .rename input { flex: 1 1 8rem; min-width: 0; min-height: var(--tap, 40px); }
      .ho select { min-width: 0; flex: 1 1 7rem; }
      .ho .seen { grid-template-columns: repeat(auto-fill, minmax(min(9rem, 40%), 1fr)); }
      .ho .seen li { min-width: 0; }
      .ho .seen button { width: 100%; min-width: 0; white-space: normal; align-content: start; display: grid; gap: .3rem; padding: .3rem; height: auto; text-align: center; }
      .ho .seen span { overflow-wrap: anywhere; }
      .ho .seen img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 6px; display: block; }
      .ho [hidden] { display: none !important; }
      .ho-view { position: fixed; inset: 0; z-index: 1000; display: grid; grid-template-rows: 1fr auto; gap: .6rem; padding: 1rem 1rem max(1rem, env(safe-area-inset-bottom)); background: rgba(0, 0, 0, .88); }
      .ho-view img { width: 100%; height: 100%; object-fit: contain; min-height: 0; }
      .ho-view .bar { display: flex; gap: .8rem; align-items: center; justify-content: center; flex-wrap: wrap; color: #fff; }
      .ho-view .bar b { font-size: 1.15rem; overflow-wrap: anywhere; }
    </style>
    <div class="ho">
      <div class="gm" hidden>
        <div class="row">
          <label class="file">Resim ekle<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple></label>
          <span class="muted status" role="status"></span>
        </div>
        <p class="muted" style="margin:.4rem 0 0">Göstermediğin resimler, adları bile, oyunculara gitmez.</p>
      </div>
      <section class="now" hidden><h3>Şu an açık</h3><ul></ul></section>
      <section class="lib" hidden><h3>Resimlerin</h3><ul></ul></section>
      <section class="mine" hidden><h3>Sana gösterilenler</h3><ul class="seen"></ul></section>
      <p class="empty"></p>
      <p class="err" role="alert"></p>
    </div>`;
  const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const gmBox = $('.gm'), status = $('.status'), err = $('.err'), empty = $('.empty');
  const nowSec = $('.now'), libSec = $('.lib'), mineSec = $('.mine');
  const fileInput = $<HTMLInputElement>('input[type=file]');

  // Big view, over the whole page (not inside the panel, which may be a hidden tab).
  const view = document.createElement('div');
  view.className = 'ho-view'; view.hidden = true;
  view.setAttribute('role', 'dialog'); view.setAttribute('aria-modal', 'true');
  view.innerHTML = `<img alt=""><div class="bar"><b></b><button class="primary">Kapat</button></div>`;
  view.style.display = 'none';
  // The style sheet lives in the panel; copy it so the view is styled even while the panel's tab is hidden.
  view.prepend(el.querySelector('style')!.cloneNode(true));
  document.body.append(view);
  const viewImg = view.querySelector('img')!, viewName = view.querySelector('b')!;

  let disposed = false, state: State = {}, me = table.me;
  /** What the big view shows: a picture opened by the GM ('open'), or one the user opened themselves. */
  let shown: { asset: string; name: string; key: string } | undefined;
  /** The open record the user dismissed on their own screen; a new one opens again. */
  let dismissed = '';
  /** The picture whose name the GM is editing, and what they typed so far (kept across re-renders). */
  let editing: { id: string; draft: string } | undefined;
  let focusRename = false;
  /** The GM's choice of whom to show each picture to, kept across re-renders. */
  const picks = new Map<string, string>();

  const urls = new Map<string, Promise<string>>();
  const url = (asset: string) => {
    let u = urls.get(asset);
    if (!u) { u = table.asset(asset).then(b => URL.createObjectURL(b)); urls.set(asset, u); u.catch(() => urls.delete(asset)); }
    return u;
  };
  const img = (asset: string, alt: string) => {
    const i = document.createElement('img'); i.alt = alt;
    url(asset).then(u => { if (!disposed) i.src = u; }).catch(() => {});
    return i;
  };

  const openView = (s: { asset: string; name: string; key: string }) => {
    shown = s;
    viewName.textContent = s.name;
    viewImg.alt = s.name;
    viewImg.removeAttribute('src');
    url(s.asset).then(u => { if (shown === s && !disposed) viewImg.src = u; }).catch(() => {});
    view.style.display = ''; view.hidden = false;
  };
  const closeView = () => { shown = undefined; view.style.display = 'none'; view.hidden = true; viewImg.removeAttribute('src'); };
  const dismiss = () => { if (shown?.key.startsWith('open:')) dismissed = shown.key; closeView(); };
  view.querySelector('button')!.onclick = dismiss;
  view.addEventListener('click', e => { if (e.target === view) dismiss(); });
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && shown) dismiss(); };
  document.addEventListener('keydown', onKey);

  const run = async (name: string, args?: unknown) => {
    const r = await table.command(name, args);
    err.textContent = r.ok ? '' : r.error ?? 'Olmadı';
    return r.ok;
  };
  const who = (id: string) => (id === EVERYONE ? 'herkese' : `${table.users.find(u => u.id === id)?.name ?? 'bir oyuncuya'} (yalnız ona)`);
  const btn = (text: string, onclick: () => void, cls = '') => {
    const b = document.createElement('button'); b.textContent = text; b.onclick = onclick; if (cls) b.className = cls; return b;
  };
  const thumb = (asset: string, name: string) => {
    const b = document.createElement('button'); b.className = 'thumb'; b.setAttribute('aria-label', `${name} büyüt`);
    b.append(img(asset, ''));
    b.onclick = () => openView({ asset, name, key: 'own:' + asset });
    return b;
  };

  function render() {
    if (!me) return;
    let refocus: HTMLInputElement | undefined;
    // Keep the cursor in the name field across re-renders, but never take focus from elsewhere.
    const keepFocus = focusRename || !!el.querySelector('.rename input:focus');
    focusRename = false;
    const gm = me.role === 'gm';
    gmBox.hidden = !gm;
    const open = Object.entries(state.open ?? {}).sort((a, b) => b[1].at - a[1].at || (a[0] === EVERYONE ? 1 : -1));

    if (gm) {
      // What is on the players' screens now.
      nowSec.hidden = open.length === 0;
      nowSec.querySelector('ul')!.replaceChildren(...open.map(([to, o]) => {
        const li = document.createElement('li'); li.className = 'pic live';
        const info = document.createElement('div'); info.className = 'info';
        const name = document.createElement('span'); name.className = 'name'; name.textContent = o.name;
        const tag = document.createElement('span'); tag.className = 'muted tag'; tag.textContent = `Gösteriliyor: ${who(to)}`;
        info.append(name, tag, btn('Kapat', () => run('close', { to }), 'primary'));
        li.append(thumb(o.asset, o.name), info);
        return li;
      }));
      // The library.
      const lib = Object.entries(state.library ?? {}).sort((a, b) => a[1].at - b[1].at);
      libSec.hidden = lib.length === 0;
      const players = table.users.filter(u => u.role === 'player');
      libSec.querySelector('ul')!.replaceChildren(...lib.map(([id, p]) => {
        const li = document.createElement('li'); li.className = 'pic';
        const info = document.createElement('div'); info.className = 'info';
        let name: HTMLElement;
        if (editing?.id === id) {
          const ed = editing;
          const form = document.createElement('form'); form.className = 'row rename';
          const input = document.createElement('input'); input.value = ed.draft; input.maxLength = 80; input.setAttribute('aria-label', 'Yeni ad');
          input.oninput = () => { ed.draft = input.value; };
          const cancel = btn('Vazgeç', () => { editing = undefined; render(); }); cancel.type = 'button';
          const save = document.createElement('button'); save.className = 'primary'; save.textContent = 'Kaydet';
          form.onsubmit = async e => { e.preventDefault(); if (await run('rename', { id, name: input.value })) { if (editing === ed) editing = undefined; render(); } };
          form.append(input, save, cancel);
          name = form;
          refocus = input;
        } else { name = document.createElement('span'); name.className = 'name'; name.textContent = p.name; }
        const tag = document.createElement('span'); tag.className = 'muted tag';
        tag.textContent = !p.shownTo ? 'Henüz kimse görmedi'
          : p.shownTo === 'all' ? 'Herkes gördü'
          : 'Gördü: ' + p.shownTo.map(i => table.users.find(u => u.id === i)?.name ?? 'bir oyuncu').join(', ');
        const pick = document.createElement('select'); pick.setAttribute('aria-label', `${p.name} kime gösterilsin`);
        pick.add(new Option('Herkese', EVERYONE));
        for (const u of players) pick.add(new Option(u.name, u.id));
        pick.value = picks.get(id) ?? EVERYONE;
        if (!pick.value) pick.value = EVERYONE;
        pick.onchange = () => picks.set(id, pick.value);
        const show = btn('Göster', () => run('show', { id, to: pick.value }), 'primary');
        const row1 = document.createElement('div'); row1.className = 'row'; row1.append(pick, show);
        const row2 = document.createElement('div'); row2.className = 'row';
        row2.append(
          ...(editing?.id === id ? [] : [btn('Adını değiştir', () => { editing = { id, draft: p.name }; focusRename = true; err.textContent = ''; render(); })]),
          btn('Sil', () => { if (confirm(`"${p.name}" silinsin mi? Gösterdiğin oyuncuların listesinden de kalkar.`)) void run('remove', { id }); }),
        );
        info.append(name, tag, row1, row2);
        li.append(thumb(p.asset, p.name), info);
        return li;
      }));
      if (editing && !state.library?.[editing.id]) editing = undefined;
      if (refocus && keepFocus) { const r = refocus; r.focus(); r.setSelectionRange(r.value.length, r.value.length); }
      mineSec.hidden = true;
      empty.hidden = lib.length > 0;
      empty.textContent = 'Henüz resim yok. Canavar, mektup, eşya ya da yer resimlerini "Resim ekle" ile önceden yükle; istediğinde herkese ya da tek bir oyuncuya büyük göster.';
    } else {
      nowSec.hidden = libSec.hidden = true;
      const seen = Object.entries(state.seen ?? {});
      mineSec.hidden = seen.length === 0;
      mineSec.querySelector('ul')!.replaceChildren(...seen.map(([, s]) => {
        const li = document.createElement('li');
        const b = document.createElement('button'); b.setAttribute('aria-label', `${s.name} büyüt`);
        const cap = document.createElement('span'); cap.textContent = s.name;
        b.append(img(s.asset, ''), cap);
        b.onclick = () => openView({ asset: s.asset, name: s.name, key: 'own:' + s.asset });
        li.append(b);
        return li;
      }));
      empty.hidden = seen.length > 0;
      empty.textContent = 'GM sana bir resim gösterdiğinde ekranında büyük açılır ve burada kalır; sonra yeniden bakabilirsin.';

      // The GM's open picture takes over the screen; when the GM closes it, it closes.
      const top = open[0];
      const key = top ? `open:${top[0]}:${top[1].image}:${top[1].at}:${top[1].name}` : '';
      if (top && key !== dismissed && shown?.key !== key) openView({ asset: top[1].asset, name: top[1].name, key });
      else if (!top && shown?.key.startsWith('open:')) closeView();
    }
  }

  table.onState((s, who) => { state = s; me = who; render(); });

  async function upload(files: File[]) {
    err.textContent = '';
    let done = 0;
    for (const f of files) {
      status.textContent = files.length > 1 ? `Yükleniyor… (${done + 1}/${files.length})` : 'Yükleniyor…';
      try {
        const asset = await table.upload(f);
        const name = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Resim';
        if (!(await run('add', { name, asset }))) break;
        done++;
      } catch (e) { err.textContent = `${f.name}: ${String((e as Error).message ?? e)}`; break; }
    }
    status.textContent = '';
  }
  fileInput.onchange = async () => {
    const files = [...(fileInput.files ?? [])];
    fileInput.value = '';
    if (files.length) await upload(files);
  };

  return () => {
    disposed = true;
    document.removeEventListener('keydown', onKey);
    view.remove();
    for (const u of urls.values()) u.then(x => URL.revokeObjectURL(x)).catch(() => {});
  };
};
export default mount;
