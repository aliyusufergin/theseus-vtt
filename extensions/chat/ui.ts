// Chat panel: the last 100 messages, a text box, and who to send to.
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import type { Message } from './rules.ts';

const mount: Mount = (el, table: TableUi<{ messages?: Record<string, Message> }>) => {
  el.innerHTML = `
    <style>
      .chat ol { list-style: none; padding: 0; margin: 0 0 .5rem; max-height: 16rem; overflow-y: auto; display: flex; flex-direction: column; }
      .chat li { padding: .2rem 0; overflow-wrap: anywhere; }
      .chat li.whisper { font-style: italic; opacity: .85; }
      .chat form { display: flex; gap: .4rem; flex-wrap: wrap; }
      .chat input[name=text] { flex: 1; min-width: 8rem; }
      .chat .err { color: #c33; }
    </style>
    <div class="chat">
      <strong>Sohbet</strong>
      <ol></ol>
      <form>
        <input name="text" placeholder="mesaj" aria-label="Mesaj" maxlength="2000" autocomplete="off">
        <select name="to" aria-label="Kime"><option value="">herkese</option></select>
        <button>Gönder</button>
      </form>
      <div class="err"></div>
    </div>`;
  const list = el.querySelector('ol')!, form = el.querySelector('form')!, err = el.querySelector<HTMLElement>('.err')!;
  const to = el.querySelector<HTMLSelectElement>('select[name=to]')!;

  table.onState((s, me) => {
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
    const msgs = Object.values(s.messages ?? {}).sort((a, b) => a.at - b.at).slice(-100);
    list.replaceChildren(...msgs.map(m => {
      const li = document.createElement('li');
      if (m.to) li.className = 'whisper';
      const b = document.createElement('b');
      b.textContent = m.to ? `${m.from} → ${m.toName}` : m.from;
      li.append(b, ': ' + m.text);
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
