// The fake table: a real Table in memory, for trying extensions in seconds. Scenarios get one
// fresh fake table each. Extensions run exactly as on the live table; only the log, the clock,
// the dice and ids are replaced so a scenario gives the same result every time.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Table, type CommandResult } from '../core/table.ts';
import { MemoryStore } from '../core/store.ts';
import { Assets } from '../core/assets.ts';
import type { ExtensionSource, User, Visibility } from '../core/types.ts';
import { BACKGROUND, backgroundRecords, Controlled } from '../core/testing.ts';

/**
 * One check, written by whoever writes the extension. `name` is a single sentence in the GM's
 * language, "when this happens → that happens", since the GM reads it before approving.
 * `run` throws (or an assertion fails) when the scenario does not hold.
 */
export interface Scenario { name: string; run(t: FakeTable): unknown }
export { BACKGROUND };

/**
 * What a scenario can do with its table. The fake table implements it in memory; the fusion check
 * implements it over the network against another build of the server (src/agent/remote.ts).
 */
export interface FakeTable {
  readonly gm: User;
  player(name: string): User;
  names(): Record<string, string>;
  cmd(user: User, ext: string, name: string, args?: unknown): Promise<CommandResult>;
  ok(user: User, ext: string, name: string, args?: unknown): Promise<void>;
  fails(user: User, ext: string, name: string, args?: unknown): Promise<string>;
  view(user: User): Record<string, Record<string, Record<string, any>>>;
  sees(user: User, ext: string, coll: string, id: string): boolean;
  get(ext: string, coll: string, id: string): any;
  list(ext: string, coll: string): { id: string; data: any; visibleTo: Visibility }[];
  dice(...results: number[]): void;
  wait(ms: number): void;
  upload(image: Buffer): string;
  image(width: number, height: number, color?: string): Promise<string>;
  /** Upload a silent WAV sound of this many seconds, e.g. as music; returns its hash. */
  audio(seconds?: number): string;
}

/** A silent mono 8 kHz WAV file. */
export function silentWav(seconds = 1): Buffer {
  const n = Math.max(1, Math.round(seconds * 8000)), b = Buffer.alloc(44 + n);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8, 'latin1');
  b.write('fmt ', 12, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40); b.fill(128, 44); // 8-bit silence is 128
  return b;
}

/** The fake table in memory: a real Table, extensions installed, nothing on disk but images. */
export class MemoryTable implements FakeTable {
  readonly gm: User = { id: 'gm', name: 'GM', role: 'gm' };
  /** Problems extensions reported while the scenario ran (a throw, a failed load). Any of them fails the scenario. */
  readonly problems: string[] = [];
  private players = new Map<string, User>();
  private control = new Controlled();
  // THESEUS_TMP: a folder the caller removes afterwards (the server, for a worker it may have to kill).
  readonly dir = mkdtempSync(join(process.env.THESEUS_TMP ?? tmpdir(), 'theseus-fake-'));
  private assets = new Assets(this.dir);
  readonly table: Table;
  private static made = 0;

  private constructor() {
    this.table = new Table(new MemoryStore(), { assets: this.assets, ...this.control.options() });
    this.table.onStatus = s => { if (s.status !== 'running') this.problems.push(`${s.name}: ${s.reason}`); };
  }

  /** A fake table with these extensions installed, in this order. */
  static async create(sources: ExtensionSource[]): Promise<MemoryTable> {
    const t = new MemoryTable();
    // A unique module URL per fake table: module-level variables in an extension are not shared
    // between scenarios (or with anything else that loaded the same code).
    const n = ++MemoryTable.made;
    const report = t.table.onStatus;
    t.table.onStatus = undefined; // while installing, an extension may briefly lack one installed after it
    for (const s of sources) await t.table.install(s.rules === undefined ? s : { ...s, rules: `${s.rules}\n//# fake-${n}` });
    t.table.onStatus = report;
    // Every scenario runs among a table's worth of records, so a slow visibility rule shows up (as a "slow" problem).
    t.table.state.exts[BACKGROUND] = backgroundRecords();
    // A missing dependency is checked for the extensions being tried (newExtensionProblems), not for every one installed.
    for (const s of t.table.statuses()) if (s.status === 'stopped') t.problems.push(`${s.name}: ${s.reason}`);
    return t;
  }

