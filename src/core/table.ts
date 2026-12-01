// The authoritative table: runs commands through extensions, one at a time, commits their
// ops to the log, and tells listeners what changed. Extensions run with full rights in this
// process (the user's decision); the table only keeps one extension's error from ending the session.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import type { ExtensionSource, ExtState, ExtStatus, LogEntry, Op, Projection, TableState, User } from './types.ts';
import { Store, applyEntry } from './store.ts';
import { project } from './visibility.ts';
import { validName, validateOps } from './validate.ts';

export interface TableOptions { snapshotEvery?: number }

export interface Commit { ext: string; ops: Op[]; before: ExtState }

export type CommandResult = { ok: true } | { ok: false; error: string };

/** What an extension's command receives. Writes go through put/del so the log and visibility see them. */
export interface Ctx {
  user: User;
  random(sides: number): number;
  now(): number;
  newId(): string;
  get(coll: string, id: string): unknown;
  list(coll: string): { id: string; data: unknown }[];
  put(coll: string, id: string, data: unknown, opts?: { visibleTo?: 'all' | string[] }): void;
  del(coll: string, id: string): void;
}

export interface Rules { commands?: Record<string, (ctx: Ctx, args: any) => unknown> }

interface Loaded { source: ExtensionSource; rules?: Rules; failed?: string }

export class Table {
  state: TableState;
  seq: number;
  private exts = new Map<string, Loaded>();
  private queue: Promise<unknown> = Promise.resolve();
  private sinceSnapshot = 0;
  private snapshotEvery: number;
  onCommit?: (c: Commit) => void;
  onStatus?: (s: ExtStatus) => void;
  onUiChange?: () => void;

  constructor(private store: Store, opts: TableOptions = {}) {
    this.snapshotEvery = opts.snapshotEvery ?? 200;
    ({ state: this.state, seq: this.seq } = store.load());
  }

  /** Install or replace an extension by name. Data stays with the name, so a replacement inherits it. */
  install(source: ExtensionSource): Promise<void> {
    return this.serial(async () => {
      const { name, version } = source.manifest ?? {};
      if (!validName(name) || typeof version !== 'string') return this.fail(String(name), String(version), 'manifest needs a valid name and version');
      this.exts.delete('!' + name);
      const hash = createHash('sha256').update(source.rules ?? '').update('\0').update(source.ui ?? '').digest('hex').slice(0, 12);
      const v = `${version}+${hash}`;
      if (this.state.installed[name] !== v) this.commit({ seq: 0, at: Date.now(), kind: 'install', ext: name, v });
      const loaded: Loaded = { source };
      this.exts.set(name, loaded);
      if (source.rules !== undefined) {
        try {
          const mod = await import('data:text/javascript;base64,' + Buffer.from(source.rules).toString('base64'));
          loaded.rules = mod.default ?? {};
        } catch (e) {
          loaded.failed = 'yüklenemedi: ' + errText(e);
          this.onStatus?.({ name, version, status: 'stopped', reason: loaded.failed });
        }
      }
      this.onUiChange?.();
    });
  }

  /** An extension that could not even be read or installed: shown to the GM as stopped. */
  fail(name: string, version: string, reason: string): void {
    this.exts.set('!' + name, { source: { manifest: { name, version } }, failed: reason });
    this.onStatus?.({ name, version, status: 'stopped', reason });
  }

  /** Run one command. Commands are processed strictly in arrival order. */
  command(user: User, ext: string, name: string, args: unknown): Promise<CommandResult> {
    return this.serial(async () => {
      const loaded = this.exts.get(ext);
      if (!loaded) return { ok: false, error: 'no such extension: ' + ext };
      if (loaded.failed) return { ok: false, error: `"${ext}" çalışmıyor: ${loaded.failed}` };
      const fn = loaded.rules?.commands?.[name];
      if (typeof fn !== 'function') return { ok: false, error: `"${ext}" eklentisinde "${name}" komutu yok` };
      const raw: unknown[] = [];
      let ops: Op[];
      try {
        const res: any = await fn(this.ctx(ext, user, raw), structuredClone(args ?? null));
        if (res && typeof res === 'object' && 'error' in res) return { ok: false, error: String(res.error) };
        ops = validateOps(raw);
      } catch (e) {
        // An extension bug: the caller gets an error, the GM is told, nothing is committed.
        const reason = `"${name}" komutunda hata: ${errText(e)}`;
        this.onStatus?.({ name: ext, version: loaded.source.manifest.version, status: 'error', reason });
        return { ok: false, error: reason };
      }
      if (ops.length === 0) return { ok: true };
      // Only the records these ops touch: enough for the projection to compute removals.
      const cur = this.state.exts[ext] ?? {}, before: ExtState = {};
      for (const op of ops) { const r = cur[op.coll]?.[op.id]; if (r) (before[op.coll] ??= {})[op.id] = r; }
      this.commit({ seq: 0, at: Date.now(), kind: 'ops', ext, v: this.state.installed[ext], by: user.id, ops });
      this.onCommit?.({ ext, ops, before });
      return { ok: true };
    });
  }

  projection(user: User): Projection { return project(user, this.state); }

  statuses(): ExtStatus[] {
    return [...this.exts.values()].map(l => ({
      name: l.source.manifest.name, version: l.source.manifest.version,
      status: l.failed ? 'stopped' : 'running', ...(l.failed ? { reason: l.failed } : {}),
    }));
  }

  uis(): { name: string; v: string; slot: 'main' | 'side'; ui: string }[] {
    return [...this.exts.values()].filter(l => l.source.ui !== undefined && !l.failed)
      .map(l => ({ name: l.source.manifest.name, v: this.state.installed[l.source.manifest.name], slot: l.source.manifest.slot === 'main' ? 'main' : 'side', ui: l.source.ui! }));
  }

  close() { if (this.sinceSnapshot > 0) this.store.snapshot(this.state, this.seq); }

  private ctx(ext: string, user: User, ops: unknown[]): Ctx {
    const mine = () => this.state.exts[ext] ?? {};
    return {
      user: { ...user },
      random: sides => randomInt(1, Math.floor(sides) + 1),
      now: () => Date.now(),
      newId: () => randomUUID(),
      // Copies, so an extension cannot change committed state behind the log's back.
      get: (coll, id) => structuredClone(mine()[coll]?.[id]?.data),
      list: coll => Object.entries(mine()[coll] ?? {}).map(([id, r]) => ({ id, data: structuredClone(r.data) })),
      put: (coll, id, data, opts) => { ops.push({ op: 'put', coll, id, data, visibleTo: opts?.visibleTo ?? 'all' }); },
      del: (coll, id) => { ops.push({ op: 'del', coll, id }); },
    };
  }

  /** Log first, then apply: what clients see has always been written down. */
  private commit(e: LogEntry) {
    e.seq = this.seq + 1;
    this.store.append(e);
    applyEntry(this.state, e);
    this.seq = e.seq;
    if (++this.sinceSnapshot >= this.snapshotEvery) { this.store.snapshot(this.state, this.seq); this.sinceSnapshot = 0; }
  }

  private serial<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f);
    this.queue = p.catch(() => {});
    return p;
  }
}

function errText(e: unknown) { return e instanceof Error ? `${e.name}: ${e.message}` : String(e); }
