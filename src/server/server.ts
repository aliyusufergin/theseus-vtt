// HTTP + WebSocket front of one table. Every message to a client goes through the
// visibility projection; nothing else writes to a socket.
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { Table, type TableOptions } from '../core/table.ts';
import { Store } from '../core/store.ts';
import type { User } from '../core/types.ts';
import { Assets, MAX_ASSET_BYTES } from './assets.ts';
import { projectOps } from '../core/visibility.ts';
import { Identity } from './identity.ts';
import { readExtensions } from './extensions.ts';

export interface ServerOptions { port: number; host?: string; dataDir: string; extDir: string; clientDir: string; table?: TableOptions }

const HEADERS = {
  'content-security-policy': "object-src 'none'; base-uri 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
};

export async function startServer(o: ServerOptions) {
  const table = new Table(new Store(o.dataDir), o.table);
  const ids = new Identity(o.dataDir);
  const assets = new Assets(o.dataDir);
  for (const r of await readExtensions(o.extDir)) r.ok ? await table.install(r.source) : table.fail(r.folder, '?', r.error);

  const conns = new Map<WebSocket, User>();
  const send = (ws: WebSocket, m: unknown) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

  table.onCommit = c => {
    for (const [ws, user] of conns) {
      const ops = projectOps(user, c.ext, c.ops, c.before);
      if (ops.length) send(ws, { t: 'delta', ops });
    }
  };
  table.onStatus = s => { for (const [ws, user] of conns) if (user.role === 'gm') send(ws, { t: 'ext-status', ...s }); };
  const uiList = () => table.uis().map(u => ({ name: u.name, v: u.v, slot: u.slot }));
  table.onUiChange = () => { for (const ws of conns.keys()) send(ws, { t: 'exts', exts: uiList() }); };

  const files: Record<string, [string, string]> = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/client.js': ['client.js', 'text/javascript; charset=utf-8'],
  };
  const userOf = (req: { headers: Record<string, any> }) => {
    const k = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
    return ids.byGmKey(k) ?? ids.byToken(k);
  };
  /** A player may fetch an asset only if a record they can see mentions its hash. */
  const mayFetch = (user: User, hash: string) => user.role === 'gm' || JSON.stringify(table.projection(user)).includes(hash);

  const http: Server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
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
    const asset = /^\/asset\/([0-9a-f]{64})$/.exec(path);
    if (asset && req.method === 'GET') {
      const user = userOf(req);
      const a = user && mayFetch(user, asset[1]) ? assets.get(asset[1]) : undefined;
      if (!a) { res.writeHead(user ? 404 : 403).end(); return; }
      res.writeHead(200, { ...HEADERS, 'content-type': a.type, 'cache-control': 'private, max-age=31536000, immutable' }).end(a.buf);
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
  wss.on('connection', ws => {
    let inFlight = 0;
    const welcome = (user: User, token?: string) => {
      conns.set(ws, user);
      send(ws, {
        t: 'welcome', me: user, token, state: table.projection(user), exts: uiList(), users: ids.users(),
        ...(user.role === 'gm' ? { statuses: table.statuses(), links: { join: '#join=' + ids.joinKey } } : {}),
      });
    };
    ws.on('message', raw => {
      let m: any;
      try { m = JSON.parse(String(raw)); } catch { ws.close(1003, 'bad json'); return; }
      const user = conns.get(ws);
      if (!user) {
        if (m.t === 'hello') {
          const u = ids.byGmKey(m.gmKey) ?? ids.byToken(m.token);
          return u ? welcome(u) : send(ws, { t: 'denied' });
        }
        if (m.t === 'join') {
          const j = ids.join(m.joinKey, m.name);
          if (!j) return send(ws, { t: 'denied' });
          welcome(j.user, j.token);
          for (const other of conns.keys()) if (other !== ws) send(other, { t: 'users', users: ids.users() });
          return;
        }
        if (m.t === 'cmd') send(ws, { t: 'ack', cid: m.cid, ok: false, error: 'henüz masaya katılmadın' });
        return;
      }
      if (m.t === 'cmd') {
        // One client cannot flood the shared queue: at most 20 of its commands wait at a time.
        if (inFlight >= 20) return send(ws, { t: 'ack', cid: m.cid, ok: false, error: 'çok fazla komut, biraz bekle' });
        inFlight++;
        table.command(user, String(m.ext), String(m.name), m.args)
          .then(r => send(ws, { t: 'ack', cid: m.cid, ...r }))
          .catch(e => send(ws, { t: 'ack', cid: m.cid, ok: false, error: String(e?.message ?? e) }))
          .finally(() => inFlight--);
      }
    });
    ws.on('close', () => conns.delete(ws));
  });

  // App-level heartbeat so browsers notice a silently dead connection and reconnect.
  const beat = setInterval(() => { for (const ws of wss.clients) send(ws, { t: 'ping' }); }, 15000);

  await new Promise<void>(r => http.listen(o.port, o.host ?? '0.0.0.0', r));
  const port = (http.address() as any).port as number;
  return {
    port, table, ids, http,
    close: () => new Promise<void>(r => {
      clearInterval(beat);
      for (const ws of wss.clients) ws.terminate();
      wss.close(); table.close(); http.close(() => r());
    }),
  };
}
