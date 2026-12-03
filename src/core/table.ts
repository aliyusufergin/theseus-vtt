// The authoritative table: runs commands through extensions, one at a time, commits their
// ops to the log, and tells listeners what changed. Extensions run with full rights in this
// process (the user's decision); the table only keeps one extension's error from ending the session.
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { API, type ExtensionSource, type ExtState, type ExtStatus, type LogEntry, type Op, type Projection, type Rec, type TableState, type User } from './types.ts';
import { applyEntry } from './store.ts';
import { canSee } from './visibility.ts';
import { manifestProblem, validName, validateOps } from './validate.ts';
import type { Assets } from './assets.ts';
import { Images, type Rect, type Tile } from './images.ts';

export interface TableOptions {
  snapshotEvery?: number;
  /** How many slow calls in a row before an extension is reported slow (default 2: one GC pause is not the extension's fault). */
  slowAfter?: number;
  assets?: Assets;
  /** Replaceable for tests and the fake table, so scenarios are repeatable. */
  random?: (sides: number) => number;
  now?: () => number;
  newId?: () => string;
}

/** Where the table keeps its log. Store writes to disk; MemoryStore (tests, the fake table) does not. */
export interface LogStore {
  load(): { state: TableState; seq: number };
  append(e: LogEntry): void;
  snapshot(state: TableState, seq: number): void;
  entriesAfter(seq: number): LogEntry[];
  truncate(seq: number): void;
}

/** A committed change. refilter: visibility rules changed, so every client's view must be recomputed. */
export interface Commit { ext: string; ops: Op[]; refilter: boolean }

export type CommandResult = { ok: true } | { ok: false; error: string };

export interface Reader { get(coll: string, id: string): unknown; list(coll: string): { id: string; data: unknown }[] }

/** What an extension's command (or reaction) receives. Writes go through put/del so the log and visibility see them. */
/** get and list read this extension's own data, including what this command (or reaction) has written so far. */
export interface Ctx extends Reader {
  user: User;
  random(sides: number): number;
  now(): number;
  newId(): string;
  put(coll: string, id: string, data: unknown, opts?: { visibleTo?: 'all' | string[] }): void;
  del(coll: string, id: string): void;
  /** Read another extension's data (all of it, hidden records included). */
  ext(name: string): Reader;
  images: {
    /** Cut an image into tiles (see Images.tile), optionally also a downscaled overview. */
    tile(asset: string, size: number, opts?: { overview?: number; overviewAbove?: number }): Promise<{ width: number; height: number; tiles: Tile[] }>;
    /** A copy of a tile with rectangles painted black (see Images.mask). */
    mask(asset: string, rects: Rect[], scale?: number): Promise<string>;
  };
}

export interface SeenRecord { ext: string; coll: string; id: string; data: any }

export interface Rules {
  commands?: Record<string, (ctx: Ctx, args: any) => unknown>;
  /** Called after a change by one of the extensions in `reactTo` has been committed; may write its own data. */
  react?: (ctx: Ctx, change: { ext: string; ops: Op[] }) => unknown;
  /** Required with `react`: the extensions whose changes it reacts to, or ['*'] for every change (slow). */
  reactTo?: string[];
  /**
   * Extra visibility rule for players (the GM always sees everything): return false to keep a record
   * from a player. Must be fast and depend only on the record and this extension's own data (`own`).
   */
  see?: (user: User, rec: SeenRecord, own: Reader) => boolean;
  /** Required with `see`: it is asked only about records whose data has all of these fields, or ['*'] for every record (slow). */
  seeWhen?: string[];
}

interface Loaded { source: ExtensionSource; rules?: Rules; failed?: string }

const MAX_REACTION_DEPTH = 4;
/**
 * An extension is reported to the GM as slow when one command or reaction holds the table this
 * long (everyone's actions wait meanwhile; the core's image work is not counted), or when its
 * visibility rule takes this long over one player's whole view.
 */
export const SLOW_MS = 100, SLOW_SEE_MS = 30;