  /** A player, created on first use. Ids are p-1, p-2, … in order of first use. */
  player(name: string): User {
    let u = this.players.get(name);
    if (!u) this.players.set(name, u = { id: `p-${this.players.size + 1}`, name, role: 'player' });
    return u;
  }

  /** Player ids → names. */
  names(): Record<string, string> { return Object.fromEntries([...this.players.values()].map(u => [u.id, u.name])); }

  /** Run a command as this user. Resolves to { ok: true } or { ok: false, error }. */
  cmd(user: User, ext: string, name: string, args?: unknown): Promise<CommandResult> {
    return this.table.command(user, ext, name, args ?? null);
  }

  /** Run a command that must succeed. */
  async ok(user: User, ext: string, name: string, args?: unknown): Promise<void> {
    const r = await this.cmd(user, ext, name, args);
    if (!r.ok) throw new Error(`${ext}.${name} (${user.name}) başarısız: ${r.error}`);
  }

  /** Run a command that must be refused; returns the error the user would see. */
  async fails(user: User, ext: string, name: string, args?: unknown): Promise<string> {
    const r = await this.cmd(user, ext, name, args);
    if (r.ok) throw new Error(`${ext}.${name} (${user.name}) reddedilmeliydi ama başarılı oldu`);
    return r.error;
  }

  /** Everything this user's browser would hold: ext → collection → id → data. */
  view(user: User): Record<string, Record<string, Record<string, any>>> { const { [BACKGROUND]: _, ...v } = this.table.projection(user); return structuredClone(v); }

  /** Would this record reach this user's browser? */
  sees(user: User, ext: string, coll: string, id: string): boolean {
    return id in (this.table.projection(user)[ext]?.[coll] ?? {});
  }

  /** A record's data as the server holds it (hidden or not). */
  get(ext: string, coll: string, id: string): any {
    return structuredClone(this.table.state.exts[ext]?.[coll]?.[id]?.data);
  }

  /** All records of a collection as the server holds them, in insertion order. */
  list(ext: string, coll: string): { id: string; data: any; visibleTo: Visibility }[] {
    return Object.entries(this.table.state.exts[ext]?.[coll] ?? {}).map(([id, r]) => ({ id, data: structuredClone(r.data), visibleTo: r.visibleTo }));
  }

  /** The next ctx.random() calls return these, in order (then seeded random again). */
  dice(...results: number[]): void { this.control.dice(...results); }

  /** Move the clock ctx.now() reads forward. */
  wait(ms: number): void { this.control.wait(ms); }

  /** Store an image (PNG, JPEG, WebP or GIF) or a sound (MP3, M4A, AAC, OGG, WAV, FLAC) as the GM would upload it; returns its hash. */
  upload(image: Buffer): string {
    const r = this.assets.put(image);
    if ('error' in r) throw new Error(r.error);
    return r.hash;
  }

  /** Upload a plain one-colour PNG of this size, e.g. as a map; returns its hash. */
  async image(width: number, height: number, color = '#556b2f'): Promise<string> {
    return this.upload(await sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer());
  }

  audio(seconds = 1): string { return this.upload(silentWav(seconds)); }

  /** The whole state as the server holds it, for the report of what changed. */
  state() { return structuredClone(this.table.state.exts); }

  /** A player's whole view, once, so a slow visibility rule is reported. */
  async finish() { this.table.projection({ id: 'p-0', name: '', role: 'player' }); }

  close(): void { rmSync(this.dir, { recursive: true, force: true }); }
}
