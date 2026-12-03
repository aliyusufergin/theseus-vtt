// HTTP + WebSocket front of one table. Every message to a client goes through the
// visibility projection; nothing else writes to a socket.
import { createServer, type Server } from 'node:http';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Table, type TableOptions } from '../core/table.ts';
import { Store, writeAtomic } from '../core/store.ts';
import type { ClientOp, Projection, User } from '../core/types.ts';
import { Assets, MAX_ASSET_BYTES } from '../core/assets.ts';
import { Identity } from './identity.ts';
import { readExtensions } from './extensions.ts';
import { Proposals } from './proposals.ts';
import { exportTable } from './transfer.ts';
import { BACKGROUND, backgroundRecords, Controlled } from '../core/testing.ts';
import { Fusions, MAX_BUILD_BYTES } from './fusion.ts';

const MAX_PROPOSAL_BYTES = 20 * 1024 * 1024;

/** proposalMs: how long a proposal's scenarios may run on the server (tests shorten it). */
/** existing: serve this table as it is (the fake table, for looking at extensions' UI) instead of loading one from dataDir. */
/**
 * test: a table for checks (the fusion check drives another build of this server through it): dice, clock,
 * ids and player ids under control, background records, and GM-only /test endpoints. Never for a real game.
 */
/**
 * fused: this server is a fused build the table was switched to (its id); the GM sees it and a button back.
 * onFusion: the GM chose a fused build; whoever opened the table restarts it on that build.
 * onStandard: (fused builds) the GM asked for the standard build back; whoever opened the table restarts it.
 */
export interface ServerOptions {
  port: number; host?: string; dataDir: string; extDir: string; clientDir: string; table?: TableOptions; proposalMs?: number; existing?: Table; test?: boolean;
  fused?: string; onFusion?: (id: string) => void; onStandard?: () => void;
  /** The GM chose how players reach the table from the internet (the invite dialog); whoever opened the table opens or closes the tunnel. */
  onTunnel?: (kind: 'off' | 'quick' | 'tailscale') => void;
}

/** The internet tunnel as the GM's screen shows it (set by whoever opened the table). */
export interface TunnelInfo { kind?: 'quick' | 'tailscale'; on: boolean; url?: string; need?: { text: string; url?: string } }

