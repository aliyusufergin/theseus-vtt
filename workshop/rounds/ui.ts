// Round and clock panel. Everyone sees the round, the clock and the reminders they may see;
// reminders that are due are shown on top. The GM moves the round and the clock, adds and closes
// reminders, and switches each one between "everyone" and "only me".
import type { Mount, TableUi } from '../../src/core/ui-api.ts';
import { clockText, MAX_TEXT, START_MINUTES, type Reminder } from './rules.ts';

type State = { state?: { round?: { round: number }; clock?: { minutes: number } }; reminders?: Record<string, Reminder> };

const UNITS: Record<string, { kind: 'round' | 'time'; mult: number; label: string }> = {
  round: { kind: 'round', mult: 1, label: 'tur' },
  min: { kind: 'time', mult: 1, label: 'dakika' },
  hour: { kind: 'time', mult: 60, label: 'saat' },
  day: { kind: 'time', mult: 24 * 60, label: 'gün' },
};

/** "1 gün 2 sa 5 dk" */
function duration(min: number) {
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return [d && `${d} gün`, h && `${h} sa`, m && `${m} dk`].filter(Boolean).join(' ') || '0 dk';
}

function partOfDay(minutes: number) {
  const h = Math.floor((minutes % 1440) / 60);
  return h < 5 ? 'gece' : h < 11 ? 'sabah' : h < 15 ? 'öğle' : h < 18 ? 'öğleden sonra' : h < 22 ? 'akşam' : 'gece';
}

