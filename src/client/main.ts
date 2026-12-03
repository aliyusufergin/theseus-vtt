// Browser client: keeps the projection it is sent, reconnects on its own, and mounts each
// extension's UI module into its own panel.
import type { ClientOp, Projection, User } from '../core/types.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hash = new URLSearchParams(location.hash.slice(1));
const TOKEN = 'theseus:token', GMKEY = 'theseus:gm', JOIN = 'theseus:join';
// The GM key leaves the address bar (screen sharing) and lives in this browser instead.
if (hash.get('gm')) { localStorage.setItem(GMKEY, hash.get('gm')!); history.replaceState(null, '', location.pathname); }
const gmKey = localStorage.getItem(GMKEY) && !hash.get('join') ? localStorage.getItem(GMKEY) : null, joinKey = hash.get('join');

// Installable as an app. A player's app starts at the player link (see the server's manifest), since a
// home-screen app may not share this browser's storage. Service workers need https or localhost.
function appLink(join: string | null) {
  if (join) document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href = '/manifest.webmanifest?join=' + encodeURIComponent(join);
}
if (!gmKey) appLink(joinKey ?? localStorage.getItem(JOIN));
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(e => console.warn('service worker', e));

let ws: WebSocket | undefined, me: User | undefined, state: Projection = {}, retries = 0, lastMsg = Date.now();
let uiKey = '', nextCid = 1;
type Result = { ok: boolean; error?: string };
const pending = new Map<number, (r: Result) => void>();

let users: User[] = [], online = new Set<string>();

/**
 * An extension's UI module: `export default function mount(el, table) { … }`. It may return a
 * cleanup function, or `{ api, cleanup }`; other extensions get that api with `await table.use(name)`.
 */
interface Panel { el: HTMLElement; v: string; slot: string; listeners: ((state: any, me: User) => void)[]; cleanup?: () => void; api?: unknown; ready: (api: unknown) => void; apiPromise: Promise<unknown> }
const panels = new Map<string, Panel>(); // ext -> panel
const cred = () => gmKey ?? localStorage.getItem(TOKEN) ?? '';
const auth = () => ({ authorization: 'Bearer ' + cred() });

function setConn(ok: boolean, text: string) { const c = $('conn'); c.dataset.ok = ok ? '1' : '0'; c.textContent = text; }
function showError(text: string) { const e = $('error'); e.hidden = false; e.textContent = text; }