export class Table {
  state: TableState;
  seq: number;
  private exts = new Map<string, Loaded>();
  private queue: Promise<unknown> = Promise.resolve();
  private sinceSnapshot = 0;
  private snapshotEvery: number;
  private images?: Images;
  private random: (sides: number) => number;
  private now: () => number;
  private newId: () => string;
  /** Commits of the command in progress; clients hear about them only once its reactions are done too. */
  private outbox: Commit[] = [];
  onCommit?: (c: Commit) => void;
  onStatus?: (s: ExtStatus) => void;
  onUiChange?: () => void;
  /** The whole state was replaced (rollback): every client needs a fresh view. */
  onReset?: () => void;

  constructor(private store: LogStore, opts: TableOptions = {}) {
    this.snapshotEvery = opts.snapshotEvery ?? 200;
    this.slowAfter = opts.slowAfter ?? 2;
    this.random = opts.random ?? (sides => randomInt(1, Math.floor(sides) + 1));
    this.now = opts.now ?? Date.now;
    this.newId = opts.newId ?? randomUUID;
    if (opts.assets) this.images = new Images(opts.assets);
    ({ state: this.state, seq: this.seq } = store.load());
  }

  /** Install or replace an extension by name. Data stays with the name, so a replacement inherits it. */
  install(source: ExtensionSource): Promise<void> { return this.serial(() => this.load(source)); }

  /** Where the log is now: a point rollback() can return to. Runs in turn, after what is queued. */
  /**
   * Run f between commands, never while one and its reactions are half applied: what a player is
   * sent or may fetch must not come from a table caught between two of a command's steps (a scene
   * already live whose fog is still being drawn).
   */
  atRest<T>(f: () => T): Promise<T> { return this.serial(async () => f()); }
  mark(): Promise<number> { return this.serial(async () => this.seq); }

  /** The whole table at one moment, in turn with commands: state, where the log is, what is installed and what is stopped. */
  capture(): Promise<{ state: TableState; seq: number; sources: ExtensionSource[]; stopped: ExtStatus[] }> {
    return this.serial(async () => ({ state: structuredClone(this.state), seq: this.seq, sources: this.sources(), stopped: this.statuses().filter(s => s.status === 'stopped') }));
  }

  /** What happened after seq: the log entries a rollback to seq would undo. */
  after(seq: number): LogEntry[] { return this.store.entriesAfter(seq); }

  /**
   * Return the whole table to how it was at seq: the log is cut back, and the extensions become
   * `sources` (what was installed then). Everything after seq is undone, whoever did it.
   * The extensions are imported first and swapped in together with the state in one step, so no
   * one is ever served by a table without its visibility rules.
   */
  rollback(seq: number, sources: ExtensionSource[], failed: { name: string; reason: string }[] = []): Promise<void> {
    return this.serial(async () => {
      const ready = [];
      for (const s of sources) ready.push(await this.prepare(s));
      this.store.truncate(seq);
      ({ state: this.state, seq: this.seq } = this.store.load());
      this.sinceSnapshot = 0;
      this.exts = new Map();
      this.notes.clear();
      for (const f of failed) this.fail(f.name, '?', f.reason);
      for (const r of ready) this.activate(r);
      this.onUiChange?.();
      this.onReset?.();
    });
  }

  private async load(source: ExtensionSource): Promise<void> {
    const r = await this.prepare(source);
    this.activate(r); // only now: a replacement's rules are never half-there
    if ('fail' in r) return;
    this.onUiChange?.();
    this.onCommit?.({ ext: r.name, ops: [], refilter: true }); // its visibility rule may have changed
  }

  /** Import an extension's rules without touching the table yet. */
  private async prepare(source: ExtensionSource): Promise<{ name: string; v: string; loaded: Loaded } | { fail: [string, string, string] }> {
    const { name, version } = source.manifest ?? {};
    if (!validName(name) || typeof version !== 'string') return { fail: [String(name), String(version), 'manifest needs a valid name and version'] };
    const hash = createHash('sha256').update(source.rules ?? '').update('\0').update(source.ui ?? '').digest('hex').slice(0, 12);
    const loaded: Loaded = { source };
    const bad = manifestProblem(source.manifest, API);
    if (bad) loaded.failed = bad;
    else if (source.rules !== undefined) {
      try {
        const mod = await import('data:text/javascript;base64,' + Buffer.from(source.rules).toString('base64'));
        loaded.rules = mod.default ?? {};
        // Written before api 1: its hooks keep their old meaning (every change, every record).
        if (source.manifest.api === undefined && loaded.rules && typeof loaded.rules === 'object')
          loaded.rules = { ...loaded.rules, reactTo: loaded.rules.reactTo ?? ['*'], seeWhen: loaded.rules.seeWhen ?? ['*'] };
        loaded.failed = rulesProblem(loaded.rules!);
      } catch (e) { loaded.failed = 'yüklenemedi: ' + errText(e); }
    }
    return { name, v: `${version}+${hash}`, loaded };
  }

