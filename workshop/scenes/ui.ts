// The GM's scene list: add a scene, prepare it unseen, switch the players to it with one tap.
// Players have no panel (and receive no scene data at all).
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { Scene } from './rules.ts';
import type { Active } from './scened.ts';

type State = { scenes?: Record<string, Scene>; active?: { current?: Active } };

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .scenes { display: grid; gap: .75rem; }
      .scenes form { display: grid; grid-template-columns: 1fr auto; gap: .5rem; }
      .scenes .now { padding: .6rem .7rem; border-radius: var(--radius, 8px); background: var(--raised, #8882); display: grid; gap: .5rem; }
      .scenes .now.hidden { box-shadow: inset 3px 0 0 var(--danger, #c33); }
      .scenes .now.shown { box-shadow: inset 3px 0 0 var(--accent, #36f); }
      .scenes .now b { font-size: 1.05rem; }
      .scenes ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; }
      .scenes li { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; padding: .35rem .35rem .35rem .6rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); }
      .scenes li .name { flex: 1 1 8rem; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .scenes li.open .name { font-weight: 600; }
      .scenes li .tag { font-size: .85rem; }
      .scenes li input { flex: 1 1 8rem; min-width: 0; }
      .scenes li button { min-height: 34px; padding: 0 .6rem; font-size: .9rem; }
      .scenes p { margin: 0; font-size: .9rem; }
    </style>
    <div class="scenes">
      <div class="now" hidden></div>
      <form>
        <input name="name" maxlength="40" autocomplete="off" aria-label="Sahne adı">
        <button class="primary">Sahne ekle</button>
      </form>
      <div class="err" role="alert"></div>
      <ul></ul>
      <p class="muted help"></p>
    </div>`;
  const form = el.querySelector('form')!, input = form.querySelector('input')!, list = el.querySelector('ul')!;
  const now = el.querySelector<HTMLElement>('.now')!, err = el.querySelector<HTMLElement>('.err')!, help = el.querySelector<HTMLElement>('.help')!;
  const say = (r: { ok: boolean; error?: string }) => { err.textContent = r.ok ? '' : r.error ?? ''; return r; };
  const run = (cmd: string, args: unknown) => table.command(cmd, args).then(say);
  let editing = '';
  let last: State = {};

  const button = (text: string, onclick: () => void, primary = false) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = onclick;
    if (primary) b.className = 'primary';
    return b;
  };

  function render(s: State) {
    last = s;
    const scenes = Object.entries(s.scenes ?? {}), a = s.active?.current;
    const open = a && s.scenes?.[a.id];
    input.placeholder = scenes.length ? 'Yeni sahnenin adı (ör. Mağara)' : 'Şu anki masaya bir ad ver (ör. Han)';

    now.hidden = !open;
    now.className = 'now ' + (a?.shown ? 'shown' : 'hidden');
    if (open) {
      const title = document.createElement('b'); title.textContent = open.name;
      const what = document.createElement('span');
      what.textContent = a.shown ? 'Oyuncular bu sahneyi görüyor.' : 'Hazırlanıyor: oyuncular şu an hiçbir şey görmüyor.';
      now.replaceChildren(title, what);
      if (!a.shown) now.append(button('Oyunculara göster', () => run('show', { id: a.id }), true));
    }

    if (!scenes.length) {
      list.innerHTML = '<li class="empty" style="background:none;display:block">Henüz sahne yok. Önce şu anki masaya bir ad ver; sonra hazırlayacağın her harita için bir sahne ekle.</li>';
      help.textContent = '';
      return;
    }
    help.textContent = 'Hazırla: sahne sadece sana açılır; haritasını, ızgarasını, tokenlarını ve sisini kurarsın, oyuncular bu sırada boş masa görür. Geç: oyuncular tek dokunuşla o sahneye geçer. Her sahne bıraktığın gibi kalır.';
    list.replaceChildren(...scenes.map(([id, sc]) => {
      const li = document.createElement('li');
      const isOpen = a?.id === id;
      if (isOpen) li.className = 'open';
      if (editing === id) {
        const box = document.createElement('input'); box.value = sc.name; box.maxLength = 40; box.setAttribute('aria-label', 'Sahnenin yeni adı');
        const save = async () => { const r = await run('rename', { id, name: box.value }); if (r.ok) { editing = ''; render(last); } };
        box.onkeydown = e => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') { editing = ''; render(last); } };
        li.append(box, button('Kaydet', () => void save(), true), button('Vazgeç', () => { editing = ''; render(last); }));
        queueMicrotask(() => box.focus());
        return li;
      }
      const n = document.createElement('span'); n.className = 'name'; n.textContent = sc.name;
      li.append(n);
      if (isOpen) {
        const tag = document.createElement('span'); tag.className = 'tag muted';
        tag.textContent = a!.shown ? 'açık' : 'hazırlanıyor';
        li.append(tag);
      } else {
        li.append(button('Hazırla', () => run('prepare', { id })), button('Geç', () => run('show', { id }), true));
      }
      li.append(button('Ad', () => { editing = id; render(last); }));
      if (!isOpen) li.append(button('Sil', () => { if (confirm(`"${sc.name}" sahnesi silinsin mi? Haritası, tokenları ve sisi de silinir.`)) void run('remove', { id }); }));
      return li;
    }));
  }

  table.onState((s, me) => {
    el.style.display = me.role === 'gm' ? '' : 'none';
    if (me.role === 'gm') render(s);
  });

  form.onsubmit = async e => {
    e.preventDefault();
    const r = await run('add', { name: input.value });
    if (r.ok) input.value = '';
  };
  return () => {};
};
export default mount;