function connect() {
  setConn(false, retries ? 'bağlantı koptu, yeniden bağlanılıyor…' : 'bağlanıyor…');
  const sock = (ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`));
  sock.onopen = () => {
    lastMsg = Date.now();
    const token = localStorage.getItem(TOKEN);
    if (gmKey) sock.send(JSON.stringify({ t: 'hello', gmKey }));
    else if (token) sock.send(JSON.stringify({ t: 'hello', token }));
    else askName(sock);
  };
  sock.onmessage = ev => { lastMsg = Date.now(); onMessage(sock, JSON.parse(ev.data)); };
  sock.onclose = () => dropped(sock);
}

function dropped(sock: WebSocket) {
  if (ws !== sock) return;
  ws = undefined; me = undefined;
  for (const [cid, p] of pending) { p({ ok: false, error: 'bağlantı koptu; komutun sonucu bilinmiyor' }); pending.delete(cid); }
  retries++;
  setTimeout(connect, Math.min(5000, 300 * 2 ** retries));
}

function askName(sock: WebSocket) {
  if (!joinKey) { showError('Bu sayfayı GM\'in gönderdiği linkle açmalısın.'); return; }
  const form = $<HTMLFormElement>('join');
  form.hidden = false;
  form.onsubmit = e => {
    e.preventDefault();
    sock.send(JSON.stringify({ t: 'join', joinKey, name: $<HTMLInputElement>('name').value }));
  };
}

function onMessage(sock: WebSocket, m: any) {
  if (m.t === 'denied') {
    if (gmKey) { localStorage.removeItem(GMKEY); showError('GM anahtarı geçersiz.'); }
    else if (localStorage.getItem(TOKEN)) { localStorage.removeItem(TOKEN); askName(sock); }
    else showError('Link geçersiz.');
    return;
  }
  if (m.t === 'join-error') { showError(m.error); return; }
  if (m.t === 'welcome') {
    retries = 0; me = m.me; state = m.state; users = m.users ?? []; online = new Set(m.online ?? []); rememberIds();
    if (m.token) localStorage.setItem(TOKEN, m.token);
    if (me!.role === 'player' && joinKey) { localStorage.setItem(JOIN, joinKey); appLink(joinKey); }
    $('join').hidden = true; $('error').hidden = true;
    $('me').textContent = `${me!.name} (${me!.role === 'gm' ? 'GM' : 'oyuncu'})`;
    setConn(true, 'bağlı');
    $('export').hidden = $('invite').hidden = me!.role !== 'gm';
    showPeople();
    if (m.links) showLinks(m.links);
    showInstalls(m.installs ?? []);
    $('notices').replaceChildren(); // what still holds comes again just below
    for (const s of m.statuses ?? []) if (s.status !== 'running') notice(s);
    if (m.proposals) showProposals(m.proposals);
    showFusions(m.fusions ?? { list: [], fused: null });
    mountPanels(m.exts);
    for (const ext of panels.keys()) postState(ext);
    return;
  }
  if (m.t === 'delta') {
    const touched = new Set<string>();
    for (const op of m.ops as ClientOp[]) {
      const coll = ((state[op.ext] ??= {})[op.coll] ??= {});
      if (op.op === 'put') coll[op.id] = op.data; else delete coll[op.id];
      touched.add(op.ext);
    }
    for (const ext of touched) postState(ext);
    // Something new arrived in a panel not in view (a message, a roll): its tab says so.
    for (const op of m.ops as ClientOp[]) {
      const k = op.ext + '\0' + op.coll + '\0' + op.id;
      if (op.op === 'put' && !seenIds.has(k)) { seenIds.add(k); markUnread(op.ext); }
    }
    return;
  }
  if (m.t === 'ack') { const p = pending.get(m.cid); if (p) { pending.delete(m.cid); p(m.ok ? { ok: true } : { ok: false, error: m.error }); } return; }
  if (m.t === 'ext-status' && m.status !== 'running') return notice(m);
  if (m.t === 'exts') return mountPanels(m.exts);
  if (m.t === 'proposals') { showInstalls(m.installs); return showProposals(m.list); }
  if (m.t === 'loss') return confirmRollback(m);
  if (m.t === 'proposal-result') { if (!m.ok) notice({ name: 'öneri', reason: m.error }); return; }
  if (m.t === 'links') return showLinks(m.links);
  if (m.t === 'fusions') return showFusions(m);
  if (m.t === 'users') { users = m.users; online = new Set(m.online ?? []); showPeople(); for (const ext of panels.keys()) postState(ext); }
}

// GM: who is at the table, and the invite dialog: how players reach the table, and the player links.
function showPeople() {
  const list = [...users].sort((a, b) => (a.role === 'gm' ? -1 : b.role === 'gm' ? 1 : a.name.localeCompare(b.name, 'tr')));
  $('people').replaceChildren(...list.map(u => {
    const li = document.createElement('li');
    const on = online.has(u.id);
    li.className = (u.role === 'gm' ? 'gm ' : '') + (on ? '' : 'off ') + (u.id === me?.id ? 'me' : '');
    li.title = on ? 'bağlı' : 'bağlı değil';
    const dot = document.createElement('span'); dot.className = 'dot'; dot.textContent = u.name.slice(0, 1).toLocaleUpperCase('tr');
    li.append(dot, (u.role === 'gm' ? 'GM' : u.name) + (u.id === me?.id ? ' (sen)' : ''));
    return li;
  }));
}

type TunnelState = { kind?: 'quick' | 'tailscale'; on: boolean; url?: string; need?: { text: string; url?: string }; can?: boolean };
const dlg = $<HTMLDialogElement>('invite-dlg');
$('invite').onclick = () => dlg.showModal();
$('invite-close').onclick = () => dlg.close();
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); // a click on the backdrop
for (const r of dlg.querySelectorAll<HTMLInputElement>('input[name=reach]')) r.onchange = () => ws?.send(JSON.stringify({ t: 'tunnel', kind: r.value }));

/** GM: the player link at each address players can reach (the tunnel, the local network), or this page's own. */
function showLinks(l: { join: string; bases?: string[]; tunnel?: TunnelState }) {
  const t = l.tunnel;
  $('reach').hidden = !t?.can;
  if (t) {
    const want = t.on ? t.kind! : 'off';
    for (const r of dlg.querySelectorAll<HTMLInputElement>('input[name=reach]')) r.checked = r.value === want;
    const st = $('tunnel-state');
    st.className = t.need ? 'need' : '';
    st.replaceChildren();
    if (t.need) {
      st.append(t.need.text);
      if (t.need.url) { const b = document.createElement('button'); b.textContent = 'Gereken sayfayı aç'; b.style.marginLeft = '.5rem'; b.onclick = () => window.open(t.need!.url, '_blank', 'noopener'); st.append(' ', b); }
    } else if (t.on && !t.url) st.append('İnternet adresi açılıyor…');
    const net = $('net');
    net.hidden = !t.on;
    net.dataset.on = t.url ? '1' : '0';
    net.textContent = !t.on ? '' : t.url ? `İnternetten açık · ${t.kind === 'tailscale' ? 'kalıcı adres' : 'geçici adres'}` : t.need ? 'İnternet: izin bekliyor' : 'İnternet açılıyor…';
  }
  const bases = l.bases?.length ? l.bases : [location.origin + location.pathname];
  $('links').replaceChildren(...bases.map(b => {
    const row = document.createElement('div'), url = b + l.join;
    row.className = 'link';
    const label = /^https:/.test(b) ? 'İnternetten katılanlar için' : /^http:\/\/(localhost|127\.)/.test(b) ? 'Bu bilgisayardan' : 'Aynı ağdakiler için';
    const copy = document.createElement('button'); copy.textContent = 'Kopyala'; copy.className = 'primary';
    copy.onclick = () => navigator.clipboard.writeText(url).then(() => { copy.textContent = 'Kopyalandı'; setTimeout(() => (copy.textContent = 'Kopyala'), 1500); }, () => prompt('Oyuncu linki:', url));
    const line = document.createElement('div');
    line.append(Object.assign(document.createElement('code'), { textContent: url, title: url }), copy);
    row.append(Object.assign(document.createElement('span'), { textContent: label }), line);
    return row;
  }));
}

function notice(s: { name: string; reason?: string }) {
  const text = `"${s.name}" eklentisi: ${s.reason ?? ''}`;
  for (const old of $('notices').children) if ((old as HTMLElement).dataset.text === text) old.remove(); // the same news once
  const d = document.createElement('div');
  d.dataset.text = text;
  const close = document.createElement('button'); close.className = 'close'; close.textContent = '×'; close.setAttribute('aria-label', 'Kapat');
  close.onclick = () => d.remove();
  d.append(text);
  // Installed through a proposal: it can be undone from right here.
  const i = [...installs].reverse().find(i => i.exts.some(e => e.name === s.name));
  if (i) {
    const b = document.createElement('button'); b.textContent = 'Geri al';
    b.onclick = () => ws?.send(JSON.stringify({ t: 'proposal', id: i.id, action: 'loss' }));
    d.append(' ', b);
  }
  d.append(close);
  $('notices').append(d);
}

// Proposals: extensions an agent wrote, waiting for the GM. Shown in plain words, since the GM
// decides without reading code: what the agent checked, and what changed on its test tables.
interface Change { ext: string; coll: string; id: string; before?: unknown; after?: unknown; visibleTo?: 'all' | string[] }
type ScenarioResult = { ext: string; name: string; ok: boolean; error?: string; changes: Change[]; users: Record<string, string> };
interface Proposal { id: string; exts: { name: string; version: string; replaces?: string }[]; results: ScenarioResult[] }

/** A titled list of scenario results: "✓ sentence", the reason if it failed, and what changed. */
function results(title: string, list: ScenarioResult[]) {
  const bad = list.filter(r => !r.ok).length;
  const t = document.createElement('div');
  t.textContent = `${title} (${list.length - bad}/${list.length} tuttu):`;
  if (bad) t.className = 'bad';
  const rs = document.createElement('ul');
  for (const r of list) {
    const item = li(rs, `${r.ok ? '✓' : '✗'} ${r.name}`);
    if (!r.ok) { item.className = 'bad'; li(item.appendChild(document.createElement('ul')), r.error ?? ''); }
    if (r.changes.length) {
      const d = document.createElement('details'), s = document.createElement('summary');
      s.textContent = `masada değişenler (${r.changes.length})`; d.append(s);
      for (const c of r.changes) { const line = document.createElement('div'); line.className = 'change'; line.textContent = describe(c, r.users); d.append(line); }
      item.append(d);
    }
  }
  return [t, rs];
}

function showProposals(list: Proposal[]) {
  const box = $('proposals');
  box.replaceChildren(...list.map(p => {
    const el = document.createElement('section'); el.className = 'proposal'; el.dataset.id = p.id;
    const h = document.createElement('h3'); h.textContent = 'Yeni özellik önerisi'; el.append(h);
    const exts = document.createElement('ul');
    for (const e of p.exts) li(exts, `${e.name} ${e.version}: ${e.replaces ? `şu an kurulu olan ${e.replaces} sürümünün yerine geçer` : 'yeni'}`);
    const bad = p.results.filter(r => !r.ok).length;
    const own = p.results.filter(r => p.exts.some(e => e.name === r.ext)), deps = p.results.filter(r => !own.includes(r));
    const depNames = [...new Set(deps.map(r => r.ext))];
    const actions = document.createElement('div'); actions.className = 'actions';
    const yes = document.createElement('button'); yes.textContent = 'Kur';
    const no = document.createElement('button'); no.textContent = 'Reddet';
    const warn = document.createElement('small'); warn.textContent = 'Eklentiler tam yetkiyle çalışır; sadece güvendiğin kaynaktan geleni kur.';
    yes.onclick = () => {
      if (bad && !confirm('Bazı durumlar tutmadı. Yine de kurulsun mu?')) return;
      yes.disabled = no.disabled = true;
      ws?.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'approve' }));
    };
    no.onclick = () => ws?.send(JSON.stringify({ t: 'proposal', id: p.id, action: 'reject' }));
    actions.append(yes, no, warn);
    el.append(exts, actions, ...results('Ajanın denediği durumlar', own), ...(deps.length ? results(`Buna bağlı, kurulu eklentilerin durumları (${depNames.join(', ')}): bu değişiklikten sonra hâlâ tutuyorlar mı`, deps) : []));
    return el;
  }));
}

// Fused builds: a faster build of the whole table an agent made. The GM sees what was measured and checked,
// knows hidden information is then theirs to vouch for, and can go back to the standard build at any time.
interface BuildMeta { id: string; at: number; exts: Ext[]; check: { scenarios: number; failed: number; e2e: boolean }; bench: { label: string; unit: string; standard: number; fused: number; change: number; noise: boolean }[]; status: 'pending' | 'approved' | 'failed'; reason?: string }
function showFusions(f: { list: BuildMeta[]; fused: string | null }) {
  const box = $('fusions');
  const items: HTMLElement[] = [];
  if (f.fused) {
    const bar = document.createElement('div'); bar.className = 'fused';
    const back = document.createElement('button'); back.textContent = 'Standart sürüme dön';
    back.onclick = () => { if (confirm('Masa standart sürümle yeniden başlasın mı? Oyuncular birkaç saniye içinde kendiliğinden yeniden bağlanır; masada hiçbir şey kaybolmaz.')) ws?.send(JSON.stringify({ t: 'fusion', action: 'standard' })); };
    bar.append('Masa hızlandırılmış bir sürümle çalışıyor. Bu sürümde gizli bilgilerin korunması senin sorumluluğunda. ', back);
    items.push(bar);
  }
  const num = (v: number, unit: string) => `${unit === 'adet' || v >= 10 ? v.toFixed(0) : v < 1 ? v.toFixed(2) : v.toFixed(1)} ${unit}`;
  for (const b of f.list) {
    if (b.id === f.fused) continue;
    const el = document.createElement('section'); el.className = 'proposal'; el.dataset.fusion = b.id;
    const h = document.createElement('h3');
    h.textContent = b.status === 'pending' ? 'Hızlandırılmış sürüm önerisi' : b.status === 'failed' ? 'Hızlandırılmış sürüm durdu' : 'Hızlandırılmış sürüm (önceden kullanıldı)';
    el.append(h);
    if (b.reason) { const r = document.createElement('div'); r.className = 'bad'; r.textContent = `${b.reason}. Masa standart sürümle çalışıyor.`; el.append(r); }
    const what = document.createElement('div');
    what.textContent = `Bir ajan masanın çekirdeğini ve şu eklentileri tek bir sürümde birleştirdi: ${b.exts.map(e => `${e.name} ${e.version}`).join(', ')}.`;
    const checked = document.createElement('div');
    const ok = b.check.failed === 0 && b.check.e2e;
    checked.className = ok ? '' : 'bad';
    checked.textContent = `Denetim: eklentilerin ${b.check.scenarios - b.check.failed}/${b.check.scenarios} durumu bu sürümde de tuttu; uçtan uca deneme (gizli bilgi, yeniden başlatma, kurulum ve geri alma, standart sürüme dönüş) ${b.check.e2e ? 'geçti' : 'GEÇMEDİ'}.`;
    const table = document.createElement('table');
    table.innerHTML = '<tr><th>Ölçüm</th><th>standart</th><th>bu sürüm</th><th></th></tr>';
    for (const r of b.bench) {
      const tr = document.createElement('tr');
      const diff = r.noise ? 'fark yok' : `%${Math.abs(Math.round(r.change * 100))} ${r.change < 0 ? 'daha hızlı' : 'daha yavaş'}`;
      for (const [i, t] of [r.label, num(r.standard, r.unit), num(r.fused, r.unit), diff].entries()) {
        const td = document.createElement('td'); td.textContent = t;
        if (i === 3 && !r.noise) td.className = r.change < 0 ? 'faster' : 'bad';
        tr.append(td);
      }
      table.append(tr);
    }
    const actions = document.createElement('div'); actions.className = 'actions';
    const run = document.createElement('button'); run.textContent = b.status === 'pending' ? 'Bu sürümle çalıştır' : 'Yeniden bu sürümle çalıştır';
    const no = document.createElement('button'); no.textContent = b.status === 'pending' ? 'Reddet' : 'Sil';
    const warn = document.createElement('small');
    warn.textContent = 'Bu sürüm çekirdeği de değiştirir: gizli bilgilerin oyunculara gitmemesini artık standart sürüm değil, bu sürüm sağlar ve bundan sen sorumlusun. İstediğin an standart sürüme dönebilirsin.';
    run.onclick = () => {
      if (!ok && !confirm('Denetimde sorun var. Yine de çalıştırılsın mı?')) return;
      if (!confirm('Masa bu sürümle yeniden başlasın mı? Oyuncular birkaç saniye içinde kendiliğinden yeniden bağlanır.')) return;
      run.disabled = no.disabled = true;
      ws?.send(JSON.stringify({ t: 'fusion', action: 'approve', id: b.id }));
    };
    no.onclick = () => ws?.send(JSON.stringify({ t: 'fusion', action: 'reject', id: b.id }));
    // Checked against an older Theseus: only a new check (a new proposal) can make it runnable again.
    if (/güncellendi|değişti/.test(b.reason ?? '')) actions.append(no); else actions.append(run, no, warn);
    el.append(what, checked, table, actions);
    items.push(el);
  }
  box.replaceChildren(...items);
}

// Installs the GM approved, newest last; each can be rolled back, after seeing what would be lost.
type Ext = { name: string; version: string };
let installs: { id: string; at: number; exts: Ext[] }[] = [];
function showInstalls(list: { id: string; at: number; exts: Ext[] }[]) {
  installs = list;
  const box = $('installs');
  if (!list.length) { box.replaceChildren(); return; }
  // Folded away: it is for undoing, not for every moment of play.
  const fold = document.createElement('details'), title = document.createElement('summary');
  title.textContent = `Ajanla kurulanlar (${list.reduce((n, i) => n + i.exts.length, 0)})`;
  fold.open = box.querySelector('details')?.open ?? false;
  box.replaceChildren(fold);
  fold.append(title, ...list.map(i => {
    const el = document.createElement('span'); el.className = 'install';
    const b = document.createElement('button'); b.textContent = 'Geri al';
    b.onclick = () => ws?.send(JSON.stringify({ t: 'proposal', id: i.id, action: 'loss' }));
    el.append(`${i.exts.map(e => `${e.name} ${e.version}`).join(', ')} (${clock(i.at)}) `, b);
    return el;
  }));
}

function confirmRollback(l: { id: string; at: number; total: number; byExt: Record<string, number>; installs: Ext[]; error?: string; note?: string }) {
  if (l.error) return notice({ name: 'geri alma', reason: l.error });
  const lines = [
    ...(l.note ? [l.note, ''] : []),
    `Masa saat ${clock(l.at)}'teki haline, şunlar kurulmadan önceye döner: ${l.installs.map(e => e.name).join(', ')}.`,
    l.total ? `O andan sonra masada yapılan ${l.total} işlem de kaybolur (${Object.entries(l.byExt).map(([e, n]) => `${e}: ${n}`).join(', ')}).` : 'O andan sonra masada başka bir işlem yapılmamış.',
    'Kaybolanlar sunucuda data/undone klasörüne yedeklenir.',
    '', 'Geri alınsın mı?',
  ];
  if (confirm(lines.join('\n'))) ws?.send(JSON.stringify({ t: 'proposal', id: l.id, action: 'rollback', seen: l.total }));
}