const HEADERS = {
  'content-security-policy': "object-src 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

export async function startServer(o: ServerOptions) {
  const assets = new Assets(o.dataDir);
  const control = o.test ? new Controlled() : undefined;
  let table: Table;
  if (o.existing) table = o.existing;
  else {
    const store = new Store(o.dataDir);
    Proposals.recover(o.dataDir, store); // a rollback cut short by a crash is finished first
    table = new Table(store, { ...o.table, assets, ...control?.options() });
  }
  const ids = new Identity(o.dataDir, { sequential: o.test });
  // Built-in extensions from the folder; ones the GM approved later (data/extensions) replace them by name.
  const extensions = async () => {
    const approved = Proposals.installed(o.dataDir);
    const replaced = new Set(approved.map(r => r.ok ? r.source.manifest.name : r.folder));
    return [...(await readExtensions(o.extDir)).filter(r => !replaced.has(r.ok ? r.source.manifest.name : r.folder)), ...approved];
  };
  if (!o.existing) for (const r of await extensions()) r.ok ? await table.install(r.source) : table.fail(r.folder, '?', r.error);
  if (control) table.state.exts[BACKGROUND] = backgroundRecords();
  const proposals = new Proposals(o.dataDir, table, extensions, o.proposalMs);
  const fusions = new Fusions(o.dataDir);
  const standardId = Fusions.standardId(join(o.clientDir, '..', 'server', 'main.js'));
  const fusionInfo = () => ({ list: fusions.list(), fused: o.fused ?? null });

  // Per connection: who it is, and which records it currently holds (ext NUL coll NUL id).
  const conns = new Map<WebSocket, { user: User; seen: Set<string> }>();
  const send = (ws: WebSocket, m: unknown) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };
  const key = (ext: string, coll: string, id: string) => `${ext}\0${coll}\0${id}`;
  const keysOf = (p: Projection) => new Set(Object.entries(p).flatMap(([e, cs]) => Object.entries(cs).flatMap(([c, rs]) => Object.keys(rs).map(i => key(e, c, i)))));

  table.onCommit = c => {
    for (const [ws, conn] of conns) {
      const out: ClientOp[] = [];
      if (c.refilter) {
        // Visibility rules changed: recompute everything this user may hold, send the difference.
        const p = table.projection(conn.user), now = keysOf(p);
        const changed = new Set(c.ops.map(o => key(c.ext, o.coll, o.id)));
        for (const [e, cs] of Object.entries(p)) for (const [cl, rs] of Object.entries(cs)) for (const [i, data] of Object.entries(rs))
          if (!conn.seen.has(key(e, cl, i)) || changed.has(key(e, cl, i))) out.push({ op: 'put', ext: e, coll: cl, id: i, data });
        for (const k of conn.seen) if (!now.has(k)) { const [e, cl, i] = k.split('\0'); out.push({ op: 'del', ext: e, coll: cl, id: i }); }
        conn.seen = now;
      } else {
        for (const op of c.ops) {
          const k = key(c.ext, op.coll, op.id), rec = table.state.exts[c.ext]?.[op.coll]?.[op.id];
          if (rec && table.visible(conn.user, c.ext, op.coll, op.id, rec)) { out.push({ op: 'put', ext: c.ext, coll: op.coll, id: op.id, data: rec.data }); conn.seen.add(k); }
          else if (conn.seen.delete(k)) out.push({ op: 'del', ext: c.ext, coll: op.coll, id: op.id });
        }
      }
      if (out.length) send(ws, { t: 'delta', ops: out });
    }
  };
  table.onStatus = s => { for (const [ws, c] of conns) if (c.user.role === 'gm') send(ws, { t: 'ext-status', ...s }); };
  const uiList = () => table.uis().map(u => ({ name: u.name, v: u.v, slot: u.slot, title: u.title }));
  table.onUiChange = () => { for (const ws of conns.keys()) send(ws, { t: 'exts', exts: uiList() }); };
  const fusionsChanged = () => { for (const [ws, c] of conns) if (c.user.role === 'gm') send(ws, { t: 'fusions', ...fusionInfo() }); };
  proposals.onChange = () => { for (const [ws, c] of conns) if (c.user.role === 'gm') send(ws, { t: 'proposals', list: proposals.list(), installs: proposals.installs() }); };
  // A rollback replaced the whole state: every client starts over from a fresh view.
  table.onReset = () => { for (const [ws, c] of conns) welcomeNow(ws, c.user); }; // already between commands
  // Addresses players can reach this table at (set by whoever opened it: LAN, tunnel); the GM's screen lists them.
  let playerBases: string[] = [], tunnel: TunnelInfo = { on: false };
  const links = () => ({ join: '#join=' + ids.joinKey, bases: playerBases, tunnel: { ...tunnel, can: !!o.onTunnel } });
  /** Who is connected right now, so everyone sees who is at the table. */
  const online = () => [...new Set([...conns.values()].map(c => c.user.id))];
  const presence = () => { for (const ws of conns.keys()) send(ws, { t: 'users', users: ids.users(), online: online() }); };
  /** A new connection is welcomed between commands (see Table.atRest), then hears every change after. */
  const welcome = (ws: WebSocket, user: User, token?: string) => table.atRest(() => {
    if (ws.readyState !== ws.OPEN) return;
    welcomeNow(ws, user, token); presence();
  });
  const welcomeNow = (ws: WebSocket, user: User, token?: string) => {
    const state = table.projection(user);
    conns.set(ws, { user, seen: keysOf(state) });
    send(ws, {
      t: 'welcome', me: user, token, state, exts: uiList(), users: ids.users(), online: online(),
      ...(user.role === 'gm' ? { statuses: [...table.statuses(), ...table.notices()], links: links(), proposals: proposals.list(), installs: proposals.installs(), fusions: fusionInfo() } : {}),
    });
  };

  const files: Record<string, [string, string]> = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/client.js': ['client.js', 'text/javascript; charset=utf-8'],
    '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
    '/offline.html': ['offline.html', 'text/html; charset=utf-8'],
    '/icon.svg': ['icon.svg', 'image/svg+xml'],
    '/icon-192.png': ['icon-192.png', 'image/png'],
    '/icon-512.png': ['icon-512.png', 'image/png'],
    '/icon-maskable.png': ['icon-maskable.png', 'image/png'],
    '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
  };
  /**
   * The installed app opens at start_url. A phone's home-screen app may not share the browser's storage
   * (iOS), so a player's manifest starts at the player link: they type their name and get their identity back.
   * Only the real join key is echoed; the GM key never goes into a manifest.
   */
  const manifest = (join: string | null) => JSON.stringify({
    name: 'Theseus', short_name: 'Theseus', description: 'Sanal masa',
    start_url: join === ids.joinKey ? '/#join=' + join : '/', scope: '/', id: '/',
    display: 'standalone', background_color: '#1b2433', theme_color: '#1b2433',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  });
  const userOf = (req: { headers: Record<string, any> }) => {
    const k = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
    return ids.byGmKey(k) ?? ids.byToken(k);
  };

  const http: Server = createServer((req, res) => {
    let path: string, url: URL;
    try { url = new URL(req.url ?? '/', 'http://x'); path = url.pathname; } catch { res.writeHead(400).end(); return; }
    if (path === '/manifest.webmanifest' && req.method === 'GET') {
      res.writeHead(200, { ...HEADERS, 'content-type': 'application/manifest+json' }).end(manifest(url.searchParams.get('join')));
      return;
    }
    if (path === '/asset' && req.method === 'POST') {
      const user = userOf(req);
      if (user?.role !== 'gm') { res.writeHead(403).end(); return; }
      const chunks: Buffer[] = []; let size = 0;
      req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_ASSET_BYTES) { res.writeHead(413).end(); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (res.headersSent) return;
        const r = assets.put(Buffer.concat(chunks));
        res.writeHead('error' in r ? 400 : 200, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(r));
      });
      return;
    }
    if (path === '/proposals' && req.method === 'POST') {
      // From the command line an agent runs: GM key required, since an approved extension runs with full rights.
      if (userOf(req)?.role !== 'gm') { res.writeHead(403).end(); return; }
      const chunks: Buffer[] = []; let size = 0;
      req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_PROPOSAL_BYTES) { res.writeHead(413).end(); req.destroy(); } else chunks.push(c); });
      req.on('end', async () => {
        if (res.headersSent) return;
        let r: unknown;
        try { r = await proposals.create(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch (e) { r = { error: String((e as Error)?.message ?? e) }; }
        res.writeHead(r && typeof r === 'object' && 'error' in r ? 400 : 200, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(r));
      });
      return;
    }
    if (path === '/fusion' && req.method === 'POST') {
      // A fused build from an agent (npm run fuse -- propose): GM key required, it would run with full rights.
      if (userOf(req)?.role !== 'gm') { res.writeHead(403).end(); return; }
      const chunks: Buffer[] = []; let size = 0;
      req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_BUILD_BYTES) { res.writeHead(413).end(); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (res.headersSent) return;
        let r: { id: string } | { error: string };
        if (o.fused) r = { error: 'Masa şu an hızlandırılmış bir sürümle çalışıyor; yeni sürüm önermeden önce GM standart sürüme dönmeli' };
        else { try { r = fusions.create(JSON.parse(Buffer.concat(chunks).toString('utf8')), standardId); } catch (e) { r = { error: String((e as Error).message) }; } }
        if ('id' in r) fusionsChanged();
        res.writeHead('error' in r ? 400 : 200, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(r));
      });
      return;
    }
    if (path === '/export' && req.method === 'GET') {
      // The whole game, hidden information included: GM only.
      if (userOf(req)?.role !== 'gm') { res.writeHead(403).end(); return; }
      exportTable(table, assets, ids).then(r => {
        if ('error' in r) { res.writeHead(409, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(r)); return; }
        const name = `masa-${new Date(r.at).toISOString().slice(0, 16).replace(/[-:T]/g, '')}.theseus.json`;
        res.writeHead(200, { ...HEADERS, 'content-type': 'application/json', 'content-disposition': `attachment; filename="${name}"` }).end(JSON.stringify(r));
      }, e => { res.writeHead(500, HEADERS).end(String(e?.message ?? e)); });
      return;
    }
    if (control && path.startsWith('/test')) {
      // Checks only: move the clock, queue dice, read the whole state as the server holds it.
      if (userOf(req)?.role !== 'gm') { res.writeHead(403).end(); return; }
      const json = (v: unknown) => res.writeHead(200, { ...HEADERS, 'content-type': 'application/json' }).end(JSON.stringify(v));
      if (path === '/test/state' && req.method === 'GET') return json({ exts: Object.fromEntries(Object.entries(table.state.exts).filter(([e]) => e !== BACKGROUND)), statuses: [...table.statuses(), ...table.notices()] });
      if (path === '/test' && req.method === 'POST') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          let m: any; try { m = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { res.writeHead(400).end(); return; }
          if (Array.isArray(m.dice)) control.dice(...m.dice.map(Number));
          if (typeof m.wait === 'number') control.wait(m.wait);
          json({ ok: true });
        });
        return;
      }
      res.writeHead(404).end(); return;
    }
    const asset = /^\/asset\/([0-9a-f]{64})$/.exec(path);
    if (asset && req.method === 'GET') {
      const user = userOf(req);
      if (!user) { res.writeHead(403).end(); return; }
      void table.atRest(() => table.seesAsset(user, asset[1])).then(ok => {
        const a = ok ? assets.get(asset[1]) : undefined;
        if (!a) { res.writeHead(404).end(); return; }
        res.writeHead(200, { ...HEADERS, 'content-type': a.type, 'cache-control': 'private, max-age=31536000, immutable' }).end(a.buf);
      }, () => { if (!res.headersSent) res.writeHead(500).end(); });
      return;
    }
    const ui = /^\/ext\/([A-Za-z0-9_-]+)\.js$/.exec(path);
    if (ui && req.method === 'GET') {
      const u = table.uis().find(u => u.name === ui[1]);
      if (!u) { res.writeHead(404).end(); return; }
      res.writeHead(200, { ...HEADERS, 'content-type': 'text/javascript; charset=utf-8' }).end(u.ui);
      return;
    }
    const f = files[path];
    if (!f || req.method !== 'GET') { res.writeHead(404).end(); return; }
    res.writeHead(200, { ...HEADERS, 'content-type': f[1] }).end(readFileSync(join(o.clientDir, f[0])));
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 64 * 1024 });
  // It repeats the HTTP server's errors; a taken port is handled where the server starts listening.
  wss.on('error', e => { if (http.listening) console.error('websocket server:', e.message); });
  wss.on('connection', ws => {
    // A misbehaving client (oversized frame, protocol error) must only lose its own connection.
    ws.on('error', () => ws.terminate());
    (ws as any).alive = true;
    ws.on('pong', () => { (ws as any).alive = true; });
    let inFlight = 0;
    // Commands per connection: bursts of 20, about 10 per second sustained.
    let bucket = 20, last = Date.now();
    // Messages after a hello wait for its welcome (which waits for the table to be between commands), so they keep their order.
    let welcomed: Promise<unknown> | undefined;
    const handle = (raw: unknown) => { try { onMessage(raw); } catch (e) { console.error('message handling failed:', e); ws.terminate(); } };
    ws.on('message', raw => { if (welcomed) welcomed = welcomed.then(() => handle(raw)); else handle(raw); });
    const onMessage = (raw: unknown) => {
      let m: any;
      try { m = JSON.parse(String(raw)); } catch { ws.close(1003, 'bad json'); return; }
      if (!m || typeof m !== 'object') { ws.close(1003, 'bad message'); return; }
      const user = conns.get(ws)?.user;
      if (!user) {
        if (m.t === 'hello') {
          const u = ids.byGmKey(m.gmKey) ?? ids.byToken(m.token);
          if (!u) return send(ws, { t: 'denied' });
          welcomed = welcome(ws, u).catch(e => console.error(e));
          return;
        }
        if (m.t === 'join') {
          // Rejoining under one's own name returns the old identity, but never while it is connected.
          const online = new Set([...conns.values()].map(c => c.user.id));
          const j = ids.join(m.joinKey, m.name, online);
          if (!j) return send(ws, { t: 'denied' });
          if ('error' in j) return send(ws, { t: 'join-error', error: j.error });
          welcomed = welcome(ws, j.user, j.token).catch(e => console.error(e));
          return;
        }
        if (m.t === 'cmd') send(ws, { t: 'ack', cid: m.cid, ok: false, error: 'henüz masaya katılmadın' });
        return;
      }
      // Everything sent to this connection before now has been sent: a check waits on it after a command.
      if (m.t === 'sync') return send(ws, { t: 'sync', n: m.n });
      if (m.t === 'tunnel' && user.role === 'gm') {
        if (!['off', 'quick', 'tailscale'].includes(m.kind)) return;
        if (!o.onTunnel) return send(ws, { t: 'proposal-result', ok: false, error: 'Bu masa internete buradan açılamıyor (masayı npm start ya da uygulama açmalı)' });
        o.onTunnel(m.kind);
        return;
      }
      if (m.t === 'fusion' && user.role === 'gm') {
        const id = String(m.id ?? '');
        if (m.action === 'standard') { if (o.fused) o.onStandard?.(); return; }
        if (m.action === 'reject') { fusions.reject(id); return fusionsChanged(); }
        if (m.action === 'approve') {
          if (o.fused) return send(ws, { t: 'proposal-result', ok: false, error: 'Önce standart sürüme dön' });
          if (!o.onFusion) return send(ws, { t: 'proposal-result', ok: false, error: 'Bu masa hızlandırılmış sürüme geçemiyor (masayı npm start ya da uygulama açmalı)' });
          const r = fusions.approve(id, standardId, o.extDir);
          fusionsChanged();
          if ('error' in r) return send(ws, { t: 'proposal-result', ok: false, error: r.error });
          o.onFusion(id);
        }
        return;
      }
      if (m.t === 'proposal' && user.role === 'gm') {
        const id = String(m.id);
        if (m.action === 'reject') return proposals.reject(id);
        if (m.action === 'loss') return send(ws, { t: 'loss', ...(proposals.loss(id) ?? { id, error: 'Bu kurulum artık geri alınamaz' }) });
        // On a fused build, installs and rollbacks would change what it was checked with (and its bundled copies would not follow).
        if (o.fused && (m.action === 'rollback' || m.action === 'approve')) return send(ws, { t: 'proposal-result', id, ok: false, error: 'Masa hızlandırılmış sürümle çalışıyor: eklenti kurmak ya da geri almak için önce standart sürüme dön' });
        if (m.action === 'rollback') {
          proposals.rollback(id, typeof m.seen === 'number' ? m.seen : undefined)
            .then(r => !r.ok && r.loss ? send(ws, { t: 'loss', ...r.loss, note: r.error }) : send(ws, { t: 'proposal-result', id, ...r }), e => send(ws, { t: 'proposal-result', id, ok: false, error: String(e?.message ?? e) }));
          return;
        }
        if (m.action === 'approve') proposals.approve(id).then(r => send(ws, { t: 'proposal-result', id, ...r }), e => send(ws, { t: 'proposal-result', id, ok: false, error: String(e?.message ?? e) }));
        return;
      }
      if (m.t === 'cmd') {
        const now = Date.now();
        bucket = Math.min(20, bucket + (now - last) / 100); last = now;
        if (bucket < 1 && !control) return send(ws, { t: 'ack', cid: m.cid, ok: false, error: 'çok hızlı, biraz bekle' }); // a check sends as fast as it can
        bucket--;
        // One client cannot flood the shared queue: at most 20 of its commands wait at a time.
        if (inFlight >= 20) return send(ws, { t: 'ack', cid: m.cid, ok: false, error: 'çok fazla komut, biraz bekle' });
        inFlight++;
        table.command(user, String(m.ext), String(m.name), m.args)
          .then(r => send(ws, { t: 'ack', cid: m.cid, ...r }))
          .catch(e => send(ws, { t: 'ack', cid: m.cid, ok: false, error: String(e?.message ?? e) }))
          .finally(() => inFlight--);
      }
    };
    ws.on('close', () => { if (conns.delete(ws)) presence(); });
  });

  // App-level heartbeat so browsers notice a silently dead connection and reconnect.
  // Server side: protocol pings; a peer that has not answered since the last round is dropped.
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!(ws as any).alive) { ws.terminate(); continue; }
      (ws as any).alive = false; ws.ping();
      send(ws, { t: 'ping' });
    }
  }, 15000);

  try {
    await new Promise<void>((r, j) => { http.once('error', j); http.listen(o.port, o.host ?? '0.0.0.0', () => { http.off('error', j); r(); }); });
  } catch (e) { clearInterval(beat); wss.close(); if (!o.existing) table.close(); throw e; } // e.g. the port is taken
  const port = (http.address() as any).port as number;
  // So the command line on this machine knows where the table is.
  writeAtomic(join(o.dataDir, 'server.json'), JSON.stringify({ port }));
  return {
    port, table, ids, http,
    setPlayerBases(bases: string[], t?: TunnelInfo) {
      playerBases = bases;
      if (t) tunnel = t;
      for (const [ws, c] of conns) if (c.user.role === 'gm') send(ws, { t: 'links', links: links() });
    },
    close: async () => {
      clearInterval(beat);
      for (const ws of wss.clients) ws.terminate();
      try { rmSync(join(o.dataDir, 'server.json')); } catch {}
      wss.close();
      // What is already queued finishes and is written (up to 5 s); after that the table writes nothing.
      await Promise.race([table.mark().catch(() => {}), new Promise(r => setTimeout(r, 5000).unref())]);
      table.close();
      await new Promise<void>(r => { http.close(() => r()); http.closeAllConnections(); }); // idle keep-alive connections would hold close() open
    },
  };
}
