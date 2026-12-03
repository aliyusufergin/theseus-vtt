// The fake table over the network: the same scenarios, run against another build of the server (a
// fused one) started with --test. Everything goes through what a browser uses (WebSocket commands,
// what each user receives) plus the /test endpoints, so the check does not trust the build's own code.
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { WebSocket } from 'ws';
import type { CommandResult } from '../core/table.ts';
import type { Projection, Rec, User, Visibility } from '../core/types.ts';
import { BACKGROUND } from '../core/testing.ts';
import { silentWav, type FakeTable } from './fake.ts';

type Exts = Record<string, Record<string, Record<string, Rec>>>;
interface Conn { ws: WebSocket; state: Projection; waits: Map<number, (m: any) => void>; welcome: Promise<any> }
export interface Status { name: string; version: string; status: string; reason?: string }

/** Servers started and not yet closed: if this process ends early (a failure, Ctrl-C), they and their folders go with it. */
const running = new Map<ChildProcess, string>();
process.on('exit', () => {
  for (const p of running.keys()) p.kill('SIGKILL');
  for (const d of running.values()) rmSync(d, { recursive: true, force: true, maxRetries: 3 });
});
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => process.exit(128 + (sig === 'SIGINT' ? 2 : 15)));

export class RemoteTable implements FakeTable {
  readonly gm: User = { id: 'gm', name: 'GM', role: 'gm' };
  readonly problems: string[] = [];
  /** The extensions the build reports, as it started. */
  statuses: Status[] = [];
  private players = new Map<string, User>();
  private conns = new Map<string, Conn>();
  private pending: Promise<unknown>[] = [];
  private joins: Promise<unknown> = Promise.resolve();
  private raw: Exts = {};
  private n = 0;
  private constructor(private proc: ChildProcess, readonly dir: string, private base: string, private gmKey: string, private joinKey: string) {}