const mount: Mount = (el, table: TableUi<State>) => {
  el.innerHTML = `
    <style>
      .rnd { display: grid; gap: .8rem; }
      .rnd .card { background: var(--raised); border: 1px solid var(--line); border-radius: var(--radius); padding: .6rem .7rem; display: grid; gap: .5rem; }
      .rnd .big { font-size: 1.6rem; font-weight: 700; font-variant-numeric: tabular-nums; }
      .rnd .head { display: flex; align-items: baseline; justify-content: space-between; gap: .5rem; flex-wrap: wrap; }
      .rnd .row { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; }
      .rnd .row > button { flex: 1 1 auto; }
      .rnd h3 { margin: 0; font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); }
      .rnd ul { list-style: none; padding: 0; margin: 0; display: grid; gap: .35rem; }
      .rnd li { display: flex; gap: .5rem; align-items: center; padding: .45rem .6rem; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--line); }
      .rnd li .what { flex: 1; min-width: 0; display: grid; }
      .rnd li .what span { overflow-wrap: anywhere; }
      .rnd li .what small { color: var(--muted); }
      .rnd li.due { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, var(--surface)); }
      .rnd li.due .what span { font-weight: 600; }
      .rnd li.secret { border-style: dashed; }
      .rnd .tag { font-size: .75rem; padding: .1rem .4rem; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); white-space: nowrap; }
      .rnd form { display: grid; gap: .5rem; }
      .rnd form input[name=text] { width: 100%; box-sizing: border-box; }
      .rnd input[type=number] { width: 5rem; }
      .rnd details summary { cursor: pointer; min-height: var(--tap, 40px); display: flex; align-items: center; color: var(--muted); }
      .rnd [hidden] { display: none !important; }
    </style>
    <div class="rnd">
      <section class="card">
        <div class="head"><h3>Tur</h3><span class="big round"></span></div>
        <div class="row gm">
          <button type="button" data-cmd="prevRound" aria-label="Turu geri al">◀ Geri al</button>
          <button type="button" class="primary" data-cmd="nextRound">Sonraki tur ▶</button>
          <button type="button" data-cmd="endFight">Savaşı bitir</button>
        </div>
      </section>
      <section class="card">
        <div class="head"><h3>Oyun içi saat</h3><span class="big clock"></span></div>
        <div class="muted part"></div>
        <div class="row gm">
          <button type="button" data-min="10">+10 dk</button>
          <button type="button" data-min="60">+1 saat</button>
          <button type="button" data-min="480">+8 saat dinlenme</button>
        </div>
        <details class="gm">
          <summary>Başka bir süre ya da saati ayarla</summary>
          <form class="adv">
            <div class="row">
              <input name="amount" type="number" value="1" aria-label="Süre">
              <select name="unit" aria-label="Birim"><option value="1">dakika</option><option value="60" selected>saat</option><option value="1440">gün</option></select>
              <button>İlerlet</button>
            </div>
            <small class="muted">Yanlışlıkla ilerlettiysen eksi bir sayı gir (ör. -10 dakika).</small>
          </form>
          <form class="set">
            <div class="row">
              <label>Gün <input name="day" type="number" min="1"></label>
              <label>Saat <input name="time" type="time" required></label>
              <button>Ayarla</button>
            </div>
          </form>
        </details>
      </section>
      <section class="due-box" hidden><h3>Süresi geldi</h3><ul class="due"></ul></section>
      <section><h3>Hatırlatmalar</h3><ul class="later"></ul></section>
      <form class="add gm card">
        <input name="text" placeholder="Hatırlatma (ör. Ayşe'nin büyüsü biter)" aria-label="Hatırlatma" maxlength="${MAX_TEXT}" autocomplete="off">
        <div class="row">
          <input name="after" type="number" min="1" value="3" aria-label="Ne kadar sonra">
          <select name="unit" aria-label="Birim">${Object.entries(UNITS).map(([k, u]) => `<option value="${k}">${u.label} sonra</option>`).join('')}</select>
          <select name="who" aria-label="Kim görsün"><option value="me">sadece ben</option><option value="all">herkes</option></select>
          <button class="primary">Ekle</button>
        </div>
      </form>
      <div class="err" role="alert"></div>
    </div>`;
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const err = q('.err'), due = q('.due'), later = q('.later'), dueBox = q('.due-box');
  const addForm = q<HTMLFormElement>('form.add'), advForm = q<HTMLFormElement>('form.adv'), setForm = q<HTMLFormElement>('form.set');

  const run = async (name: string, args?: unknown) => {
    const r = await table.command(name, args);
    err.textContent = r.ok ? '' : r.error ?? '';
    return r.ok;
  };

  let clockNow = START_MINUTES;
  table.onState((s, me) => {
    const gm = me.role === 'gm';
    el.querySelectorAll<HTMLElement>('.gm').forEach(x => (x.hidden = !gm));
    const round = s.state?.round?.round ?? 0;
    const clock = clockNow = s.state?.clock?.minutes ?? START_MINUTES;
    q('.round').textContent = round > 0 ? `${round}. tur` : 'Savaş yok';
    q('.clock').textContent = clockText(clock);
    q('.part').textContent = partOfDay(clock);

    const all = Object.entries(s.reminders ?? {}).sort(([, a], [, b]) => a.at - (a.kind === 'round' ? round : clock) - (b.at - (b.kind === 'round' ? round : clock)) || a.n - b.n);
    const rows = { due: [] as HTMLElement[], later: [] as HTMLElement[] };
    for (const [id, r] of all) {
      const now = r.kind === 'round' ? round : clock;
      const left = r.at - now;
      const isDue = left <= 0;
      const li = document.createElement('li');
      if (isDue) li.classList.add('due');
      const what = document.createElement('span'); what.className = 'what';
      const text = document.createElement('span'); text.textContent = (isDue ? '⏰ ' : '') + r.text;
      const when = document.createElement('small');
      when.textContent = r.kind === 'round'
        ? (isDue ? `${r.at}. turda süresi doldu` : `${left} tur kaldı · ${r.at}. turda`)
        : (isDue ? `${clockText(r.at)} itibarıyla süresi doldu` : `${duration(left)} kaldı · ${clockText(r.at)}`);
      what.append(text, when);
      li.append(what);
      if (gm) {
        const tag = document.createElement('button');
        tag.type = 'button';
        const isPublic = r.public;
        if (!isPublic) li.classList.add('secret');
        tag.textContent = isPublic ? '👁 herkes' : '🔒 sadece ben';
        tag.setAttribute('aria-label', isPublic ? 'Oyunculardan gizle' : 'Oyunculara göster');
        tag.onclick = () => run('setPublic', { id, public: !isPublic });
        const del = document.createElement('button');
        del.type = 'button'; del.textContent = isDue ? 'Kapat' : '✕';
        del.setAttribute('aria-label', `${r.text} hatırlatmasını sil`);
        del.onclick = () => run('removeReminder', { id });
        li.append(tag, del);
      }
      (isDue ? rows.due : rows.later).push(li);
    }
    dueBox.hidden = !rows.due.length;
    due.replaceChildren(...rows.due);
    if (!rows.later.length) {
      const li = document.createElement('li'); li.className = 'empty';
      li.textContent = gm ? 'Bekleyen hatırlatma yok. Aşağıdan ekleyebilirsin.' : 'Bekleyen hatırlatma yok.';
      later.replaceChildren(li);
    } else later.replaceChildren(...rows.later);

    const day = setForm.elements.namedItem('day') as HTMLInputElement, time = setForm.elements.namedItem('time') as HTMLInputElement;
    if (document.activeElement !== day && document.activeElement !== time) {
      day.value = String(Math.floor(clock / 1440) + 1);
      time.value = `${String(Math.floor((clock % 1440) / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`;
    }
  });

  el.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach(b => (b.onclick = () => {
    if (b.dataset.cmd === 'endFight' && !confirm('Savaş bitsin mi? Tur 0\'a döner, tura bağlı hatırlatmalar silinir.')) return;
    void run(b.dataset.cmd!);
  }));
  el.querySelectorAll<HTMLButtonElement>('[data-min]').forEach(b => (b.onclick = () => run('advanceTime', { minutes: Number(b.dataset.min) })));
  advForm.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(advForm);
    void run('advanceTime', { minutes: Math.round(Number(f.get('amount')) * Number(f.get('unit'))) });
  };
  setForm.onsubmit = e => {
    e.preventDefault();
    const f = new FormData(setForm);
    const [hour, minute] = String(f.get('time') ?? '').split(':');
    void run('setTime', { day: f.get('day'), hour, minute });
  };
  addForm.onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(addForm);
    const u = UNITS[String(f.get('unit'))] ?? UNITS.round;
    const after = Number(f.get('after'));
    const ok = await run('addReminder', { text: f.get('text'), kind: u.kind, after: Number.isFinite(after) ? Math.round(after * u.mult) : null, public: f.get('who') === 'all' });
    if (ok) (addForm.elements.namedItem('text') as HTMLInputElement).value = '';
  };
};
export default mount;