// GM: the whole game as one file, to open on another installation (npm run import).
$('export').onclick = async () => {
  const b = $<HTMLButtonElement>('export');
  b.disabled = true;
  try {
    const r = await fetch('/export', { headers: auth() });
    if (!r.ok) { const j = await r.json().catch(() => ({ error: 'dışa aktarılamadı (' + r.status + ')' })); return notice({ name: 'dışa aktarım', reason: j.error }); }
    const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'masa.theseus.json';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob()); a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  } catch (e) { notice({ name: 'dışa aktarım', reason: String(e) }); }
  finally { b.disabled = false; }
};

const clock = (at: number) => new Date(at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

function li(parent: HTMLElement, text: string) { const i = document.createElement('li'); i.textContent = text; parent.append(i); return i; }

/** One state change in words: "eklendi · initiative › turn · herkes görür · name: Goblin, hp: 0". */
function describe(c: Change, names: Record<string, string>) {
  const what = c.after === undefined ? 'silindi' : c.before === undefined ? 'eklendi' : 'değişti';
  const who = c.visibleTo === undefined ? '' : c.visibleTo === 'all' ? ' · herkes görür'
    : ' · sadece GM' + (c.visibleTo.length ? ' ve ' + c.visibleTo.map(id => names[id] ?? id).join(', ') : '') + ' görür';
  const d = c.after ?? c.before;
  const text = d && typeof d === 'object' && !Array.isArray(d)
    ? Object.entries(d).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ')
    : JSON.stringify(d);
  return `${what} · ${c.ext} › ${c.coll}${who} · ${text.length > 200 ? text.slice(0, 199) + '…' : text}`;
}

// Side panels sit in tabs, one in view at a time; on a phone the map is a tab too, and a panel opens over it.
const ORDER = ['chat', 'dice', 'tokens', 'fog'];
const phone = matchMedia('(max-width: 760px)');
let active = '';
function tabOf(ext: string) { return document.querySelector<HTMLButtonElement>(`#tabs button[data-tab="${CSS.escape(ext)}"]`); }
function show(ext: string) {
  if (ext && !panels.has(ext)) return;
  // The map is always in view behind the tabs; a panel with nothing for this user (fog, for a player) has no tab.
  if (panels.get(ext)?.slot === 'main' || tabOf(ext)?.hidden) ext = '';
  active = ext;
  for (const [name, p] of panels) if (p.slot === 'side') p.el.classList.toggle('active', name === ext);
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs button')) b.setAttribute('aria-selected', String(b.dataset.tab === ext));
  const tab = tabOf(ext) ?? document.querySelector<HTMLButtonElement>('#tabs .map-tab');
  tab?.classList.remove('unread');
  tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (ext) document.body.dataset.sheet = ext; else delete document.body.dataset.sheet;
}
/** Keeps the current tab, or picks a visible one when it went away (or there is none yet on a computer). */
function settle() {
  const visible = [...document.querySelectorAll<HTMLButtonElement>('#tabs button[data-tab]:not([hidden])')].map(b => b.dataset.tab!).filter(Boolean);
  // Shown again even when unchanged: a replaced extension's panel and tab are new elements.
  if (active && visible.includes(active)) show(active);
  else show(phone.matches ? '' : visible[0] ?? ''); // on a phone, the map
}
document.querySelector<HTMLButtonElement>('#tabs .map-tab')!.onclick = () => show('');
// On a phone the tab bar scrolls sideways: its right edge fades while more tabs follow.
const tabsBar = $('tabs');
const moreTabs = () => tabsBar.classList.toggle('more', tabsBar.scrollLeft + tabsBar.clientWidth < tabsBar.scrollWidth - 4);
tabsBar.addEventListener('scroll', moreTabs, { passive: true });
new ResizeObserver(moreTabs).observe(tabsBar);
new MutationObserver(moreTabs).observe(tabsBar, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
phone.addEventListener('change', settle);
function markUnread(ext: string) {
  const p = panels.get(ext);
  if (p?.slot === 'side' && ext !== active) tabOf(ext)?.classList.add('unread');
}
// Ids already seen, so an update (a token moved) is not news but a new record (a message) is.
const seenIds = new Set<string>();
function rememberIds() { for (const [e, cs] of Object.entries(state)) for (const [c, rs] of Object.entries(cs)) for (const i of Object.keys(rs)) seenIds.add(e + '\0' + c + '\0' + i); }

function mountPanels(exts: { name: string; v: string; slot: 'main' | 'side'; title?: string }[]) {
  const key = JSON.stringify(exts);
  if (key === uiKey) return;
  uiKey = key;
  // Keep panels whose extension did not change; remount the rest.
  for (const [name, p] of panels) {
    const e = exts.find(e => e.name === name);
    if (e && p.v === e.v && p.slot === e.slot) continue;
    try { p.cleanup?.(); } catch (err) { console.error(err); }
    p.el.remove(); tabOf(name)?.remove(); panels.delete(name);
  }
  rememberIds();
  for (const e of exts) {
    if (panels.has(e.name)) continue;
    const el = document.createElement('section');
    el.className = 'panel ' + e.slot; el.dataset.ext = e.name;
    if (e.slot === 'main') $('main').append(el);
    else {
      $('panels').append(el);
      const tab = document.createElement('button');
      tab.setAttribute('role', 'tab'); tab.dataset.tab = e.name; tab.textContent = e.title ?? e.name;
      tab.onclick = () => show(phone.matches && active === e.name ? '' : e.name);
      const rank = (n: string) => { const i = ORDER.indexOf(n); return i < 0 ? ORDER.length : i; };
      const after = [...document.querySelectorAll<HTMLButtonElement>('#tabs button[data-tab]')].find(b => b.dataset.tab && rank(b.dataset.tab) > rank(e.name));
      $('tabs').insertBefore(tab, after ?? null);
      // A panel that hides itself (the fog tools, for players) takes its tab with it.
      new MutationObserver(() => { tab.hidden = el.style.display === 'none' || el.hidden; settle(); }).observe(el, { attributes: true, attributeFilter: ['style', 'hidden'] });
    }
    let ready!: (api: unknown) => void;
    const apiPromise = new Promise<unknown>(r => (ready = r));
    const panel: Panel = { el, v: e.v, slot: e.slot, listeners: [], ready, apiPromise };
    panels.set(e.name, panel);
    const table = {
      get me() { return me; },
      get users() { return users; },
      onState(cb: (state: any, me: User) => void) { panel.listeners.push(cb); if (me) cb(state[e.name] ?? {}, me); },
      command: (name: string, args?: unknown) => command(e.name, name, args),
      /** Another extension's UI api, once it has mounted. */
      use: (name: string) => panels.get(name)?.apiPromise ?? Promise.reject(new Error(`"${name}" eklentisi yok`)),
      /** Fetch an image you are allowed to see, as a Blob. */
      asset: async (hash: string) => { const r = await fetch('/asset/' + hash, { headers: auth() }); if (!r.ok) throw new Error('asset ' + r.status); return r.blob(); },
      /** GM only: store an image, get its hash. */
      upload: async (file: Blob) => {
        const r = await fetch('/asset', { method: 'POST', headers: auth(), body: file });
        const j = await r.json().catch(() => ({ error: 'yükleme başarısız (' + r.status + ')' }));
        if (j.error) throw new Error(j.error);
        return j.hash as string;
      },
    };
    import(`/ext/${e.name}.js?v=${encodeURIComponent(e.v)}`)
      .then(mod => {
        if (panels.get(e.name) !== panel) return;
        const out = mod.default(el, table);
        if (typeof out === 'function') panel.cleanup = out;
        else if (out) { panel.cleanup = out.cleanup; panel.api = out.api; }
        panel.ready(panel.api);
      })
      .catch(err => { console.error(err); el.textContent = `"${e.name}" arayüzü yüklenemedi: ${err}`; });
  }
  settle();
}

function postState(ext: string) {
  const p = panels.get(ext);
  if (!p || !me) return;
  for (const cb of p.listeners) try { cb(state[ext] ?? {}, me); } catch (e) { console.error(`"${ext}" arayüzünde hata`, e); }
}

function command(ext: string, name: string, args: unknown): Promise<Result> {
  if (!ws || ws.readyState !== WebSocket.OPEN || !me) return Promise.resolve({ ok: false, error: 'bağlantı yok' });
  const cid = nextCid++;
  ws.send(JSON.stringify({ t: 'cmd', cid, ext, name: String(name), args }));
  return new Promise(res => pending.set(cid, res));
}

// The server pings every 15 s; silence means the connection died without a close event.
// A phone waking up: its socket may look open but be dead. Reconnect at once if we have been quiet.
document.addEventListener('visibilitychange', () => {
  const s = ws;
  if (document.visibilityState === 'visible' && s?.readyState === WebSocket.OPEN && Date.now() - lastMsg > 16000) { s.onclose = null; s.close(); dropped(s); retries = 0; }
});
setInterval(() => {
  const s = ws;
  if (s?.readyState === WebSocket.OPEN && Date.now() - lastMsg > 40000) { s.onclose = null; s.close(); dropped(s); }
}, 5000);

// For tests and debugging: the current projection.
// show(name): bring an extension's panel into view (checks look at each panel this way).
(window as any).theseus = { get state() { return state; }, get me() { return me; }, use: (name: string) => panels.get(name)?.apiPromise, show };

connect();
