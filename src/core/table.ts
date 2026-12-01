// The authoritative table: runs commands through sandboxed extensions, one at a time,
// commits their ops to the log, and tells listeners what changed.
import { createHash } from 'node:crypto';
import type { ExtensionSource, ExtState, ExtStatus, LogEntry, Op, Projection, TableState, User } from './types.ts';
import { Sandbox } from './sandbox/host.ts';
import { Store, applyEntry } from './store.ts';
import { project } from './visibility.ts';
import { validName } from './validate.ts';

export interface TableOptions {
  deadlineMs?: number;      // QuickJS interrupt per call
  watchdogMs?: number;      // worker is killed if a call takes longer than this
  snapshotEvery?: number;   // log entries between snapshots
  workerUrl?: URL;
}

export interface Commit { ext: string; ops: Op[]; before: ExtState }

export type CommandResult = { ok: true } | { ok: false; error: string };

interface Loaded { source: ExtensionSource; box?: Sandbox; failed?: string }

export class Table {
  state: TableState;
  seq: number;
  private exts = new Map<string, Loaded>();
  private queue: Promise<unknown> = Promise.resolve();
  private sinceSnapshot = 0;
  private opts: Required<TableOptions>;
  onCommit?: (c: Commit) => void;
  onStatus?: (s: ExtStatus) => void;
  onUiChange?: () => void;

  constructor(private store: Store, opts: TableOptions = {}) {
    this.opts = {
      deadlineMs: opts.deadlineMs ?? 100,
      watchdogMs: opts.watchdogMs ?? 300,
      snapshotEvery: opts.snapshotEvery ?? 200,
      workerUrl: opts.workerUrl ?? new URL('../sandbox-worker.js', import.meta.url),
    };
    ({ state: this.state, seq: this.seq } = store.load());
  }

  /** Install or replace an extension by name. Data stays with the name, so a replacement inherits it. */
  install(source: ExtensionSource): Promise<void> {
    return this.serial(async () => {
      const { name, version } = source.manifest ?? {};
      if (!validName(name) || typeof version !== 'string') return this.fail(String(name), String(version), 'manifest needs a valid name and version');
      const old = this.exts.get(name)?.box;
      if (old) { old.onStop = undefined; old.stop('replaced'); }
      const loaded: Loaded = { source };
      this.exts.set(name, loaded);
      const hash = createHash('sha256').update(source.rules ?? '').update('\0').update(source.ui ?? '').digest('hex').slice(0, 12);
      const v = `${version}+${hash}`;
      if (this.state.installed[name] !== v) this.commit({ seq: 0, at: Date.now(), kind: 'install', ext: name, v });
      if (source.rules !== undefined) {
        const box = new Sandbox(source.rules, structuredClone(this.state.exts[name] ?? {}), this.opts);
        loaded.box = box;
        box.onStop = reason => this.onStatus?.({ name, version, status: 'stopped', reason });
        await box.ready();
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
      if (!loaded?.box) return { ok: false, error: 'no such extension: ' + ext };
      const res = await loaded.box.call(String(name), args, user);
      if (!res.ok) return { ok: false, error: res.error };
      if (res.ops.length === 0) return { ok: true };
      // Only the records these ops touch: enough for the projection to compute removals.
      const cur = this.state.exts[ext] ?? {}, before: ExtState = {};
      for (const op of res.ops) { const r = cur[op.coll]?.[op.id]; if (r) (before[op.coll] ??= {})[op.id] = r; }
      this.commit({ seq: 0, at: Date.now(), kind: 'ops', ext, v: this.state.installed[ext], by: user.id, ops: res.ops });
      loaded.box.applied(res.ops);
      this.onCommit?.({ ext, ops: res.ops, before });
      return { ok: true };
    });
  }

  projection(user: User): Projection { return project(user, this.state); }

  statuses(): ExtStatus[] {
    return [...this.exts.values()].map(l => {
      const reason = l.failed ?? (l.box?.status === 'stopped' ? l.box.reason : undefined);
      return { name: l.source.manifest.name, version: l.source.manifest.version, status: reason ? 'stopped' : 'running', ...(reason ? { reason } : {}) };
    });
  }

  uis(): { name: string; version: string; ui: string }[] {
    return [...this.exts.values()].filter(l => l.source.ui !== undefined)
      .map(l => ({ name: l.source.manifest.name, version: this.state.installed[l.source.manifest.name], ui: l.source.ui! }));
  }

  close() {
    for (const l of this.exts.values()) if (l.box) { l.box.onStop = undefined; l.box.stop('table closed'); }
    if (this.sinceSnapshot > 0) this.store.snapshot(this.state, this.seq);
  }

  /** Log first, then apply: what clients see has always been written down. */
  private commit(e: LogEntry) {
    e.seq = this.seq + 1;
    this.store.append(e);
    applyEntry(this.state, e);
    this.seq = e.seq;
    if (++this.sinceSnapshot >= this.opts.snapshotEvery) { this.store.snapshot(this.state, this.seq); this.sinceSnapshot = 0; }
  }

  private serial<T>(f: () => Promise<T>): Promise<T> {
    const p = this.queue.then(f);
    this.queue = p.catch(() => {});
    return p;
  }
}