  /** Put a prepared extension on the table, logging the install if its version is new. Synchronous. */
  private activate(r: Awaited<ReturnType<Table['prepare']>>) {
    if ('fail' in r) return this.fail(...r.fail);
    this.exts.delete('!' + r.name);
    if (this.state.installed[r.name] !== r.v) this.commit({ seq: 0, at: Date.now(), kind: 'install', ext: r.name, v: r.v });
    this.exts.set(r.name, r.loaded);
    this.notes.delete(r.name); // a new version starts with a clean slate
    if (r.loaded.failed) this.onStatus?.({ name: r.name, version: r.loaded.source.manifest.version, status: 'stopped', reason: r.loaded.failed });
    // Tell the GM about a newly missing dependency once, not on every install.
    const now = new Map(this.statuses().filter(s => s.status === 'missing').map(s => [s.name, s]));
    for (const [n, s] of now) if (this.lastMissing.get(n)?.reason !== s.reason) this.onStatus?.(s);
    this.lastMissing = now;
  }
  private lastMissing = new Map<string, ExtStatus>();

  /** The needed extensions that are not running, for each running extension that has any. */
  private missing(): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const [name, l] of this.exts) {
      if (l.failed) continue;
      const m = (l.source.manifest.needs ?? []).filter(n => { const d = this.exts.get(n); return !d || d.failed; });
      if (m.length) out.set(name, m);
    }
    return out;
  }

  /** An extension that could not even be read or installed: shown to the GM as stopped. */
  fail(name: string, version: string, reason: string): void {
    this.exts.set('!' + name, { source: { manifest: { name, version, api: API } }, failed: reason });
    this.onStatus?.({ name, version, status: 'stopped', reason });
  }

  /** Tell the GM an extension is slow, at most once a minute per extension. */
  private slow(ext: string, reason: string) {
    const now = performance.now(), last = this.slowSaid.get(ext);
    if (last !== undefined && now - last < 60_000) return;
    this.slowSaid.set(ext, now);
    this.tell({ name: ext, version: this.exts.get(ext)?.source.manifest.version ?? '?', status: 'slow', reason });
  }
  private slowSaid = new Map<string, number>();
  private slowStreak = new Map<string, number>();
  private slowAfter: number;

  /** The last error or slowness of each extension, so a GM who reconnects still sees it. */
  private notes = new Map<string, ExtStatus>();
  notices(): ExtStatus[] { return [...this.notes.values()]; }
  private tell(s: ExtStatus) { this.notes.set(s.name, s); this.onStatus?.(s); }
  private seeChecked = -Infinity;

  /** Run one command, then let other extensions react. Commands are processed strictly in arrival order. */
  command(user: User, ext: string, name: string, args: unknown): Promise<CommandResult> {
    return this.serial(async () => {
      const loaded = this.exts.get(ext);
      if (!loaded) return { ok: false, error: 'no such extension: ' + ext };
      if (loaded.failed) return { ok: false, error: `"${ext}" çalışmıyor: ${loaded.failed}` };
      const cmds = loaded.rules?.commands;
      const fn = cmds && Object.hasOwn(cmds, name) ? cmds[name] : undefined;
      if (typeof fn !== 'function') return { ok: false, error: `"${ext}" eklentisinde "${name}" komutu yok` };
      try { return await this.commandAndReactions(ext, user, name, fn, args); }
      finally { const out = this.outbox; this.outbox = []; for (const c of out) this.onCommit?.(c); }
    });
  }

  private async commandAndReactions(ext: string, user: User, name: string, fn: (ctx: Ctx, args: any) => unknown, args: unknown): Promise<CommandResult> {
    {
      const r = await this.run(ext, user, `"${name}" komutunda`, ctx => fn(ctx, structuredClone(args ?? null)));
      if (!r.ok) return r;
      // Reactions: each committed change is offered to every other extension, a few levels deep.
      let wave = r.ops.length ? [{ ext, ops: r.ops }] : [];
      for (let depth = 0; wave.length && depth < MAX_REACTION_DEPTH; depth++) {
        const next: { ext: string; ops: Op[] }[] = [];
        for (const change of wave) {
          for (const [other, l] of this.exts) {
            if (other === change.ext || l.failed || typeof l.rules?.react !== 'function') continue;
            const to = l.rules.reactTo!;
            if (!to.includes(change.ext) && !to.includes('*')) continue;
            const rr = await this.run(other, user, 'tepkide', ctx => l.rules!.react!(ctx, structuredClone(change)));
            if (rr.ok && rr.ops.length) next.push({ ext: other, ops: rr.ops });
          }
        }
        wave = next;
      }
      return { ok: true };
    }
  }

  /** Call into an extension, validate and commit what it wrote. Errors are caught and reported to the GM. */
  private async run(ext: string, user: User, where: string, f: (ctx: Ctx) => unknown): Promise<{ ok: true; ops: Op[] } | { ok: false; error: string }> {
    const raw: unknown[] = [];
    let ops: Op[];
    const ctx = this.ctx(ext, user, raw);
    const started = performance.now();
    try {
      const res: any = await f(ctx);
      ctx.done = true;
      const held = performance.now() - started - ctx.imageMs();
      const streak = held > SLOW_MS ? (this.slowStreak.get(ext) ?? 0) + 1 : 0;
      this.slowStreak.set(ext, streak);
      if (streak >= this.slowAfter) this.slow(ext, `${where} ${Math.round(held)} ms sürdü; bu sırada masadaki herkesin işlemi bekledi`);
      if (res && typeof res === 'object' && 'error' in res) return { ok: false, error: String(res.error) };
      ops = validateOps(raw);
    } catch (e) {
      const reason = `${where} hata: ${errText(e)}`;
      this.tell({ name: ext, version: this.exts.get(ext)!.source.manifest.version, status: 'error', reason });
      return { ok: false, error: reason };
    }
    if (ops.length) {
      this.commit({ seq: 0, at: Date.now(), kind: 'ops', ext, v: this.state.installed[ext], by: user.id, ops });
      this.outbox.push({ ext, ops, refilter: typeof this.exts.get(ext)?.rules?.see === 'function' });
    }
    return { ok: true, ops };
  }

  /** May this user receive this record? The record's own visibleTo, then every extension's `see` rule. */
  visible(user: User, ext: string, coll: string, id: string, rec: Rec): boolean {
    if (!canSee(user, rec.visibleTo)) return false;
    if (user.role === 'gm') return true;
    if (this.blind()) return false;
    const d = rec.data;
    for (const [name, l] of this.exts) {
      const see = l.rules?.see;
      if (l.failed || typeof see !== 'function') continue; // a stopped one with data already blinds players (blind())
      const when = l.rules!.seeWhen!;
      if (!when.includes('*') && !(d && typeof d === 'object' && when.every(f => Object.hasOwn(d, f)))) continue;
      try {
        if (!see(user, { ext, coll, id, data: d }, this.ownReader(name))) return false;
      } catch (e) {
        console.error(`"${name}" see hatası:`, e);
        return false; // fail closed: a broken rule hides rather than leaks
      }
    }
    return true;
  }

  /**
   * An extension that holds data but failed to load might have been a visibility rule (fog, say).
   * Until it loads, players get nothing rather than everything. The GM sees why in the status.
   */
  private blind(): boolean {
    for (const [name, l] of this.exts) {
      if (!l.failed) continue;
      if (this.state.exts[name.replace(/^!/, '')]) return true;
      // Its rules may hide things from players: one that was never read, or has a see rule, blinds too.
      if (l.source.rules !== undefined && (!l.rules || typeof l.rules.see === 'function')) return true;
    }
    return false;
  }

  /**
   * May this user fetch this image? Only if a record they can see names it in a field called
   * `asset`. Checks just the records that name it, not the user's whole view (asked per map tile).
   */
  seesAsset(user: User, hash: string): boolean {
    if (user.role === 'gm') return true;
    for (const [ext, colls] of Object.entries(this.state.exts))
      for (const [coll, recs] of Object.entries(colls))
        for (const [id, rec] of Object.entries(recs)) {
          const d = rec.data as { asset?: unknown } | null;
          if (d && typeof d === 'object' && d.asset === hash && this.visible(user, ext, coll, id, rec)) return true;
        }
    return false;
  }

  projection(user: User): Projection {
    const out: Projection = {}, started = performance.now();
    for (const [ext, colls] of Object.entries(this.state.exts))
      for (const [coll, recs] of Object.entries(colls))
        for (const [id, rec] of Object.entries(recs))
          if (this.visible(user, ext, coll, id, rec)) ((out[ext] ??= {})[coll] ??= {})[id] = rec.data;
    if (user.role !== 'gm' && performance.now() - started > SLOW_SEE_MS) this.slowSee(user);
    return out;
  }

  /** A player's view took long: find whose visibility rule it was, by timing each over the same records. */
  private slowSee(user: User) {
    if (performance.now() - this.seeChecked < 60_000) return; // the check itself costs as much again
    this.seeChecked = performance.now();
    for (const [name, l] of this.exts) {
      const see = l.rules?.see;
      if (l.failed || typeof see !== 'function') continue;
      const when = l.rules!.seeWhen!, own = this.ownReader(name), started = performance.now();
      for (const [ext, colls] of Object.entries(this.state.exts))
        for (const [coll, recs] of Object.entries(colls))
          for (const [id, rec] of Object.entries(recs)) {
            const d = rec.data;
            if (!when.includes('*') && !(d && typeof d === 'object' && when.every(f => Object.hasOwn(d, f)))) continue;
            try { see(user, { ext, coll, id, data: d }, own); } catch { /* reported where it counts, in visible() */ }
          }
      const ms = performance.now() - started;
      if (ms > SLOW_SEE_MS) this.slow(name, `görünürlük kuralı bir oyuncunun görünümünde ${Math.round(ms)} ms sürdü; bağlanırken ve sis değişince herkes bekliyor`);
    }
  }

  /** The installed extensions that loaded, as their sources. */
  sources(): ExtensionSource[] {
    return [...this.exts.entries()].filter(([name]) => !name.startsWith('!')).map(([, l]) => l.source);
  }

  statuses(): ExtStatus[] {
    const missing = this.missing();
    return [...this.exts.values()].map(l => {
      const name = l.source.manifest.name, m = missing.get(name);
      const base = { name, version: l.source.manifest.version };
      if (l.failed) return { ...base, status: 'stopped' as const, reason: l.failed };
      if (m) return { ...base, status: 'missing' as const, reason: `şunlara ihtiyacı var ama kurulu değil ya da çalışmıyor: ${m.join(', ')}` };
      return { ...base, status: 'running' as const };
    });
  }

  uis(): { name: string; v: string; slot: 'main' | 'side'; title?: string; ui: string }[] {
    return [...this.exts.values()].filter(l => l.source.ui !== undefined && !l.failed)
      .map(l => ({ name: l.source.manifest.name, v: this.state.installed[l.source.manifest.name], slot: l.source.manifest.slot === 'main' ? 'main' : 'side', title: typeof l.source.manifest.title === 'string' ? l.source.manifest.title : undefined, ui: l.source.ui! }));
  }

  /**
   * After close nothing is written any more: work still under way (an async command, an approval) fails
   * instead of writing to a log another process (a fused build, the standard one coming back) now owns.
   */
  close() {
    if (this.closed) return;
    if (this.sinceSnapshot > 0) this.store.snapshot(this.state, this.seq);
    this.closed = true;
    const store = this.store, refuse = () => { throw new Error('masa kapandı; yazılmadı'); };
    this.store = new Proxy(store, { get: (t, k) => (k === 'append' || k === 'truncate' || k === 'snapshot' ? refuse : (t as any)[k]) });
  }
  private closed = false;

  /** Uncopied readers for `see` rules, one per extension: they are asked about every record. */
  private seeReaders = new Map<string, Reader>();
  private ownReader(ext: string): Reader {
    let r = this.seeReaders.get(ext);
    if (!r) this.seeReaders.set(ext, r = this.reader(ext, false));
    return r;
  }

  /** copy: hand out copies, so an extension cannot change committed state behind the log's back. */
  private reader(ext: string, copy = true): Reader {
    const c = copy ? <T>(v: T) => structuredClone(v) : <T>(v: T) => v;
    const mine = () => this.state.exts[ext] ?? {};
    return {
      get: (coll, id) => c(mine()[coll]?.[id]?.data),
      list: coll => Object.entries(mine()[coll] ?? {}).map(([id, r]) => ({ id, data: c(r.data) })),
    };
  }

  private ctx(ext: string, user: User, ops: unknown[]): Ctx & { done?: boolean; imageMs(): number } {
    const images = this.images;
    // Time with any image work in flight: the core's work, not the extension's.
    let inFlight = 0, since = 0, imageMs = 0;
    const timed = <T>(p: () => Promise<T>): Promise<T> => {
      if (!images) throw new Error('no image store');
      if (inFlight++ === 0) since = performance.now();
      return p().finally(() => { if (--inFlight === 0) imageMs += performance.now() - since; });
    };
    const own = this.reader(ext);
    const late = () => { if (ctx.done) throw new Error('komut bittikten sonra yazılamaz (await unutulmuş olabilir)'); };
    const ctx: Ctx & { done?: boolean; imageMs(): number } = {
      imageMs: () => imageMs + (inFlight ? performance.now() - since : 0),
      // Reads see this command's own writes so far, as if they were already committed.
      get: (coll, id) => {
        for (let i = ops.length - 1; i >= 0; i--) {
          const o = ops[i] as { op: string; coll: string; id: string; data?: unknown };
          if (o.coll === coll && o.id === id) return o.op === 'del' ? undefined : structuredClone(o.data);
        }
        return own.get(coll, id);
      },
      list: coll => {
        const all = new Map(own.list(coll).map(r => [r.id, r.data]));
        for (const o of ops as { op: string; coll: string; id: string; data?: unknown }[]) {
          if (o.coll !== coll) continue;
          if (o.op === 'del') all.delete(o.id); else all.set(o.id, structuredClone(o.data));
        }
        return [...all].map(([id, data]) => ({ id, data }));
      },
      user: { ...user },
      random: sides => this.random(sides),
      now: () => this.now(),
      newId: () => this.newId(),
      put: (coll, id, data, opts) => { late(); ops.push({ op: 'put', coll, id, data, visibleTo: opts?.visibleTo ?? 'all' }); },
      del: (coll, id) => { late(); ops.push({ op: 'del', coll, id }); },
      ext: name => this.reader(name),
      images: {
        tile: (asset, size, opts) => timed(() => images!.tile(asset, size, opts)),
        mask: (asset, rects, scale) => timed(() => images!.mask(asset, rects, scale)),
      },
    };
    return ctx;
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

/** Hooks must say what they are about, so the table calls them only there (see Rules). */
function rulesProblem(r: Rules): string | undefined {
  if (!r || typeof r !== 'object') return 'rules must `export default` an object';
  const list = (x: unknown) => Array.isArray(x) && x.length > 0 && x.every(v => typeof v === 'string');
  if (typeof r.react === 'function' && !list(r.reactTo)) return '"react" için "reactTo" gerekli: hangi eklentilerin değişikliğine tepki verdiği, ör. reactTo: [\'map\']';
  if (typeof r.see === 'function' && !list(r.seeWhen)) return '"see" için "seeWhen" gerekli: hangi alanları taşıyan kayıtlara baktığı, ör. seeWhen: [\'x\', \'y\']';
  return undefined;
}

function errText(e: unknown) { return e instanceof Error ? `${e.name}: ${e.message}` : String(e); }