  /**
   * Start `serverJs` (a build's dist/server/main.js) with --test on a fresh data folder, and connect as the GM.
   * approved: the live table's data/extensions folder (extensions the GM installed later), copied in, since
   * the build will run on that table's data.
   */
  static async start(serverJs: string, extDir: string, approved?: string): Promise<RemoteTable> {
    const dir = mkdtempSync(join(process.env.THESEUS_TMP ?? tmpdir(), 'theseus-remote-'));
    if (approved && existsSync(approved)) cpSync(approved, join(dir, 'extensions'), { recursive: true });
    const proc = spawn(process.execPath, [serverJs, '--test', '--port', '0', '--data', dir, '--extensions', extDir],
      { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    let err = '';
    proc.stderr!.on('data', b => { err += b; });
    running.set(proc, dir);
    const exited = new Promise<number | null>(r => proc.once('exit', r));
    void exited.then(() => running.delete(proc));
    const file = join(dir, 'server.json');
    for (const end = Date.now() + 15000; !existsSync(file);) {
      if (Date.now() > end || await Promise.race([exited.then(() => true), new Promise(r => setTimeout(() => r(false), 50))])) {
        if (proc.exitCode === null) { proc.kill(); await exited; }
        rmSync(dir, { recursive: true, force: true });
        throw new Error('sürüm --test ile başlamadı' + (err ? ': ' + err.trim().split('\n').slice(-3).join(' ') : ''));
      }
    }
    const { port } = JSON.parse(readFileSync(file, 'utf8')), { gmKey, joinKey } = JSON.parse(readFileSync(join(dir, 'table.json'), 'utf8'));
    const t = new RemoteTable(proc, dir, `127.0.0.1:${port}`, gmKey, joinKey);
    try {
      const w = await t.connect('gm', { t: 'hello', gmKey });
      t.statuses = w.statuses ?? [];
      for (const s of t.statuses) if (s.status !== 'running') t.problems.push(`${s.name}: ${s.reason}`);
      await t.refresh();
    } catch (e) { await t.close(); throw e; }
    return t;
  }

  private connect(id: string, hello: object): Promise<any> {
    const ws = new WebSocket(`ws://${this.base}/ws`);
    const conn: Conn = { ws, state: {}, waits: new Map(), welcome: undefined as any };
    conn.welcome = new Promise((res, rej) => {
      ws.once('open', () => ws.send(JSON.stringify(hello)));
      ws.once('error', rej);
      ws.on('close', () => rej(new Error('bağlantı kapandı')));
      ws.on('message', raw => {
        const m = JSON.parse(String(raw));
        if (m.t === 'welcome') { conn.state = m.state; res(m); }
        else if (m.t === 'denied' || m.t === 'join-error') rej(new Error('katılamadı: ' + (m.error ?? m.t)));
        else if (m.t === 'delta') for (const op of m.ops) {
          const coll = ((conn.state[op.ext] ??= {})[op.coll] ??= {});
          if (op.op === 'put') coll[op.id] = op.data; else delete coll[op.id];
        }
        else if (m.t === 'ext-status' && m.status !== 'running') this.problems.push(`${m.name}: ${m.reason}`);
        else if ((m.t === 'ack' || m.t === 'sync') && conn.waits.has(m.t === 'ack' ? m.cid : -m.n)) {
          const k = m.t === 'ack' ? m.cid : -m.n; conn.waits.get(k)!(m); conn.waits.delete(k);
        }
      });
    });
    this.conns.set(id, conn);
    return conn.welcome;
  }

  private ask(conn: Conn, msg: { t: string; [k: string]: unknown }): Promise<any> {
    const k = ++this.n;
    return new Promise(res => { conn.waits.set(msg.t === 'sync' ? -k : k, res); conn.ws.send(JSON.stringify({ ...msg, ...(msg.t === 'sync' ? { n: k } : { cid: k }) })); });
  }

  private async http(path: string, init: RequestInit = {}) {
    const r = await fetch(`http://${this.base}${path}`, { ...init, headers: { authorization: 'Bearer ' + this.gmKey, ...init.headers } });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.json();
  }

  /** What the server holds now (hidden records included), and what it reports. */
  private async refresh() {
    const s = await this.http('/test/state');
    this.raw = s.exts;
  }

  /** Queued work (joins, dice, clock, uploads) reaches the server before the next command. */
  private async settle() { while (this.pending.length) await Promise.all(this.pending.splice(0)); }

  player(name: string): User {
    let u = this.players.get(name);
    if (!u) {
      // The server numbers players p-1, p-2, … in order of joining (--test), as the fake table does.
      this.players.set(name, u = { id: `p-${this.players.size + 1}`, name, role: 'player' });
      const id = u.id;
      // One after another: the server numbers players in the order their joins arrive.
      this.joins = this.joins.then(() => this.connect(id, { t: 'join', joinKey: this.joinKey, name })).then(w => {
        if (w.me?.id !== id) throw new Error(`oyuncu kimliği ${id} olmalıydı, sürüm ${w.me?.id} verdi`);
      });
      this.pending.push(this.joins);
    }
    return u;
  }

  names(): Record<string, string> { return Object.fromEntries([...this.players.values()].map(u => [u.id, u.name])); }

  async cmd(user: User, ext: string, name: string, args?: unknown): Promise<CommandResult> {
    await this.settle();
    const conn = this.conns.get(user.id);
    if (!conn) throw new Error(`${user.name} masada değil`);
    const r = await this.ask(conn, { t: 'cmd', ext, name, args: args ?? null });
    // Every user's connection has received what this command sent it.
    await Promise.all([...this.conns.values()].map(c => this.ask(c, { t: 'sync' })));
    await this.refresh();
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  async ok(user: User, ext: string, name: string, args?: unknown): Promise<void> {
    const r = await this.cmd(user, ext, name, args);
    if (!r.ok) throw new Error(`${ext}.${name} (${user.name}) başarısız: ${r.error}`);
  }

  async fails(user: User, ext: string, name: string, args?: unknown): Promise<string> {
    const r = await this.cmd(user, ext, name, args);
    if (r.ok) throw new Error(`${ext}.${name} (${user.name}) reddedilmeliydi ama başarılı oldu`);
    return r.error;
  }

  view(user: User): Record<string, Record<string, Record<string, any>>> {
    const conn = this.conns.get(user.id);
    if (!conn) throw new Error(`${user.name} henüz bağlanmadı (önce bir komut bekle)`);
    const { [BACKGROUND]: _, ...v } = conn.state as any;
    return structuredClone(v);
  }

  sees(user: User, ext: string, coll: string, id: string): boolean { return id in (this.view(user)[ext]?.[coll] ?? {}); }
  get(ext: string, coll: string, id: string): any { return structuredClone(this.raw[ext]?.[coll]?.[id]?.data); }
  list(ext: string, coll: string): { id: string; data: any; visibleTo: Visibility }[] {
    return Object.entries(this.raw[ext]?.[coll] ?? {}).map(([id, r]) => ({ id, data: structuredClone(r.data), visibleTo: r.visibleTo }));
  }
  dice(...results: number[]): void { this.pending.push(this.http('/test', { method: 'POST', body: JSON.stringify({ dice: results }) })); }
  wait(ms: number): void { this.pending.push(this.http('/test', { method: 'POST', body: JSON.stringify({ wait: ms }) })); }

  upload(image: Buffer): string {
    this.pending.push(this.http('/asset', { method: 'POST', body: new Uint8Array(image) }));
    return createHash('sha256').update(image).digest('hex'); // the server names images by their sha256
  }

  async image(width: number, height: number, color = '#556b2f'): Promise<string> {
    return this.upload(await sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer());
  }

  audio(seconds = 1): string { return this.upload(silentWav(seconds)); }

  /** The whole state as the server holds it, for the report of what changed. */
  async state(): Promise<Exts> { await this.settle(); await this.refresh(); return structuredClone(this.raw); }

  /** A player's whole view, once, so a slow visibility rule is reported. */
  async finish(): Promise<void> {
    await this.settle();
    await this.connect('kontrol', { t: 'join', joinKey: this.joinKey, name: '_kontrol' + this.n });
    await Promise.all([...this.conns.values()].map(c => this.ask(c, { t: 'sync' })));
  }

  async close(): Promise<void> {
    for (const c of this.conns.values()) c.ws.terminate();
    if (this.proc.exitCode === null) await new Promise(r => { this.proc.once('exit', r); this.proc.kill(); });
    rmSync(this.dir, { recursive: true, force: true });
  }
}
