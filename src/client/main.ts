// Browser client: keeps the projection it is sent, reconnects on its own, and hosts each
// extension's UI in a sandboxed iframe that can only talk to this page.
import type { ClientOp, Projection, User } from '../core/types.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hash = new URLSearchParams(location.hash.slice(1));
const gmKey = hash.get('gm'), joinKey = hash.get('join');
const TOKEN = 'alice-vtt:token';

let ws: WebSocket | undefined, me: User | undefined, state: Projection = {}, retries = 0, lastMsg = Date.now();
let uiKey = '';
const frames = new Map<string, HTMLIFrameElement>(); // ext -> iframe
const pending = new Map<number, { frame: HTMLIFrameElement; cid: unknown }>();
let nextCid = 1;

// Runs inside every extension iframe before the extension's own HTML.
const BRIDGE = `(() => {
  let cb = null, last = null, cid = 0; const waits = new Map();
  window.table = {
    onState(f) { cb = f; if (last) f(last.state, last.me); },
    command(name, args) { return new Promise(res => { const id = ++cid; waits.set(id, res); parent.postMessage({ t: 'cmd', cid: id, name, args }, '*'); }); },
  };
  addEventListener('message', e => {
    if (e.source !== parent) return;
    const m = e.data;
    if (m.t === 'state') { last = m; if (cb) cb(m.state, m.me); }
    else if (m.t === 'ack') { const r = waits.get(m.cid); waits.delete(m.cid); if (r) r(m.ok ? { ok: true } : { ok: false, error: m.error }); }
  });
  parent.postMessage({ t: 'ready' }, '*');
})();`;
// The iframe's own policy: no network of any kind. With sandbox (opaque origin) and the host
// page's frame-src 'none', this is the three-layer setup measured in spikes/sandbox/RESULTS.md.
const IFRAME_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:";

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
  for (const [cid, p] of pending) { ack(p, { ok: false, error: 'bağlantı koptu; komutun sonucu bilinmiyor' }); pending.delete(cid); }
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
    for (const s of m.statuses ?? []) if (s.status === 'stopped') notice(s);
    mountPanels(m.exts);
    for (const ext of frames.keys()) postState(ext);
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
  if (m.t === 'ack') { const p = pending.get(m.cid); if (p) { pending.delete(m.cid); ack(p, m); } return; }
  if (m.t === 'ext-status' && m.status === 'stopped') notice(m);
  if (m.t === 'exts') { mountPanels(m.exts); return; }
}

function notice(s: { name: string; reason?: string }) {
  const d = document.createElement('div');
  d.textContent = `"${s.name}" eklentisi durduruldu: ${s.reason ?? ''}`;
  $('notices').append(d);
}

function mountPanels(exts: { name: string; version: string; ui: string }[]) {
  const key = JSON.stringify(exts.map(e => [e.name, e.version]));
  if (key === uiKey) return;
  uiKey = key;
  frames.clear();
  const panels = $('panels');
  panels.replaceChildren();
  for (const e of exts) {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.title = e.name;
    f.srcdoc = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${IFRAME_CSP}"><script>${BRIDGE}</script>${e.ui}`;
    frames.set(e.name, f);
    panels.append(f);
  }
}

function postState(ext: string) {
  frames.get(ext)?.contentWindow?.postMessage({ t: 'state', me, state: state[ext] ?? {} }, '*');
}

function ack(p: { frame: HTMLIFrameElement; cid: unknown }, r: { ok: boolean; error?: string }) {
  p.frame.contentWindow?.postMessage({ t: 'ack', cid: p.cid, ok: r.ok, error: r.error }, '*');
}

addEventListener('message', e => {
  const entry = [...frames].find(([, f]) => f.contentWindow === e.source);
  if (!entry) return;
  const [ext, frame] = entry, m = e.data;
  if (m?.t === 'ready') return postState(ext);
  if (m?.t !== 'cmd') return;
  if (!ws || ws.readyState !== WebSocket.OPEN || !me) return ack({ frame, cid: m.cid }, { ok: false, error: 'bağlantı yok' });
  const cid = nextCid++;
  pending.set(cid, { frame, cid: m.cid });
  ws.send(JSON.stringify({ t: 'cmd', cid, ext, name: String(m.name), args: m.args }));
});

// The server pings every 15 s; silence means the connection died without a close event.
setInterval(() => {
  const s = ws;
  if (s?.readyState === WebSocket.OPEN && Date.now() - lastMsg > 40000) { s.onclose = null; s.close(); dropped(s); }
}, 5000);

connect();
