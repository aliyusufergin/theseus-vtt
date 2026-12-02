// Chat panel: the last 100 messages, a text box, and who to send to.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { Message } from './rules.ts';

const mount: Mount = (el, table: TableUi<{ messages?: Record<string, Message> }>) => {
  el.innerHTML = `
    <style>
      .chat { display: grid; gap: .6rem; }
      .chat ol { list-style: none; padding: 0; margin: 0; max-height: min(60vh, 34rem); overflow-y: auto; display: flex; flex-direction: column; gap: .35rem; }
      .chat li { padding: .4rem .6rem; border-radius: var(--radius, 8px); background: var(--surface, #8881); overflow-wrap: anywhere; }
      .chat li b { display: block; font-size: .85rem; color: var(--muted, #888); font-weight: 600; }
      .chat li.mine { background: color-mix(in srgb, var(--accent, #36f) 16%, transparent); }
      .chat li.whisper { font-style: italic; outline: 1px dashed var(--muted, #888); }
      .chat li.empty { background: none; }
      .chat form { display: grid; grid-template-columns: 1fr auto; gap: .5rem; }
      .chat input[name=text] { grid-column: 1 / -1; }
    </style>
    <div class="chat">
      <ol aria-live="polite"></ol>
      <form>
        <input name="text" placeholder="Mesaj yaz" aria-label="Mesaj" maxlength="2000" autocomplete="off">
        <select name="to" aria-label="Kime"><option value="">herkese</option></select>
        <button class="primary">Gönder</button>
      </form>
      <div class="err" role="alert"></div>
    </div>`;
  const list = el.querySelector('ol')!, form = el.querySelector('form')!, err = el.querySelector<HTMLElement>('.err')!;
  const to = el.querySelector<HTMLSelectElement>('select[name=to]')!;

  table.onState((s, me) => {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    const msgs = Object.values(s.messages ?? {}).sort((a, b) => a.at - b.at).slice(-100);
    if (!msgs.length) list.innerHTML = '<li class="empty">Henüz mesaj yok.</li>';
    else list.replaceChildren(...msgs.map(m => {
      const li = document.createElement('li');
      li.className = (m.to ? 'whisper ' : '') + (m.from === me.name ? 'mine' : '');
      const b = document.createElement('b');
      b.textContent = m.to ? `${m.from} → ${m.toName} (fısıltı)` : m.from;
      li.append(b, m.text);
      return li;
    }));
    if (atBottom) list.scrollTop = list.scrollHeight;
    const chosen = to.value;
    to.replaceChildren(new Option('herkese', ''), ...table.users.filter(u => u.id !== me.id).map(u => new Option('fısılda: ' + u.name, u.id)));
    to.value = [...to.options].some(o => o.value === chosen) ? chosen : '';
  });

  form.onsubmit = async e => {
    e.preventDefault();
    const input = form.elements.namedItem('text') as HTMLInputElement;
    const target = table.users.find(u => u.id === to.value);
    const r = await table.command('say', { text: input.value, to: target?.id, toName: target?.name });
    err.textContent = r.ok ? '' : r.error ?? '';
    if (r.ok) input.value = '';
  };
};
export default mount;
