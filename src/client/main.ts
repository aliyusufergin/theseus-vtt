// Browser client: keeps the projection it is sent, reconnects on its own, and mounts each
// extension's UI module into its own panel.
import type { ClientOp, Projection, User } from '../core/types.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hash = new URLSearchParams(location.hash.slice(1));
const gmKey = hash.get('gm'), joinKey = hash.get('join');
const TOKEN = 'alice-vtt:token';

let ws: WebSocket | undefined, me: User | undefined, state: Projection = {}, retries = 0, lastMsg = Date.now();
let uiKey = '', nextCid = 1;
type Result = { ok: boolean; error?: string };
const pending = new Map<number, (r: Result) => void>();

/** What an extension's UI module gets: `export default function mount(el, table) { … }`, optionally returning a cleanup. */
interface Panel { el: HTMLElement; listeners: ((state: unknown, me: User) => void)[]; cleanup?: () => void }
const panels = new Map<string, Panel>(); // ext -> panel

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
    if (!gmKey && localStorage.getItem(TOKEN)) { localStorage.removeItem(TOKEN); askName(sock); }
    else showError('Link geçersiz.');
    return;
  }
  if (m.t === 'welcome') {
    retries = 0; me = m.me; state = m.state;
    if (m.token) localStorage.setItem(TOKEN, m.token);
    $('join').hidden = true; $('error').hidden = true;
    $('me').textContent = `${me!.name} (${me!.role === 'gm' ? 'GM' : 'oyuncu'})`;
    setConn(true, 'bağlı');
    if (m.links) $('links').textContent = 'Oyuncu linki: ' + location.origin + location.pathname + m.links.join;
    for (const s of m.statuses ?? []) if (s.status !== 'running') notice(s);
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
    return;
  }
  if (m.t === 'ack') { const p = pending.get(m.cid); if (p) { pending.delete(m.cid); p(m.ok ? { ok: true } : { ok: false, error: m.error }); } return; }
  if (m.t === 'ext-status' && m.status !== 'running') return notice(m);
  if (m.t === 'exts') return mountPanels(m.exts);
}

function notice(s: { name: string; reason?: string }) {
  const d = document.createElement('div');
  d.textContent = `"${s.name}" eklentisi: ${s.reason ?? ''}`;
  $('notices').append(d);
}

function mountPanels(exts: { name: string; v: string }[]) {
  const key = JSON.stringify(exts);
  if (key === uiKey) return;
  uiKey = key;
  for (const p of panels.values()) try { p.cleanup?.(); } catch (e) { console.error(e); }
  panels.clear();
  const root = $('panels');
  root.replaceChildren();
  for (const e of exts) {
    const el = document.createElement('section');
    el.className = 'panel'; el.dataset.ext = e.name;
    root.append(el);
    const panel: Panel = { el, listeners: [] };
    panels.set(e.name, panel);
    const table = {
      get me() { return me; },
      onState(cb: (state: unknown, me: User) => void) { panel.listeners.push(cb); if (me) cb(state[e.name] ?? {}, me); },
      command: (name: string, args?: unknown) => command(e.name, name, args),
    };
    import(`/ext/${e.name}.js?v=${encodeURIComponent(e.v)}`)
      .then(mod => { if (panels.get(e.name) === panel) panel.cleanup = mod.default(el, table) ?? undefined; })
      .catch(err => { el.textContent = `"${e.name}" arayüzü yüklenemedi: ${err}`; });
  }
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
setInterval(() => {
  const s = ws;
  if (s?.readyState === WebSocket.OPEN && Date.now() - lastMsg > 40000) { s.onclose = null; s.close(); dropped(s); }
}, 5000);

connect();
